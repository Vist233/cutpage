// Every control of the page, in every state, in both languages: it has a name, it can be pressed, and nothing breaks. And no text is longer than it has to be.
import test from "node:test";
import assert from "node:assert/strict";
import { visit, newContext, add } from "./harness.mjs";

const MARKS = "button, input:not([type=file]), select, textarea, summary";
// What can be pressed now, named so that it is found again after the page was drawn anew.
const controls = (page) => page.evaluate((marks) => [...document.querySelectorAll(marks)].filter((e) => e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length && !e.disabled && !e.closest("#agent")).map((e) => { const same = (x) => x.tagName === e.tagName && (x.id || x.ariaLabel || x.textContent.trim()) === (e.id || e.ariaLabel || e.textContent.trim()), all = [...document.querySelectorAll(marks)].filter(same); return { tag: e.tagName, type: e.type, id: e.id, name: (e.ariaLabel || e.textContent || e.title || e.labels?.[0]?.textContent || e.placeholder || "").trim(), nth: all.indexOf(e), text: e.id || e.ariaLabel || e.textContent.trim() }; }), MARKS);
const press = (page, c) => page.evaluate(([c, marks]) => { const e = [...document.querySelectorAll(marks)].filter((x) => x.tagName === c.tag && (x.id || x.ariaLabel || x.textContent.trim()) === c.text)[c.nth]; if (!e) return "gone"; const set = (v) => { e.value = v; for (const kind of ["input", "change"]) e.dispatchEvent(new Event(kind, { bubbles: true })); };
  if (e.type === "range") { set(e.max); set(e.min); set((Number(e.min) + Number(e.max)) / 2); } else if (e.tagName === "SELECT") for (const o of [...e.options]) set(o.value); else if (e.type === "color") set("#336699"); else if (e.type === "number") { set("1.5"); set("-3"); set("x"); } else if (e.tagName === "TEXTAREA") set("Some words"); else e.click(); return "pressed"; }, [c, MARKS]);
const FAR = new Set(["record", "sample", "folder", "empty-folder", "language"]); // ask the browser or the network; tested by themselves
const STATES = { blank: [], clip: ["#clips .item"], overlay: ["#overlays .item"], text: ["#texts .item"], music: ["#music .item"], whole: [] };

async function ready(page, state) {
  if (state === "blank") return;
  await add(page, "rgb.$", "white.png", "tone.wav"); await page.evaluate(async () => { const run = (n, i) => window.cutpage.run(n, i); window.cutpage.watch(false); const { files } = await run("get_project"); await run("add", { file: files[1].file, track: "overlays", at: 1, end: 2 }); await run("add_text", { text: "One", at: 0, length: 2 }); await run("add_text", { text: "Two", at: 3, length: 2 }); });
  const [mark] = STATES[state]; if (mark) await page.evaluate((m) => { const item = document.querySelector(m), b = item.getBoundingClientRect(), at = { bubbles: true, clientX: b.left + b.width / 2, clientY: b.top + 10, pointerType: "mouse", pointerId: 1, isPrimary: true }; item.dispatchEvent(new PointerEvent("pointerdown", at)); dispatchEvent(new PointerEvent("pointerup", at)); }, mark); else await page.evaluate(() => window.cutpage && document.querySelector("#scroll").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  await page.evaluate(() => { for (const d of document.querySelectorAll("#side details")) d.open = true; });
}
for (const locale of ["en-US", "zh-CN"]) test(`every control has a name and does something without breaking the page, ${locale}`, { timeout: 200_000 }, async () => {
  let pressed = 0;
  for (const state of Object.keys(STATES)) { // each in a profile of its own: otherwise the next page may still find the edit of the last one
    const context = await newContext({ locale });
    if (locale === "zh-CN") await context.addInitScript(() => { localStorage.cutpageLanguage = "zh"; });
    const { page, errors } = await visit(context); page.on("filechooser", () => {}); await page.evaluate(() => { HTMLAnchorElement.prototype.click = () => {}; }); await ready(page, state); const all = await controls(page); assert.ok(all.length > (state === "blank" ? 2 : 15), `${state}: ${all.length}`);
    for (const c of all) assert.ok(c.name, `${state}: a ${c.tag} ${c.id} without a name`);
    for (const c of all) {
      if (FAR.has(c.id)) continue;
      const what = await press(page, c); if (what === "gone") continue; pressed++;
      if (await page.evaluate(() => document.querySelector("#dialog").open)) { for (const inner of await controls(page)) assert.ok(inner.name, `${c.name}: a control without a name in the dialog`); for (const inner of (await controls(page)).filter((x) => x.tag !== "BUTTON" && !all.some((y) => y.text === x.text && y.tag === x.tag))) { await press(page, inner); pressed++; } await page.evaluate(() => document.querySelector("#dialog").close()); }
      if (state !== "blank" && !(await page.evaluate(() => document.querySelectorAll(".item").length))) await page.evaluate(() => document.querySelector("#undo").click());
      assert.deepEqual(errors, [], `${state}: after ${c.name}`);
    }
    if (state !== "blank") { const p = await page.evaluate(() => window.cutpage.run("get_project")); assert.ok(Number.isFinite(p.length), `${state}: ${p.length}`); } await page.context().close();
  }
  console.log(`# ${locale}: ${pressed} controls pressed`); assert.ok(pressed > 90, `only ${pressed}`);
});

test("the texts of the page are short, in both languages, on a computer and on a phone", { timeout: 90_000 }, async () => {
  for (const [locale, button, line] of [["en-US", 26, 62], ["zh-CN", 14, 32]]) for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) for (const state of ["blank", "whole", "clip", "text"]) {
    const context = await newContext({ locale, viewport: size });
    if (locale === "zh-CN") await context.addInitScript(() => { localStorage.cutpageLanguage = "zh"; });
    const { page } = await visit(context); await ready(page, state);
    const long = await page.evaluate(([b, l]) => { const out = [], seen = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length; for (const e of document.querySelectorAll("button:not(.file), summary, label > span:first-child")) if (seen(e) && e.textContent.trim().length > b && !e.closest("#steps")) out.push(e.textContent.trim()); for (const e of document.querySelectorAll("p:not(.unseen), h2, #message, small")) if (seen(e) && e.textContent.trim().length > l && !e.closest("#steps")) out.push(e.textContent.trim()); return out; }, [button, line]);
    assert.deepEqual(long, [], `${locale} ${size.width} ${state}`); await page.context().close();
  }
});
