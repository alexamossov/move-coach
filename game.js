// game.js
// Follows the game on Chess.com's board. The page only shows where the pieces
// stand, so the real game (castling rights, en passant, move numbers) is kept
// in chess.js, and every new board is matched to the legal move(s) that lead
// to it. Takebacks and jumps around the move list are handled too.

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
  }

  get fen() {
    return this.moves.length ? this.moves.at(-1).after : this.start;
  }

  // Feeds the board's current placement. Returns what changed:
  // { added: [moves] }, { keep: n } (takeback to the first n moves),
  // { restarted: true }, or null when nothing did.
  update(placement) {
    if (placement === this.placement) return null;
    this.placement = placement;
    const from = this.start ? [this.fen] : this.candidates;
    const forward = (depth) => {
      for (const fen of from) {
        const moves = movesTo(fen, placement, depth);
        if (moves) return this.extend(fen, moves);
      }
      return null;
    };
    // Two moves at once happens with premoves; check takebacks first, since a
    // takeback of two moves can look like two moves that undo each other.
    return forward(1) ?? this.takeBack(placement) ?? forward(2) ?? this.restart(placement);
  }

  extend(fromFen, moves) {
    if (!this.start) {
      this.start = fromFen; // the move tells us who was to move
      this.candidates = null;
    }
    this.moves.push(...moves);
    return { added: moves };
  }

  // The board is back at an earlier position of this game: a takeback, or
  // stepping back through the move list.
  takeBack(placement) {
    for (let keep = this.moves.length - 1; keep >= 0; keep--) {
      const fen = keep ? this.moves[keep - 1].after : this.start;
      if (placementOf(fen) === placement) {
        this.moves.length = keep;
        return { keep };
      }
    }
    return null;
  }

  // Somewhere unrelated (a new game, or a jump in the move list): start over.
  restart(placement) {
    this.moves = [];
    if (placement === placementOf(START_FEN)) {
      this.start = START_FEN;
      this.candidates = null;
    } else {
      // Who is to move only becomes clear with the next move.
      const castling = guessCastling(placement);
      this.start = null;
      this.candidates = ["w", "b"].map((side) => `${placement} ${side} ${castling} - 0 1`).filter(isPossible);
    }
    return { restarted: true };
  }
}
