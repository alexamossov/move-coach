// Stepping back through the moves: the game stays in the panel with the move
// on the board highlighted, its label goes on the board, the evaluation bar
// follows, and an arrow shows the best move where it wasn't played.
import puppeteer from "puppeteer-core";
import { expect } from "./expect.mjs";

// 2.g4?? lets Black mate with Qh4#, and 2...d5? misses it.
const MOVES = "f2f3 e7e5 g2g4 d7d5 a2a3".split(" ");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true, enableExtensions: [process.env.EXT] });
const sw = await (await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("/background.js"))).worker();
await sw.evaluate(() => chrome.storage.local.set({ enabled: true, opponentOnly: false, showEval: true }));
const page = await browser.newPage();
await page.goto("http://127.0.0.1:8765/analysis.html");
await page.waitForSelector("#move-coach-panel", { timeout: 15000 });
for (const uci of MOVES) {
  await page.evaluate((u) => window.playMove(u), uci);
  await sleep(150);
}
await page.waitForFunction(
  (n) => document.querySelectorAll("#move-coach-panel .mc-row").length === n && !document.querySelector(".mc-pending"),
  { timeout: 30000, polling: 100 },
  MOVES.length
);

// Shows the position `ply` moves in, and reads what the board and panel show.
async function view(ply) {
  await page.evaluate((n) => window.viewMove(n), ply);
  await sleep(300);
  return page.evaluate(() => {
    const arrow = document.getElementById("move-coach-arrow");
    return {
      moves: [...document.querySelectorAll("#move-coach-panel .mc-row b")].map((b) => b.textContent).reverse(),
      current: document.querySelector("#move-coach-panel .mc-current")?.innerText.replace(/\s+/g, " ") ?? "",
      icon: document.querySelector("#move-coach-icon img")?.alt ?? "",
      arrow: arrow?.dataset.move ?? "",
      start: arrow?.querySelector("polyline").getAttribute("points").split(" ")[0] ?? "",
      score: document.querySelector("#move-coach-eval .mc-eval-text")?.textContent ?? "",
    };
  });
}

let at = await view(MOVES.length);
expect("latest move: no arrow, nothing highlighted", !at.arrow && !at.current, JSON.stringify(at));
at = await view(4);
expect("back to 2...d5: it's highlighted and later moves stay", at.current.includes("d5") && at.moves.length === MOVES.length, JSON.stringify(at));
expect("its label goes on the board", !!at.icon && at.current.includes(at.icon), JSON.stringify(at));
expect("arrow shows the missed Qh4#", at.arrow === "d8h4" && at.start === "43.75,6.25", JSON.stringify(at));
await page.evaluate(() => window.flipBoard());
at = await view(4);
expect("arrow turns with the board", at.arrow === "d8h4" && at.start === "56.25,93.75", JSON.stringify(at));
await page.evaluate(() => window.flipBoard());
at = await view(3);
expect("back to 2.g4??: arrow for a better move, eval bar shows the mate", !!at.arrow && at.arrow !== "g2g4" && at.score === "M1", JSON.stringify(at));
at = await view(0);
expect("starting position: no arrow or label", !at.arrow && !at.icon && at.moves.length === MOVES.length, JSON.stringify(at));
at = await view(MOVES.length);
expect("back to the latest move: the arrow goes", !at.arrow && !at.current && at.moves.length === MOVES.length, JSON.stringify(at));

// Joining a game in the middle, as after refreshing the page: stepping back
// adds the moves before, instead of taking a piece going back for a new move.
for (const uci of ["b8c6", "g1h3"]) {
  await page.evaluate((u) => window.playMove(u), uci);
  await sleep(150);
}
await sleep(2000);
await sw.evaluate(() => chrome.storage.local.set({ enabled: false }));
await sw.evaluate(() => chrome.storage.local.set({ enabled: true }));
await sleep(500);
at = await view(6);
expect("joined mid-game, one move back: Nh3 is added (not a new Ng1)", at.moves.join(" ") === "Nh3", JSON.stringify(at));
at = await view(5);
expect("two moves back: Nc6 is added before it", at.moves.join(" ") === "Nc6 Nh3", JSON.stringify(at));
at = await view(6);
expect("forward again: no new moves, Nc6 highlighted", at.moves.join(" ") === "Nc6 Nh3" && at.current.includes("Nc6"), JSON.stringify(at));
await browser.close();
