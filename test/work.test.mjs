// Working with the page: keeping the edit, recording, keys, many cuts, things that go wrong.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { visit, newContext, add, start, seek, length, exported, color, near, slide, loudness, boxOf } from "./harness.mjs";

const settled = (page) => page.waitForTimeout(1500), items = (page, lane) => page.locator(`#${lane} .item`).count();

test("the edit is back after a reload, and can be exported", async () => {
  const { page, errors } = await start("rgb.$", "tone.wav");
  await page.locator("#clips .item").click(); await seek(page, 2); await page.keyboard.press("s"); await page.locator("#clips .item").first().click(); await page.keyboard.press("Delete"); await page.click("#text"); await page.getByLabel("Text").fill("kept"); await settled(page);
  await page.reload(); await page.getByText("Your last edit is back.").waitFor();
  assert.deepEqual([await items(page, "clips"), await items(page, "music"), await items(page, "texts"), await page.locator(".file").count()], [1, 1, 1, 2]); near(await length(page), 4, 0.11); assert.match(await page.locator("#texts .item").innerText(), /kept/);
  const out = await exported(page, "restored"); assert.deepEqual([color(out.path, 1), color(out.path, 3)], ["green", "blue"]); near(loudness(out.path, 0.5, 1).pitch, 1000, 6);
  await page.locator("dialog").getByRole("button", { name: "Close" }).click(); await add(page, "white.png"); assert.equal(await length(page), 8); assert.deepEqual(errors, []);
});

test("New removes everything, also after a reload", async () => {
  const { page, errors } = await start("rgb.$"); await settled(page); await page.click("#fresh"); await page.locator("dialog .main").click();
  await page.locator("#empty h1").waitFor(); assert.equal(await page.locator(".file").count(), 0); await settled(page); await page.reload(); await settled(page);
  assert.equal(await page.locator(".file").count(), 0); assert.ok(await page.locator("#empty").isVisible()); await add(page, "white.png"); assert.equal(await length(page), 4); assert.deepEqual(errors, []);
});

test("a second tab does not overwrite the first", async () => {
  const context = await newContext(), first = await visit(context); await add(first.page, "rgb.$"); await settled(first.page);
  const second = await visit(context); await second.page.getByText("open in another tab").waitFor(); await add(second.page, "white.png"); await settled(second.page); await second.page.close();
  await first.page.reload(); await first.page.getByText("Your last edit is back.").waitFor(); assert.equal(await length(first.page), 6);
});

test("editing works when the browser refuses to store anything", async () => {
  const context = await newContext(); await context.addInitScript(() => { IDBFactory.prototype.open = () => { throw new DOMException("denied", "SecurityError"); }; });
  const { page } = await visit(context); await page.getByText("This browser cannot keep the edit").waitFor(); await add(page, "rgb.$"); const out = await exported(page, "unkept"); near(out.duration, 6, 0.12);
});

test("a voice is recorded and laid where the playhead was", async () => {
  const { page, errors } = await start("rgb.$"); await seek(page, 2); await page.click("#record"); await page.locator("#record", { hasText: "Stop recording" }).waitFor(); await page.waitForTimeout(2500); await page.click("#record");
  await page.locator("#music .item").waitFor(); assert.equal(await page.locator("#record").innerText(), "Record voice"); assert.equal(await page.locator("#play").innerText(), "Play");
  const [clip, voice] = [await boxOf(page, "#clips .item"), await boxOf(page, "#music .item")], second = clip.width / 6; near((voice.x - clip.x) / second, 2, 0.1); assert.ok(voice.width / second > 1.2, `${voice.width / second} s`); assert.deepEqual(errors, []);
});

test("no microphone: said, and nothing changes", async () => {
  const context = await newContext(); await context.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError")); });
  const { page } = await visit(context); await add(page, "rgb.$"); await page.click("#record"); await page.getByText("No microphone, or it is not allowed.").waitFor(); assert.equal(await page.locator("#record").innerText(), "Record voice"); assert.equal(await items(page, "music"), 0);
});

test("copy and trim, each undone in one step", async () => {
  const { page, errors } = await start("rgb.$"); await page.keyboard.press("d"); assert.equal(await length(page), 12); await page.click("#undo"); assert.equal(await length(page), 6);
  const box = await boxOf(page, "#clips .item"); await page.mouse.move(box.x + box.width - 3, box.y + 30); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2, box.y + 30, { steps: 8 }); await page.mouse.up();
  near(await length(page), 3, 0.12); await page.click("#undo"); assert.equal(await length(page), 6); await page.click("#redo"); near(await length(page), 3, 0.12); assert.deepEqual(errors, []);
});

test("keys move the playhead, but not while writing a text", async () => {
  const { page, errors } = await start("rgb.$"), time = async () => (await page.locator("#time").innerText()).split(" /")[0];
  await page.keyboard.press("End"); assert.equal(await time(), "0:06.0"); await page.keyboard.press("Shift+ArrowLeft"); assert.equal(await time(), "0:05.0"); await page.keyboard.press("Home"); assert.equal(await time(), "0:00.0");
  await seek(page, 3); await page.click("#text"); await page.getByLabel("Text").fill(""); await page.keyboard.type("sd s"); assert.equal(await items(page, "clips"), 1); assert.match(await page.locator("#texts .item").innerText(), /sd s/); assert.deepEqual(errors, []);
});

test("a cancelled export leaves everything usable", async () => {
  const { page, errors } = await start("rgb.$"); let downloads = 0; page.on("download", () => downloads++);
  await page.click("#export"); await page.locator("dialog").getByLabel("Size").selectOption("2160"); await page.locator("dialog button.main").click(); await page.locator("progress").waitFor(); await page.getByRole("button", { name: "Cancel" }).click(); await page.waitForTimeout(800); assert.equal(downloads, 0);
  const out = await exported(page, "second"); near(out.duration, 6, 0.12); assert.deepEqual(errors, []);
});

test("fifty cuts, every second piece removed", async () => {
  const { page, errors } = await start("rgb.$"); await page.keyboard.press("Home");
  for (let i = 0; i < 49; i++) { for (let k = 0; k < 3; k++) await page.keyboard.press("ArrowRight"); await page.keyboard.press("s"); } assert.equal(await items(page, "clips"), 50);
  for (let i = 1; i <= 25; i++) { await page.evaluate((n) => { const e = document.querySelectorAll("#clips .item")[n], b = e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent("pointerdown", { clientX: b.left + b.width / 2, clientY: b.top + 5, bubbles: true })); dispatchEvent(new PointerEvent("pointerup")); }, i); await page.keyboard.press("Delete"); }
  assert.equal(await items(page, "clips"), 25); const all = await length(page), out = await exported(page, "many"); near(out.duration, all, 0.15); assert.equal(color(out.path, 0.5), "red"); assert.equal(color(out.path, all - 0.3), "blue"); assert.deepEqual(errors, []);
});

test("a video without sound: no pauses to look for, export without a sound track", async () => {
  const { page, errors } = await start("mute.$"); await page.click("#silence"); await page.locator("dialog button.main").click(); await page.getByText("There is no sound to look at.").waitFor(); await page.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await page.locator("#side").getByLabel("Volume", { exact: true }).count(), 0); const out = await exported(page, "mute"); assert.equal(out.audio, undefined); assert.deepEqual(errors, []);
});

// On the deployed page Cloudflare counts visits: small messages to its own address, never as large as a file.
const counter = (r) => process.env.ADDRESS && /(^|\.)cloudflareinsights\.com$|^cutpage\./.test(new URL(r.url()).hostname) && (r.postDataBuffer()?.length ?? 0) < 20_000;

test("nothing is sent anywhere", async () => {
  const { page, context } = await visit(await newContext()), sent = []; context.on("request", (r) => { if (/^(https?|wss?):/.test(r.url()) && !counter(r)) sent.push(r.url()); });
  await add(page, "rgb.$"); await slide(page, "Volume", 0.5); await exported(page, "private"); assert.deepEqual(sent, []);
});

test("the picture stays inside its area in every shape and window", async () => {
  const { page } = await start("rgb.$"); await page.evaluate(() => window.cutpage.watch(false));
  for (const size of [{ width: 1352, height: 753 }, { width: 1000, height: 560 }, { width: 1900, height: 1000 }]) for (const ratio of ["16:9", "9:16", "1:1", "4:5"]) {
    await page.setViewportSize(size); await page.evaluate((r) => window.cutpage.run("set_shape", { ratio: r }), ratio); const c = await boxOf(page, "#preview"), s = await boxOf(page, "#stage"), what = `${size.width} ${ratio}`;
    assert.ok(c.y >= s.y && c.y + c.height <= s.y + s.height + 0.5 && c.x >= s.x && c.x + c.width <= s.x + s.width + 0.5, `${what}: ${JSON.stringify([c, s])}`); const [w, h] = ratio.split(":"); near(c.width / c.height, w / h, 0.02);
  }
});
test("no button of the toolbar covers another one, at any width, in both languages, also with wider letters", async () => {
  const { page } = await start("rgb.$"), covered = [];
  for (const [language, letters] of [["en", "0"], ["zh", "0"], ["en", "0.6px"], ["zh", "0.6px"]]) { // each computer has other fonts
    await page.evaluate((space) => { document.querySelector("#tools").style.letterSpacing = space; for (const b of document.querySelectorAll("#tools button")) b.style.letterSpacing = space; }, letters);
    for (let width = 910; width <= 1930; width += 15) {
      await page.setViewportSize({ width, height: 860 });
      covered.push(...await page.evaluate(([w, l]) => {
        const all = [...document.querySelectorAll("#tools button, #time, #zoom")].map((x) => [x.id, x.getBoundingClientRect()]).filter(([, b]) => b.width > 1).sort(([, a], [, b]) => a.left - b.left);
        if (all.at(-1)[1].right > innerWidth) return [`${l} ${w}: ${all.at(-1)[0]} is outside`]; return all.slice(1).flatMap(([id, b], i) => (b.left < all[i][1].right - 0.5 ? [`${l} ${w}: ${id} on ${all[i][0]}`] : []));
      }, [width, `${language} ${letters}`]));
    }
    await page.setViewportSize({ width: 1280, height: 860 }); await page.click("#language");
  }
  assert.deepEqual(covered, []);
});
test("every step of an AI has a name for the person, in both languages", async () => {
  const { page } = await start("rgb.$"), names = await page.evaluate(() => window.cutpage.tools.map((x) => x.name)), text = readFileSync("src/text.js", "utf8"), agent = readFileSync("src/agent.js", "utf8");
  for (const name of names) if (name !== "export" && !agent.includes(`name: "${name}", read: true`)) assert.match(text, new RegExp(`\\b${name}: \\["[^"]+", "[^"]+"\\]`), name);
});
