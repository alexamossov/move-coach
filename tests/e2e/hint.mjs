// Brilliant-move hints: shown in the panel and on the toolbar icon only on
// your turn, and only against the bot named in the settings or on analysis
// pages. The hinted move must then be rated Brilliant.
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
await settings({ enabled: true, opponentOnly: false, showHints: true, botName: "" });
const page = await browser.newPage();

const rated = (n) =>
  page.waitForFunction(
    (n) => document.querySelectorAll("#move-coach-panel .mc-row").length === n && !document.querySelector(".mc-pending"),
    { timeout: 30000, polling: 100 },
    n
  );
async function open(path) {
  await page.goto(`http://127.0.0.1:8765/${path}`);
  await page.waitForSelector("#move-coach-panel", { timeout: 15000 });
  for (const uci of LEGAL_TRAP) {
    await page.evaluate((u) => window.playMove(u), uci);
    await sleep(150);
  }
  await rated(LEGAL_TRAP.length);
}
// `move` is the hint expected, or "" for none.
async function check(label, move) {
  await sleep(300);
  const hint = await page.evaluate(() => document.querySelector("#move-coach-panel .mc-hint b")?.textContent ?? "");
  const badge = await sw.evaluate(() => (self.hintTab === undefined ? "" : chrome.action.getBadgeText({ tabId: self.hintTab })));
  const ok = move ? hint.includes(move) && badge === "!!" : hint === "" && badge === "";
  expect(`${label}: ${move ? `hint ${move}` : "no hint"}`, ok, `panel "${hint}", badge "${badge}"`);
}

await open("game.html");
await check("bot name not set", "");
await settings({ botName: "trainbot" });
await check("opponent is your bot (any capitals)", "Nxe5");
await settings({ botName: "SomeoneElse" });
await check("opponent isn't your bot", "");
await settings({ botName: "TrainBot", showHints: false });
await check("hints switched off", "");
await settings({ showHints: true });
await check("hints switched on", "Nxe5");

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

await settings({ enabled: true, botName: "" });
await open("analysis.html");
await check("analysis board, no bot name needed", "Nxe5");
await browser.close();
