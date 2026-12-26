// Agents at work, and a person who edits, plays, types and scrolls at the same time: nobody takes anything away from anybody.
import test from "node:test";
import assert from "node:assert/strict";
import { visit, newContext, add, start, seek, near, boxOf, pressSide, file, kind } from "./harness.mjs";

const as = (page, who, name, input) => page.evaluate(([w, n, i]) => window.cutpage.run(n, i, { as: w }).catch((e) => ({ error: e.message })), [who, name, input]);
const edit = (page) => as(page, "", "get_project");
// `hold` keeps the work of a kind waiting until `free` is called: listening to files, or the mixing in check.
const gated = async (which) => { const context = await newContext(); await context.addInitScript((w) => {
  let open; const gate = new Promise((r) => { open = r; }); window.free = () => open();
  if (w === "mix") { const { startRendering } = OfflineAudioContext.prototype; OfflineAudioContext.prototype.startRendering = async function () { await gate; return startRendering.call(this); }; } else { const { flush } = AudioDecoder.prototype; AudioDecoder.prototype.flush = async function () { await gate; return flush.call(this); }; }
}, which); return visit(context); };
const view = (page) => page.evaluate(() => ({ playing: document.querySelector("#play").textContent, chosen: document.querySelector(".item.on")?.dataset.id ?? null, left: Math.round(document.querySelector("#scroll").scrollLeft), dialog: document.querySelector("#dialog").open, unfolded: document.querySelectorAll("#side details[open]").length, time: document.querySelector("#time").textContent.split(" /")[0] }));

test("looking and checking hold up nobody's changes", async () => {
  const { page, errors } = await gated("mix"); await add(page, "rgb.$"); await page.evaluate(() => { window.cutpage.watch(false); window.checking = window.cutpage.run("check", {}, { as: "Mia" }); });
  const quick = await Promise.race([as(page, "Leo", "split", { time: 3 }), page.waitForTimeout(4000)]); assert.ok(quick?.rightPart, "the split waited for the check"); await page.evaluate(() => { window.free(); return window.checking; }); assert.equal((await edit(page)).clips.length, 2); assert.deepEqual(errors, []);
});

test("agents change the edit while the person watches it: playback, choice, scrolling and folds stay", async () => {
  const { page, errors } = await start("rgb.$", "tall.$"); await page.locator("#clips .item").first().click({ position: { x: 30, y: 30 } }); await page.locator("#zoom").evaluate((e) => { e.value = 60; e.dispatchEvent(new Event("input", { bubbles: true })); }); await page.evaluate(() => { document.querySelector("#scroll").scrollLeft = 20; }); await seek(page, 0.5).catch(() => {}); await page.locator("#play").click(); await page.waitForTimeout(400);
  const before = await view(page), seen = []; const watch = setInterval(async () => { try { seen.push(await view(page)); } catch { /* the page is gone */ } }, 120);
  await as(page, "Mia", "add_text", { text: "one", at: 6.5, length: 1 }); const { clips } = await edit(page); await as(page, "Leo", "split", { time: 8 }); await as(page, "Ada", "change", { id: clips[1].id, speed: 1.5 }); await as(page, "Tom", "add", { file: file("rgb.$").split("/").pop(), track: "clips" });
  await page.waitForTimeout(1000); clearInterval(watch); const last = await view(page);
  for (const v of [...seen, last]) assert.deepEqual([v.playing, v.chosen, v.dialog, v.unfolded], [before.playing, before.chosen, false, before.unfolded], JSON.stringify(v));
  assert.ok(seen.length > 5 && Number(last.time.split(":")[1]) > Number(before.time.split(":")[1])); await page.locator("#play").click(); assert.equal((await edit(page)).clips.length, 4); assert.deepEqual(errors, []);
});

test("a pointer to something outside the visible part does not scroll, and pointers to one thing stand apart", async () => {
  const { page, errors } = await start("rgb.$", "tall.$"); await page.locator("#zoom").evaluate((e) => { e.value = 80; e.dispatchEvent(new Event("input", { bubbles: true })); }); await page.evaluate(() => { document.querySelector("#scroll").scrollLeft = 0; });
  const { clips } = await edit(page); await as(page, "Mia", "change", { id: clips[1].id, fadeIn: 0.5 }); assert.equal((await view(page)).left, 0); const p = await boxOf(page, ".pointer:not([hidden])"), box = await boxOf(page, "#scroll"); assert.ok(p.x >= box.x && p.x <= box.x + box.width && p.y > box.y, JSON.stringify([p, box]));
  await Promise.all(["Ada", "Leo", "Tom", "Eva"].map((w) => as(page, w, "look", { count: 2 }))); await page.waitForTimeout(500);
  const tops = await page.evaluate(() => [...document.querySelectorAll(".pointer")].filter((x) => /Ada|Leo|Tom|Eva/.test(x.textContent)).map((x) => Math.round(x.querySelector("b").getBoundingClientRect().top)).sort((a, b) => a - b)); assert.equal(tops.length, 4); for (let i = 1; i < 4; i++) assert.ok(tops[i] - tops[i - 1] >= 20, tops.join()); assert.deepEqual(errors, []);
});

test("what the person pulls stays in their hand; the agent's change comes after it, and both count", async () => {
  const { page, errors } = await start("rgb.$", "white.png"); await page.evaluate(() => window.cutpage.watch(false)); const box = await boxOf(page, "#clips .item:first-child");
  await page.mouse.move(box.x + box.width - 3, box.y + 30); await page.mouse.down(); await page.mouse.move(box.x + box.width - 60, box.y + 30, { steps: 4 });
  let done = false; const work = as(page, "Mia", "add_text", { text: "later", at: 0, length: 1 }).then((r) => { done = true; return r; }); await page.waitForTimeout(900); assert.equal(done, false, "the change came under the hand of the person"); await page.mouse.move(box.x + box.width / 2, box.y + 30, { steps: 4 }); await page.mouse.up();
  assert.equal((await work).error, undefined); const p = await edit(page); near(p.clips[0].length, 3, 0.25); assert.equal(p.texts.length, 1); assert.deepEqual(errors, []);
});

test("who types keeps the field, the cursor and every letter", async () => {
  const { page, errors } = await start("rgb.$"); await page.evaluate(() => window.cutpage.watch(false)); await page.locator("#clips .item").click(); const note = page.locator('#side [data-key="note"]'); await note.click(); await page.keyboard.type("softer "); await page.keyboard.press("Home"); await page.keyboard.type("much ");
  await as(page, "Mia", "add_text", { text: "x", at: 0, length: 1 }); assert.deepEqual(await page.evaluate(() => [document.activeElement.dataset.key, document.activeElement.selectionStart]), ["note", 5]);
  const typing = page.keyboard.type("and a little earlier, ", { delay: 60 }); await Promise.all([typing, as(page, "Leo", "split", { time: 4 }), as(page, "Ada", "set_shape", { ratio: "1:1" })]); assert.equal(await note.inputValue(), "much and a little earlier, softer "); assert.equal((await edit(page)).clips[0].note, "much and a little earlier, softer ");
  await page.locator("#side button").first().click(); await page.click("#note"); await page.keyboard.type("here "); await as(page, "Mia", "add_text", { text: "y", at: 1, length: 1 }); await page.keyboard.type("too"); assert.equal((await edit(page)).notes[0].text, "here too"); assert.deepEqual(errors, []);
});

test("what the person does during a slow step of an agent is theirs: kept, and not in the list of the AI", async () => {
  const { page, errors } = await gated("listen"); await add(page, "rgb.$"); await page.evaluate(() => window.cutpage.watch(false)); await as(page, "Leo", "split", { time: 5 }); await page.locator("#clips .item").nth(1).click(); await pressSide(page, /^(Leave as it is|Keep as is)$/); assert.ok((await edit(page)).clips[1].keep);
  await page.evaluate(() => { window.slow = window.cutpage.run("cut_silences", { margin: 0 }, { as: "Mia" }).catch((e) => ({ error: e.message })); }); await page.waitForTimeout(300);
  await page.locator("#clips .item").nth(1).click(); await page.click("#remove"); await page.keyboard.press("Escape"); await page.evaluate(() => window.free()); const cut = await page.evaluate(() => window.slow); assert.equal(cut.error, undefined, cut.error); assert.equal(cut.pauses, 1);
  const p = await edit(page); assert.ok(!p.clips.some((c) => c.keep), "the removed clip came back"); near(p.length, 3, 0.15); assert.deepEqual(errors, []);
});

test("cut_silences also works when the edit is replaced while it listens", async () => {
  const { page } = await gated("listen"); await add(page, "rgb.$"); await page.evaluate(() => { window.cutpage.watch(false); window.slow = window.cutpage.run("cut_silences", { margin: 0 }, { as: "Mia" }); }); await page.waitForTimeout(200); await page.click("#split"); await page.click("#undo"); await page.click("#redo").catch(() => {}); await page.evaluate(() => window.free()); assert.equal((await page.evaluate(() => window.slow)).pauses, 1);
});

test("showing a moment is a request: not while the person works or watches, and not two agents at once", async () => {
  const { page, errors } = await start("rgb.$"); await page.evaluate(() => window.cutpage.watch(false)); const time = async () => (await edit(page)).playhead;
  const one = await as(page, "Mia", "go_to", { time: 2 }); assert.equal(one.shown, true); assert.equal(await time(), 2); const two = await as(page, "Leo", "go_to", { time: 5 }); assert.equal(two.shown, false); assert.match(two.why, /Mia/); assert.equal(await time(), 2); await page.waitForTimeout(2600); assert.equal((await as(page, "Leo", "go_to", { time: 5 })).shown, true);
  await page.locator("#clips .item").click(); await page.waitForTimeout(2600); const now = await time(), three = await as(page, "Mia", "go_to", { time: 1 }); assert.deepEqual([three.shown, await time()], [false, now]); assert.match(three.why, /person/); assert.equal((await as(page, "Mia", "play")).playing, false);
  await page.click("#play"); assert.equal((await as(page, "Mia", "play", { on: false })).playing, true, "an agent does not stop what the person plays"); await page.click("#play"); assert.deepEqual(errors, []);
});

test("an agent exports without a dialog in the person's way; the export is the edit as it was, and the person can stop it", { timeout: 90_000 }, async () => {
  const { page, errors } = await start("rgb.$"); await page.evaluate(() => window.cutpage.watch(false)); const coming = page.waitForEvent("download"), going = as(page, "Mia", "export", { height: 720 }); await page.waitForTimeout(200); assert.equal((await view(page)).dialog, false);
  const changed = await as(page, "Leo", "cut_out", { ranges: [[0, 4]] }); near(changed.length, 2, 0.05); assert.match((await as(page, "Leo", "export", { height: 720 })).error ?? "", /running/); assert.equal((await going).error, undefined); await (await coming).path(); assert.equal((await view(page)).dialog, false);
  await page.evaluate(() => window.cutpage.watch(true)); await as(page, "Leo", "add", { file: file("rgb.$").split("/").pop(), track: "clips" }); const second = as(page, "Mia", "export", { height: 2160, rate: 60 }); await page.waitForTimeout(1500); await page.locator("#agent button").click(); assert.match((await second).error, /stopped|cancelled/); assert.deepEqual(errors, []);
});

test("five agents at work for a while, and a person who plays, writes and cuts: the page stays calm and every change arrives", { timeout: 150_000 }, async () => {
  const { page, errors } = await start("rgb.$", "tall.$", "tone.wav"); await add(page, "white.png"); const name = file("rgb.$").split("/").pop();
  const agents = page.evaluate(async (video) => {
    const run = (who, tool, input) => window.cutpage.run(tool, input, { as: who }), problems = []; let texts = 0, clips = 0, music = 0;
    const work = { Ada: async (i) => { await run("Ada", "look", { count: 9 }); await run("Ada", "add_text", { text: `t${i}`, at: i, length: 0.6 }); texts++; }, Leo: async () => { await run("Leo", "add", { file: video, track: "clips", start: 0, end: 1 }); clips++; }, Mia: async () => { await run("Mia", "check"); await run("Mia", "go_to", { time: Math.random() * 8 }); }, Tom: async (i) => { await run("Tom", "add", { file: video, track: "music", at: i, start: 0, end: 1 }); music++; await run("Tom", "listen"); }, Eva: async (i) => { const { clips: c } = await run("Eva", "get_project"); await run("Eva", "change", { id: c[0].id, bright: 1 + (i % 3) / 10 }); await run("Eva", "look", { times: [1, 5] }); } };
    await Promise.all(Object.values(work).map(async (step) => { for (let i = 0; i < 6; i++) try { await step(i); } catch (e) { problems.push(e.message); } })); return { problems, texts, clips, music };
  }, name);
  await page.locator("#music .item").first().click(); const chosen = (await view(page)).chosen, note = page.locator('#side [data-key="note"]'); let steals = 0;
  for (let i = 0; i < 4; i++) { await note.click(); await page.keyboard.press("Control+End"); await page.keyboard.type(`word${i} `, { delay: 40 }); await page.click("#play"); for (let k = 0; k < 6; k++) { await page.waitForTimeout(200); const v = await view(page); if (v.chosen !== chosen || v.dialog || v.left !== 0 || !/Pause/.test(v.playing)) steals++; } await page.click("#play"); }
  const done = await agents, p = await edit(page); assert.deepEqual(done.problems, []); assert.equal(steals, 0); assert.equal(p.texts.length, done.texts); assert.equal(p.clips.length, 3 + done.clips); assert.equal(p.music.length, 1 + done.music); assert.equal(p.music[0].note, "word0 word1 word2 word3 "); assert.deepEqual(errors, []);
});

const quiet = async (...names) => { const opened = await start(...names); await opened.page.evaluate(() => window.cutpage.watch(false)); return opened; };
const compose = async (page, text) => (await page.context().newCDPSession(page)).send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });

test("half a Chinese word in a field that is left does not hold up the agents", { skip: kind === "firefox" && "only Chromium lets a test compose" }, async () => {
  const { page } = await quiet("rgb.$", "white.png"); await page.locator("#clips .item").first().click(); await page.locator('#side [data-key="note"]').click(); await compose(page, "ni"); await page.waitForTimeout(1500);
  let done = false; const work = as(page, "Mia", "add_text", { text: "x", at: 0, length: 1 }).then((r) => { done = true; return r; }); await page.waitForTimeout(700); assert.equal(done, false, "the change came into the word"); await page.locator("#clips .item").nth(1).click(); assert.equal((await Promise.race([work, page.waitForTimeout(6000)]))?.error, undefined); assert.ok(done, "the agent waits for ever");
});

test("who cuts while watching cuts what they see, although the edit has changed", async () => {
  const { page, errors } = await quiet("rgb.$"); await page.click("#play"); await page.waitForTimeout(700); await as(page, "Mia", "cut_out", { ranges: [[0, 0.4]] }); await page.waitForFunction(() => Number(document.querySelector("#time").textContent.split(" /")[0].split(":")[1]) >= 2.4);
  const seen = await page.evaluate(() => { const time = document.querySelector("#time").textContent; document.querySelector("#split").click(); return Number(time.split(" /")[0].split(":")[1]); }), { clips } = await edit(page), id = clips[1].id; assert.equal(clips.length, 2); const start2 = (await as(page, "", "get_project")).clips.find((c) => c.id === id).start; near(start2, seen, 0.25); assert.deepEqual(errors, []);
});

test("an agent's refused change leaves the person's hands on the real edit, and their redo", async () => {
  const { page, errors } = await quiet("rgb.$"); await page.click("#split").catch(() => {}); await page.locator("#clips .item").first().click(); await page.keyboard.press("d"); await page.click("#undo"); assert.ok(await page.locator("#redo").isEnabled()); await page.locator("#clips .item").first().click();
  const { clips } = await edit(page); assert.match((await as(page, "Mia", "change", { id: clips[0].id, start: 4, end: 4 })).error, /end must be later/); assert.ok(await page.locator("#redo").isEnabled(), "the redo is gone"); await page.locator('#side [data-key="note"]').click(); await page.keyboard.type("softer"); assert.equal((await edit(page)).clips[0].note, "softer"); assert.deepEqual(errors, []);
});

test("what the person has chosen stays chosen however long they think; what the page chose by itself makes room for the list of the AI", { timeout: 60_000 }, async () => {
  const { page } = await quiet("rgb.$", "white.png"); await as(page, "Mia", "add_text", { text: "a", at: 0, length: 1 }); assert.ok(await page.locator("#steps").isVisible());
  await page.locator("#clips .item").first().click(); const { chosen } = await view(page); await page.waitForTimeout(11_000); await as(page, "Mia", "add_text", { text: "b", at: 1, length: 1 }); assert.equal((await view(page)).chosen, chosen); assert.equal(await page.locator("#side .count").innerText(), "2");
});

test("a long pull is work, too: nothing is shown or played meanwhile; play keeps the pause between agents", { timeout: 60_000 }, async () => {
  const { page } = await quiet("rgb.$", "white.png"); const box = await boxOf(page, "#ruler"); await page.mouse.move(box.x + 300, box.y + 10); await page.mouse.down(); await page.waitForTimeout(10_500); const one = await as(page, "Mia", "go_to", { time: 1 }); assert.equal(one.shown, false); assert.equal((await as(page, "Mia", "play")).playing, false); await page.mouse.up(); await page.waitForTimeout(10_300);
  assert.equal((await as(page, "Mia", "go_to", { time: 1 })).shown, true); const two = await as(page, "Leo", "play"); assert.equal(two.playing, false); assert.match(two.why, /Mia/);
});

test("the seconds of 'only between' keep what is typed", async () => {
  const { page, errors } = await quiet("rgb.$", "tone.wav"); await page.locator("#music .item").click(); await pressSide(page, "Only between"); const to = page.locator('#side input[type=number]').nth(1); await to.fill("9"); await page.waitForTimeout(1400); await as(page, "Mia", "add_text", { text: "a", at: 0, length: 1 }); assert.equal(await to.inputValue(), "9"); assert.deepEqual((await edit(page)).music[0].between[1], 9); assert.equal(await page.evaluate(() => document.activeElement.type), "number"); assert.deepEqual(errors, []);
});

test("an open list stays open", async () => {
  const { page } = await quiet("rgb.$"); await page.locator("#clips .item").click(); const fit = page.locator('#side select[data-key="fit"]'); await fit.evaluate((e) => { e.focus(); e.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); dispatchEvent(new PointerEvent("pointerup")); }); await page.waitForTimeout(6000); let done = false; const work = as(page, "Mia", "add_text", { text: "a", at: 0, length: 1 }).then(() => { done = true; }); await page.waitForTimeout(700); assert.equal(done, false); await fit.selectOption("cover"); await work; assert.equal((await edit(page)).clips[0].fit, "cover");
});

test("browsers are told that export writes a file", async () => {
  const context = await newContext(); await context.addInitScript(() => { window.taken = []; Object.defineProperty(window, "toolManager", { value: { registerTool: async (tool) => { window.taken.push(tool); } }, configurable: true }); }); const { page } = await visit(context);
  assert.deepEqual(await page.evaluate(() => ["export", "look", "split"].map((n) => window.taken.find((x) => x.name === n).naturalLanguageProperties.annotations.effectHint)), ["modifies", "none", "modifies"]);
});

test("wrong seconds in 'only between' are put right, not left standing", async () => {
  const { page, errors } = await quiet("rgb.$", "tone.wav"); await page.locator("#music .item").click(); await pressSide(page, "Only between"); const field = (i) => page.locator("#side input[type=number]").nth(i), between = async () => (await edit(page)).music[0].between;
  for (const [i, typed] of [[0, "99"], [0, "-3"], [1, ""]]) { await field(i).fill(""); await field(i).pressSequentially(typed); await field(i).press("Tab"); const now = await between(); assert.ok(now[0] >= 0 && now[1] >= now[0] + 0.09, JSON.stringify(now)); assert.equal(Number(await field(i).inputValue()), now[i], `${typed}: the field shows ${await field(i).inputValue()}, the edit has ${now}`); if (typed === "99") assert.equal(now[0], 0, "the sound begins at 0, so the span does, too"); } assert.deepEqual(errors, []);
});

test("a valid 'only between' that leaves out a part of the item is put right at once, in one step of undo, and Tab goes on to the next field", async () => {
  const { page, errors } = await quiet("rgb.$", "tone.wav"); await page.locator("#music .item").click(); await pressSide(page, "Only between"); const from = page.locator('#side [data-key="between-0"]'), before = (await edit(page)).music[0].between;
  await from.fill("2"); await from.press("Tab"); assert.deepEqual((await edit(page)).music[0].between, before); assert.equal(Number(await from.inputValue()), before[0]); assert.equal(await page.evaluate(() => document.activeElement.dataset.key), "between-1");
  await page.click("#undo"); assert.deepEqual((await edit(page)).music[0].between, before); await page.click("#undo"); assert.equal((await edit(page)).music[0].between, undefined); assert.deepEqual(errors, []);
});

test("arrow keys during playback start from the picture that is seen", async () => {
  const { page, errors } = await quiet("rgb.$"); await page.click("#play"); await as(page, "Mia", "cut_out", { ranges: [[0, 2]] }); await page.waitForFunction(() => Number(document.querySelector("#time").textContent.split(" /")[0].split(":")[1]) >= 3); await page.keyboard.press("Shift+ArrowLeft"); await page.keyboard.press("Space");
  const { playhead } = await edit(page); assert.ok(playhead < 0.9, `at ${playhead}`); await page.keyboard.press("Home"); await page.click("#split").catch(() => {}); assert.deepEqual(errors, []);
});

test("letting go counts as work; a search that finds no pause keeps the redo; Escape closes a list", { timeout: 60_000 }, async () => {
  const { page, errors } = await quiet("white.png", "tone.wav", "rgb.$"); const box = await boxOf(page, "#ruler"); await page.mouse.move(box.x + 300, box.y + 10); await page.mouse.down(); await page.waitForTimeout(10_300); await page.mouse.up(); await page.waitForTimeout(200); assert.equal((await as(page, "Mia", "go_to", { time: 1 })).shown, false);
  await as(page, "Mia", "remove", { ids: [(await edit(page)).clips[1].id] }); await as(page, "Mia", "add", { file: "tone.wav", track: "music", at: 0 }); await page.click("#undo"); assert.ok(await page.locator("#redo").isEnabled()); await as(page, "Mia", "cut_silences"); assert.ok(await page.locator("#redo").isEnabled(), "the redo is gone");
  await page.locator("#clips .item").click(); await page.locator('#side select[data-key="fit"]').evaluate((e) => { e.focus(); e.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); dispatchEvent(new PointerEvent("pointerup")); }); await page.keyboard.press("Escape"); const began = Date.now(); await as(page, "Mia", "add_text", { text: "a", at: 0, length: 1 }); assert.ok(Date.now() - began < 3000, `${Date.now() - began} ms`); assert.deepEqual(errors, []);
});
