// The edit itself: plain data and functions without a page, so that they can be tested alone. All times are in seconds.
// project = { ratio, clips: [{ id, media, start, end, speed, volume, fit }], texts: [{ id, at, length, text, x, y, size, color, style }], music: [{ id, media, at, start, end, volume }] }

export const SHORTEST = 0.05;
export const RATIOS = { "16:9": [16, 9], "9:16": [9, 16], "1:1": [1, 1], "4:5": [4, 5] };
let last = 0;
export const newId = () => `i${Date.now().toString(36)}${(last++).toString(36)}`;
export const emptyProject = () => ({ ratio: "16:9", clips: [], texts: [], music: [] });

export const lengthOf = (clip) => (clip.end - clip.start) / clip.speed;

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

// Cuts the clip under `time` in two. Returns the id of the right part, or null when the cut would be too close to an edge.
export function split(project, time) {
  const place = layout(project.clips).find((p) => time > p.at && time < p.at + p.length);
  if (!place) return null;
  const { clip } = place, middle = clip.start + (time - place.at) * clip.speed;
  if (middle - clip.start < SHORTEST || clip.end - middle < SHORTEST) return null;
  const right = { ...clip, id: newId(), start: middle };
  clip.end = middle;
  project.clips.splice(project.clips.indexOf(clip) + 1, 0, right);
  return right.id;
}
export function splitMusic(project, id, time) {
  const piece = project.music.find((m) => m.id === id), middle = piece && piece.start + time - piece.at;
  if (!piece || middle - piece.start < SHORTEST || piece.end - middle < SHORTEST) return null;
  const right = { ...piece, id: newId(), at: time, start: middle };
  piece.end = middle;
  project.music.push(right);
  return right.id;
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
export function remove(project, id) { for (const track of ["clips", "texts", "music"]) project[track] = project[track].filter((x) => x.id !== id); }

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
  const parts = loudParts(levels.slice(first, Math.ceil(clip.end * rate)), rate, options).map(([a, b]) => ({ ...clip, id: newId(), start: Math.max(clip.start, a + first / rate), end: Math.min(clip.end, b + first / rate) })).filter((c) => c.end - c.start >= SHORTEST);
  if (!parts.length) return { pauses: 0, seconds: 0 };
  parts[0].id = clip.id;
  project.clips.splice(index, 1, ...parts);
  const seconds = before - parts.reduce((s, c) => s + lengthOf(c), 0);
  const pauses = parts.length - 1 + (parts[0].start - clip.start > 0.01) + (clip.end - parts.at(-1).end > 0.01);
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
