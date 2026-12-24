// A real AI edits a real file: it gets cutpage.help(), the tools and a wish, nothing else. The exported video is measured.
// Uses free models that answer without a key; what the AI looks at (test colours) is sent to that service. Not part of `npm test`.
// Usage: node test/ai.mjs [MODEL ...]
import { start, exported, color, near } from "./harness.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const SERVICE = "https://api.kilo.ai/api/gateway/chat/completions", MOST_STEPS = 25;
const models = process.env.MODELS?.split(",") || ["nvidia/nemotron-3.5-super-vl:free", "particle-ai/particle-1:free"];
const WISH = "The video shows three plain colours one after the other. Cut out the part where the picture is green, and nothing else. Then write the word HELLO for the first second, make the shape 9:16, and let the last clip fade out over half a second. Do not export; tell me when you are done.";

async function ask(model, messages, tools) {
  for (let i = 0; ; i++) {
    const r = await fetch(SERVICE, { method: "POST", signal: AbortSignal.timeout(90_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, messages, tools }) }), body = await r.json().catch(() => ({}));
    if (r.ok && body.choices?.[0]?.message) return body.choices[0].message;
    if (i === 3) throw new Error(`${r.status} ${JSON.stringify(body).slice(0, 200)}`);
    await new Promise((next) => setTimeout(next, 5000 * (i + 1)));
  }
}

for (const model of models) test(`${model} edits`, async () => {
  const { page, errors } = await start("rgb.$"), help = await page.evaluate(() => window.cutpage.help());
  const tools = (await page.evaluate(() => window.cutpage.tools)).map((x) => ({ type: "function", function: { name: x.name, description: x.description, parameters: x.inputSchema } }));
  const messages = [{ role: "system", content: help }, { role: "user", content: WISH }];
  let calls = 0, wrong = 0;
  for (let step = 0; step < MOST_STEPS; step++) {
    const said = await ask(model, messages, tools);
    messages.push({ role: "assistant", content: said.content || "", ...(said.tool_calls?.length ? { tool_calls: said.tool_calls } : {}) });
    if (!said.tool_calls?.length) { console.log("says:", (said.content || "").replace(/\s+/g, " ").slice(0, 300)); break; }
    const pictures = [];
    for (const { id, function: f } of said.tool_calls) {
      const result = await page.evaluate(async ([name, input]) => { try { return await window.cutpage.run(name, JSON.parse(input || "{}")); } catch (e) { return { error: e.message }; } }, [f.name, f.arguments]);
      calls++; if (result.error) wrong++;
      if (result.image) { pictures.push(result.image); result.image = "see the next message"; }
      console.log(f.name, f.arguments, "->", JSON.stringify(result).slice(0, 170));
      messages.push({ role: "tool", tool_call_id: id, content: JSON.stringify(result) });
    }
    if (pictures.length) messages.push({ role: "user", content: pictures.map((url) => ({ type: "image_url", image_url: { url } })) });
  }
  console.log(`${calls} steps, ${wrong} refused`);
  const p = await page.evaluate(() => window.cutpage.run("get_project")), out = await exported(page, `ai-${models.indexOf(model)}`);
  near(out.duration, 4, 0.35); assert.deepEqual([color(out.path, 0.5, "iw/2", "ih*0.45"), color(out.path, 1.7, "iw/2", "ih/2"), color(out.path, 2.4, "iw/2", "ih/2")], ["red", "red", "blue"]);
  assert.equal(p.ratio, "9:16"); assert.ok(p.texts.some((x) => /HELLO/i.test(x.text) && x.at < 0.1 && Math.abs(x.length - 1) < 0.1)); near(p.clips.at(-1).fadeOut, 0.5, 0.05); assert.deepEqual(errors, []);
});
