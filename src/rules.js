// What the person has decided about an item, and whether a change by an AI respects it. Plain data, without a page.
// keep: it stays as it is. between: [from, to] of the timeline, it stays inside. silent: its sound stays off. note: words for the AI.
import { layout, lengthOf } from "./project.js";

export const TRACKS = ["clips", "overlays", "texts", "music"];
export const DECISIONS = ["keep", "between", "silent"];
const NEARLY = 0.02; // seconds

// Every item with its place: id -> { track, item, at, length }.
export function places(project) {
  const all = new Map();
  for (const { clip, at, length } of layout(project.clips)) all.set(clip.id, { track: "clips", item: clip, at, length });
  for (const track of TRACKS.slice(1)) for (const item of project[track]) all.set(item.id, { track, item, at: item.at, length: track === "texts" ? item.length : lengthOf(item) });
  return all;
}
const inside = ({ at, length }, [from, to]) => at >= from - NEARLY && at + length <= to + NEARLY;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clean = (v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : Array.isArray(v) ? v.map(clean) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, clean(x)])) : v);
const content = ({ note, ...rest }) => JSON.stringify(Object.entries(rest).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length) && !(v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, clean(v)]));

// Says in words which decision of the person `after` breaks, or null.
export function broken(before, after, nameOf = (item) => item.text || item.media) {
  const now = places(after);
  for (const [id, was] of places(before)) {
    const { item } = was;
    if (!DECISIONS.some((d) => item[d])) continue;
    const is = now.get(id), who = `"${nameOf(item)}" (${id})`;
    if (!is) { if (item.keep || item.between) return `The person wants to keep ${who}; it cannot be removed.`; continue; }
    if (DECISIONS.some((d) => !same(item[d], is.item[d]))) return `keep, between and silent of ${who} are decisions of the person; only they can change them.`;
    if (item.keep && (is.track !== was.track || content(item) !== content(is.item))) return `The person wants ${who} to stay as it is.`;
    if (item.silent && is.item.volume !== 0) return `The person has switched off the sound of ${who}.`;
    if (item.between && inside(was, item.between) && !inside(is, item.between)) return `${who} must stay between ${item.between[0]} and ${item.between[1]} seconds; it would be at ${is.at.toFixed(2)} to ${(is.at + is.length).toFixed(2)}.`;
  }
  return null;
}
// The person may move an item out of the time they once gave it: the decision follows.
export function widen(project) {
  for (const { item, at, length } of places(project).values()) if (item.between && !inside({ at, length }, item.between)) item.between = [Math.min(item.between[0], Math.floor(at * 10) / 10), Math.max(item.between[1], Math.ceil((at + length) * 10) / 10)];
}
const onlyTheEnd = (was, is) => was.at === is.at && was.length !== is.length && was.item.start === is.item.start && (was.item.speed || 1) === (is.item.speed || 1);
// The items that are new or different, and the first second where the edit differs. null when nothing changed.
export function changes(before, after) {
  const old = places(before), now = places(after), ids = [], times = [];
  for (const [id, is] of now) { const was = old.get(id); if (!was || content(was.item) !== content(is.item)) { ids.push(id); times.push(was && onlyTheEnd(was, is) ? is.at + Math.min(was.length, is.length) : is.at); } }
  for (const [id, was] of old) if (!now.has(id)) times.push(was.at);
  if (!times.length && before.ratio === after.ratio && before.wish === after.wish && same(before.notes, after.notes) && same([...old.keys()], [...now.keys()])) return null;
  return { ids, at: times.length ? Math.min(...times) : 0 };
}
// What kinds of things a step changed about these items, for example ["speed", "framed"], so that the list can say more than "changed".
const KINDS = { speed: ["speed"], framed: ["zoom", "x", "y", "to", "fit", "turn", "mirror", "size"], loudness: ["volume", "curve"], length: ["start", "end", "length"], colours: ["bright", "contrast", "color", "textColor", "style"], words: ["text"], place: ["at"], faded: ["fade", "fadeIn", "fadeOut", "melt"], hidden: ["hide"] };
export function kinds(before, after, ids) {
  const old = places(before), now = places(after), fields = new Set();
  for (const id of ids) { const a = old.get(id)?.item, b = now.get(id)?.item; if (a && b) for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[key], b[key])) fields.add(key); }
  return Object.keys(KINDS).filter((kind) => KINDS[kind].some((key) => fields.has(key)));
}
