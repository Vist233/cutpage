// Takes the picture of an open folder after an AI's steps, which come from this script. Needs a (virtual) screen, a window manager and xdotool.
// Usage: xvfb-run -a -s '-screen 0 1400x950x24' sh -c 'openbox & sleep 1; node docs/folder.mjs VIDEO MUSIC'
import { chromium } from "playwright";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const [video, music] = process.argv.slice(2), wait = (ms) => new Promise((r) => setTimeout(r, ms)), browser = await chromium.launch({ channel: "chrome", headless: false, args: ["--no-sandbox"] });
for (const [locale, name, title, wish] of [["en-US", "en", "Meet the bunny", "Half a minute, calm, a title at the start"], ["zh-CN", "zh", "认识一下这只兔子", "剪到半分钟，节奏平缓，开头加标题"]]) {
  const place = join(mkdtempSync("/tmp/cutpage-picture-"), "bunny"); mkdirSync(place); copyFileSync(video, join(place, "trailer.mp4")); copyFileSync(music, join(place, "song.mp3"));
  const context = await browser.newContext({ locale, viewport: { width: 1360, height: 850 }, deviceScaleFactor: 1.5 }), page = await context.newPage(), cdp = await context.newCDPSession(page);
  await page.goto(pathToFileURL("cutpage.html").href);
  for (const type of ["dragEnter", "dragOver", "drop"]) await cdp.send("Input.dispatchDragEvent", { type, x: 600, y: 300, data: { items: [], files: [place], dragOperationsMask: 1 } });
  for (let i = 0; i < 8; i++) { await wait(900); if (await page.locator("#folder").isDisabled()) break; execFileSync("xdotool", ["key", "--delay", "150", "Tab", "Return"]); }
  await page.evaluate(() => window.cutpage.watch(false)); await page.locator("#wish").fill(wish);
  const send = async (...steps) => {
    const letter = join(place, "cutpage-ai/do.json"); writeFileSync(letter, JSON.stringify({ steps: steps.map(([tool, input]) => ({ tool, input })) })); while (existsSync(letter)) await wait(50);
    for (const a of JSON.parse(readFileSync(join(place, "cutpage-ai/done.json"), "utf8")).answers) if (a.error) throw new Error(`${a.tool}: ${a.error}`);
  };
  await send(["add", { file: "trailer.mp4", track: "clips" }], ["cut_out", { ranges: [[0, 6], [13, 16]] }], ["show_closer", { from: 8, to: 12, x: 0.5, y: 0.4, zoom: 1.5 }], ["add_text", { text: title, at: 1, length: 4, size: 0.1 }], ["add", { file: "song.mp3", track: "music", end: 18 }], ["lower_music_under_speech"], ["go_to", { time: 4.6 }]);
  await wait(8000); await page.locator("#scroll").click({ position: { x: 268, y: 8 } }); await wait(1500);
  await page.screenshot({ path: `docs/folder-${name}.png` }); await context.close();
}
await browser.close();
