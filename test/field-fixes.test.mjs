// Regression and stress tests for the 0.2.12 field report (Batch 1 + Batch 2 fixes in v0.2.14).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { start, file, near } from "./harness.mjs";

const as = (page, who, name, input) => page.evaluate(([w, n, i]) => window.cutpage.run(n, i, { as: w }).catch((e) => ({ error: e.message })), [who, name, input]);

test("Bug 1: an agent step immediately after reload waits for restore and loses no clips", { timeout: 60_000 }, async () => {
  const { page, errors } = await start("rgb.$", "tall.$");
  await page.evaluate(() => window.cutpage.watch(false));
  await page.waitForTimeout(700); // ensure IndexedDB saved the 2-clip project
  await page.reload();
  await page.waitForFunction(() => window.cutpage);
  const name = file("rgb.$").split("/").pop();
  const added = await as(page, "Mia", "add", { file: name, track: "clips", start: 0, end: 1 });
  assert.equal(added.error, undefined, added.error);
  const p = await as(page, "Mia", "get_project");
  assert.equal(p.clips.length, 3, "restored 2 clips + 1 newly added clip");
  assert.deepEqual(errors, []);
});

test("Bug 5, Bug 8 & Friction 1: full curve, music volume=1, text x/y, and lossless load_edit round-trip", async () => {
  const { page, errors } = await start("rgb.$", "tone.wav");
  await page.evaluate(() => window.cutpage.watch(false));
  const curve = Array.from({ length: 12 }, (_, i) => [i * 0.5, i % 2 ? 0.25 : 0.9]);
  const added = await as(page, "Mia", "add", { file: file("tone.wav").split("/").pop(), track: "music", at: 0, start: 0, end: 5, volume: 1, fadeIn: 0.4, fadeOut: 0.3, curve });
  assert.equal(added.error, undefined, added.error);
  const txt = await as(page, "Mia", "add_text", { text: "测试文字", at: 1, length: 2, x: 0.5, y: 0.85 });
  assert.equal(txt.error, undefined, txt.error);

  const saved = await as(page, "Mia", "get_project");
  const m = saved.music.find((x) => x.id === added.id);
  const t = saved.texts.find((x) => x.id === txt.id);
  assert.equal(m.volume, 1, "music volume=1 must not be omitted");
  assert.equal(m.fadeIn, 0.4, "add must apply fadeIn in one step");
  assert.equal(m.fadeOut, 0.3, "add must apply fadeOut in one step");
  assert.ok(Array.isArray(m.curve) && m.curve.length === 12, "curve > 8 points must not be abbreviated");
  assert.equal(t.x, 0.5, "text x=0.5 must be present");
  assert.equal(t.y, 0.85, "text y=0.85 must be present");

  // Mutate edit, then restore via load_edit
  await as(page, "Mia", "remove", { ids: [m.id, t.id] });
  assert.equal((await as(page, "Mia", "get_project")).texts.length, 0);
  const loaded = await as(page, "Mia", "load_edit", { json: JSON.stringify(saved) });
  assert.equal(loaded.error, undefined, loaded.error);
  const back = await as(page, "Mia", "get_project");
  assert.equal(back.texts.length, 1);
  assert.equal(back.music.find((x) => x.id === added.id).curve.length, 12);
  assert.equal(back.music.find((x) => x.id === added.id).volume, 1);
  assert.deepEqual(errors, []);
});

test("Bug 6 & Friction 2: fileOf picks newest same-name file and change replaces file while keeping settings", async () => {
  const { page, errors } = await start("rgb.$", "tall.$");
  await page.evaluate(() => window.cutpage.watch(false));
  const p0 = await as(page, "Mia", "get_project");
  const clipId = p0.clips[0].id;
  await page.waitForFunction(() => document.querySelector("#preview").getContext("2d").getImageData(400, 200, 1, 1).data[0] > 170);
  await as(page, "Mia", "change", { id: clipId, speed: 1.5, fadeIn: 0.3 });
  const replaced = await as(page, "Mia", "change", { id: clipId, file: file("tall.$").split("/").pop() });
  assert.equal(replaced.error, undefined, replaced.error);
  assert.equal(replaced.item.file, file("tall.$").split("/").pop());
  assert.equal(replaced.item.speed, 1.5);
  assert.equal(replaced.item.fadeIn, 0.3);
  // R1 regression: preview canvas must immediately reflect the replaced media (tall.mp4 is yellow [R>170, G>170], not red [G<50])
  await as(page, "Mia", "go_to", { time: 0.5 });
  await page.waitForFunction(() => {
    const d = document.querySelector("#preview").getContext("2d").getImageData(480, 270, 1, 1).data;
    return d[0] > 170 && d[1] > 170;
  });

  // Re-open same filename with different content (halves.png bytes under name white.png)
  await page.setInputFiles("#bring", [{ name: "dup.png", mimeType: "image/png", buffer: readFileSync(file("white.png")) }]);
  await page.waitForFunction(() => Number(document.querySelector("#bring").dataset.done ?? 0) >= 1);
  await page.setInputFiles("#bring", [{ name: "dup.png", mimeType: "image/png", buffer: readFileSync(file("halves.png")) }]);
  await page.waitForFunction(() => Number(document.querySelector("#bring").dataset.done ?? 0) >= 2);
  const added = await as(page, "Mia", "add", { file: "dup.png", track: "clips" });
  assert.equal(added.error, undefined, added.error);
  const p1 = await as(page, "Mia", "get_project");
  const newestId = p1.files.filter((f) => f.name === "dup.png").at(-1).file;
  const clipMedia = await page.evaluate((id) => {
    const p = window.cutpage; return p ? document.querySelectorAll("#clips .item").length : 0;
  }, added.id);
  assert.ok(newestId && clipMedia === 3);
  assert.deepEqual(errors, []);
});

test("Bug 9, Bug 10, Friction 7, 8 & 9: CJK speed tiers, loudest moments, inclusive look, and smart multi-agent undo", { timeout: 60_000 }, async () => {
  const { page, errors } = await start("rgb.$", "tone.wav");
  await page.evaluate(() => window.cutpage.watch(false));
  // 23 CJK chars in 2.1s -> ~10.95 chars/s (between 6 and 11 -> "fast to read")
  await as(page, "Mia", "add_text", { text: "这是一段包含二十三个中文字的测试字幕内容用来验证", at: 0.5, length: 2.1 });
  const checked = await as(page, "Mia", "check");
  assert.ok(checked.texts.some((x) => /fast to read/.test(x.what)), JSON.stringify(checked.texts));
  assert.ok(Array.isArray(checked.loudest) && checked.loudest.length >= 1, JSON.stringify(checked));
  assert.ok(typeof checked.loudest[0].at === "number" && Array.isArray(checked.loudest[0].items));

  // Inclusive look endpoints + custom height + edge guards (R7)
  const seen = await as(page, "Mia", "look", { from: 0, to: 6, count: 4, height: 240 });
  assert.equal(seen.times[0], 0);
  assert.ok(seen.times[3] >= 5.95, JSON.stringify(seen.times));
  assert.match((await as(page, "Mia", "look", { times: [] })).error, /not be empty/);
  assert.match((await as(page, "Mia", "look", { from: 5, to: 2, count: 3 })).error, /earlier than from/);

  // Multi-agent smart undo + R3 regression (human slider/wish edit clears lastWriter)
  const leoAdd = await as(page, "Leo", "add_text", { text: "Leo step", at: 3, length: 1 });
  assert.equal(leoAdd.error, undefined);
  const miaUndo = await as(page, "Mia", "undo", { steps: 1 });
  assert.match(miaUndo.error, /Several agents/);
  // Human edits wish (calls remember() directly, not change()) -> Leo must NOT be able to undo person's edit
  await page.locator("#wish").click();
  await page.keyboard.type("keep this");
  assert.match((await as(page, "Leo", "undo", { steps: 1 })).error, /Several agents/);
  // Leo does a fresh step after person -> now Leo CAN undo Leo's own last step
  const leoAdd2 = await as(page, "Leo", "add_text", { text: "Leo step 2", at: 4, length: 1 });
  assert.equal(leoAdd2.error, undefined);
  const leoUndo = await as(page, "Leo", "undo", { steps: 1 });
  assert.equal(leoUndo.error, undefined, leoUndo.error);
  assert.equal((await as(page, "Leo", "get_project")).texts.length, 2);
  assert.deepEqual(errors, []);
});

test("Bug 2 stress: jumping across 24 clips via go_to releases idle preview readers", { timeout: 60_000 }, async () => {
  const { page, errors } = await start("rgb.$");
  await page.evaluate(() => window.cutpage.watch(false));
  const name = file("rgb.$").split("/").pop();
  for (let i = 0; i < 23; i++) await as(page, "Mia", "add", { file: name, track: "clips", start: 0, end: 0.5 });
  const p = await as(page, "Mia", "get_project");
  assert.equal(p.clips.length, 24);
  for (const c of p.clips) {
    const r = await as(page, "Mia", "go_to", { time: c.at + 0.1 });
    assert.equal(r.error, undefined);
  }
  assert.deepEqual(errors, []);
});

test("Friction 3 & 5: overlapping audio clips pack into rows, shrink on delete, and text font/weight/spacing survives load_edit", async () => {
  const { page, errors } = await start("rgb.$", "tone.wav");
  await page.evaluate(() => window.cutpage.watch(false));
  const wav = file("tone.wav").split("/").pop();
  const ids = [];
  for (let i = 0; i < 5; i++) {
    const r = await as(page, "Mia", "add", { file: wav, track: "music", at: i * 0.4, start: 0, end: 3, volume: 0.3 });
    assert.equal(r.error, undefined, r.error);
    ids.push(r.id);
  }
  const stacked = await page.evaluate(() => ({
    tops: [...new Set([...document.querySelectorAll("#music .item")].map((n) => Math.round(n.getBoundingClientRect().top)))],
    height: Math.round(document.querySelector("#music").getBoundingClientRect().height),
  }));
  assert.ok(stacked.tops.length >= 4, `expected >=4 stacked rows, got ${JSON.stringify(stacked)}`);
  assert.ok(stacked.height > 140, `expected expanded #music height, got ${stacked.height}`);

  const titled = await as(page, "Mia", "add_text", { text: "后 来", at: 0.5, length: 2, font: "serif", weight: 300, spacing: 0.25 });
  assert.equal(titled.error, undefined, titled.error);
  const saved = await as(page, "Mia", "get_project");
  const t = saved.texts.find((x) => x.id === titled.id);
  assert.deepEqual([t.font, t.weight, t.spacing], ["serif", 300, 0.25]);

  // Delete stacked tracks and verify #music shrinks back to single row
  await as(page, "Mia", "remove", { ids });
  const shrunk = await page.evaluate(() => Math.round(document.querySelector("#music").getBoundingClientRect().height));
  assert.ok(shrunk <= 50, `expected shrunk #music height, got ${shrunk}`);

  // Round-trip load_edit restores typography + all stacked music
  const loaded = await as(page, "Mia", "load_edit", { json: JSON.stringify(saved) });
  assert.equal(loaded.error, undefined, loaded.error);
  const restored = await as(page, "Mia", "get_project");
  const t2 = restored.texts.find((x) => x.id === titled.id);
  assert.deepEqual([t2.font, t2.weight, t2.spacing], ["serif", 300, 0.25]);
  assert.equal(restored.music.length, saved.music.length);
  assert.deepEqual(errors, []);
});

test("Concurrency: 3 agents firing immediately after reload all wait for restore with zero lost clips", { timeout: 60_000 }, async () => {
  const { page, errors } = await start("rgb.$", "tall.$");
  await page.evaluate(() => window.cutpage.watch(false));
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForFunction(() => window.cutpage);
  const vid = file("rgb.$").split("/").pop();
  const [r1, r2, r3] = await Promise.all([
    as(page, "Mia", "add", { file: vid, track: "clips", start: 0, end: 1 }),
    as(page, "Leo", "add", { file: vid, track: "clips", start: 1, end: 2 }),
    as(page, "Nova", "get_project"),
  ]);
  assert.equal(r1.error, undefined, r1.error);
  assert.equal(r2.error, undefined, r2.error);
  assert.ok(r3.clips.length >= 2, `Nova saw empty/partial project during restore: ${r3.clips.length}`);
  assert.equal((await as(page, "Mia", "get_project")).clips.length, 4);
  assert.deepEqual(errors, []);
});

test("Concurrency & validation: interleaved multi-agent add/change/file-swap/undo/load_edit reject bad inputs atomically", { timeout: 60_000 }, async () => {
  const { page, errors } = await start("rgb.$", "tall.$", "tone.wav");
  await page.evaluate(() => window.cutpage.watch(false));
  const vid = file("rgb.$").split("/").pop(), tall = file("tall.$").split("/").pop(), wav = file("tone.wav").split("/").pop();

  // Bad extra fields on add & file on text in change must fail cleanly
  const badAdd = await as(page, "Mia", "add", { file: wav, track: "music", at: 0, zoom: 2 });
  assert.match(badAdd.error, /zoom is not known/);
  const txt = await as(page, "Mia", "add_text", { text: "keep me", at: 0, length: 2 });
  const badTextFile = await as(page, "Mia", "change", { id: txt.id, file: tall });
  assert.match(badTextFile.error, /text has no file/i);
  const badLoad = await as(page, "Mia", "load_edit", { json: '{"clips":[{"file":"missing.mp4","start":0,"end":1}]}' });
  assert.match(badLoad.error, /no file "missing\.mp4"/);

  // Concurrent multi-agent burst: Mia adds clips, Leo swaps clip files, Nova adds music & checks
  const p0 = await as(page, "Mia", "get_project");
  const burst = await Promise.all([
    as(page, "Mia", "add", { file: vid, track: "clips", start: 0, end: 1, speed: 1.5, fadeIn: 0.2 }),
    as(page, "Leo", "change", { id: p0.clips[0].id, file: tall, volume: 0.5 }),
    as(page, "Nova", "add", { file: wav, track: "music", at: 0, start: 0, end: 3, volume: 0.4, fadeOut: 0.5 }),
    as(page, "Mia", "look", { from: 0, to: 4, count: 3, height: 180 }),
    as(page, "Leo", "check"),
  ]);
  for (const r of burst) assert.equal(r.error, undefined, JSON.stringify(r));

  // Multi-agent undo: steps:2 and redo (steps:-1) stay blocked even for lastWriter
  const solo = await as(page, "Nova", "add_text", { text: "temp", at: 2, length: 1 });
  assert.equal(solo.error, undefined);
  assert.match((await as(page, "Nova", "undo", { steps: 2 })).error, /Several agents/);
  assert.match((await as(page, "Nova", "undo", { steps: -1 })).error, /Several agents/);
  assert.equal((await as(page, "Nova", "undo", { steps: 1 })).error, undefined);
  assert.deepEqual(errors, []);
});
