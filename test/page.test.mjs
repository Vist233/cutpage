import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { kind, start, seek, length, exported, color, loudness, near } from "./harness.mjs";

test("split, delete, export: the right pictures and sound at the right time", async () => {
  const { page, errors } = await start("rgb.$");
  assert.equal(await length(page), 6);
  await seek(page, 2); await page.keyboard.press("s"); await seek(page, 4); await page.keyboard.press("s");
  assert.equal(await page.locator("#clips .item").count(), 3);
  const [head, third] = await page.evaluate(() => [document.querySelector("#head"), document.querySelector("#clips").lastElementChild].map((n) => n.getBoundingClientRect().left)); near(head + 1, third, 1.5);
  await page.locator("#clips .item").nth(1).click(); await page.keyboard.press("Delete");
  near(await length(page), 4, 0.11);
  const out = await exported(page, "cut");
  assert.deepEqual([out.video.width, out.video.height, out.video.codec_name], [1280, 720, kind === "firefox" ? out.video.codec_name : "h264"]);
  near(out.frames, 120, 3); near(out.duration, 4, 0.12);
  assert.deepEqual([0.3, 1.7, 2.3, 3.7].map((t) => color(out.path, t)), ["red", "red", "blue", "blue"]);
  for (const from of [0.4, 2.3]) { const sound = loudness(out.path, from, 1.4); near(sound.level, 0.283, 0.02); near(sound.pitch, 440, 4); }
  near(loudness(out.path, 1.95, 0.1).level, 0.283, 0.04); // no hole at the seam
  await page.locator("dialog").getByRole("button", { name: "Close" }).click();
  await page.click("#undo"); near(await length(page), 6, 0.11); await page.click("#redo"); near(await length(page), 4, 0.11);
  assert.deepEqual(errors, []);
});

test("silences are found and cut", async () => {
  const { page, errors } = await start("rgb.$");
  await page.click("#silence"); await page.locator("dialog button.main").click();
  await page.getByText(/^1 pauses cut, shorter by 1\.[78] s$/).waitFor();
  near(await length(page), 4.25, 0.15); assert.equal(await page.locator("#clips .item").count(), 2);
  assert.deepEqual(errors, []);
});

test("speed, order, music, picture, portrait, text", async () => {
  const { page, errors } = await start("rgb.$", "tall.$", "white.png", "tone.wav");
  assert.equal(await length(page), 13);
  await page.locator("#clips .item").first().click();
  await page.getByLabel("Speed").evaluate((e) => { e.value = 2; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")); });
  await page.getByLabel("Volume").evaluate((e) => { e.value = 0; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")); });
  assert.equal(await length(page), 10);
  const boxes = await page.evaluate(() => [...document.querySelectorAll("#clips .item")].map((i) => { const b = i.getBoundingClientRect(); return [b.left, b.right, b.top + 30]; })); // in one step: a redraw would replace the items
  await page.mouse.move((boxes[1][0] + boxes[1][1]) / 2, boxes[1][2]); await page.mouse.down(); await page.mouse.move(boxes[0][0] + 12, boxes[0][2], { steps: 6 }); await page.mouse.up();
  await page.locator("#clips .item").first().click(); await page.getByLabel("Fit").selectOption("cover");
  await seek(page, 7); await page.click("#text"); assert.doesNotMatch(await page.locator("#side").innerText(), /null|undefined/); await page.getByLabel("Text").fill("██████"); await page.getByLabel("Style").selectOption("plain"); await page.locator("#side input[type=color]").evaluate((e) => { e.value = "#0000ff"; e.dispatchEvent(new Event("input")); });
  const out = await exported(page, "mix");
  assert.deepEqual([0.5, 3.4, 4.5, 5.5, 6.5].map((t) => color(out.path, t)), ["yellow", "red", "green", "blue", "white"]);
  assert.equal(color(out.path, 0.5, "10"), "yellow"); assert.equal(color(out.path, 6.5, "10"), "black");
  assert.equal(color(out.path, 8, "iw/2", "ih*0.85"), "blue"); assert.equal(color(out.path, 6.5, "iw/2", "ih*0.85"), "white");
  near(out.duration, 10, 0.12); const sound = loudness(out.path, 1, 8); near(sound.pitch, 1000, 6); near(sound.level, 0.0354, 0.006);
  assert.deepEqual(errors, []);
});

test("playing moves the picture and stops at the end", async () => {
  const { page, errors } = await start("rgb.$");
  const middle = () => page.evaluate(() => [...document.querySelector("#preview").getContext("2d").getImageData(400, 200, 1, 1).data].map((v) => (v > 170 ? 1 : 0)).slice(0, 3).join(""));
  await page.waitForFunction(() => document.querySelector("#preview").getContext("2d").getImageData(400, 200, 1, 1).data[0] > 170);
  await seek(page, 3); await page.waitForFunction(() => document.querySelector("#preview").getContext("2d").getImageData(400, 200, 1, 1).data[1] > 170);
  await page.keyboard.press("Space"); await page.locator("#play", { hasText: "Pause" }).waitFor();
  await page.locator("#play", { hasText: "Play" }).waitFor(); await page.waitForTimeout(300);
  assert.equal(await middle(), "001"); assert.match(await page.locator("#time").innerText(), /^0:06\.0/);
  assert.deepEqual(errors, []);
});

test("subtitles, other shapes, bad files, Chinese", async () => {
  const { page } = await start("rgb.$");
  await page.setInputFiles("#file", { name: "a.srt", mimeType: "text/plain", buffer: Buffer.from("1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\n你好\n") });
  await page.waitForFunction(() => document.querySelectorAll("#texts .item").length === 2);
  await page.locator("#texts .item").first().click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save as .srt" }).click()]);
  assert.match(readFileSync(await download.path(), "utf8"), /00:00:03,000 --> 00:00:04,000\n你好/);
  await page.getByRole("button", { name: "9:16" }).click();
  assert.deepEqual(await page.evaluate(() => [document.querySelector("#preview").width, document.querySelector("#preview").height]), [540, 960]);
  await page.setInputFiles("#file", { name: "bad.mp4", mimeType: "video/mp4", buffer: Buffer.from("this is no video") });
  await page.getByText("bad.mp4 cannot be opened").waitFor();
  await page.click("#language"); assert.equal(await page.locator("#export").innerText(), "导出");
});

test("three themes: dark remembers which light theme to return to", async () => {
  const { page, errors } = await start("rgb.$");
  const cur = () => page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(await cur(), "paper");
  await page.click("#themes .swatch.warm"); assert.equal(await cur(), "warm");
  await page.click("#themes .dark-toggle"); assert.equal(await cur(), "dark");
  await page.click("#themes .dark-toggle"); assert.equal(await cur(), "warm");
  await page.click("#themes .swatch.paper"); assert.equal(await cur(), "paper");
  await page.click("#themes .dark-toggle"); assert.equal(await cur(), "dark");
  await page.click("#themes .dark-toggle"); assert.equal(await cur(), "paper");
  await page.click("#themes .swatch.warm"); await page.click("#themes .dark-toggle");
  await page.reload(); await page.waitForFunction(() => window.cutpage);
  assert.equal(await cur(), "dark");
  await page.click("#themes .dark-toggle"); assert.equal(await cur(), "warm");
  assert.deepEqual(errors, []);
});
