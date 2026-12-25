// A folder on the person's disk, opened by the page (Chrome and Edge): its videos, the edit in cutpage.json, and a letter box for an AI in cutpage-ai/.
export const EDIT = "cutpage.json";
const BOX = "cutpage-ai", FINISHED = "finished", KINDS = /\.(mp4|mov|m4v|webm|mkv|mp3|m4a|aac|wav|ogg|opus|flac|png|jpe?g|webp|gif|avif)$/i;
const LETTER = /^do(?:-([\p{L}\p{N}_-]{1,24}))?\.json$/u, letterOf = (who, kind = "do") => `${kind}${who ? `-${who}` : ""}.json`;
const PATIENCE = 4; // looks at a file that is not whole yet, before it counts as wrong

export const canOpenFolders = () => "showDirectoryPicker" in window;
export async function allowed(handle, ask) { const how = { mode: "readwrite" }; return (await handle.queryPermission(how)) === "granted" || (ask && (await handle.requestPermission(how)) === "granted"); }
async function read(place, name) { try { return await (await (await place.getFileHandle(name)).getFile()).text(); } catch (error) { if (error.name === "NotFoundError" || error.name === "NotReadableError") return null; throw error; } }
async function write(place, name, data) { const out = await (await place.getFileHandle(name, { create: true })).createWritable(); await out.write(data); await out.close(); }
const drop = (place, name) => place.removeEntry(name).catch(() => {});
function whole(text) { try { JSON.parse(text); return true; } catch { return false; } }

export class Folder {
  constructor(handle) { this.handle = handle; this.name = handle.name; this.known = null; this.half = 0; this.halfLetters = new Map(); this.taken = new Map(); }
  async list() {
    const found = [];
    for await (const entry of this.handle.values()) if (entry.kind === "file" && KINDS.test(entry.name) && !entry.name.startsWith(".")) { try { const file = await entry.getFile(); found.push({ name: entry.name, size: file.size, changed: file.lastModified, file }); } catch { /* gone since */ } }
    return found.sort((a, b) => (a.name < b.name ? -1 : 1));
  }
  async load(guide) { this.box = await this.handle.getDirectoryHandle(BOX, { create: true }); await write(this.box, "HOW.md", guide); for (const who of await this.writers()) await drop(this.box, letterOf(who)); return (this.known = await read(this.handle, EDIT)); }
  // Saves the edit, unless somebody else has written the file since; then their change is looked at first.
  async save(text) { const there = await read(this.handle, EDIT); if (there !== null && there !== this.known) return false; await write(this.handle, EDIT, text); this.known = text; return true; }
  // The edit file when somebody else has changed it. A half-written file is given a moment.
  async changed() {
    const text = await read(this.handle, EDIT);
    if (text === null || text === this.known) return null;
    if (!whole(text) && ++this.half < PATIENCE) return null;
    this.half = 0; this.known = text;
    return text;
  }
  async refuse(text, why) { await write(this.box, "refused.json", text); await write(this.box, "problem.txt", `${why}\nYour version is in cutpage-ai/refused.json. Read cutpage.json again before you change it.\n`); }
  accepted() { return drop(this.box, "problem.txt"); }
  // Whose letters lie in the box: "" for do.json, "Mia" for do-Mia.json.
  async writers() { const found = []; for await (const name of this.box.keys()) { const match = LETTER.exec(name); if (match) found.push(match[1] ?? ""); } return found; }
  // The next letter: { steps } or { error }. Some AIs write the fields of input beside tool; that is taken, too.
  async letter(who) {
    const text = await read(this.box, letterOf(who)), half = (this.halfLetters.get(who) || 0) + 1; this.taken.set(who, text);
    if (!text?.trim()) return null;
    if (!whole(text) && half < PATIENCE) { this.halfLetters.set(who, half); return null; }
    this.halfLetters.delete(who);
    let given; try { given = JSON.parse(text); } catch (error) { return { error: `${letterOf(who)} is not JSON: ${error.message}` }; }
    const steps = Array.isArray(given) ? given : given?.steps ?? [given];
    return Array.isArray(steps) && steps.length && steps.every((s) => typeof s?.tool === "string") ? { steps: steps.map(({ tool, input, ...beside }) => ({ tool, input: input ?? beside })) } : { error: 'do.json must look like {"steps": [{"tool": "get_project", "input": {}}]}' };
  }
  async answer(value, who) { await write(this.box, letterOf(who, "done"), `${JSON.stringify(value, null, 1)}\n`); if ((await read(this.box, letterOf(who))) === this.taken.get(who)) await drop(this.box, letterOf(who)); }
  async words(name) { const text = await read(this.box, name); return text && whole(text) ? JSON.parse(text) : null; }
  async picture(name, blob) { await write(this.box, name, blob); return `${BOX}/${name}`; }
  async free(place, name) { const [, stem, end] = name.match(/^(.*?)(\.[^.]*)?$/s); for (let i = 1; ; i++) { const next = i === 1 ? name : `${stem} ${i}${end || ""}`; try { await place.getFileHandle(next); } catch { return next; } } }
  // A copy of a file from elsewhere. Returns the file in the folder.
  async bring(file) { const name = await this.free(this.handle, file.name), handle = await this.handle.getFileHandle(name, { create: true }); await file.stream().pipeTo(await handle.createWritable()); return handle.getFile(); }
  async finished(name) { const place = await this.handle.getDirectoryHandle(FINISHED, { create: true }), free = await this.free(place, name), handle = await place.getFileHandle(free, { create: true }); return { name: `${FINISHED}/${free}`, writable: await handle.createWritable(), remove: () => drop(place, free) }; }
}
// Timers of a page in the background slow down to one a minute; those of a worker do not.
export function everyMoment(action, ms) { const w = new Worker(URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: "text/javascript" }))); w.onmessage = action; return () => w.terminate(); }
