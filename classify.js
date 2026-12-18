// classify.js
// Turns Stockfish's analysis of the positions before and after a move into a
// Chess.com-style label. Pure functions (no DOM or messaging), so they can be
// tested on their own. Uses Chess from game.js.
//
// An analysis is { lines: [{ move, cp }, ...] }: the engine's top two lines,
// cp from White's point of view (mates are about ±10000).

const CLASSES = {
  book: { key: "book", label: "Book" },
  forced: { key: "forced", label: "Forced" },
  brilliant: { key: "brilliant", label: "Brilliant" },
  great: { key: "great", label: "Great Find" },
  miss: { key: "miss", label: "Miss" },
  tricky: { key: "tricky", label: "Tricky" },
  best: { key: "best", label: "Best" },
  excellent: { key: "excellent", label: "Excellent" },
  good: { key: "good", label: "Good" },
  inaccuracy: { key: "inaccuracy", label: "Inaccuracy" },
  mistake: { key: "mistake", label: "Mistake" },
  blunder: { key: "blunder", label: "Blunder" },
};

// Win-% the move gave away (mover's point of view) -> label.
const LOSS_THRESHOLDS = [
  [2, "excellent"],
  [5, "good"],
  [10, "inaccuracy"],
  [20, "mistake"],
  [Infinity, "blunder"],
];

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const opponentOf = (color) => (color === "w" ? "b" : "w");

function whiteWinPercent(cp) {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

function winPercentFor(color, cp) {
  const white = whiteWinPercent(cp);
  return color === "w" ? white : 100 - white;
}

// Gap in win-% between an analysis's best and second-best line, for `color`.
// A large gap means only one move keeps the evaluation.
function onlyMoveGap(analysis, color) {
  const [first, second] = analysis.lines;
  if (!first || !second) return 0;
  return winPercentFor(color, first.cp) - winPercentFor(color, second.cp);
}

// Static exchange evaluation: the most material the side to move can win by
// capturing on `square`, taking with the cheapest piece first and stopping
// whenever going on would lose material.
function exchangeGain(chess, square) {
  const captures = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured);
  if (!captures.length) return 0;
  const order = (m) => (m.piece === "k" ? 100 : PIECE_VALUES[m.piece]); // the king takes last
  const cheapest = captures.reduce((a, b) => (order(b) < order(a) ? b : a));
  chess.move(cheapest);
  const gain = PIECE_VALUES[cheapest.captured] - exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

// A sacrifice: the opponent can now win the moved piece for at least two
// points more than the move itself captured (or gained by promoting).
function isSacrifice(move) {
  const gained =
    (move.captured ? PIECE_VALUES[move.captured] : 0) + (move.promotion ? PIECE_VALUES[move.promotion] - 1 : 0);
  return exchangeGain(new Chess(move.after), move.to) - gained >= 2;
}

// A Brilliant move: a sacrifice that gives away at most 2 win-%, played when
// the game wasn't already won, and not leaving the mover clearly worse.
function isBrilliant(move, winBefore, winAfter) {
  return winBefore - winAfter <= 2 && winBefore < 95 && winAfter >= 40 && isSacrifice(move);
}

// The moves among the engine's top lines for `fen` that would be rated
// Brilliant if played, as chess.js Moves.
function brilliantMoves(fen, analysis) {
  const best = analysis.lines[0];
  if (!best || new Chess(fen).moves().length === 1) return []; // game over, or a Forced move
  const mover = fen.split(" ")[1];
  const winBefore = winPercentFor(mover, best.cp);
  const found = [];
  for (const { move: uci, cp } of analysis.lines) {
    const move = new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (isBrilliant(move, winBefore, winPercentFor(mover, cp))) found.push(move);
  }
  return found;
}

// Only moves that are easy to see, so they don't count as a Great Find:
// getting out of check, recapturing, or taking a piece nobody defends.
function isObvious(move, previous) {
  const before = new Chess(move.before);
  if (before.isCheck()) return true;
  if (!move.captured) return false;
  if (previous?.to === move.to) return true;
  return !before.isAttacked(move.to, opponentOf(move.color));
}

// Labels a move (a chess.js Move with .before/.after FENs).
//   previous: { key, to } of the opponent's move just before, if it was rated
//   book: { inBook } from the opening book, or null if not checked
// Returns { cls, loss, bestMove }; bestMove is the engine's choice in UCI
// when the played move wasn't it.
function classifyMove({ move, before, after, previous, book }) {
  const mover = move.color;
  const bestLine = before.lines[0];
  const cpBefore = bestLine ? bestLine.cp : 0;
  let cpAfter = after.lines[0]?.cp;
  if (cpAfter === undefined) {
    // No legal moves left: checkmate or stalemate.
    cpAfter = new Chess(move.after).isCheckmate() ? (mover === "w" ? 10000 : -10000) : 0;
  }
  const winBefore = winPercentFor(mover, cpBefore);
  const winAfter = winPercentFor(mover, cpAfter);
  const loss = Math.max(0, winBefore - winAfter);
  const isBest = bestLine?.move === move.from + move.to + (move.promotion ?? "");
  const result = (key) => ({ cls: CLASSES[key], loss, bestMove: isBest ? null : bestLine?.move ?? null });

  if (book?.inBook) return result("book");
  if (new Chess(move.before).moves().length === 1) return result("forced");
  if (isBrilliant(move, winBefore, winAfter)) return result("brilliant");
  if (isBest && onlyMoveGap(before, mover) >= 10 && !isObvious(move, previous)) return result("great");
  if (loss >= 5 && ["mistake", "blunder"].includes(previous?.key)) return result("miss");
  // A quiet good move that leaves the opponent only one reply that holds.
  const quiet = !move.captured && !move.san.includes("+");
  if (loss <= 2 && quiet && onlyMoveGap(after, opponentOf(mover)) >= 15) return result("tricky");
  if (isBest) return result("best");
  return result(LOSS_THRESHOLDS.find(([max]) => loss <= max)[1]);
}

// Lichess's per-move accuracy formula.
function moveAccuracy(loss) {
  return Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
}
