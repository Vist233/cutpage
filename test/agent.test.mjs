// An AI at work: only through window.cutpage, and what comes out is measured.
import test from "node:test";
import assert from "node:assert/strict";
import { visit, newContext, add, start, length, exported, color, near, boxOf, file } from "./harness.mjs";

const call = (page, name, input) => page.evaluate(([n, i]) => window.cutpage.run(n, i).catch((e) => ({ error: e.message })), [name, input]);
const fast = (page) => page.evaluate(() => window.cutpage.watch(false));

test("an AI finds out by itself how to work here", async () => {
  const { page, errors } = await visit(await newContext());
  assert.match(await page.locator("body").innerText(), /cutpage\.help\(\)/);
  const [help, tools] = await page.evaluate(() => [window.cutpage.help(), window.cutpage.tools]);
  for (const tool of tools) { assert.ok(help.includes(`## ${tool.name}\n`)); assert.equal(tool.inputSchema.type, "object"); }
  assert.doesNotMatch(help, /undefined|NaN|\[object/); assert.deepEqual((await call(page, "get_project")).clips, []); assert.match((await call(page, "look")).error, /timeline is empty/); assert.deepEqual(errors, []);
});

test("an AI cuts, fades, writes and exports", async () => {
  const { page, errors } = await start("rgb.$"); await fast(page);
  const before = await call(page, "get_project"); near(before.length, 6, 0.03); assert.deepEqual([before.clips.length, before.files[0].kind, before.files[0].sound], [1, "video", true]);
  const cut = await call(page, "cut_out", { ranges: [[2, 3], [5, 5.5], [2.5, 4]] }); near(cut.length, 3.5, 0.03); near(cut.removedSeconds, 2.5, 0.01);
  await call(page, "add_text", { text: "██████", at: 0, length: 1.5, y: 0.8, style: "plain", textColor: "#ffffff" });
  const { clips } = await call(page, "get_project"), changed = await call(page, "change", { id: clips.at(-1).id, fadeOut: 0.4, volume: 0.5 }); assert.deepEqual([changed.item.fadeOut, changed.item.volume], [0.4, 0.5]);
  const [download, done] = await Promise.all([page.waitForEvent("download"), call(page, "export", { height: 720, rate: 30, name: "my film" })]); assert.deepEqual([done.width, done.height], [1280, 720]); assert.equal(download.suggestedFilename(), done.name); assert.match(done.name, /^my film\.(mp4|webm)$/); await download.path();
  assert.match((await call(page, "export", { name: "../x" })).error, /name must look like/); await page.locator("dialog[open]").waitFor({ state: "hidden", timeout: 8000 }); const out = await exported(page, "agent");
  assert.deepEqual([color(out.path, 1), color(out.path, 1, "iw/2", "ih*0.8"), color(out.path, 2.4), color(out.path, 1.8, "iw/2", "ih*0.8")], ["red", "white", "blue", "red"]); near(out.duration, 3.5, 0.12); assert.deepEqual(errors, []);
});

test("an AI sees the pictures and hears the pauses", async () => {
  const { page, errors } = await start("rgb.$"); await fast(page);
  const seen = await call(page, "look", { times: [5, 1, 3] }); assert.deepEqual(seen.times, [1, 3, 5]);
  const colors = await page.evaluate(async (url) => { const i = new Image(); i.src = url; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const p = c.getContext("2d"); p.drawImage(i, 0, 0); return [[0.25, 0.3], [0.75, 0.3], [0.25, 0.8]].map(([x, y]) => [...p.getImageData(i.width * x, i.height * y, 1, 1).data].slice(0, 3).map((v) => (v > 150 ? 1 : 0)).join("")); }, seen.image);
  assert.deepEqual(colors, ["100", "010", "001"]);
  await call(page, "look", { count: 4, show: true }); assert.ok(await page.locator("#sheet").isVisible()); await page.locator("#sheet").click(); assert.equal(await page.locator("#sheet").count(), 0);
  const heard = await call(page, "listen"); assert.equal(heard.pauses.length, 1); near(heard.pauses[0][0], 2, 0.06); near(heard.pauses[0][1], 4, 0.06);
  const cut = await call(page, "cut_silences", { margin: 0 }); assert.equal(cut.pauses, 1); near(cut.length, 4, 0.1); assert.deepEqual(errors, []);
});

test("wrong calls say what to do and change nothing", async () => {
  const { page, errors } = await start("rgb.$"); await fast(page); const before = JSON.stringify(await call(page, "get_project")), { id } = JSON.parse(before).clips[0];
  for (const [name, input, words] of [["fly", {}, /no tool "fly"\. Tools: get_project/], ["split", {}, /time is missing/], ["split", { time: "2" }, /type number/], ["split", { time: 0 }, /nothing to cut/], ["change", { id: "x", speed: 2 }, /no item with the id "x"/], ["change", { id, speed: 99 }, /between 0.25 and 4/], ["change", { id, at: 3 }, /at is not known here; possible: start/],
    ["change", { id, start: 5, end: 2 }, /end must be later/], ["change", { id, sped: 2 }, /sped is not known/], ["add", { file: "no.mp4", track: "clips" }, /no file "no\.mp4"\. Files: rgb/], ["cut_out", { ranges: [[3, 1]] }, /to later than from/], ["add_subtitles", { srt: "hello" }, /No subtitles found/], ["lay_on_top", { id }, /at least one other clip/], ["set_shape", { ratio: "2:1" }, /one of: 16:9/], ["add_text", { text: "a", at: 0, length: 1, textColor: "red" }, /like #ffffff/]])
    assert.match((await call(page, name, input)).error || "no error", words, name);
  assert.equal(JSON.stringify(await call(page, "get_project")), before); assert.ok(await page.locator("#undo").isEnabled()); await call(page, "undo"); assert.equal((await call(page, "get_project")).clips.length, 0, "only the file itself was a step"); assert.deepEqual(errors, []);
});

test("the pointer goes to what is changed, and the person can stop it", async () => {
  const { page, errors } = await start("rgb.$", "white.png"), { clips } = await call(page, "get_project");
  const [, at] = await Promise.all([call(page, "remove", { ids: [clips[1].id] }), (async () => { await page.locator(".pointer").waitFor(); await page.waitForTimeout(470); return [await boxOf(page, ".pointer"), await boxOf(page, "#clips .item:last-child"), await page.locator(".pointer b").innerText()]; })()]);
  assert.ok(at[0].x >= at[1].x && at[0].x <= at[1].x + at[1].width && at[0].y >= at[1].y && at[0].y <= at[1].y + at[1].height, JSON.stringify(at)); assert.equal(at[2], "remove"); assert.equal(await length(page), 6);
  assert.equal(await page.locator("#agent span").innerText(), "AI is editing"); const going = call(page, "split", { time: 3 }); await page.locator("#agent button").click(); assert.match((await going).error, /stopped you/);
  assert.match((await call(page, "split", { time: 3 })).error, /Ask them before you go on/); assert.equal(await page.locator("#clips .item").count(), 1);
  await page.locator("#agent button", { hasText: "Go on" }).click(); assert.ok((await call(page, "split", { time: 3 })).rightPart); assert.equal(await page.locator("#clips .item").count(), 2); assert.deepEqual(errors, []);
});

test("many calls at once run one after the other; person and AI share undo", async () => {
  const { page, errors } = await start("rgb.$"); await fast(page);
  const all = await page.evaluate(() => Promise.all([1, 2, 3, 4, 5].map((time) => window.cutpage.run("split", { time })))); assert.equal(all.length, 5); assert.equal(await page.locator("#clips .item").count(), 6);
  const order = await page.evaluate(async () => { const done = []; await Promise.all([window.cutpage.run("look", { count: 9 }).then(() => done.push("slow")), window.cutpage.run("go_to", { time: 1 }).then(() => done.push("quick"))]); return done; }); assert.deepEqual(order, ["slow", "quick"]);
  await page.click("#undo"); await call(page, "undo", { steps: 2 }); assert.equal(await page.locator("#clips .item").count(), 3); await call(page, "undo", { steps: -3 }); assert.equal(await page.locator("#clips .item").count(), 6); assert.deepEqual(errors, []);
});

test("an AI arranges files, layers, music, subtitles and shape", async () => {
  const { page, errors } = await visit(await newContext()); await page.locator("#file").setInputFiles(["rgb.$", "white.png", "tone.wav"].map(file)); await page.waitForFunction(() => document.querySelectorAll(".file").length === 3); await fast(page);
  let p = await call(page, "get_project"); const [rgb, white] = p.clips; await call(page, "move", { id: white.id, before: rgb.id }); await call(page, "remove", { ids: [p.music[0].id] });
  const logo = await call(page, "add", { file: "white.png", track: "overlays", at: 5, end: 2 }); await call(page, "change", { id: logo.id, size: 0.2, x: 0.5, y: 0.5 }); await call(page, "add", { file: "tone.wav", track: "music", at: 1, start: 2, end: 5 });
  const twin = await call(page, "copy", { id: white.id }); assert.ok(twin.id); await call(page, "remove", { ids: [twin.id] }); await call(page, "add_subtitles", { srt: "1\n00:00:01,000 --> 00:00:02,000\nOne\n\n2\n00:00:03,000 --> 00:00:04,000\nTwo\n" }); await call(page, "set_shape", { ratio: "9:16" }); await call(page, "go_to", { time: 4.5 });
  p = await call(page, "get_project"); near(p.length, 10, 0.03); assert.deepEqual([p.ratio, p.playhead, p.clips.map((c) => c.file), p.overlays[0].at, p.overlays[0].length, p.texts.map((x) => x.text), p.music[0].at, p.music[0].length], ["9:16", 4.5, ["white.png", file("rgb.$").split("/").pop()], 5, 2, ["One", "Two"], 1, 3]);
  const out = await exported(page, "arranged"); assert.deepEqual([out.video.width, out.video.height], [720, 1280]); assert.deepEqual([color(out.path, 0.5), color(out.path, 4.5), color(out.path, 5.6), color(out.path, 9)], ["white", "red", "white", "blue"]); assert.deepEqual(errors, []);
});

test("browsers with WebMCP get the same tools, in the older and the newer form", async () => {
  for (const newer of [false, true]) {
    const context = await newContext(); await context.addInitScript((isNew) => { window.taken = []; const taker = { registerTool: async (tool) => { window.taken.push(tool); } }; if (isNew) Object.defineProperty(window, "toolManager", { value: taker, configurable: true }); else Object.defineProperty(document, "modelContext", { value: taker, configurable: true }); }, newer);
    const { page, errors } = await visit(context); await add(page, "white.png"); await fast(page);
    const [names, own, described, result] = await page.evaluate(async () => [window.taken.map((x) => x.name), window.cutpage.tools.map((x) => x.name), window.taken.every((x) => (x.naturalLanguageProperties || x).description && (x.naturalLanguageProperties || x).inputSchema), await window.taken.find((x) => x.name === "get_project").execute({}, {})]);
    assert.deepEqual(names, own); assert.ok(described); assert.equal(result.length, 4); assert.deepEqual(errors, []);
  }
});

test("a person gets the words for their AI", async () => {
  const { page, errors } = await visit(await newContext()); await add(page, "rgb.$"); await page.click("#ai"); assert.match(await page.locator("dialog textarea").inputValue(), /cutpage\.help\(\)/); await page.locator("dialog").getByRole("button", { name: "Close" }).click(); assert.deepEqual(errors, []);
});

test("several agents: each has a pointer of its own, they move at the same time, and every step arrives", async () => {
  const { page, errors } = await start("rgb.$"), as = (who, name, input) => page.evaluate(([w, n, i]) => window.cutpage.run(n, i, { as: w }).catch((e) => ({ error: e.message })), [who, name, input]);
  const work = Promise.all([as("Mia", "add_text", { text: "one", at: 0, length: 1 }), as("Leo", "split", { time: 3 }), as("Ada", "set_shape", { ratio: "1:1" })]);
  await page.waitForFunction(() => [...document.querySelectorAll(".pointer")].filter((p) => !p.hidden).length === 3); const seen = await page.locator(".pointer").evaluateAll((all) => all.map((p) => [p.innerText, getComputedStyle(p.querySelector("path")).fill]));
  assert.deepEqual(seen.map(([text]) => text.trim()).sort(), ["Ada · set shape", "Leo · split", "Mia · add text"]); assert.equal(new Set(seen.map(([, fill]) => fill)).size, 3); assert.match(await page.locator("#agent span").innerText(), /^3 AIs are editing/);
  for (const result of await work) assert.equal(result.error, undefined); const p = await call(page, "get_project"); assert.deepEqual([p.texts.length, p.clips.length, p.ratio], [1, 2, "1:1"]); assert.match(await page.locator("#steps").innerText(), /Leo/);
  assert.match((await as("Mia", "undo")).error, /Several agents/); await fast(page);
  const many = await page.evaluate(() => Promise.all(["Mia", "Leo", "Ada", "Tom", "Eva"].flatMap((w) => [1, 2, 3, 4].map((n) => window.cutpage.run("add_text", { text: `${w}${n}`, at: n, length: 0.5 }, { as: w }))))); assert.equal(many.length, 20); assert.equal((await call(page, "get_project")).texts.length, 21); assert.deepEqual(errors, []);
});

test("work on a file does not keep another agent waiting", async () => {
  const { page, errors } = await start("rgb.$"); await fast(page);
  const order = await page.evaluate(async () => { const done = []; await Promise.all([window.cutpage.run("wait_for_person", { seconds: 2 }, { as: "Mia" }).then(() => done.push("Mia")), window.cutpage.run("split", { time: 3 }, { as: "Leo" }).then(() => done.push("Leo"))]); return done; }); assert.deepEqual(order, ["Leo", "Mia"]); assert.deepEqual(errors, []);
});

test("the person calls the AI: it waits, gets the wish, and misses nothing between two calls", async () => {
  const { page, errors } = await start("rgb.$"); await fast(page); assert.ok(!(await page.locator("#tell").isVisible()));
  const waits = call(page, "wait_for_person"); await page.locator("#tell").waitFor(); await page.locator("#clips .item").click(); assert.ok(await page.locator("#tell").isVisible(), "also while an item is chosen"); if (!(await page.locator("#wish").count())) await page.locator("#side button").first().click(); await page.fill("#wish", "shorter, please"); await page.click("#tell"); const heard = await waits; assert.equal(await page.locator("#ai").isVisible(), true); assert.deepEqual([heard.said, heard.wish], [true, "shorter, please"]); assert.ok(!(await page.locator("#tell").isVisible()));
  assert.deepEqual(await call(page, "wait_for_person", { seconds: 1 }), { said: false }); assert.ok(await page.locator("#tell").isVisible()); await page.fill("#wish", "now longer"); await page.click("#tell"); assert.ok(!(await page.locator("#tell").isVisible()));
  const later = await call(page, "wait_for_person", { seconds: 1 }); assert.deepEqual([later.said, later.wish], [true, "now longer"]); assert.deepEqual(await call(page, "wait_for_person", { seconds: 1 }), { said: false }); assert.deepEqual(errors, []);
});

test("person and AI talk: it says what it did, the person points at a clip and answers with Enter", async () => {
  const { page, errors } = await start("rgb.$"); await fast(page); await call(page, "split", { time: 3 });
  const waits = call(page, "wait_for_person", { say: "I cut it in two. <b>Right?</b>" }); await page.locator("#said").waitFor(); assert.equal(await page.locator("#said").innerText(), "I cut it in two. <b>Right?</b>");
  await page.locator("#clips .item").nth(1).click(); await page.fill("#reply", "make this slower"); await page.press("#reply", "Enter"); const heard = await waits; assert.deepEqual([heard.said, heard.message, heard.selected], [true, "make this slower", heard.clips[1].id]);
  assert.ok(await page.locator("#said").isHidden()); assert.ok(await page.locator("#reply").isHidden()); assert.equal(await page.inputValue("#reply"), "");
  assert.equal((await call(page, "wait_for_person", { say: "Done.", seconds: 1 })).said, false); await page.fill("#reply", "one"); await page.click("#tell"); assert.equal((await call(page, "wait_for_person", { seconds: 1 })).message, "one"); assert.deepEqual(errors, []);
});

test("check knows a card with words from a black picture", async () => {
  const { page, errors } = await start("rgb.$"); await fast(page); const { clips } = await call(page, "get_project"); await call(page, "change", { id: clips[0].id, bright: 0 });
  const black = (await call(page, "check")).blackPicturesAt; assert.ok(black.length >= 5, JSON.stringify(black)); await call(page, "add_text", { text: "The end", at: 3, length: 3 });
  const left = (await call(page, "check")).blackPicturesAt; assert.ok(left.length && left.every((time) => time < 3), JSON.stringify(left)); assert.deepEqual(errors, []);
});
