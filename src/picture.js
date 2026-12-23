// Draws one moment of the edit. The preview and the export use the same function, so they look the same.
import { clipAt } from "./project.js";

function place(source, sw, sh, w, h, cover) {
  const scale = cover ? Math.max(w / sw, h / sh) : Math.min(w / sw, h / sh);
  return [source, (w - sw * scale) / 2, (h - sh * scale) / 2, sw * scale, sh * scale];
}
let tiny;
// A soft copy of the picture behind it: made very small, then stretched.
function blurred(context, picture, sw, sh, w, h) {
  tiny ??= new OffscreenCanvas(24, 24);
  const t = tiny.getContext("2d");
  t.imageSmoothingQuality = "high"; t.drawImage(...place(picture, sw, sh, 24, 24, true));
  context.imageSmoothingEnabled = true; context.imageSmoothingQuality = "high"; context.drawImage(tiny, 0, 0, w, h);
  context.fillStyle = "#0005"; context.fillRect(0, 0, w, h);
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

// `reader(clip)` gives the FrameReader of a clip.
export function drawMoment(context, project, time, reader) {
  const { width: w, height: h } = context.canvas, found = clipAt(project.clips, time);
  context.fillStyle = "#000"; context.fillRect(0, 0, w, h);
  const picture = found && reader(found.clip)?.picture();
  if (picture) {
    if (found.clip.fit === "blur") blurred(context, picture, picture.width, picture.height, w, h);
    context.imageSmoothingQuality = "high"; context.drawImage(...place(picture, picture.width, picture.height, w, h, found.clip.fit === "cover"));
  }
  for (const item of textsAt(project, time)) drawText(context, item, w, h);
}
