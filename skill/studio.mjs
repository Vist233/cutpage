#!/usr/bin/env node
// Opens cutpage in a real Chrome for agents that work without a person, takes their steps over HTTP, and films the page.
// node studio.mjs FOLDER [--page cutpage.html] [--port 4142] [--lang en-US] [--show]     needs Chrome, ffmpeg and `npm install playwright-core`
//   curl -s 'localhost:4142/run?as=Mia' -d '{"tool": "get_project"}'            one step, or {"steps": [...]}; pictures are saved, their path comes back
//   curl -s 'localhost:4142/files?as=Mia' -d '["a.mp4"]'                       opens files of FOLDER; they are not on the timeline yet
//   curl -s localhost:4142/film -d '{"to": "work.mp4"}'   and   -d '{"stop": true}'      films the page, 1920x1080, with all pointers
//   curl -s 'localhost:4142/save?as=Mia'      writes FOLDER/edit.json;      curl -s localhost:4142/picture      a picture of the page
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";

const words = process.argv.slice(2), flag = (name) => { const i = words.indexOf(`--${name}`); return i < 0 ? undefined : words.splice(i, 2)[1]; };
const show = words.includes("--show") && words.splice(words.indexOf("--show"), 1), port = Number(flag("port") ?? 4142), locale = flag("lang") ?? "en-US", given = flag("page"), folder = resolve(words[0] ?? ".");
const LATEST = "https://github.com/Vist233/cutpage/releases/latest/download/cutpage.html", RATE = 30, WIDTH = 1920, HEIGHT = 1080, SCALE = 1.5;
// Otherwise the steps would go to the studio that already runs there, on another folder.
await new Promise((free, taken) => { const probe = createServer().once("error", taken).listen(port, "127.0.0.1", () => probe.close(free)); }).catch(() => {
  console.error(`Port ${port} is taken, probably by another studio. End that one with: curl -s localhost:${port}/stop -d '{}'   or choose another port: --port ${port + 1}`); process.exit(1);
});
mkdirSync(join(folder, "pictures"), { recursive: true });
const file = resolve(given ?? join(folder, "cutpage.html")), inside = (name) => (isAbsolute(name) ? name : join(folder, name));
if (!existsSync(file)) { const r = await fetch(LATEST); if (!r.ok) throw new Error(`cutpage could not be fetched: ${r.status}`); writeFileSync(file, Buffer.from(await r.arrayBuffer())); }

const context = await chromium.launchPersistentContext(join(folder, ".chrome"), { channel: "chrome", headless: !show, locale, acceptDownloads: true, viewport: { width: WIDTH / SCALE, height: HEIGHT / SCALE }, deviceScaleFactor: SCALE, args: ["--autoplay-policy=no-user-gesture-required"] });
const page = context.pages()[0] ?? (await context.newPage()), saved = [];
page.on("download", async (d) => { const to = join(folder, d.suggestedFilename()); await d.saveAs(to); saved.push(to); });
await page.goto(pathToFileURL(file).href); await page.waitForFunction(() => window.cutpage);
if (!(await page.locator("#bring").count())) { await context.close(); console.error(`${file} is older than this studio. Delete it and start again; the latest one is fetched.`); process.exit(1); }
writeFileSync(join(folder, "TOOLS.md"), await page.evaluate(() => window.cutpage.help())); // always fits the version that is open

let pictures = 0, camera = null;
const LOOKS = new Set(["get_project", "look", "listen", "transcribe", "find_scenes", "find_beats", "check", "go_to", "play", "wait_for_person", "undo", "set_shape", "export"]);
const project = (as) => page.evaluate((who) => window.cutpage.run("get_project", {}, { as: who }), as);
// While the camera runs, the picture goes to where something was changed; otherwise the film shows the same picture for minutes.
async function follow(input, answer, as) {
  const id = answer?.id ?? answer?.rightPart ?? input.id; let time = input.at ?? input.time;
  if (time === undefined && id) { const p = await project(as); time = [...p.clips, ...p.overlays, ...p.texts, ...p.music].find((x) => x.id === id)?.at; }
  if (time !== undefined) await page.evaluate(([t, who]) => window.cutpage.run("go_to", { time: t }, { as: who }), [time + 0.1, as]).catch(() => {});
}
async function step({ tool, input = {} }, as) {
  const before = saved.length, answer = await page.evaluate(([t, i, who]) => window.cutpage.run(t, i, { as: who }), [tool, input, as]);
  if (tool === "export") { for (let i = 0; i < 100 && saved.length === before; i++) await page.waitForTimeout(100); return { ...answer, path: saved.at(-1) }; }
  if (camera && !LOOKS.has(tool)) await follow(input, answer, as);
  for (const [key, value] of Object.entries(answer ?? {})) if (typeof value === "string" && value.startsWith("data:image/")) { const to = join(folder, "pictures", `${as || "look"}-${++pictures}.jpg`); writeFileSync(to, Buffer.from(value.slice(value.indexOf(",") + 1), "base64")); answer[key] = to; }
  return answer;
}
// Chrome sends a picture only when something changes; the film needs one for every frame, so the last one is repeated.
async function film({ to, stop }) {
  if (stop) { if (!camera) throw new Error("The camera is not running."); const { cdp, out, timer, name } = camera; camera = null; clearInterval(timer); await cdp.send("Page.stopScreencast"); out.stdin.end(); await new Promise((r) => out.on("exit", r)); return { film: name }; }
  if (camera) throw new Error(`The camera is already running: ${camera.name}`);
  const name = inside(to ?? "work.mp4"), cdp = await context.newCDPSession(page), began = Date.now(); let last = await page.screenshot({ type: "jpeg", quality: 92 }), written = 0;
  const out = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", RATE, "-i", "-", "-vf", `scale=${WIDTH}:${HEIGHT}:in_range=pc:out_range=tv,format=yuv420p`, "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-movflags", "+faststart", name].map(String), { stdio: ["pipe", "ignore", "inherit"] });
  cdp.on("Page.screencastFrame", ({ data, sessionId }) => { last = Buffer.from(data, "base64"); cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {}); });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: WIDTH, maxHeight: HEIGHT });
  camera = { cdp, out, name, timer: setInterval(() => { for (const due = ((Date.now() - began) / 1000) * RATE; written < due; written++) out.stdin.write(last); }, 1000 / RATE) };
  return { film: name, running: true };
}
let opening = Promise.resolve();
async function bring(names) {
  const rounds = () => page.evaluate(() => Number(document.querySelector("#bring").dataset.done ?? 0)), before = await rounds();
  await page.setInputFiles("#bring", names.map(inside));
  await page.waitForFunction((n) => Number(document.querySelector("#bring").dataset.done ?? 0) > n, before, { timeout: 600_000 });
  return JSON.parse(await page.evaluate(() => document.querySelector("#bring").dataset.problems));
}
const actions = {
  async run(body, as) { const steps = Array.isArray(body) ? body : body.steps ?? [body], done = []; for (const s of steps) { try { done.push(await step(s, as)); } catch (error) { return { done, error: `${s.tool}: ${error.message.replace(/^page\.evaluate: (Error: )?/, "").split("\n    at ")[0]}` }; } } return Array.isArray(body) || body.steps ? { done } : done[0]; },
  async files(names, as) {
    if (!Array.isArray(names) || names.some((n) => typeof n !== "string")) throw new Error('Send a list of file names: ["a.mp4", "title.png"]');
    await project(as); // the person may have stopped everybody: then nothing is opened
    // One call after the other: the page tells when a round is finished, not whose it was. Only this part waits, not the steps of an agent.
    const mine = opening.then(() => (names.length ? bring(names) : [])); opening = mine.catch(() => {});
    const problems = await mine, now = await project(as).catch(() => null), files = now?.files ?? `${names.length - problems.length} opened; the person has stopped the agents meanwhile`;
    return problems.length ? { files, error: `Not opened: ${problems.join("; ")}` } : { files };
  },
  film, async save(body, as) { const to = join(folder, "edit.json"); writeFileSync(to, JSON.stringify(await project(as), null, 1)); return { saved: to }; },
  async picture() { const to = join(folder, "pictures", `page-${++pictures}.png`); await page.screenshot({ path: to }); return { picture: to }; },
  async stop() { if (camera) await film({ stop: true }); setTimeout(() => context.close().then(() => process.exit(0)), 100); return { stopped: true }; },
};
createServer(async (request, response) => {
  const url = new URL(request.url, "http://x"), action = actions[url.pathname.slice(1)]; let text = "", status = 200, value;
  for await (const part of request) text += part;
  try { if (request.headers.origin) throw new Error("Only programs on this computer may ask."); if (!action) throw new Error(`There is: ${Object.keys(actions).join(", ")}`); value = await action(text ? JSON.parse(text) : {}, url.searchParams.get("as") ?? ""); if (value?.error) status = 400; } catch (error) { status = 400; value = { error: error.message }; }
  response.writeHead(status, { "content-type": "application/json" }); response.end(`${JSON.stringify(value, null, 1)}\n`);
}).listen(port, "127.0.0.1", () => console.log(`cutpage is open. Steps go to http://localhost:${port}/run?as=NAME ; finished videos and pictures come to ${folder}`));
process.on("SIGTERM", () => actions.stop()); process.on("SIGINT", () => actions.stop());
