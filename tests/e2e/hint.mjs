// Brilliant-move hints: off until switched on, then shown in the panel and on
// the toolbar icon on your turn. The hinted move must then be rated Brilliant.
import puppeteer from "puppeteer-core";
import { expect } from "./expect.mjs";

// The Légal trap: after 4...g6?, 5.Nxe5! sacrifices the knight.
const LEGAL_TRAP = "e2e4 e7e5 g1f3 d7d6 f1c4 c8g4 b1c3 g7g6".split(" ");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true, enableExtensions: [process.env.EXT] });
const sw = await (await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("/background.js"))).worker();
// Remember which tab the badge is set on, to read it back.
await sw.evaluate(() =>
  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (msg.type === "hint") self.hintTab = sender.tab.id;
  })
);
const settings = (values) => sw.evaluate((v) => chrome.storage.local.set(v), values);
await settings({ enabled: true, opponentOnly: false }); // hints left at their default
const page = await browser.newPage();

const rated = (n) =>
  page.waitForFunction(
    (n) => document.querySelectorAll("#move-coach-panel .mc-row").length === n && !document.querySelector(".mc-pending"),
    { timeout: 30000, polling: 100 },
    n
  );
// `move` is the hint expected, or "" for none.
async function check(label, move) {
  await sleep(300);
  const hint = await page.evaluate(() => document.querySelector("#move-coach-panel .mc-hint b")?.textContent ?? "");
  const badge = await sw.evaluate(() => (self.hintTab === undefined ? "" : chrome.action.getBadgeText({ tabId: self.hintTab })));
  const ok = move ? hint.includes(move) && badge === "!!" : hint === "" && badge === "";
  expect(`${label}: ${move ? `hint ${move}` : "no hint"}`, ok, `panel "${hint}", badge "${badge}"`);
}

await page.goto("http://127.0.0.1:8765/analysis.html");
await page.waitForSelector("#move-coach-panel", { timeout: 15000 });
for (const uci of LEGAL_TRAP) {
  await page.evaluate((u) => window.playMove(u), uci);
  await sleep(150);
}
await rated(LEGAL_TRAP.length);
await check("hints not switched on yet", "");
await settings({ showHints: true });
await check("hints switched on", "Nxe5");
await settings({ showHints: false });
await check("hints switched off", "");
await settings({ showHints: true });

await page.evaluate(() => window.playMove("f3e5"));
await rated(LEGAL_TRAP.length + 1);
const newest = await page.$eval("#move-coach-panel .mc-row", (r) => r.innerText.replace(/\s+/g, " "));
expect("the hinted move is rated Brilliant", newest.includes("Nxe5") && newest.includes("Brilliant"), newest);
await check("opponent's turn", "");
await page.evaluate(() => window.undoMove());
await check("after a takeback", "Nxe5");
await page.evaluate(() => window.flipBoard());
await check("board flipped, so you are Black", "");
await page.evaluate(() => window.flipBoard());
await settings({ enabled: false });
await check("rating switched off", "");
await browser.close();
