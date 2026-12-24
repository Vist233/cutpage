// The edit as a file that a person or an AI can read and write: cutpage.json. One item per line; what is as usual is left out.
import { LOOK, RATIOS, SHORTEST, emptyProject, newId } from "./project.js";
import { FIELDS, problem } from "./fields.js";
import { TRACKS } from "./rules.js";

const SOUND = { volume: 1, fadeIn: 0, fadeOut: 0 };
const USUAL = { clips: { ...SOUND, ...LOOK, speed: 1, fit: "contain" }, overlays: { ...SOUND, ...LOOK, speed: 1, fit: "contain" }, music: SOUND, texts: { x: 0.5, y: 0.85, size: 0.075, color: "#ffffff", style: "outline" } };
const PERSON = { keep: { type: "boolean", description: "" }, silent: { type: "boolean", description: "" }, note: { type: "string", description: "" }, between: { type: "array", description: "", maxItems: 2, items: { type: "number", description: "", minimum: 0, maximum: 360000 } } };
const NOTES = { type: "array", description: "", maxItems: 1000, items: { type: "object", description: "", required: ["id", "at", "text"], properties: { id: { type: "string", description: "" }, at: { type: "number", description: "" }, text: { type: "string", description: "" } } } };
const NEEDED = { clips: ["file", "start", "end"], overlays: ["file", "at", "start", "end", "size"], music: ["file", "at", "start", "end"], texts: ["text", "at", "length"] };
const round = (v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : Array.isArray(v) ? v.map(round) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v);

function schemaOf(track) {
  const { textColor, zoom, fit, to, melt, hide, ...fields } = FIELDS[track], more = track === "texts" ? { color: textColor } : { file: { type: "string", description: "" }, ...(track === "music" ? {} : { zoom: FIELDS.clips.zoom, fit: FIELDS.clips.fit, ...(track === "clips" ? { to, melt, hide } : {}) }) };
  return { type: "object", properties: { id: { type: "string", description: "" }, ...fields, ...more, ...PERSON }, required: NEEDED[track] };
}
const SCHEMAS = Object.fromEntries(TRACKS.map((track) => [track, schemaOf(track)]));

export function writeEdit(project, rev) {
  const lines = (track) => project[track].map(({ media, id, ...rest }) => { const out = { id, ...(media === undefined ? {} : { file: media }) }; for (const [key, v] of Object.entries(rest)) if (v !== USUAL[track][key] && v !== undefined && v !== false && v !== "" && !(Array.isArray(v) && !v.length)) out[key] = round(v); return `    ${JSON.stringify(out)}`; }).join(",\n");
  return `{\n  "help": "cutpage-ai/HOW.md",\n  "rev": ${rev},\n  "ratio": ${JSON.stringify(project.ratio)},\n  "wish": ${JSON.stringify(project.wish)},\n  "notes": ${JSON.stringify(project.notes.map((n) => ({ ...n, at: round(n.at) })))},\n${TRACKS.map((track) => `  "${track}": [${project[track].length ? `\n${lines(track)}\n  ` : ""}]`).join(",\n")}\n}\n`;
}
// `durations`: name of a file -> seconds. Throws an error that says what is wrong.
export function readEdit(text, durations) {
  let raw;
  try { raw = JSON.parse(text); } catch (error) { throw new Error(`This is not JSON: ${error.message}`); }
  if (typeof raw !== "object" || !raw || Array.isArray(raw)) throw new Error("The file must hold one object.");
  const { help, rev, ratio = "16:9", wish = "", notes = [], ...tracks } = raw, project = { ...emptyProject(), ratio, wish, notes }, ids = new Set();
  if (!RATIOS[ratio]) throw new Error(`ratio must be one of: ${Object.keys(RATIOS).join(", ")}`);
  if (typeof wish !== "string") throw new Error("wish must be of type string");
  const badNote = problem(notes, NOTES, "notes"); if (badNote) throw new Error(badNote);
  for (const key of Object.keys(tracks)) if (!TRACKS.includes(key)) throw new Error(`${key} is not known here; possible: ${TRACKS.join(", ")}`);
  for (const track of TRACKS) {
    if (!Array.isArray(raw[track] ?? [])) throw new Error(`${track} must be a list`);
    project[track] = (raw[track] ?? []).map((given, i) => {
      const where = `${track}[${i}]`, bad = problem(given, SCHEMAS[track], where);
      if (bad) throw new Error(bad);
      const { file, ...rest } = given, item = { id: newId(), ...USUAL[track], ...rest };
      if (ids.has(item.id)) throw new Error(`${where}.id "${item.id}" is there twice; leave the id out for a new item`);
      ids.add(item.id);
      if (item.between && !(item.between[1] > item.between[0])) throw new Error(`${where}.between must be [from, to]`);
      if (track === "texts") return item;
      if (!durations.has(file)) throw new Error(`${where}: there is no file "${file}" in the folder that can be opened. Files: ${[...durations.keys()].join(", ") || "none"}`);
      const longest = durations.get(file);
      if (item.end > longest + SHORTEST) throw new Error(`${where}.end is ${item.end}, but ${file} is only ${round(longest)} seconds long`);
      item.end = Math.min(item.end, longest);
      if (item.end - item.start < SHORTEST - 1e-9) throw new Error(`${where}.end must be later than start`);
      return { ...item, media: file };
    });
  }
  return { project, rev: Number.isInteger(rev) ? rev : null };
}
