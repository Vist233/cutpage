// Draws one moment of the edit. The preview and the export use the same function, so they look the same.
import { picturesAt, strength, lengthOf, moved } from "./project.js";

// Draws a picture with its look (zoom, turn, mirror, colours) around the middle (x, y) of a box of w x h.
function drawPicture(context, picture, look, x, y, w, h, cover) {
  const { width: sw, height: sh } = picture, [tw, th] = look.turn % 180 ? [sh, sw] : [sw, sh], scale = (cover ? Math.max : Math.min)(w / tw, h / th) * look.zoom;
  context.save();
  if (look.bright !== 1 || look.contrast !== 1 || look.color !== 1) context.filter = `brightness(${look.bright}) contrast(${look.contrast}) saturate(${look.color})`;
  context.imageSmoothingQuality = "high";
  context.translate(x, y); context.scale(look.mirror ? -1 : 1, 1); context.rotate((look.turn * Math.PI) / 180);
  context.drawImage(picture, (-sw * scale) / 2, (-sh * scale) / 2, sw * scale, sh * scale);
  context.restore();
}
let tiny;
// A soft copy of the picture behind it: made very small, then stretched.
function blurred(context, picture, look, w, h) {
  tiny ??= new OffscreenCanvas(24, 24);
  drawPicture(tiny.getContext("2d"), picture, { ...look, zoom: 1 }, 12, 12, 24, 24, true);
  context.imageSmoothingEnabled = true; context.imageSmoothingQuality = "high"; context.drawImage(tiny, 0, 0, w, h);
  context.fillStyle = "#0005"; context.fillRect(0, 0, w, h);
}
// The place of a picture that lies on top, in pixels.
export function overlayBox(item, picture, w, h) {
  const wide = item.size * w, tall = (wide * (item.turn % 180 ? picture.width / picture.height : picture.height / picture.width));
  return { x: item.x * w - wide / 2, y: item.y * h - tall / 2, w: wide, h: tall };
}

export const FONT = 'system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
const FONTS = { sans: FONT, serif: '"Songti SC", "Noto Serif CJK SC", Georgia, "Times New Roman", serif', mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' };
function wrap(context, text, width) {
  return text.split("\n").flatMap((line) => {
    const out = [];
    let now = "";
    for (const word of line.match(/[⺀-鿿가-힯＀-￯]|[^\s⺀-鿿가-힯＀-￯]+\s*|\s+/g) || [""]) {
      if (now && context.measureText(now + word.trimEnd()).width > width) { out.push(now.trimEnd()); now = word.trimStart(); } else now += word;
    }
    return [...out, now.trimEnd()];
  });
}
// Returns the box of the text, so that it can be grabbed in the preview.
export function drawText(context, item, w, h) {
  const size = item.size * Math.min(w, h), step = size * 1.28, family = FONTS[item.font] || FONT, weight = item.weight || 700;
  context.font = `${weight} ${size}px ${family}`; context.textAlign = "center"; context.textBaseline = "middle"; context.lineJoin = "round";
  if ("letterSpacing" in context) context.letterSpacing = item.spacing ? `${item.spacing}em` : "0px";
  const lines = wrap(context, item.text, w * 0.9), wide = Math.max(...lines.map((l) => context.measureText(l).width)), x = item.x * w, top = item.y * h - (step * lines.length) / 2;
  if (item.style === "box") { context.fillStyle = "#000b"; context.beginPath(); context.roundRect(x - wide / 2 - size * 0.4, top - size * 0.12, wide + size * 0.8, step * lines.length + size * 0.24, size * 0.25); context.fill(); }
  lines.forEach((line, i) => {
    const y = top + step * (i + 0.5);
    if (item.style === "outline") { context.strokeStyle = "#000"; context.lineWidth = size * 0.17; context.strokeText(line, x, y); }
    context.fillStyle = item.color; context.fillText(line, x, y);
  });
  if ("letterSpacing" in context) context.letterSpacing = "0px";
  return { x: x - wide / 2, y: top, w: wide, h: step * lines.length };
}
export const textsAt = (project, time) => project.texts.filter((x) => time >= x.at && time < x.at + x.length && x.text.trim());

let layer, tinyArea;
function drawMain(context, picture, item, w, h) {
  if (item.fit === "blur") blurred(context, picture, item, w, h);
  drawPicture(context, picture, item, item.x * w, item.y * h, w, h, item.fit === "cover");
  for (const area of item.hide || []) hideArea(context, area, w, h);
}
// Makes an area unreadable: only the average colours of a few large squares are left.
const SQUARES = 7;
function hideArea(context, area, w, h) {
  const x = Math.round(area.x * w), y = Math.round(area.y * h), wide = Math.max(2, Math.round(area.w * w)), tall = Math.max(2, Math.round(area.h * h)), long = Math.max(wide, tall), nx = Math.max(1, Math.round((SQUARES * wide) / long)), ny = Math.max(1, Math.round((SQUARES * tall) / long));
  tinyArea ??= new OffscreenCanvas(SQUARES, SQUARES);
  const { data } = context.getImageData(x, y, wide, tall), small = tinyArea.getContext("2d"), sums = new Float64Array(nx * ny * 4);
  for (let j = 0; j < tall; j++) for (let i = 0; i < wide; i++) { const k = (Math.floor((j * ny) / tall) * nx + Math.floor((i * nx) / wide)) * 4, p = (j * wide + i) * 4; sums[k] += data[p]; sums[k + 1] += data[p + 1]; sums[k + 2] += data[p + 2]; sums[k + 3]++; }
  const out = small.createImageData(nx, ny); for (let k = 0; k < sums.length; k += 4) { for (let c = 0; c < 3; c++) out.data[k + c] = sums[k + c] / (sums[k + 3] || 1); out.data[k + 3] = 255; }
  small.putImageData(out, 0, 0); context.imageSmoothingEnabled = false; context.drawImage(tinyArea, 0, 0, nx, ny, x, y, wide, tall); context.imageSmoothingEnabled = true;
}

// `reader(item)` gives the FrameReader of a clip or a picture on top.
export function drawMoment(context, project, time, reader) {
  const { width: w, height: h } = context.canvas;
  context.fillStyle = "#000"; context.fillRect(0, 0, w, h);
  for (const { item: still, at, main, under } of picturesAt(project, time)) {
    const item = main ? moved(still, (time - at) / lengthOf(still)) : still;
    const picture = reader(item)?.picture(), seen = under ? 1 : strength(item, at, time);
    if (!picture) continue;
    if (main && item.melt && !under && time - at < item.melt) { // appears over the clip before
      layer ??= new OffscreenCanvas(1, 1); if (layer.width !== w || layer.height !== h) { layer.width = w; layer.height = h; }
      const c = layer.getContext("2d"); c.fillStyle = "#000"; c.fillRect(0, 0, w, h); drawMain(c, picture, item, w, h);
      context.globalAlpha = (time - at) / item.melt; context.drawImage(layer, 0, 0); context.globalAlpha = 1;
    } else if (main) {
      drawMain(context, picture, item, w, h);
      if (seen < 1) { context.fillStyle = `rgb(0 0 0 / ${1 - seen})`; context.fillRect(0, 0, w, h); }
    } else {
      const box = overlayBox(item, picture, w, h);
      context.globalAlpha = seen; drawPicture(context, picture, item, item.x * w, item.y * h, box.w, box.h, false); context.globalAlpha = 1;
    }
  }
  for (const item of textsAt(project, time)) { const f = Math.min(item.fade || 0, item.length / 2); context.globalAlpha = f ? Math.min(1, (time - item.at) / f, (item.at + item.length - time) / f) : 1; drawText(context, item, w, h); context.globalAlpha = 1; }
}
