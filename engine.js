// engine.js
// Stockfish 19 (lite NNUE, WebAssembly) behind one call:
//   engine.analyse(fen) -> Promise<{ lines: [{ move, cp }, ...] }>
// giving the top two lines, scored from White's point of view. Searches run one at a time and are cached per position. While the
// engine would otherwise wait for the next move, it analyses the positions
// after the two replies it expects, so a predicted move is rated instantly.

const DEPTH = 18;
const MAX_TIME_MS = 700;
const HASH_MB = 64;
const CACHE_SIZE = 2000;

// The multi-threaded build needs SharedArrayBuffer, which the manifest's
// cross-origin isolation settings make available to extension pages.
const MULTI_THREADED = self.crossOriginIsolated;
const THREADS = MULTI_THREADED ? Math.max(1, Math.min(navigator.hardwareConcurrency - 1, 8)) : 1;

// Positions are cached by placement, side to move, castling and en passant;
// the move counters don't change the evaluation.
const positionKey = (fen) => fen.split(" ").slice(0, 4).join(" ");

// Engine scores are from the side to move; convert to White's view. Mates
// also count as ±10000 centipawns, a little less the further away they are;
// `mate` is the number of moves to mate (positive when White mates), or null.
function whiteScore(fen, kind, value) {
  const sign = fen.split(" ")[1] === "w" ? 1 : -1;
  if (kind === "cp") return { cp: sign * value, mate: null };
  const cp = value === 0 ? -10000 : Math.sign(value) * (10000 - Math.abs(value) * 10);
  return { cp: sign * cp, mate: sign * value };
}

class Engine {
  constructor() {
    this.cache = new Map(); // position key -> { promise, job }; job is null once finished
    this.queue = []; // searches waiting to run
    this.job = null; // the search running now
    this.error = null; // set if Stockfish fails
    const file = MULTI_THREADED ? "stockfish-19-lite.js" : "stockfish-19-lite-single.js";
    this.worker = new Worker(`vendor/stockfish/${file}`);
    this.worker.onmessage = ({ data }) => this.onLine(data);
    this.worker.onerror = (e) => this.fail(new Error(`Stockfish failed: ${e.message}`));
    this.send(
      "uci",
      `setoption name Threads value ${THREADS}`,
      `setoption name Hash value ${HASH_MB}`,
      "setoption name MultiPV value 2",
      "isready"
    );
  }

  send(...commands) {
    for (const command of commands) this.worker.postMessage(command);
  }

  analyse(fen, { speculative = false } = {}) {
    if (this.error) return Promise.reject(this.error);
    const key = positionKey(fen);
    const cached = this.cache.get(key);
    if (!speculative) {
      // A real request: if this position was predicted, keep that search;
      // searches for the other predictions are no longer needed.
      if (cached?.job) cached.job.speculative = false;
      this.dropSpeculation();
    }
    if (cached) {
      this.cache.delete(key); // refresh its place in the least-recently-used order
      this.cache.set(key, cached);
      return cached.promise;
    }
    const job = { fen, key, speculative, lines: [] };
    const promise = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
    promise.catch(() => {}); // a discarded prediction rejects with nobody listening
    this.cache.set(key, { promise, job });
    this.evictOld();
    this.queue.push(job);
    this.next();
    return promise;
  }

  dropSpeculation() {
    for (const job of this.queue.filter((j) => j.speculative)) this.discard(job);
    this.queue = this.queue.filter((j) => !j.speculative);
    if (this.job?.speculative && !this.job.stopping) {
      this.job.stopping = true;
      this.send("stop");
    }
  }

  discard(job) {
    this.cache.delete(job.key);
    job.reject(new Error("prediction discarded"));
  }

  // Once the engine is idle, analyse the positions after the two replies it
  // expects to `fen`, so the actual reply is likely already done.
  predictReplies(fen, { lines }) {
    if (this.job || this.queue.length) return; // newer requests are waiting
    for (const { move } of lines) {
      const chess = new ChessLib.Chess(fen);
      chess.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
      this.analyse(chess.fen(), { speculative: true });
    }
  }

  next() {
    if (this.job || !this.queue.length) return;
    this.job = this.queue.shift();
    this.send(`position fen ${this.job.fen}`, `go depth ${DEPTH} movetime ${MAX_TIME_MS}`);
  }

  onLine(line) {
    const job = this.job;
    if (!job || typeof line !== "string") return;
    if (line.startsWith("info") && line.includes(" multipv ")) {
      const pv = Number(line.match(/ multipv (\d+)/)[1]);
      const score = line.match(/ score (cp|mate) (-?\d+)/);
      const move = line.match(/ pv (\S+)/);
      if (score && move) job.lines[pv - 1] = { move: move[1], ...whiteScore(job.fen, score[1], Number(score[2])) };
    } else if (line.startsWith("bestmove")) {
      this.job = null;
      this.finish(job);
      this.next();
    }
  }

  finish(job) {
    if (job.stopping) {
      job.stopping = false;
      if (job.speculative) return this.discard(job);
      // It was requested for real while being stopped: search it properly.
      job.lines = [];
      this.queue.unshift(job);
      return;
    }
    const entry = this.cache.get(job.key);
    if (entry) entry.job = null;
    job.resolve({ lines: job.lines.filter(Boolean) });
  }

  evictOld() {
    for (const [key, entry] of this.cache) {
      if (this.cache.size <= CACHE_SIZE) break;
      if (!entry.job) this.cache.delete(key); // never evict a search still running
    }
  }

  fail(error) {
    this.error = error;
    for (const job of [this.job, ...this.queue]) {
      if (!job) continue;
      this.cache.delete(job.key);
      job.reject(error);
    }
    this.job = null;
    this.queue = [];
  }
}
