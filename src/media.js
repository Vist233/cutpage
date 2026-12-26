// Opening files and reading pictures and sound from them.
import { stretch } from "./senses.js";
import { Input, ALL_FORMATS, BlobSource, CanvasSink, VideoSampleSink, AudioBufferSink } from "mediabunny";
import { newId, lengthOf, strength, fadesOf, loudnessAt } from "./project.js";

export const LEVEL_RATE = 50; // loudness values per second
const IMAGE_LENGTH = 4, IMAGE_LONGEST = 3600, BLOCK = 1; // seconds
let blankCanvas;
export function blankMedia() {
  if (!blankCanvas) { blankCanvas = new OffscreenCanvas(16, 9); blankCanvas.getContext("2d").fillRect(0, 0, 16, 9); }
  return { id: "blank", name: "blank", kind: "image", picture: blankCanvas, width: 16, height: 9, duration: IMAGE_LONGEST, firstLength: 2, base: 0, thumbs: [{ time: 0, picture: blankCanvas }], levels: null, audio: null };
}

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

const SLACK = 0.0005; // seconds a time may be too early for a frame and still mean it
const placeIn = (media, time) => Math.max(0, Math.min(time, media.duration - 0.001)) + media.base;

// Pictures of the file itself, `tall` pixels high.
export async function picturesOfFile(media, times, tall) {
  const high = Math.min(tall, media.height), size = { width: Math.max(2, Math.round((high * media.width) / media.height)), height: Math.max(2, high) }, take = (source) => { const c = new OffscreenCanvas(size.width, size.height); c.getContext("2d").drawImage(source, 0, 0, size.width, size.height); return c; };
  if (media.picture) return times.map(() => take(media.picture));
  const out = [], sink = new CanvasSink(media.video, { ...size, fit: "fill", poolSize: 2 });
  for await (const frame of sink.canvasesAtTimestamps(times.map((t) => placeIn(media, t) + SLACK))) out.push(take(frame?.canvas ?? new OffscreenCanvas(1, 1)));
  return out;
}
// The seconds at which the whole picture changes from one frame to the next, and stays changed: a flash is no new scene. Every frame is decoded once.
const OTHER = 0.11, STAYS = 0.2, ACROSS = 32, DOWN = 18;
export async function scenesOf(media, progress) {
  const sink = new VideoSampleSink(media.video), found = [], small = new OffscreenCanvas(ACROSS, DOWN).getContext("2d", { willReadFrequently: true }); let bytes = null;
  // Reading the pixels where they are is six times as fast as drawing each frame small. 16 points of each field are enough. Brightness counts most, as for the eye.
  const dots = async (frame) => {
    const out = new Float32Array(ACROSS * DOWN * 3), { format } = frame;
    if (format !== "I420" && format !== "NV12") { frame.draw(small, 0, 0, ACROSS, DOWN); const { data } = small.getImageData(0, 0, ACROSS, DOWN); for (let i = 0, k = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) out[k++] = data[i + c] / 255; return out; }
    const need = frame.allocationSize(); if (bytes?.length !== need) bytes = new Uint8Array(need);
    const planes = await frame.copyTo(bytes), w = frame.codedWidth, h = frame.codedHeight, mean = (plane, wide, high, step, shift, x, y) => { let s = 0; for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) s += bytes[plane.offset + Math.floor(((y + (a + 0.5) / 4) * high) / DOWN) * plane.stride + Math.floor(((x + (b + 0.5) / 4) * wide) / ACROSS) * step + shift]; return s / 4080; };
    const half = [w >> 1, h >> 1], [Y, U, V] = planes; let k = 0;
    for (let y = 0; y < DOWN; y++) for (let x = 0; x < ACROSS; x++) {
      const l = mean(Y, w, h, 1, 0, x, y), u = (format === "NV12" ? mean(U, ...half, 2, 0, x, y) : mean(U, ...half, 1, 0, x, y)) - 0.5, v = (format === "NV12" ? mean(U, ...half, 2, 1, x, y) : mean(V, ...half, 1, 0, x, y)) - 0.5;
      out[k++] = l + 1.5 * v; out[k++] = l - 0.2 * u - 0.5 * v; out[k++] = l + 1.8 * u;
    }
    return out;
  };
  const apart = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
  let last = null, maybe = null, told = performance.now();
  for await (const frame of sink.samples()) {
    const at = frame.timestamp - media.base; let now; try { now = await dots(frame); } finally { frame.close(); }
    const by = last ? apart(last, now) : 0;
    if (maybe && at - maybe.at >= STAYS) { if (apart(maybe.before, now) > OTHER * 0.7) found.push(maybe.at); maybe = null; }
    if (by > OTHER && !(maybe && maybe.by >= by)) maybe = { at, by, before: maybe?.before ?? last };
    last = now;
    if (performance.now() - told > 500) { told = performance.now(); progress?.(at / media.duration); await new Promise((r) => setTimeout(r)); }
  }
  if (maybe && apart(maybe.before, last) > OTHER * 0.7) found.push(maybe.at);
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

// The size of a picture whose longer side is at most `largest`; also of a very flat one at least one pixel.
const within = (media, largest) => { const scale = Math.min(1, largest / Math.max(media.width, media.height)); return { width: Math.max(1, Math.round(media.width * scale)), height: Math.max(1, Math.round(media.height * scale)), fit: "fill" }; };

// Stills at `times`, which rise: no frame is decoded twice, and only the pictures that are asked for are drawn, not every frame on the way to them.
export class StillReader {
  constructor(media, largest, times) {
    this.media = media; this.current = null;
    if (!media.video) return;
    this.sink = new CanvasSink(media.video, { ...within(media, largest), poolSize: 1 });
    this.stills = this.sink.canvasesAtTimestamps(times.map((time) => placeIn(media, time) + SLACK));
  }
  picture() { return this.media.picture || this.current?.canvas || null; }
  // Goes to the next of the times.
  async next() {
    if (!this.sink) return;
    this.current = (await this.stills.next()).value ?? null;
    if (!this.current) for await (const first of this.sink.canvases()) { this.current = first; break; } // the picture begins later than the sound
  }
  close() { this.stills?.return().catch(() => {}); if (this.current) this.current.canvas.width = this.current.canvas.height = 0; this.current = this.stills = this.sink = null; }
}

// Gives the frames of one clip in order. Going forward is cheap; a jump starts the decoder again.
export class FrameReader {
  constructor(media, largest) {
    this.media = media; this.current = null; this.next = null; this.frames = null; this.queue = Promise.resolve();
    if (media.video) this.sink = new CanvasSink(media.video, { ...within(media, largest), poolSize: 5 });
  }
  picture() { return this.media.picture || this.current?.canvas || null; }
  // Calls run one after the other, because they share one decoder.
  seek(time) { return (this.queue = this.queue.then(() => this.read(time), () => this.read(time))); }
  async read(time) {
    if (!this.sink || this.closed) return;
    const at = placeIn(this.media, time);
    if (!this.frames || (this.current && at < this.current.timestamp - SLACK) || at > (this.next || this.current || { timestamp: -9 }).timestamp + 2) {
      await this.frames?.return();
      this.frames = this.sink.canvases(at);
      this.current = (await this.frames.next()).value || null;
      this.next = (await this.frames.next()).value || null;
    }
    while (this.next && this.next.timestamp <= at + SLACK) { this.current = this.next; this.next = (await this.frames.next()).value || null; }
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
