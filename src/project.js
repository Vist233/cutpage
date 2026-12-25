// The edit itself: plain data and functions without a page, so that they can be tested alone. All times are in seconds.
// project = { ratio, clips: [{ id, media, start, end, speed, volume, fit, ...LOOK }], overlays: [a clip with at and size], texts: [{ id, at, length, text, x, y, size, color, style }], music: [{ id, media, at, start, end, volume, fadeIn, fadeOut }], wish, notes: [{ id, at, text }] }.
// A piece may also have: curve [[second of the file, part of the loudness]], and a clip: to { zoom, x, y } where it moves to, melt (seconds in which it appears over the clip before), hide [{ x, y, w, h }]. What the person decides about an item is described in rules.js.

export const SHORTEST = 0.05;
export const RATIOS = { "16:9": [16, 9], "9:16": [9, 16], "1:1": [1, 1], "4:5": [4, 5] };
export const LOOK = { fadeIn: 0, fadeOut: 0, zoom: 1, x: 0.5, y: 0.5, turn: 0, mirror: false, bright: 1, contrast: 1, color: 1 };
// Smallest value, largest value and step of what can be changed.
export const LIMITS = { speed: [0.25, 4, 0.05], volume: [0, 2, 0.05], fadeIn: [0, 5, 0.1], fadeOut: [0, 5, 0.1], zoom: [1, 4, 0.05], x: [0, 1, 0.01], y: [0, 1, 0.01], size: [0.1, 1, 0.01], textSize: [0.03, 0.25, 0.005], bright: [0, 2, 0.05], contrast: [0, 2, 0.05], color: [0, 2, 0.05] };
let last = 0;
export const newId = () => `i${Date.now().toString(36)}${(last++).toString(36)}`;
export const emptyProject = () => ({ ratio: "16:9", wish: "", notes: [], clips: [], overlays: [], texts: [], music: [] });

export const lengthOf = (clip) => (clip.end - clip.start) / (clip.speed || 1);

// Clips follow each other without gaps.
export function layout(clips) {
  let at = 0;
  return clips.map((clip) => { const place = { clip, at, length: lengthOf(clip) }; at += place.length; return place; });
}
export function total(project) {
  const video = project.clips.reduce((sum, c) => sum + lengthOf(c), 0);
  return video || Math.max(0, ...project.music.map((m) => m.at + m.end - m.start), ...project.texts.map((x) => x.at + x.length));
}
export const clipAt = (clips, time) => { const places = layout(clips); return places.find((p) => time >= p.at && time < p.at + p.length) || (places.length && time >= 0 ? places.at(-1) : null); };

// The pictures that are seen at `time`, from back to front: the clip, then what lies on top. `time` in the result is the second within the file.
export function picturesAt(project, time) {
  const found = clipAt(project.clips, time), seen = found ? [{ item: found.clip, at: found.at, main: true }] : [];
  const place = found && layout(project.clips), before = found?.clip.melt && time - found.at < found.clip.melt ? place[place.findIndex((p) => p.clip === found.clip) - 1] : null;
  if (before) seen.unshift({ item: before.clip, at: before.at, main: true, under: true });
  for (const item of project.overlays) if (time >= item.at && time < item.at + lengthOf(item)) seen.push({ item, at: item.at, main: false });
  return seen.map((p) => ({ ...p, time: p.item.start + (p.under ? time - p.at : Math.min(time - p.at, lengthOf(p.item))) * (p.item.speed || 1) }));
}
// Seconds of fading in and out; both together never take longer than the piece.
export function fadesOf(item, least = 0) {
  const rise = Math.max(least, item.fadeIn || 0), fall = Math.max(least, item.fadeOut || 0), fits = Math.min(1, lengthOf(item) / (rise + fall || 1));
  return [rise * fits, fall * fits];
}
export function strength(item, at, time, least) {
  const [rise, fall] = fadesOf(item, least), end = at + lengthOf(item);
  return Math.max(0, Math.min(1, rise ? (time - at) / rise : 1, fall ? (end - time) / fall : 1));
}

// Where a clip is looked at after the part `done` (0 to 1) of its time.
export function moved(item, done) {
  if (!item.to) return item;
  const t = Math.min(1, Math.max(0, done)), k = t * t * (3 - 2 * t), go = (key) => item[key] + ((item.to[key] ?? item[key]) - item[key]) * k;
  return { ...item, zoom: go("zoom"), x: go("x"), y: go("y") };
}
export function loudnessAt(curve, second) {
  if (!curve?.length) return 1;
  const i = curve.findIndex(([t]) => t > second);
  if (i === 0) return curve[0][1]; if (i < 0) return curve.at(-1)[1];
  const [[a, v], [b, w]] = [curve[i - 1], curve[i]];
  return v + ((w - v) * (second - a)) / (b - a);
}
function halve(item, middle) {
  if (middle - item.start < SHORTEST || item.end - middle < SHORTEST) return null;
  const right = { ...item, id: newId(), start: middle, fadeIn: 0 };
  if (item.to) { const { zoom, x, y } = moved(item, (middle - item.start) / (item.end - item.start)); Object.assign(right, { zoom, x, y }); item.to = { zoom, x, y }; }
  delete right.melt;
  item.end = middle; item.fadeOut = 0;
  return right;
}
// Cuts the clip under `time` in two. Returns the id of the right part, or null when the cut would be too close to an edge.
export function split(project, time) {
  const place = layout(project.clips).find((p) => time > p.at && time < p.at + p.length), right = place && halve(place.clip, place.clip.start + (time - place.at) * place.clip.speed);
  if (!right) return null;
  project.clips.splice(project.clips.indexOf(place.clip) + 1, 0, right);
  return right.id;
}
// The same for a piece of music or a picture on top.
export function splitFree(project, track, id, time) {
  const piece = project[track].find((m) => m.id === id), right = piece && halve(piece, piece.start + (time - piece.at) * (piece.speed || 1));
  if (!right) return null;
  project[track].push(Object.assign(right, { at: time }));
  return right.id;
}
// Cuts one item of any track at a time of the timeline. Returns the id of the right part, or null when that is too close to an edge.
export function cutItem(project, track, id, time) {
  if (track === "clips") return split(project, time);
  if (track !== "texts") return splitFree(project, track, id, time);
  const text = project.texts.find((x) => x.id === id), left = text ? time - text.at : 0;
  if (left < SHORTEST || text.length - left < SHORTEST) return null;
  const right = { ...text, id: newId(), at: time, length: text.length - left };
  text.length = left; project.texts.push(right);
  return right.id;
}
// Takes away what lies left or right of a time: of the item `free` ({ track, item }) when the time is inside it, otherwise of the clip there, and the gap closes.
// Returns the time where the playhead belongs then, or null when nothing was changed.
export function cutAway(project, side, time, free, durationOf) {
  const inside = (at, length) => time - at >= SHORTEST && at + length - time >= SHORTEST;
  if (free) {
    const { track, item } = free, length = track === "texts" ? item.length : lengthOf(item), by = side === "left" ? time - item.at : time - item.at - length;
    if (inside(item.at, length)) {
      if (track === "texts") item.length = side === "left" ? length - by : length + by; else trim(item, side === "left" ? "start" : "end", by, durationOf(item));
      if (side === "left") item.at = time;
      return time;
    }
  }
  const place = layout(project.clips).find((p) => inside(p.at, p.length));
  if (!place) return null;
  cutRanges(project, [side === "left" ? [place.at, time] : [time, place.at + place.length]]);
  return side === "left" ? place.at : time;
}
// Removes stretches [from, to] of the timeline from the clips and closes the gaps. Returns the seconds that are gone.
export function cutRanges(project, ranges) {
  const before = project.clips.reduce((sum, c) => sum + lengthOf(c), 0), joined = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) { const last = joined.at(-1); if (last && from <= last[1]) last[1] = Math.max(last[1], to); else joined.push([from, to]); }
  for (const [from, to] of joined.reverse()) { // from the end, so that the earlier times stay right
    split(project, to); split(project, from);
    const gone = new Set(layout(project.clips).filter((p) => p.at >= from - SHORTEST && p.at + p.length <= to + SHORTEST).map((p) => p.clip));
    project.clips = project.clips.filter((c) => !gone.has(c));
  }
  for (const note of project.notes || []) note.at -= joined.reduce((sum, [from, to]) => sum + Math.max(0, Math.min(note.at, to) - from), 0);
  return before - project.clips.reduce((sum, c) => sum + lengthOf(c), 0);
}
export function duplicate(project, track, id) {
  const list = project[track], index = list.findIndex((x) => x.id === id), copy = { ...list[index], id: newId() };
  if (track !== "clips") copy.at += track === "texts" ? copy.length : lengthOf(copy);
  list.splice(index + 1, 0, copy);
  return copy.id;
}
// Takes a clip out of the row and lays it over the others at the same time, or puts it back at the end of the row.
export function lift(project, id) {
  const place = layout(project.clips).find((p) => p.clip.id === id);
  remove(project, id);
  project.overlays.push({ ...place.clip, zoom: 1, at: Math.min(place.at, Math.max(0, total(project) - 1)), x: 0.76, y: 0.24, size: 0.4 });
}
export function lower(project, id) {
  const { at, size, ...clip } = project.overlays.find((o) => o.id === id);
  remove(project, id); project.clips.push({ ...clip, x: 0.5, y: 0.5 });
}

// Moves one edge of a clip by `seconds` of the timeline, within the source.
export function trim(clip, edge, seconds, duration) {
  const move = seconds * (clip.speed || 1);
  if (edge === "start") clip.start = Math.min(Math.max(0, clip.start + move), clip.end - SHORTEST);
  else clip.end = Math.max(Math.min(duration, clip.end + move), clip.start + SHORTEST);
}
export function reorder(clips, id, index) {
  const from = clips.findIndex((c) => c.id === id), [clip] = clips.splice(from, 1);
  clips.splice(index > from ? index - 1 : index, 0, clip);
}
export function remove(project, id) { for (const track of ["clips", "overlays", "texts", "music"]) project[track] = project[track].filter((x) => x.id !== id); }

// Loudness values, `rate` per second, become the parts worth keeping. `quiet` is how many decibels below the loud parts counts as silence.
export function loudParts(levels, rate, { quiet = 30, shortest = 0.5, margin = 0.12 } = {}) {
  if (!levels.length) return [];
  const loud = Float32Array.from(levels).sort()[Math.floor(levels.length * 0.95)], limit = loud * 10 ** (-quiet / 20), parts = [];
  if (!(loud > 0.0005)) return [];
  for (let i = 0; i < levels.length; i++) {
    if (levels[i] <= limit) continue;
    const from = i / rate, to = (i + 1) / rate, before = parts.at(-1);
    if (before && from - before[1] < shortest) before[1] = to; else parts.push([from, to]);
  }
  const end = levels.length / rate;
  return parts.filter(([a, b]) => b - a >= 0.06).map(([a, b]) => [Math.max(0, a - margin), Math.min(end, b + margin)]);
}
// Replaces a clip by its loud parts. Returns { pauses, seconds } that were cut out.
export function cutSilence(project, id, levels, rate, options) {
  const index = project.clips.findIndex((c) => c.id === id), clip = project.clips[index], before = lengthOf(clip), first = Math.floor(clip.start * rate);
  const parts = loudParts(levels.slice(first, Math.ceil(clip.end * rate)), rate, options).map(([a, b]) => ({ ...clip, id: newId(), fadeIn: 0, fadeOut: 0, start: Math.max(clip.start, a + first / rate), end: Math.min(clip.end, b + first / rate) })).filter((c) => c.end - c.start >= SHORTEST);
  if (!parts.length) return { pauses: 0, seconds: 0 };
  parts[0].id = clip.id; parts[0].fadeIn = clip.fadeIn; parts.at(-1).fadeOut = clip.fadeOut;
  project.clips.splice(index, 1, ...parts);
  const seconds = before - parts.reduce((s, c) => s + lengthOf(c), 0);
  const pauses = parts.length - 1 + (parts[0].start - clip.start > SHORTEST) + (clip.end - parts.at(-1).end > SHORTEST);
  return { pauses, seconds };
}

const clock = (s) => { const m = s.trim().match(/^(?:(\d+):)?(\d+):(\d+)[.,](\d{1,3})/); return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, "0")) / 1000 : NaN; };
// Reads .srt and .vtt subtitles.
export function readSubtitles(text) {
  return text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/).flatMap((block) => {
    const lines = block.split("\n"), i = lines.findIndex((l) => l.includes("-->"));
    if (i < 0) return [];
    const [from, to] = lines[i].split("-->").map(clock), words = lines.slice(i + 1).join("\n").replace(/<[^>]+>|\{\\[^}]+\}/g, "").trim();
    return words && to > from ? [{ at: from, length: to - from, text: words }] : [];
  });
}
export function writeSubtitles(texts) {
  const stamp = (s) => { const ms = Math.round(s * 1000), pad = (n, w = 2) => String(n).padStart(w, "0"); return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`; };
  return [...texts].sort((a, b) => a.at - b.at).map((x, i) => `${i + 1}\n${stamp(x.at)} --> ${stamp(x.at + x.length)}\n${x.text}\n`).join("\n");
}
export function sizeFor(ratio, height) {
  const [w, h] = RATIOS[ratio], short = height, even = (n) => Math.round(n / 2) * 2;
  return w >= h ? [even((short * w) / h), short] : [short, even((short * h) / w)];
}
