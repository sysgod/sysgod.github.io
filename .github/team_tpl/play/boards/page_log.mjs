// What the page notes about itself for a report of an error: the last mistakes, refused calls, lost connection. It lies in memory only and
// goes nowhere until the person sends it. Words of boards never come here: a call is noted by its name and its answer. A leaf: api.mjs uses
// it.
const MOST = 80;
const LETTERS = 300;
const lines = [];
// Addresses with a key of a link or a token never stay in the log.
const clean = text => String(text).replace(/\b(link|visit|embed|invite)([_/])[0-9a-f]{12,}[^\s"']*/g, "$1$2…").replace(/[0-9a-f]{24,}/g,
  "…").replace(/\s+/g, " ").slice(0, LETTERS);

export function note(kind, text) {
  lines.push(`${new Date().toISOString().slice(11, 23)} ${kind}: ${clean(text)}`);
  lines.length > MOST && lines.shift();
}

export const pageLog = () => lines.join("\n");

let isWatching = false;
export function watchPage() {
  if (isWatching) {
    return;
  }
  isWatching = true;
  addEventListener("error", event => note("ошибка",
    event.message ? `${event.message} (${String(event.filename).split("/").pop().split("?")[0]}:${event.lineno})` : "не загрузился файл"));
  addEventListener("unhandledrejection", event => note("ошибка", event.reason?.stack || event.reason));
  addEventListener("offline", () => note("связь", "пропала"));
  addEventListener("online", () => note("связь", "вернулась"));
  for (const name of ["error", "warn"]) {
    const usual = console[name].bind(console);
    console[name] = (...given) => {
      note(name === "error" ? "ошибка" : "замечание",
        given.map(entry => entry?.stack || (typeof entry === "object" ? entry?.message || "объект" : entry)).join(" "));
      usual(...given);
    };
  }
}
