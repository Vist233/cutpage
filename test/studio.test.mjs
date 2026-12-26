// The studio of the skill with a real Chrome, over HTTP, as agents use it. Needs Chrome itself, so it runs only there.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

// The harness starts a browser, which nobody would end in a run without tests.
const chrome = (process.env.BROWSER || "chrome") === "chrome", { file, near } = chrome ? await import("./harness.mjs") : {};

const PORT = 4187, url = (action, who = "") => `http://127.0.0.1:${PORT}/${action}?as=${who}`;
const ask = async (action, who, body) => { const r = await fetch(url(action, who), { method: "POST", body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
const run = (who, tool, input) => ask("run", who, { tool, input });
let studio, folder;
async function open(page = process.env.STUDIO_PAGE || "cutpage.html") {
  folder = mkdtempSync(join(tmpdir(), "studio-")); for (const name of ["rgb.$", "tall.$", "white.png", "halves.png", "tone.wav"]) copyFileSync(file(name), join(folder, basename(file(name))));
  studio = spawn(process.execPath, [process.env.STUDIO || "skill/studio.mjs", folder, "--page", page, "--port", String(PORT)], { stdio: ["ignore", "pipe", "pipe"] }); let said = "";
  await new Promise((ready, failed) => { for (const s of [studio.stdout, studio.stderr]) s.on("data", (d) => { said += d; if (said.includes("cutpage is open")) ready(); }); studio.on("exit", (code) => failed(new Error(`the studio ended with ${code}: ${said}`))); });
}
const close = async () => { if (!studio || studio.exitCode !== null) return; const gone = new Promise((r) => studio.on("exit", r)); await ask("stop", "", {}).catch(() => studio.kill()); await gone; };
after(close);

if (chrome) {
  test("agents open files while others put clips on the timeline: nothing is lost, nothing is added", { timeout: 120_000 }, async () => {
    await open(); const first = await ask("files", "Ada", ["rgb.mp4"]); assert.deepEqual([first.status, first.files.length], [200, 1]);
    const placed = [], place = async () => { for (let i = 0; i < 12; i++) { const r = await run("Leo", "add", { file: "rgb.mp4", track: "clips", start: 0, end: 1 }); assert.equal(r.status, 200, r.error); placed.push(r.id); } }, sound = async () => { for (let i = 0; i < 6; i++) { const r = await run("Tom", "add", { file: "rgb.mp4", track: "music", at: i, start: 0, end: 1 }); assert.equal(r.status, 200, r.error); placed.push(r.id); } };
    const [, , one, two, three, none] = await Promise.all([place(), sound(), ask("files", "Ada", ["tall.mp4", "white.png"]), ask("files", "Mia", ["tone.wav", "halves.png", "rgb.mp4"]), ask("files", "Eva", ["white.png"]), ask("files", "Eva", [])]);
    for (const r of [one, two, three, none]) assert.equal(r.status, 200, r.error); assert.ok(one.files.some((f) => f.name === "tall.mp4") && one.files.some((f) => f.name === "white.png"), "the answer comes when the own files are open"); assert.ok(two.files.some((f) => f.name === "halves.png"));
    const p = await run("Ada", "get_project"); assert.equal(p.files.length, 7); assert.deepEqual([...p.clips, ...p.music].map((c) => c.id).sort(), placed.sort()); assert.deepEqual([p.clips.length, p.music.length], [12, 6]); near(p.length, 12, 0.1);
  });
  test("the studio says at once which file it could not open", { timeout: 60_000 }, async () => {
    writeFileSync(join(folder, "broken.mp4"), "no video"); writeFileSync(join(folder, "words.srt"), "1\n00:00:00,000 --> 00:00:01,000\nHi\n");
    const began = Date.now(), bad = await ask("files", "Ada", ["broken.mp4", "words.srt", "white.png"]); assert.equal(bad.status, 400); assert.match(bad.error, /broken\.mp4.*words\.srt/s); assert.ok(Date.now() - began < 20_000);
    assert.match((await ask("files", "Ada", ["not-there.mp4"])).error, /not-there\.mp4/); assert.match((await ask("files", "Ada", { a: 1 })).error, /list/); assert.equal((await ask("files", "Ada", ["white.png"])).status, 200, "the next call works"); const p = await run("Ada", "get_project"); assert.deepEqual([p.clips.length, p.texts.length], [12, 0]);
  });
  test("an agent that waits for the person keeps nobody else from opening files", { timeout: 60_000 }, async () => {
    const waits = run("Ada", "wait_for_person", { seconds: 12 }), hers = ask("files", "Ada", ["white.png"]); await new Promise((r) => setTimeout(r, 500)); const began = Date.now(), r = await ask("files", "Mia", ["white.png"]); assert.equal(r.status, 200); assert.ok(Date.now() - began < 6000, `${Date.now() - began} ms`); await waits; assert.equal((await hers).status, 200);
  });
  test("look, check, film, export and save still work in the studio", { timeout: 120_000 }, async () => {
    const film = await ask("film", "", { to: "work.mp4" }); assert.ok(film.running);
    // Concurrent /film start while already running must be refused cleanly
    const dupFilm = await ask("film", "", { to: "dup.mp4" }); assert.equal(dupFilm.status, 400); assert.match(dupFilm.error, /already running/);
    const seen = await run("Mia", "look", { count: 9 }); assert.ok(existsSync(seen.image)); assert.equal((await run("Mia", "check")).status, 200); await ask("film", "", { stop: true }); assert.ok(existsSync(join(folder, "work.mp4")));
    const out = await run("Ada", "export", { height: 720, rate: 30, name: "film" }); assert.equal(out.status, 200, out.error); assert.ok(existsSync(out.path)); await ask("save", "Ada", {}); assert.ok(existsSync(join(folder, "edit.json")));
  });
  test("studio /load round-trip, batch failedStep/remaining, and partial /files open", { timeout: 60_000 }, async () => {
    // Batch steps: step 0 succeeds, step 1 fails -> failedStep: 1, remaining: 1
    const batch = await ask("run", "Mia", { steps: [{ tool: "get_project" }, { tool: "no_such_tool" }, { tool: "get_project" }] });
    assert.equal(batch.status, 400);
    assert.equal(batch.done.length, 1);
    assert.equal(batch.failedStep, 1);
    assert.equal(batch.remaining, 1);
    assert.match(batch.error, /step 1 \(no_such_tool\)/);

    // Partial /files: existing file opens even when another is missing
    const beforeFiles = (await run("Mia", "get_project")).files.length;
    const partial = await ask("files", "Mia", ["white.png", "nope-missing.mp4"]);
    assert.equal(partial.status, 400);
    assert.deepEqual(partial.missing, ["nope-missing.mp4"]);
    assert.ok(partial.files.length > beforeFiles, "existing file must still open despite missing sibling");

    // /load with missing file returns 400 without mutating edit
    const badLoad = await ask("load", "Ada", { path: "no-such-edit.json" });
    assert.equal(badLoad.status, 400);

    // /save -> mutate -> /load restores full edit
    const savedBefore = await run("Ada", "get_project");
    await ask("save", "Ada", { path: "backup.json" });
    await run("Ada", "add_text", { text: "temporary", at: 0, length: 1 });
    assert.equal((await run("Ada", "get_project")).texts.length, savedBefore.texts.length + 1);
    const restored = await ask("load", "Ada", { path: "backup.json" });
    assert.equal(restored.status, 200, restored.error);
    assert.equal((await run("Ada", "get_project")).texts.length, savedBefore.texts.length);
    await close();
  });
  test("an old page is refused with words that help", { timeout: 60_000 }, async () => {
    const old = join(mkdtempSync(join(tmpdir(), "old-")), "cutpage.html"); writeFileSync(old, "<script>window.cutpage = { help: () => '' }</script>"); await assert.rejects(open(old), /older than this studio/);
  });
}
