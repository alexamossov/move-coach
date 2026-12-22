// game.js
// Follows the game on Chess.com's board. The page only shows where the pieces
// stand, so the real game (castling rights, en passant, move numbers) is kept
// in chess.js, and every new board is matched to the legal move(s) that lead
// to it. Takebacks, premoves and stepping through the move list are handled too.

const { Chess } = ChessLib;
const FILES = "abcdefgh";
const PIECE_RE = /\b([wb])([pnbrqk])\b/;
const SQUARE_RE = /\bsquare-([1-8])([1-8])\b/;
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const placementOf = (fen) => fen.split(" ")[0];
// Same key the engine caches by: the move counters don't change the evaluation.
const positionKey = (fen) => fen.split(" ").slice(0, 4).join(" ");

function getBoardEl() {
  return document.querySelector("wc-chess-board, chess-board");
}

// Placement part of a FEN for the pieces on the board element, or null.
// Each piece is a <div class="piece wp square-52">: white pawn on e2.
function readPlacement(boardEl) {
  const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
  let pieces = 0;
  for (const el of boardEl.querySelectorAll(".piece")) {
    const piece = el.className.match(PIECE_RE);
    const square = el.className.match(SQUARE_RE);
    if (!piece || !square) continue;
    grid[8 - square[2]][square[1] - 1] = piece[1] === "w" ? piece[2].toUpperCase() : piece[2];
    pieces++;
  }
  if (!pieces) return null;
  return grid.map((row) => row.map((p) => p ?? "1").join("").replace(/1+/g, (run) => run.length)).join("/");
}

// Who made the last move, from Chess.com's highlight of its two squares: one
// is empty now, the other holds the piece that moved. Null when unclear.
function lastMover(boardEl) {
  const squares = [...boardEl.querySelectorAll(".highlight")].map((el) => el.className.match(SQUARE_RE)?.[0]);
  if (squares.length !== 2 || !squares.every(Boolean)) return null;
  const colors = squares.flatMap((square) => boardEl.querySelector(`.piece.${square}`)?.className.match(PIECE_RE)?.[1] ?? []);
  return colors.length === 1 ? colors[0] : null;
}

// When we start following a game in the middle, castling rights are guessed
// from the king and rook home squares; from then on chess.js tracks them.
function guessCastling(placement) {
  const rows = placement.split("/").map((row) => row.replace(/\d/g, (n) => ".".repeat(n)));
  const at = (square) => rows[8 - square[1]][FILES.indexOf(square[0])];
  let rights = "";
  if (at("e1") === "K" && at("h1") === "R") rights += "K";
  if (at("e1") === "K" && at("a1") === "R") rights += "Q";
  if (at("e8") === "k" && at("h8") === "r") rights += "k";
  if (at("e8") === "k" && at("a8") === "r") rights += "q";
  return rights || "-";
}

// A position can only arise if the side that just moved isn't in check.
function isPossible(fen) {
  try {
    const otherSideToMove = fen.replace(/ ([wb]) /, (_, side) => (side === "w" ? " b " : " w "));
    return !new Chess(otherSideToMove).isCheck();
  } catch {
    return false; // not a valid position at all, e.g. a king is missing
  }
}

// The legal move (depth 1) or pair of moves (depth 2) from `fen` that leads
// to `placement`, as chess.js Move objects, or null if there is none.
function movesTo(fen, placement, depth) {
  for (const move of new Chess(fen).moves({ verbose: true })) {
    if (depth === 1) {
      if (placementOf(move.after) === placement) return [move];
    } else {
      const reply = movesTo(move.after, placement, 1);
      if (reply) return [move, ...reply];
    }
  }
  return null;
}

class GameTracker {
  constructor() {
    this.placement = placementOf(START_FEN);
    this.start = START_FEN; // null while the side to move is unknown...
    this.candidates = null; // ...and these are the two possible start FENs
    this.moves = []; // chess.js Moves played since `start` (each has .before and .after)
    this.ply = 0; // how many of them the board shows: fewer while you step back
  }

  // The position after the first n moves.
  fenAt(n) {
    return n ? this.moves[n - 1].after : this.start;
  }

  // The position on the board.
  get fen() {
    return this.fenAt(this.ply);
  }

  // The board shows an earlier position: you're stepping back through the
  // move list, or there was a takeback (the two look the same until a new
  // move is played from there).
  get browsing() {
    return this.ply < this.moves.length;
  }

  // Feeds the board's current placement, and who made the last move if known
  // (see lastMover). Returns null when nothing changed, else { keep, added,
  // earlier }: the first `keep` moves still stand, `added` were just played
  // after them, and `earlier` is a move from before the ones we knew.
  update(placement, mover = null) {
    if (placement === this.placement) return null;
    this.placement = placement;
    // New moves follow the latest position or, after a takeback or on the
    // analysis board, the one you stepped back to.
    const from = this.start ? [...new Set([this.fenAt(this.moves.length), this.fen])] : this.candidates;
    const play = (depth) => {
      for (const fen of from) {
        const moves = movesTo(fen, placement, depth);
        if (moves) return this.extend(fen, moves);
      }
      return null;
    };
    // Usually it's a new move, but while you step through the move list it's
    // another position of the game. Two moves at once happen with premoves;
    // they're tried last, since going back two moves can look like two moves
    // that undo each other.
    const step = this.browsing ? this.goTo(placement) ?? play(1) : play(1) ?? this.goTo(placement);
    return step ?? this.addBefore(placement) ?? play(2) ?? this.restart(placement, mover);
  }

  extend(fromFen, moves) {
    if (!this.start) {
      this.start = fromFen; // the move tells us who was to move
      this.candidates = null;
    }
    const keep = fromFen === this.fenAt(this.moves.length) ? this.moves.length : this.ply;
    this.moves.length = keep; // played from an earlier position: the rest is gone
    this.moves.push(...moves);
    this.ply = this.moves.length;
    return { keep, added: moves };
  }

  // The board shows another position of this game. A position that occurs
  // more than once counts as the one nearest to where the board was.
  goTo(placement) {
    if (!this.start) return null;
    let found = null;
    for (let n = 0; n <= this.moves.length; n++) {
      if (placementOf(this.fenAt(n)) !== placement) continue;
      if (found === null || Math.abs(n - this.ply) < Math.abs(found - this.ply)) found = n;
    }
    if (found === null) return null;
    this.ply = found;
    return { keep: this.moves.length, added: [] };
  }

  // The board shows the position before the first move we know: you're stepping
  // back through moves played before we joined the game. That move is added
  // first, and the moves are numbered again from it.
  addBefore(placement) {
    if (!this.start || this.start === START_FEN) return null;
    const side = this.start.split(" ")[1] === "w" ? "b" : "w";
    const fen = `${placement} ${side} ${guessCastling(placement)} - 0 1`;
    if (!isPossible(fen)) return null;
    const [move] = movesTo(fen, placementOf(this.start), 1) ?? [];
    if (!move) return null;
    try {
      const chess = new Chess(fen);
      this.moves = [move, ...this.moves].map((m) => chess.move(m.san));
    } catch {
      return null; // the later moves don't follow from it (castling rights guessed differently)
    }
    this.start = fen;
    this.ply = 0;
    return { keep: this.moves.length - 1, added: [], earlier: this.moves[0] };
  }

  // Somewhere unrelated (a new game, or a jump in the move list): start over.
  restart(placement, mover) {
    this.moves = [];
    this.ply = 0;
    if (placement === placementOf(START_FEN)) {
      this.start = START_FEN;
      this.candidates = null;
    } else {
      // The side to move is the one that didn't make the highlighted last
      // move; without a highlight it becomes clear with the next move.
      const castling = guessCastling(placement);
      const fens = ["w", "b"].map((side) => `${placement} ${side} ${castling} - 0 1`).filter(isPossible);
      const hinted = fens.filter((fen) => mover && fen.split(" ")[1] !== mover);
      const options = hinted.length ? hinted : fens;
      this.start = options.length === 1 ? options[0] : null;
      this.candidates = this.start ? null : options;
    }
    return { keep: 0, added: [] };
  }
}
