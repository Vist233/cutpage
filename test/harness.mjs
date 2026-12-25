// Edits real files in a real browser and measures the exported video with ffmpeg. Needs ffmpeg and ffprobe.
// Shared by the end-to-end tests. BROWSER: chrome (default, has H.264), chromium or firefox.
import { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as engines from "playwright";

export const kind = process.env.BROWSER || "chrome", open = kind !== "chrome", folder = mkdtempSync(join(tmpdir(), "cutpage-")), at = (name) => join(folder, name);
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
  ffmpeg("-f", "lavfi", "-i", "color=red:s=160x180", "-f", "lavfi", "-i", "color=blue:s=160x180", "-filter_complex", "hstack", "-frames:v", "1", at("halves.png"));
  ffmpeg("-f", "lavfi", "-i", "color=yellow:s=320x180:r=30:d=2", "-an", ...codec.slice(0, 4), at(open ? "mute.webm" : "mute.mp4"));
  browser = kind === "webkit" ? await engines.webkit.launch() : kind === "firefox" ? await engines.firefox.launch({ firefoxUserPrefs: { "media.navigator.streams.fake": true, "media.navigator.permission.disabled": true } }) : await engines.chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"], ...(open ? {} : { channel: "chrome" }) });
});
after(() => browser?.close());
export const file = (name) => at(name.replace("$", open ? "webm" : "mp4"));

export async function visit(context) {
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(30_000);
  page.on("pageerror", (e) => errors.push(String(e))); page.on("console", (m) => { if (["warning", "error"].includes(m.type()) && !m.text().includes("willReadFrequently")) errors.push(m.text()); });
  page.on("dialog", (d) => d.accept());
  await page.goto(process.env.ADDRESS || pathToFileURL("cutpage.html").href);
  return { page, errors, context };
}
export const newContext = (more) => browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 860 }, acceptDownloads: true, ...more });
export async function add(page, ...names) { const had = await page.locator(".file").count(); await page.setInputFiles("#file", names.map(file)); await page.waitForFunction((n) => document.querySelectorAll(".file").length === n, had + names.length); }
export async function start(...names) { const opened = await visit(await newContext()); await add(opened.page, ...names); return opened; }
// Moves a slider of the side panel, unfolding the part it is in.
export async function slide(page, label, value) {
  const input = page.locator("#side").getByLabel(label, { exact: true });
  await input.evaluate((e, v) => { const part = e.closest("details"); if (part) part.open = true; e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, value);
}
export async function pressSide(page, name) { const button = page.locator("#side button", { hasText: name }); await button.evaluate((e) => { const part = e.closest("details"); if (part) part.open = true; }); await button.click(); }
export function rgb(path, time, x = "iw/2", y = "ih/2") { return [...execFileSync("ffmpeg", ["-v", "error", "-ss", String(time), "-i", path, "-frames:v", "1", "-vf", `crop=8:8:${x}:${y},scale=1:1`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])]; }
export const seek = (page, seconds) => page.evaluate((s) => { const r = document.querySelector("#ruler").getBoundingClientRect(), all = document.querySelector("#clips"), last = all.lastElementChild.getBoundingClientRect(), first = all.firstElementChild.getBoundingClientRect(); const total = document.querySelector("#time").textContent.split("/ ")[1].split(":"); const length = Number(total[0]) * 60 + Number(total[1]); const x = first.left + ((last.right + 1 - first.left) * s) / length; document.querySelector("#ruler").dispatchEvent(new PointerEvent("pointerdown", { clientX: x, clientY: r.top + 5, bubbles: true })); dispatchEvent(new PointerEvent("pointerup")); }, seconds);
export const length = async (page) => { const [m, s] = (await page.locator("#time").innerText()).split("/ ")[1].split(":"); return Number(m) * 60 + Number(s); };
export async function exported(page, name, quality = "720", rate = "30") {
  await page.click("#export"); await page.locator("dialog").getByLabel("Size").selectOption(quality); await page.locator("dialog").getByLabel("Frames per second").selectOption(rate);
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("dialog button.main").click()]);
  const ending = download.suggestedFilename().split(".").pop(), path = at(`${name}.${ending}`);
  await download.saveAs(path);
  const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", path])), video = info.streams.find((s) => s.codec_type === "video"), audio = info.streams.find((s) => s.codec_type === "audio");
  return { path, video, audio, duration: Number(info.format.duration), frames: Number(video.nb_read_frames) };
}
export function color(path, time, x = "iw/2", y = "ih/2") {
  const [r, g, b] = rgb(path, time, x, y), on = (v) => (v > 170 ? 1 : v < 85 ? 0 : "?");
  return { "1,0,0": "red", "0,1,0": "green", "0,0,1": "blue", "1,1,0": "yellow", "1,1,1": "white", "0,0,0": "black" }[[on(r), on(g), on(b)].join()] || `${r},${g},${b}`;
}
export function loudness(path, from, long) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-ss", String(from), "-t", String(long), "-af", "pan=mono|c0=c0", "-f", "f32le", "-"], { maxBuffer: 1e9 }), data = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~3)));
  let sum = 0, crossings = 0;
  data.forEach((v, i) => { sum += v * v; if (i && data[i - 1] < 0 !== v < 0) crossings++; });
  return { level: Math.sqrt(sum / data.length), pitch: crossings / 2 / long };
}
export const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

// Measured in one step, because the timeline is drawn again while files are being read.
export const boxOf = (page, selector) => page.evaluate((s) => { const { x, y, width, height } = document.querySelector(s).getBoundingClientRect(); return { x, y, width, height }; }, selector);
