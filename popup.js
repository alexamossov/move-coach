const DEFAULTS = { enabled: false, opponentOnly: false, showEval: true, showHints: true, botName: "" };
const inputs = Object.keys(DEFAULTS).map((id) => document.getElementById(id));
const prop = (input) => (input.type === "checkbox" ? "checked" : "value");

chrome.storage.local.get(Object.keys(DEFAULTS)).then((data) => {
  inputs.forEach((input) => (input[prop(input)] = data[input.id] ?? DEFAULTS[input.id]));
});

inputs.forEach((input) =>
  input.addEventListener("input", () => {
    const value = input[prop(input)];
    chrome.storage.local.set({ [input.id]: typeof value === "string" ? value.trim() : value });
  })
);
