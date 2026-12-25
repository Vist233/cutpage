// Pictures for look and check: only the asked pictures are drawn, whatever lies between them. Drawing all of them filled the memory until the page died.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { visit, newContext, add, start, exported, color, near, file, kind, length } from "./harness.mjs";

const open = kind !== "chrome", codec = open ? ["-c:v", "libvpx", "-b:v", "3M", "-deadline", "realtime", "-cpu-used", "8"] : ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"];
const make = (name, source, ...more) => { execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", source, ...codec, ...more, file(name)]); return name; };
const call = (page, name, input) => page.evaluate(([n, i]) => window.cutpage.run(n, i).catch((e) => ({ error: e.message })), [name, input]);
// Counts how many frames of a video are drawn, and how many frames are still open.
async function counted() {
  const context = await newContext(); await context.addInitScript(() => {
    window.drawn = 0;
    for (const kind of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) { const { drawImage } = kind.prototype; kind.prototype.drawImage = function (source, ...rest) { if (source instanceof VideoFrame) window.drawn++; return drawImage.call(this, source, ...rest); }; }
  });
  const opened = await visit(context); await opened.page.evaluate(() => window.cutpage.watch(false)); return opened;
}
const settled = (page) => page.waitForFunction(() => { const same = window.before === window.drawn; window.before = window.drawn; return same; }, null, { polling: 700 });
const drawnBy = async (page, name, input) => { await settled(page); const before = await page.evaluate(() => window.drawn), answer = await call(page, name, input); return { answer, drawn: await page.evaluate(() => window.drawn) - before }; };
// Memory of all processes of the browser the tests started, in MB.
function memory() {
  const parent = new Map(), size = new Map();
  for (const id of readdirSync("/proc").filter((n) => /^\d+$/.test(n))) try { parent.set(id, readFileSync(`/proc/${id}/status`, "utf8").match(/PPid:\s+(\d+)/)[1]); size.set(id, Number(readFileSync(`/proc/${id}/smaps_rollup`, "utf8").match(/^Pss:\s+(\d+)/m)?.[1] ?? 0) / 1024); } catch { /* it has ended */ }
  const ours = (id) => { for (let at = id; at; at = parent.get(at)) if (at === String(process.pid)) return true; return false; };
  return [...size].filter(([id]) => id !== String(process.pid) && ours(id)).reduce((sum, [, mb]) => sum + mb, 0);
}

test("look and check on ten 1080p clips draw only the pictures they need, and the memory stays small", { timeout: 220_000 }, async () => {
  const names = Array.from({ length: 10 }, (_, i) => make(`big${i}.$`, `testsrc2=s=1920x1080:r=24:d=6,hue=h=${i * 36}`)), { page, errors } = await counted();
  await add(page, ...names); assert.equal(await page.locator("#clips .item").count(), 10); await settled(page);
  const before = process.platform === "linux" ? memory() : 0; let most = before; const watch = process.platform === "linux" && setInterval(() => { most = Math.max(most, memory()); }, 200), began = Date.now();
  const look = await drawnBy(page, "look", { count: 30 }), check = await drawnBy(page, "check"); clearInterval(watch);
  console.log(`# look drew ${look.drawn}, check drew ${check.drawn} of 1440 frames; ${((Date.now() - began) / 1000).toFixed(1)} s; memory ${Math.round(before)} -> at most ${Math.round(most)} MB`);
  assert.equal(look.answer.times.length, 30); assert.deepEqual([check.answer.blackPicturesAt, Math.round(check.answer.length)], [[], 60]);
  assert.ok(look.drawn <= 32, `look drew ${look.drawn} frames for 30 pictures`); assert.ok(check.drawn <= 62, `check drew ${check.drawn} frames for 60 pictures`);
  assert.ok(most - before < 1500, `the memory grew by ${Math.round(most - before)} MB`); assert.deepEqual(errors, []);
});

test("on a long clip with few key frames no frame is decoded twice", { timeout: 120_000 }, async () => {
  make("long.$", "testsrc2=s=640x360:r=24:d=40", "-g", "240"); const context = await newContext();
  await context.addInitScript(() => { window.decoded = 0; const { decode } = VideoDecoder.prototype; VideoDecoder.prototype.decode = function (chunk) { window.decoded++; return decode.call(this, chunk); }; });
  const { page, errors } = await visit(context); await page.evaluate(() => window.cutpage.watch(false)); await add(page, "long.$"); await page.waitForFunction(() => { const same = window.before === window.decoded; window.before = window.decoded; return same && window.decoded; }, null, { polling: 700 });
  const decoded = await page.evaluate(async () => { const before = window.decoded; await window.cutpage.run("check"); return window.decoded - before; }); assert.ok(decoded <= 1000, `${decoded} decoded, the clip has 960 frames`); assert.deepEqual(errors, []);
});

test("the stills are the right ones: cuts, speed, layers, images, the last moment", async () => {
  const { page, errors } = await start("rgb.$", "halves.png"); await page.evaluate(() => window.cutpage.watch(false));
  const seen = (times) => page.evaluate(async (list) => { const out = []; for (const time of list) { const { image } = await window.cutpage.run("look", { times: [time] }), i = new Image(); i.src = image; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0); const at = (x) => [...c.getImageData(i.width * x, i.height * 0.55, 1, 1).data].slice(0, 3).map((v) => (v > 150 ? 1 : 0)).join(""); out.push([at(0.4), at(0.6)]); } return out; }, times);
  assert.deepEqual(await seen([0, 1.9, 2.1, 5.9, 7]), [["100", "100"], ["100", "100"], ["010", "010"], ["001", "001"], ["100", "001"]]);
  const all = await call(page, "get_project"); await call(page, "change", { id: all.clips[0].id, speed: 2, start: 2 }); assert.deepEqual(await seen([0.5, 1.5]), [["010", "010"], ["001", "001"]]);
  await call(page, "add", { file: "halves.png", track: "overlays", at: 0, end: 1 }); const { overlays } = await call(page, "get_project"); await call(page, "change", { id: overlays[0].id, size: 1, x: 0.5, y: 0.5 }); assert.deepEqual(await seen([0.5]), [["100", "001"]]);
  const { length: long } = await call(page, "get_project"); assert.equal((await seen([long])).length, 1); assert.deepEqual(errors, []);
});

test("a clip of one frame, a very flat one, and images alone can be looked at, checked and exported", async () => {
  make("blink.$", "color=red:s=320x180:r=25:d=0.04"); make("flat.$", "color=lime:s=1920x16:r=25:d=1");
  for (const [name, seconds] of [["blink.$", 0.04], ["flat.$", 1], ["white.png", 4]]) {
    const { page, errors } = await start(name); await page.evaluate(() => window.cutpage.watch(false));
    const look = await call(page, "look", { count: 3 }), check = await call(page, "check"); assert.equal(look.error, undefined, name); assert.equal(check.error, undefined, name); near(check.length, seconds, 0.05);
    if (name !== "flat.$") assert.deepEqual(check.blackPicturesAt, [], name);
    const out = await exported(page, `tiny-${name.split(".")[0]}`); assert.ok(out.frames >= 1); if (name !== "flat.$") assert.equal(color(out.path, 0), name === "white.png" ? "white" : "red"); assert.deepEqual(errors, []); await page.context().close();
  }
});

test("a video that begins later than its sound is not black at the start", async () => {
  make("plain.$", "color=red:s=320x180:r=25:d=3"); execFileSync("ffmpeg", ["-v", "error", "-y", "-itsoffset", "0.5", "-i", file("plain.$"), "-f", "lavfi", "-i", "sine=440:d=3.5", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", open ? "libopus" : "aac", file("late.$")]);
  assert.ok(Number(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "packet=pts_time", "-of", "csv=p=0", file("late.$")], { encoding: "utf8" }).split(/[,\n]/)[0]) >= 0.4, "the picture of the test file is late");
  const { page, errors } = await start("late.$"); await page.evaluate(() => window.cutpage.watch(false)); await page.waitForFunction(() => document.querySelector(".file canvas"));
  const bright = await page.evaluate(async () => { const { image } = await window.cutpage.run("look", { times: [0.1] }), i = new Image(); i.src = image; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0); return c.getImageData(i.width / 2, i.height / 2, 1, 1).data[0]; });
  assert.ok(bright > 150, `red is ${bright}`); assert.deepEqual(errors, []);
});

test("a person who edits while the pictures are taken does not make them black", { timeout: 120_000 }, async () => {
  const { page, errors } = await start("rgb.$"); await page.evaluate(() => window.cutpage.watch(false)); make("busy.$", "testsrc2=s=1920x1080:r=24:d=12"); await add(page, "busy.$", "white.png");
  for (const button of ["#split", "#duplicate", "#remove"]) {
    await page.locator("#clips .item").nth(1).click(); await call(page, "go_to", { time: 9 }); const reading = page.evaluate(() => { window.reading = true; return window.cutpage.run("check").finally(() => { window.reading = false; }); }); await page.waitForTimeout(150); assert.ok(await page.evaluate(() => window.reading), "the check still runs"); await page.click(button); assert.deepEqual((await reading).blackPicturesAt, [], button);
  }
  assert.deepEqual(errors, []);
});

test("a still at the time a scene begins shows the new scene, also when the time is rounded down", async () => {
  const { page } = await start("rgb.$"); await page.evaluate(() => window.cutpage.watch(false)); const { clips } = await call(page, "get_project"); await call(page, "change", { id: clips[0].id, start: 1.9997 });
  const [red, green] = await page.evaluate(async () => { const { image } = await window.cutpage.run("look", { times: [0] }), i = new Image(); i.src = image; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0); return [...c.getImageData(i.width / 2, i.height / 2, 1, 1).data]; }); assert.ok(red < 90 && green > 150, `${red}, ${green}`);
  const name = await page.locator(".file b").innerText(), [r, g] = await page.evaluate(async (file) => { const { image } = await window.cutpage.run("look", { file, times: [1.9997] }), i = new Image(); i.src = image; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext("2d"); c.drawImage(i, 0, 0); return [...c.getImageData(i.width / 2, i.height / 2, 1, 1).data]; }, name); assert.ok(r < 90 && g > 150, `the file itself: ${r}, ${g}`);
});

test("when a picture cannot be read, the tool says so, everything is let go, and the next look works", async () => {
  const context = await newContext(); await context.addInitScript(() => {
    window.living = 0; const Real = window.VideoDecoder; window.broken = false;
    window.VideoDecoder = class extends Real { constructor(init) { super(init); window.living++; this.counted = true; } decode(chunk) { if (window.broken) throw new DOMException("no more memory", "OperationError"); super.decode(chunk); } close() { if (this.counted) { this.counted = false; window.living--; } super.close(); } };
  });
  const { page } = await visit(context); await add(page, "rgb.$"); await page.evaluate(() => window.cutpage.watch(false)); await call(page, "look", { count: 3 }); await page.waitForTimeout(500);
  const before = await page.evaluate(() => { window.broken = true; return window.living; }); assert.match((await call(page, "look", { count: 3 })).error ?? "no error", /no more memory/); assert.match((await call(page, "check")).error ?? "no error", /no more memory/);
  await page.evaluate(() => { window.broken = false; }); assert.equal((await call(page, "look", { count: 3 })).times.length, 3); await page.waitForTimeout(500);
  assert.ok(await page.evaluate(() => window.living) <= before, "decoders stay open");
});

test("after look and check the page still plays and exports", async () => {
  const { page, errors } = await start("rgb.$", "tall.$"); await page.evaluate(() => window.cutpage.watch(false)); await call(page, "look", { count: 9 }); await call(page, "check");
  await call(page, "go_to", { time: 1 }); await page.click("#play"); await page.waitForFunction(() => Number(document.querySelector("#time").textContent.split("/")[0].split(":")[1]) >= 2.5); await page.click("#play");
  const out = await exported(page, "after"); near(out.duration, await length(page), 0.15); assert.deepEqual([1, 3, 5, 7.5].map((time) => color(out.path, time)), ["red", "green", "blue", "yellow"]); assert.ok(out.frames >= 265); assert.deepEqual(errors, []);
});
