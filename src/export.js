// Writes the finished video in the browser.
import { Output, Mp4OutputFormat, WebMOutputFormat, BufferTarget, StreamTarget, CanvasSource, AudioBufferSource, getFirstEncodableVideoCodec, getFirstEncodableAudioCodec } from "mediabunny";
import { FrameReader, StillReader, placeSound } from "./media.js";
import { layout, total, picturesAt, sizeFor } from "./project.js";
import { drawMoment } from "./picture.js";

const SOUND_RATE = 48000, SOUND_BLOCK = 10;
export const bitrateFor = (w, h, rate) => Math.round(w * h * rate * 0.14);

export function soundPieces(project, media) {
  return [...layout(project.clips).map(({ clip, at }) => ({ ...clip, at, media: media.get(clip.media) })), ...project.overlays.map((o) => ({ ...o, media: media.get(o.media) })), ...project.music.map((m) => ({ ...m, speed: 1, media: media.get(m.media) }))].filter((p) => p.media.audio);
}
export async function chooseFormat(width, height, bitrate) {
  const options = { width, height, bitrate }, sound = { numberOfChannels: 2, sampleRate: SOUND_RATE, bitrate: 192_000 };
  const h264 = await getFirstEncodableVideoCodec(["avc"], options);
  if (h264) return { ending: "mp4", video: h264, audio: await getFirstEncodableAudioCodec(["aac", "opus"], sound) };
  const open = await getFirstEncodableVideoCodec(["vp9", "vp8"], options);
  return open && { ending: "webm", video: open, audio: await getFirstEncodableAudioCodec(["opus"], sound) };
}

// The sound of all pieces between two seconds of the timeline.
export async function mix(pieces, from, until, sampleRate) {
  const context = new OfflineAudioContext(2, Math.max(1, Math.round((until - from) * sampleRate)), sampleRate);
  await Promise.all(pieces.map((p) => placeSound(context, context.destination, p, from, until, 0)));
  return context.startRendering();
}

// The longest side at which an item is needed in a picture of this size.
const longest = (item, w, h) => Math.max(w, h) * (item.fit === "contain" ? 1 : 2) * item.zoom;
// The pictures at the given times (in rising order), each on its own canvas.
export async function takePictures(edit, media, times, height) {
  const project = structuredClone(edit); // others may go on editing meanwhile
  const [w, h] = sizeFor(project.ratio, height), readers = new Map(), pictures = [], moments = times.map((time) => picturesAt(project, time));
  try {
    for (const [i, seen] of moments.entries()) {
      const canvas = new OffscreenCanvas(w, h);
      for (const [id, r] of readers) if (!seen.some((p) => p.item.id === id)) { r.close(); readers.delete(id); }
      for (const { item } of seen) {
        if (!readers.has(item.id)) readers.set(item.id, new StillReader(media.get(item.media), longest(item, w, h), moments.flat().filter((p) => p.item.id === item.id).map((p) => p.time)));
        await readers.get(item.id).next();
      }
      drawMoment(canvas.getContext("2d", { alpha: false }), project, times[i], (item) => readers.get(item.id));
      pictures.push(canvas);
    }
    return pictures;
  } finally { for (const r of readers.values()) r.close(); }
}

// `writable` is optional: a stream to a file on disk for long videos. Returns a Blob when it is missing.
export async function exportVideo(project, media, { height, rate, writable, signal, progress }) {
  const [w, h] = sizeFor(project.ratio, height), length = total(project), bitrate = bitrateFor(w, h, rate), format = await chooseFormat(w, h, bitrate);
  if (!format) throw new Error("encoder");
  const target = writable ? new StreamTarget(writable, { chunked: true }) : new BufferTarget();
  const output = new Output({ target, format: format.ending === "mp4" ? new Mp4OutputFormat({ fastStart: writable ? false : "in-memory" }) : new WebMOutputFormat() });
  const canvas = new OffscreenCanvas(w, h), context = canvas.getContext("2d", { alpha: false }), picture = new CanvasSource(canvas, { codec: format.video, bitrate, keyFrameInterval: 2 });
  output.addVideoTrack(picture, { frameRate: rate });
  const pieces = soundPieces(project, media), sound = pieces.length && format.audio ? new AudioBufferSource({ codec: format.audio, bitrate: 192_000 }) : null;
  if (sound) output.addAudioTrack(sound);
  await output.start();

  const readers = new Map(), reader = (clip) => readers.get(clip.id);
  let heard = 0;
  const addSound = async () => { const until = Math.min(length, heard + SOUND_BLOCK); await sound.add(await mix(pieces, heard, until, SOUND_RATE)); heard = until; };
  try {
    const frames = Math.max(1, Math.round(length * rate));
    for (let i = 0; i < frames; i++) {
      signal?.throwIfAborted();
      const time = i / rate, seen = picturesAt(project, time);
      if (sound && time >= heard && heard < length) await addSound();
      for (const [id, r] of readers) if (!seen.some((p) => p.item.id === id)) { r.close(); readers.delete(id); }
      for (const { item } of seen) if (!reader(item)) readers.set(item.id, new FrameReader(media.get(item.media), longest(item, w, h)));
      await Promise.all(seen.map((p) => reader(p.item).seek(p.time)));
      drawMoment(context, project, time, reader);
      await picture.add(time, 1 / rate);
      if (i % 5 === 0) progress?.(i / frames);
    }
    await output.finalize();
  } catch (error) { await output.cancel().catch(() => {}); throw error; } finally { for (const r of readers.values()) r.close(); }
  progress?.(1);
  return { ending: format.ending, blob: writable ? null : new Blob([target.buffer], { type: `video/${format.ending}` }), width: w, height: h, audio: sound ? format.audio : null };
}
