// What the sound and the pictures of a file say: beats, places for cutting speech into parts, sentences, subtitles. Plain functions without a page.
const round = (v) => Math.round(v * 1000) / 1000;
const CJK = /[⺀-鿿가-힯]/;

// The beat of music. `samples` at `rate`. Returns { bpm, beats } or null when there is no clear beat. When people play, the tempo changes; then { bpm, beats, changing: true }.
// A steady grid is exact, but beside the music as soon as the tempo changes a little. So the beats that lie better on the beginnings of notes win.
export function findBeats(samples, rate) {
  const steady = steadyBeats(samples, rate), on = onsets(samples, rate), changing = changingBeats(on, rate);
  if (!steady || !changing) return steady || changing;
  const hit = ({ beats }) => beats.reduce((sum, b) => { const i = Math.round(b * perSecond(rate)); return sum + Math.max(on[i - 2] || 0, on[i - 1] || 0, on[i] || 0, on[i + 1] || 0, on[i + 2] || 0); }, 0) / beats.length;
  return hit(changing) > hit(steady) * 1.15 ? changing : steady;
}
const stepOf = (rate) => Math.round(rate / 100), perSecond = (rate) => rate / stepOf(rate); // about 100 values a second
function steadyBeats(samples, rate) {
  const step = Math.round(rate / 100), n = Math.floor(samples.length / step), rise = new Float32Array(n); let before = 0;
  for (let i = 0; i < n; i++) { let sum = 0; for (let k = i * step; k < (i + 1) * step; k++) sum += samples[k] * samples[k]; const loud = Math.log10(1e-5 + sum / step); rise[i] = Math.max(0, i ? loud - before : 0); before = loud; }
  const mean = rise.reduce((a, b) => a + b, 0) / n, flux = rise.map((v) => v - mean), power = flux.reduce((a, v) => a + v * v, 0);
  if (n < 300 || !(power > 0.003 * n)) return null; // a steady sound or noise
  const alike = (lag) => { let s = 0; for (let i = lag; i < n; i++) s += flux[i] * flux[i - lag]; return s / power; };
  let best = 0, period = 0;
  for (let lag = 33; lag <= 86; lag++) { const v = (alike(lag) + 0.5 * alike(2 * lag)) * (1 - Math.abs(Math.log2(lag / 50)) * 0.15); if (v > best) { best = v; period = lag; } }
  if (best < 0.2) return null;
  // Finer than one step: the multiple of the period that fits best over a longer time.
  let exact = period, fits = -1;
  for (let p = period - 0.6; p <= period + 0.6; p += 0.02) { let s = 0; for (let k = 4; k <= 32 && p * k < n / 2; k += 4) { const i = Math.floor(p * k), part = p * k - i; s += alike(i) * (1 - part) + alike(i + 1) * part; } if (s > fits) { fits = s; exact = p; } }
  let start = 0, most = -1;
  for (let o = 0; o < exact; o++) { let s = 0; for (let t = o; t < n; t += exact) s += rise[Math.round(t)] || 0; if (s > most) { most = s; start = o; } }
  const beats = []; let at = start;
  while (at < n) { let top = Math.round(at); for (let i = Math.round(at) - 4; i <= at + 4; i++) if ((rise[i] || 0) > (rise[top] || 0)) top = i; if ((rise[top] || 0) > 4 * mean) at = (at + top) / 2; beats.push(round((at * step) / rate)); at += exact; }
  return { bpm: Math.round((60 * rate) / step / exact), beats };
}

// Where notes begin, 100 values a second: how much louder each of four bands gets. A tone hides in the whole sound, but not in its own band.
function onsets(samples, rate) {
  const step = stepOf(rate), n = Math.floor(samples.length / step), pass = [200, 800, 3000].map((f) => 1 - Math.exp((-2 * Math.PI * f) / rate)), low = [0, 0, 0], before = [], out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const power = [0, 0, 0, 0];
    for (let k = i * step; k < (i + 1) * step; k++) {
      const v = samples[k]; for (let b = 0; b < 3; b++) low[b] += pass[b] * (v - low[b]);
      power[0] += low[0] ** 2; power[1] += (low[1] - low[0]) ** 2; power[2] += (low[2] - low[1]) ** 2; power[3] += (v - low[2]) ** 2;
    }
    power.forEach((p, b) => { const loud = Math.log10(1e-6 + p / step); if (i) out[i] += Math.max(0, loud - before[b]); before[b] = i ? (before[b] + loud) / 2 : loud; });
  }
  return out;
}
// The usual distance of beats from windows of eight seconds, then the row of beats that hits the most onsets and keeps nearly that distance from one to the next.
const WINDOW = 800, SURE = 0.13, KEEP = 60;
function changingBeats(on, rate) {
  const n = on.length, alike = new Float32Array(202); let used = 0;
  for (let a = 0; a + WINDOW <= n; a += WINDOW / 2) {
    const part = on.subarray(a, a + WINDOW), mean = part.reduce((x, y) => x + y, 0) / WINDOW, power = part.reduce((x, y) => x + (y - mean) ** 2, 0);
    if (power < 1e-4 * WINDOW) continue;
    used++; for (let lag = 33; lag < 202; lag++) { let s = 0; for (let i = lag; i < WINDOW; i++) s += (part[i] - mean) * (part[i - lag] - mean); alike[lag] += (s / power) * (WINDOW / (WINDOW - lag)); }
  }
  let best = 0, period = 0;
  for (let lag = 33; lag <= 100; lag++) { const v = ((alike[lag] + 0.5 * alike[2 * lag]) / Math.max(1, used)) * (1 - Math.abs(Math.log2(lag / 60)) * 0.15); if (v > best) { best = v; period = lag; } }
  if (best < SURE) return null;
  const mean = on.reduce((x, y) => x + y, 0) / n, spread = Math.sqrt(on.reduce((x, y) => x + (y - mean) ** 2, 0) / n), score = new Float32Array(n), from = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let most = 0; for (let j = Math.max(0, i - Math.round(period * 1.6)); j <= i - Math.round(period * 0.6); j++) { const v = score[j] - KEEP * Math.log((i - j) / period) ** 2; if (v > most) { most = v; from[i] = j; } }
    score[i] = most + ((on[i - 1] || 0) / 2 + on[i] + (on[i + 1] || 0) / 2) / 2 / spread;
  }
  let at = n - 1; for (let i = Math.max(0, n - Math.round(period * 1.2)); i < n; i++) if (score[i] > score[at]) at = i;
  const beats = []; for (; at >= 0; at = from[at]) beats.push(round(at / perSecond(rate)));
  beats.reverse(); const gaps = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b);
  return { bpm: Math.round(60 / gaps[Math.floor(gaps.length / 2)]), beats, changing: true };
}

// Parts of at most `longest` seconds for the recogniser, cut where it is quiet; parts without sound are left out.
export function speechParts(levels, rate, longest = 28) {
  const parts = [], end = levels.length, usual = Float32Array.from(levels).sort()[Math.floor(end * 0.95)] || 0, most = longest * rate; let from = 0;
  while (from < end) {
    let to = Math.min(end, from + most);
    if (to < end) { let least = Infinity; for (let i = from + Math.floor(most / 2); i < from + most - 5; i++) { const v = levels[i - 2] + levels[i - 1] + levels[i] + levels[i + 1] + levels[i + 2]; if (v <= least) { least = v; to = i; } } }
    if (usual > 0.0005 && levels.subarray(from, to).some((v) => v > usual * 0.05)) parts.push([from / rate, to / rate]);
    from = to;
  }
  return parts;
}
const joined = (words) => words.reduce((text, { text: w }) => text + (text && !(CJK.test(text.at(-1)) || CJK.test(w[0])) && !/^[.,!?;:，。！？；：、]/.test(w) ? " " : "") + w, "");
// words = [{ from, to, text, last }]. Sentences end with a mark or a pause.
const PAUSE = 0.7, ends = (w, next) => w.last || /[.!?。！？]$/.test(w.text) || next.from - w.to > PAUSE;
export function sentences(words) {
  const out = []; let now = [];
  words.forEach((w, i) => { now.push(w); const next = words[i + 1]; if (!next || ends(w, next)) { out.push({ from: round(now[0].from), to: round(w.to), text: joined(now) }); now = []; } });
  return out;
}
// The recogniser is up to a quarter of a second wrong about where words begin and end, and it often lets the last word run on through a pause. Where there is a pause, the sound itself says it exactly: heard = [[from, to]].
export function settle(words, heard, most = 0.5) {
  const partOf = ({ from, to }) => { let best = -1, most = 0; heard.forEach(([a, b], i) => { const both = Math.min(b, to) - Math.max(a, from); if (both > most) { most = both; best = i; } }); return best; };
  const parts = words.map(partOf), out = words.map((w) => ({ ...w }));
  out.forEach((w, i) => {
    if (parts[i] < 0) return;
    const [a, b] = heard[parts[i]];
    if (parts[i - 1] !== parts[i] && a - w.from > -most) w.from = Math.max(0, a - 0.03);
    if (parts[i + 1] !== parts[i] && b - w.to < most) w.to = b + 0.05;
  });
  out.forEach((w, i) => { if (i) w.from = Math.max(w.from, out[i - 1].from); w.to = Math.max(w.to, w.from + 0.02); if (out[i + 1] && out[i + 1].from > w.from + 0.02) w.to = Math.min(w.to, out[i + 1].from); });
  // The pause may be cut out later; the sentence still ends here.
  out.forEach((w, i) => { if (out[i + 1]?.from - w.to > PAUSE) w.last = true; });
  return out;
}
// Short lines that can be read in time, for subtitles. Lines of one sentence are about equally long, so that no word stands alone. None goes on after `end`.
export function subtitleLines(words, letters = 42, end = Infinity) {
  const weight = (list) => [...joined(list)].reduce((s, c) => s + (CJK.test(c) ? 2.1 : 1), 0), groups = [], lines = [];
  const fill = (group, limit) => { const out = []; for (const w of group) { const now = out.at(-1); if (now && weight([...now, w]) <= limit && w.to - now[0].from <= 5) now.push(w); else out.push([w]); } return out; };
  words.forEach((w, i) => { const last = words[i - 1]; if (!last || ends(last, w)) groups.push([]); groups.at(-1).push(w); });
  for (const group of groups) { const least = fill(group, letters); let best = least; for (let limit = Math.ceil(weight(group) / least.length); limit < letters; limit++) { const even = fill(group, limit); if (even.length <= least.length) { best = even; break; } } lines.push(...best); }
  return lines.map((line, i) => { const at = line[0].from, next = lines[i + 1]?.[0].from ?? Infinity, stop = Math.max(line.at(-1).to, at + 0.8) + 0.25; return { at: round(at), length: round(Math.min(stop, Math.max(next, at + 0.3), end) - at), text: joined(line) }; }).filter((x) => x.length > 0);
}
// The words of a file as they are heard on the timeline. places = layout(clips).
// A word belongs to the clip that has its middle. The recogniser may stretch a word over a pause; when its middle was cut out with the pause, it belongs to the clip in which it begins and is heard for a moment.
const MOMENT = 0.15;
export function wordsOnTimeline(places, wordsOf) {
  const heard = places.filter(({ clip }) => clip.volume), holds = (clip, time) => time >= clip.start && time < clip.end;
  return heard.flatMap(({ clip, at }) => (wordsOf(clip.media) || []).filter((w) => {
    const middle = (w.from + w.to) / 2;
    return holds(clip, middle) || (holds(clip, w.from) && clip.end - w.from >= MOMENT && !heard.some((p) => p.clip.media === clip.media && holds(p.clip, middle)));
  }).map((w) => ({ from: at + Math.max(0, w.from - clip.start) / clip.speed, to: at + (Math.min(w.to, clip.end) - clip.start) / clip.speed, text: w.text, ...(w.last ? { last: true } : {}) })));
}
// How loud music should be while somebody speaks: points [second of the file, part of the loudness].
export function dips(item, speech, { to, fade }) {
  const from = item.at, end = item.at + item.end - item.start, points = [], add = (time, value) => { const t = round(Math.min(end, Math.max(from, time)) - from + item.start); if (points.at(-1)?.[0] === t) points.at(-1)[1] = value; else points.push([t, value]); }, joinedParts = [];
  for (const [a, b] of speech) { if (b <= from || a >= end) continue; const last = joinedParts.at(-1); if (last && a - last[1] < 2 * fade + 0.3) last[1] = Math.max(last[1], b); else joinedParts.push([a, b]); }
  for (const [a, b] of joinedParts) { if (a - fade > from) add(a - fade, 1); add(a, to); add(b, to); if (b + fade < end) add(b + fade, 1); }
  return points;
}

// Faster or slower sound with the same pitch: short overlapping pieces, each taken where it fits best to the one before (WSOLA).
export function stretch(channels, speed, length, rate) {
  const size = Math.round(rate * 0.04), hop = size >> 1, reach = Math.round(rate * 0.012), out = channels.map(() => new Float32Array(length)), window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)), first = channels[0], most = first.length;
  let last = 0;
  for (let to = -hop, n = 0; to < length; to += hop, n++) {
    const ideal = Math.round(to * speed); let from = ideal;
    if (n) { // compare with how the piece before would have gone on
      const next = last + hop; let best = -Infinity;
      for (let d = -reach; d <= reach; d += 2) { let s = 0; for (let k = 0; k < hop; k += 4) s += (first[ideal + d + k] || 0) * (first[next + k] || 0); s -= Math.abs(d) * 1e-7; if (s > best) { best = s; from = ideal + d; } }
    }
    channels.forEach((c, i) => { const o = out[i]; for (let k = Math.max(0, -to); k < size && to + k < length; k++) { const at = from + k; if (at >= 0 && at < most) o[to + k] += c[at] * window[k]; } });
    last = from;
  }
  return out;
}
