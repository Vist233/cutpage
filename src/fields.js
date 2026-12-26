// The tools' inputs in words an AI understands, and the check of what it gives. Also used for the edit file.
import { LIMITS } from "./project.js";

export const number = (description, [minimum, maximum] = []) => ({ type: "number", description, ...(minimum === undefined ? {} : { minimum, maximum }) });
export const word = (description, values) => ({ type: "string", description, ...(values ? { enum: values } : {}) });
export const list = (description, items, maxItems) => ({ type: "array", description, items, maxItems });
export const id = word("id from get_project");
export const seconds = (what) => number(`${what}, in seconds of the timeline`, [0, 360000]);
export const SOURCE = { start: number("first second used from the file", [0, 360000]), end: number("last second used from the file", [0, 360000]) };
const SOUND = { volume: number("1 is unchanged", LIMITS.volume), curve: list("loudness over time on top of volume: [second of the file, 0 to 2]; [] is none", list("[second, loudness]", number("value", [0, 360000]), 2), 2000), fadeIn: number("seconds; on a clip for picture and sound", LIMITS.fadeIn), fadeOut: number("seconds; on a clip for picture and sound", LIMITS.fadeOut) };
const SEEN = { speed: number("2 is twice as fast", LIMITS.speed), x: number("where in the frame the middle of the picture lies: 0.5 is centred, a larger x moves the picture to the right and so shows more of its left side; below 0 and above 1 reach its outer edges", [-2, 3]), y: number("the same from top to bottom: a larger y shows more of its upper side", [-2, 3]), turn: { type: "number", description: "degrees clockwise", enum: [0, 90, 180, 270] }, mirror: { type: "boolean", description: "left and right swapped" }, bright: number("1 is unchanged", LIMITS.bright), contrast: number("1 is unchanged", LIMITS.contrast), color: number("saturation; 0 is grey", LIMITS.color) };
export const WORDS = { text: word("the words; \\n starts a new line"), length: number("seconds", [0.2, 360000]), x: number("middle, 0 left to 1 right", [0, 1]), y: number("0 top to 1 bottom", [0, 1]), fade: number("seconds in which it appears and goes", [0, 2]), size: number("height of the letters as part of the picture", LIMITS.textSize), textColor: { ...word("like #ffffff"), pattern: "^#[0-9a-fA-F]{6}$" }, style: word("how it is set off from the picture", ["outline", "box", "plain"]), font: word("typeface", ["sans", "serif", "mono"]), weight: number("thickness of the letters, 300 light to 900 heavy", [300, 900]), spacing: number("extra space between letters, in em", [0, 1]) };
export const FIELDS = {
  clips: { ...SOURCE, ...SOUND, ...SEEN, zoom: number("cuts in closer", LIMITS.zoom), fit: word("how it fills the frame", ["contain", "blur", "cover"]),
    to: { type: "object", description: "slow movement: the zoom, x and y it has at its end; {} stands still. show_closer is easier", properties: { zoom: number("cuts in closer", LIMITS.zoom), x: number("", [-2, 3]), y: number("", [-2, 3]) } }, melt: number("seconds in which it appears over the clip before; 0 is a hard cut", [0, 3]),
    hide: list("areas made unreadable, as parts of the frame; for a part of the time split the clip first", { type: "object", description: "area", required: ["x", "y", "w", "h"], properties: { x: number("left edge", [0, 1]), y: number("top edge", [0, 1]), w: number("width", [0.01, 1]), h: number("height", [0.01, 1]) } }, 20) },
  overlays: { at: seconds("begin"), ...SOURCE, ...SOUND, ...SEEN, size: number("width as part of the picture", LIMITS.size) },
  music: { at: seconds("begin"), ...SOURCE, ...SOUND },
  texts: { at: seconds("begin"), ...WORDS },
};

// Says in words what is wrong with an input, so that the AI can correct itself. Returns null when it is fine.
export function problem(value, schema, name = "input") {
  const kind = Array.isArray(value) ? "array" : typeof value;
  if (kind !== schema.type || (kind === "number" && !Number.isFinite(value))) return `${name} must be of type ${schema.type}`;
  if (schema.enum && !schema.enum.includes(value)) return `${name} must be one of: ${schema.enum.join(", ")}`;
  if (schema.pattern && !new RegExp(schema.pattern).test(value)) return `${name} must look ${schema.description}`;
  if (value < schema.minimum || value > schema.maximum) return `${name} must be between ${schema.minimum} and ${schema.maximum}`;
  if (kind === "array") { if (value.length > schema.maxItems) return `${name} may have at most ${schema.maxItems} entries`; for (const [i, x] of value.entries()) { const bad = problem(x, schema.items, `${name}[${i}]`); if (bad) return bad; } }
  if (kind === "object" && value) {
    for (const key of schema.required || []) if (value[key] === undefined) return `${name}.${key} is missing`;
    for (const [key, x] of Object.entries(value)) { if (!schema.properties[key]) return `${name}.${key} is not known here; possible: ${Object.keys(schema.properties).join(", ") || "nothing"}`; const bad = problem(x, schema.properties[key], `${name}.${key}`); if (bad) return bad; }
  }
  return value === null ? `${name} must not be null` : null;
}
