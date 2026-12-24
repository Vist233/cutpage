// What a clip looks and sounds like, measured in the exported file.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { start, seek, length, exported, color, rgb, loudness, near, slide, pressSide, boxOf } from "./harness.mjs";

const drag = async (page, selector, by, from = 0.5) => { const b = await boxOf(page, selector), x = b.x + b.width * from, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + by, y, { steps: 5 }); await page.mouse.up(); };

test("a picture on top: moved in time, resized, seen only while it lasts", async () => {
  const { page, errors } = await start("rgb.$", "white.png");
  await pressSide(page, "Lay over the others"); assert.equal(await length(page), 6);
  assert.equal(await page.locator("#clips .item").count(), 1); assert.equal(await page.locator("#overlays .item").count(), 1);
  const clip = await boxOf(page, "#clips .item"), over = await boxOf(page, "#overlays .item");
  await drag(page, "#overlays .item", clip.x - over.x + clip.width / 6);
  await slide(page, "Size", 0.2);
  const out = await exported(page, "top"), x = "iw*0.76", y = "ih*0.24";
  assert.deepEqual([color(out.path, 0.5, x, y), color(out.path, 1.5, x, y), color(out.path, 3, x, y), color(out.path, 5.6, x, y)], ["red", "white", "white", "blue"]);
  assert.equal(color(out.path, 1.5), "red"); assert.equal(color(out.path, 1.5, "iw*0.9", y), "red"); near(out.duration, 6, 0.12); assert.deepEqual(errors, []);
});

test("a video on top is heard, can be dragged in the picture, and goes back into the row", async () => {
  const { page, errors } = await start("mute.$", "rgb.$");
  await pressSide(page, "Lay over the others"); assert.equal(await length(page), 2);
  const clip = await boxOf(page, "#clips .item"), over = await boxOf(page, "#overlays .item"); await drag(page, "#overlays .item", clip.x - over.x);
  await seek(page, 1); await page.waitForTimeout(500);
  const box = await boxOf(page, "#preview"), at = (a, b) => [box.x + box.width * a, box.y + box.height * b];
  await page.mouse.move(...at(0.76, 0.24)); await page.mouse.down(); await page.mouse.move(...at(0.24, 0.76), { steps: 5 }); await page.mouse.up();
  const out = await exported(page, "topvideo"); assert.equal(color(out.path, 1, "iw*0.24", "ih*0.76"), "red"); assert.equal(color(out.path, 1, "iw*0.76", "ih*0.24"), "yellow"); near(loudness(out.path, 0.5, 1).pitch, 440, 5);
  await page.locator("dialog").getByRole("button", { name: "Close" }).click();
  await pressSide(page, "Back into the row"); assert.equal(await length(page), 8); assert.equal(await page.locator("#overlays").isVisible(), false); assert.deepEqual(errors, []);
});

test("fading in and out, picture and sound", async () => {
  const { page, errors } = await start("rgb.$"); await page.locator("#clips .item").click();
  await slide(page, "Fade in", 2); await slide(page, "Fade out", 2);
  const out = await exported(page, "fade");
  near(rgb(out.path, 0.05)[0], 6, 14); near(rgb(out.path, 1)[0], 127, 14); assert.equal(color(out.path, 2.5), "green"); near(rgb(out.path, 5)[2], 127, 16);
  near(loudness(out.path, 0.95, 0.1).level, 0.1415, 0.02); near(loudness(out.path, 1.9, 0.08).level, 0.283, 0.03); near(loudness(out.path, 4.95, 0.1).level, 0.1415, 0.02); assert.deepEqual(errors, []);
});

test("mirror, turn and zoom", async () => {
  const { page, errors } = await start("halves.png"), sides = (o) => [color(o.path, 1, "iw*0.4"), color(o.path, 1, "iw*0.6")], close = () => page.locator("dialog").getByRole("button", { name: "Close" }).click();
  assert.deepEqual(sides(await exported(page, "plain")), ["red", "blue"]); await close();
  await pressSide(page, "Mirror"); assert.deepEqual(sides(await exported(page, "mirror")), ["blue", "red"]); await close();
  await pressSide(page, "Mirror"); await pressSide(page, "Turn 90"); let out = await exported(page, "turn"); assert.deepEqual([color(out.path, 1, "iw/2", "ih*0.3"), color(out.path, 1, "iw/2", "ih*0.7")], ["red", "blue"]); await close();
  for (let i = 0; i < 3; i++) await pressSide(page, "Turn 90"); await slide(page, "Zoom in", 2); await slide(page, "Left – right", 0.9); out = await exported(page, "zoom"); assert.equal(color(out.path, 1, "iw*0.8"), "red"); assert.deepEqual(errors, []);
});

test("colours", async () => {
  const { page, errors } = await start("rgb.$"); await page.locator("#clips .item").click();
  await slide(page, "Saturation", 0); let out = await exported(page, "grey"); const [r, g, b] = rgb(out.path, 1); near(r, g, 6); near(g, b, 6); assert.ok(r > 30 && r < 110, `${r}`);
  await page.locator("dialog").getByRole("button", { name: "Close" }).click(); await slide(page, "Saturation", 1); await slide(page, "Brightness", 0); out = await exported(page, "dark"); assert.equal(color(out.path, 1), "black"); assert.deepEqual(errors, []);
});

test("the picture at the playhead is saved as PNG", async () => {
  const { page, errors } = await start("rgb.$"); await seek(page, 3); await page.click("#export"); await page.locator("dialog").getByLabel("Size").selectOption("1080");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Save this picture/ }).click()]), path = await download.path();
  assert.match(download.suggestedFilename(), /^rgb-0m0(2\.9|3\.\d)s\.png$/); const bytes = readFileSync(path); assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1920, 1080]);
  const copy = join(tmpdir(), `cutpage-still-${process.pid}.png`); writeFileSync(copy, bytes); assert.equal(color(copy, 0), "green"); assert.deepEqual(errors, []);
});

test("sound alone becomes a black video, with fades", async () => {
  const { page, errors } = await start("tone.wav"); await slide(page, "Fade in", 4); assert.equal(await length(page), 20);
  const out = await exported(page, "sound"); assert.equal(color(out.path, 10), "black"); near(loudness(out.path, 10, 2).pitch, 1000, 6); near(loudness(out.path, 1.95, 0.1).level / loudness(out.path, 10, 1).level, 0.5, 0.06); near(out.duration, 20, 0.15); assert.deepEqual(errors, []);
});

test("1080p with 60 frames a second", async () => {
  const { page } = await start("mute.$"), out = await exported(page, "big", "1080", "60"); assert.deepEqual([out.video.width, out.video.height], [1920, 1080]); near(out.frames, 120, 3); near(out.duration, 2, 0.1); assert.equal(out.audio, undefined);
});
