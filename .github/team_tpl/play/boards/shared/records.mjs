// Records: one set of rows with fields, shown by any number of views. Three types of objects:
//   records   the set itself, without a place: fields `cell.c*`, options of a choice `cell.o*`, rules of colour `cell.w*`, stages
// `cell.g*`,
//             marks of dates `cell.m*`; every one has its own cells, so two people add fields at once and both stay
//   record    a row, without a place: `source` = the set, `text` = its name, `body` = its story, values `cell.<field>.*`
//   dataview  a widget that shows a set as a table, a kanban, a time line, a matrix or a path; it holds only its own look
// A row is an object, so its history, its trash, its talk and its undo are the same as of any sticky.
import { cellField, cellsOf, newKey } from "./cells.mjs";
import { newObjectId } from "./objects.mjs";
import { readFormula } from "./formula.mjs";

export const FIELD_KINDS = {
  text: "Текст", number: "Число", check: "Флажок", date: "Дата", select: "Выбор", multi: "Несколько из списка", person: "Человек",
  link: "Ссылка", updates: "Новости", files: "Файлы", formula: "Формула", depends: "Зависит от",
};
export const VIEW_KINDS = { table: "Таблица", kanban: "Канбан", timeline: "Лента", matrix: "Матрица", journey: "Путь" };
export const RECORD_LIMITS = { rows: 1000, fields: 50, options: 100, depth: 8, dataviews: 100, warnRows: 900 };
export const NAME = "name";
export const OPTION_COLORS = ["blue", "green", "yellow", "red", "violet", "orange", "teal", "pink", "gray"];
const DAY_MS = 86400000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const byOrder = (first, second) => (first.order ?? 0) - (second.order ?? 0) || (first.key < second.key ? -1 : 1);
export const byRow = (first, second) => (first.rowAt ?? 0) - (second.rowAt ?? 0) || (first.id < second.id ? -1 : 1);

// ---------------------------------------------------------------- the set

const definitions = new WeakMap();

// Everything that is written in the set, read once: { fields, options, rules, stages, marks, byKey }.
export function readSet(set) {
  let known = definitions.get(set);
  if (known) {
    return known;
  }
  const lists = { c: [], o: [], w: [], g: [], m: [] };
  for (const [key, cell] of cellsOf(set)) {
    if (key !== NAME && lists[key[0]]) {
      lists[key[0]].push({ key, ...cell });
    }
  }
  Object.values(lists).forEach(list => list.sort(byOrder));
  const fields = lists.c.filter(field => FIELD_KINDS[field.kind]).map(field => ({ ...field, title: String(field.title ?? ""),
    options: lists.o.filter(option => option.field === field.key) }));
  known = { name: String(cellsOf(set).get(NAME)?.title ?? "Название"), fields, rules: lists.w, stages: lists.g,
    marks: lists.m.filter(mark => DAY.test(mark.date || "")), byKey: new Map(fields.map(field => [field.key, field])),
    optionByKey: new Map(lists.o.map(option => [option.key, option])) };
  definitions.set(set, known);
  return known;
}

// ---------------------------------------------------------------- which rows belong to which set

const indexes = new WeakMap();

// The map of the page changes in place and has a number of its state (store.mjs); a map of the service never changes.
function indexOf(objects) {
  const known = indexes.get(objects);
  if (known && objects.revision !== undefined && known.revision === objects.revision) {
    return known;
  }
  const sources = new Map();
  for (const object of objects.values()) {
    if (object.type === "record") {
      const list = sources.get(object.source);
      if (list) {
        list.push(object);
      } else {
        sources.set(object.source, [object]);
      }
    }
  }
  const next = { revision: objects.revision, sources: new Map() };
  for (const [id, list] of sources) {
    const before = known?.sources.get(id);
    const set = objects.get(id);
    list.sort(byRow);
    // The same rows give the same answer object: what was counted from them is still good.
    next.sources.set(id, before && before.set === set && before.records.length === list.length
      && list.every((record, index) => record === before.records[index]) ? before
      : { set, records: list, byId: new Map(list.map(record => [record.id, record])) });
  }
  // A set without rows, asked for before: the same answer too.
  known?.sources.forEach((before, id) => {
    if (!next.sources.has(id) && !before.records.length && before.set === objects.get(id)) {
      next.sources.set(id, before);
    }
  });
  indexes.set(objects, next);
  return next;
}

export function dataOf(source, objects) {
  const { sources } = indexOf(objects);
  if (!sources.has(source)) {
    sources.set(source, { set: objects.get(source), records: [], byId: new Map() });
  }
  return sources.get(source);
}

// ---------------------------------------------------------------- values

// A view (or the card of a row) taken to another board by copy and paste goes on showing the same rows: it remembers their board on the
// way.
export const packedRows = (objects, boardId) => objects.map(object => (["dataview", "task"].includes(object.type) && (object.source
  || object.record) && !object.home ? { ...object, home: boardId } : object));
export const unpackedRows = (objects, boardId) => objects.map(({ home, ...object }) => (home && home !== boardId ? { ...object, home }
  : object));

export const personText = people => people.map(({ id, name }) => `${id}|${String(name).replace(/[|\n]/g, " ")}`).join("\n");
export const readPeople = text => String(text || "").split("\n").filter(Boolean).map(line => {
  const [id, name] = line.split("|");
  return { id, name: name || id };
});
export const recordCode = id => id.slice(2);
export const recordOfCode = code => `o_${code}`;
const CODE = /^[0-9a-f]{12}$/;

const things = (record, fieldKey, letter) => [...cellsOf(record)].filter(([key, cell]) => key[0] === letter && cell.f === fieldKey)
  .map(([key, cell]) => ({ key, ...cell })).sort((first, second) => (second.at ?? 0) - (first.at ?? 0) || (first.key < second.key ? -1
    : 1));

const formulas = new Map();
function formulaOf(text) {
  if (!formulas.has(text)) {
    if (formulas.size > 500) {
      formulas.clear();
    }
    try {
      formulas.set(text, { run: readFormula(text) });
    } catch (error) {
      formulas.set(text, { problem: error.message });
    }
  }
  return formulas.get(text);
}

function countFormula(record, field, set, trail) {
  if (!field.formula) {
    return "";
  }
  if (trail.includes(field.key)) {
    return { problem: "Формула считает сама себя" };
  }
  const { run, problem } = formulaOf(String(field.formula));
  if (problem) {
    return { problem };
  }
  try {
    const answer = run(key => {
      const other = key === NAME ? { key: NAME, kind: "name" } : readSet(set).byKey.get(key);
      if (!other) {
        throw new Error("В формуле поле, которого уже нет");
      }
      const value = valueOf(record, other, set, [...trail, field.key]);
      if (value?.problem) {
        throw new Error(value.problem);
      }
      return typeof value === "object" && value !== null ? textOfValue(value, other, set) : value;
    });
    return typeof answer === "number" ? Math.round(answer * 1e6) / 1e6 : typeof answer === "boolean" ? (answer ? "да" : "нет") : answer;
  } catch (error) {
    return { problem: error.message };
  }
}

// What a row has in a field, as a thing of the language: number, words, list. An empty field is "" or [].
export function valueOf(record, field, set, trail = []) {
  const { key, kind } = field;
  const cell = cellsOf(record).get(key) || {};
  switch (kind) {
    case "name": return record.text || "";
    case "number": return typeof cell.v === "number" ? cell.v : "";
    case "check": return !!cell.v;
    case "date": return DAY.test(cell.v || "") ? cell.v : "";
    case "select": return readSet(set).optionByKey.get(cell.v)?.field === key ? cell.v : "";
    case "multi": return field.options.filter(option => cell[option.key]).map(option => option.key);
    case "person": return readPeople(cell.v);
    case "link": return cell.v ? { url: String(cell.v), title: String(cell.t || "") } : "";
    case "updates": return things(record, key, "u");
    case "files": return things(record, key, "a");
    case "depends": return Object.keys(cell).filter(code => CODE.test(code)).sort().map(recordOfCode);
    case "formula": return countFormula(record, field, set, trail);
    default: return cell.v === undefined ? "" : String(cell.v);
  }
}

const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
export const showDay = day => (DAY.test(day || "") ? `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`
  : "");
const grouped = value => String(value).replace(".", ",").replace(/^-?\d+/, digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g, " "));

export function showNumber(value, { unit = "", digits } = {}) {
  if (typeof value !== "number") {
    return "";
  }
  const shown = grouped(digits === undefined ? Math.round(value * 100) / 100 : value.toFixed(Math.max(0, Math.min(6, digits))));
  return unit === "percent" ? `${shown} %` : unit === "money" ? `$${shown}`.replace("$-", "-$") : unit ? `${shown} ${unit}` : shown;
}

// One line of words for a value: on the board, in a search, in a file.
export function textOfValue(value, field, set, names = null) {
  if (value === "" || value === null || value === undefined) {
    return "";
  }
  if (value.problem) {
    return `Ошибка: ${value.problem}`;
  }
  const title = key => String(readSet(set).optionByKey.get(key)?.title ?? "");
  switch (field.kind) {
    case "number": return showNumber(value, field);
    case "formula": return typeof value === "number" ? showNumber(value, field) : String(value);
    case "check": return value ? "да" : "";
    case "date": return showDay(value);
    case "select": return title(value);
    case "multi": return value.map(title).join(", ");
    case "person": return value.map(person => person.name).join(", ");
    case "link": return value.title || value.url;
    case "updates": return value.length ? `${value[0].name || ""}: ${value[0].text || ""}` : "";
    case "files": return value.map(file => file.name || "файл").join(", ");
    case "depends": return value.map(id => names?.get(id)?.text || (names ? "" : id)).filter(Boolean).join(", ");
    default: return String(value);
  }
}

export const nameOfRecord = record => record.text || "Без названия";
export const dayNumber = text => Math.round(Date.parse(`${text}T00:00:00Z`) / DAY_MS);
export const dayText = number => new Date(number * DAY_MS).toISOString().slice(0, 10);

const MONTH_WORDS = ["янв", "фев", "мар", "апр", "ма", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
// 31.12.2026, 31.12, 2026-12-31, «31 декабря», сегодня, завтра. "" when it is no day.
export function readDay(words, today) {
  const text = String(words).trim().toLowerCase();
  const year = Number(today.slice(0, 4));
  const near = { сегодня: 0, завтра: 1, послезавтра: 2, вчера: -1 }[text];
  if (near !== undefined) {
    return dayText(dayNumber(today) + near);
  }
  const digits = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dots = text.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2}|\d{4}))?$/);
  const named = text.match(/^(\d{1,2})\s+([а-яё]+)\.?(?:\s+(\d{4}))?$/);
  const month = named && MONTH_WORDS.findIndex((start, index) => named[2].startsWith(start) && (index !== 4 || /^ма[йя]/.test(named[2])))
    + 1;
  const parts = digits ? digits.slice(1).map(Number) : dots ? [dots[3] ? Number(dots[3]) + (dots[3].length === 2 ? 2000 : 0) : year,
    Number(dots[2]), Number(dots[1])] : month ? [Number(named[3] || year), month, Number(named[1])] : null;
  if (!parts) {
    return "";
  }
  const day = `${parts[0]}-${String(parts[1]).padStart(2, "0")}-${String(parts[2]).padStart(2, "0")}`;
  const number = dayNumber(day);
  return Number.isFinite(number) && dayText(number) === day ? day : "";
}

// ---------------------------------------------------------------- edits: each returns the fields to set

const LIST_KINDS = ["multi", "depends"];
const wordsAsNumber = text => Number(String(text).replace(/[\s$€₽%]/g, "").replace(",", "."));

// The fields of a row that give a field this value. value is what valueOf returns; for a choice also the words of an option.
export function setValue(record, field, value) {
  const { key, kind } = field;
  if (kind === "name") {
    return { text: String(value ?? "").slice(0, 5000) };
  }
  if (LIST_KINDS.includes(kind)) {
    const wanted = new Set((value || []).map(entry => (kind === "depends" ? recordCode(entry) : entry)));
    const have = Object.keys(cellsOf(record).get(key) || {});
    return Object.fromEntries([...have.filter(name => !wanted.has(name)).map(name => [cellField(key, name), null]),
      ...[...wanted].filter(name => !have.includes(name)).map(name => [cellField(key, name), 1])]);
  }
  if (kind === "link") {
    return { [cellField(key, "v")]: value?.url || null, [cellField(key, "t")]: value?.title || null };
  }
  const stored = kind === "person" ? personText(value || []) : kind === "check" ? (value ? 1 : null) : value;
  return { [cellField(key, "v")]: stored === "" || stored === undefined || stored === null ? null : stored };
}

// Words from a file, from the clipboard or from an agent -> a value. An unknown option is returned as { add } for the caller to create.
export function readWords(field, words, { set, today, people = [], records = [] } = {}) {
  const text = String(words ?? "").trim();
  const { kind } = field;
  if (!text) {
    return { value: LIST_KINDS.includes(kind) || kind === "person" ? [] : kind === "check" ? false : "" };
  }
  const plain = said => String(said).trim().toLowerCase();
  if (kind === "number") {
    const value = wordsAsNumber(text);
    return Number.isFinite(value) ? { value } : { problem: `«${text}» не число` };
  }
  if (kind === "check") {
    const isYes = ["1", "да", "yes", "true", "x", "х", "+", "✓", "✔", "v"].includes(plain(text));
    return isYes || ["0", "нет", "no", "false", "-"].includes(plain(text)) ? { value: isYes } : { problem: `«${text}»: нужно да или нет` };
  }
  if (kind === "date") {
    const value = readDay(text, today);
    return value ? { value } : { problem: `«${text}» не дата. Пример: 31.12.2026` };
  }
  if (kind === "select" || kind === "multi") {
    const titles = kind === "multi" ? text.split(/[,;\n]/).map(part => part.trim()).filter(Boolean) : [text];
    const found = titles.map(title => field.options.find(option => option.key === title || plain(option.title) === plain(title)) || title);
    const add = found.filter(option => typeof option === "string");
    const value = found.filter(option => typeof option !== "string").map(option => option.key);
    return { value: kind === "multi" ? value : value[0] ?? "", ...(add.length ? { add } : {}) };
  }
  if (kind === "person") {
    return { value: text.split(/[,;\n]/).map(part => part.trim()).filter(Boolean).map(name => people.find(person => person.id === name
      || plain(person.name) === plain(name)) || { id: plain(name).replace(/[^a-z0-9а-яё]+/gi, "-"), name }) };
  }
  if (kind === "link") {
    const [, title, address] = text.match(/^\[([^\]]*)\]\((\S+)\)$/) || [null, "", text];
    const url = /^https?:\/\//i.test(address) ? address : /^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(address) ? `https://${address}` : "";
    return url ? { value: { url: url.slice(0, 2000), title } } : { problem: `«${text}» не ссылка` };
  }
  if (kind === "depends") {
    const found = text.split(/[,;\n]/).map(part => part.trim()).filter(Boolean)
      .map(name => records.find(record => record.id === name || plain(record.text) === plain(name)));
    return found.every(Boolean) ? { value: found.map(record => record.id) } : { problem: `Нет такой строки: ${text}` };
  }
  return ["updates", "files", "formula"].includes(kind) ? { problem: `Поле «${field.title}» так не заполняется` }
    : { value: text.slice(0, 20000), set };
}

export function newField(set, { title, kind = "text", options = [], ...more }) {
  const { fields } = readSet(set);
  const key = newKey("c");
  const made = { [cellField(key, "title")]: title, [cellField(key, "kind")]: kind,
    [cellField(key, "order")]: fields.length ? Math.max(...fields.map(field => field.order ?? 0)) + 1 : 0 };
  Object.entries(more).forEach(([name, value]) => {
    made[cellField(key, name)] = value;
  });
  options.forEach((option, index) => Object.assign(made, newOption(set, key, typeof option === "string" ? { title: option } : option,
    index).set));
  return { key, set: made };
}

export function newOption(set, fieldKey, { title, color, ...more }, index = null) {
  const options = readSet(set).byKey.get(fieldKey)?.options || [];
  const place = index ?? options.length;
  const key = newKey("o");
  // A colour that no other option has yet; when all are taken they go round.
  const taken = options.map(option => option.color);
  const usual = [...OPTION_COLORS.slice(place), ...OPTION_COLORS].find(name => !taken.includes(name));
  const made = { title, color: color || usual || OPTION_COLORS[place % OPTION_COLORS.length], field: fieldKey,
    order: index ?? (options.length ? Math.max(...options.map(option => option.order ?? 0)) + 1 : 0), ...more };
  return { key, set: Object.fromEntries(Object.entries(made).filter(([, value]) => value !== undefined)
    .map(([name, value]) => [cellField(key, name), value])) };
}

// A field or an option with all its cells taken off the set.
export function withoutCells(object, ...keys) {
  const gone = new Set(keys);
  return Object.fromEntries(Object.keys(object).filter(field => field.startsWith("cell.") && gone.has(field.split(".")[1]))
    .map(field => [field, null]));
}

export function newRecord(source, { text = "", rowAt = 0, ...more } = {}) {
  return { id: newObjectId(), type: "record", source, text, rowAt, ...more };
}

export const lastPlace = records => (records.length ? Math.max(...records.map(record => record.rowAt ?? 0)) + 1 : 0);

// A step in the ladder of rows inside of rows. Broken ladders (a circle, a parent in another set) are read as top rows.
export function depthOf(record, byId) {
  let depth = 0;
  const seen = new Set([record.id]);
  let parent = byId.get(record.under);
  while (parent && !seen.has(parent.id) && depth < RECORD_LIMITS.depth) {
    depth += 1;
    seen.add(parent.id);
    parent = byId.get(parent.under);
  }
  return depth;
}

export function childrenOf(record, records) {
  return records.filter(entry => entry.under === record.id && entry.id !== record.id);
}

// How deep the ladder under this row goes: 0 without rows inside.
export function heightOf(record, records, seen = new Set()) {
  if (seen.has(record.id)) {
    return 0;
  }
  seen.add(record.id);
  const inside = childrenOf(record, records);
  return inside.length ? 1 + Math.max(...inside.map(child => heightOf(child, records, seen))) : 0;
}

// May this row lie in that one? "" or the sentence why not.
export function whyNotUnder(record, parent, { records, byId }) {
  let above = parent;
  const seen = new Set();
  while (above && !seen.has(above.id)) {
    if (above.id === record.id) {
      return "Строку нельзя положить в саму себя";
    }
    seen.add(above.id);
    above = byId.get(above.under);
  }
  return depthOf(parent, byId) + 1 + heightOf(record, records) >= RECORD_LIMITS.depth
    ? `Строка в строке: не глубже ${RECORD_LIMITS.depth} уровней` : "";
}

// Who waits for this row: the other side of «Зависит от».
export function blockedBy(record, { set, records }) {
  const field = readSet(set).fields.find(entry => entry.kind === "depends");
  return field ? records.filter(entry => valueOf(entry, field, set).includes(record.id)) : [];
}
