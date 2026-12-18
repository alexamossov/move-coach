// background.js
// Content scripts can't run WebAssembly on chess.com's origin, so Stockfish
// lives in an offscreen extension page. This makes sure that page exists and
// relays rating requests to it. It also shows the Brilliant-move hint on the
// toolbar icon.

chrome.action.setBadgeBackgroundColor({ color: "#26c2a3" }); // Brilliant's teal

// One shared promise, so a request arriving while the page is still being
// created waits for it instead of messaging a page that isn't listening yet.
let offscreenReady = null;

function ensureOffscreen() {
  offscreenReady ??= (async () => {
    const existing = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
    if (existing.length) return;
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["WORKERS"],
      justification: "Run the Stockfish engine to rate chess moves",
    });
  })().catch((err) => {
    offscreenReady = null; // let the next request try again
    throw err;
  });
  return offscreenReady;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.target) return; // meant for the offscreen page
  if (msg.type === "hint") {
    const tabId = sender.tab.id;
    chrome.action.setBadgeText({ tabId, text: msg.hint ? "!!" : "" });
    chrome.action.setTitle({ tabId, title: msg.hint ? `Brilliant move: ${msg.hint}` : "Move Coach" });
    return;
  }
  if (msg.type === "warmup") {
    // Sent when rating is switched on, so the engine is loaded before the first move.
    ensureOffscreen().then(() => sendResponse({}), (err) => sendResponse({ error: String(err) }));
    return true;
  }
  if (msg.type === "rate") {
    ensureOffscreen()
      .then(() => chrome.runtime.sendMessage({ ...msg, target: "offscreen" }))
      .then(sendResponse, (err) => sendResponse({ error: String(err) }));
    return true; // respond asynchronously
  }
});
