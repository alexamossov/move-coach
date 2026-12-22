// Plays a 20-move game on the mock analysis board and checks that every move
// gets rated, then takebacks, the evaluation bar and premoves.
import puppeteer from "puppeteer-core";
import { expect } from "./expect.mjs";

const GAME = "e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 d7d5 e4d5 f6d5 g5f7 e8f7 d1f3 f7e6 b1c3 c6b4 e1g1 c7c6 f1e1 e6d6".split(" ");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true, enableExtensions: [process.env.EXT] });
const sw = await (await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("/background.js"))).worker();
await sw.evaluate(() => chrome.storage.local.set({ enabled: true, opponentOnly: false }));
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("http://127.0.0.1:8765/analysis.html");
await page.waitForSelector("#move-coach-panel", { timeout: 15000 });

const rows = () => page.$$eval("#move-coach-panel .mc-row", (r) => r.map((e) => e.innerText.replace(/\s+/g, " ").trim()));
const evalBar = () =>
  page.evaluate(() => {
    const text = document.querySelector("#move-coach-eval .mc-eval-text");
    return text && { score: text.textContent, atTop: text.classList.contains("mc-top") };
  });

// Plays each move like a person would and times how long its label takes.
const times = [];
for (const [i, uci] of GAME.entries()) {
  await page.evaluate((u) => {
    window.t0 = performance.now();
    window.playMove(u);
  }, uci);
  const rated = await page
    .waitForFunction(
      (n) => {
        const r = document.querySelectorAll("#move-coach-panel .mc-row");
        return r.length === n && !r[0].querySelector(".mc-pending") && { ms: Math.round(performance.now() - window.t0) };
      },
      { timeout: 20000, polling: "mutation" },
      i + 1
    )
    .then((h) => h.jsonValue(), () => null);
  times.push(rated?.ms ?? null);
  console.log(`${String(i + 1).padStart(2)} ${String(rated?.ms ?? "---").padStart(5)} ms  ${(await rows())[0]}`);
  await sleep(1500);
}
const done = times.filter((t) => t !== null).sort((a, b) => a - b);
console.log(`median ${done[done.length >> 1]} ms, slowest ${done.at(-1)} ms`);
expect("every move rated", done.length === GAME.length && !(await rows()).some((r) => r.includes("Engine error")));

await page.evaluate(() => window.undoMove());
await sleep(300);
await page.evaluate(() => window.undoMove());
await sleep(1500);
// Until a move is played from there, a takeback looks like stepping back.
const current = await page.$eval("#move-coach-panel .mc-current", (r) => r.innerText).catch(() => "");
expect("takeback: the board's move is highlighted, later ones kept", (await rows()).length === GAME.length && /9…\s*c6/.test(current), current);
const bar = await evalBar();
expect("evaluation bar shows a score", !!bar?.score, JSON.stringify(bar));
await page.evaluate(() => window.flipBoard());
await sleep(300);
expect("evaluation bar flips with the board", (await evalBar())?.atTop === !bar?.atTop);
await page.evaluate(() => window.flipBoard());

// Two moves in the same instant, as with a premove.
await page.evaluate(() => {
  window.playMove("a2a3");
  window.playMove("h7h6");
});
await sleep(4000);
const pending = await page.$("#move-coach-panel .mc-pending");
expect("premove: both moves are rated, replacing the ones taken back", (await rows()).length === GAME.length && (await rows())[0].includes("h6") && !pending);
expect("no page errors", !errors.length, errors.join("; "));
await browser.close();
