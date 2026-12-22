# Move Coach

A Chrome extension that labels every move on a [Chess.com](https://www.chess.com) board the way Game Review does (Brilliant, Great Find, Best … Mistake, Blunder), live, while the game is played. Stockfish 19 runs inside your browser: no server, no account, no subscription.

![Move Coach on a test board, stepped back to Black's blunder in the Légal trap: labelled moves, accuracy, evaluation bar, the label on the board and a green arrow for the best move](docs/screenshot.png)

> [!WARNING]
> **Fair play.** Engine help during a game against another person is cheating under Chess.com's Fair Play Policy and gets accounts closed. Move Coach is meant for games against computers or your own bot, the analysis board and reviewing finished games.

## Features

- **Live move labels**: all twelve Game Review classifications, in a panel and as an icon on the square the piece moved to.
- **Best-move arrows**: step back through the moves, and wherever the move played wasn't the best, a green arrow shows what was, as in Game Review. The move you're looking at is highlighted in the panel.
- **Evaluation bar** beside the board, turning with it when the board is flipped.
- **Accuracy** for both sides, with Lichess's formula.
- **Opening book** from the Lichess masters database, with opening names.
- **Fast**: while you think, the engine already analyses the replies it expects, so most moves are labelled within a few dozen milliseconds.
- Follows takebacks, premoves, flipped boards and stepping through the move list, also in a game it joined partway (stepping back fills in the earlier moves).

## Install

1. Download this repository (**Code → Download ZIP**, then unzip it) or `git clone` it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the folder.
3. Pin Move Coach to the toolbar, open a board on Chess.com, click the icon and switch on **Rate moves**.

Needs Chrome 116 or newer. To update, replace the folder (or `git pull`), click ↻ on the extension in `chrome://extensions` and refresh the Chess.com tab.

## Settings

| Setting | |
|---|---|
| Rate moves | Turns Move Coach on or off. |
| Only rate opponent | Labels only the moves of the side at the top of the board. Your own moves still update the evaluation bar. |
| Evaluation bar | Shows or hides the bar. |

## How moves are labelled

Stockfish analyses the position before and after each move (depth 18 or 0.7 s, two best lines). Its scores become winning chances with Lichess's formula, and the first rule that fits gives the label:

| | Label | When |
|---|---|---|
| <img src="icons/book.png" width="20" alt=""> | Book | Played at least 5 times in master games (Lichess masters explorer; offline, a named opening line) |
| <img src="icons/forced.png" width="20" alt=""> | Forced | The only legal move |
| <img src="icons/brilliant.png" width="20" alt=""> | Brilliant | A sacrifice (the opponent can win at least 2 points more material than the move took) that gives away at most 2% winning chance, played when not already winning (below 95%) and leaving at least 40% |
| <img src="icons/great.png" width="20" alt=""> | Great Find | The best move, at least 10% better than the second best, and not an obvious one (getting out of check, recapturing, taking an undefended piece) |
| <img src="icons/miss.png" width="20" alt=""> | Miss | Gives away at least 5% right after the opponent's Mistake or Blunder |
| <img src="icons/tricky.png" width="20" alt=""> | Tricky | A quiet move (no capture or check) giving away at most 2% that leaves the opponent only one good reply |
| <img src="icons/best.png" width="20" alt=""> | Best | Stockfish's first choice |
| <img src="icons/excellent.png" width="20" alt=""> | Excellent | Gives away at most 2% |
| <img src="icons/good.png" width="20" alt=""> | Good | At most 5% |
| <img src="icons/inaccuracy.png" width="20" alt=""> | Inaccuracy | At most 10% |
| <img src="icons/mistake.png" width="20" alt=""> | Mistake | At most 20% |
| <img src="icons/blunder.png" width="20" alt=""> | Blunder | More than 20% |

Chess.com doesn't publish its exact rules, so these are close approximations, not the same algorithm.

## Privacy

All analysis happens on your computer. The only network requests are opening-book lookups to the Lichess explorer, which send the current position (as FEN) while the game is still in the opening. Nothing else leaves the browser.

## How it works

```
Chess.com tab                    extension
┌─────────────┐   move    ┌───────────────┐        ┌─────────────────────────────┐
│ game.js     │ ────────▶ │ background.js │ ─────▶ │ offscreen.html              │
│ classify.js │           │ relay, badge  │        │  engine.js  Stockfish 19    │
│ coach.js    │ ◀──────── │               │ ◀───── │  book.js    opening book    │
└─────────────┘  analysis └───────────────┘        └─────────────────────────────┘
```

- **game.js** reads the pieces from Chess.com's board element and works out which legal move (or pair of moves, for premoves) led there with chess.js, so castling rights, en passant and move numbers stay right. It tells stepping back through the move list apart from new moves, and recognises takebacks.
- **coach.js** asks for each move's analysis, labels it with **classify.js** and draws the panel, board icon, best-move arrow and evaluation bar.
- **engine.js** runs Stockfish in an offscreen extension page, because Chess.com's page can't run the WebAssembly engine itself. It uses several threads when it can, caches results per position, and while idle pre-analyses the two replies it expects next.
- **book.js** asks the Lichess masters explorer whether a move is book, and falls back to `openings.json` when Lichess can't be reached.

## Development

There's no build step: Chrome runs the extension straight from this folder. After a change, click ↻ on the extension in `chrome://extensions` and refresh the Chess.com tab.

```sh
npm install
npm test             # unit tests: game tracking and move labels
npm run test:e2e     # loads the extension into Chrome for Testing and plays test games
npm run icons        # redraws icons/*.png
npm run screenshot   # redraws docs/screenshot.png
```

The end-to-end tests play on a local page that imitates Chess.com's board (`tests/e2e/mock/board.html`), because Chess.com blocks automated browsers. Chrome for Testing is downloaded into `.cache/` the first time.

`vendor/` holds third-party code: `chess.js` is chess.js 1.4.0 bundled by esbuild into a script exposing `ChessLib`, and `stockfish/` is the Stockfish 19 lite build from the [`stockfish`](https://www.npmjs.com/package/stockfish) npm package, version 19.0.2.

## Credits and license

- [Stockfish](https://stockfishchess.org), GPL-3.0, compiled to WebAssembly by [stockfish.js](https://github.com/nmrugg/stockfish.js) (source code available there).
- [chess.js](https://github.com/jhlywa/chess.js) by Jeff Hlywa, BSD-2-Clause (`vendor/chess.js.LICENSE`).
- `openings.json` comes from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0), and book statistics from the [Lichess opening explorer](https://lichess.org/api#tag/Opening-Explorer).
- The label icons were drawn for this project (`tools/make-icons.mjs`).

Move Coach is free software under the GNU General Public License v3.0 or later; see [LICENSE](LICENSE). It is not affiliated with or endorsed by Chess.com.
