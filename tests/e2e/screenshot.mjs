// Plays the Légal trap on the mock board, steps back to Black's blunder
// 5...Bxd1?? and saves docs/screenshot.png for the README:
//   node tests/e2e/run.mjs screenshot
import puppeteer from "puppeteer-core";

const MOVES = "e2e4 e7e5 g1f3 d7d6 f1c4 c8g4 b1c3 g7g6 f3e5 g4d1 c4f7 e8e7 c3d5".split(" ");

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME,
  headless: true,
  enableExtensions: [process.env.EXT],
  defaultViewport: { width: 1000, height: 720, deviceScaleFactor: 2 },
});
const sw = await (await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("/background.js"))).worker();
await sw.evaluate(() => chrome.storage.local.set({ enabled: true, opponentOnly: false }));
const page = await browser.newPage();
await page.goto("http://127.0.0.1:8765/analysis.html");
await page.waitForSelector("#move-coach-panel", { timeout: 15000 });
for (const [i, uci] of MOVES.entries()) {
  await page.evaluate((u) => window.playMove(u), uci);
  await page.waitForFunction(
    (n) => document.querySelectorAll("#move-coach-panel .mc-row").length === n && !document.querySelector(".mc-pending"),
    { timeout: 30000 },
    i + 1
  );
}
await page.evaluate(() => window.viewMove(10));
await page.waitForSelector("#move-coach-arrow");
await new Promise((r) => setTimeout(r, 1000)); // let the evaluation bar finish moving
await page.screenshot({ path: new URL("../../docs/screenshot.png", import.meta.url).pathname });
console.log("saved docs/screenshot.png");
await browser.close();
