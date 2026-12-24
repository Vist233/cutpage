// Draws one moment of the edit. The preview and the export use the same function, so they look the same.
import { picturesAt, strength } from "./project.js";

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
  const size = item.size * Math.min(w, h), step = size * 1.28;
  context.font = `700 ${size}px ${FONT}`; context.textAlign = "center"; context.textBaseline = "middle"; context.lineJoin = "round";
  const lines = wrap(context, item.text, w * 0.9), wide = Math.max(...lines.map((l) => context.measureText(l).width)), x = item.x * w, top = item.y * h - (step * lines.length) / 2;
  if (item.style === "box") { context.fillStyle = "#000b"; context.beginPath(); context.roundRect(x - wide / 2 - size * 0.4, top - size * 0.12, wide + size * 0.8, step * lines.length + size * 0.24, size * 0.25); context.fill(); }
  lines.forEach((line, i) => {
    const y = top + step * (i + 0.5);
    if (item.style === "outline") { context.strokeStyle = "#000"; context.lineWidth = size * 0.17; context.strokeText(line, x, y); }
    context.fillStyle = item.color; context.fillText(line, x, y);
  });
  return { x: x - wide / 2, y: top, w: wide, h: step * lines.length };
}
export const textsAt = (project, time) => project.texts.filter((x) => time >= x.at && time < x.at + x.length && x.text.trim());

// `reader(item)` gives the FrameReader of a clip or a picture on top.
export function drawMoment(context, project, time, reader) {
  const { width: w, height: h } = context.canvas;
  context.fillStyle = "#000"; context.fillRect(0, 0, w, h);
  for (const { item, at, main } of picturesAt(project, time)) {
    const picture = reader(item)?.picture(), seen = strength(item, at, time);
    if (!picture) continue;
    if (main) {
      if (item.fit === "blur") blurred(context, picture, item, w, h);
      drawPicture(context, picture, item, item.x * w, item.y * h, w, h, item.fit === "cover");
      if (seen < 1) { context.fillStyle = `rgb(0 0 0 / ${1 - seen})`; context.fillRect(0, 0, w, h); }
    } else {
      const box = overlayBox(item, picture, w, h);
      context.globalAlpha = seen; drawPicture(context, picture, item, item.x * w, item.y * h, box.w, box.h, false); context.globalAlpha = 1;
    }
  }
  for (const item of textsAt(project, time)) drawText(context, item, w, h);
}
