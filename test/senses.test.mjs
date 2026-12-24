import test from "node:test";
import assert from "node:assert/strict";
import { findBeats, speechParts, sentences, settle, subtitleLines, wordsOnTimeline, dips, stretch } from "../src/senses.js";
import { emptyProject, layout, split, moved, loudnessAt, cutRanges, picturesAt, LOOK } from "../src/project.js";

const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`), RATE = 22050, say = (text, from = 0, step = 0.4) => text.split(" ").map((w, i) => ({ from: from + i * step, to: from + i * step + step * 0.9, text: w }));
let seed = 1; const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function clicks(bpm, long, first = 0.3) { const s = new Float32Array(long * RATE).map(() => noise() * 0.02); for (let t = first; t < long; t += 60 / bpm) for (let k = 0; k < 2000 && t * RATE + k < s.length; k++) s[Math.floor(t * RATE) + k] += noise() * 0.6 * Math.exp(-k / 400); return s; }

test("the beat is found at several speeds, and none where there is none", () => {
  for (const [bpm, long] of [[120, 30], [97, 60], [140, 40], [75, 40]]) { const found = findBeats(clicks(bpm, long), RATE); near(found.bpm, bpm, 1); for (const k of [0, 5, found.beats.length - 3]) { const off = ((found.beats[k] - 0.3) * bpm) / 60; near(off, Math.round(off), 0.08); } }
  assert.equal(findBeats(new Float32Array(20 * RATE), RATE), null); assert.equal(findBeats(new Float32Array(20 * RATE).map(() => noise() * 0.2), RATE), null); assert.equal(findBeats(new Float32Array(20 * RATE).map((_, i) => Math.sin(i / 8) * 0.3), RATE), null);
});
test("the beat of people who play faster and slower", () => {
  for (const [usual, swing] of [[0.72, 0.09], [0.72, 0.03], [0.5, 0.05]]) {
    const long = 60, sound = new Float32Array(long * RATE), hits = []; for (let at = 0.4; at < long - 0.5; at += usual + swing * Math.sin(at / 5)) hits.push(at);
    for (const at of hits) for (let k = 0; k < 0.3 * RATE; k++) sound[Math.round(at * RATE) + k] += Math.sin(k * 0.12) * Math.exp((-9 * k) / RATE) * 0.5;
    const found = findBeats(sound, RATE), off = hits.map((h) => Math.min(...found.beats.map((b) => Math.abs(b - h))));
    assert.equal(found.changing, true); near(found.bpm, 60 / usual, 5); assert.ok(off.filter((v) => v < 0.05).length > hits.length * 0.95, off.map((v) => v.toFixed(2)).join(" "));
  }
});
test("another speed keeps the pitch and the loudness", () => {
  for (const speed of [0.5, 0.8, 1.25, 2, 3.5]) {
    const long = 2, input = new Float32Array(Math.ceil(long * speed * RATE) + 3000).map((_, i) => 0.4 * Math.sin((2 * Math.PI * 300 * i) / RATE)), [out] = stretch([input], speed, long * RATE, RATE); assert.equal(out.length, long * RATE);
    const middle = out.subarray(2000, out.length - 2000); let sum = 0, cross = 0; middle.forEach((v, i) => { sum += v * v; if (i && middle[i - 1] < 0 !== v < 0) cross++; }); near(cross / 2 / (middle.length / RATE), 300, 6); near(Math.sqrt(sum / middle.length), 0.283, 0.03);
  }
});
test("speech is cut into parts where it is quiet", () => {
  const levels = new Float32Array(100 * 50).fill(0.2); levels.fill(0, 20 * 50, 21 * 50); levels.fill(0, 45 * 50, 75 * 50); const parts = speechParts(levels, 50);
  assert.ok(parts.every(([a, b]) => b - a <= 28)); assert.ok(parts[0][1] > 20 && parts[0][1] < 21); assert.equal(parts.at(-1)[1], 100); assert.ok(!parts.some(([a, b]) => a > 46 && b < 74)); assert.deepEqual(speechParts(new Float32Array(500), 50), []);
});
test("words begin and end where the sound does", () => {
  const w = (from, to, text) => ({ from, to, text }), heard = [[0.09, 0.41], [0.71, 1.62], [2.88, 3.2], [3.5, 5.55]];
  const out = settle([w(0.32, 0.62, "First,"), w(0.64, 0.8, "open"), w(0.8, 2, "it."), w(3.12, 3.4, "First,"), w(3.5, 5.8, "open")], heard), at = out.map((x) => [x.from, x.to].map((v) => Math.round(v * 100) / 100));
  assert.deepEqual(at, [[0.06, 0.46], [0.68, 0.8], [0.8, 1.67], [2.85, 3.25], [3.47, 5.6]]);
  const last = settle([w(3.4, 3.68, "photos"), w(3.68, 6.14, "safe."), w(6.2, 7, "First,")], [[0.1, 3.8], [6.65, 7.2]]).map((x) => [x.from, x.to].map((v) => Math.round(v * 100) / 100)); assert.deepEqual(last, [[3.4, 3.68], [3.68, 3.85], [6.62, 7.25]], "a word does not go on through a long pause");
  const music = [w(4, 4.5, "a"), w(4.5, 5, "b")]; assert.deepEqual(settle(music, [[0, 20]]), music, "music under the speech says nothing about words"); assert.deepEqual(settle(music, []), music);
});
test("no word of a subtitle stands alone, and none goes on after the end", () => {
  const words = "First, open the settings and choose your language.".split(" ").map((text, i) => ({ from: i * 0.3, to: i * 0.3 + 0.3, text })), lines = subtitleLines(words, 42, 2.5);
  assert.deepEqual(lines.map((l) => l.text), ["First, open the settings", "and choose your language."]); assert.equal(lines[1].at + lines[1].length, 2.5);
});
test("a sentence that ended with a pause still ends there when the pause is cut out", () => {
  const words = settle([{ from: 0, to: 0.5, text: "Unplug" }, { from: 0.5, to: 1, text: "it" }, { from: 4, to: 4.5, text: "Second" }, { from: 4.5, to: 5, text: "check" }], [[0, 1], [4, 5]]), clip = { volume: 1, speed: 1, media: "m" };
  const cut = wordsOnTimeline([{ clip: { ...clip, start: 0, end: 1.1 }, at: 0 }, { clip: { ...clip, start: 3.9, end: 5 }, at: 1.1 }], () => words);
  assert.deepEqual(sentences(cut).map((s) => s.text), ["Unplug it", "Second check"]); assert.deepEqual(subtitleLines(cut).map((l) => l.text), ["Unplug it", "Second check"]);
});
test("words become sentences and lines for subtitles", () => {
  const words = [...say("Hello there my friend."), ...say("Next one", 5)]; assert.deepEqual(sentences(words).map((s) => s.text), ["Hello there my friend.", "Next one"]);
  assert.deepEqual(sentences(["今", "天", "很", "好", "。"].map((text, i) => ({ from: i * 0.2, to: i * 0.2 + 0.2, text }))).map((s) => s.text), ["今天很好。"]);
  const lines = subtitleLines(say("this is a rather long sentence that has to be broken into several lines to be read"), 24); assert.ok(lines.length >= 4); assert.ok(lines.every((l) => l.text.length <= 24 && l.length > 0.3)); lines.slice(1).forEach((l, i) => assert.ok(l.at >= lines[i].at + lines[i].length - 1e-6)); assert.equal(lines.map((l) => l.text).join(" "), "this is a rather long sentence that has to be broken into several lines to be read");
});
const clip = (id, start, end, more) => ({ id, media: "a", start, end, ...LOOK, speed: 1, volume: 1, fit: "contain", ...more });
test("words follow the cuts, the speed and the sound of the clips", () => {
  const words = say("a b c d e f g h i j", 0, 1), heard = (...clips) => wordsOnTimeline(layout(clips), () => words).map((w) => `${w.text}${w.from.toFixed(1)}`);
  assert.deepEqual(heard(clip("x", 0, 2), clip("y", 5, 7, { speed: 2 })), ["a0.0", "b1.0", "f2.0", "g2.5"]); assert.deepEqual(heard(clip("x", 0, 2, { volume: 0 })), []);
});
test("a word that was heard as too long is not lost when the pause inside it is cut out", () => {
  // From a real recording: "feather" was given 1.6 seconds, most of them a pause.
  const words = [{ from: 30.24, to: 30.58, text: "falcon" }, { from: 30.58, to: 32.18, text: "feather" }, { from: 32.18, to: 32.3, text: "for" }], heard = (...clips) => wordsOnTimeline(layout(clips), () => words).map((w) => w.text);
  assert.deepEqual(heard(clip("x", 28, 30.78), clip("y", 31.98, 33)), ["falcon", "feather", "for"]); assert.deepEqual(heard(clip("x", 28, 30.62), clip("y", 32.18, 33)), ["falcon", "for"], "a word that was cut out stays out");
  assert.deepEqual(heard(clip("x", 28, 31), clip("y", 31, 33)), ["falcon", "feather", "for"], "never twice");
});
test("music goes down under speech and up again", () => {
  const song = { at: 2, start: 10, end: 30 }, curve = dips(song, [[4, 6], [6.5, 8], [15, 40]], { to: 0.2, fade: 0.5 }), at = (second) => loudnessAt(curve, second - 2 + 10);
  assert.deepEqual([2.5, 5, 6.2, 7.9, 9, 14, 16, 21].map(at), [1, 0.2, 0.2, 0.2, 1, 1, 0.2, 0.2]); assert.equal(at(3.75), 0.6); assert.ok(curve.every(([t], i) => !i || t > curve[i - 1][0]), JSON.stringify(curve)); assert.deepEqual(dips(song, [[0, 1]], { to: 0.2, fade: 0.5 }), []); assert.equal(loudnessAt(undefined, 3), 1);
  assert.equal(loudnessAt(dips(song, [[0, 5]], { to: 0.2, fade: 0.5 }), 10), 0.2, "speech from before the beginning");
});
test("a cut in a moving clip goes on from where it was; notes move with the cuts", () => {
  const p = { ...emptyProject(), notes: [{ id: "n", at: 8, text: "x" }, { id: "m", at: 3, text: "y" }], clips: [clip("a", 0, 10, { to: { zoom: 3, x: 1, y: 0.5 } })] }, half = moved(p.clips[0], 0.5); assert.equal(half.zoom, 2);
  split(p, 5); assert.deepEqual([p.clips[0].to.zoom, p.clips[1].zoom, p.clips[1].to.zoom], [2, 2, 3]); assert.equal(moved(p.clips[1], 0).x, 0.75); cutRanges(p, [[0, 1], [2, 4]]); assert.deepEqual(p.notes.map((n) => n.at), [5, 1]);
});
test("a clip appears over the one before, which goes on under it", () => {
  const p = { ...emptyProject(), clips: [clip("a", 0, 4), clip("b", 0, 4, { melt: 1 })] }; assert.deepEqual(picturesAt(p, 4.5).map((s) => [s.item.id, s.time, Boolean(s.under)]), [["a", 4.5, true], ["b", 0.5, false]]); assert.equal(picturesAt(p, 5.1).length, 1); assert.equal(picturesAt({ ...p, clips: [p.clips[1]] }, 0.2).length, 1);
});
