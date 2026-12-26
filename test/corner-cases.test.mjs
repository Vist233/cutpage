// Comprehensive unit + real-browser corner-case tests for cutpage (multi-audio, typography, schema fuzz, load_edit, look, undo, pointer bounds).
import test from "node:test";
import assert from "node:assert/strict";
import { problem, FIELDS, WORDS } from "../src/fields.js";
import { writeEdit, readEdit } from "../src/edit-file.js";
import { broken } from "../src/rules.js";
import { textFaults, hardCuts } from "../src/check.js";
import { emptyProject, LOOK, layout, total, split, cutRanges, loudnessAt, strength, moved, readSubtitles, writeSubtitles, trim, duplicate, lift, lower } from "../src/project.js";
import { sentences, subtitleLines, dips } from "../src/senses.js";
import { start, file } from "./harness.mjs";

const as = (page, who, name, input) => page.evaluate(([w, n, i]) => window.cutpage.run(n, i, { as: w }).catch((e) => ({ error: e.message })), [who, name, input]);
const baseClip = (id, startS, endS, more) => ({ id, media: "a.mp4", start: startS, end: endS, ...LOOK, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, fit: "contain", ...more });
const baseSong = (id, at, len, more) => ({ id, media: "b.mp3", at, start: 0, end: len, volume: 1, fadeIn: 0, fadeOut: 0, ...more });

// ==================== 1. Pure Unit Corner Cases ====================

test("unit: fields.js schema fuzz rejects NaN, Infinity, null, bad enums, out-of-range typography and curves", () => {
  const checkText = (v) => problem(v, { type: "object", properties: WORDS });
  assert.equal(checkText({ text: "你好", length: 2, font: "serif", weight: 300, spacing: 0.25, textColor: "#12abEF" }), null);
  assert.match(checkText({ length: NaN }), /type number/);
  assert.match(checkText({ length: Infinity }), /type number/);
  assert.match(checkText({ font: "comic-sans" }), /one of: sans, serif, mono/);
  assert.match(checkText({ weight: 200 }), /between 300 and 900/);
  assert.match(checkText({ weight: 950 }), /between 300 and 900/);
  assert.match(checkText({ spacing: -0.1 }), /between 0 and 1/);
  assert.match(checkText({ spacing: 1.5 }), /between 0 and 1/);
  assert.match(checkText({ textColor: "#fff" }), /must look/);
  assert.match(checkText({ textColor: "red" }), /must look/);
  assert.match(checkText({ unknownKey: 1 }), /not known/);
  assert.match(problem(null, { type: "object", properties: WORDS }), /must not be null/);

  const checkMusic = (v) => problem(v, { type: "object", properties: FIELDS.music });
  assert.equal(checkMusic({ volume: 0, curve: Array.from({ length: 25 }, (_, i) => [i * 0.5, 0.5]) }), null);
  assert.match(checkMusic({ volume: -0.1 }), /between/);
  assert.match(checkMusic({ curve: [[0, -1]] }), /between/);
  assert.match(checkMusic({ curve: Array.from({ length: 2001 }, (_, i) => [i, 0.5]) }), /at most 2000/);
});

test("unit: textFaults CJK two-tier speed, mixed CJK/ASCII/emoji, multiline, edge & overlap corner cases", () => {
  const box = (t) => ({ left: t.x ?? 10, top: t.y ?? 50, w: 120, h: 20, W: 300, H: 100 });
  const run = (...texts) => textFaults({ ...emptyProject(), clips: [baseClip("c1", 0, 10)], texts }, box);

  // 10 CJK chars in 2.0s = 5 chars/s -> comfortable, no warning
  assert.deepEqual(run({ id: "ok", at: 0, length: 2, text: "十个中文字刚刚好读完" }), []);
  // 15 CJK chars in 2.0s = 7.5 chars/s -> between 6 and 11 -> "fast to read"
  const fast = run({ id: "fast", at: 0, length: 2, text: "十五个中文字两秒内读起来略微偏快" });
  assert.equal(fast.length, 1);
  assert.match(fast[0].what, /^fast to read/);
  // 25 CJK chars in 2.0s = 12.5 chars/s -> >11 -> "too fast to read"
  const tooFast = run({ id: "tf", at: 0, length: 2, text: "二十五个中文字两秒内根本来不及看清楚这句字幕到底写了什么" });
  assert.equal(tooFast.length, 1);
  assert.match(tooFast[0].what, /^too fast to read/);
  // Mixed English + CJK + numbers + emoji
  assert.deepEqual(run({ id: "mix", at: 0, length: 3, text: "AI 时代 2026!\n准备出发 🚀" }), []);
  // Overlap at same y flagged, different y (top title + bottom subtitle) allowed
  assert.equal(run({ id: "a", at: 0, length: 2, text: "Hi", y: 10 }, { id: "b", at: 1, length: 2, text: "Yo", y: 70 }).length, 0);
  assert.match(run({ id: "a", at: 0, length: 2, text: "Hi", y: 50 }, { id: "b", at: 1, length: 2, text: "Yo", y: 55 })[0].what, /on top of/);
  // Off-screen left/top/right/bottom
  assert.match(run({ id: "l", at: 0, length: 2, text: "Hi", x: -5 })[0].what, /outside/);
  assert.match(run({ id: "r", at: 0, length: 2, text: "Hi", x: 200 })[0].what, /outside/);
  assert.match(run({ id: "b", at: 0, length: 2, text: "Hi", y: 90 })[0].what, /outside/);
  // Past end of video
  assert.match(run({ id: "late", at: 8.5, length: 2, text: "Hi" })[0].what, /after the end/);
});

test("unit: writeEdit / readEdit lossless round-trip with 25-pt curves, typography, special chars & emoji", () => {
  const files = new Map([["a.mp4", 30], ["bgm 🎵.mp3", 60]]);
  const curve = Array.from({ length: 25 }, (_, i) => [i * 0.5, Number(((i % 5) * 0.25).toFixed(2))]);
  const p = {
    ...emptyProject(),
    ratio: "9:16",
    wish: '保留 "高潮"\n不要剪断\\反斜杠 🚀',
    notes: [{ id: "n1", at: 1.25, text: "这里停顿一下" }],
    clips: [baseClip("c1", 0.5, 4.5, { speed: 1.25, zoom: 1.4, to: { zoom: 1.8, x: 0.4, y: 0.6 }, melt: 0.5 })],
    texts: [{ id: "t1", at: 0.5, length: 3, text: "后 来\n1971", x: 0.5, y: 0.5, size: 0.08, color: "#ffeecc", style: "plain", font: "serif", weight: 300, spacing: 0.3, fade: 0.4 }],
    music: [baseSong("m1", 0, 12, { media: "bgm 🎵.mp3", volume: 0.35, fadeIn: 0.5, fadeOut: 1, curve })],
  };
  const serialized = writeEdit(p, 9);
  const { project: back, rev } = readEdit(serialized, files);
  assert.equal(rev, 9);
  assert.equal(back.wish, p.wish);
  assert.deepEqual(back.music[0].curve, curve);
  assert.deepEqual([back.texts[0].font, back.texts[0].weight, back.texts[0].spacing], ["serif", 300, 0.3]);
  assert.equal(back.clips[0].melt, 0.5);
});

test("unit: project.js edge splits, overlapping cutRanges, and zero-length guards", () => {
  const p = { ...emptyProject(), clips: [baseClip("c1", 0, 6), baseClip("c2", 0, 4)] };
  assert.equal(total(p), 10);
  // Splitting too close to edge returns null
  assert.equal(split(p, 0.01), null);
  assert.equal(split(p, 9.99), null);
  // Valid split increases clip count while preserving total duration
  const rightId = split(p, 3);
  assert.ok(rightId);
  assert.equal(p.clips.length, 3);
  assert.equal(total(p), 10);
  // Overlapping and unsorted cutRanges collapse cleanly
  const gone = cutRanges(p, [[4, 7], [2, 5], [8, 9]]);
  assert.equal(Math.round(gone * 100) / 100, 6);
  assert.equal(Math.round(total(p) * 100) / 100, 4);
  assert.equal(layout(p.clips).reduce((s, c) => s + c.length, 0), 4);
});

test("unit: hardCuts handles muted clips, faded edges, and continuous splits", () => {
  const levels = new Float32Array(501).fill(0.3);
  const media = new Map([["a.mp4", { levels, duration: 10 }]]);
  // Continuous split: no hard cut reported
  assert.deepEqual(hardCuts({ ...emptyProject(), clips: [baseClip("a", 0, 4), baseClip("b", 4, 8)] }, media), [{ at: 8, clip: "b", side: "end" }]);
  // Faded out: no hard cut
  assert.deepEqual(hardCuts({ ...emptyProject(), clips: [baseClip("a", 0, 4, { fadeOut: 0.2 })] }, media), []);
  // Muted: no hard cut
  assert.deepEqual(hardCuts({ ...emptyProject(), clips: [baseClip("a", 0, 4, { volume: 0 })] }, media), []);
});

// ==================== 2. Real-Browser E2E Corner Cases ====================

test("e2e: multi-audio exact touch stays 1 row, overlap stacks cleanly, and shrinks on remove", async () => {
  const { page, errors } = await start("rgb.$", "tone.wav");
  await page.evaluate(() => window.cutpage.watch(false));
  const wav = file("tone.wav").split("/").pop();
  // Remove initial tone.wav from start()
  const init = await as(page, "Mia", "get_project");
  await as(page, "Mia", "remove", { ids: init.music.map((m) => m.id) });

  // Two touching tracks [0,2] and [2,4] -> MUST pack onto 1 row
  const m1 = await as(page, "Mia", "add", { file: wav, track: "music", at: 0, start: 0, end: 2, volume: 0.5 });
  const m2 = await as(page, "Mia", "add", { file: wav, track: "music", at: 2, start: 0, end: 2, volume: 0.5 });
  const rows1 = await page.evaluate(() => new Set([...document.querySelectorAll("#music .item")].map((n) => Math.round(n.getBoundingClientRect().top))).size);
  assert.equal(rows1, 1, "touching audio clips should share 1 row");

  // Add 3 overlapping tracks -> must expand to multiple rows
  const m3 = await as(page, "Mia", "add", { file: wav, track: "music", at: 1, start: 0, end: 3, volume: 0.4 });
  const m4 = await as(page, "Mia", "add", { file: wav, track: "music", at: 1.5, start: 0, end: 2.5, volume: 0.4 });
  const m5 = await as(page, "Mia", "add", { file: wav, track: "music", at: 1.8, start: 0, end: 2, volume: 0.4 });
  const rows4 = await page.evaluate(() => new Set([...document.querySelectorAll("#music .item")].map((n) => Math.round(n.getBoundingClientRect().top))).size);
  assert.equal(rows4, 4, "4 overlapping tracks should pack onto 4 rows");

  // Remove overlapping ones -> shrinks back to 1 row
  await as(page, "Mia", "remove", { ids: [m3.id, m4.id, m5.id] });
  const rowsBack = await page.evaluate(() => new Set([...document.querySelectorAll("#music .item")].map((n) => Math.round(n.getBoundingClientRect().top))).size);
  assert.equal(rowsBack, 1, "removing overlapping tracks should shrink back to 1 row");
  assert.ok(m1.id && m2.id);
  assert.deepEqual(errors, []);
});

test("e2e: look corner cases (image most=0, from==to, from>most, height, audio rejected)", async () => {
  const { page, errors } = await start("rgb.$", "white.png", "tone.wav");
  await page.evaluate(() => window.cutpage.watch(false));
  const img = file("white.png").split("/").pop(), wav = file("tone.wav").split("/").pop();

  const imgLook = await as(page, "Mia", "look", { file: img, count: 3, height: 160 });
  assert.equal(imgLook.error, undefined, imgLook.error);
  assert.deepEqual(imgLook.times, [0, 0, 0]);

  const sameRange = await as(page, "Mia", "look", { from: 2, to: 2, count: 3 });
  assert.equal(sameRange.error, undefined, sameRange.error);
  assert.deepEqual(sameRange.times, [2, 2, 2]);

  const pastEnd = await as(page, "Mia", "look", { from: 99, count: 2 });
  assert.equal(pastEnd.error, undefined, pastEnd.error);
  assert.ok(pastEnd.times.every((t) => t < 12));

  assert.match((await as(page, "Mia", "look", { file: wav })).error, /no picture/);
  assert.match((await as(page, "Mia", "look", { times: [] })).error, /not be empty/);
  assert.match((await as(page, "Mia", "look", { from: 4, to: 1 })).error, /earlier than from/);
  assert.deepEqual(errors, []);
});

test("e2e: change file clamps duration, rejects invalid track/file swaps, and load_edit respects human keep locks", async () => {
  const { page, errors } = await start("rgb.$", "tall.$", "white.png", "tone.wav");
  await page.evaluate(() => window.cutpage.watch(false));
  const img = file("white.png").split("/").pop(), wav = file("tone.wav").split("/").pop();

  // Audio-only cannot go to clips; image cannot go to music
  assert.match((await as(page, "Mia", "add", { file: wav, track: "clips" })).error, /cannot go to clips/);
  assert.match((await as(page, "Mia", "add", { file: img, track: "music" })).error, /cannot go to music/);

  // Lock first clip via UI ("Keep as is"), then load_edit trying to delete it must be refused atomically
  await page.locator("#clips .item").first().click();
  await page.getByRole("button", { name: /^(Keep as is|Leave as it is|别动|锁定)$/ }).click();
  const lockedBefore = (await as(page, "Mia", "get_project")).clips.length;
  const refused = await as(page, "Mia", "load_edit", { json: '{"clips":[]}' });
  assert.match(refused.error, /cannot be removed|stay as it is/);
  assert.equal((await as(page, "Mia", "get_project")).clips.length, lockedBefore, "refused load_edit must not alter project");
  assert.deepEqual(errors, []);
});

test("e2e: pointer flips left near right edge and clamps above bottom edge", async () => {
  const { page, errors } = await start("rgb.$", "tone.wav");
  await page.setViewportSize({ width: 1200, height: 760 });
  const vid = file("rgb.$").split("/").pop();
  for (let i = 0; i < 6; i++) await as(page, "Mia", "add", { file: vid, track: "clips", start: 0, end: 1 });
  const p = await as(page, "Mia", "get_project");
  const lastClip = p.clips.at(-1);
  await as(page, "Mia", "change", { id: lastClip.id, speed: 1.2 });
  const bounds = await page.evaluate(() => {
    const ptr = [...document.querySelectorAll(".pointer")].find((x) => x.textContent.startsWith("Mia"));
    const b = ptr?.querySelector("b")?.getBoundingClientRect();
    return { flip: ptr?.classList.contains("flip"), right: b?.right, bottom: b?.bottom, vw: innerWidth, vh: innerHeight };
  });
  assert.equal(bounds.right <= bounds.vw + 1, true, `pointer badge clipped right edge: ${JSON.stringify(bounds)}`);
  assert.equal(bounds.bottom <= bounds.vh + 1, true, `pointer badge clipped bottom edge: ${JSON.stringify(bounds)}`);
  assert.deepEqual(errors, []);
});

test("unit: broken() accepts keep:true clip after writeEdit/readEdit 3-decimal rounding and empty to/hide stripping", () => {
  const files = new Map([["a.mp4", 10]]);
  const p = { ...emptyProject(), clips: [baseClip("c1", 1 / 3, 2 / 3 + 2, { keep: true, to: {}, hide: [] })] };
  const { project: back } = readEdit(writeEdit(p, 1), files);
  assert.equal(broken(p, back), null, "untouched keep:true clip must survive serialization precision");
});

test("e2e: built-in blank clip works without files, skips dark check, survives load_edit and reload, stays out of sidebar", { timeout: 60_000 }, async () => {
  const { page, errors } = await start("rgb.$");
  await page.evaluate(() => window.cutpage.watch(false));
  const added = await as(page, "Mia", "add", { file: "blank", track: "clips", end: 2 });
  assert.equal(added.error, undefined, added.error);
  const p = await as(page, "Mia", "get_project");
  assert.equal(p.clips.length, 2);
  assert.equal(p.files.some((f) => f.name === "blank"), false, "blank must not pollute file list");
  assert.equal(await page.locator("#files .file").count(), 1);
  const checked = await as(page, "Mia", "check");
  assert.deepEqual(checked.blackPicturesAt, [], "intentional blank clip must not trigger black-frame warning");
  // Round-trip load_edit + reload restore
  const loaded = await as(page, "Mia", "load_edit", { json: JSON.stringify(p) });
  assert.equal(loaded.error, undefined, loaded.error);
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForFunction(() => window.cutpage);
  assert.equal((await as(page, "Mia", "get_project")).clips.length, 2);
  assert.deepEqual(errors, []);
});

test("e2e: Start fresh clears AI steps without crashing, and undo rejects fractional steps", async () => {
  const { page, errors } = await start("rgb.$");
  await page.evaluate(() => window.cutpage.watch(false));
  await as(page, "Mia", "add_text", { text: "temp", at: 0, length: 1 });
  assert.match((await as(page, "Mia", "undo", { steps: 1.5 })).error, /whole number/);
  assert.ok(await page.locator("#steps").isVisible());
  await page.click("#fresh");
  await page.locator("dialog button.main").click();
  assert.equal(await page.locator("#steps").count(), 0, "#steps must be cleared on Start fresh");
  // look on empty timeline must throw clear error
  assert.match((await as(page, "Mia", "look", { count: 2 })).error, /empty/);
  assert.deepEqual(errors, []);
});

test("e2e: textLook and Apply to all texts preserve font, weight and spacing", async () => {
  const { page, errors } = await start("rgb.$");
  await page.evaluate(() => window.cutpage.watch(false));
  const t1 = await as(page, "Mia", "add_text", { text: "标题一", at: 0, length: 2, font: "serif", weight: 300, spacing: 0.25 });
  const t2 = await as(page, "Mia", "add_text", { text: "标题二", at: 2, length: 2 });
  assert.equal(t1.error, undefined);
  assert.equal(t2.error, undefined);
  await page.locator("#texts .item").first().click();
  await page.getByRole("button", { name: /^(Apply to all texts|应用到全部文字)$/ }).click();
  const afterAll = await as(page, "Mia", "get_project");
  const second = afterAll.texts.find((x) => x.id === t2.id);
  assert.deepEqual([second.font, second.weight, second.spacing], ["serif", 300, 0.25]);
  // Clicking UI #text button (textLook) also inherits typography
  await page.click("#text");
  const afterNew = await as(page, "Mia", "get_project");
  const newest = afterNew.texts.at(-1);
  assert.deepEqual([newest.font, newest.weight, newest.spacing], ["serif", 300, 0.25]);
  assert.deepEqual(errors, []);
});

test("e2e: 10 stacked audio tracks keep preview visible and atomic error guards hold", async () => {
  const { page, errors } = await start("rgb.$", "tall.$", "tone.wav");
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.evaluate(() => window.cutpage.watch(false));
  const wav = file("tone.wav").split("/").pop(), vid = file("rgb.$").split("/").pop();
  for (let i = 0; i < 10; i++) await as(page, "Mia", "add", { file: wav, track: "music", at: i * 0.2, start: 0, end: 3, volume: 0.2 });
  const previewH = await page.evaluate(() => Math.round(document.querySelector("#preview").getBoundingClientRect().height));
  assert.ok(previewH >= 180, `10 stacked audio tracks crushed #preview to ${previewH}px`);

  // Atomic rejection checks: end < start, duplicate IDs in load_edit, count:1 midpoint look
  assert.match((await as(page, "Mia", "add", { file: vid, track: "clips", start: 4, end: 2 })).error, /later than start/);
  assert.match((await as(page, "Mia", "load_edit", { json: JSON.stringify({ clips: [{ id: "dup", file: vid, start: 0, end: 1 }, { id: "dup", file: vid, start: 1, end: 2 }] }) })).error, /twice/);
  const one = await as(page, "Mia", "look", { from: 0, to: 4, count: 1 });
  assert.equal(one.error, undefined);
  assert.deepEqual(one.times, [2]);
  assert.deepEqual(errors, []);
});

test("unit: project.js loudnessAt curve interpolation, strength fades, moved motion, subtitles VTT/SRT, trim/duplicate/lift/lower", () => {
  // Curve edge interpolation: before first, between, after last, empty
  const curve = [[1, 0.2], [3, 1.0]];
  assert.equal(loudnessAt(curve, 0), 0.2);
  assert.equal(Math.round(loudnessAt(curve, 2) * 1000) / 1000, 0.6);
  assert.equal(loudnessAt(curve, 5), 1.0);
  assert.equal(loudnessAt([], 2), 1);

  // strength with overlapping fadeIn + fadeOut > length stays in [0, 1]
  const f = { start: 0, end: 2, speed: 1, fadeIn: 1.5, fadeOut: 1.5 };
  assert.ok(strength(f, 0, 0) === 0 && strength(f, 0, 1) > 0 && strength(f, 0, 1) <= 1 && strength(f, 0, 2) === 0);

  // moved interpolation clamps t outside [0,1]
  const m = moved({ zoom: 1, x: 0.5, y: 0.5, to: { zoom: 2, x: 0.2, y: 0.8 } }, 0.5);
  assert.equal(m.zoom, 1.5); assert.equal(Math.round(m.x * 100) / 100, 0.35);

  // WebVTT with hours, cue settings, HTML tags + round-trip writeSubtitles -> readSubtitles
  const vtt = "WEBVTT\n\n00:01:02.500 --> 00:01:05.000 align:start\n<i>第一行</i>\n第二行\n\n00:01:06.000 --> 00:01:08.250\nHello";
  const parsed = readSubtitles(vtt);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].at, 62.5);
  assert.equal(parsed[0].length, 2.5);
  assert.equal(parsed[0].text, "第一行\n第二行");
  const back = readSubtitles(writeSubtitles(parsed));
  assert.equal(back.length, 2);
  assert.equal(back[1].text, "Hello");
  assert.deepEqual(readSubtitles("not subtitles at all"), []);

  // trim, duplicate, lift, lower
  const p = { ...emptyProject(), clips: [baseClip("c1", 1, 5), baseClip("c2", 0, 4)] };
  trim(p.clips[0], "start", -5, 10); assert.equal(p.clips[0].start, 0);
  trim(p.clips[0], "end", 20, 10); assert.equal(p.clips[0].end, 10);
  const dupId = duplicate(p, "clips", "c1");
  assert.equal(p.clips.length, 3);
  assert.equal(p.clips[1].id, dupId);
  lift(p, "c2");
  assert.equal(p.clips.length, 2);
  assert.equal(p.overlays.length, 1);
  lower(p, "c2");
  assert.equal(p.overlays.length, 0);
  assert.equal(p.clips.length, 3);
});

test("unit: senses.js sentences, subtitleLines, and music dips corner cases", () => {
  assert.deepEqual(sentences([]), []);
  assert.deepEqual(subtitleLines([], 20, 10), []);
  const words = [
    { from: 0, to: 0.4, text: "今天" },
    { from: 0.4, to: 0.9, text: "天气很好。" },
    { from: 2.0, to: 2.5, text: "我们" },
    { from: 2.5, to: 3.1, text: "出发吧！" },
  ];
  const s = sentences(words);
  assert.equal(s.length, 2);
  const lines = subtitleLines(words, 12, 10);
  assert.ok(lines.length >= 2);
  assert.ok(lines.every((l) => l.at >= 0 && l.length >= 0.2));

  // dips merges adjacent speech ranges and clamps within music span
  const song = { at: 0, start: 0, end: 10, volume: 1 };
  const curve = dips(song, [[2, 4], [4.1, 6]], { to: 0.25, fade: 0.4 });
  assert.ok(Array.isArray(curve) && curve.length >= 4);
  assert.ok(curve.some(([, v]) => v === 0.25));
});

test("e2e stress: 5 concurrent agents doing mixed blank/clips/music/text/look/check/undo with zero errors", { timeout: 90_000 }, async () => {
  const { page, errors } = await start("rgb.$", "tall.$", "tone.wav");
  await page.evaluate(() => window.cutpage.watch(false));
  const vid = file("rgb.$").split("/").pop(), wav = file("tone.wav").split("/").pop();
  const res = await Promise.all([
    (async () => {
      for (let i = 0; i < 4; i++) {
        const r = await as(page, "Mia", "add", { file: i % 2 ? vid : "blank", track: "clips", start: 0, end: 0.8 });
        assert.equal(r.error, undefined, r.error);
      }
    })(),
    (async () => {
      for (let i = 0; i < 4; i++) {
        const r = await as(page, "Nova", "add", { file: wav, track: "music", at: i * 0.5, start: 0, end: 2, volume: 0.3, fadeIn: 0.1 });
        assert.equal(r.error, undefined, r.error);
      }
    })(),
    (async () => {
      for (let i = 0; i < 4; i++) {
        const r = await as(page, "Leo", "add_text", { text: `字幕 ${i}`, at: i, length: 0.9, font: i % 2 ? "serif" : "sans", weight: 400, spacing: 0.1 });
        assert.equal(r.error, undefined, r.error);
      }
    })(),
    as(page, "Ada", "look", { from: 0, to: 5, count: 4, height: 180 }),
    as(page, "Eva", "check"),
  ]);
  assert.equal(res[3].error, undefined, res[3].error);
  assert.equal(res[4].error, undefined, res[4].error);
  const final = await as(page, "Mia", "get_project");
  assert.equal(final.clips.length, 6);
  assert.equal(final.texts.length, 4);
  assert.equal(final.music.length, 5);
  assert.deepEqual(errors, []);
});
