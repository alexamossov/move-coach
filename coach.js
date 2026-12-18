// coach.js
// Ties it together: follows the board (game.js), has the engine rate each new
// move (through background.js), labels it (classify.js), and shows the result
// in a panel and as an icon on the board, like Chess.com's Game Review. It also
// points out when you have a Brilliant move to find.

const REQUEST_TIMEOUT_MS = 30_000;
// Board icon: about 38% of a square, centred on the square's top-right corner
// (measured from Chess.com), placed in % of the board so it follows resizes.
const ICON_SIZE = 0.38;
const ICON_CENTER_X = 0.94;
const ICON_CENTER_Y = 0.05;
// Labels after which the panel also shows the engine's preferred move.
const SHOW_BEST_FOR = new Set(["excellent", "good", "inaccuracy", "mistake", "blunder", "miss"]);
// Brilliant-move hints are only given against your own bot, and on the pages
// where Chess.com offers hints itself: computer games and the analysis board.
const HINT_PAGES = /^\/(play\/computer|analysis)/;
const OPPONENT_NAME = '#board-layout-player-top [data-test-element="user-tagline-username"]';

const state = {
  enabled: false,
  opponentOnly: false, // only rate the side at the top of the board
  showEval: true,
  showHints: true,
  botName: "", // your bot's Chess.com username
  flipped: false,
  boardEl: null,
  observer: null,
  watchdog: null,
  tracker: new GameTracker(),
  entries: [], // one per move: { move, cls, loss, bestSan, opening, skipped, error, done }
  positions: new Map(), // position key -> { cp, mate } or { result }, and brilliant: [SAN]
  badge: "", // the hint the toolbar icon shows now
};

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const iconImg = (cls) =>
  `<img class="mc-icon" src="${chrome.runtime.getURL(`icons/${cls.key}.png`)}" alt="${cls.label}">`;
const sanOf = (fen, uci) => new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
// You play the side at the bottom of the board.
const yourColor = () => (state.boardEl.classList.contains("flipped") ? "b" : "w");

// --- Following the board --------------------------------------------------------

function attach() {
  const board = getBoardEl();
  if (board === state.boardEl) return;
  state.observer?.disconnect();
  state.boardEl = board;
  if (!board) return;
  // Chess.com applies each move to the DOM in one go, so every change is seen.
  state.observer = new MutationObserver(onBoardChange);
  state.observer.observe(board, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  onBoardChange();
  drawBoardIcon();
  drawEvalBar();
}

function onBoardChange() {
  if (!chrome.runtime?.id) return showUpdated(); // the extension was reloaded; this copy is stale
  const placement = readPlacement(state.boardEl);
  if (!placement) return;
  const change = state.tracker.update(placement);
  const flipped = state.boardEl.classList.contains("flipped");
  if (!change && flipped === state.flipped) return;
  state.flipped = flipped; // the board was turned around: redraw what's on it
  if (change?.added) change.added.forEach(addEntry);
  else if (change) state.entries.length = change.keep ?? 0; // a takeback, or starting over
  drawBoardIcon();
  drawEvalBar();
  render();
}

// After the extension is reloaded or updated, this copy of the script can no
// longer reach it, so ask for a page refresh instead of failing every move.
function showUpdated() {
  state.observer?.disconnect();
  clearInterval(state.watchdog);
  document.getElementById("move-coach-icon")?.remove();
  document.getElementById("move-coach-eval")?.remove();
  const panel = document.getElementById("move-coach-panel");
  if (panel) {
    panel.innerHTML =
      '<div class="mc-head">Move Coach</div><div class="mc-empty">Move Coach was updated. Refresh this page to keep rating moves.</div>';
  }
}

function addEntry(move) {
  const previous = state.entries.at(-1);
  const entry = { move, cls: null, loss: 0 };
  state.entries.push(entry);
  // In "only rate opponent" mode your own moves aren't labelled, but they are
  // still analysed so the evaluation bar stays current.
  entry.skipped = state.opponentOnly && move.color === yourColor();
  // Book checks stop once the game has left the opening.
  const checkBook = !entry.skipped && !state.entries.some((e) => e.cls && e.cls.key !== "book");
  const reply = requestRating(move, checkBook);
  // Ask right away, but label in move order: a Miss depends on the move before.
  entry.done = (async () => {
    await previous?.done;
    try {
      const { before, after, book } = await reply;
      remember(move.before, before);
      remember(move.after, after);
      if (!entry.skipped) labelEntry(entry, previous, before, after, book);
    } catch (err) {
      console.error("[Move Coach]", err);
      if (!entry.skipped) entry.error = err.message;
    }
    if (!state.entries.includes(entry)) return; // taken back meanwhile
    drawBoardIcon();
    drawEvalBar();
    render();
  })();
}

function labelEntry(entry, previous, before, after, book) {
  const { move } = entry;
  const result = classifyMove({
    move,
    before,
    after,
    book,
    previous: previous?.cls && { key: previous.cls.key, to: previous.move.to },
  });
  entry.cls = result.cls;
  entry.loss = result.loss;
  if (book?.inBook) entry.opening = book.opening;
  if (result.bestMove && SHOW_BEST_FOR.has(result.cls.key)) entry.bestSan = sanOf(move.before, result.bestMove);
}

// Keeps what the evaluation bar and the hint need about an analysed position.
function remember(fen, analysis) {
  const brilliant = brilliantMoves(fen, analysis).map((move) => move.san);
  state.positions.set(positionKey(fen), { ...evalOf(fen, analysis), brilliant });
}

// What the evaluation bar shows for a position: the engine's score, or the
// result once the game is over.
function evalOf(fen, analysis) {
  const best = analysis.lines[0];
  if (best) return { cp: best.cp, mate: best.mate };
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return { result: chess.turn() === "w" ? "0-1" : "1-0" };
  return { result: "½-½" };
}

function requestRating(move, checkBook) {
  const reply = chrome.runtime.sendMessage({ type: "rate", before: move.before, after: move.after, san: move.san, checkBook });
  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("the engine didn't answer")), REQUEST_TIMEOUT_MS)
  );
  const result = Promise.race([reply, timeout]).then((res) => {
    if (!res || res.error) throw new Error(res?.error ?? "no reply from the engine");
    return res;
  });
  result.catch(() => {}); // handled when the entry is labelled
  return result;
}

// Lichess-style accuracy per side, over the moves rated so far.
function accuracy(color) {
  const rated = state.entries.filter((e) => e.move.color === color && e.cls);
  if (!rated.length) return null;
  return rated.reduce((sum, e) => sum + moveAccuracy(e.loss), 0) / rated.length;
}

// --- Drawing ----------------------------------------------------------------------

function drawBoardIcon() {
  document.getElementById("move-coach-icon")?.remove();
  const last = state.entries.at(-1);
  if (!state.enabled || !state.boardEl || !last?.cls) return;
  let col = FILES.indexOf(last.move.to[0]);
  let row = 8 - Number(last.move.to[1]);
  if (state.boardEl.classList.contains("flipped")) [col, row] = [7 - col, 7 - row];
  const icon = document.createElement("div");
  icon.id = "move-coach-icon";
  icon.className = "mc-badge";
  icon.innerHTML = iconImg(last.cls);
  Object.assign(icon.style, {
    width: `${(ICON_SIZE / 8) * 100}%`,
    height: `${(ICON_SIZE / 8) * 100}%`,
    left: `${((col + ICON_CENTER_X) / 8) * 100}%`,
    top: `${((row + ICON_CENTER_Y) / 8) * 100}%`,
  });
  if (getComputedStyle(state.boardEl).position === "static") state.boardEl.style.position = "relative";
  state.boardEl.appendChild(icon);
}

// Chess.com-style evaluation bar left of the board. White's share is its
// winning chance (the same formula the labels use), and the number sits at
// the end of whichever side is ahead.
function drawEvalBar() {
  let bar = document.getElementById("move-coach-eval");
  if (!state.enabled || !state.showEval || !state.boardEl) return bar?.remove();
  if (bar?.parentElement !== state.boardEl) {
    bar?.remove();
    bar = document.createElement("div");
    bar.id = "move-coach-eval";
    bar.innerHTML = '<div class="mc-eval-fill"></div><span class="mc-eval-text"></span>';
    if (getComputedStyle(state.boardEl).position === "static") state.boardEl.style.position = "relative";
    state.boardEl.appendChild(bar);
  }
  const fen = state.tracker.fen;
  const value = fen && state.positions.get(positionKey(fen));
  if (!value) return; // still being analysed: keep showing the last evaluation
  const { result, mate, cp } = value;
  const whiteShare = result ? { "1-0": 100, "0-1": 0 }[result] ?? 50 : mate ? (mate > 0 ? 100 : 0) : whiteWinPercent(cp);
  const whiteAhead = result ? result !== "0-1" : mate ? mate > 0 : cp >= 0;
  const flipped = state.boardEl.classList.contains("flipped");
  bar.classList.toggle("mc-flipped", flipped);
  bar.querySelector(".mc-eval-fill").style.height = `${whiteShare}%`;
  const text = bar.querySelector(".mc-eval-text");
  text.textContent = result ?? (mate ? `M${Math.abs(mate)}` : (Math.abs(cp) / 100).toFixed(1));
  text.className = `mc-eval-text ${whiteAhead ? "mc-white" : "mc-black"} ${whiteAhead !== flipped ? "mc-bottom" : "mc-top"}`;
}

function hintsAllowed() {
  if (HINT_PAGES.test(location.pathname)) return true;
  const opponent = document.querySelector(OPPONENT_NAME)?.textContent.trim().toLowerCase();
  return !!opponent && opponent === state.botName.toLowerCase();
}

// Your Brilliant move(s) in the current position, like "Nxe5" or "Nxe5 or
// Bxf7+", or "" when there's none or it isn't your turn.
function brilliantHint() {
  const fen = state.tracker.fen;
  if (!state.enabled || !state.showHints || !state.boardEl || !fen) return "";
  if (fen.split(" ")[1] !== yourColor() || !hintsAllowed()) return "";
  return (state.positions.get(positionKey(fen))?.brilliant ?? []).join(" or ");
}

// The toolbar icon shows "!!" while the hint is up (set by background.js).
function drawBadge(hint) {
  if (hint === state.badge || !chrome.runtime?.id) return;
  state.badge = hint;
  chrome.runtime.sendMessage({ type: "hint", hint }).catch(() => {});
}

function renderRow(entry) {
  const { move } = entry;
  const fullmove = move.before.split(" ")[5];
  const number = move.color === "w" ? `${fullmove}.` : `${fullmove}…`;
  let label = "";
  if (entry.error) label = `<span class="mc-tag mc-error" title="${escapeHtml(entry.error)}">Engine error</span>`;
  else if (entry.cls) label = `<span class="mc-tag mc-${entry.cls.key}">${iconImg(entry.cls)}${entry.cls.label}</span>`;
  else if (!entry.skipped) label = `<span class="mc-tag mc-pending">…</span>`;
  const note = entry.bestSan ? `best ${entry.bestSan}` : entry.opening ?? "";
  const noteHtml = note ? `<span class="mc-note" title="${escapeHtml(note)}">${escapeHtml(note)}</span>` : "";
  return `<div class="mc-row"><span class="mc-num">${number}</span><b>${escapeHtml(move.san)}</b>${label}${noteHtml}</div>`;
}

function render() {
  const hint = brilliantHint();
  drawBadge(hint);
  let panel = document.getElementById("move-coach-panel");
  if (!state.enabled) return panel?.remove();
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "move-coach-panel";
    document.body.appendChild(panel);
  }
  const fmt = (a) => (a === null ? "–" : a.toFixed(1));
  const rows = state.entries.map(renderRow).reverse().join("");
  const hintHtml = hint
    ? `<div class="mc-hint">${iconImg(CLASSES.brilliant)}Brilliant move: <b>${escapeHtml(hint)}</b></div>`
    : "";
  panel.innerHTML = `
    <div class="mc-head">Move Coach
      <span class="mc-acc">⚪ ${fmt(accuracy("w"))} · ⚫ ${fmt(accuracy("b"))}</span>
    </div>
    ${hintHtml}
    <div class="mc-list">${rows || '<div class="mc-empty">Play or step through a move…</div>'}</div>`;
}

// --- Settings ---------------------------------------------------------------------

function setEnabled(enabled) {
  state.enabled = enabled;
  state.observer?.disconnect();
  clearInterval(state.watchdog);
  Object.assign(state, { observer: null, watchdog: null, boardEl: null, tracker: new GameTracker(), entries: [], positions: new Map() });
  if (enabled) {
    chrome.runtime.sendMessage({ type: "warmup" }).catch(() => {}); // load the engine before the first move
    attach();
    state.watchdog = setInterval(attach, 1000); // Chess.com swaps the board element when you change pages
  }
  drawBoardIcon();
  drawEvalBar();
  render();
}

chrome.storage.local.get(["enabled", "opponentOnly", "showEval", "showHints", "botName"]).then((data) => {
  state.opponentOnly = !!data.opponentOnly;
  state.showEval = data.showEval !== false;
  state.showHints = data.showHints !== false;
  state.botName = data.botName ?? "";
  setEnabled(!!data.enabled);
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.opponentOnly) state.opponentOnly = !!changes.opponentOnly.newValue;
  if (changes.showEval) {
    state.showEval = changes.showEval.newValue !== false;
    drawEvalBar();
  }
  if (changes.showHints) state.showHints = changes.showHints.newValue !== false;
  if (changes.botName) state.botName = changes.botName.newValue ?? "";
  if (changes.showHints || changes.botName) render();
  if (changes.enabled) setEnabled(!!changes.enabled.newValue);
});
