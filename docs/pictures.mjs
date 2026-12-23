// Takes the pictures of the README. Usage: node docs/pictures.mjs VIDEO MUSIC
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
const [video, music] = process.argv.slice(2), browser = await chromium.launch({ channel: "chrome" });
for (const [locale, name, words] of [["en-US", "en", "No upload. No account.\nNo watermark."], ["zh-CN", "zh", "不上传，不注册\n没有水印"]]) {
  const page = await (await browser.newContext({ locale, viewport: { width: 1360, height: 850 }, deviceScaleFactor: 1.5 })).newPage(), at = async (part) => { const b = await page.locator("#scroll").boundingBox(); await page.mouse.click(b.x + 16 + (b.width - 48) * part, b.y + 10); };
  await page.goto(pathToFileURL("cutpage.html").href);
  await page.setInputFiles("#file", [video, music]);
  await page.waitForFunction(() => document.querySelectorAll(".file").length === 2); await page.waitForTimeout(9000);
  await page.locator("#clips .item").click();
  for (const part of [0.22, 0.47, 0.71]) { await at(part); await page.keyboard.press("s"); }
  await at(0.335); await page.locator("#text").click(); await page.locator("#words").fill(words);
  await page.locator("#side select").selectOption("outline"); await page.locator("#play").focus(); await page.waitForTimeout(1200);
  await page.screenshot({ path: `docs/editor-${name}.png` });
}
await browser.close();
