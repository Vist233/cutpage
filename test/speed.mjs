// Times one export of a real file and checks its length. Usage: node test/speed.mjs VIDEO [HEIGHT]
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const [video, height = "1080"] = process.argv.slice(2), browser = await chromium.launch({ channel: "chrome" }), page = await browser.newPage({ acceptDownloads: true });
page.on("console", (m) => console.log(m.text()));
await page.goto(pathToFileURL("cutpage.html").href); await page.setInputFiles("#file", video); await page.waitForSelector("#clips .item");
await page.click("#export"); await page.locator("dialog").getByLabel("Size").selectOption(height);
const started = Date.now(), [download] = await Promise.all([page.waitForEvent("download", { timeout: 600_000 }), page.locator("dialog button.main").click()]);
console.log(`${height}p in ${((Date.now() - started) / 1000).toFixed(1)} s`);
await download.saveAs("/tmp/speed.mp4");
console.log(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,width,height,nb_frames,duration:format=size,duration", "-of", "compact", "/tmp/speed.mp4"]).toString());
await browser.close();
