// Several agents at once: files are opened without touching the timeline, and a pointer stays until its step is done.
import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { visit, newContext, start, file } from "./harness.mjs";

const as = (page, who, name, input) => page.evaluate(([w, n, i]) => window.cutpage.run(n, i, { as: w }).catch((e) => ({ error: e.message })), [who, name, input]);
const bring = async (page, ...names) => { const done = await page.evaluate(() => Number(document.querySelector("#bring").dataset.done ?? 0)); await page.setInputFiles("#bring", names.map(file)); await page.waitForFunction((n) => Number(document.querySelector("#bring").dataset.done ?? 0) > n, done); return page.evaluate(() => JSON.parse(document.querySelector("#bring").dataset.problems)); };
const edit = async (page) => { const p = await as(page, "", "get_project"); return { clips: p.clips.length, music: p.music.length, overlays: p.overlays.length, texts: p.texts.length, files: p.files.length }; };

test("files that an agent opens are not on the timeline, and nothing is taken back", async () => {
  const { page, errors } = await visit(await newContext()); assert.deepEqual(await bring(page, "tall.$", "rgb.$", "white.png", "tone.wav"), []);
  assert.deepEqual(await edit(page), { clips: 0, music: 0, overlays: 0, texts: 0, files: 4 }); assert.ok(await page.locator("#undo").isDisabled(), "opening a file is no step of the edit"); assert.equal((await as(page, "", "get_project")).ratio, "9:16", "the first picture gives the shape");
  assert.deepEqual(await bring(page, "rgb.$"), []); assert.equal((await edit(page)).files, 5, "the same file once more");
  await as(page, "Mia", "add", { file: "white.png", track: "clips" }); await bring(page, "halves.png"); assert.deepEqual(await edit(page), { clips: 1, music: 0, overlays: 0, texts: 0, files: 6 }); assert.deepEqual(errors, []);
});

test("a shape that an agent chose survives the opening of files", async () => {
  const { page } = await visit(await newContext()); await as(page, "Ada", "set_shape", { ratio: "1:1" }); await bring(page, "rgb.$"); assert.equal((await as(page, "", "get_project")).ratio, "1:1");
});

test("the page of the person shows files an agent has opened", async () => {
  const { page, errors } = await visit(await newContext()); await bring(page, "tall.$"); assert.ok(await page.locator("#empty").isHidden()); assert.ok(await page.locator(".file").isVisible()); assert.ok(await page.locator("#text").isEnabled()); assert.equal((await page.locator("#ratios [aria-pressed=true]").innerText()).trim(), "9:16"); assert.deepEqual(errors, []);
});

test("broken files and subtitles are named, the others are opened", async () => {
  writeFileSync(file("broken.mp4"), "no video"); writeFileSync(file("words.srt"), "1\n00:00:00,000 --> 00:00:01,000\nHello\n");
  const { page } = await visit(await newContext()), problems = await bring(page, "broken.mp4", "words.srt", "white.png");
  assert.deepEqual(problems.map((p) => p.split(":")[0]), ["broken.mp4", "words.srt"]); assert.match(problems[1], /add_subtitles/); assert.deepEqual(await edit(page), { clips: 0, music: 0, overlays: 0, texts: 0, files: 1 });
});

test("a person who adds files still gets them on the timeline", async () => {
  const { page, errors } = await start("rgb.$", "tone.wav"); assert.deepEqual(await edit(page), { clips: 1, music: 1, overlays: 0, texts: 0, files: 2 }); assert.deepEqual(errors, []);
});

const pointer = (page, who) => page.evaluate((name) => { const p = [...document.querySelectorAll(".pointer")].find((x) => x.textContent.startsWith(name)); return Boolean(p && !p.hidden); }, who);
// Makes the timeline of the step visible: when a pointer is shown and hidden, and when each step ends.
const HIDE = 6000;
test("a pointer stays while its step waits for others, and goes 6 seconds after the end", { timeout: 120_000 }, async () => {
  const { page, errors } = await start("rgb.$");
  // Reading a picture takes long here, so that the wait is longer than the time after which a pointer goes, on every computer.
  await page.evaluate(() => { const { toDataURL } = HTMLCanvasElement.prototype; window.slow = 2300; HTMLCanvasElement.prototype.toDataURL = function (...a) { const until = performance.now() + window.slow; while (performance.now() < until); return toDataURL.apply(this, a); }; });
  const seen = page.evaluate(async (hide) => {
    const began = performance.now(), log = [], ended = {}, gone = {}, wasThere = {}, bar = document.querySelector("#agent"), names = ["Ada", "Leo", "Mia", "Tom", "Eva"];
    const timer = setInterval(() => { for (const name of names) { const p = [...document.querySelectorAll(".pointer")].find((x) => x.textContent.startsWith(name)), there = Boolean(p && !p.hidden); if (there) wasThere[name] = true; if (wasThere[name] && !there && gone[name] === undefined) gone[name] = performance.now() - began; } log.push([performance.now() - began, bar.hidden, bar.textContent]); }, 50);
    const step = (who, name, input) => window.cutpage.run(name, input, { as: who }).then(() => { ended[who] = performance.now() - began; });
    await Promise.all([...names.slice(0, 4).map((who) => step(who, "look", { count: 30 })), new Promise((r) => setTimeout(r, 100)).then(() => step("Eva", "look", { count: 4 }))]);
    const all = names.filter((n) => gone[n] === undefined).length; await new Promise((r) => setTimeout(r, hide + 1500)); clearInterval(timer);
    return { ended, gone, all, barEarly: log.filter(([t, hidden]) => hidden && t > 700 && t < Math.max(...Object.values(ended))).length, barLast: bar.hidden };
  }, HIDE);
  const { ended, gone, barEarly, barLast } = await seen; console.log(`# ended ${JSON.stringify(ended)} gone ${JSON.stringify(gone)}`);
  assert.ok(ended.Eva > 8000, `the wait was only ${ended.Eva} ms`);
  for (const who of Object.keys(ended)) { assert.ok(gone[who] !== undefined, `${who} never goes`); const stayed = gone[who] - ended[who], late = ended[who] < ended.Eva - 100 ? 5600 : 900; assert.ok(stayed > HIDE - 100 && stayed < HIDE + late, `${who} stayed ${stayed} ms`); } // the slow pictures of the others also hold up the clock
  assert.equal(barEarly, 0, "the line that says who works went too early"); assert.ok(barLast); assert.deepEqual(errors, []);
});

test("steps of one agent in a row keep one pointer; a wrong call or a stop does not leave it standing", { timeout: 60_000 }, async () => {
  const { page, errors } = await start("rgb.$"); const work = page.evaluate(() => Promise.all([1, 2, 3, 4, 5].map((time) => window.cutpage.run("split", { time }, { as: "Mia" }))));
  let away = 0; const end = work.then(() => true); await page.locator(".pointer").waitFor(); while (!(await Promise.race([end, new Promise((r) => setTimeout(r, 60, false))]))) if (!(await pointer(page, "Mia"))) away++;
  assert.equal(away, 0); assert.equal(await page.locator("#clips .item").count(), 6); assert.match((await as(page, "Mia", "split", { time: "x" })).error, /number/); assert.match((await as(page, "Mia", "split", { time: 0 })).error, /nothing to cut/);
  await page.waitForTimeout(4000); assert.ok(await pointer(page, "Mia")); await page.waitForTimeout(3200); assert.ok(!(await pointer(page, "Mia"))); assert.ok(await page.locator("#agent").isHidden());
  // Two kinds of work of the same agent at once: they follow each other, and the end of the first does not take the pointer from the second.
  await page.evaluate(() => { window.two = Promise.all([window.cutpage.run("find_scenes", { file: window.cutpage && document.querySelector(".file b").textContent }, { as: "Leo" }), window.cutpage.run("look", { count: 4 }, { as: "Leo" })]); }); await page.evaluate(() => window.two); assert.ok(await pointer(page, "Leo"));
  const stopped = as(page, "Leo", "split", { time: 0.5 }); await page.locator("#agent button").click(); assert.match((await stopped).error, /stopped you/); assert.ok(!(await pointer(page, "Leo"))); await page.waitForTimeout(6300); assert.ok(await page.locator("#agent").isVisible(), "the way to go on stays"); await page.locator("#agent button").click(); assert.ok(await page.locator("#agent").isHidden()); assert.deepEqual(errors, []);
});

test("after stop and go on, the pointers of the steps that still run or wait come back", { timeout: 60_000 }, async () => {
  const { page, errors } = await start("rgb.$"); await page.evaluate(() => { window.gate = new Promise((r) => { window.go = r; }); });
  await page.evaluate(() => { const { startRendering } = OfflineAudioContext.prototype; OfflineAudioContext.prototype.startRendering = async function () { await window.gate; return startRendering.call(this); }; window.work = Promise.all([window.cutpage.run("check", {}, { as: "Mia" }), window.cutpage.run("check", {}, { as: "Leo" })]); });
  await page.waitForTimeout(2500); assert.deepEqual([await pointer(page, "Mia"), await pointer(page, "Leo")], [true, true]);
  await page.locator("#agent button").click(); assert.deepEqual([await pointer(page, "Mia"), await pointer(page, "Leo")], [false, false]); await page.locator("#agent button").click(); assert.deepEqual([await pointer(page, "Mia"), await pointer(page, "Leo")], [true, true]); assert.ok(await page.locator("#agent").isVisible());
  await page.evaluate(() => { window.go(); return window.work; }); await page.waitForTimeout(5000); assert.ok(await pointer(page, "Leo")); await page.waitForTimeout(1800); assert.ok(!(await pointer(page, "Leo"))); assert.ok(await page.locator("#agent").isHidden()); assert.deepEqual(errors, []);
});

test("restrained pointer: ripple & highlight on edit, calm resting after 1.6s, hides at 6s", { timeout: 30_000 }, async () => {
  const { page, errors } = await start("rgb.$");
  const { clips } = await as(page, "", "get_project");
  await as(page, "Mia", "change", { id: clips[0].id, speed: 1.2 });
  const active = await page.evaluate(() => {
    const p = [...document.querySelectorAll(".pointer")].find((x) => x.textContent.startsWith("Mia"));
    return { hidden: p?.hidden, text: p?.querySelector("b")?.textContent, hasRipple: Boolean(p?.querySelector(".ripple")), resting: p?.classList.contains("resting"), targeted: Boolean(document.querySelector(".item.targeted")) };
  });
  assert.equal(active.hidden, false);
  assert.equal(active.hasRipple, true);
  assert.equal(active.resting, false);
  assert.equal(active.targeted, true);
  assert.match(active.text, /^Mia · /);
  await page.waitForTimeout(2000);
  const calm = await page.evaluate(() => {
    const p = [...document.querySelectorAll(".pointer")].find((x) => x.textContent.startsWith("Mia"));
    return { hidden: p?.hidden, resting: p?.classList.contains("resting"), text: p?.querySelector("b")?.textContent };
  });
  assert.equal(calm.hidden, false);
  assert.equal(calm.resting, true);
  assert.equal(calm.text, "Mia");
  await page.waitForTimeout(4500);
  assert.equal(await pointer(page, "Mia"), false);
  assert.deepEqual(errors, []);
});
