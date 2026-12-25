// The finer tools, measured in the exported file.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { start, exported, color, rgb, loudness, near, at, kind, seek, boxOf, add } from "./harness.mjs";

const call = (page, name, input) => page.evaluate(([n, i]) => window.cutpage.run(n, i).catch((e) => ({ error: e.message })), [name, input]);
const begin = async (...files) => { const s = await start(...files); await s.page.evaluate(() => window.cutpage.watch(false)); return { ...s, ids: (await call(s.page, "get_project")).clips.map((c) => c.id) }; };
const size = async (dataUrl) => { const path = at("shown.jpg"); writeFileSync(path, Buffer.from(dataUrl.split(",")[1], "base64")); return execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", path]).toString().trim().split(",").map(Number); };

test("faster and slower sound keeps its pitch, without holes or clicks", async () => {
  const { page, errors, ids } = await begin("rgb.$"); await call(page, "cut_out", { ranges: [[2, 4]] }); const parts = (await call(page, "get_project")).clips; assert.equal(ids[0], parts[0].id);
  for (const c of parts) await call(page, "change", { id: c.id, speed: 0.5 }); const slow = await exported(page, "slow"); near(slow.duration, 8, 0.15); for (const from of [0.3, 1.5, 2.6, 5, 6.5]) { const s = loudness(slow.path, from, 1); near(s.pitch, 440, 8); near(s.level, 0.283, 0.03); } await page.keyboard.press("Escape");
  for (const c of parts) await call(page, "change", { id: c.id, speed: 1.5 }); const quick = await exported(page, "quick"); near(quick.duration, 2.67, 0.12); near(loudness(quick.path, 0.2, 0.9).pitch, 440, 9); assert.deepEqual(errors, []);
});
test("one clip melts into the next", async () => {
  const { page, errors } = await begin("rgb.$"); await call(page, "split", { time: 1 }); const right = (await call(page, "get_project")).clips[1].id; await call(page, "change", { id: right, start: 4.5, melt: 1 });
  const out = await exported(page, "melt"); near(out.duration, 2.5, 0.1); assert.equal(color(out.path, 0.5), "red"); const [r, g, b] = rgb(out.path, 1.5); assert.ok(r > 80 && r < 180 && b > 80 && b < 180 && g < 60, `${r},${g},${b}`); assert.equal(color(out.path, 2.2), "blue"); assert.deepEqual(errors, []);
});
test("the picture moves to a point and back, and never shows what is outside", async () => {
  const { page, errors } = await begin("halves.png"); assert.match((await call(page, "show_closer", { from: 3, to: 9, x: 0.5, y: 0.5 })).error, /one clip.*0 to 4/);
  await call(page, "change", { id: (await call(page, "get_project")).clips[0].id, fit: "cover" }); const { parts } = await call(page, "show_closer", { from: 0.5, to: 3.5, x: 0.9, y: 0.5, zoom: 2, move: 1 }); assert.equal(parts.length, 3); assert.equal((await call(page, "get_project")).clips.length, 5);
  const out = await exported(page, "closer"), row = (t) => ["8", "iw*0.35", "iw*0.65", "iw-16"].map((x) => color(out.path, t, x)); assert.deepEqual(row(0.2), ["red", "red", "blue", "blue"]); assert.deepEqual(row(2), ["blue", "blue", "blue", "blue"]); assert.deepEqual(row(3.8), ["red", "red", "blue", "blue"]); assert.equal(color(out.path, 1, "8"), "red"); assert.equal(color(out.path, 1, "iw*0.45"), "blue", "on its way");
  assert.match((await call(page, "show_closer", { from: 0.5, to: 1.4, x: 0.5, y: 0.5, move: 0.3 })).error, /moves already/); assert.deepEqual(errors, []);
});
test("a hidden area cannot be read, the rest stays", async () => {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=white:s=640x360,geq=lum='if(mod(floor(X/8),2),255,0)':cb=128:cr=128", "-frames:v", "1", at("lines.png")]); const { page, errors, ids } = await begin("lines.png"); await call(page, "change", { id: ids[0], hide: [{ x: 0.5, y: 0, w: 0.5, h: 1 }] });
  const out = await exported(page, "hidden"), spread = (from) => { const raw = execFileSync("ffmpeg", ["-v", "error", "-ss", "1", "-i", out.path, "-frames:v", "1", "-vf", `crop=400:4:${from}:200`, "-f", "rawvideo", "-pix_fmt", "gray", "-"]); return Math.max(...raw) - Math.min(...raw); };
  assert.ok(spread(100) > 200); assert.ok(spread(760) < 40, `${spread(760)}`); assert.match((await call(page, "change", { id: ids[0], hide: [{ x: 0.5 }] })).error, /y is missing/); assert.deepEqual(errors, []);
});
test("music is soft while there is sound in the clip, and loud in its pause", async () => {
  const { page, errors } = await begin("rgb.$", "tone.wav"); const { music, clips } = await call(page, "get_project"); await call(page, "change", { id: music[0].id, volume: 1, end: 6 }); assert.equal((await call(page, "lower_music_under_speech", { to: 0.1, fade: 0.3 })).error, undefined); await call(page, "change", { id: clips[0].id, volume: 0 });
  const out = await exported(page, "ducked"), full = loudness(out.path, 2.7, 0.7).level; assert.ok(full > 0.05); near(loudness(out.path, 0.8, 0.7).level / full, 0.1, 0.03); near(loudness(out.path, 4.8, 0.7).level / full, 0.1, 0.03); assert.match((await call(page, "lower_music_under_speech")).error, /no sound/); assert.deepEqual(errors, []);
});
test("an AI looks at files before it uses them: pictures, scenes, beat, loudness", async () => {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc='0.7*sin(2*PI*90*t)*exp(-18*mod(t,0.5))':d=20:s=44100", at("beat.wav")]); const { page, errors, ids } = await begin("rgb.$"); await add(page, "beat.wav"); const name = (await call(page, "get_project")).files[0].name;
  const [one] = [await call(page, "look", { file: name, times: [3] })]; assert.deepEqual(one.times, [3]); assert.ok((await size(one.image))[1] > 350, "a single picture is large"); const many = await call(page, "look", { file: name, count: 6 }); assert.equal(many.times.length, 6); assert.match((await call(page, "look", { file: "beat.wav" })).error, /no picture/);
  const { changes } = await call(page, "find_scenes", { file: name }); assert.equal(changes.length, 2); near(changes[0], 2, 0.05); near(changes[1], 4, 0.05); const beat = await call(page, "find_beats", { file: "beat.wav" }); near(beat.bpm, 120, 1); const off = beat.beats[20] * 2; near(off, Math.round(off), 0.12); assert.match((await call(page, "find_beats", { file: name })).error, /No clear beat/);
  const heard = await call(page, "listen"); near(heard.loudness[0].decibels, -11, 0.8); await call(page, "change", { id: ids[0], volume: 0.5 }); near((await call(page, "listen")).loudness[0].decibels, -17, 0.8); assert.deepEqual(errors, []);
});
test("the check hears both sides and the volume, as the export does", async () => {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc='0.1*sin(2*PI*440*t)|0.5*sin(2*PI*440*t)':d=3:s=48000", at("sides.wav")]); const { page } = await begin("sides.wav"); const { music } = await call(page, "get_project"); near((await call(page, "check")).peakDecibels, -6, 0.3); await call(page, "change", { id: music[0].id, volume: 1.5 }); near((await call(page, "check")).peakDecibels, -2.5, 0.3);
});
test("a flash is no new scene", async () => {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=blue:s=320x180:r=30:d=4", "-vf", "drawbox=c=white:t=fill:enable='between(t,1,1.05)',drawbox=c=red:t=fill:enable='gte(t,3)'", "-c:v", "libx264", "-pix_fmt", "yuv420p", at("flash.mp4")]); const { page } = await begin("flash.mp4"); const { changes } = await call(page, "find_scenes", { file: "flash.mp4" }); assert.equal(changes.length, 1, String(changes)); near(changes[0], 3, 0.05);
});
test("texts appear softly", async () => { const { page } = await begin("white.png"); await call(page, "add_text", { text: "██████", at: 0, length: 3, y: 0.5, style: "plain", textColor: "#000000", size: 0.2, fade: 1 }); const out = await exported(page, "soft"), [half] = rgb(out.path, 0.5); assert.ok(half > 90 && half < 170, `${half}`); assert.equal(color(out.path, 1.5), "black"); });
test("the person says something about a moment, the AI does it", async () => {
  const { page, errors } = await begin("rgb.$"); await seek(page, 3); await page.click("#note"); await page.keyboard.type("too long here"); assert.equal(await page.locator(".note-mark").count(), 1);
  const { notes } = await call(page, "get_project"); assert.equal(notes[0].text, "too long here"); near(notes[0].at, 3, 0.05); await call(page, "cut_out", { ranges: [[0, 1]] }); near((await call(page, "get_project")).notes[0].at, 2, 0.05); await call(page, "note_done", { id: notes[0].id }); assert.equal((await call(page, "get_project")).notes, undefined); assert.equal(await page.locator(".note").count(), 0);
  await page.click("#undo"); assert.equal(await page.locator(".note textarea").inputValue(), "too long here"); assert.deepEqual(errors, []);
});

// Measured in one step: the timeline is drawn again while files are being read.
const over = async (page, seconds, selector = "#clips .item", whole = 6) => { const all = await page.evaluate((q) => [...document.querySelectorAll(q)].map((x) => x.getBoundingClientRect()).map((b) => [b.left, b.right, b.top + b.height / 2]), selector), left = all[0][0], right = all.at(-1)[1] + (selector.startsWith("#clips") ? 2 : 0); return [left + ((right - left) * seconds) / whole, all[0][2]]; };
const items = (page, track = "clips") => page.locator(`#${track} .item`).count(), clock = (page) => page.locator("#time").innerText().then((s) => { const [m, x] = s.split(" /")[0].split(":"); return m * 60 + Number(x); });
test("the blade: the picture follows the mouse, each click cuts there, until the tool is changed back", async () => {
  const { page, errors } = await begin("rgb.$"); await seek(page, 1); await page.keyboard.press("b"); assert.equal(await page.locator("#blade").getAttribute("aria-pressed"), "true");
  await page.mouse.move(...await over(page, 3)); near(await clock(page), 3, 0.11); await page.waitForFunction(() => { const c = document.querySelector("#preview"), [r, g, b] = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data; return g > 150 && r < 90 && b < 90; }); await page.mouse.move(400, 200); near(await clock(page), 1, 0.11); assert.equal(await items(page), 1, "looking cuts nothing");
  await page.mouse.click(...await over(page, 2)); await page.mouse.click(...await over(page, 4)); assert.equal(await items(page), 3); await page.keyboard.press("a"); await page.mouse.click(...await over(page, 3)); assert.equal(await items(page), 3, "the ordinary mouse cuts nothing"); await page.keyboard.press("Delete");
  const out = await exported(page, "blade"); near(out.duration, 4, 0.15); assert.deepEqual([color(out.path, 1), color(out.path, 3)], ["red", "blue"]); await page.keyboard.press("Escape"); await page.click("#undo"); await page.click("#undo"); assert.equal(await items(page), 2); assert.deepEqual(errors, []);
});
test("the blade cuts texts and music, too; a click at an edge is no step", async () => {
  const { page, errors } = await begin("rgb.$", "tone.wav"); await call(page, "add_text", { text: "hello", at: 0, length: 4 }); await call(page, "change", { id: (await call(page, "get_project")).music[0].id, end: 6 }); await page.click("#blade");
  await page.mouse.click(...await over(page, 1, "#texts .item", 4)); await page.mouse.click(...await over(page, 3, "#music .item")); const { texts, music } = await call(page, "get_project"); assert.deepEqual([texts.length, music.length], [2, 2]); near(texts[1].at, 1, 0.05); near(texts[0].length + texts[1].length, 4, 0.01); near(music[1].at, 3, 0.05);
  const [x, y] = await over(page, 0); await page.mouse.click(x + 0.5, y); assert.equal(await items(page), 1); await page.click("#undo"); assert.equal((await call(page, "get_project")).music.length, 1); assert.deepEqual(errors, []);
});
test("Q and W delete left and right of the playhead and close the gap; up and down go from cut to cut; M leaves a mark", async () => {
  const { page, errors } = await begin("rgb.$"); await seek(page, 2); await page.keyboard.press("q"); near((await call(page, "get_project")).length, 4, 0.05); near(await clock(page), 0, 0.01); await seek(page, 2); await page.keyboard.press("w"); assert.equal(await items(page), 1);
  const out = await exported(page, "middle"); near(out.duration, 2, 0.12); assert.equal(color(out.path, 1), "green"); await page.keyboard.press("Escape"); await page.keyboard.press("Home"); const before = await page.locator("#undo").isEnabled(); await page.keyboard.press("q"); assert.ok(before); assert.equal(await items(page), 1);
  await page.click("#undo"); await page.click("#undo"); near((await call(page, "get_project")).length, 6, 0.03); await call(page, "split", { time: 2 }); await call(page, "split", { time: 4 }); await page.keyboard.press("Home"); await page.keyboard.press("ArrowDown"); near(await clock(page), 2, 0.11); await page.keyboard.press("ArrowDown"); near(await clock(page), 4, 0.11); await page.keyboard.press("ArrowUp"); near(await clock(page), 2, 0.11);
  await page.keyboard.press("m"); await page.keyboard.type("bam"); assert.equal((await call(page, "get_project")).notes[0].text, "bam"); assert.equal(await page.locator("#blade").getAttribute("aria-pressed"), "false"); assert.deepEqual(errors, []);
});
test("a pulled item stops at the playhead, with Alt it does not", async () => {
  const { page, errors } = await begin("rgb.$"); await call(page, "add_text", { text: "hello", at: 0, length: 2 }); await seek(page, 3);
  const pull = async (extra) => { const b = await boxOf(page, "#texts .item"), ruler = await boxOf(page, "#clips .item"), to = ruler.x + (ruler.width + 2) / 2 + extra; await page.mouse.move(b.x + b.width - 3, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(to - 40, b.y + 8, { steps: 4 }); await page.mouse.move(to - 3, b.y + 8, { steps: 3 }); await page.mouse.up(); return (await call(page, "get_project")).texts[0].length; };
  const { playhead } = await call(page, "get_project"); near(playhead, 3, 0.02); near(await pull(5), playhead, 0.002); await page.click("#undo"); await seek(page, 3); await page.keyboard.down("Alt"); const free = await pull(5); await page.keyboard.up("Alt"); assert.ok(Math.abs(free - playhead) > 0.004, `${free}`); assert.ok(await page.locator("#mark").isHidden()); assert.deepEqual(errors, []);
});
