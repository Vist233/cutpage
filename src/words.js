// Speech to words on the person's own computer. The recogniser (Whisper) is not part of this file: it is downloaded when it is first needed and then kept by the browser.
// Nothing of the video leaves the computer.
import { LEVEL_RATE } from "./media.js";
import { mix } from "./export.js";
import { speechParts, settle } from "./senses.js";
import { loudParts } from "./project.js";

const LIBRARY = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2", RATE = 16000;
export const SIZES = { quick: "onnx-community/whisper-base_timestamped", better: "onnx-community/whisper-small_timestamped" };
const PROGRAM = `
let pipe, name;
onmessage = async ({ data: { id, model, audio, language } }) => {
  try {
    if (name !== model) {
      const { pipeline } = await import(${JSON.stringify(LIBRARY)});
      const files = {}, tell = (p) => { if (p.status === "progress") { files[p.file] = [p.loaded, p.total]; const all = Object.values(files); postMessage({ loading: all.reduce((s, f) => s + f[0], 0), of: all.reduce((s, f) => s + f[1], 0) }); } };
      const gpu = Boolean(await navigator.gpu?.requestAdapter().catch(() => null));
      const make = (device, dtype) => pipeline("automatic-speech-recognition", model, { device, dtype, progress_callback: tell });
      try { pipe = gpu ? await make("webgpu", { encoder_model: "fp32", decoder_model_merged: "q4" }) : await make("wasm", "q8"); } catch (error) { if (!gpu) throw error; pipe = await make("wasm", "q8"); }
      name = model;
    }
    const { text, chunks } = await pipe(audio, { return_timestamps: "word", ...(language ? { language, task: "transcribe" } : {}) });
    postMessage({ id, text, words: chunks.map((c) => [c.timestamp[0], c.timestamp[1], c.text]) });
  } catch (error) { postMessage({ id, error: String(error?.message || error) }); }
};`;
let worker = null, next = 1; const waiting = new Map(); let told = () => {};
function ask(message, transfer) {
  if (!worker) {
    worker = new Worker(URL.createObjectURL(new Blob([PROGRAM], { type: "text/javascript" })));
    worker.onmessage = ({ data }) => { if (data.loading !== undefined) return told(data); const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w?.reject(new Error(data.error)); else w?.resolve(data); };
    worker.onerror = (e) => { for (const w of waiting.values()) w.reject(new Error(e.message || "the speech recogniser could not start")); waiting.clear(); worker = null; };
  }
  return new Promise((resolve, reject) => { const id = next++; waiting.set(id, { resolve, reject }); worker.postMessage({ ...message, id }, transfer); });
}

// The sound of a whole file, or a part of it, in one channel.
export async function soundOf(media, from, to, rate) {
  const buffer = await mix([{ media, at: 0, start: 0, end: media.duration, speed: 1, volume: 1 }], from, to, rate), left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  return left.map((v, i) => (v + right[i]) / 2);
}
// Returns [{ from, to, text }] in seconds of the file. `progress({ part } | { loading, of })`.
export async function wordsOf(media, { language, size = "quick" }, progress) {
  await media.listening;
  const parts = speechParts(media.levels, LEVEL_RATE), words = []; told = progress;
  for (const [i, [from, to]] of parts.entries()) {
    progress({ part: i / parts.length });
    const audio = await soundOf(media, from, Math.min(to, media.duration), RATE), { words: found } = await ask({ model: SIZES[size], audio, language }, [audio.buffer]);
    let last = from;
    for (const [a, b, text] of found) { const clean = text.trim(); if (!clean) continue; const start = Math.max(last, from + (a ?? 0)), end = Math.max(start + 0.02, Math.min(to, from + (b ?? a ?? 0) || to)); words.push({ from: start, to: end, text: clean }); last = start; }
  }
  return settle(words, loudParts(media.levels, LEVEL_RATE, { shortest: 0.2, margin: 0 }));
}
