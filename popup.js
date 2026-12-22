const DEFAULTS = { enabled: false, opponentOnly: false, showEval: true, showHints: false };
const inputs = Object.keys(DEFAULTS).map((id) => document.getElementById(id));

chrome.storage.local.get(Object.keys(DEFAULTS)).then((data) => {
  inputs.forEach((input) => (input.checked = data[input.id] ?? DEFAULTS[input.id]));
});

inputs.forEach((input) => input.addEventListener("change", () => chrome.storage.local.set({ [input.id]: input.checked })));
