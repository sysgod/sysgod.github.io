// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Columns the assistant fills (spec WK-03 «Помощник в таблицах»). Used by the service and by the page.
//   about Кратко: fill summary; when created          about Язык: fill translate английский
//   about Версия: fill fact номер версии игры         about Вывод: fill ask Что делать дальше?; docs; when every week mon at 09:00
import { isEvery, parseEvery } from "./schedule.js";
import { rowTitle } from "./tabledata.js";

export const FILL_KINDS = { summary: "Кратко о строке", fact: "Найти в тексте", tag: "Выбрать вариант", translate: "Перевести",
  ask: "Своя просьба" };
const NEEDS_WORDS = { fact: "что найти", translate: "на какой язык", ask: "просьбу" };
export const FILL_TYPES = ["text", "select", "multi", "status", "number", "date", "checkbox", "link", "email", "phone"];
export const FILL_TIMES = { "": "Только по кнопке", created: "Пустые ячейки, сам", changed: "И после изменения строки",
  every: "По расписанию" };
// What the assistant wrote itself and what the table counts is no reason to fill again.
const OWN_TYPES = ["edited", "editor", "created", "creator", "formula", "rollup", "button", "id"];

export function readFill(words) {
  const text = String(words || "").trim();
  const [kind] = text.split(/\s/, 1);
  if (!Object.hasOwn(FILL_KINDS, kind)) {
    throw new Error(`Чем заполнять: ${Object.keys(FILL_KINDS).join(", ")}`);
  }
  const rest = text.slice(kind.length).trim();
  if (NEEDS_WORDS[kind] && !rest) {
    throw new Error(`Напишите ${NEEDS_WORDS[kind]}: fill ${kind} ...`);
  }
  return { kind, words: rest };
}

export function checkFill(table, column) {
  const { about } = column;
  if (about.fill) {
    readFill(about.fill);
    if (!FILL_TYPES.includes(column.type) || column === table.columns[0]) {
      throw new Error(`Колонку «${column.name}» Мурка не заполняет: годятся текст, выбор, число, дата, галочка и ссылка`);
    }
  }
  if (about.when && !["created", "changed"].includes(about.when)) {
    if (!isEvery(about.when)) {
      throw new Error("when бывает: created, changed или every day at 09:00");
    }
    parseEvery(about.when);
  }
}

// A short mark of a text: only to see that something changed.
export function markOf(text) {
  let [first, second] = [0xdeadbeef, 0x41c6ce57];
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 2654435761);
    second = Math.imul(second ^ code, 1597334677);
  }
  return `${(first >>> 0).toString(36)}${(second >>> 0).toString(36)}`;
}

export const sourceColumns = table => table.columns.filter(column => !column.isDeleted && !column.about.fill);
export function rowMark(table, row) {
  const cells = sourceColumns(table).filter(column => !OWN_TYPES.includes(column.type)).map(column => row.cells[table.columns
    .indexOf(column)] || "");
  return markOf(cells.join("\u0001"));
}
export const tableMark = (table, column) => markOf(`${JSON.stringify(column.about)}${table.rows.map(row => rowMark(table, row)).join()}`);

// Which rows to ask about. known: title -> { mark, value }, what the assistant saw and wrote the last time.
// What a person wrote into the cell stays, only "all" asks about it again.
export function rowsToFill(table, column, { mode, known = new Map() }) {
  const at = table.columns.indexOf(column);
  return table.rows.filter(row => {
    const title = rowTitle(row);
    const cell = row.cells[at] || "";
    const last = known.get(title);
    if (!title) {
      return false;
    }
    if (mode === "all") {
      return true;
    }
    if (mode === "empty") {
      return !cell;
    }
    const isOurs = !cell || !!last && last.value === cell;
    if (mode === "every") {
      return isOurs;
    }
    return mode === "changed" ? isOurs && last?.mark !== rowMark(table, row) : !cell && !last;
  });
}
