import { emptyProject, layout, total, clipAt, split, splitMusic, trim, reorder, remove, cutSilence, readSubtitles, writeSubtitles, sizeFor, newId, RATIOS } from "./project.js";
import { openMedia, loadThumbs, loadLevels, FrameReader, placeSound, LEVEL_RATE } from "./media.js";
import { drawMoment, drawText, textsAt } from "./picture.js";
import { exportVideo, soundPieces, bitrateFor } from "./export.js";
import { t, code, other, switchLanguage } from "./text.js";

const $ = (id) => document.getElementById(id);
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) { if (key.startsWith("on")) node.addEventListener(key.slice(2), value); else if (key in node && key !== "style") node[key] = value; else node.setAttribute(key, value); }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const PREVIEW_HEIGHT = 540, AHEAD = 1.5, HISTORY = 200, NO_SOUND = 1000, EDGE = 9, BIG_FILE = 900e6;
let project = emptyProject(), selected = null, now = 0, playing = null, zoom = 0, saved = true;
const media = new Map(), readers = new Map(), past = [], future = [], canvas = $("preview"), paint = canvas.getContext("2d", { alpha: false });


// Changing the edit

function remember() { past.push(JSON.stringify(project)); if (past.length > HISTORY) past.shift(); future.length = 0; saved = false; }
function change(action) { stop(); remember(); const result = action(); refresh(); return result; }
function travel(from, to) { if (!from.length) return; stop(); to.push(JSON.stringify(project)); project = JSON.parse(from.pop()); refresh(); }
const find = (id) => { for (const track of ["clips", "texts", "music"]) { const item = project[track].find((x) => x.id === id); if (item) return { track, item }; } return null; };
function refresh() {
  if (selected && !find(selected)) selected = null;
  const used = new Set(project.clips.map((c) => c.id));
  for (const [id, r] of readers) if (!used.has(id)) { r.close(); readers.delete(id); }
  now = Math.min(now, total(project));
  const [w, h] = sizeFor(project.ratio, PREVIEW_HEIGHT);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  $("empty").hidden = media.size > 0;
  labels(); drawTimeline(); drawSide(); drawButtons(); show();
}

// Preview

function reader(clip) { if (!readers.has(clip.id)) readers.set(clip.id, new FrameReader(media.get(clip.media), 1280)); return readers.get(clip.id); }
const inside = (place, time) => place.clip.start + Math.min(time - place.at, place.length) * place.clip.speed;
let showing = false, wanted = false;
// Draws the picture at `now`. While one is being read, only the newest wish is kept.
async function show() {
  drawHead(); wanted = true;
  if (showing || playing) return;
  showing = true;
  while (wanted && !playing) { wanted = false; const place = clipAt(project.clips, now); if (place) await reader(place.clip).seek(inside(place, now)).catch(report); drawMoment(paint, project, now, reader); }
  showing = false;
}
async function play() {
  const length = total(project);
  if (playing || !length) return;
  if (now >= length - 0.03) now = 0;
  const context = new AudioContext(), mine = playing = { context, from: now, busy: new Set() };
  drawButtons();
  await Promise.race([context.resume(), new Promise((r) => setTimeout(r, NO_SOUND))]);
  if (playing !== mine) return;
  const zero = context.currentTime + 0.12, first = context.currentTime, begun = performance.now();
  let mute = false; // a computer without a sound device: its audio clock stands still, so the picture follows the ordinary clock
  const elapsed = () => {
    const wall = (performance.now() - begun) / 1000;
    if (!mute && context.currentTime === first && wall * 1000 > NO_SOUND) mute = true;
    return mute ? wall - NO_SOUND / 1000 : context.currentTime - zero;
  };
  const wait = async (plays) => { while (playing === mine && plays > context.currentTime + AHEAD) await new Promise((r) => setTimeout(r, 120)); return playing === mine; };
  for (const piece of soundPieces(project, media)) (async () => {
    if (await wait(zero + piece.at - mine.from)) await placeSound(context, context.destination, piece, mine.from, length, zero, wait);
  })().catch(report);
  const pull = (place, time) => { const id = place.clip.id; if (mine.busy.has(id)) return; mine.busy.add(id); reader(place.clip).seek(inside(place, time)).catch(report).finally(() => mine.busy.delete(id)); };
  const tick = () => {
    if (playing !== mine) return;
    now = Math.max(mine.from, mine.from + elapsed());
    if (now >= length) { now = length; stop(); return; }
    const place = clipAt(project.clips, now);
    if (place) {
      pull(place, now);
      const next = layout(project.clips).find((p) => p.at > now && p.at < now + 1);
      if (next && !readers.has(next.clip.id)) pull(next, next.at);
      for (const [id, r] of readers) if (id !== place.clip.id && id !== next?.clip.id && !mine.busy.has(id)) { r.close(); readers.delete(id); }
    }
    drawMoment(paint, project, now, (clip) => readers.get(clip.id)); drawHead(true);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
function stop() { if (!playing) return; playing.context.close(); playing = null; drawButtons(); show(); }
function goTo(time) { const again = Boolean(playing); stop(); now = Math.min(Math.max(0, time), total(project)); show(); if (again) play(); }

// Files

let messageTimer;
function say(text) { $("message").textContent = text; $("message").hidden = false; clearTimeout(messageTimer); messageTimer = setTimeout(() => { $("message").hidden = true; }, 6000); }
function report(error) { console.warn(error); }
async function addFiles(files) {
  for (const file of files) {
    if (/\.(srt|vtt)$/i.test(file.name)) { addSubtitles(await file.text(), file.name); continue; }
    try {
      const m = await openMedia(file), first = !project.clips.length && !media.size;
      if (m.silent) say(`${file.name} ${t("silentCodec")} ${m.silent}`);
      media.set(m.id, m);
      if (first && m.width) project.ratio = m.width > m.height * 1.1 ? "16:9" : m.height > m.width * 1.1 ? "9:16" : "1:1";
      place(m);
      const changed = () => { drawFiles(); drawTimeline(); };
      loadThumbs(m, changed).catch(report);
      m.listening = loadLevels(m, changed).catch(report);
    } catch (error) { report(error); say(`${file.name} ${error.message.startsWith("codec ") ? `${t("badCodec")} ${error.message.slice(6)}` : t("badFormat")}`); }
  }
  drawFiles();
}
function place(m) {
  change(() => {
    const id = newId();
    if (m.kind === "audio") project.music.push({ id, media: m.id, at: project.clips.length ? 0 : Math.max(0, ...project.music.map((x) => x.at + x.end - x.start)), start: 0, end: m.duration, volume: project.clips.length ? 0.4 : 1 });
    else project.clips.push({ id, media: m.id, start: 0, end: m.firstLength, speed: 1, volume: 1, fit: "contain" });
    selected = id;
  });
}
const textLook = () => { const { size, color, style, x, y } = project.texts.at(-1) || { size: 0.075, color: "#ffffff", style: "outline", x: 0.5, y: 0.85 }; return { size, color, style, x, y }; };
function addSubtitles(text, name) {
  const found = readSubtitles(text);
  if (!found.length) return say(`${name} ${t("noSubtitles")}`);
  change(() => { const look = { ...textLook(), size: 0.06 }; project.texts.push(...found.map((x) => ({ id: newId(), ...look, ...x }))); });
}
function addText() { change(() => { const item = { id: newId(), at: now, length: Math.max(1, Math.min(3, total(project) - now || 3)), text: t("newText"), ...textLook() }; project.texts.push(item); selected = item.id; }); $("words")?.select(); }
function splitHere() { change(() => { const at = find(selected); const id = at?.track === "music" ? splitMusic(project, selected, now) : split(project, now); if (id) selected = id; }); }
function removeSelected() { if (selected) change(() => remove(project, selected)); }

// Drawing the frame of the page

const stamp = (s, fine = true) => { const v = Math.max(0, s); return `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, "0")}${fine ? `.${Math.floor((v % 1) * 10)}` : ""}`; };
function drawButtons() {
  const length = total(project);
  $("play").textContent = t(playing ? "pause" : "play"); for (const id of ["play", "export", "split", "silence"]) $(id).disabled = !length;
  $("text").disabled = $("subtitles").disabled = !media.size; $("remove").disabled = !selected; $("undo").disabled = !past.length; $("redo").disabled = !future.length;
}
function drawFiles() {
  $("files").replaceChildren(...[...media.values()].map((m) => { const picture = el("canvas", { width: 62, height: 40 }); if (m.thumbs[0]) { const p = m.thumbs[Math.min(1, m.thumbs.length - 1)].picture; picture.width = p.width; picture.height = p.height; picture.getContext("2d").drawImage(p, 0, 0); }
    return el("button", { className: "file", title: `${m.name}\n${t("use")}`, onclick: () => place(m) }, picture, el("span", {}, el("b", {}, m.name), el("span", { className: "soft" }, m.kind === "image" ? `${m.width}×${m.height}` : stamp(m.duration, false)))); }));
}
let scale = 50; // pixels per second
function measure() { const room = $("scroll").clientWidth - 48, all = Math.max(total(project), ...project.music.map((m) => m.at + m.end - m.start), ...project.texts.map((x) => x.at + x.length), 1); scale = Math.max(room / all, 0.5) * (1 + (zoom / 100) ** 2 * Math.max(3, all * 1.6)); scale = Math.min(scale, 400); return all; }
function drawItem(item, track, at, length) {
  const m = media.get(item.media), width = Math.max(3, length * scale - (track === "clips" ? 1 : 0));
  const node = el("div", { className: `item${item.id === selected ? " on" : ""}`, style: `left:${16 + at * scale}px;width:${width}px`, onpointerdown: (e) => grab(e, item, track) });
  node.dataset.id = item.id;
  if (m) {
    const picture = el("canvas", { width: Math.min(6000, Math.ceil(width)), height: track === "clips" ? 60 : 38 }), c = picture.getContext("2d"), squeeze = picture.width / width, speed = item.speed || 1, h = picture.height;
    if (track === "clips" && m.thumbs.length) {
      const step = (m.thumbs[0].picture.width / m.thumbs[0].picture.height) * h * squeeze;
      for (let x = 0; x < picture.width; x += step) { const time = item.start + (x / squeeze / scale) * speed; let best = m.thumbs[0]; for (const p of m.thumbs) if (p.time <= time) best = p; c.drawImage(best.picture, x, 0, step, h); }
    }
    if (m.levels) {
      const tall = track === "clips" ? 20 : 34, top = track === "clips" ? 0.18 : 0.25;
      if (track === "clips") { c.fillStyle = "#0009"; c.fillRect(0, h - tall, picture.width, tall); }
      c.fillStyle = track === "clips" ? "#ffd2c8" : "#7fe3c2";
      for (let x = 0; x < picture.width; x += 2) { const a = Math.floor((item.start + (x / squeeze / scale) * speed) * LEVEL_RATE), b = Math.max(a + 1, Math.floor((item.start + ((x + 2) / squeeze / scale) * speed) * LEVEL_RATE)); let most = 0; for (let k = a; k < b && k < m.levels.length; k++) most = Math.max(most, m.levels[k]); const y = Math.max(1, Math.min(1, Math.sqrt(most * item.volume) / Math.sqrt(top)) * (tall - 3)); c.fillRect(x, h - y, 1.4, y); }
    }
    node.append(picture);
  }
  node.append(el("span", {}, track === "texts" ? item.text : `${m.name}${item.speed && item.speed !== 1 ? ` · ${item.speed}×` : ""}`));
  return node;
}
function drawTimeline() {
  const all = measure();
  $("lanes").style.width = `${all * scale + 48}px`;
  const steps = [0.1, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800], step = steps.find((s) => s * scale > 62) || 3600, marks = [];
  for (let i = 0; i * step <= all && i < 600; i++) marks.push(el("i", { style: `left:${16 + i * step * scale}px` }, stamp(i * step, step < 1)));
  $("ruler").replaceChildren(...marks);
  $("clips").replaceChildren(...layout(project.clips).map((p) => drawItem(p.clip, "clips", p.at, p.length)));
  $("texts").replaceChildren(...project.texts.map((x) => drawItem(x, "texts", x.at, x.length)));
  $("music").replaceChildren(...project.music.map((m) => drawItem(m, "music", m.at, m.end - m.start)));
  drawHead();
}
function drawHead(follow = false) {
  const x = 16 + now * scale, box = $("scroll");
  $("head").style.left = `${x - 1}px`; $("time").textContent = `${stamp(now)} / ${stamp(total(project))}`;
  if (follow && (x > box.scrollLeft + box.clientWidth - 40 || x < box.scrollLeft)) box.scrollLeft = x - 80;
}
function drawSide() {
  const found = selected && find(selected), box = $("side");
  if (!found) return box.replaceChildren(el("p", { className: "soft" }, t("nothing")));
  const { item, track } = found;
  let fresh = true; // one step of undo for one movement of a slider
  const set = (key, value) => { if (fresh) { stop(); remember(); fresh = false; } item[key] = value; drawTimeline(); drawButtons(); show(); };
  const slider = (label, key, min, max, step, format) => { const value = el("span", {}, format(item[key])); return el("label", {}, el("span", {}, t(label), value), el("input", { type: "range", min, max, step, value: item[key], ariaLabel: t(label), oninput: (e) => { set(key, Number(e.target.value)); value.textContent = format(item[key]); }, onchange: () => { fresh = true; } })); };
  const choice = (label, key, values) => el("label", {}, el("span", {}, t(label)), el("select", { ariaLabel: t(label), onchange: (e) => { set(key, e.target.value); fresh = true; } }, values.map((v) => el("option", { value: v, selected: v === item[key] }, t(v)))));
  const percent = (v) => `${Math.round(v * 100)}%`;
  if (track === "texts") box.replaceChildren(...[el("h2", {}, t("text")), el("textarea", { id: "words", rows: 3, value: item.text, ariaLabel: t("text"), oninput: (e) => set("text", e.target.value), onchange: () => { fresh = true; } }), slider("size", "size", 0.03, 0.25, 0.005, percent), choice("style", "style", ["outline", "box", "plain"]),
    el("label", {}, el("span", {}, t("color")), el("input", { type: "color", value: item.color, ariaLabel: t("color"), oninput: (e) => set("color", e.target.value), onchange: () => { fresh = true; } })), el("p", { className: "soft" }, t("drag")),
    project.texts.length > 1 ? el("button", { onclick: () => change(() => { const { size, color, style, x, y } = item; for (const other of project.texts) Object.assign(other, { size, color, style, x, y }); }) }, t("allTexts")) : null, el("button", { onclick: () => save(new Blob([writeSubtitles(project.texts)], { type: "text/plain" }), "subtitles.srt") }, t("saveSubtitles"))].filter(Boolean));
  else {
    const m = media.get(item.media);
    box.replaceChildren(...[el("h2", {}, t(track === "clips" ? "clip" : "music")), el("p", { className: "soft", style: "overflow-wrap:anywhere" }, m.name), track === "clips" && m.kind === "video" ? slider("speed", "speed", 0.25, 4, 0.05, (v) => `${v}×`) : null, m.audio ? slider("volume", "volume", 0, 2, 0.05, percent) : null, track === "clips" ? choice("fit", "fit", ["contain", "blur", "cover"]) : null, track === "clips" && m.audio ? el("p", { className: "soft" }, t("pitch")) : null].filter(Boolean));
  }
}

// Mouse and touch on the timeline and in the picture

function drag(event, move, end) {
  event.preventDefault();
  const x = event.clientX, y = event.clientY, moved = (e) => move(e.clientX - x, e.clientY - y, e), up = () => { removeEventListener("pointermove", moved); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); end?.(); };
  addEventListener("pointermove", moved); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}
function grab(event, item, track) {
  if (event.button) return;
  const box = event.currentTarget.getBoundingClientRect(), edge = event.clientX - box.left < EDGE ? "start" : box.right - event.clientX < EDGE ? "end" : null, before = { ...item }, pixels = scale, scroll = $("scroll").scrollLeft;
  selected = item.id; stop(); drawSide(); drawButtons();
  for (const node of document.querySelectorAll(".item")) node.classList.toggle("on", node.dataset.id === item.id);
  let started = false, index = null;
  const node = () => document.querySelector(`.item[data-id="${item.id}"]`);
  drag(event, (dx) => {
    if (!started) { if (Math.abs(dx) < 4) return; started = true; remember(); }
    const seconds = (dx + $("scroll").scrollLeft - scroll) / pixels;
    if (edge && track === "texts") { Object.assign(item, before); if (edge === "start") { const by = Math.max(-item.at, Math.min(seconds, item.length - 0.2)); item.at += by; item.length -= by; } else item.length = Math.max(0.2, item.length + seconds); }
    else if (edge) { Object.assign(item, before); trim(item, edge, seconds, media.get(item.media).duration); if (track === "music" && edge === "start") item.at = Math.max(0, before.at + item.start - before.start); }
    else if (track !== "clips") item.at = Math.max(0, before.at + seconds);
    else {
      const x = (event.clientX + dx - $("lanes").getBoundingClientRect().left - 16) / pixels, places = layout(project.clips);
      index = places.findIndex((p) => x < p.at + p.length / 2); if (index < 0) index = places.length;
      const mark = $("mark"), lane = $("clips"); mark.hidden = false; mark.style.cssText = `left:${15 + (places[index]?.at ?? total(project)) * pixels}px;top:${lane.offsetTop}px;height:${lane.offsetHeight}px`;
      node().classList.add("moving"); node().style.transform = `translateX(${dx}px)`;
      return;
    }
    if (edge && track === "clips") { const p = layout(project.clips).find((q) => q.clip === item); now = edge === "start" ? p.at : Math.max(p.at, p.at + p.length - 0.02); }
    drawTimeline(); show();
  }, () => { $("mark").hidden = true; if (index !== null) reorder(project.clips, item.id, index); if (started) refresh(); else { const x = event.clientX - $("lanes").getBoundingClientRect().left - 16; now = Math.min(total(project), Math.max(0, x / scale)); show(); } });
}
$("ruler").onpointerdown = (e) => { const at = (x) => goTo((x - $("lanes").getBoundingClientRect().left - 16) / scale); stop(); at(e.clientX); drag(e, (dx) => at(e.clientX + dx)); };
$("scroll").onpointerdown = (e) => { if (e.target.classList.contains("lane") || e.target === $("lanes")) { selected = null; refresh(); } };
canvas.onpointerdown = (e) => {
  const box = canvas.getBoundingClientRect(), k = canvas.width / box.width, x = (e.clientX - box.left) * k, y = (e.clientY - box.top) * k;
  const item = textsAt(project, now).reverse().find((i) => { const b = drawText(new OffscreenCanvas(canvas.width, canvas.height).getContext("2d"), i, canvas.width, canvas.height); return x > b.x - 12 && x < b.x + b.w + 12 && y > b.y - 8 && y < b.y + b.h + 8; });
  if (!item) return void (playing ? stop() : play());
  selected = item.id; stop(); refresh();
  const from = { x: item.x, y: item.y }; let started = false;
  const snap = (v) => (Math.abs(v - 0.5) < 0.015 ? 0.5 : Math.min(0.98, Math.max(0.02, v)));
  drag(e, (dx, dy) => { if (!started) { remember(); started = true; } item.x = snap(from.x + dx / box.width); item.y = snap(from.y + dy / box.height); show(); }, drawButtons);
};

// Dialogs

function save(blob, name) { const a = el("a", { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); }
function dialog(...content) { $("dialog").replaceChildren(...content); if (!$("dialog").open) $("dialog").showModal(); }
const closeButton = (label = "close") => el("button", { type: "button", onclick: () => $("dialog").close() }, t(label));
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
    await Promise.all(targets.map((c) => media.get(c.media).listening));
    $("dialog").close();
    const sum = { pauses: 0, seconds: 0 };
    change(() => { for (const c of targets) { const r = cutSilence(project, c.id, media.get(c.media).levels, LEVEL_RATE, quietOptions); sum.pauses += r.pauses; sum.seconds += r.seconds; } });
    if (!sum.pauses) { past.pop(); drawButtons(); }
    say(sum.pauses ? `${sum.pauses} ${t("silenceDone")} ${sum.seconds.toFixed(1)} ${t("seconds")}` : t("silenceNone"));
  } }, el("h2", {}, t("silence")), el("p", { className: "soft" }, t("silenceText")), slider("quiet", "quiet", 15, 45, 1, (v) => t(v > 30 ? "quietLow" : "quietHigh")), slider("shortest", "shortest", 0.2, 2, 0.1, seconds), slider("margin", "margin", 0, 0.5, 0.02, seconds), state, el("div", { className: "row" }, closeButton("cancel"), button)));
}
function exportDialog() {
  stop();
  const height = el("select", { ariaLabel: t("quality") }, [[720, "720p"], [1080, "1080p"], [1440, "1440p"], [2160, "4K"]].map(([v, l]) => el("option", { value: v, selected: v === 1080 }, l))), rate = el("select", { ariaLabel: t("rate") }, [24, 25, 30, 60].map((v) => el("option", { value: v, selected: v === 30 }, String(v))));
  dialog(el("form", { onsubmit: (e) => { e.preventDefault(); runExport(Number(height.value), Number(rate.value)); } }, el("h2", {}, t("exportTitle")), el("label", {}, el("span", {}, t("quality")), height), el("label", {}, el("span", {}, t("rate")), rate), el("div", { className: "row" }, closeButton("cancel"), el("button", { className: "main" }, t("start")))));
}
async function runExport(height, rate) {
  const name = (media.get(project.clips[0]?.media)?.name || "video").replace(/\.[^.]+$/, ""), [w, h] = sizeFor(project.ratio, height);
  let writable;
  if (window.showSaveFilePicker && (bitrateFor(w, h, rate) / 8) * total(project) > BIG_FILE) { try { writable = await (await showSaveFilePicker({ suggestedName: `${name}-cut.mp4` })).createWritable(); } catch { return; } }
  const control = new AbortController(), bar = el("progress", { max: 1, value: 0 }), left = el("p", { className: "soft" }, t("working")), started = performance.now(), abort = () => control.abort();
  $("dialog").addEventListener("close", abort);
  dialog(el("div", { className: "body" }, el("h2", {}, t("exportTitle")), bar, left, el("div", { className: "row" }, closeButton("cancel"))));
  const progress = (part) => { bar.value = part; if (part > 0.03) left.textContent = `${Math.round(part * 100)}% · ${stamp(((performance.now() - started) / 1000 / part) * (1 - part), false)} ${t("left")}`; };
  try {
    const result = await exportVideo(structuredClone(project), media, { height, rate, writable, signal: control.signal, progress });
    if (writable) saved = true; else { save(result.blob, `${name}-cut.${result.ending}`); saved = true; }
    dialog(el("div", { className: "body" }, el("h2", {}, t(writable ? "doneFile" : "done")), el("p", { className: "soft" }, `${result.width}×${result.height}, ${rate} fps, ${((performance.now() - started) / 1000).toFixed(1)} ${t("seconds")}`), result.audio === "opus" && result.ending === "mp4" ? el("p", { className: "soft" }, t("noAudioCodec")) : null, el("div", { className: "row" }, writable ? null : el("button", { onclick: () => save(result.blob, `${name}-cut.${result.ending}`) }, t("again")), closeButton())));
  } catch (error) {
    if (control.signal.aborted) return;
    report(error); dialog(el("div", { className: "body" }, el("h2", {}, t("failed")), el("p", {}, error.message === "encoder" ? t("noEncoder") : error.message), el("div", { className: "row" }, closeButton())));
  } finally { $("dialog").removeEventListener("close", abort); }
}

// Start

function labels() {
  document.documentElement.lang = code();
  for (const id of ["add", "export", "split", "remove", "silence", "text", "subtitles", "undo", "redo"]) $(id).textContent = t(id);
  $("subtitles").title = t("openSubtitles"); $("zoom-label").textContent = t("zoom"); $("zoom").ariaLabel = t("zoom"); $("language").textContent = other(); $("preview").ariaLabel = t("play");
  $("empty").children[0].textContent = t("drop"); $("empty").children[1].textContent = "VideoEncoder" in window ? t("dropText") : t("noWebCodecs"); $("empty").children[2].textContent = t("add");
  $("ratios").replaceChildren(...Object.keys(RATIOS).map((r) => el("button", { ariaPressed: String(r === project.ratio), onclick: () => change(() => { project.ratio = r; }) }, r)));
}


const choose = (accept) => { $("file").accept = accept; $("file").click(); }, every = $("file").accept;
$("add").onclick = $("empty").children[2].onclick = () => choose(every); $("subtitles").onclick = () => choose(".srt,.vtt");
$("file").onchange = async () => { const files = [...$("file").files]; $("file").value = ""; await addFiles(files); };
$("play").onclick = () => (playing ? stop() : play()); $("split").onclick = splitHere; $("remove").onclick = removeSelected; $("text").onclick = addText; $("silence").onclick = silenceDialog; $("export").onclick = exportDialog;
$("undo").onclick = () => travel(past, future); $("redo").onclick = () => travel(future, past); $("language").onclick = () => { switchLanguage(); refresh(); drawFiles(); };
$("zoom").oninput = (e) => { zoom = Number(e.target.value); drawTimeline(); $("scroll").scrollLeft = 16 + now * scale - $("scroll").clientWidth / 2; };
$("scroll").addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); $("zoom").value = zoom = Math.min(100, Math.max(0, zoom - e.deltaY / 6)); $("zoom").oninput({ target: $("zoom") }); }, { passive: false });
addEventListener("keydown", (e) => {
  if (e.target.matches("input:not([type=range]), textarea, select") || $("dialog").open) return;
  const command = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), press = { " ": () => (playing ? stop() : play()), s: splitHere, delete: removeSelected, backspace: removeSelected, arrowleft: () => goTo(now - (e.shiftKey ? 1 : 1 / 30)), arrowright: () => goTo(now + (e.shiftKey ? 1 : 1 / 30)), home: () => goTo(0), end: () => goTo(total(project)) };
  if (command && key === "z") { e.preventDefault(); travel(...(e.shiftKey ? [future, past] : [past, future])); } else if (!command && press[key] && !(key === " " && e.target.matches("button"))) { e.preventDefault(); if (total(project)) press[key](); }
});
for (const name of ["dragenter", "dragover"]) addEventListener(name, (e) => { e.preventDefault(); document.body.classList.add("over"); });
for (const name of ["dragleave", "drop"]) addEventListener(name, (e) => { e.preventDefault(); if (name === "drop" || !e.relatedTarget) document.body.classList.remove("over"); });
addEventListener("drop", (e) => addFiles([...e.dataTransfer.files]));
addEventListener("beforeunload", (e) => { if (!saved && total(project)) e.preventDefault(); });
new ResizeObserver(() => drawTimeline()).observe($("scroll"));
refresh();
