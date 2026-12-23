// Edits real files in a real browser and measures the exported video with ffmpeg. Needs ffmpeg and ffprobe.
// BROWSER: chrome (default, has H.264), chromium or firefox.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as engines from "playwright";

const kind = process.env.BROWSER || "chrome", open = kind !== "chrome", folder = mkdtempSync(join(tmpdir(), "cutpage-")), at = (name) => join(folder, name);
const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args]);
let browser;

before(async () => {
  const codec = open ? ["-c:v", "libvpx", "-b:v", "1M", "-c:a", "libopus"] : ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"];
  // Two seconds each of red, green, blue. A tone sounds from 0 to 2 and from 4 to 6.
  ffmpeg("-f", "lavfi", "-i", "color=red:s=640x360:r=30:d=2", "-f", "lavfi", "-i", "color=lime:s=640x360:r=30:d=2", "-f", "lavfi", "-i", "color=blue:s=640x360:r=30:d=2", "-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*440*t)*(lt(t,2)+gte(t,4))':d=6:s=44100",
    "-filter_complex", "[0][1][2]concat=n=3[v]", "-map", "[v]", "-map", "3:a", ...codec, at(open ? "rgb.webm" : "rgb.mp4"));
  ffmpeg("-f", "lavfi", "-i", "color=yellow:s=360x640:r=25:d=3", ...codec.slice(0, 4), at(open ? "tall.webm" : "tall.mp4"));
  ffmpeg("-f", "lavfi", "-i", "sine=1000:d=20:r=48000", at("tone.wav"));
  ffmpeg("-f", "lavfi", "-i", "color=white:s=300x300", "-frames:v", "1", at("white.png"));
  browser = kind === "firefox" ? await engines.firefox.launch() : await engines.chromium.launch(open ? {} : { channel: "chrome" });
});
after(() => browser?.close());
const file = (name) => at(name.replace("$", open ? "webm" : "mp4"));

async function start(...names) {
  const page = await (await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 800 }, acceptDownloads: true })).newPage(), errors = [];
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (e) => errors.push(String(e))); page.on("console", (m) => { if (["warning", "error"].includes(m.type()) && !m.text().includes("willReadFrequently")) errors.push(m.text()); });
  await page.goto(pathToFileURL("cutpage.html").href);
  await page.setInputFiles("#file", names.map(file));
  await page.waitForFunction((n) => document.querySelectorAll(".file").length === n, names.length);
  return { page, errors };
}
const seek = (page, seconds) => page.evaluate((s) => { const r = document.querySelector("#ruler").getBoundingClientRect(), all = document.querySelector("#clips"), last = all.lastElementChild.getBoundingClientRect(), first = all.firstElementChild.getBoundingClientRect(); const total = document.querySelector("#time").textContent.split("/ ")[1].split(":"); const length = Number(total[0]) * 60 + Number(total[1]); const x = first.left + ((last.right + 1 - first.left) * s) / length; document.querySelector("#ruler").dispatchEvent(new PointerEvent("pointerdown", { clientX: x, clientY: r.top + 5, bubbles: true })); dispatchEvent(new PointerEvent("pointerup")); }, seconds);
const length = async (page) => { const [m, s] = (await page.locator("#time").innerText()).split("/ ")[1].split(":"); return Number(m) * 60 + Number(s); };
async function exported(page, name, quality = "720") {
  await page.click("#export"); await page.locator("dialog").getByLabel("Size").selectOption(quality);
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("dialog button.main").click()]);
  const ending = download.suggestedFilename().split(".").pop(), path = at(`${name}.${ending}`);
  await download.saveAs(path);
  const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", path])), video = info.streams.find((s) => s.codec_type === "video"), audio = info.streams.find((s) => s.codec_type === "audio");
  return { path, video, audio, duration: Number(info.format.duration), frames: Number(video.nb_read_frames) };
}
function color(path, time, x = "iw/2", y = "ih/2") {
  const [r, g, b] = execFileSync("ffmpeg", ["-v", "error", "-ss", String(time), "-i", path, "-frames:v", "1", "-vf", `crop=8:8:${x}:${y},scale=1:1`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]), on = (v) => (v > 170 ? 1 : v < 85 ? 0 : "?");
  return { "1,0,0": "red", "0,1,0": "green", "0,0,1": "blue", "1,1,0": "yellow", "1,1,1": "white", "0,0,0": "black" }[[on(r), on(g), on(b)].join()] || `${r},${g},${b}`;
}
function loudness(path, from, long) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-ss", String(from), "-t", String(long), "-af", "pan=mono|c0=c0", "-f", "f32le", "-"], { maxBuffer: 1e9 }), data = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~3)));
  let sum = 0, crossings = 0;
  data.forEach((v, i) => { sum += v * v; if (i && data[i - 1] < 0 !== v < 0) crossings++; });
  return { level: Math.sqrt(sum / data.length), pitch: crossings / 2 / long };
}
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

test("split, delete, export: the right pictures and sound at the right time", async () => {
  const { page, errors } = await start("rgb.$");
  assert.equal(await length(page), 6);
  await seek(page, 2); await page.keyboard.press("s"); await seek(page, 4); await page.keyboard.press("s");
  assert.equal(await page.locator("#clips .item").count(), 3);
  const [head, third] = await page.evaluate(() => [document.querySelector("#head"), document.querySelector("#clips").lastElementChild].map((n) => n.getBoundingClientRect().left)); near(head + 1, third, 1.5);
  await page.locator("#clips .item").nth(1).click(); await page.keyboard.press("Delete");
  near(await length(page), 4, 0.11);
  const out = await exported(page, "cut");
  assert.deepEqual([out.video.width, out.video.height, out.video.codec_name], [1280, 720, kind === "firefox" ? out.video.codec_name : "h264"]);
  near(out.frames, 120, 3); near(out.duration, 4, 0.12);
  assert.deepEqual([0.3, 1.7, 2.3, 3.7].map((t) => color(out.path, t)), ["red", "red", "blue", "blue"]);
  for (const from of [0.4, 2.3]) { const sound = loudness(out.path, from, 1.4); near(sound.level, 0.283, 0.02); near(sound.pitch, 440, 4); }
  near(loudness(out.path, 1.95, 0.1).level, 0.283, 0.04); // no hole at the seam
  await page.locator("dialog").getByRole("button", { name: "Close" }).click();
  await page.click("#undo"); near(await length(page), 6, 0.11); await page.click("#redo"); near(await length(page), 4, 0.11);
  assert.deepEqual(errors, []);
});

test("silences are found and cut", async () => {
  const { page, errors } = await start("rgb.$");
  await page.click("#silence"); await page.locator("dialog button.main").click();
  await page.getByText(/^1 pauses cut, shorter by 1\.[78] s$/).waitFor();
  near(await length(page), 4.25, 0.15); assert.equal(await page.locator("#clips .item").count(), 2);
  assert.deepEqual(errors, []);
});

test("speed, order, music, picture, portrait, text", async () => {
  const { page, errors } = await start("rgb.$", "tall.$", "white.png", "tone.wav");
  assert.equal(await length(page), 13);
  await page.locator("#clips .item").first().click();
  await page.getByLabel("Speed").evaluate((e) => { e.value = 2; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")); });
  await page.getByLabel("Volume").evaluate((e) => { e.value = 0; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")); });
  assert.equal(await length(page), 10);
  const boxes = await page.locator("#clips .item").evaluateAll((all) => all.map((i) => { const b = i.getBoundingClientRect(); return [b.left, b.right, b.top + 30]; }));
  await page.mouse.move((boxes[1][0] + boxes[1][1]) / 2, boxes[1][2]); await page.mouse.down(); await page.mouse.move(boxes[0][0] + 12, boxes[0][2], { steps: 6 }); await page.mouse.up();
  await page.locator("#clips .item").first().click(); await page.getByLabel("Fit").selectOption("cover");
  await seek(page, 7); await page.click("#text"); assert.doesNotMatch(await page.locator("#side").innerText(), /null|undefined/); await page.getByLabel("Text").fill("██████"); await page.getByLabel("Style").selectOption("plain"); await page.locator("#side input[type=color]").evaluate((e) => { e.value = "#0000ff"; e.dispatchEvent(new Event("input")); });
  const out = await exported(page, "mix");
  assert.deepEqual([0.5, 3.4, 4.5, 5.5, 6.5].map((t) => color(out.path, t)), ["yellow", "red", "green", "blue", "white"]);
  assert.equal(color(out.path, 0.5, "10"), "yellow"); assert.equal(color(out.path, 6.5, "10"), "black");
  assert.equal(color(out.path, 8, "iw/2", "ih*0.85"), "blue"); assert.equal(color(out.path, 6.5, "iw/2", "ih*0.85"), "white");
  near(out.duration, 10, 0.12); const sound = loudness(out.path, 1, 8); near(sound.pitch, 1000, 6); near(sound.level, 0.0354, 0.006);
  assert.deepEqual(errors, []);
});

test("playing moves the picture and stops at the end", async () => {
  const { page, errors } = await start("rgb.$");
  const middle = () => page.evaluate(() => [...document.querySelector("#preview").getContext("2d").getImageData(400, 200, 1, 1).data].map((v) => (v > 170 ? 1 : 0)).slice(0, 3).join(""));
  await page.waitForFunction(() => document.querySelector("#preview").getContext("2d").getImageData(400, 200, 1, 1).data[0] > 170);
  await seek(page, 3); await page.waitForFunction(() => document.querySelector("#preview").getContext("2d").getImageData(400, 200, 1, 1).data[1] > 170);
  await page.keyboard.press("Space"); await page.locator("#play", { hasText: "Pause" }).waitFor();
  await page.locator("#play", { hasText: "Play" }).waitFor(); await page.waitForTimeout(300);
  assert.equal(await middle(), "001"); assert.match(await page.locator("#time").innerText(), /^0:06\.0/);
  assert.deepEqual(errors, []);
});

test("subtitles, other shapes, bad files, Chinese", async () => {
  const { page } = await start("rgb.$");
  await page.setInputFiles("#file", { name: "a.srt", mimeType: "text/plain", buffer: Buffer.from("1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\n你好\n") });
  await page.waitForFunction(() => document.querySelectorAll("#texts .item").length === 2);
  await page.locator("#texts .item").first().click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save as .srt" }).click()]);
  assert.match(readFileSync(await download.path(), "utf8"), /00:00:03,000 --> 00:00:04,000\n你好/);
  await page.getByRole("button", { name: "9:16" }).click();
  assert.deepEqual(await page.evaluate(() => [document.querySelector("#preview").width, document.querySelector("#preview").height]), [540, 960]);
  await page.setInputFiles("#file", { name: "bad.mp4", mimeType: "video/mp4", buffer: Buffer.from("this is no video") });
  await page.getByText("bad.mp4 cannot be opened").waitFor();
  await page.click("#language"); assert.equal(await page.locator("#export").innerText(), "导出");
});
