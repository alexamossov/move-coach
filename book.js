// book.js
// Decides whether a move is "Book": played at least MIN_GAMES times in master
// games, according to Lichess's masters opening explorer (over-the-board games
// between strong players). If Lichess can't be reached it falls back to
// openings.json, Lichess's open-source list of named opening lines.
// Uses positionKey() from engine.js.

const EXPLORER_URL = "https://explorer.lichess.ovh/masters";
const MIN_GAMES = 5;
const EXPLORER_TIMEOUT_MS = 2000;
const RATE_LIMIT_PAUSE_MS = 60_000; // Lichess asks clients to wait a minute after HTTP 429

const stripChecks = (san) => san.replace(/[+#]/g, "");
// openings.json is keyed by placement and side to move.
const namedKey = (fen) => fen.split(" ").slice(0, 2).join(" ");

class Book {
  constructor() {
    this.named = fetch("openings.json").then((r) => r.json());
    this.stats = new Map(); // position key -> Promise<explorer reply, or null>
    this.pausedUntil = 0;
  }

  // Lichess's master-game statistics for a position, or null if unavailable.
  explore(fen) {
    const key = positionKey(fen);
    if (!this.stats.has(key)) {
      const reply = this.fetchStats(fen).catch(() => {
        this.stats.delete(key); // try again next time
        return null;
      });
      this.stats.set(key, reply);
    }
    return this.stats.get(key);
  }

  async fetchStats(fen) {
    if (Date.now() < this.pausedUntil) throw new Error("explorer paused after rate limiting");
    const url = `${EXPLORER_URL}?fen=${encodeURIComponent(fen)}&moves=50&topGames=0`;
    const res = await fetch(url, { signal: AbortSignal.timeout(EXPLORER_TIMEOUT_MS) });
    if (res.status === 429) this.pausedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
    if (!res.ok) throw new Error(`explorer HTTP ${res.status}`);
    return res.json();
  }

  // { inBook, opening } for the move `san` from `fenBefore`, reaching `fenAfter`.
  async lookup(fenBefore, san, fenAfter) {
    const [named, stats] = await Promise.all([this.named, this.explore(fenBefore)]);
    const namedOpening = named[namedKey(fenAfter)] ?? null;
    if (!stats) return { inBook: namedOpening !== null, opening: namedOpening };
    const entry = stats.moves.find((m) => stripChecks(m.san) === stripChecks(san));
    const games = entry ? entry.white + entry.draws + entry.black : 0;
    const opening = entry?.opening?.name ?? namedOpening ?? stats.opening?.name ?? null;
    return { inBook: games >= MIN_GAMES, opening };
  }
}
