// offscreen.js
// The extension's engine room. Answers rating requests relayed by
// background.js with the engine's analysis of the positions before and after
// the move and, while the game is still in the opening, whether it's book.

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const engine = new Engine();
const book = new Book();
book.explore(START_FEN); // most games start here, so have it ready

async function rate({ before, after, san, checkBook }) {
  const bookInfo = checkBook
    ? book.lookup(before, san, after).then((info) => {
        if (info.inBook) book.explore(after); // the next move's book check needs it
        return info;
      })
    : null;
  const [analysisBefore, analysisAfter, bookResult] = await Promise.all([
    engine.analyse(before),
    engine.analyse(after),
    bookInfo,
  ]);
  engine.predictReplies(after, analysisAfter);
  return { before: analysisBefore, after: analysisAfter, book: bookResult };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== "offscreen" || msg.type !== "rate") return;
  rate(msg).then(sendResponse, (err) => sendResponse({ error: err.message }));
  return true; // respond asynchronously
});
