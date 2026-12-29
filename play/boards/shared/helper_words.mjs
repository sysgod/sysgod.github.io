// Small words and counts of the assistant on a board that the service, the page and the gates share. A leaf: no imports, so the kinds of
// objects may take it.
export const MODEL_NAMES = { auto: "Сама выберет", quick: "Быстрая", usual: "Обычная", strong: "Сильная, дороже" };
// What the assistant makes, by the names of helper_formats.mjs, as a person reads them.
export const MAKES = { notes: "Стикеры", doc: "Документ", table: "Таблица", kanban: "Канбан", timeline: "План по датам",
  journey: "Путь игрока",
  matrix: "Матрица 2×2", scheme: "Схема", process: "Процесс BPMN", mind: "Карта мыслей", slides: "Слайды", screens: "Экраны",
    widget: "Свой виджет",
  activity: "Вопрос или тест", picture: "Картинка", board: "Доска целиком" };
// The same in the middle of a sentence: «процесс BPMN», not «процесс bpmn».
export const makesInWords = name => (MAKES[name] || MAKES.doc).replace(/^./, letter => letter.toLowerCase());
export const STEP_MAKES = Object.keys(MAKES).filter(name => name !== "board");
export const BACK_MS = 24 * 3600000;

// Steps one after another: "$1.id" in the arguments of a later one means the field `id` of the answer of the first.
export const withAnswers = (given, answers) => Object.fromEntries(Object.entries(given).map(([name, value]) => {
  const [, number, field] = typeof value === "string" ? value.match(/^\$(\d+)\.(\w+)$/) || [] : [];
  return [name, number ? answers[number - 1]?.[field] ?? value : value];
}));

// The words of a sound as they lie in `soundWords`: one line of speech = «second|words».
export const linesToWords = lines => lines.map(({ from = 0, text }) =>
  `${Math.max(0, Math.round(from))}|${String(text).replace(/\s+/g, " ").trim()}`)
  .filter(line => !line.endsWith("|")).join("\n").slice(0, 100000);
export const wordsToLines = words => String(words || "").split("\n").map(line => line.match(/^(\d+)\|(.+)$/)).filter(Boolean)
  .map(([, second, text]) => ({ second: Number(second), text }));

// What is heard now: the last line that began before this second.
export const lineAt = (lines, second) => lines.filter(line => line.second <= second + 0.3).at(-1) || null;

const two = number => String(number).padStart(2, "0");
const stamp = second => `${two(Math.floor(second / 3600))}:${two(Math.floor(second / 60) % 60)}:${two(Math.floor(second % 60))}.000`;
// The same as subtitles for a player of the browser. A line stays until the next one, but not longer than seven seconds.
export function linesToTitles(lines) {
  return `WEBVTT\n\n${lines.map((line, index) => {
    const end = Math.min(line.second + 7, lines[index + 1]?.second ?? Infinity);
    return `${stamp(line.second)} --> ${stamp(Math.max(line.second + 1, end))}\n${line.text.replaceAll("-->", "→").replaceAll("<", "‹")}`;
  }).join("\n\n")}\n`;
}

// The order in which the steps of a chain work, from this one on. lines: [{ from, to }] between steps. A ring is cut where it closes.
export function chainFrom(start, lines) {
  const order = [];
  const seen = new Set();
  const visit = step => {
    if (seen.has(step)) {
      return;
    }
    seen.add(step);
    lines.filter(line => line.from === step).forEach(line => visit(line.to));
    order.unshift(step);
  };
  visit(start);
  return order;
}
