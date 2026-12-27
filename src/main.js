import { emptyProject, layout, lengthOf, total, picturesAt, clipAt, duplicate, lift, lower, LOOK, LIMITS, trim, reorder, remove, cutSilence, readSubtitles, writeSubtitles, sizeFor, newId, RATIOS, cutItem, cutAway } from "./project.js";
import { openMedia, blankMedia, loadThumbs, loadLevels, FrameReader, placeSound, LEVEL_RATE } from "./media.js";
import { drawMoment, drawText, textsAt, overlayBox } from "./picture.js";
import { exportVideo, takePictures, soundPieces, bitrateFor, chooseFormat } from "./export.js";
import { offerTools } from "./agent.js";
import { openStore } from "./store.js";
import { Folder, canOpenFolders, allowed, everyMoment } from "./folder.js";
import { writeEdit, readEdit } from "./edit-file.js";
import { broken, widen, changes, kinds } from "./rules.js";
import { wordsOf } from "./words.js";
import { icon } from "./icons.js";
import { t, code, other, switchLanguage, stepName } from "./text.js";

const $ = (id) => document.getElementById(id);
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) { if (key.startsWith("on")) node.addEventListener(key.slice(2), value); else if (key in node && key !== "style") node[key] = value; else node.setAttribute(key, value); }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

// A button with an icon; its words stay there for screen readers and as a hint where only the icon is shown.
function name(node, picture, text) { node.replaceChildren(icon(picture), el("span", {}, text)); if (node.matches(".bare, .may")) node.title = text; }
// A phone: one screen without scrolling, the playhead stands still in the middle, and the timeline moves under it.
const phone = matchMedia("(max-width: 900px), (max-height: 500px) and (pointer: coarse)"), finger = matchMedia("(pointer: coarse)");
const PREVIEW_HEIGHT = 540, AHEAD = 1.5, HISTORY = 200, NO_SOUND = 1000, EDGE = 9, BIG_FILE = 900e6;
let project = emptyProject(), selected = null, now = 0, playing = null, zoom = 0;
const media = new Map(), readers = new Map(), past = [], future = [], canvas = $("preview"), paint = canvas.getContext("2d", { alpha: false });

// Keeping the edit: compared with what was stored last, twice a second. Files are stored once, when they are added.
const KEEP_EVERY = 500;
let store = null, kept = JSON.stringify(project), files = Promise.resolve(), exported = "", complained = false;
function complain(error) { report(error); if (!complained) say(t("notKept")); complained = true; }
async function keep() {
  const text = JSON.stringify(project);
  if (folder) return keepInFolder(text);
  if (!store || text === kept) return;
  try { await files; await store.saveProject(text); kept = text; } catch (error) { store = null; complain(error); }
}
function keepFile(m, file) { if (store && !folder) files = files.then(() => store?.saveFile(m.id, file)).catch((error) => { store = null; complain(error); }); }
async function restore() {
  try { store = await openStore(); if (!store) { complained = true; return say(t("otherTab")); } } catch (error) { return complain(error); }
  before = await store.folder().catch(report);
  if (before && canOpenFolders() && await allowed(before, false).catch(() => false)) return openFolder(before);
  labels();
  const old = await store.load().catch(report);
  if (!old) return;
  for (const { id, name, type, file } of old.files) { try { await prepare(new File([file], name, { type }), id); } catch (error) { report(error); } }
  const loaded = { ...emptyProject(), ...old.project };
  if ([...loaded.clips, ...loaded.overlays].some((x) => x.media === "blank")) ensureBlank();
  for (const track of ["clips", "overlays", "music"]) loaded[track] = loaded[track].filter((x) => media.has(x.media));
  if (!media.size) return;
  project = loaded; kept = JSON.stringify(old.project); refresh(); drawFiles();
  if (total(project)) say(t("restored"));
}
function newDialog() {
  stop();
  if (folder) return closeFolder();
  dialog(el("div", { className: "body" }, el("h2", {}, t("fresh")), el("p", { className: "soft" }, t("freshText")), el("div", { className: "row" }, closeButton("cancel"), el("button", { className: "main", onclick: async () => {
    $("dialog").close(); project = emptyProject(); selected = null; now = 0; past.length = future.length = steps.length = 0; fresh.clear(); lastWriter = null; media.clear();
    refresh(); drawFiles(); await files; await store?.clear().catch(complain); kept = "";
  } }, t("fresh")))));
}

// A folder on the disk instead of the store of the browser. The edit is a file in it, and others may change it too.
let folder = null, before = null, rev = 0, saving = Promise.resolve(), looks = 0, looking = false, known = "", pending = "", pictures = 0, unwatch = null;
const answering = new Set(); // the agents whose letters are being worked on
const LOOK_EVERY = 350, FILES_EVERY = 6, NOTES = 20;
const listOf = (list) => JSON.stringify(list.map((f) => [f.name, f.size, f.changed]));
const durations = () => new Map([...media.values()].map((m) => [m.id, m.duration]));
function keepInFolder(text) {
  saving = saving.then(async () => { if (!folder || text === kept || text !== JSON.stringify(project)) return; if (await folder.save(writeEdit(project, rev + 1))) { rev++; kept = text; } }).catch(complain);
  return saving;
}
function empty() { stop(); outside = null; unwatch?.(); unwatch = folder = null; lastWriter = null; project = emptyProject(); selected = null; now = 0; past.length = future.length = steps.length = 0; fresh.clear(); media.clear(); kept = JSON.stringify(project); }
async function closeFolder() { await keep(); empty(); before = null; await store?.folder(null).catch(report); refresh(); drawFiles(); }
async function chooseFolder() {
  let handle;
  try { handle = before && await allowed(before, true) ? before : await showDirectoryPicker({ mode: "readwrite", id: "cutpage" }); } catch (error) { if (error.name !== "AbortError") { report(error); say(t("noFolder")); } return; }
  await openFolder(handle);
}
async function openFolder(handle) {
  await keep(); empty(); refresh(); say(`${t("opening")} ${handle.name}…`);
  const next = new Folder(handle), problems = [];
  try {
    const text = await next.load(ai.folderGuide()), list = await next.list();
    for (const { file } of list) { try { await prepare(file, file.name, true); } catch (error) { report(error); problems.push(file.name); } }
    if (text) ({ project, rev } = readEdit(text, durations())); else rev = 0;
    rev ??= 0; known = pending = listOf(list);
  } catch (error) { report(error); empty(); refresh(); drawFiles(); return say(`${t("noFolderEdit")} ${error.message}`); }
  folder = next; before = handle; kept = ""; await store?.folder(handle).catch(report);
  unwatch = everyMoment(look, LOOK_EVERY); refresh(); drawFiles(); await keep();
  say(problems.length ? `${problems.join(", ")} ${t("badFormat")}` : t("folderOpen"));
}
// Looks for what others did in the folder: the edit file, new videos, and a letter from an AI.
async function look() {
  if (looking || !folder) return;
  looking = true;
  const here = folder;
  try {
    await saving; const text = await here.changed();
    if (text !== null && folder === here) outside = { text, was: outside?.was ?? (kept || JSON.stringify(project)) };
    if (outside && folder === here && !busyHand()) await take(here, outside);
    if (++looks % FILES_EVERY === 0) { const list = await here.list(); if (folder === here) await newFiles(list); }
    for (const who of await here.writers()) if (folder === here && !answering.has(who)) { const letter = await here.letter(who); if (letter && folder === here) { answering.add(who); answer(here, letter, who).catch(report).finally(() => answering.delete(who)); } }
  } catch (error) { if (folder === here) { empty(); refresh(); drawFiles(); say(t("folderGone")); } report(error); } finally { looking = false; }
}
// An edit from outside waits for the hand of the person; letters are read meanwhile. `was`: the edit when it came, for what is changed until then counts more.
let outside = null;
async function take(here, { text, was }) {
  await newFiles(await here.list(), true);
  if (folder !== here || busyHand()) return;
  outside = null;
  try {
    const read = readEdit(text, durations());
    if (JSON.stringify(project) !== was) throw new Error("The person or another AI has changed the edit in this moment.");
    if (read.rev !== null && read.rev !== rev) throw new Error(`The person or cutpage has changed the edit since you read it (rev is ${rev}, yours is ${read.rev}).`);
    step("file", () => change(() => { project = read.project; }));
    // The file stays as its writer left it, unless ids are missing.
    kept = idsAreThere(text) ? JSON.stringify(project) : "";
    await here.accepted();
  } catch (error) { await here.refuse(text, error.message); if (folder === here) kept = ""; }
  if (folder === here) await keep();
}
const idsAreThere = (text) => { const raw = JSON.parse(text); return ["clips", "overlays", "texts", "music"].every((track) => (raw[track] || []).every((x) => x.id)); };
// Two looks have to agree, because a file that is still being copied grows.
async function newFiles(list, now = false) {
  const text = listOf(list), steady = text === pending || now; pending = text;
  if (!steady || text === known) return;
  known = text; const here = folder;
  for (const { file } of list) if (!media.has(file.name)) { try { await prepare(file, file.name, true); } catch (error) { report(error); } }
  handFree().then(() => { if (folder === here) { drawFiles(); quietly(refresh); } });
}
async function answer(here, letter, who) {
  if (letter.error) return here.answer({ error: letter.error }, who);
  const answers = [];
  for (const { tool, input } of letter.steps) {
    try {
      const { image, ...result } = await ai.run(tool, input, { as: who });
      if (image) result.picture = await here.picture(`look-${who ? `${who}-` : ""}${(pictures++ % NOTES) + 1}.jpg`, await (await fetch(image)).blob());
      answers.push({ tool, ...result });
    } catch (error) { answers.push({ tool, error: error.message }); break; }
  }
  if (folder === here) { await keep(); await saving; }
  await here.answer({ answers, ...(answers.length < letter.steps.length ? { notDone: letter.steps.length - answers.length } : {}) }, who);
}

// What is said in a file. Kept, in a folder also as a file there.
const wordFile = (m) => `words-${m.name}.json`;
// One file after the other: there is one recogniser.
let writing = Promise.resolve();
function transcribe(m, how) { const mine = writing.then(() => writeDown(m, how)); writing = mine.catch(() => {}); return mine; }
async function writeDown(m, { language, size = "quick", again }) {
  if (m.words && !again) return;
  if (folder && !again) { const old = await folder.words(wordFile(m)); if (old?.seconds === m.duration) { m.words = old.words; return; } }
  hear(m); const about = t("hearing");
  try { m.words = await wordsOf(m, { language, size }, ({ part, loading, of }) => say(loading === undefined ? `${about} ${m.name} · ${Math.round(part * 100)}%` : `${t("loadingWords")} ${Math.round(loading / 1e6)} / ${Math.round(of / 1e6)} MB`)); $("message").hidden = true; }
  catch (error) { report(error); throw new Error(`The speech recogniser did not work: ${error.message}. The first time it needs the internet.`); }
  await folder?.picture(wordFile(m), JSON.stringify({ seconds: m.duration, words: m.words }));
}

// The person's hand. While they hold something, type, or have a list open, the changes of agents wait; and for a while after it nobody moves their view.
const TYPES = 1200, RESTS = 10_000, FREE = 60, LIST_OPEN = 10_000; // milliseconds
const LISTS = "#side select, #side [type=color]"; let holds = false, composes = null, list = null, typed = -Infinity, touchedAt = -Infinity;
const texty = (node) => node.matches?.("textarea, input:not([type=range], [type=file], [type=color])"), since = (moment) => performance.now() - moment;
for (const kind of ["pointerdown", "keydown", "wheel", "input"]) addEventListener(kind, (e) => { if (e.target.type === "file") return; touchedAt = performance.now(); autoPicked = null; if (kind === "pointerdown") { holds = true; list = e.target.matches?.(LISTS) ? e.target : null; } if (kind === "keydown" && ["Escape", "Enter", "Tab"].includes(e.key)) list = null; if (kind !== "pointerdown" && kind !== "wheel" && texty(e.target)) typed = touchedAt; }, { capture: true, passive: true });
for (const kind of ["pointerup", "pointercancel", "blur"]) addEventListener(kind, (e) => { if (kind === "blur" && e.target !== window) return; if (holds) touchedAt = performance.now(); holds = false; }, true);
addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && !e.buttons) holds = false; }, true);
for (const kind of ["compositionstart", "compositionend"]) addEventListener(kind, (e) => { composes = kind === "compositionstart" ? e.target : null; }, true);
for (const kind of ["change", "focusout"]) addEventListener(kind, (e) => { if (e.target === list) list = null; }, true);
// A field that was left or drawn anew while a word was composed in it never says that the word has ended.
const busyHand = () => holds || (composes?.isConnected && composes === document.activeElement) || since(typed) < TYPES || (list?.isConnected && since(touchedAt) < LIST_OPEN);
async function handFree() { while (busyHand()) await new Promise((r) => setTimeout(r, FREE)); }
const rests = () => !busyHand() && since(touchedAt) > RESTS;
let autoPicked = null; // an item the page has selected by itself, when it was added

// What an AI did: a list to look at, to jump to and to take back. A step that breaks a decision of the person is undone at once.
const steps = [], fresh = new Set();
let byAI = false, lastWriter = null;
function quietly(action) { const was = byAI; byAI = true; try { return action(); } finally { byAI = was; } }
// The action is one moment, without waiting inside: so nothing the person does can fall into it.
function step(name, action, who = "") {
  const was = JSON.stringify(project), old = [[...past], [...future]];
  byAI = true;
  try {
    const result = action(), why = broken(JSON.parse(was), project, (x) => x.text || media.get(x.media)?.name);
    if (why) { project = JSON.parse(was); past.splice(0, Infinity, ...old[0]); future.splice(0, Infinity, ...old[1]); refresh(); throw new Error(why); }
    const what = changes(JSON.parse(was), project);
    if (what) { lastWriter = name === "undo" || name === "file" ? null : who; const about = name === "change" ? kinds(JSON.parse(was), project, what.ids) : []; steps.push({ name: about.length && about.length <= 2 ? `${name}:${about.join("+")}` : name, at: what.at, about: [who, aboutStep(JSON.parse(was), what.ids, about)].filter(Boolean).join(" · "), who, was }); if (steps.length > HISTORY) steps.shift(); for (const id of what.ids) fresh.add(id); if (selected === autoPicked) selected = null; refresh(); }
    return result;
  } finally { byAI = false; }
}
// Which item a step was about, and by how much the video got shorter or longer.
function aboutStep(was, ids, kinds) {
  const item = ids.length === 1 && find(ids[0])?.item, by = total(project) - total(was);
  return [item && (item.text || media.get(item.media)?.name), item && kinds.includes("speed") && `${Math.round(item.speed * 100) / 100}×`, item && kinds.includes("loudness") && `${Math.round(item.volume * 100)}%`, was.ratio !== project.ratio && project.ratio, Math.abs(by) >= 0.05 && `${by > 0 ? "+" : "−"}${Math.abs(by).toFixed(1)} ${t("seconds")}`].filter(Boolean).join(" · ");
}
function seen() { steps.length = 0; unfolded.clear(); fresh.clear(); refresh(); }
function takeBack(from) { const { was } = steps[from]; change(() => { project = JSON.parse(was); }); steps.length = from; if (!from) fresh.clear(); refresh(); }

const AI_FOLDER_PROMPT = (name) => `Edit a video for me. My folder "${name}" is open in the video editor cutpage. Go to that folder and read cutpage-ai/HOW.md first; it explains how you edit there. Then ask me what I want.`;
const AI_PROMPT = "Edit a video for me in cutpage, the page that is open in the browser. Run `cutpage.help()` in the page first; it explains the tools. Then ask me what I want.";
function aiDialog() {
  stop();
  const prompt = folder ? AI_FOLDER_PROMPT(folder.name) : AI_PROMPT, copy = el("button", { className: "main", onclick: async () => { await navigator.clipboard.writeText(prompt).catch(report); copy.textContent = t("copied"); } }, t("copyPrompt"));
  dialog(el("div", { className: "body" }, el("h2", {}, t("ai")), el("p", {}, t(folder ? "aiFolderText" : "aiText")), el("textarea", { readOnly: true, rows: 5, value: prompt, ariaLabel: t("ai") }), el("p", { className: "soft" }, t(folder ? "aiFolderNote" : "aiNote")), !folder && canOpenFolders() ? el("button", { onclick: () => { $("dialog").close(); chooseFolder(); } }, t("aiOpenFolder")) : null, el("div", { className: "row" }, closeButton(), copy)));
}

// Changing the edit

function remember() { if (!byAI) lastWriter = null; past.push(JSON.stringify(project)); if (past.length > HISTORY) past.shift(); future.length = 0; }
function change(action) { if (!byAI) stop(); remember(); const result = action(); refresh(); return result; }
function travel(from, to) { if (!from.length) return; if (!byAI) { stop(); lastWriter = null; } to.push(JSON.stringify(project)); project = JSON.parse(from.pop()); refresh(); }
const find = (id) => { for (const track of ["clips", "overlays", "texts", "music"]) { const item = project[track].find((x) => x.id === id); if (item) return { track, item }; } return null; };
function refresh() {
  if (selected && !find(selected)) selected = null;
  const used = new Set([project, playing?.cut].flatMap((p) => (p ? [...p.clips, ...p.overlays] : [])).map((c) => c.id));
  for (const [id, r] of readers) if (!used.has(id)) { r.close(); readers.delete(id); }
  if (!byAI) widen(project);
  for (const x of [...project.clips, ...project.overlays, ...project.music]) hear(media.get(x.media));
  now = Math.min(now, total(project));
  if (!playing) fit();
  $("empty").hidden = media.size > 0;
  labels(); drawTimeline(); drawSide(); drawButtons(); show();
}

// Preview

function fit() { const [w, h] = sizeFor(project.ratio, PREVIEW_HEIGHT); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } }
function reader(clip) {
  const m = media.get(clip.media), r = readers.get(clip.id);
  if (r && r.media !== m) { r.close(); readers.delete(clip.id); }
  if (!readers.has(clip.id)) readers.set(clip.id, new FrameReader(m, 1280));
  return readers.get(clip.id);
}
let showing = false, wanted = false;
// Draws the picture at `now`. While one is being read, only the newest wish is kept.
async function show() {
  drawHead(); wanted = true;
  if (showing || playing) return;
  showing = true;
  while (wanted && !playing) {
    wanted = false;
    const seen = picturesAt(project, now);
    await Promise.all(seen.map((p) => reader(p.item).seek(p.time).catch(report)));
    if (playing) break;
    if (wanted) continue;
    drawMoment(paint, project, now, reader);
    const keepIds = new Set(seen.map((p) => p.item.id));
    for (const [id, r] of readers) if (!keepIds.has(id)) { r.close(); readers.delete(id); }
  }
  showing = false;
}
// Plays the edit as it is now; what agents change meanwhile is seen after it. `by`: the agent that began it.
async function play(by = null) {
  const cut = structuredClone(project), length = total(cut);
  if (playing || !length) return;
  if (now >= length - 0.03) now = 0;
  const context = new AudioContext(), mine = playing = { context, cut, by, from: now, busy: new Set() };
  drawButtons();
  await Promise.race([context.resume().catch(() => {}), new Promise((r) => setTimeout(r, NO_SOUND))]);
  if (playing !== mine) return;
  const zero = context.currentTime + 0.12, first = context.currentTime, begun = performance.now();
  let mute = false; // a computer without a sound device: its audio clock stands still, so the picture follows the ordinary clock
  const elapsed = () => {
    const wall = (performance.now() - begun) / 1000;
    if (!mute && context.currentTime === first && wall * 1000 > NO_SOUND) mute = true;
    return mute ? wall - NO_SOUND / 1000 : context.currentTime - zero;
  };
  const wait = async (plays) => { while (playing === mine && plays > context.currentTime + AHEAD) await new Promise((r) => setTimeout(r, 120)); return playing === mine; };
  for (const piece of soundPieces(cut, media)) (async () => {
    if (await wait(zero + piece.at - mine.from)) await placeSound(context, context.destination, piece, mine.from, length, zero, wait);
  })().catch(report);
  const pull = ({ item: { id }, item, time }) => { if (mine.busy.has(id)) return; mine.busy.add(id); reader(item).seek(time).catch(report).finally(() => mine.busy.delete(id)); };
  const tick = () => {
    if (playing !== mine) return;
    now = Math.max(mine.from, mine.from + elapsed());
    if (now >= length) { now = length; stop(); return; }
    const seen = picturesAt(cut, now), soon = [...layout(cut.clips).map((p) => ({ item: p.clip, at: p.at })), ...cut.overlays.map((item) => ({ item, at: item.at }))].filter((p) => p.at > now && p.at < now + 1);
    seen.forEach(pull);
    for (const { item } of soon) if (!readers.has(item.id)) pull({ item, time: item.start });
    const wantedNow = new Set([...seen, ...soon].map((p) => p.item.id));
    for (const [id, r] of readers) if (!wantedNow.has(id) && !mine.busy.has(id)) { r.close(); readers.delete(id); }
    drawMoment(paint, cut, now, (clip) => readers.get(clip.id)); drawHead(true);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
// The same picture in the edit as it is now, when agents have changed it during the playback.
function sameMoment(cut, time) {
  const was = clipAt(cut.clips, time); if (!was || JSON.stringify(cut) === JSON.stringify(project)) return time;
  const second = was.clip.start + (time - was.at) * was.clip.speed, far = (p) => (p.clip.id === was.clip.id ? -1 : Math.abs(p.at - time));
  const there = layout(project.clips).filter((p) => p.clip.media === was.clip.media && second >= p.clip.start - 0.001 && second <= p.clip.end + 0.001).sort((a, b) => far(a) - far(b))[0];
  return there ? there.at + (second - there.clip.start) / there.clip.speed : time;
}
function stop() { if (!playing) return; const { cut } = playing; playing.context.close(); playing = null; now = Math.min(sameMoment(cut, now), total(project)); fit(); drawButtons(); show(); }
// From the picture that is seen: stopping comes first, because it may put `now` elsewhere.
function goFrom(where) { const again = Boolean(playing); stop(); const to = where(); if (to !== undefined) goTo(to); if (again) play(); }
function goTo(time) { const again = Boolean(playing); stop(); now = Math.min(Math.max(0, time), total(project)); show(); if (again) play(); }

// Files

let messageTimer;
function say(text) { $("message").textContent = text; $("message").hidden = false; clearTimeout(messageTimer); messageTimer = setTimeout(() => { $("message").hidden = true; }, 6000); }
function report(error) { console.warn(error); }
function hear(m) { m.listening ??= loadLevels(m, () => { handUp().then(() => { drawFiles(); drawTimeline(); }); }).catch(report); }
// What is under a pressed button must not be drawn anew, or the press is lost.
async function handUp() { while (holds) await new Promise((r) => setTimeout(r, FREE)); }
async function prepare(file, id) {
  const m = await openMedia(file, id), changed = () => { handUp().then(() => { drawFiles(); drawTimeline(); }); };
  media.set(m.id, m);
  loadThumbs(m, changed).catch(report);
  return m;
}
// Opens files and, unless `onto` is false, puts them onto the timeline. Returns what could not be opened.
async function addFiles(list, onto = true) {
  await ready; const problems = [];
  for (const file of list) {
    if (/\.(srt|vtt)$/i.test(file.name)) { if (onto) addSubtitles(await file.text(), file.name); else problems.push(`${file.name}: subtitles are no file for the timeline; give their words to add_subtitles`); continue; }
    try {
      const m = folder ? await fromFolder(file) : await prepare(file), first = !project.clips.length && !project.music.length && (onto || (!past.length && project.ratio === emptyProject().ratio && !project.texts.length && ![...media.values()].some((x) => x !== m && x.width))); // asked after the reading: another agent may have worked meanwhile
      if (!folder) keepFile(m, file);
      if (m.silent) say(`${file.name} ${t("silentCodec")} ${m.silent}`);
      if (first && m.width) project.ratio = m.width > m.height * 1.1 ? "16:9" : m.height > m.width * 1.1 ? "9:16" : "1:1";
      if (onto) place(m);
    } catch (error) { report(error); problems.push(`${file.name}: ${error.message}`); say(`${file.name} ${error.message.startsWith("codec ") ? `${t("badCodec")} ${error.message.slice(6)}` : t("badFormat")}`); }
  }
  drawFiles();
  if (!onto && (!$("empty").hidden || !total(project))) refresh(); // the page is no longer empty
  if (onto && phone.matches) { selected = null; panel(false); refresh(); }
  return problems;
}
// A file that is added while a folder is open is copied into it.
async function fromFolder(file) {
  const there = (await folder.list()).find((f) => f.name === file.name && f.size === file.size), inside = there?.file ?? await folder.bring(file);
  return media.get(inside.name) ?? prepare(inside, inside.name);
}
function place(m, voiceAt) {
  change(() => {
    const id = newId();
    if (m.kind === "audio") project.music.push({ id, media: m.id, ...FADES, at: voiceAt ?? (project.clips.length ? 0 : Math.max(0, ...project.music.map((x) => x.at + x.end - x.start))), start: 0, end: m.duration, volume: voiceAt === undefined && project.clips.length ? 0.4 : 1 });
    else project.clips.push({ id, media: m.id, start: 0, end: m.firstLength, speed: 1, volume: 1, fit: "contain", ...LOOK });
    selected = autoPicked = id;
  });
}
// On a phone the tools of the page move to where a thumb reaches them; the panel takes the place of the timeline while it is open.
const home = new Map(["add", "files", "ratios", "about", "theme", "fresh", "language", "note"].map((id) => [id, [$(id).parentNode, $(id).nextSibling]]));
function arrange() {
  for (const [id, [parent, next]] of [...home].reverse()) parent.insertBefore($(id), next);
  if (phone.matches) { $("tools").firstElementChild.prepend($("add"), $("panel")); $("tools").firstElementChild.append($("note")); $("whole").append($("ratios"), $("files"), $("fresh"), $("about"), $("theme"), $("language")); }
  panel(false);
}
function panel(open) { document.body.classList.toggle("panel", open); if (!open) drawTimeline(); }
const FADES = { fadeIn: 0, fadeOut: 0 };
// Records the microphone while the video plays, and lays the voice where the recording began.
let recording = null;
async function record() {
  if (recording) return void (recording.state === "recording" && recording.stop());
  let sound;
  try { sound = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (error) { report(error); return say(t("noMicrophone")); }
  const parts = [], from = now >= total(project) - 0.03 ? 0 : now, recorder = recording = new MediaRecorder(sound);
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.onstop = async () => {
    recording = null; sound.getTracks().forEach((track) => track.stop()); stop(); drawButtons();
    try { const name = `${t("voice")} ${stamp(from)}`, file = new File(parts, folder ? `${name.replace(":", "m")}s.${recorder.mimeType.includes("mp4") ? "m4a" : "webm"}` : name, { type: recorder.mimeType }), m = folder ? await fromFolder(file) : await prepare(file); if (!folder) keepFile(m, file); place(m, from); drawFiles(); } catch (error) { report(error); say(t("noVoice")); }
  };
  recorder.start(); await play(); drawButtons();
}
const textLook = () => { const { size, color, style, x, y, font, weight, spacing } = project.texts.at(-1) || { size: 0.075, color: "#ffffff", style: "outline", x: 0.5, y: 0.85 }; return { size, color, style, x, y, ...(font ? { font } : {}), ...(weight ? { weight } : {}), ...(spacing !== undefined ? { spacing } : {}) }; };
function addSubtitles(text, name) {
  const found = readSubtitles(text);
  if (!found.length) return say(`${name} ${t("noSubtitles")}`);
  change(() => { const look = { ...textLook(), size: 0.06 }; project.texts.push(...found.map((x) => ({ id: newId(), ...look, ...x }))); });
}
function addText() { change(() => { const item = { id: newId(), at: now, length: Math.max(1, Math.min(3, total(project) - now || 3)), text: t("newText"), ...textLook() }; project.texts.push(item); selected = item.id; }); if (phone.matches) panel(true); $("words")?.select(); }
// Words for the AI at a moment: "here it drags".
function noteHere() { change(() => { project.notes.push({ id: newId(), at: now, text: "" }); selected = null; }); if (phone.matches) panel(true); [...$("side").querySelectorAll(".note textarea")].at(-1)?.focus(); }
function drawNotes() {
  let first = true;
  return project.notes.map((n) => el("div", { className: "note" }, el("div", { className: "row" }, el("button", { className: "plain", onclick: () => goTo(n.at) }, icon("note"), el("time", {}, stamp(n.at))), el("span", { className: "space" }), el("button", { className: "plain", ariaLabel: t("remove"), onclick: () => change(() => { project.notes = project.notes.filter((x) => x.id !== n.id); }) }, icon("close"))),
    el("textarea", { "data-key": `note-${n.id}`, rows: 2, value: n.text, ariaLabel: `${t("noteHere")} ${stamp(n.at)}`, placeholder: t("noteTimeExample"), oninput: (e) => { if (first) { remember(); first = false; } project.notes.find((x) => x.id === n.id).text = e.target.value; drawButtons(); }, onblur: () => { first = true; } })));
}
// A change that may turn out to be none leaves no trace in the history.
function attempt(action) { const later = [...future], was = JSON.stringify(project); change(action); if (JSON.stringify(project) !== was) return; past.pop(); future.push(...later); drawButtons(); }
function cut(track, id, time) { attempt(() => { selected = cutItem(project, track, id, time) || selected; }); }
function splitHere() { stop(); const at = find(selected); if (at && at.track !== "clips") cut(at.track, selected, now); else cut("clips", null, now); }
function away(side) {
  const at = find(selected), free = at && at.track !== "clips" ? at : null;
  attempt(() => { const to = cutAway(project, side, now, free, (x) => media.get(x.media).duration); if (to === null) return; now = to; if (!free) selected = clipAt(project.clips, side === "left" ? now : now - 0.01)?.clip.id ?? null; });
}
// The mouse is one of two tools, as in other editors. The blade stays until the person changes back: a click cuts, and the picture shows the moment under the mouse.
let blade = false, rest = null; // rest: where the playhead was before the mouse came with the blade
function hold(on) { blade = on && !phone.matches; rest = null; document.body.classList.toggle("blade", blade); $("select").ariaPressed = String(!blade); $("blade").ariaPressed = String(blade); }
const timeAt = (x) => Math.min(total(project), Math.max(0, (x - $("lanes").getBoundingClientRect().left - pad) / scale));
function nextCut(way) { goFrom(() => { const all = [0, ...layout(project.clips).map((p) => p.at + p.length), ...project.notes.map((n) => n.at)].sort((a, b) => a - b), to = way > 0 ? all.find((x) => x > now + 0.02) : all.findLast((x) => x < now - 0.02); return to; }); }
function magnify(by) { $("zoom").value = zoom = by ? Math.min(100, Math.max(0, zoom + by)) : 0; $("zoom").oninput({ target: $("zoom") }); }
function copySelected() { const at = find(selected); if (at) change(() => { selected = duplicate(project, at.track, selected); }); }
function removeSelected() { if (selected) change(() => remove(project, selected)); }

// Drawing the frame of the page

const stamp = (s, fine = true) => { const v = Math.max(0, s); return `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, "0")}${fine ? `.${Math.floor((v % 1) * 10)}` : ""}`; };
function drawButtons() {
  const length = total(project);
  name($("play"), playing ? "pause" : "play", t(playing ? "pause" : "play")); for (const id of ["play", "export", "blade", "cut-left", "cut-right", "split", "silence", "record", "note"]) $(id).disabled = !length; name($("record"), "mic", t(recording ? "recordStop" : "record")); $("record").classList.toggle("hot", Boolean(recording)); $("fresh").disabled = !media.size && !folder;
  $("text").disabled = $("subtitles").disabled = !media.size; $("remove").disabled = $("duplicate").disabled = !selected; $("undo").disabled = !past.length; $("redo").disabled = !future.length;
  document.body.classList.toggle("picked", Boolean(selected)); name($("panel"), "sliders", t(selected ? "adjust" : "whole"));
}
function ensureBlank() { if (!media.has("blank")) media.set("blank", blankMedia()); return media.get("blank"); }
function drawFiles() {
  $("files").replaceChildren(...[...media.values()].filter((m) => m.id !== "blank").map((m) => {
    const face = el("span", { className: "face" }), thumb = m.thumbs[Math.min(1, m.thumbs.length - 1)]?.picture;
    if (thumb) { const picture = el("canvas", { width: thumb.width, height: thumb.height }); picture.getContext("2d").drawImage(thumb, 0, 0); face.append(picture); } else if (m.kind === "audio") face.append(icon("music"));
    return el("button", { className: "file", title: `${m.name}\n${t("use")}`, onclick: () => place(m) }, face, el("b", {}, m.name), el("span", { className: "soft" }, m.kind === "image" ? `${m.width}×${m.height}` : stamp(m.duration, false)));
  }));
}
let lanesMarks = [];
let scale = 50, pad = 16; // pixels per second, and before the first second
const ON_PHONE = 36; let pinched = ON_PHONE; // pixels per second on a phone, changed with two fingers
function measure() { const room = $("scroll").clientWidth - 48, all = Math.max(total(project), ...[...project.music, ...project.overlays].map((m) => m.at + lengthOf(m)), ...project.texts.map((x) => x.at + x.length), 1); pad = phone.matches ? Math.round($("scroll").clientWidth / 2) : 16; if (phone.matches) { scale = Math.min(400, Math.max(pinched, room / all, 0.5)); return all; } scale = Math.max(room / all, 0.5) * (1 + (zoom / 100) ** 2 * Math.max(3, all * 1.6)); scale = Math.min(scale, 400); return all; }
function drawItem(item, track, at, length) {
  const m = media.get(item.media), width = Math.max(3, length * scale - (track === "clips" ? 2 : 0));
  const node = el("div", { className: `item${item.id === selected ? " on" : ""}${fresh.has(item.id) ? " fresh" : ""}${item.keep ? " kept" : ""}`, style: `left:${pad + at * scale}px;width:${width}px`, onpointerdown: (e) => grab(e, item, track) });
  node.dataset.id = item.id;
  if (m) {
    const picture = el("canvas", { width: Math.min(6000, Math.ceil(width)), height: { clips: 78, overlays: 46 }[track] || 42 }), c = picture.getContext("2d"), squeeze = picture.width / width, speed = item.speed || 1, h = picture.height;
    if (track !== "music" && m.thumbs.length) {
      const step = (m.thumbs[0].picture.width / m.thumbs[0].picture.height) * h * squeeze;
      for (let x = 0; x < picture.width; x += step) { const time = item.start + (x / squeeze / scale) * speed; let best = m.thumbs[0]; for (const p of m.thumbs) if (p.time <= time) best = p; c.drawImage(best.picture, x, 0, step, h); }
    }
    if (m.levels) {
      const tall = { clips: 26, overlays: 14 }[track] || 34, top = track === "music" ? 0.25 : 0.18;
      if (track !== "music") { c.fillStyle = "#dbe3df"; c.fillRect(0, h - tall, picture.width, tall); }
      c.fillStyle = track !== "music" ? "#4a5f57" : "#5fa288";
      for (let x = 0; x < picture.width; x += 2) { const a = Math.floor((item.start + (x / squeeze / scale) * speed) * LEVEL_RATE), b = Math.max(a + 1, Math.floor((item.start + ((x + 2) / squeeze / scale) * speed) * LEVEL_RATE)); let most = 0; for (let k = a; k < b && k < m.levels.length; k++) most = Math.max(most, m.levels[k]); const y = Math.max(1, Math.min(1, Math.sqrt(most * item.volume) / Math.sqrt(top)) * (tall - 3)); c.fillRect(x, h - y, 1.4, y); }
    }
    node.append(picture);
  }
  if (item.between) lanesMarks.push(el("u", { style: `left:${pad + item.between[0] * scale}px;width:${(item.between[1] - item.between[0]) * scale}px`, title: t("between") }));
  const badges = [item.keep && "lock", item.silent && "mute", item.note && "note"].filter(Boolean);
  node.append(el("u"), el("span", { className: "name" }, track === "texts" ? item.text : `${m.name}${item.speed && item.speed !== 1 ? ` · ${item.speed}×` : ""}`), ...(badges.length ? [el("span", { className: "badges" }, badges.map(icon))] : []));
  return node;
}
function fill(track, draw) { lanesMarks = []; const nodes = draw(); $(track).replaceChildren(...lanesMarks, ...nodes); }
function drawTimeline() {
  const all = measure();
  $("lanes").style.width = `${all * scale + (phone.matches ? 2 * pad : 48)}px`;
  const steps = [0.1, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800], step = steps.find((s) => s * scale > 62) || 3600, marks = [];
  for (let i = 0; i * step <= all && i < 600; i++) marks.push(el("i", { style: `left:${pad + i * step * scale}px` }, stamp(i * step, step < 1)));
  for (const n of project.notes) marks.push(el("b", { className: "note-mark", style: `left:${pad + n.at * scale}px`, title: n.text }, icon("note")));
  $("ruler").replaceChildren(...marks);
  fill("clips", () => layout(project.clips).map((p) => drawItem(p.clip, "clips", p.at, p.length)));
  $("overlays").hidden = !project.overlays.length; fill("overlays", () => project.overlays.map((o) => drawItem(o, "overlays", o.at, lengthOf(o))));
  fill("texts", () => project.texts.map((x) => drawItem(x, "texts", x.at, x.length)));
  // Pack overlapping audio clips onto separate rows so stacked tracks stay visible.
  const ends = [], rows = new Map();
  for (const m of [...project.music].sort((a, b) => a.at - b.at)) {
    let r = ends.findIndex((e) => e <= m.at + 0.01);
    if (r < 0) { r = ends.length; ends.push(0); }
    ends[r] = m.at + (m.end - m.start); rows.set(m.id, r);
  }
  $("music").style.height = ends.length > 1 ? `${ends.length * 46 - 4}px` : "";
  fill("music", () => project.music.map((m) => { const n = drawItem(m, "music", m.at, m.end - m.start); if (ends.length > 1) { n.style.top = `${rows.get(m.id) * 46}px`; n.style.bottom = "auto"; n.style.height = "42px"; } return n; }));
  drawHead();
}
let sliding = false, holding = false; // a finger moves the timeline, or holds an item of it
function drawHead(follow = false) {
  const x = pad + now * scale, box = $("scroll");
  $("head").style.left = `${x - 1}px`; $("time").textContent = `${stamp(now)} / ${stamp(total(playing?.cut ?? project))}`;
  if (phone.matches) { if (!sliding && !holding && box.clientWidth && Math.abs(box.scrollLeft - now * scale) > 1) box.scrollLeft = now * scale; return; }
  if (follow && (x > box.scrollLeft + box.clientWidth - 40 || x < box.scrollLeft)) box.scrollLeft = x - 80;
}
// Nothing is selected: what the person decides, and below it what the AI did.
const DECIDED = { keep: ["lock", "keepIt"], silent: ["mute", "silent"], between: ["between", "betweenIt"] };
function drawDecided() {
  const places = [...layout(project.clips).map((p) => [p.clip, p.at]), ...["overlays", "texts", "music"].flatMap((track) => project[track].map((x) => [x, x.at]))];
  const rows = places.flatMap(([item, at]) => [...Object.keys(DECIDED).filter((key) => item[key]).map((key) => [item, at, DECIDED[key][0], `${t(DECIDED[key][1])} · ${item.text || media.get(item.media).name}`]), ...(item.note ? [[item, at, "note", item.note]] : [])]);
  return rows.length ? el("div", { className: "decided" }, rows.map(([item, at, picture, text]) => el("button", { onclick: () => { selected = item.id; now = at; refresh(); } }, icon(picture), el("time", {}, stamp(at, false)), el("span", {}, text)))) : null;
}
// The picture of the timeline at a time, small.
function faceAt(time) {
  const at = layout(project.clips).find((p) => time < p.at + p.length) || layout(project.clips).at(-1), face = el("canvas", { className: "face", width: 128, height: 76 }), thumbs = at && media.get(at.clip.media).thumbs;
  if (!thumbs?.length) return face;
  const inside = at.clip.start + Math.max(0, time - at.at) * at.clip.speed; let best = thumbs[0]; for (const p of thumbs) if (p.time <= inside) best = p;
  const { width: w, height: h } = best.picture, k = Math.max(128 / w, 76 / h); face.getContext("2d").drawImage(best.picture, (128 - w * k) / 2, (76 - h * k) / 2, w * k, h * k); return face;
}
// Many steps of one kind in a row, like sixteen subtitles, are one line that can be unfolded.
const MANY = 3, unfolded = new Set();
function grouped() {
  const groups = []; steps.forEach((s, i) => { const one = { ...s, i }, last = groups.at(-1); if (last?.[0].name === s.name && last[0].who === s.who) last.push(one); else groups.push([one]); });
  return groups.flatMap((g) => (g.length < MANY ? g : [{ ...g[0], at: Math.min(...g.map((s) => s.at)), about: `${g.length} ${t("places")}`, all: g }]));
}
function drawStep({ name, at, about, i, all }) {
  const open = all && unfolded.has(i), press = () => { if (all) { if (open) unfolded.delete(i); else unfolded.add(i); drawSide(); } goTo(at); };
  return [el("li", {}, el("button", { onclick: press, ...(all ? { ariaExpanded: String(open) } : {}) }, faceAt(at), el("small", {}, stamp(at)), el("span", {}, stepName(name), about ? el("small", {}, about) : null)), el("button", { title: t("takeBackFrom"), ariaLabel: t("takeBackFrom"), onclick: () => takeBack(i) }, icon("undo"))),
    ...(open ? [...all].reverse().map((s) => el("li", { className: "part" }, el("button", { onclick: () => goTo(s.at) }, el("time", {}, stamp(s.at)), el("span", {}, s.about || stepName(s.name))))) : [])];
}
function drawOverview(box) {
  if (box.contains(document.activeElement) && document.activeElement.matches("textarea") && !byAI && box.querySelectorAll(".note").length === project.notes.length) return;
  let first = true;
  const back = grouped().reverse().slice(0, 40);
  // With steps to judge, judging is the work now, so they come first.
  box.replaceChildren(...[steps.length ? el("div", { id: "steps" }, el("h2", { className: "who ai" }, t("stepsByAI"), el("small", {}, `${stamp(total(JSON.parse(steps[0].was)))} → ${stamp(total(project))}`)), el("ol", {}, back.flatMap(drawStep)),
      el("div", { className: "row" }, el("button", { onclick: () => takeBack(0) }, t("takeBackAll")), el("button", { className: "main", onclick: seen }, t("fine")))) : null,
    el("h2", { className: "who" }, t("youDecide")), media.size ? el("label", {}, el("span", {}, t("wish")), el("textarea", { id: "wish", rows: 3, value: project.wish, placeholder: t("wishExample"), oninput: (e) => { if (first) { remember(); first = false; } project.wish = e.target.value; drawButtons(); }, onblur: () => { first = true; } })) : null, drawDecided(), ...drawNotes(),
    project.clips.length && !steps.length ? el("p", { className: "soft" }, t("nothing")) : null].filter(Boolean));
}
const opened = new Set(); // parts of the side panel that are unfolded
// After a change by an agent the person finds the field, the cursor and the place where they were.
function drawSide() {
  const box = $("side"), was = byAI && box.contains(document.activeElement) && document.activeElement, key = was && (was.dataset.key || was.id), caret = was && was.matches("textarea") ? [was.selectionStart, was.selectionEnd] : null, places = byAI ? [box, $("right")].map((x) => [x, x.scrollTop]) : [];
  fillSide();
  const again = key && [...box.querySelectorAll("[data-key], [id]")].find((x) => (x.dataset.key || x.id) === key);
  if (again && again !== was) { again.focus({ preventScroll: true }); if (caret) again.setSelectionRange(...caret); }
  for (const [x, top] of places) x.scrollTop = top;
}
function fillSide() {
  const found = selected && find(selected), box = $("side");
  if (!found) return drawOverview(box);
  const { item, track } = found;
  let first = true; // one step of undo for one movement of a slider
  const set = (key, value) => { if (first) { stop(); remember(); first = false; } item[key] = value; drawTimeline(); drawButtons(); show(); };
  const slider = (label, key, format, [min, max, step] = LIMITS[key]) => { const value = el("span", {}, format(item[key])); return el("label", {}, el("span", {}, t(label), value), el("input", { type: "range", min, max, step, value: item[key], "data-key": key, ariaLabel: t(label), oninput: (e) => { set(key, Number(e.target.value)); value.textContent = format(item[key]); }, onchange: () => { first = true; } })); };
  const choice = (label, key, values) => el("label", {}, el("span", {}, t(label)), el("select", { "data-key": key, ariaLabel: t(label), onchange: (e) => { set(key, e.target.value); first = true; } }, values.map((v) => el("option", { value: v, selected: v === item[key] }, t(v)))));
  const press = (label, on, action, picture) => el("button", { ariaPressed: String(Boolean(on)), onclick: () => change(action) }, icon(picture), t(label));
  const about = (title, text) => el("div", { className: "about" }, el("button", { className: "plain", title: t("backToAll"), ariaLabel: t("backToAll"), onclick: () => { selected = null; refresh(); } }, icon("back"), steps.length ? el("small", { className: "count", title: t("stepsByAI") }, String(steps.length)) : null), el("div", {}, el("h2", {}, t(title)), text ? el("p", { className: "soft" }, text) : null));
  const mine = () => {
    const place = track === "clips" ? layout(project.clips).find((p) => p.clip === item) : { at: item.at, length: track === "texts" ? item.length : lengthOf(item) }, tenth = (v) => Math.round(v * 10) / 10;
    const fits = (i, v) => Number.isFinite(v) && (i ? v >= item.between[0] + 0.1 : v >= 0 && v <= item.between[1] - 0.1);
    const edge = (i) => el("input", { type: "number", min: 0, step: 0.1, value: item.between[i], "data-key": `between-${i}`, ariaLabel: t(i ? "betweenTo" : "betweenFrom"), oninput: (e) => { const v = e.target.value === "" ? NaN : Number(e.target.value); if (fits(i, v)) set("between", i ? [item.between[0], v] : [v, item.between[1]]); }, onchange: (e) => { const v = Math.max(0, Number(e.target.value) || 0); if (e.target.value === "" || !fits(i, v)) set("between", i ? [item.between[0], Math.max(v, item.between[0] + 0.1)] : [Math.min(v, item.between[1] - 0.1), item.between[1]]); first = true; widen(project); e.target.value = item.between[i]; drawTimeline(); } });
    return [el("div", { className: "decide" }, track !== "texts" && media.get(item.media).audio ? press("silent", item.silent, () => { item.silent = !item.silent; item.volume = item.silent ? 0 : 1; }, "mute") : null, press("keepIt", item.keep, () => { item.keep = !item.keep; }, "lock"), press("betweenIt", item.between, () => { item.between = item.between ? undefined : [Math.floor(place.at * 10) / 10, tenth(place.at + place.length + 0.05)]; }, "between")),
      item.between ? el("div", { className: "row edges" }, edge(0), "–", edge(1), t("seconds")) : null,
      el("label", {}, el("span", {}, t("note")), el("textarea", { "data-key": "note", rows: 2, value: item.note || "", ariaLabel: t("note"), placeholder: t("noteExample"), oninput: (e) => set("note", e.target.value), onchange: () => { first = true; } }))];
  };
  const fine = (...inside) => el("details", { open: opened.has("fine") || (!folder && !opened.has("closed")), ontoggle: (e) => { if (e.target !== e.currentTarget) return; if (e.target.open) { opened.add("fine"); opened.delete("closed"); } else { opened.delete("fine"); opened.add("closed"); } } }, el("summary", {}, t("fineTuning")), inside);
  const percent = (v) => `${Math.round(v * 100)}%`;
  if (track === "texts") box.replaceChildren(...[about("text"), el("textarea", { id: "words", "data-key": "text", rows: 3, value: item.text, ariaLabel: t("text"), oninput: (e) => set("text", e.target.value), onchange: () => { first = true; } }), ...mine(), fine(slider("size", "size", percent, LIMITS.textSize), choice("style", "style", ["outline", "box", "plain"]),
    el("label", {}, el("span", {}, t("color")), el("input", { type: "color", "data-key": "color", value: item.color, ariaLabel: t("color"), oninput: (e) => set("color", e.target.value), onchange: () => { first = true; } })), el("p", { className: "soft" }, t("drag")),
    project.texts.length > 1 ? el("button", { onclick: () => change(() => { const { size, color, style, x, y, font, weight, spacing } = item, patch = { size, color, style, x, y, ...(font ? { font } : {}), ...(weight ? { weight } : {}), ...(spacing !== undefined ? { spacing } : {}) }; for (const other of project.texts) Object.assign(other, patch); }) }, t("allTexts")) : null, el("button", { onclick: () => save(new Blob([writeSubtitles(project.texts)], { type: "text/plain" }), "subtitles.srt") }, t("saveSubtitles")))].flat().filter(Boolean));
  else {
    const m = media.get(item.media);
    const picture = track !== "music", fold = (name, ...inside) => el("details", { open: opened.has(name), ontoggle: (e) => { if (e.target.open) opened.add(name); else opened.delete(name); } }, el("summary", {}, t(name)), inside);
    const act = (label, action, more) => el("button", { onclick: () => change(action), ...more }, t(label)), seconds = (v) => `${v} ${t("seconds")}`;
    box.replaceChildren(...[about({ clips: "clip", overlays: "overlay", music: "music" }[track], m.name), mine(), fine(picture && m.kind === "video" ? slider("speed", "speed", (v) => `${v}×`) : null, m.audio ? slider("volume", "volume", percent) : null, track === "clips" ? choice("fit", "fit", ["contain", "blur", "cover"]) : null, track === "overlays" ? slider("size", "size", percent) : null,
      slider("fadeIn", "fadeIn", seconds), slider("fadeOut", "fadeOut", seconds),
      picture ? fold("frame", track === "clips" ? [slider("closer", "zoom", (v) => `${v}×`), slider("across", "x", percent), slider("down", "y", percent)] : null, el("div", { className: "row" }, act("turn", () => { item.turn = (item.turn + 90) % 360; }), act("mirror", () => { item.mirror = !item.mirror; }, { ariaPressed: String(item.mirror) }))) : null,
      picture ? fold("colors", slider("bright", "bright", percent), slider("contrast", "contrast", percent), slider("saturation", "color", percent)) : null,
      track === "clips" && project.clips.length > 1 ? act("lift", () => lift(project, item.id)) : null, track === "overlays" ? [act("lower", () => lower(project, item.id)), el("p", { className: "soft" }, t("dragPicture"))] : null,
      null)].flat().filter(Boolean));
  }
}

// Mouse and touch on the timeline and in the picture

function drag(event, move, end) {
  event.preventDefault();
  const x = event.clientX, y = event.clientY, moved = (e) => move(e.clientX - x, e.clientY - y, e), up = () => { removeEventListener("pointermove", moved); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); removeEventListener("blur", up); end?.(); };
  addEventListener("blur", up); addEventListener("pointermove", moved); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}
// A finger that goes down and up in one place. If it moves, the browser scrolls and nothing is pressed.
function tap(event, action, held) {
  const x = event.clientX, y = event.clientY, far = (e) => Math.hypot(e.clientX - x, e.clientY - y) > 8;
  const end = (e) => { clearTimeout(timer); for (const [name, does] of all) removeEventListener(name, does); if (e?.type === "pointerup" && !far(e)) action(); }, moved = (e) => { if (far(e)) end(); };
  const all = [["pointerup", end], ["pointercancel", end], ["pointermove", moved]], timer = held && setTimeout(() => { end(); held(); }, HELD);
  for (const [name, does] of all) addEventListener(name, does);
}
const HELD = 380, FINGER_EDGE = 26;
function pick(item) { selected = item.id; stop(); drawTimeline(); drawSide(); drawButtons(); }
// With a finger: a tap picks an item, its edges can then be pulled, and after a moment of holding it can be moved.
function grab(event, item, track) {
  if (event.button) return;
  if (blade) { const time = timeAt(event.clientX), act = () => { rest = null; stop(); now = time; cut(track, item.id, time); }; event.stopPropagation(); if (event.pointerType === "touch") tap(event, act); else act(); return; }
  const node = event.currentTarget, box = node.getBoundingClientRect();
  if (event.pointerType !== "touch") return pull(event, item, track, box, EDGE);
  if (!event.isPrimary) return;
  if (item.id === selected && Math.min(event.clientX - box.left, box.right - event.clientX) < FINGER_EDGE) return pull(event, item, track, box, FINGER_EDGE);
  tap(event, () => pick(item), () => { navigator.vibrate?.(12); pull(event, item, track, box, 0); document.querySelector(`.item[data-id="${item.id}"]`)?.classList.add("moving"); });
}
const STICKY = 7; // pixels
function stopsFor(item, track) {
  const free = ["overlays", "texts", "music"].flatMap((name) => project[name].filter((x) => x !== item).flatMap((x) => [x.at, x.at + (name === "texts" ? x.length : lengthOf(x))]));
  return [now, ...project.notes.map((n) => n.at), ...free, ...(track === "clips" ? [] : [0, ...layout(project.clips).map((p) => p.at + p.length)])];
}
function pull(event, item, track, box, wide) {
  const edge = !wide ? null : event.clientX - box.left < wide ? "start" : box.right - event.clientX < wide ? "end" : null, before = { ...item }, pixels = scale, scroll = $("scroll").scrollLeft;
  selected = item.id; stop(); drawSide(); drawButtons(); holding = true;
  for (const node of document.querySelectorAll(".item")) node.classList.toggle("on", node.dataset.id === item.id);
  let started = false, index = null;
  // While it is pulled, an item stops at the playhead, at notes and at the edges of others. Alt lets it pass.
  const long = track === "texts" ? before.length : lengthOf(before), begins = track === "clips" ? layout(project.clips).find((p) => p.clip === item).at : before.at, stops = stopsFor(item, track), mine = edge === "start" ? [begins] : edge === "end" ? [begins + long] : [begins, begins + long];
  const node = () => document.querySelector(`.item[data-id="${item.id}"]`);
  drag(event, (dx, dy, e) => {
    if (!started) { if (Math.abs(dx) < 4) return; started = true; remember(); }
    let seconds = (dx + $("scroll").scrollLeft - scroll) / pixels;
    if (edge || track !== "clips") {
      const near = e.altKey ? [] : mine.flatMap((x) => stops.map((to) => ({ to, by: to - x }))).filter(({ by }) => Math.abs(by - seconds) * pixels < STICKY).sort((a, b) => Math.abs(a.by - seconds) - Math.abs(b.by - seconds)), mark = $("mark");
      mark.hidden = !near.length; if (near.length) { seconds = near[0].by; mark.style.cssText = `left:${pad - 1 + near[0].to * pixels}px;top:${$("ruler").offsetHeight}px;bottom:0`; }
    }
    if (edge && track === "texts") { Object.assign(item, before); if (edge === "start") { const by = Math.max(-item.at, Math.min(seconds, item.length - 0.2)); item.at += by; item.length -= by; } else item.length = Math.max(0.2, item.length + seconds); }
    else if (edge) { Object.assign(item, before); trim(item, edge, seconds, media.get(item.media).duration); if (track !== "clips" && edge === "start") item.at = Math.max(0, before.at + (item.start - before.start) / (item.speed || 1)); }
    else if (track !== "clips") item.at = Math.max(0, before.at + seconds);
    else {
      const x = (event.clientX + dx - $("lanes").getBoundingClientRect().left - pad) / pixels, places = layout(project.clips);
      index = places.findIndex((p) => x < p.at + p.length / 2); if (index < 0) index = places.length;
      const mark = $("mark"), lane = $("clips"); mark.hidden = false; mark.style.cssText = `left:${pad - 1 + (places[index]?.at ?? total(project)) * pixels}px;top:${lane.offsetTop}px;height:${lane.offsetHeight}px`;
      node().classList.add("moving"); node().style.transform = `translateX(${dx}px)`;
      return;
    }
    if (edge && track === "clips") { const p = layout(project.clips).find((q) => q.clip === item); now = edge === "start" ? p.at : Math.max(p.at, p.at + p.length - 0.02); }
    drawTimeline(); show();
  }, () => { holding = false; $("mark").hidden = true; if (!started) node()?.classList.remove("moving"); if (index !== null) reorder(project.clips, item.id, index); if (started) refresh(); else if (!phone.matches) { const x = event.clientX - $("lanes").getBoundingClientRect().left - pad; now = Math.min(total(project), Math.max(0, x / scale)); show(); } });
}
$("scroll").addEventListener("pointermove", (e) => { if (!blade || playing || e.buttons || e.pointerType === "touch") return; rest ??= now; now = timeAt(e.clientX); show(); });
$("scroll").addEventListener("pointerleave", () => { if (blade && rest !== null && !playing) { now = Math.min(rest, total(project)); show(); } rest = null; });
$("ruler").onpointerdown = (e) => { rest = null; const at = (x) => goTo((x - $("lanes").getBoundingClientRect().left - pad) / scale); if (e.pointerType === "touch") return tap(e, () => at(e.clientX)); stop(); at(e.clientX); drag(e, (dx) => at(e.clientX + dx)); };
$("scroll").onpointerdown = (e) => { const away = () => { selected = null; refresh(); }; if (phone.matches) stop(); if (e.target.classList.contains("lane") || e.target === $("lanes") || e.target === $("scroll")) { if (e.pointerType === "touch") tap(e, away); else away(); } };
// On a phone the place of the timeline is the time. It is still sliding for a moment after the finger is gone.
// Only a finger or a wheel sets the time; a jump by the page itself does not.
let slid, touched = false, down = false;
$("scroll").addEventListener("wheel", () => { touched = true; }, { passive: true });
$("scroll").addEventListener("scroll", () => {
  const to = $("scroll").scrollLeft / scale;
  if (!phone.matches || !touched || playing || holding || spread || Math.abs(to - now) * scale <= 1.5) return;
  sliding = true; clearTimeout(slid); slid = setTimeout(() => { sliding = false; touched = down; drawHead(); }, 160);
  now = Math.min(total(project), Math.max(0, to)); show();
});
// Two fingers stretch the timeline around the playhead. A held item must not scroll the page.
let spread = null;
const between = ([a, b]) => Math.max(20, Math.abs(a.clientX - b.clientX));
// The item under the finger is drawn anew while it moves, and a removed one tells the page nothing; so the listeners sit on it.
$("scroll").addEventListener("touchstart", (e) => {
  touched = down = true; beganAt = e.touches[0].clientX;
  if (!heard.has(e.target)) { heard.add(e.target); e.target.addEventListener("touchmove", fingers, { passive: false }); for (const name of ["touchend", "touchcancel"]) e.target.addEventListener(name, lifted); }
  if (phone.matches && e.touches.length === 2) { e.preventDefault(); spread = { from: between(e.touches), scale }; }
}, { passive: false });
const heard = new WeakSet();
function lifted(e) { down = e.touches.length > 0; if (e.touches.length < 2) spread = null; }
let beganAt = 0;
function fingers(e) {
  // At the beginning a swipe to the right would make Chrome go back a page.
  if (e.cancelable && (holding || ($("scroll").scrollLeft <= 0 && e.touches[0].clientX > beganAt))) e.preventDefault();
  if (!spread || e.touches.length !== 2) return;
  e.preventDefault(); pinched = Math.min(400, Math.max(0.5, (spread.scale * between(e.touches)) / spread.from)); drawTimeline(); pinched = scale;
}
$("scroll").addEventListener("contextmenu", (e) => { if (finger.matches) e.preventDefault(); });
canvas.onpointerdown = (e) => {
  const box = canvas.getBoundingClientRect(), k = canvas.width / box.width, x = (e.clientX - box.left) * k, y = (e.clientY - box.top) * k;
  const item = textsAt(project, now).reverse().find((i) => { const b = drawText(new OffscreenCanvas(canvas.width, canvas.height).getContext("2d"), i, canvas.width, canvas.height); return x > b.x - 12 && x < b.x + b.w + 12 && y > b.y - 8 && y < b.y + b.h + 8; });
  const over = item ? null : picturesAt(project, now).filter((p) => !p.main).reverse().find((p) => { const picture = readers.get(p.item.id)?.picture(); if (!picture) return false; const b = overlayBox(p.item, picture, canvas.width, canvas.height); return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h; });
  return item || over ? carry(e, item || over.item, box) : void (playing ? stop() : play());
};
function carry(e, item, box) {
  selected = item.id; stop(); refresh();
  const from = { x: item.x, y: item.y }; let started = false;
  const snap = (v) => (Math.abs(v - 0.5) < 0.015 ? 0.5 : Math.min(0.98, Math.max(0.02, v)));
  drag(e, (dx, dy) => { if (!started) { remember(); started = true; } item.x = snap(from.x + dx / box.width); item.y = snap(from.y + dy / box.height); show(); }, drawButtons);
}

// Dialogs

function save(blob, name) { const a = el("a", { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); }
function dialog(...content) { $("dialog").replaceChildren(...content); if (!$("dialog").open) $("dialog").showModal(); }
const closeButton = (label = "close") => el("button", { type: "button", onclick: () => $("dialog").close() }, t(label));
// `ids`: the clips; all when missing. Their sound has to be heard before.
function cutPauses(ids, options) {
  const later = [...future], targets = project.clips.filter((c) => (!ids || ids.includes(c.id)) && media.get(c.media).audio), sum = { pauses: 0, seconds: 0 };
  change(() => { for (const c of targets) { const { levels } = media.get(c.media); if (!levels || !project.clips.includes(c)) continue; const r = cutSilence(project, c.id, levels, LEVEL_RATE, options); sum.pauses += r.pauses; sum.seconds += r.seconds; } });
  if (!sum.pauses) { past.pop(); future.push(...later); drawButtons(); }
  say(sum.pauses ? `${sum.pauses} ${t("silenceDone")} ${sum.seconds.toFixed(1)} ${t("seconds")}` : t("silenceNone"));
  return sum;
}
const quietOptions = { quiet: 30, shortest: 0.5, margin: 0.12 };
function silenceDialog() {
  stop();
  const slider = (label, key, min, max, step, format) => { const value = el("small", { className: "soft" }, format(quietOptions[key])); return el("label", {}, el("span", {}, t(label), value), el("input", { type: "range", min, max, step, value: quietOptions[key], ariaLabel: t(label), oninput: (e) => { quietOptions[key] = Number(e.target.value); value.textContent = format(quietOptions[key]); } })); };
  const seconds = (v) => `${v} ${t("seconds")}`, state = el("p", { className: "soft" }), button = el("button", { className: "main" }, t("cut"));
  dialog(el("form", { onsubmit: async (e) => {
    e.preventDefault();
    const targets = project.clips.filter((c) => (find(selected)?.track === "clips" ? c.id === selected : true) && media.get(c.media).audio);
    if (!targets.length) { state.textContent = t("noSound"); return; }
    button.disabled = true; state.textContent = t("listening");
    await listened(); cutPauses(targets.map((c) => c.id), quietOptions); $("dialog").close();
  } }, el("h2", {}, t("silence")), el("p", { className: "soft" }, t("silenceText")), slider("quiet", "quiet", 15, 45, 1, (v) => t(v > 30 ? "quietLow" : "quietHigh")), slider("shortest", "shortest", 0.2, 2, 0.1, seconds), slider("margin", "margin", 0, 0.5, 0.02, seconds), state, el("div", { className: "row" }, closeButton("cancel"), button)));
}
function exportDialog() {
  stop();
  const height = el("select", { ariaLabel: t("quality") }, [[720, "720p"], [1080, "1080p"], [1440, "1440p"], [2160, "4K"]].map(([v, l]) => el("option", { value: v, selected: v === 1080 }, l))), rate = el("select", { ariaLabel: t("rate") }, [24, 25, 30, 60].map((v) => el("option", { value: v, selected: v === 30 }, String(v))));
  dialog(el("form", { onsubmit: (e) => { e.preventDefault(); runExport(Number(height.value), Number(rate.value)); } }, el("h2", {}, t("exportTitle")), el("label", {}, el("span", {}, t("quality")), height), el("label", {}, el("span", {}, t("rate")), rate), el("div", { className: "row" }, closeButton("cancel"), el("button", { className: "main" }, t("start"))), el("button", { type: "button", className: "plain", onclick: async (e) => {
    e.target.disabled = true;
    try { save(await (await takePictures(project, media, [now], Number(height.value)))[0].convertToBlob({ type: "image/png" }), `${videoName()}-${stamp(now).replace(":", "m")}s.png`); } catch (error) { report(error); say(t("failed")); }
    e.target.disabled = false;
  } }, `${t("still")} (${stamp(now)})`)));
}
const videoName = () => (media.get(project.clips[0]?.media)?.name || "video").replace(/\.[^.]+$/, "");
// `leaves`: the message at the end goes away by itself, because an AI cannot close it.
let exporting = null; // the export of an agent
async function runExport(height, rate, { name: wanted, agent = false } = {}) {
  if (agent && exporting) return { failed: "Another export is running; wait for it." };
  const cut = structuredClone(project), control = new AbortController(); if (agent) exporting = control;
  try { return await exportCut(cut, control, height, rate, wanted, agent); } finally { if (exporting === control) exporting = null; }
}
async function exportCut(project, control, height, rate, wanted, agent) {
  const name = wanted ?? `${videoName()}-cut`, what = JSON.stringify(project), [w, h] = sizeFor(project.ratio, height);
  let writable, place = null;
  if (folder) { try { const format = await chooseFormat(w, h, bitrateFor(w, h, rate)); place = await folder.finished(`${name}.${format?.ending ?? "mp4"}`); writable = place.writable; } catch (error) { report(error); return { failed: "The folder cannot be written to." }; } }
  else if (!agent && window.showSaveFilePicker && (bitrateFor(w, h, rate) / 8) * total(project) > BIG_FILE) { try { writable = await (await showSaveFilePicker({ suggestedName: `${name}.mp4` })).createWritable(); } catch { return { failed: "No place to save was chosen." }; } }
  const tell = agent ? () => {} : dialog, bar = el("progress", { max: 1, value: 0 }), left = el("p", { className: "soft" }, t("working")), started = performance.now(), abort = () => control.abort();
  if (!agent) $("dialog").addEventListener("close", abort);
  tell(el("div", { className: "body" }, el("h2", {}, t("exportTitle")), bar, left, el("div", { className: "row" }, closeButton("cancel"))));
  let told = -Infinity; const progress = (part) => { bar.value = part; if (agent && since(told) > 500) { told = performance.now(); say(`${t("start")} · ${Math.round(part * 100)}%`); } if (part > 0.03) left.textContent = `${Math.round(part * 100)}% · ${stamp(((performance.now() - started) / 1000 / part) * (1 - part), false)} ${t("left")}`; };
  try {
    const result = await exportVideo(project, media, { height, rate, writable, signal: control.signal, progress });
    exported = what; if (!writable) save(result.blob, `${name}.${result.ending}`);
    if (agent) say(`${t(writable ? "doneFile" : "done")} ${place?.name ?? ""}`);
    tell(el("div", { className: "body" }, el("h2", {}, t(writable ? "doneFile" : "done")), place ? el("p", {}, place.name) : null, el("p", { className: "soft" }, `${stamp(total(project))} · ${result.width}×${result.height} · ${rate} fps`), result.audio === "opus" && result.ending === "mp4" ? el("p", { className: "soft" }, t("noAudioCodec")) : null, el("div", { className: "row" }, writable ? null : el("button", { onclick: () => save(result.blob, `${name}.${result.ending}`) }, t("again")), closeButton())));
    return { name: place?.name ?? `${name}.${result.ending}`, width: result.width, height: result.height, sound: result.audio };
  } catch (error) {
    await place?.remove();
    if (control.signal.aborted) return { failed: "The person cancelled the export." };
    report(error); if (agent) say(t("failed")); tell(el("div", { className: "body" }, el("h2", {}, t("failed")), el("p", {}, error.message === "encoder" ? t("noEncoder") : error.message), el("div", { className: "row" }, closeButton())));
    return { failed: error.message === "encoder" ? "This browser cannot write video in this size. Try a smaller one." : error.message };
  } finally { $("dialog").removeEventListener("close", abort); }
}

// Start

const KEYS = { select: "A", blade: "B", split: "S", "cut-left": "Q", "cut-right": "W", duplicate: "D", note: "M" };
function labels() {
  document.documentElement.lang = code();
  for (const [id, picture, word = id] of [["add", "plus"], ["export", "export"], ["select", "select"], ["blade", "blade"], ["cut-left", "cutLeft", "cutLeft"], ["cut-right", "cutRight", "cutRight"], ["split", "split"], ["duplicate", "copy"], ["remove", "trash"], ["silence", "pauses"], ["text", "text"], ["subtitles", "subtitles"], ["undo", "undo"], ["redo", "redo"], ["note", "note", "noteHere"], ["ai", "spark"]]) name($(id), picture, t(word));
  for (const [id, key] of Object.entries(KEYS)) $(id).title = `${$(id).textContent} (${key})`;
  $("reply").placeholder = $("reply").ariaLabel = t("reply"); $("subtitles").title = t("openSubtitles"); $("zoom-label").textContent = t("zoom"); $("zoom").ariaLabel = $("zoom").title = t("zoom"); $("about").textContent = t("about"); $("about").href = location.protocol.startsWith("http") ? "./about/" : "https://cutpage.zhangyvjing.com/about/"; $("language").textContent = other(); $("preview").ariaLabel = t("play"); $("fresh").textContent = t(folder ? "closeFolder" : "fresh");
  const goOn = before && !folder ? `${t("goOn")} ${before.name}` : null;
  $("folder").hidden = $("empty-folder").hidden = !canOpenFolders() || (finger.matches && phone.matches && !folder); name($("folder"), "folder", folder ? folder.name : goOn ?? t("openFolder")); $("folder").disabled = Boolean(folder); $("place").textContent = folder?.name ?? "";
  document.body.classList.toggle("blank", !media.size); document.body.classList.toggle("open", Boolean(folder)); document.body.classList.toggle("worked", steps.length > 0); document.body.classList.toggle("handheld", finger.matches && phone.matches && !folder && !steps.length); $("done").textContent = t("panelDone"); $("tell").textContent = t("tell"); $("on-phone").textContent = t("onPhone");
  if (phone.matches) { if (media.size) $("whole").append($("about"), $("theme"), $("language")); else $("export").before($("about"), $("theme"), $("language")); }
  if (!media.size) drawStart(goOn);
  $("ratios").replaceChildren(...Object.entries(RATIOS).map(([r]) => { const [w, h] = r.split(":"); return el("button", { ariaPressed: String(r === project.ratio), onclick: () => change(() => { project.ratio = r; }) }, el("i", { style: `aspect-ratio:${w}/${h}` }), r); }));
  drawTheme();
}
let theme = localStorage.cutpageTheme === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = theme;
function drawTheme() {
  const isDark = theme === "dark", label = t(isDark ? "themeLight" : "themeDark");
  $("theme").replaceChildren(icon(isDark ? "sun" : "moon"));
  $("theme").title = $("theme").ariaLabel = label;
  $("theme").ariaPressed = String(isDark);
}
$("theme").onclick = () => { theme = localStorage.cutpageTheme = theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = theme; drawTheme(); };
// The first page. The strip shows the idea: the AI cuts the pauses, but not the one that the person wants to keep.
const STRIP = [120, -46, 88, -30, 150, 120, 96, -54, 78];
function drawStart(goOn) {
  const [large, fine] = t("idea").split("|"), can = "VideoEncoder" in window;
  if (folder) $("empty").children[0].textContent = t("emptyFolder"); else $("empty").children[0].replaceChildren(large, el("br"), el("em", {}, fine));
  $("empty").children[1].textContent = can ? (folder ? "" : t(finger.matches && phone.matches ? "pickText" : "dropText")) : t("noWebCodecs"); $("empty-folder").hidden ||= Boolean(folder); $("empty-add").hidden = !$("empty-folder").hidden; $("idea").hidden = Boolean(folder); $("sample").hidden = !can || Boolean(folder);
  name($("empty-folder"), "folder", goOn ?? t("startFolder")); $("empty-folder").title = t("folderText"); name($("empty-add"), "plus", t(finger.matches && phone.matches ? "pick" : $("empty-folder").hidden ? "add" : "startAlone")); $("sample").textContent = t("sample");
  const [lines, film, key] = $("idea").children; if (key.dataset.language === code()) return;
  key.dataset.language = code(); key.children[0].textContent = t("ideaYou"); key.children[1].textContent = t("ideaAI");
  film.replaceChildren(...STRIP.map((w, i) => { const hold = i === 5, node = el("span", { className: hold ? "hold" : w < 0 ? "pause" : "", style: `--w:${Math.abs(w)}px;width:${Math.abs(w)}px` }, hold ? [icon("lock"), el("b", {}, t("keepIt"))] : null); if (w > 0 && !hold) node.style.setProperty("--wave", wave(w, i)); return node; }));
  lines.replaceChildren(...STRIP.filter((w) => w > 0).map((w, i) => el("span", { style: `width:${w - (i === 3 ? 0 : 16)}px;margin:0 ${i === 3 ? 0 : 8}px;${i === 3 ? "visibility:hidden" : `animation-delay:${i * 0.12}s`}` })));
}
function wave(width, seed) { let bars = ""; for (let x = 5; x < width - 4; x += 5) { const h = 8 + 40 * Math.abs(Math.sin(x * 0.17 + seed) * Math.cos(x * 0.061 + seed * 2)); bars += `<rect x="${x}" y="${(50 - h) / 2}" width="2.400" height="${h.toFixed(1)}" rx="1.200"/>`; } return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 50" fill="#3d5149">${bars}</svg>`)}")`; }
// A real recording to try the editor with. It is fetched only when somebody asks for it.
const SAMPLE = "samples/moon.mp4", ELSEWHERE = "https://raw.githubusercontent.com/Vist233/cutpage/main/";
async function openSample() {
  $("sample").disabled = true; say(t("sampleComes"));
  try { const answer = await fetch(location.protocol.startsWith("http") ? SAMPLE : ELSEWHERE + SAMPLE); if (!answer.ok) throw new Error(`HTTP ${answer.status}`); await addFiles([new File([await answer.blob()], "moon.mp4", { type: "video/mp4" })]); $("message").hidden = true; selected = null; refresh(); } catch (error) { report(error); say(t("sampleFailed")); }
  $("sample").disabled = false;
}

const choose = (accept) => { $("file").accept = accept; $("file").click(); }, every = $("file").accept;
$("panel").onclick = () => panel(true); $("done").onclick = () => panel(false); phone.onchange = () => { hold(false); arrange(); refresh(); };
$("sample").onclick = openSample; $("add").onclick = $("empty-add").onclick = () => choose(every); $("subtitles").onclick = () => choose(".srt,.vtt");
$("file").onchange = async () => { const files = [...$("file").files]; $("file").value = ""; await addFiles(files); };
// For agents: opens files and leaves the timeline alone. `done` counts the finished rounds, `problems` tells what the last one could not open.
$("bring").onchange = async () => { const files = [...$("bring").files], { dataset } = $("bring"); $("bring").value = ""; dataset.problems = JSON.stringify(await addFiles(files, false)); dataset.done = Number(dataset.done ?? 0) + 1; };
$("play").onclick = () => (playing ? stop() : play()); $("split").onclick = splitHere; $("select").onclick = () => hold(false); $("blade").onclick = () => hold(!blade); $("cut-left").onclick = () => away("left"); $("cut-right").onclick = () => away("right"); $("remove").onclick = removeSelected; $("duplicate").onclick = copySelected; $("text").onclick = addText; $("silence").onclick = silenceDialog; $("note").onclick = noteHere; $("record").onclick = record; $("fresh").onclick = newDialog; $("ai").onclick = aiDialog; $("tell").onclick = () => { ai.told($("reply").value.trim()); $("reply").value = ""; }; $("reply").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $("tell").click(); } }; $("folder").onclick = $("empty-folder").onclick = chooseFolder; $("export").onclick = exportDialog;
$("undo").onclick = () => travel(past, future); $("redo").onclick = () => travel(future, past); $("language").onclick = () => { switchLanguage(); refresh(); drawFiles(); };
$("zoom").oninput = (e) => { zoom = Number(e.target.value); drawTimeline(); $("scroll").scrollLeft = pad + now * scale - $("scroll").clientWidth / 2; };
$("scroll").addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); $("zoom").value = zoom = Math.min(100, Math.max(0, zoom - e.deltaY / 6)); $("zoom").oninput({ target: $("zoom") }); }, { passive: false });
addEventListener("keydown", (e) => {
  if (e.target.matches("input:not([type=range]), textarea, select") || $("dialog").open) return;
  const command = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), press = { " ": () => (playing ? stop() : play()), s: splitHere, b: () => hold(true), a: () => hold(false), escape: () => { if (blade) hold(false); else { selected = null; refresh(); } }, q: () => away("left"), w: () => away("right"), m: noteHere, arrowup: () => nextCut(-1), arrowdown: () => nextCut(1), "+": () => magnify(8), "=": () => magnify(8), "-": () => magnify(-8), z: () => magnify(0), d: copySelected, delete: removeSelected, backspace: removeSelected, arrowleft: () => goFrom(() => now - (e.shiftKey ? 1 : 1 / 30)), arrowright: () => goFrom(() => now + (e.shiftKey ? 1 : 1 / 30)), home: () => goTo(0), end: () => goTo(total(project)) };
  if (command && key === "z") { e.preventDefault(); travel(...(e.shiftKey ? [future, past] : [past, future])); } else if (command && key === "b") { e.preventDefault(); if (total(project)) splitHere(); } else if (!command && press[key] && !(key === " " && e.target.matches("button"))) { e.preventDefault(); if (total(project)) press[key](); }
});
for (const name of ["dragenter", "dragover"]) addEventListener(name, (e) => { e.preventDefault(); document.body.classList.add("over"); });
for (const name of ["dragleave", "drop"]) addEventListener(name, (e) => { e.preventDefault(); if (name === "drop" || !e.relatedTarget) document.body.classList.remove("over"); });
addEventListener("drop", async (e) => {
  const files = [...e.dataTransfer.files], items = [...e.dataTransfer.items].filter((i) => i.kind === "file"), handle = items.length === 1 && canOpenFolders() ? await items[0].getAsFileSystemHandle?.().catch(report) : null;
  if (handle?.kind !== "directory") return addFiles(files);
  if (await allowed(handle, true).catch(() => false)) openFolder(handle); else say(t("noFolder"));
});
addEventListener("beforeunload", (e) => { const text = JSON.stringify(project); if (total(project) && text !== kept && text !== exported) { keep(); e.preventDefault(); } });
setInterval(keep, KEEP_EVERY);
new ResizeObserver(() => { if ($("scroll").clientWidth) drawTimeline(); }).observe($("scroll"));
hold(false); arrange(); refresh();
const SHOWN = 2500; let lastShown = { who: null, at: -Infinity };
// Why an agent cannot show something now; null: it can, and from now on it is the one who shows.
function notNow(who) {
  const why = recording ? "The person is recording." : !rests() ? "The person is working in the page." : lastShown.who !== who && since(lastShown.at) < SHOWN ? `${lastShown.who || "Another agent"} is showing something; ask again in a moment.` : null;
  if (!why) lastShown = { who, at: performance.now() };
  return why;
}
async function listened() { let waits; while ((waits = [...project.clips, ...project.music].map((x) => media.get(x.media)).filter((m) => m.audio && !m.levels && !m.deaf)).length) for (const m of waits) { hear(m); await m.listening; m.deaf = !m.levels; } }
const ai = offerTools({
  ready: () => ready, lastWriter: () => lastWriter, ensureBlank,
  project: () => project, replaceProject: (next) => { project = next; }, selected: () => selected, media, find, now: () => now, exportFile: runExport, handFree, listened,
  stopAll() { if (playing?.by) stop(); exporting?.abort(); },
  // Shows the person a moment, or says why not now.
  present(time, who) { const why = playing ? "The edit is playing." : notNow(who); if (!why) goTo(time); return why; },
  playFor(who, on) {
    if (!on) { if (playing?.by) stop(); return playing ? "The person is playing it." : null; }
    if (playing) return null;
    const why = notNow(who); if (!why) play(who || "agent"); return why;
  },
  playing: () => Boolean(playing),
  // A step that `worked` says no to, or that fails, leaves no trace in the history.
  change(action, worked = () => true) {
    const later = [...future], nothing = () => { future.push(...later); };
    change(() => { try { action(project); } catch (error) { project = JSON.parse(past.pop()); nothing(); refresh(); throw error; } if (!worked()) { past.pop(); nothing(); } }); drawButtons();
  },
  select(id) { selected = id; refresh(); },
  travel: (back) => travel(...(back ? [past, future] : [future, past])),
  step, transcribe,
  tell(what, m, part) { say(`${t(what)} ${m.name} · ${Math.round(part * 100)}%`); },
  cutPauses: (options) => cutPauses(null, options),
});
const ready = restore();
