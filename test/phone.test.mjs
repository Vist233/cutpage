// cutpage on a phone: one screen, the playhead in the middle, and fingers instead of a mouse.
import { test } from "node:test";
import assert from "node:assert/strict";
import { kind, visit, add, near, length, boxOf, slide, exported, color, newContext } from "./harness.mjs";

const mobile = kind === "firefox" ? {} : { isMobile: true }; // Firefox has no such switch in Playwright
async function begin(size = { width: 390, height: 844 }, ...names) { const opened = await visit(await newContext({ viewport: size, hasTouch: true, ...mobile })); if (names.length) await add(opened.page, ...names); return opened; }
const now = async (page) => { const [m, s] = (await page.locator("#time").innerText()).split(" /")[0].split(":"); return Number(m) * 60 + Number(s); };
const middle = async (page, selector) => { const b = await boxOf(page, selector); return [b.x + b.width / 2, b.y + b.height / 2]; };
// A real finger, as the browser itself sees it. Only Chromium offers this.
async function finger(page, from, to, { hold = 0, steps = 12 } = {}) {
  const cdp = await page.context().newCDPSession(page), send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await send("touchStart", from); await page.waitForTimeout(hold);
  for (let i = 1; i <= steps; i++) { await send("touchMove", from.map(([x, y], k) => [x + ((to[k][0] - x) * i) / steps, y + ((to[k][1] - y) * i) / steps])); await page.waitForTimeout(16); }
  await page.waitForTimeout(120); await send("touchEnd", []); await page.waitForTimeout(350);
}
const real = { skip: kind === "firefox" && "Playwright gives Firefox no real finger movements" };

test("everything is on one screen, and nothing is outside of it", async () => {
  for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }]) {
    const { page, errors, context } = await begin(size, "rgb.$"), what = JSON.stringify(size);
    if (size.height < 500 && kind === "firefox") { await context.close(); continue; }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight), what);
    for (const id of ["export", "preview", "play", "undo", "add", "panel", "scroll"]) { const b = await boxOf(page, `#${id}`); assert.ok(b.width > 0 && b.height > 0 && b.x >= -0.5 && b.x + b.width <= size.width + 0.5 && b.y >= 0 && b.y + b.height <= size.height + 0.5, `${what} ${id} ${JSON.stringify(b)}`); }
    const picture = await boxOf(page, "#preview"), bench = await boxOf(page, "#bench"); assert.ok(size.width > size.height || picture.y + picture.height <= bench.y + 0.5, `${what}: the picture is under the timeline`);
    await page.tap("#panel"); const panel = await boxOf(page, "#right"), seen = await boxOf(page, "#preview"); assert.ok(seen.height > 60 && (size.width > size.height || seen.y + seen.height <= panel.y + 0.5), `${what}: the panel hides the picture`);
    await page.tap("#done"); await page.locator("#bench").waitFor(); assert.deepEqual(errors, []); await context.close();
  }
});

test("a tap picks a clip and offers what can be done with it; the panel changes it", async () => {
  const { page, errors } = await begin(undefined, "rgb.$");
  assert.equal(await page.locator(".item.on").count(), 0); assert.ok(await page.locator("#text").isVisible()); assert.ok(!(await page.locator("#remove").isVisible()));
  await page.touchscreen.tap(...(await middle(page, "#scroll"))); await page.locator(".item.on").waitFor(); assert.ok(await page.locator("#remove").isVisible()); assert.ok(!(await page.locator("#text").isVisible()));
  await page.tap("#panel"); await slide(page, "Speed", 2); await page.tap("#done"); assert.equal(await length(page), 3);
  await page.tap("#remove"); assert.equal(await length(page), 0); await page.tap("#undo"); assert.equal(await length(page), 3); assert.deepEqual(errors, []);
});

test("a finger slides the timeline: that sets the time, and picks or moves nothing", real, async () => {
  const { page, errors } = await begin(undefined, "rgb.$"), [x, y] = await middle(page, "#clips");
  const before = await page.evaluate(() => JSON.stringify(cutpage.run("get_project", {}))); await finger(page, [[300, y]], [[120, y]]);
  const time = await now(page); assert.ok(time > 2 && time < 6, `${time}`); assert.equal(await page.locator(".item.on").count(), 0); assert.equal(await page.evaluate(() => JSON.stringify(cutpage.run("get_project", {}))), before);
  near(await page.evaluate(() => { const c = document.querySelector("#clips .item").getBoundingClientRect(); return ((innerWidth / 2 - c.left) / c.width) * 6; }), time, 0.12);
  await page.tap("#split"); assert.equal(await page.locator("#clips .item").count(), 2); assert.ok(x); assert.deepEqual(errors, []);
});

test("pulling the edge of a picked clip shortens it; holding a clip moves it", real, async () => {
  const { page, errors } = await begin(undefined, "rgb.$", "white.png"); assert.equal(await length(page), 10);
  const y = (await middle(page, "#clips"))[1]; await page.touchscreen.tap(215, y); await page.locator(".item.on").waitFor();
  const on = await boxOf(page, ".item.on"); await finger(page, [[on.x + 8, y]], [[on.x + 80, y]]); const short = await length(page); assert.ok(short < 9 && short > 7, `${short}`);
  await page.tap("#undo"); assert.equal(await length(page), 10);
  const first = () => page.locator("#clips .item").first().getAttribute("data-id"), was = await first();
  await finger(page, [[300, y]], [[385, y]], { hold: 550 }); assert.equal(await page.locator("#mark").isHidden(), true); 
  await page.keyboard.press("End"); for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowLeft"); await page.waitForTimeout(300); await finger(page, [[150, y]], [[380, y]], { hold: 550 });
  assert.notEqual(await first(), was); assert.equal(await length(page), 10); assert.deepEqual(errors, []);
});

test("a swipe at the beginning of the timeline does not leave the page", real, async () => {
  const { page } = await begin(undefined, "rgb.$"), y = (await middle(page, "#clips"))[1]; for (const hold of [0, 550]) { await finger(page, [[150, y]], [[380, y]], { hold }); await page.waitForTimeout(500); assert.notEqual(page.url(), "about:blank"); assert.equal(await page.locator("#clips .item").count(), 1); }
});

test("two fingers stretch the timeline", real, async () => {
  const { page, errors } = await begin(undefined, "rgb.$"), y = (await middle(page, "#clips"))[1], wide = async () => (await boxOf(page, "#clips .item")).width, before = await wide();
  await finger(page, [[170, y], [220, y]], [[95, y], [295, y]]); near((await wide()) / before, 4, 0.6); assert.equal(await now(page), 0); assert.deepEqual(errors, []);
});

test("a whole small film on a phone: text, shape, export", async () => {
  const { page, errors } = await begin(undefined, "rgb.$");
  await page.tap("#text"); await page.locator("#words").fill("Hello"); await page.tap("#done"); assert.equal(await page.locator("#texts .item").count(), 1);
  await page.touchscreen.tap(60, (await middle(page, "#clips"))[1]); await page.locator("#text").waitFor(); // beside the clips: nothing is picked any more
  await page.tap("#panel"); await page.locator("#ratios button", { hasText: "9:16" }).tap(); await page.tap("#done");
  const out = await exported(page, "phone"); assert.equal(out.video.width, 720); assert.equal(out.video.height, 1280); near(out.duration, 6, 0.15); assert.equal(color(out.path, 3), "green"); assert.deepEqual(errors, []);
});

test("back on a wide window everything is in its old place", async () => {
  const { page } = await begin(undefined, "rgb.$"); await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => ["add", "files", "ratios", "fresh", "language", "note"].map((id) => document.getElementById(id).parentNode.closest("[id]").id)), ["library", "library", "top", "top", "top", "tools"]);
  assert.ok(await page.locator("#right").isVisible()); assert.ok(!(await page.locator("#panel").isVisible()));
});
