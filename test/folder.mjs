// A real folder on the disk, opened in a real Chrome through its own question for permission. The "AI" here is a program that knows nothing but files.
// Needs Linux with a (virtual) screen, a window manager and xdotool: xvfb-run -a sh -c 'openbox & node --test test/folder.mjs'
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, copyFileSync, readdirSync, renameSync, appendFileSync, mkdirSync } from "node:fs";
import { execFileSync, execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { color, loudness, near } from "./harness.mjs";

let source, browser; const places = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
before(async () => {
  source = mkdtempSync(join(tmpdir(), "cutpage-source-")); const make = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
  make("-f", "lavfi", "-i", "color=red:s=320x180:r=30:d=2", "-f", "lavfi", "-i", "color=lime:s=320x180:r=30:d=2", "-f", "lavfi", "-i", "color=blue:s=320x180:r=30:d=2", "-f", "lavfi", "-i", "sine=440:d=6", "-filter_complex", "[0][1][2]concat=n=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", join(source, "rgb.mp4"));
  make("-f", "lavfi", "-i", "sine=880:d=20", join(source, "song.mp3")); make("-f", "lavfi", "-i", "color=black:s=320x180:r=30:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", join(source, "black.mp4"));
  browser = await chromium.launch({ channel: "chrome", headless: false, args: ["--no-sandbox"], ignoreDefaultArgs: ["--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"] });
});
// Only when the browser is gone: an open page still writes into its folder.
after(async () => { await browser?.close(); for (const place of [source, ...places]) rmSync(place, { recursive: true, force: true }); });

function newFolder(...names) { const place = mkdtempSync(join(tmpdir(), "my video-")); for (const n of names) copyFileSync(join(source, n), join(place, n)); places.push(place); return place; }
// Chrome's own question stands outside the page. It ignores an answer that comes less than about half a second after the last click or key, and it starts on "Cancel":
// so one click on its right button, seldom; the second round tries the keys. When the question is lost, the caller may offer the folder again.
async function allow(page, again, taken = () => page.locator("#folder").isDisabled()) {
  const key = (...a) => execFileSync("xdotool", a, { encoding: "utf8" }).trim();
  const click = () => { const front = key("getactivewindow"), width = Number(/WIDTH=(\d+)/.exec(key("getwindowgeometry", "--shell", front))[1]); key("mousemove", "--window", front, String(Math.round(width / 2) + 190), "186", "click", "1"); };
  for (let round = 0; round < 3; round++) {
    if (round) { lost(); await page.bringToFront(); if (again) await again(); }
    for (let i = 0; i < 4; i++) { await wait(1500); if (await taken()) return; if (round === 1) key("key", "--delay", "150", "Tab", "Return"); else click(); }
    await wait(2000); if (await taken()) return;
  }
  assert.fail("the browser never gave the folder");
}
// What stood on the screen when the question was lost: a picture and the names of the windows, for the log of the check.
function lost() {
  const run = (...a) => { try { return execFileSync(a[0], a.slice(1), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); } catch (e) { return `(${String(e.stderr || e.message).trim()})`; } };
  mkdirSync("lost", { recursive: true }); run("scrot", `lost/${Date.now()}.png`); const front = run("xdotool", "getactivewindow");
  console.log("question lost; in front:", front, run("xdotool", "getwindowname", front), "| all:", run("xdotool", "search", "--onlyvisible", "--name", ".").split("\n").map((w) => `${w} ${run("xdotool", "getwindowname", w)}`).join(", "));
  if (/^\d+$/.test(front)) run("xdotool", "windowactivate", front);
}
async function visit(t) {
  const context = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 780 }, acceptDownloads: true }), page = await context.newPage(), errors = []; t.after(() => context.close());
  page.on("pageerror", (e) => errors.push(String(e))); page.on("console", (m) => { if (["warning", "error"].includes(m.type()) && !m.text().includes("willReadFrequently")) errors.push(m.text()); });
  await page.goto(pathToFileURL("cutpage.html").href); return { page, errors, context };
}
// Like a hand: over the page until it shows that it takes the folder. Dropped at once on a slow computer, the browser opens the folder in a tab of its own.
async function drop(page, place) {
  const cdp = await page.context().newCDPSession(page), data = { items: [], files: [place], dragOperationsMask: 1 }, send = (type) => cdp.send("Input.dispatchDragEvent", { type, x: 600, y: 300, data });
  await send("dragEnter"); await until(async () => { await send("dragOver"); return page.evaluate(() => document.body.classList.contains("over")); }); await send("dragOver"); await send("drop");
}
async function open(t, place) { const v = await visit(t); await drop(v.page, place); await allow(v.page, async () => { await v.page.keyboard.press("Escape"); await drop(v.page, place); }); await v.page.evaluate(() => cutpage.watch(false)); await until(() => existsSync(join(place, "cutpage.json"))); return { ...v, place, ...hands(place) }; }
async function until(what, ms = 8000) { const end = Date.now() + ms; let last; while (Date.now() < end) { try { if (last = await what()) return last; } catch (e) { last = e; } await wait(50); } assert.fail(`it did not happen: ${what} ${last}`); }
// What an agent can do with files alone.
function hands(place) {
  const at = (...n) => join(place, ...n), edit = () => JSON.parse(readFileSync(at("cutpage.json"), "utf8"));
  const send = async (...steps) => { writeFileSync(at("cutpage-ai", "do.json"), JSON.stringify({ steps: steps.map(([tool, input]) => ({ tool, input })) })); await until(() => !existsSync(at("cutpage-ai", "do.json")), 40_000); return JSON.parse(readFileSync(at("cutpage-ai", "done.json"), "utf8")); };
  const problem = () => existsSync(at("cutpage-ai", "problem.txt")) && readFileSync(at("cutpage-ai", "problem.txt"), "utf8");
  return { at, edit, send, problem, change: (act) => { const e = edit(); act(e); writeFileSync(at("cutpage.json"), JSON.stringify(e)); } };
}
const seconds = async (page) => { const [m, s] = (await page.locator("#time").innerText()).split("/ ")[1].split(":"); return Number(m) * 60 + Number(s); };
const lasts = (page, s) => until(async () => Math.abs(await seconds(page) - s) < 0.06);

test("an AI with nothing but files looks, cuts, writes and exports; the person sees each step", async (t) => {
  const { page, errors, send, edit, at } = await open(t, newFolder("rgb.mp4", "song.mp3")); assert.equal(await page.locator(".file").count(), 2); assert.match(readFileSync(at("cutpage-ai", "HOW.md"), "utf8"), /do\.json[\s\S]*## cut_out/);
  const one = await send(["get_project"], ["add", { file: "rgb.mp4", track: "clips" }], ["look", { count: 6 }]); assert.deepEqual(one.answers[0].files.map((f) => f.name), ["rgb.mp4", "song.mp3"]); assert.equal(one.answers[2].picture, "cutpage-ai/look-1.jpg");
  const [w] = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width", "-of", "csv=p=0", at(one.answers[2].picture)]).toString().split("\n"); assert.ok(Number(w) > 600);
  assert.equal(edit().clips.length, 1); await lasts(page, 6);
  const two = await send(["cut_out", { ranges: [[1, 3]] }], ["add_text", { text: "Hi", at: 0, length: 1 }], ["add", { file: "song.mp3", track: "music", end: 4 }], ["export", { height: 720 }]); assert.deepEqual(two.answers.map((a) => a.error), [undefined, undefined, undefined, undefined]); assert.equal(two.answers[3].name, "finished/rgb-cut.mp4");
  const video = at("finished", "rgb-cut.mp4"); near(Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video])), 4, 0.1); assert.deepEqual([0.5, 1.5, 3].map((s) => color(video, s, "iw/2", "20")), ["red", "green", "blue"]); assert.ok(loudness(video, 1, 1).level > 0.02);
  assert.equal(await page.locator("dialog[open]").count(), 0); await page.locator("#scroll").click({ position: { x: 5, y: 8 } });
  const steps = await page.locator("#steps li button:first-child").allInnerTexts(); assert.equal(steps.length, 4, steps.join()); assert.match(steps.at(-1), /0:00\.0\s+Added\s+rgb\.mp4 · \+6\.0 s/); assert.match(steps[2], /0:01\.0\s+Cut out\s+.*−2\.0 s/); assert.deepEqual(errors, []);
});
test("a change of the file is seen at once, and the person's changes come back into the file", async (t) => {
  const { page, errors, change, edit, send, problem } = await open(t, newFolder("rgb.mp4")); await page.locator(".file").click(); await until(() => edit().clips.length === 1); const rev = edit().rev;
  const began = Date.now(); change((e) => { e.clips[0].end = 4; e.texts.push({ text: "New", at: 1, length: 2 }); }); await lasts(page, 4); assert.ok(Date.now() - began < 2500, `${Date.now() - began} ms`); assert.equal(await page.locator("#texts .item").innerText(), "New"); assert.ok(await page.locator("#clips .item.fresh").count());
  await until(() => edit().texts[0].id); assert.equal(edit().rev, rev + 1, "ids were filled in"); change((e) => { e.clips[0].end = 3; }); await lasts(page, 3); assert.equal(edit().rev, rev + 1, "a whole file stays as its writer left it"); change((e) => { e.clips[0].end = 2; }); await lasts(page, 2);
  await page.click("#undo"); await page.click("#undo"); await until(() => edit().clips[0].end === 4); await page.click("#redo"); await until(() => edit().clips[0].end === 3);
  assert.equal((await send(["undo"])).answers[0].length, 4); assert.equal(problem(), false); assert.deepEqual(errors, []);
});
test("what the person decides holds against tools and against the file", async (t) => {
  const { page, send, edit, change, problem } = await open(t, newFolder("rgb.mp4", "song.mp3")); await send(["add", { file: "rgb.mp4", track: "clips" }], ["add", { file: "song.mp3", track: "music", at: 1, end: 3 }]); const { id } = edit().music[0], clip = edit().clips[0].id;
  await page.locator("#music .item").click(); await page.locator("#side button", { hasText: "Only between" }).click(); await page.locator("#side").getByLabel("To second").fill("5"); await page.locator("#side").getByLabel("To second").blur(); await page.locator("#side").getByLabel("Note", { exact: true }).fill("softer"); await until(() => edit().music[0].note === "softer"); assert.deepEqual(edit().music[0].between, [1, 5]);
  assert.match((await send(["change", { id, at: 3 }])).answers[0].error, /between 1 and 5/); assert.match((await send(["remove", { ids: [id] }])).answers[0].error, /cannot be removed/); assert.equal(await page.locator("#music .item").count(), 1);
  const good = await send(["change", { id, at: 2, volume: 0.2 }], ["note_done", { id }], ["get_project"]); assert.equal(good.answers[0].error, undefined); assert.equal(good.answers[2].music[0].note, undefined); assert.deepEqual(good.answers[2].music[0].between, [1, 5]);
  change((e) => { e.music[0].at = 0; }); assert.match(await until(problem), /between 1 and 5/); await until(() => edit().music[0].at === 2);
  await page.locator("#clips .item").click(); await page.locator("#side button", { hasText: "Mute" }).click(); await page.locator("#side button", { hasText: "Keep as is" }).click(); await until(() => edit().clips[0].keep && edit().clips[0].silent);
  for (const step of [["change", { id: clip, volume: 1 }], ["cut_out", { ranges: [[1, 2]] }], ["split", { time: 2 }]]) assert.match((await send(step)).answers[0].error, /stay as it is|switched off/, step[0]); assert.equal(await seconds(page), 6);
  change((e) => { e.texts.push({ text: "ok", at: 0, length: 1 }); }); await until(() => !problem() && edit().texts[0]?.id);
});
test("old, broken and half-written files do no harm", async (t) => {
  const { page, edit, at, problem, change, send } = await open(t, newFolder("rgb.mp4")); await send(["add", { file: "rgb.mp4", track: "clips" }]); const old = readFileSync(at("cutpage.json"), "utf8");
  await page.locator("#clips .item").click(); await page.locator("#side button", { hasText: "Mute" }).click(); await until(() => edit().clips[0].silent); writeFileSync(at("cutpage.json"), old.replace('"end":6', '"end":2')); assert.match(await until(problem), /since you read it/); await until(() => edit().clips[0].silent); assert.equal(await seconds(page), 6); assert.match(readFileSync(at("cutpage-ai", "refused.json"), "utf8"), /"end":2/);
  const now = readFileSync(at("cutpage.json"), "utf8").replace(/"end":6/, '"end":3'); writeFileSync(at("cutpage.json"), now.slice(0, 60)); await wait(500); assert.equal(await seconds(page), 6); writeFileSync(at("cutpage.json"), now); await lasts(page, 3); await until(() => !problem());
  writeFileSync(at("cutpage.json"), "{ nonsense"); assert.match(await until(problem), /not JSON/); await until(() => edit().clips[0].end === 3); change((e) => { e.clips[0].file = "gone.mp4"; }); await until(() => /no file "gone\.mp4"/.test(problem()));
  writeFileSync(at("cutpage-ai", "do.json"), "[1]"); await until(() => !existsSync(at("cutpage-ai", "do.json"))); assert.match(readFileSync(at("cutpage-ai", "done.json"), "utf8"), /must look like/); const stopped = await send(["get_project"], ["fly"], ["undo"]); assert.equal(stopped.notDone, 1); assert.match(stopped.answers[1].error, /no tool "fly"/); assert.equal(await seconds(page), 3);
});
test("new videos in the folder appear when they are whole; dropped ones are copied in", async (t) => {
  const { page, at, errors } = await open(t, newFolder()); assert.equal(await page.locator("#empty h1").innerText(), "Drop videos here"); const all = readFileSync(join(source, "rgb.mp4")); writeFileSync(at("slow.mp4"), all.subarray(0, 2000)); for (let i = 1; i < 12; i++) { await wait(300); appendFileSync(at("slow.mp4"), all.subarray(2000 * i, 2000 * (i + 1))); } appendFileSync(at("slow.mp4"), all.subarray(24000)); await page.locator(".file", { hasText: "slow.mp4" }).waitFor(); assert.match(await page.locator(".file").innerText(), /0:06/);
  await page.setInputFiles("#file", join(source, "song.mp3")); await until(() => existsSync(at("song.mp3"))); await page.locator("#music .item").waitFor(); assert.deepEqual(readFileSync(at("song.mp3")), readFileSync(join(source, "song.mp3"))); await page.setInputFiles("#file", join(source, "song.mp3")); await until(async () => (await page.locator("#music .item").count()) === 2); assert.equal(readdirSync(at(".")).filter((n) => /song/.test(n)).length, 1, "the same file is not copied twice"); assert.deepEqual(errors, []);
});
test("the check finds a black end, missing sound and a text too fast", async (t) => {
  const { send } = await open(t, newFolder("rgb.mp4", "black.mp4")); await send(["add", { file: "rgb.mp4", track: "clips", end: 4 }]); const fine = (await send(["check"])).answers[0]; assert.deepEqual(fine.blackPicturesAt, []); assert.equal(fine.cutsInTheMiddleOfSound.length, 1); assert.deepEqual(fine.silentForTwoSecondsOrMore, []);
  await send(["add", { file: "black.mp4", track: "clips" }], ["add_text", { text: "A very long sentence that nobody can read in this time", at: 0, length: 0.5 }]); const bad = (await send(["check"])).answers[0]; assert.equal(bad.length, 7); assert.ok(bad.blackPicturesAt.length >= 2 && bad.blackPicturesAt.every((s) => s > 4)); near(bad.silentForTwoSecondsOrMore[0][0], 4, 0.15); assert.match(bad.texts[0].what, /too fast/);
});
test("the person takes back what the AI did, one step or all", async (t) => {
  const { page, send, edit } = await open(t, newFolder("rgb.mp4")); await page.locator(".file").click(); await until(() => edit().clips.length === 1); await send(["cut_out", { ranges: [[0, 1]] }], ["cut_out", { ranges: [[0, 1]] }], ["set_shape", { ratio: "1:1" }]); await lasts(page, 4); await page.locator("#scroll").click({ position: { x: 5, y: 8 } });
  await page.locator("#steps li").nth(1).getByLabel("Undo from here").click(); await lasts(page, 5); await until(() => edit().ratio === "16:9"); await page.locator("#steps button", { hasText: "Undo all" }).click(); await lasts(page, 6); assert.equal(await page.locator("#steps").count(), 0); await page.click("#undo"); await lasts(page, 5);
  await send(["cut_out", { ranges: [[0, 1]] }]); await page.locator("#steps button", { hasText: "Keep" }).click(); assert.equal(await page.locator(".item.fresh").count(), 0); await lasts(page, 4);
});
test("many steps of one kind are one line that unfolds; a letter written during a long step is not lost", async (t) => {
  const { page, send, at } = await open(t, newFolder("rgb.mp4")); await send(["add", { file: "rgb.mp4", track: "clips" }], ...[0, 1, 2, 3].map((i) => ["add_text", { text: `T${i}`, at: i, length: 1 }]));
  assert.equal(await page.locator("#steps li").count(), 2); assert.match(await page.locator("#steps li").first().innerText(), /Text\s+4 places/); await page.locator("#steps li button").first().click(); assert.equal(await page.locator("#steps li.part").count(), 4);
  await page.locator("#steps li").first().getByLabel("Undo from here").click(); assert.equal(await page.locator("#texts .item").count(), 0); assert.equal(await page.locator("#clips .item").count(), 1);
  const letter = at("cutpage-ai", "do.json"), put = (steps) => writeFileSync(letter, JSON.stringify({ steps })); put([{ tool: "look", input: { count: 30 } }, { tool: "find_scenes", input: { file: "rgb.mp4" } }, { tool: "look", input: { count: 29 } }]); await page.locator("#agent").waitFor(); await wait(450); put([{ tool: "set_shape", input: { ratio: "1:1" } }]);
  await until(() => !existsSync(letter), 20_000); assert.equal(JSON.parse(readFileSync(at("cutpage-ai", "done.json"), "utf8")).answers[0].tool, "set_shape");
});
test("three agents with letters of their own work at once; one waits for the person meanwhile", async (t) => {
  const { page, at, send, edit } = await open(t, newFolder("rgb.mp4")); await send(["add", { file: "rgb.mp4", track: "clips" }]);
  const box = (kind, who) => at("cutpage-ai", `${kind}-${who}.json`), put = (who, ...steps) => writeFileSync(box("do", who), JSON.stringify({ steps })), answer = async (who) => { await until(() => !existsSync(box("do", who)), 20_000); return JSON.parse(readFileSync(box("done", who), "utf8")).answers; };
  put("Ada", { tool: "wait_for_person" }); put("Mia", { tool: "add_text", input: { text: "Mia", at: 0, length: 1 } }, { tool: "look", input: { count: 2 } }); put("Leo", { tool: "split", input: { time: 3 } }, { tool: "look", input: { count: 2 } });
  const [mia, leo] = [await answer("Mia"), await answer("Leo")]; assert.ok(mia.every((x) => !x.error) && leo.every((x) => !x.error)); assert.notEqual(mia[1].picture, leo[1].picture); assert.ok(existsSync(at(mia[1].picture))); assert.ok(existsSync(box("do", "Ada")));
  await until(() => edit().texts.length === 1 && edit().clips.length === 2); await page.fill("#wish", "red only"); await page.click("#tell"); const [ada] = await answer("Ada"); assert.deepEqual([ada.said, ada.wish], [true, "red only"]);
});
test("fields written beside the tool's name are taken as its input", async (t) => {
  const { place, page, edit } = await open(t, newFolder("rgb.mp4")), letter = join(place, "cutpage-ai/do.json"); writeFileSync(letter, JSON.stringify({ steps: [{ tool: "add", file: "rgb.mp4", track: "clips", end: 4 }, { tool: "get_project" }] })); await until(() => !existsSync(letter)); await lasts(page, 4); assert.equal(edit().clips.length, 1);
});
test("opened again after a reload", async (t) => {
  const { page, send, edit } = await open(t, newFolder("rgb.mp4")); await send(["add", { file: "rgb.mp4", track: "clips", end: 5 }]); await page.reload(); await until(async () => (await page.locator("#folder").isDisabled()) || /^Go on with my video-/.test(await page.locator("#folder").innerText())); await wait(1500); if (await page.locator("#folder").isEnabled()) { await page.click("#folder"); await allow(page); } await lasts(page, 5); assert.equal(edit().clips.length, 1);
 
});
test("an edit that cannot be read is not overwritten", async (t) => {
  const place = newFolder("rgb.mp4"), text = '{"clips":[{"file":"lost.mp4","start":0,"end":1}]}'; writeFileSync(join(place, "cutpage.json"), text); const { page } = await visit(t); await drop(page, place); await allow(page, () => drop(page, place), () => page.locator("#message", { hasText: 'no file "lost.mp4"' }).isVisible()); await wait(1500); assert.equal(readFileSync(join(place, "cutpage.json"), "utf8"), text); assert.equal(await page.locator("#folder").isDisabled(), false);
});

// A real AI that has a shell in the folder, eyes for pictures, and HOW.md; nothing else. It runs only when asked for, on a machine that may be thrown away, because the model's commands are executed:
// MODELS=particle-ai/particle-1:free TALK=english.m4a, a recording in which "open the settings" is said twice. SERVICE and PAUSE (ms between questions) choose another service. The free models need no key; what they look at goes to that service.
for (const model of process.env.MODELS?.split(",") || []) test(`${model} cuts out a slip, with nothing but files`, { timeout: 780_000 }, async (t) => {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30", "-i", process.env.TALK, "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", join(source, "talk.mp4")]);
  const { place, edit, page, send } = await open(t, newFolder("talk.mp4", "song.mp3"));
  const tool = (name, description, key) => ({ type: "function", function: { name, description, parameters: { type: "object", properties: { [key]: { type: "string" } }, required: [key] } } });
  const tools = [tool("shell", "Runs a shell command in the folder and returns what it prints.", "command"), tool("see", "Shows you a picture file of the folder.", "path")];
  const messages = [{ role: "system", content: "You are an agent that works in a folder on the person's computer. Work until the task is done, then say so in one sentence." },
    { role: "user", content: `Edit a video for me. My folder is open in the video editor cutpage. Read cutpage-ai/HOW.md first; it explains how you edit there. talk.mp4 is my talk. I said one sentence twice because of a slip: cut out the first, spoiled try and leave everything else. Then put song.mp3 under it, softer while I speak, not longer than the video, and add subtitles. Do not export.` }];
  let steps = 0;
  for (; steps < 40; steps++) {
    if (steps) await wait(Number(process.env.PAUSE) || 0);
    let said; for (let i = 0; !said; i++) { const r = await fetch(process.env.SERVICE || "https://api.kilo.ai/api/gateway/chat/completions", { method: "POST", signal: AbortSignal.timeout(120_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, messages, tools }) }).catch((e) => e), body = await r.json?.().catch(() => ({})); said = body?.choices?.[0]?.message; if (!said) { if (i === 4) throw new Error(`no answer: ${r.status || r.message} ${JSON.stringify(body)?.slice(0, 200)}`); await wait(4000 * (i + 1)); } }
    messages.push({ role: "assistant", content: said.content || "", ...(said.tool_calls?.length ? { tool_calls: said.tool_calls } : {}) });
    if (!said.tool_calls?.length) { console.log("says:", (said.content || "").replace(/\s+/g, " ").slice(0, 400)); break; }
    const pictures = [];
    for (const { id, function: f } of said.tool_calls) {
      let out; try { const input = JSON.parse(f.arguments); if (f.name === "see") { pictures.push(`data:image/jpeg;base64,${readFileSync(join(place, input.path)).toString("base64")}`); out = "see the next message"; } else out = await new Promise((done) => execFile("sh", ["-c", input.command], { cwd: place, timeout: 150_000, maxBuffer: 1e8, env: { PATH: process.env.PATH, HOME: place } }, (e, a, b) => done(`${a}${b}${e ? `\n(exit ${e.code})` : ""}`))); } catch (e) { out = `error: ${e.message}`; }
      console.log(`[${steps}] ${f.name} ${f.arguments.slice(0, 420)}\n      -> ${out.replace(/\s+/g, " ").slice(0, 260)}`); messages.push({ role: "tool", tool_call_id: id, content: out.slice(0, 40_000) });
    }
    if (pictures.length) messages.push({ role: "user", content: pictures.map((url) => ({ type: "image_url", image_url: { url } })) });
  }
  const p = edit(), said = (await send(["transcribe", { language: "english" }])).answers[0].sentences.map((s) => s[2]).join(" "); console.log(`${steps} rounds; now it says: ${said}`); console.log(JSON.stringify(p).slice(0, 1500));
  assert.equal(said.match(/open the settings/gi)?.length, 1, "the slip is gone, the good try is there"); assert.match(said, /language/i); assert.ok(p.texts.length >= 1 && p.music.length === 1); assert.ok(p.music[0].curve?.length, "the music is lowered"); const long = await seconds(page); assert.ok(p.texts.every((x) => x.at + x.length <= long + 0.1)); assert.ok(p.music[0].at + p.music[0].end - p.music[0].start <= long + 0.3, "the music ends with the video");
});

test("files an agent opens are copied into the folder once, and a shape the person chose stays", async (t) => {
  const place = newFolder(); writeFileSync(join(place, "cutpage.json"), JSON.stringify({ rev: 1, ratio: "1:1", wish: "", notes: [], clips: [], overlays: [], music: [], texts: [{ text: "Hi", at: 0, length: 2 }] }));
  const { page, errors, at, edit } = await open(t, place), bring = async (...names) => { const had = await page.evaluate(() => Number(document.querySelector("#bring").dataset.done ?? 0)); await page.setInputFiles("#bring", names.map((n) => join(source, n))); await page.waitForFunction((n) => Number(document.querySelector("#bring").dataset.done) > n, had); };
  assert.equal(edit().ratio, "1:1"); assert.ok(await page.locator("#empty").isVisible()); await bring("rgb.mp4", "song.mp3"); assert.ok(await page.locator("#empty").isHidden()); assert.ok(await page.locator("#text").isEnabled()); await bring("rgb.mp4"); await wait(1500);
  assert.ok(existsSync(at("rgb.mp4")) && existsSync(at("song.mp3"))); assert.equal(await page.locator(".file").count(), 2); assert.deepEqual([edit().ratio, edit().clips.length, edit().music.length, edit().texts.length], ["1:1", 0, 0, 1]); assert.deepEqual(errors, []);
});

test("a new file, an outside edit and a closed folder come between nobody's words", async (t) => {
  const { page, errors, change, edit, place, send } = await open(t, newFolder("rgb.mp4")); await send(["add", { file: "rgb.mp4", track: "clips" }]); await page.locator("#clips .item").click(); await page.locator('#side [data-key="note"]').click();
  const typing = page.keyboard.type("forty letters without any interruption ok", { delay: 110 }); await wait(600); copyFileSync(join(source, "black.mp4"), join(place, "black.mp4")); await typing; assert.equal(await page.inputValue('#side [data-key="note"]'), "forty letters without any interruption ok"); await until(async () => (await page.locator(".file").count()) === 2);
  // Letters are answered while the person holds something.
  const [x, y] = await page.locator("#ruler").evaluate((e) => { const b = e.getBoundingClientRect(); return [b.x + 200, b.y + 8]; }); await page.mouse.move(x, y); await page.mouse.down(); await until(() => edit().clips[0].note?.endsWith("ok")); change((e) => { e.clips[0].volume = 0.5; }); await wait(1200); assert.equal((await send(["get_project"])).answers[0].clips.length, 1); assert.notEqual((await page.evaluate(() => cutpage.run("get_project"))).clips[0].volume, 0.5); await page.mouse.up(); await until(async () => (await page.evaluate(() => cutpage.run("get_project"))).clips[0].volume === 0.5);
  // The folder is closed with an outside edit still waiting for the hand.
  const box = await page.locator("#fresh").boundingBox(); await page.mouse.move(box.x + 5, box.y + 5); await page.mouse.down(); change((e) => { e.clips[0].volume = 0.7; }); await wait(1200); await page.mouse.up(); await until(async () => !(await page.locator(".file").count())); await wait(1500); assert.equal(await page.locator("#clips .item").count(), 0); assert.deepEqual(errors, []);
});

test("an outside edit without rev does not overwrite what the person types meanwhile, and never reaches another folder", async (t) => {
  const { page, errors, at, edit, problem } = await open(t, newFolder("rgb.mp4")); await page.click("#wish"); await page.keyboard.type("my own ", { delay: 60 }); await wait(1300);
  const typing = page.keyboard.type("wish for this film, typed without a pause", { delay: 90 }); await wait(500); writeFileSync(at("cutpage.json"), JSON.stringify({ ratio: "1:1", wish: "agent", notes: [], clips: [], overlays: [], texts: [], music: [] })); await typing; await until(problem, 12_000);
  const p = await page.evaluate(() => cutpage.run("get_project")); assert.deepEqual([p.wish, p.ratio], ["my own wish for this film, typed without a pause", "16:9"]);
  await until(() => edit().wish === p.wish); // like an agent: write again only when the page's own version is back in the file
  // The first folder is read slowly while the person closes it and opens another.
  const other = newFolder("rgb.mp4"); await page.evaluate(() => { const { text } = Blob.prototype; window.late = 0; Blob.prototype.text = async function () { const words = await text.call(this); if (words.includes("from the first")) { window.late++; await new Promise((r) => setTimeout(r, 2500)); } return words; }; });
  writeFileSync(at("cutpage.json"), JSON.stringify({ ratio: "1:1", wish: "from the first", notes: [], clips: [], overlays: [], texts: [], music: [] })); await page.waitForFunction(() => window.late); await page.click("#fresh"); await until(async () => !(await page.locator(".file").count())); await drop(page, other); await allow(page); await wait(4000); const q = await page.evaluate(() => cutpage.run("get_project")); assert.deepEqual([q.wish ?? "", q.ratio], ["", "16:9"]); assert.deepEqual(errors, []);
});
