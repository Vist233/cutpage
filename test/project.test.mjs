import test from "node:test";
import assert from "node:assert/strict";
import * as p from "../src/project.js";
const { emptyProject, strength, fadesOf, split, splitFree, lift, lower, picturesAt, total, cutRanges } = p;

const clip = (id, start, end, speed = 1) => ({ id, media: "m", start, end, speed, volume: 1, fit: "contain" });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test("clips follow each other and speed shortens them", () => {
  const places = p.layout([clip("a", 0, 4), clip("b", 10, 20, 2)]);
  assert.deepEqual(places.map((x) => [x.at, x.length]), [[0, 4], [4, 5]]);
  assert.equal(p.clipAt([clip("a", 0, 4), clip("b", 10, 20, 2)], 4).clip.id, "b");
  assert.equal(p.clipAt([], 1), null);
});
test("split keeps the length and refuses edges", () => {
  const project = { ...p.emptyProject(), clips: [clip("a", 0, 4), clip("b", 10, 20, 2)] };
  const id = p.split(project, 6);
  near(project.clips[1].end, 14); near(project.clips[2].start, 14); assert.equal(project.clips[2].id, id); near(p.total(project), 9);
  assert.equal(p.split(project, 4.01), null); assert.equal(p.split(project, 99), null); assert.equal(project.clips.length, 3);
});
test("trim stays inside the source", () => {
  const c = clip("a", 2, 6, 2);
  p.trim(c, "start", -5, 10); assert.equal(c.start, 0);
  p.trim(c, "end", 1, 10); assert.equal(c.end, 8);
  p.trim(c, "end", 50, 10); assert.equal(c.end, 10);
  p.trim(c, "start", 50, 10); near(c.start, 10 - p.SHORTEST);
});
test("reorder", () => {
  const ids = (from, to) => { const c = ["a", "b", "c", "d"].map((i) => clip(i, 0, 1)); p.reorder(c, from, to); return c.map((x) => x.id).join(""); };
  assert.equal(ids("a", 3), "bcad"); assert.equal(ids("d", 0), "dabc"); assert.equal(ids("b", 1), "abcd"); assert.equal(ids("b", 2), "abcd"); assert.equal(ids("b", 4), "acdb");
});
test("silence is cut out, short pauses stay", () => {
  const rate = 50, levels = Float32Array.from({ length: 10 * rate }, (_, i) => { const t = i / rate; return (t >= 1 && t < 3) || (t >= 3.2 && t < 4) || (t >= 7 && t < 9) ? 0.2 : 0.001; });
  const project = { ...p.emptyProject(), clips: [clip("a", 0, 10)] }, result = p.cutSilence(project, "a", levels, rate, { quiet: 30, shortest: 0.5, margin: 0.1 });
  assert.deepEqual(project.clips.map((c) => [c.start, c.end].map((x) => Math.round(x * 100) / 100)), [[0.9, 4.1], [6.9, 9.1]]);
  assert.equal(result.pauses, 3); near(Math.round(result.seconds * 100) / 100, 4.6);
  const quiet = { ...p.emptyProject(), clips: [clip("a", 0, 10)] };
  assert.equal(p.cutSilence(quiet, "a", new Float32Array(500), rate).pauses, 0); assert.equal(quiet.clips.length, 1);
});
test("silence inside a trimmed clip", () => {
  const levels = Float32Array.from({ length: 1000 }, (_, i) => (i >= 500 && i < 600 ? 0.3 : 0)), project = { ...p.emptyProject(), clips: [clip("a", 8, 15)] };
  p.cutSilence(project, "a", levels, 50, { margin: 0 });
  assert.deepEqual(project.clips.map((c) => [c.start, c.end]), [[10, 12]]);
});
test("subtitles", () => {
  const read = p.readSubtitles("﻿1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nyou\r\n\r\n2\r\n00:01:00.000 --> 00:01:02.250 align:start\r\n你好\r\n");
  assert.deepEqual(read, [{ at: 1.5, length: 1.5, text: "Hello\nyou" }, { at: 60, length: 2.25, text: "你好" }]);
  assert.deepEqual(p.readSubtitles(p.writeSubtitles(read)), read);
  assert.deepEqual(p.readSubtitles("WEBVTT\n\n00:01.000 --> 00:02.000\nhi"), [{ at: 1, length: 1, text: "hi" }]);
});
test("sizes are even and follow the short side", () => {
  assert.deepEqual(p.sizeFor("16:9", 1080), [1920, 1080]); assert.deepEqual(p.sizeFor("9:16", 720), [720, 1280]); assert.deepEqual(p.sizeFor("4:5", 1080), [1080, 1350]);
});
test("fades follow the ends of a piece when it is cut", () => {
  const p = emptyProject(); p.clips.push({ ...clip("a", 0, 10), fadeIn: 1, fadeOut: 2 });
  assert.deepEqual([0, 0.5, 5, 9, 10].map((s) => strength(p.clips[0], 0, s)), [0, 0.5, 1, 0.5, 0]);
  split(p, 5); assert.deepEqual(p.clips.map((c) => [c.fadeIn, c.fadeOut]), [[1, 0], [0, 2]]);
  assert.deepEqual(fadesOf({ start: 0, end: 1, fadeIn: 3, fadeOut: 1 }), [0.75, 0.25]);
});
test("a picture on top keeps its time and comes back", () => {
  const p = emptyProject(); p.clips.push(clip("a", 0, 4), clip("b", 0, 3), clip("c", 0, 5));
  lift(p, "b"); assert.deepEqual([p.clips.length, p.overlays[0].at, total(p)], [2, 4, 9]);
  assert.deepEqual(picturesAt(p, 5).map((x) => [x.item.id, x.time]), [["c", 1], ["b", 1]]);
  splitFree(p, "overlays", "b", 5); assert.deepEqual(p.overlays.map((o) => [o.at, o.start, o.end]), [[4, 0, 1], [5, 1, 3]]);
  lower(p, "b"); assert.deepEqual([p.clips.length, p.overlays.length], [3, 1]); assert.ok(!("at" in p.clips[2]));
});
test("stretches are cut out of the row, also overlapping ones and across clips", () => {
  const p = emptyProject(); p.clips.push(clip("a", 0, 4), clip("b", 10, 18, 2));
  const gone = cutRanges(p, [[1, 2], [3, 5], [4.5, 6]]); near(gone, 4);
  assert.deepEqual(p.clips.map((c) => [c.media, c.start, c.end, c.speed]), [["m", 0, 1, 1], ["m", 2, 3, 1], ["m", 14, 18, 2]]); near(total(p), 4);
  near(cutRanges(p, [[100, 200]]), 0);
});
