// End-to-end tests: loads a copy of the extension into Chrome for Testing and
// plays moves on a local page that imitates Chess.com's board. (Chess.com
// blocks automated browsers, so the tests never touch the real site.)
//   node tests/e2e/run.mjs [game] [hint] [screenshot]    default: game hint
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromePath } from "./chrome.mjs";
import * as results from "./expect.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");

// The mock board twice: as an analysis page (where hints are always allowed)
// and as a game against a player named TrainBot.
const board = readFileSync(join(here, "mock/board.html"), "utf8");
const opponent = '<div id="board-layout-player-top"><div data-test-element="user-tagline-username">TrainBot</div></div>';
const pages = {
  "/analysis.html": board,
  "/game.html": board.replace("<body>", `<body>\n${opponent}`),
  "/chess.js": readFileSync(join(root, "vendor/chess.js")),
};
const server = createServer((req, res) => {
  const body = pages[req.url];
  if (!body) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": req.url.endsWith(".js") ? "text/javascript" : "text/html" }).end(body);
}).listen(8765, "127.0.0.1");

// A copy of the extension that also runs on the local test pages.
const ext = mkdtempSync(join(tmpdir(), "move-coach-"));
const skip = new Set(["node_modules", ".git", ".cache", "tests", "tools", "docs"].map((name) => join(root, name)));
cpSync(root, ext, { recursive: true, filter: (src) => !skip.has(src) });
const manifest = JSON.parse(readFileSync(join(ext, "manifest.json"), "utf8"));
for (const block of [...manifest.content_scripts, ...manifest.web_accessible_resources]) block.matches.push("http://127.0.0.1/*");
writeFileSync(join(ext, "manifest.json"), JSON.stringify(manifest, null, 2));

process.env.EXT = ext;
process.env.CHROME = await chromePath();
try {
  for (const name of process.argv.length > 2 ? process.argv.slice(2) : ["game", "hint"]) {
    console.log(`\n=== ${name} ===`);
    await import(`./${name}.mjs`);
  }
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  server.close();
  rmSync(ext, { recursive: true, force: true });
}
console.log(results.failures ? `\n${results.failures} check(s) failed` : "\nall checks passed");
process.exit(results.failures || process.exitCode ? 1 : 0);
