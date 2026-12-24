// The real speech recogniser in a real browser; needs the internet and is not part of `npm test`.
// Usage: BROWSER=chrome node --test test/speech.mjs, with SPEECH=folder that holds english.m4a and chinese.m4a (see the words below).
import test from "node:test";
import assert from "node:assert/strict";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { visit, newContext, add, at, near } from "./harness.mjs";
const call = (page, name, input) => page.evaluate(([n, i]) => window.cutpage.run(n, i).catch((e) => ({ error: e.message })), [name, input]);
const begin = async (name) => { copyFileSync(join(process.env.SPEECH, name), at(name)); const s = await visit(await newContext()); s.page.setDefaultTimeout(400_000); await add(s.page, name); await s.page.evaluate(() => window.cutpage.watch(false)); await call(s.page, "remove", { ids: (await call(s.page, "get_project")).music.map((m) => m.id) }); return s; };

test("English: words with times, a slip can be found", { timeout: 500_000 }, async () => {
  const { page } = await begin("english.m4a"), began = Date.now(), said = await call(page, "transcribe", { file: "english.m4a", words: true, language: "english" }); console.log(`${Math.round((Date.now() - began) / 1000)} s`, JSON.stringify(said).slice(0, 1500));
  assert.match(said.sentences.map((s) => s[2]).join(" "), /open the settings[\s\S]*open the settings[\s\S]*language/i); const firsts = said.words.filter((w) => /^first/i.test(w[2])); assert.equal(firsts.length, 2); near(firsts[0][0], 0.06, 0.05); near(firsts[1][0], 2.82, 0.05); assert.ok(said.words.every((w, i) => w[1] > w[0] && (!i || w[0] >= said.words[i - 1][0])));
});
test("Chinese", { timeout: 500_000 }, async () => { const { page } = await begin("chinese.m4a"), began = Date.now(), said = await call(page, "transcribe", { file: "chinese.m4a", size: "better", language: "chinese" }); console.log(`${Math.round((Date.now() - began) / 1000)} s`, JSON.stringify(said)); assert.match(said.sentences.map((s) => s[2]).join(""), /剪|视频/); });
