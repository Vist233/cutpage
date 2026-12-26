// Facts about the edit that point to mistakes. An AI asks for them after its work.
import { layout, total, clipAt } from "./project.js";
import { LEVEL_RATE } from "./media.js";
import { takePictures, soundPieces, mix } from "./export.js";
import { drawText } from "./picture.js";

const MOST_PICTURES = 90, SMALL = 90, DARK = 6, BLOCK = 20, RATE = 48000, READABLE = 21, READABLE_CJK = 11, FAST_CJK = 6; // letters a second
const round = (v) => Math.round(v * 100) / 100, decibel = (v) => Math.round(20 * Math.log10(Math.max(v, 1e-5)) * 10) / 10;
const CJK = /[⺀-鿿가-힯]/g;

// Cuts where the sound of the file goes on: the last word is probably cut off.
export function hardCuts(project, media) {
  const found = [], places = layout(project.clips);
  const loudAt = (m, second) => { const { levels } = m, usual = m.usual ??= Float32Array.from(levels).sort()[Math.floor(levels.length * 0.95)], i = Math.round(second * LEVEL_RATE); return usual > 0.0005 && Math.max(levels[i - 1] ?? 0, levels[i] ?? 0) > usual * 0.2; };
  for (const [i, { clip, at, length }] of places.entries()) {
    const m = media.get(clip.media), next = places[i + 1]?.clip, before = places[i - 1]?.clip;
    if (!m.levels || !clip.volume) continue;
    const goesOn = next?.media === clip.media && Math.abs(next.start - clip.end) < 0.05, cameFrom = before?.media === clip.media && Math.abs(before.end - clip.start) < 0.05;
    if (!goesOn && !clip.fadeOut && clip.end < m.duration - 0.1 && loudAt(m, clip.end)) found.push({ at: round(at + length), clip: clip.id, side: "end" });
    if (!cameFrom && !clip.fadeIn && clip.start > 0.1 && loudAt(m, clip.start)) found.push({ at: round(at), clip: clip.id, side: "start" });
  }
  return found;
}
export function textFaults(project, box) {
  const out = [], length = total(project), texts = [...project.texts].sort((a, b) => a.at - b.at);
  for (const [i, x] of texts.entries()) {
    const cjk = (x.text.match(CJK) || []).length, rest = x.text.replace(CJK, "").replace(/\s/g, "").length, needs = cjk / READABLE_CJK + rest / READABLE, comfy = cjk / FAST_CJK + rest / READABLE, { w, h, W, H, left, top } = box(x), say = (what) => out.push({ id: x.id, at: round(x.at), what });
    if (needs > x.length) say(`too fast to read; it needs about ${needs.toFixed(1)} s and has ${x.length.toFixed(1)} s`);
    else if (cjk > 0 && comfy > x.length) say(`fast to read; comfortable reading needs about ${comfy.toFixed(1)} s and it has ${x.length.toFixed(1)} s`);
    if (left < 0 || top < 0 || left + w > W || top + h > H) say("partly outside the picture");
    if (x.at + x.length > length + 0.1) say("goes on after the end of the video");
    for (const other of texts.slice(i + 1)) { if (other.at >= x.at + x.length - 0.02) break; const b = box(other); if (left < b.left + b.w && b.left < left + w && top < b.top + b.h && b.top < top + h) say(`on top of the text ${other.id}`); }
  }
  return out;
}
async function darkTimes(project, media) {
  const length = total(project), n = Math.min(MOST_PICTURES, Math.max(3, Math.ceil(length))), times = Array.from({ length: n }, (_, i) => (length * (i + 0.5)) / n), dark = [];
  for (const [i, picture] of (await takePictures(project, media, times, SMALL)).entries()) {
    const { data } = picture.getContext("2d").getImageData(0, 0, picture.width, picture.height); let sum = 0;
    for (let k = 0; k < data.length; k += 16) sum += data[k] + data[k + 1] + data[k + 2];
    if (sum / (data.length / 16) / 3 < DARK && clipAt(project.clips, times[i])?.clip.media !== "blank" && !project.texts.some((x) => x.at <= times[i] && times[i] < x.at + x.length)) dark.push(round(times[i]));
  }
  return { every: round(length / n), dark };
}
async function soundFacts(project, media) {
  const pieces = soundPieces(project, media), length = total(project);
  if (!pieces.length) return { sound: "none" };
  const activeAt = (time) => [...new Set(pieces.filter((p) => p.volume && p.at < time + 0.1 && p.at + (p.end - p.start) / (p.speed || 1) > time).map((p) => p.id))];
  let peak = 0, sum = 0, count = 0, silentFrom = null; const quiet = [], windows = [];
  for (let from = 0; from < length; from += BLOCK) {
    const until = Math.min(length, from + BLOCK), sound = await mix(pieces, from, until, RATE), data = sound.getChannelData(0), other = sound.getChannelData(1);
    for (let i = 0; i < data.length; i += RATE / 10) {
      let part = 0, winPeak = 0; const end = Math.min(data.length, i + RATE / 10);
      for (let k = i; k < end; k++) { const amp = Math.max(Math.abs(data[k]), Math.abs(other[k])); winPeak = Math.max(winPeak, amp); peak = Math.max(peak, amp); part += (data[k] ** 2 + other[k] ** 2) / 2; }
      sum += part; count += end - i;
      const time = from + i / RATE, still = Math.sqrt(part / (end - i)) < 0.0005;
      if (winPeak > 0.001) windows.push({ at: round(time), peak: winPeak });
      if (still) silentFrom ??= time; else if (silentFrom !== null) { if (time - silentFrom >= 2) quiet.push([round(silentFrom), round(time)]); silentFrom = null; }
    }
  }
  if (silentFrom !== null && length - silentFrom >= 2) quiet.push([round(silentFrom), round(length)]);
  const loudest = [];
  for (const w of windows.sort((a, b) => b.peak - a.peak)) {
    if (loudest.length >= 3) break;
    if (loudest.some((x) => Math.abs(x.at - w.at) < 1)) continue;
    loudest.push({ at: w.at, decibels: decibel(w.peak), items: activeAt(w.at) });
  }
  return { peakDecibels: decibel(peak), averageDecibels: decibel(Math.sqrt(sum / count)), ...(loudest.length ? { loudest } : {}), ...(peak > 1 ? { tooLoud: "The sound is distorted: turn something down." } : {}), silentForTwoSecondsOrMore: quiet };
}
export async function check(edit, media) {
  const project = structuredClone(edit); // others may go on editing meanwhile
  await Promise.all([...project.clips, ...project.music].map((x) => media.get(x.media).listening));
  const [w, h] = [1280, 720], space = new OffscreenCanvas(...(project.ratio === "9:16" ? [h, w] : project.ratio === "1:1" ? [h, h] : project.ratio === "4:5" ? [h, 900] : [w, h])), context = space.getContext("2d");
  const box = (x) => { const b = drawText(context, x, space.width, space.height); return { left: b.x, top: b.y, w: b.w, h: b.h, W: space.width, H: space.height }; };
  const { every, dark } = await darkTimes(project, media), length = total(project);
  return { length: round(length), blackPicturesAt: dark, pictureEverySeconds: every, cutsInTheMiddleOfSound: hardCuts(project, media), texts: textFaults(project, box), musicAfterTheEnd: project.clips.length ? project.music.filter((m) => m.at + m.end - m.start > length + 0.1).map((m) => m.id) : [], ...(await soundFacts(project, media)) };
}
