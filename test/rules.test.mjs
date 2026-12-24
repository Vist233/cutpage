import test from "node:test";
import assert from "node:assert/strict";
import { broken, widen, changes, kinds } from "../src/rules.js";
import { writeEdit, readEdit } from "../src/edit-file.js";
import { textFaults, hardCuts } from "../src/check.js";
import { emptyProject, cutRanges, split, LOOK } from "../src/project.js";

const look = { ...LOOK, speed: 1, volume: 1, fit: "contain" }, clip = (id, start, end, more) => ({ id, media: "a.mp4", start, end, ...look, ...more }), song = (id, at, long, more) => ({ id, media: "b.mp3", at, start: 0, end: long, volume: 1, fadeIn: 0, fadeOut: 0, ...more });
const files = new Map([["a.mp4", 20], ["b.mp3", 60]]), edit = (more) => ({ ...emptyProject(), ...more }), after = (p, act) => { const c = structuredClone(p); act(c); return broken(p, c); };

test("what the person fixed cannot be changed, moved or removed", () => {
  const p = edit({ clips: [clip("a", 0, 5, { keep: true }), clip("b", 5, 10)], music: [song("m", 2, 10, { keep: true })] });
  assert.equal(after(p, (c) => { c.clips[1].end = 7; }), null);
  assert.match(after(p, (c) => { c.clips[0].volume = 0.5; }), /stay as it is/); assert.match(after(p, (c) => { c.music[0].at = 3; }), /stay as it is/); assert.match(after(p, (c) => { c.clips.shift(); }), /cannot be removed/);
  assert.match(after(p, (c) => split(c, 2)), /stay as it is/); assert.match(after(p, (c) => cutRanges(c, [[4, 6]])), /stay as it is/); assert.equal(after(p, (c) => cutRanges(c, [[6, 7]])), null);
  assert.match(after(p, (c) => { c.clips[0].keep = false; }), /decisions of the person/); assert.equal(after(p, (c) => { c.clips[0].note = "done"; }), null); assert.equal(after(p, (c) => c.clips.reverse()), null);
});
test("a switched off sound stays off; removing the item is allowed", () => {
  const p = edit({ clips: [clip("a", 0, 5, { silent: true, volume: 0 })] });
  assert.match(after(p, (c) => { c.clips[0].volume = 1; }), /switched off/); assert.equal(after(p, (c) => { c.clips[0].end = 3; }), null); assert.equal(after(p, (c) => { c.clips = []; }), null);
});
test("an item stays inside its time, for clips also when others move it", () => {
  const p = edit({ clips: [clip("a", 0, 5), clip("b", 5, 8, { between: [4, 9] })], music: [song("m", 10, 5, { between: [10, 25] })] });
  assert.equal(after(p, (c) => { c.music[0].at = 20; }), null); assert.match(after(p, (c) => { c.music[0].at = 21; }), /between 10 and 25/); assert.match(after(p, (c) => { c.music[0].end = 16; }), /between/);
  assert.equal(after(p, (c) => { c.clips[0].end = 4.5; }), null); assert.match(after(p, (c) => { c.clips[0].end = 3; }), /it would be at 3\.00 to 6\.00/); assert.match(after(p, (c) => { c.music = []; }), /cannot be removed/);
  p.music[0].at = 5; widen(p); assert.deepEqual(p.music[0].between, [5, 25]);
});
test("changes are found with their first second", () => {
  const p = edit({ clips: [clip("a", 0, 5), clip("b", 5, 8)], music: [song("m", 1, 5)] }), c = structuredClone(p); assert.equal(changes(p, c), null);
  c.clips[1].end = 7; assert.deepEqual(changes(p, c), { ids: ["b"], at: 7 }, "the place of the cut"); c.clips[1].end = 8; c.clips[1].speed = 2; assert.deepEqual(changes(p, c), { ids: ["b"], at: 5 }); c.music = []; assert.deepEqual(changes(p, c), { ids: ["b"], at: 1 });
});
test("the edit file: there and back, short, and with words for each mistake", () => {
  const p = edit({ wish: "a \"trailer\"", clips: [clip("a", 0, 5, { keep: true, note: "nice", mirror: true })], overlays: [{ ...clip("o", 1, 2), at: 1, size: 0.4, x: 0.76, y: 0.24, volume: 0, silent: true }], texts: [{ id: "t", at: 0, length: 2, text: "hé\n你", x: 0.5, y: 0.85, size: 0.075, color: "#ffffff", style: "outline" }], music: [song("m", 1, 5, { between: [0, 9] })] });
  const text = writeEdit(p, 7), back = readEdit(text, files); assert.equal(back.rev, 7); assert.deepEqual(changes(p, back.project), null, "nothing changes on the way"); assert.ok(!text.includes("contrast")); assert.match(text, /\n {4}\{"id":"a","file":"a\.mp4","start":0,"end":5,/);
  const wrong = (from, to, words) => { assert.ok(text.includes(from), from); assert.throws(() => readEdit(text.replace(from, to), files), words); };
  wrong('"end":5,"mirror"', '"end":50,"mirror"', /only 20 seconds/); wrong('"end":5,"mirror"', '"end":0,"mirror"', /later than start/); wrong('"file":"a.mp4","start":0', '"file":"no.mp4","start":0', /no file "no\.mp4".*a\.mp4, b\.mp3/); wrong('"mirror":true', '"miror":true', /miror is not known/); wrong('"id":"o"', '"id":"a"', /twice/); wrong('"16:9"', '"3:2"', /ratio/); wrong('"clips"', '"clip"', /clip is not known/); wrong("{", "", /not JSON/); wrong('"end":5,"mirror"', '"mirror"', /end is missing/);
  assert.throws(() => readEdit("[]", files), /one object/); assert.throws(() => readEdit("null", files), /one object/); assert.throws(() => readEdit('{"clips":[null]}', files), /clips\[0\]/); assert.throws(() => readEdit('{"clips":{}}', files), /a list/); assert.equal(readEdit("{}", files).project.clips.length, 0);
  assert.ok(readEdit('{"clips":[{"file":"a.mp4","start":0,"end":1}]}', files).project.clips[0].id);
});
test("texts that are too fast, outside, late or on top of each other", () => {
  const word = (id, at, length, text, x = 0) => ({ id, at, length, text, x }), box = (t) => ({ left: t.x, top: 0, w: 100, h: 10, W: 300, H: 100 });
  const found = (...texts) => textFaults(edit({ clips: [clip("a", 0, 10)], texts }), box).map((f) => `${f.id} ${f.what.split(" ").slice(0, 3).join(" ")}`);
  assert.deepEqual(found(word("t", 0, 2, "Good morning")), []); assert.deepEqual(found(word("t", 0, 1, "这是一句很长很长很长的话真的很长")), ["t too fast to"]); assert.deepEqual(found(word("t", 0, 2, "Hi", 250)), ["t partly outside the"]); assert.deepEqual(found(word("t", 9, 3, "Hi")), ["t goes on after"]);
  assert.deepEqual(found(word("t", 0, 2, "Hi"), word("u", 1, 2, "Ho")), ["t on top of"]); assert.deepEqual(found(word("t", 0, 2, "Hi"), word("u", 2, 2, "Ho")), []); assert.deepEqual(found(word("t", 0, 2, "Hi"), word("u", 1, 2, "Ho", 150)), []);
});
test("cuts in the middle of a sound", () => {
  const levels = new Float32Array(1001).map((_, i) => (i / 50 >= 4 && i / 50 < 6 ? 0.2 : 0.0001)), media = new Map([["a.mp4", { levels, duration: 20 }]]), cuts = (...clips) => hardCuts(edit({ clips }), media).map((c) => `${c.at} ${c.side}`);
  for (let i = 0; i < 100; i++) levels[600 + i] = 0.2;
  assert.deepEqual(cuts(clip("a", 0, 5), clip("b", 8, 11)), ["5 end"]); assert.deepEqual(cuts(clip("a", 5, 8)), ["0 start"]); assert.deepEqual(cuts(clip("a", 0, 5), clip("b", 5, 8)), [], "a split without a gap"); assert.deepEqual(cuts(clip("a", 0, 5, { fadeOut: 0.5 })), []); assert.deepEqual(cuts(clip("a", 0, 5, { volume: 0 })), []);
});
test("a step is named after what it changed", () => {
  const p = edit({ clips: [clip("a", 0, 5)], music: [song("m", 2, 10)] }), named = (act) => { const c = structuredClone(p); act(c); return kinds(p, c, changes(p, c).ids); };
  assert.deepEqual(named((c) => { c.clips[0].speed = 2; }), ["speed"]); assert.deepEqual(named((c) => { Object.assign(c.clips[0], { x: 0.2, fit: "cover" }); }), ["framed"]); assert.deepEqual(named((c) => { Object.assign(c.clips[0], { end: 4, volume: 0 }); }), ["loudness", "length"]);
  assert.deepEqual(named((c) => { c.music[0].curve = [[0, 0.2]]; }), ["loudness"]); assert.deepEqual(named((c) => { c.clips[0].hide = [{ x: 0, y: 0, w: 1, h: 1 }]; }), ["hidden"]);
});
