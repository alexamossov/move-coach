// Draws the 12 move-label icons and saves them as 128×128 PNGs in icons/:
//   node tools/make-icons.mjs
// Each is a coloured disc with a white symbol: the standard chess annotation
// marks where there is one (!!, !, !?, ?!, ?, ??), simple shapes otherwise.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { chromePath } from "../tests/e2e/chrome.mjs";

const ICONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../icons");

// Text centred on the disc: the baseline sits half a cap height below centre.
const mark = (text, size) =>
  `<text x="64" y="${64 + 0.36 * size}" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" ` +
  `font-weight="900" font-size="${size}" letter-spacing="-3" fill="#fff">${text}</text>`;
const lines = (d) =>
  `<path d="${d}" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`;
const shape = (d) => `<path d="${d}" fill="#fff" stroke="#fff" stroke-width="5" stroke-linejoin="round"/>`;
const star = () => {
  const points = Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const r = i % 2 ? 15 : 36;
    return `${(64 + r * Math.cos(angle)).toFixed(1)} ${(67 + r * Math.sin(angle)).toFixed(1)}`;
  });
  return shape(`M${points.join(" L")} Z`);
};

// label -> [disc colour, symbol]
const ICONS = {
  book: ["#d5a47d", shape("M30 44 L60 51 V88 L30 81 Z M68 51 L98 44 V81 L68 88 Z")],
  forced: ["#9ea4ab", lines("M32 64 H92 M72 44 L92 64 L72 84")],
  brilliant: ["#26c2a3", mark("!!", 60)],
  great: ["#749bbf", mark("!", 68)],
  miss: ["#ff7769", lines("M45 45 L83 83 M83 45 L45 83")],
  tricky: ["#a98ad6", mark("!?", 54)],
  best: ["#96bc4b", star()],
  excellent: ["#96bc4b", lines("M40 61 L64 39 L88 61 M40 88 L64 66 L88 88")],
  good: ["#97af8b", lines("M38 66 L56 84 L90 46")],
  inaccuracy: ["#f7c631", mark("?!", 54)],
  mistake: ["#ffa459", mark("?", 68)],
  blunder: ["#fa412d", mark("??", 54)],
};

const svg = (color, symbol) => `
  <svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
    <filter id="shadow"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-opacity="0.35"/></filter>
    <circle cx="64" cy="64" r="57" fill="${color}" filter="url(#shadow)"/>
    ${symbol}
  </svg>`;

const browser = await puppeteer.launch({ executablePath: await chromePath(), headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 128, height: 128 });
for (const [name, [color, symbol]] of Object.entries(ICONS)) {
  await page.setContent(`<body style="margin:0">${svg(color, symbol)}</body>`);
  writeFileSync(join(ICONS_DIR, `${name}.png`), await page.screenshot({ omitBackground: true }));
}
await browser.close();
console.log(`drew ${Object.keys(ICONS).length} icons in icons/`);
