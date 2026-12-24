// Opening files and reading pictures and sound from them.
import { stretch } from "./senses.js";
import { Input, ALL_FORMATS, BlobSource, CanvasSink, AudioBufferSink } from "mediabunny";
import { newId, lengthOf, strength, fadesOf, loudnessAt } from "./project.js";

export const LEVEL_RATE = 50; // loudness values per second
const IMAGE_LENGTH = 4, IMAGE_LONGEST = 3600, BLOCK = 1; // seconds

export async function openMedia(file, id = newId()) {
  const media = { id, name: file.name, base: 0, width: 0, height: 0, thumbs: [], levels: null };
  if (file.type.startsWith("image/")) {
    const picture = await createImageBitmap(file);
    return Object.assign(media, { kind: "image", picture, width: picture.width, height: picture.height, duration: IMAGE_LONGEST, firstLength: IMAGE_LENGTH });
  }
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  if (!(await input.canRead())) throw new Error("format");
  let video = await input.getPrimaryVideoTrack(), audio = await input.getPrimaryAudioTrack();
  if (video && !(await video.canDecode())) { const codec = await video.getCodec(); throw new Error(`codec ${codec || "?"}`); }
  if (audio && !(await audio.canDecode())) { media.silent = await audio.getCodec() || "?"; audio = null; }
  if (!video && !audio) throw new Error("format");
  const tracks = [video, audio].filter(Boolean);
  media.base = Math.max(0, await input.getFirstTimestamp(tracks));
  media.duration = (await input.computeDuration(tracks)) - media.base;
  if (video) Object.assign(media, { width: await video.getDisplayWidth(), height: await video.getDisplayHeight() });
  return Object.assign(media, { kind: video ? "video" : "audio", video, audio, firstLength: media.duration });
}

// Small pictures for the timeline, spread over the file.
export async function loadThumbs(media, changed) {
  const height = 54, width = Math.max(1, Math.round((height * media.width) / media.height));
  const small = (source) => { const c = new OffscreenCanvas(width, height); c.getContext("2d").drawImage(source, 0, 0, width, height); return c; };
  if (media.kind === "image") { media.thumbs = [{ time: 0, picture: small(media.picture) }]; return changed(); }
  if (!media.video) return;
  const count = Math.min(80, Math.max(2, Math.ceil(media.duration / 2))), times = Array.from({ length: count }, (_, i) => (media.duration * i) / count);
  const sink = new CanvasSink(media.video, { width, height, fit: "fill", poolSize: 2 });
  let i = 0;
  for await (const frame of sink.canvasesAtTimestamps(times.map((t) => t + media.base))) {
    if (frame) { media.thumbs.push({ time: times[i], picture: small(frame.canvas) }); if (i % 8 === 0) changed(); }
    i++;
  }
  changed();
}

// Pictures of the file itself, `tall` pixels high.
export async function picturesOfFile(media, times, tall) {
  const high = Math.min(tall, media.height), size = { width: Math.max(2, Math.round((high * media.width) / media.height)), height: Math.max(2, high) }, take = (source) => { const c = new OffscreenCanvas(size.width, size.height); c.getContext("2d").drawImage(source, 0, 0, size.width, size.height); return c; };
  if (media.picture) return times.map(() => take(media.picture));
  const out = [], sink = new CanvasSink(media.video, { ...size, fit: "fill", poolSize: 2 });
  for await (const frame of sink.canvasesAtTimestamps(times.map((t) => Math.min(t, media.duration - 0.001) + media.base))) out.push(take(frame?.canvas ?? new OffscreenCanvas(1, 1)));
  return out;
}
// The seconds at which the whole picture changes from one frame to the next. Looked for in steps, then frame by frame.
const LOOK_STEP = 0.5, OTHER = 0.11;
export async function scenesOf(media) {
  const sink = new CanvasSink(media.video, { width: 32, height: 18, fit: "fill", poolSize: 2 }), found = [];
  const dots = (canvas) => { const { data } = canvas.getContext("2d").getImageData(0, 0, 32, 18), out = new Float32Array(32 * 18 * 3); for (let i = 0, k = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) out[k++] = data[i + c] / 255; return out; };
  const apart = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
  const times = Array.from({ length: Math.ceil(media.duration / LOOK_STEP) + 1 }, (_, i) => Math.min(i * LOOK_STEP, media.duration - 0.001)); let old = null, i = 0; const near = [];
  for await (const frame of sink.canvasesAtTimestamps(times.map((t) => t + media.base))) { if (frame) { const now = dots(frame.canvas); if (old && apart(old, now) > OTHER * 0.7) near.push([times[i - 1], times[i]]); old = now; } i++; }
  for (const [from, to] of near) { let last = null, most = 0, at = 0; for await (const { canvas, timestamp } of sink.canvases(from + media.base, to + media.base + 0.05)) { const now = dots(canvas), by = last ? apart(last, now) : 0; if (by > most) { most = by; at = timestamp - media.base; } last = now; } if (most > OTHER && !(at - found.at(-1) < 0.1)) found.push(at); }
  return found;
}

// Loudness over the whole file: for the drawing of the sound and for finding pauses.
export async function loadLevels(media, changed) {
  if (!media.audio) return;
  const levels = new Float32Array(Math.ceil(media.duration * LEVEL_RATE) + 1), counts = new Uint32Array(levels.length);
  let shown = performance.now();
  for await (const { buffer, timestamp } of new AudioBufferSink(media.audio).buffers()) {
    const data = buffer.getChannelData(0), from = timestamp - media.base;
    for (let i = 0; i < data.length; i++) { const k = Math.floor((from + i / buffer.sampleRate) * LEVEL_RATE); if (k >= 0 && k < levels.length) { levels[k] += data[i] * data[i]; counts[k]++; } }
    if (performance.now() - shown > 500) { shown = performance.now(); await new Promise((r) => setTimeout(r)); }
  }
  for (let k = 0; k < levels.length; k++) levels[k] = counts[k] ? Math.sqrt(levels[k] / counts[k]) : 0;
  media.levels = levels;
  changed();
}

// Gives the frames of one clip in order. Going forward is cheap; a jump starts the decoder again.
export class FrameReader {
  constructor(media, largest) {
    this.media = media; this.current = null; this.next = null; this.frames = null; this.queue = Promise.resolve();
    if (media.video) {
      const scale = Math.min(1, largest / Math.max(media.width, media.height));
      this.sink = new CanvasSink(media.video, { width: Math.round(media.width * scale), height: Math.round(media.height * scale), fit: "fill", poolSize: 5 });
    }
  }
  picture() { return this.media.picture || this.current?.canvas || null; }
  // Calls run one after the other, because they share one decoder.
  seek(time) { return (this.queue = this.queue.then(() => this.read(time), () => this.read(time))); }
  async read(time) {
    if (!this.sink || this.closed) return;
    const at = Math.min(time, this.media.duration - 0.001) + this.media.base;
    if (!this.frames || (this.current && at < this.current.timestamp - 0.0005) || at > (this.next || this.current || { timestamp: -9 }).timestamp + 2) {
      await this.frames?.return();
      this.frames = this.sink.canvases(at);
      this.current = (await this.frames.next()).value || null;
      this.next = (await this.frames.next()).value || null;
    }
    while (this.next && this.next.timestamp <= at + 0.0005) { this.current = this.next; this.next = (await this.frames.next()).value || null; }
  }
  close() { this.closed = true; this.queue.finally(() => this.frames?.return()).catch(() => {}); }
}

// Joins the short pieces a decoder gives into blocks of a second, so that the seams between them cannot be heard.
async function* blocks(sink, from, to) {
  let parts = [], start = 0, size = 0;
  const join = () => {
    const { numberOfChannels, sampleRate } = parts[0], whole = new AudioBuffer({ numberOfChannels, sampleRate, length: size });
    for (let c = 0; c < numberOfChannels; c++) { let at = 0; for (const p of parts) { whole.copyToChannel(p.getChannelData(c), c, at); at += p.length; } }
    return { buffer: whole, time: start };
  };
  for await (const { buffer, timestamp } of sink.buffers(from, to)) {
    const gap = parts.length && Math.abs(timestamp - (start + size / buffer.sampleRate)) > 0.01;
    if (parts.length && (gap || size / buffer.sampleRate >= BLOCK || buffer.numberOfChannels !== parts[0].numberOfChannels)) { yield join(); parts = []; size = 0; }
    if (!parts.length) start = timestamp;
    parts.push(buffer); size += buffer.length;
  }
  if (parts.length) yield join();
}

// Sound with another speed keeps its pitch. It is made in parts that always begin at the same places, so that preview and export sound the same; neighbours overlap a little.
const PART = 4, LAP = 0.03;
async function placeStretched(context, output, { media, at, start, end, speed }, first, stop, when, wait) {
  const rate = context.sampleRate, long = (end - start) / speed;
  for (let part = Math.floor((first - at) / PART); at + part * PART < stop; part++) {
    const begins = Math.max(0, part * PART - (part ? LAP : 0)), ends = Math.min(long, (part + 1) * PART), length = Math.ceil((ends - begins) * rate), margin = 0.06, from = Math.max(0, start + begins * speed - margin), to = Math.min(media.duration, start + ends * speed + margin);
    if (await wait?.(when(Math.max(first, at + begins))) === false) return;
    const need = Math.ceil((to - from) * rate), plain = new OfflineAudioContext(2, Math.max(1, need), rate);
    for await (const { buffer, time } of blocks(new AudioBufferSink(media.audio), from + media.base, to + media.base)) { const node = new AudioBufferSourceNode(plain, { buffer }), late = time - media.base - from; node.connect(plain.destination); node.start(Math.max(0, late), Math.max(0, -late)); }
    const sound = await plain.startRendering(), skip = Math.round((start + begins * speed - from) * rate), channels = stretch([0, 1].map((c) => sound.getChannelData(c).subarray(skip)), speed, length, rate), made = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: rate }), lap = Math.round(LAP * rate);
    channels.forEach((c, i) => { if (part) for (let k = 0; k < lap && k < length; k++) c[k] *= k / lap; if (ends < long) for (let k = 0; k < lap && k < length; k++) c[length - 1 - k] *= k / lap; made.copyToChannel(c, i); });
    const offset = Math.max(0, first - at - begins), node = new AudioBufferSourceNode(context, { buffer: made }); node.connect(output);
    if (made.duration > offset) node.start(Math.max(0, when(at + begins + offset)), offset, Math.max(0, stop - at - begins - offset));
  }
}

// Places the sound of one piece of the timeline on an audio context.
// piece = { media, at, start, end, speed, volume, fadeIn, fadeOut }; timeline second `from` sounds at context time `zero`; nothing after `until` is needed.
const FADE = 0.004; // seconds; hides the click of a hard cut
export async function placeSound(context, output, piece, from, until, zero, wait) {
  const { media, at, start, end, speed, volume } = piece, stop = Math.min(at + (end - start) / speed, until);
  if (stop <= from || at >= until || !media.audio || volume === 0) return;
  const first = Math.max(at, from), when = (t) => zero + t - from, gain = new GainNode(context, { gain: 0 });
  gain.connect(output);
  const loud = (t) => volume * strength(piece, at, t, FADE) * loudnessAt(piece.curve, start + (t - at) * speed), [rise, fall] = fadesOf(piece, FADE), ends = at + lengthOf(piece);
  gain.gain.setValueAtTime(loud(first), when(first));
  for (const t of [at + rise, ends - fall, ...(piece.curve || []).map(([s]) => at + (s - start) / speed), stop].sort((a, b) => a - b)) if (t > first && t <= stop) gain.gain.linearRampToValueAtTime(loud(t), when(t));
  const source = (t) => start + (t - at) * speed;
  if (speed !== 1) return placeStretched(context, gain, piece, first, stop, when, wait);
  for await (const { buffer, time } of blocks(new AudioBufferSink(media.audio), source(first) + media.base, source(stop) + media.base)) {
    const begins = time - media.base, offset = Math.max(0, source(first) - begins), length = Math.min(buffer.duration, source(stop) - begins) - offset;
    if (length <= 0) continue;
    const plays = when(at + (begins + offset - start) / speed);
    if (await wait?.(plays) === false) return;
    const node = new AudioBufferSourceNode(context, { buffer, playbackRate: speed });
    node.connect(gain); node.start(Math.max(plays, 0), offset, length);
  }
}
