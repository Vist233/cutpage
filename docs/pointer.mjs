// Takes the picture of an AI at work. Usage: node docs/pointer.mjs VIDEO
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
const browser = await chromium.launch({ channel: "chrome" });
for (const [locale, name, text] of [["en-US", "en", "Edited by an AI"], ["zh-CN", "zh", "这段是 AI 剪的"]]) {
  const page = await (await browser.newContext({ locale, viewport: { width: 1360, height: 850 }, deviceScaleFactor: 1.5 })).newPage(), run = (tool, input) => page.evaluate(([n, i]) => window.cutpage.run(n, i), [tool, input]);
  await page.goto(pathToFileURL("cutpage.html").href); await page.setInputFiles("#file", process.argv[2]);
  await page.locator("#clips .item").waitFor(); await page.waitForTimeout(8000);
  await run("cut_out", { ranges: [[0, 6], [13, 16], [22, 25]] }); await run("go_to", { time: 5 });
  const { id } = await run("add_text", { text, at: 3, length: 5, size: 0.11 }); await page.waitForTimeout(700);
  const going = run("change", { id, y: 0.8 }); await page.waitForTimeout(530);
  await page.screenshot({ path: `docs/ai-${name}.png` }); await going;
}
await browser.close();
