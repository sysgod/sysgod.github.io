// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// What a table shows: values of formulas, relations and rollups, filters, sorting, groups, totals. Shared with the page.
import { dateOf, dateText, FormulaError, isDate, isRow, parseFormula, runFormula, textOf } from "./formula.js";
import { CHOICE_TYPES, COMPUTED_TYPES, parseTable, readValue, relationNames, STAMP_TYPES, titleTarget, titleText,
  VERIFIED_CELL } from "./table.js";
import { readPlace } from "./places.js";

const DAY_MS = 86400000;
// How many formulas and rollups may stand one behind another. Notion names the same number for its rollups of rollups.
export const CHAIN_LIMIT = 15;
// The studio day, for "today" in formulas and filters: the page and the service must give the same answer.
export const STUDIO_OFFSET_MS = 3 * 3600000;
export const studioNow = time => time + STUDIO_OFFSET_MS;
export const studioMoment = time => new Date(studioNow(time)).toISOString().slice(0, 16).replace("T", " ");

export const ROLLUPS = { show: "Показать всё", unique: "Разные значения", count: "Сколько всего", values: "Сколько значений",
  distinct: "Сколько разных", empty: "Сколько пустых", filled: "Сколько строк заполнено", sum: "Сумма", average: "Среднее",
    median: "Середина",
  min: "Меньшее", max: "Большее", range: "Размах", earliest: "Самая ранняя дата", latest: "Самая поздняя дата",
  period: "Период от первой до последней даты", days: "Дней между первой и последней", checked: "Сколько отмечено",
  unchecked: "Сколько не отмечено", percent_checked: "Процент отмеченных", percent_unchecked: "Процент не отмеченных",
  percent_filled: "Процент заполненных", percent_empty: "Процент пустых", todo: "Сколько в «Не начато»", doing: "Сколько в «Идёт»",
  done: "Сколько в «Готово»", percent_todo: "Процент в «Не начато»", percent_doing: "Процент в «Идёт»",
    percent_done: "Процент в «Готово»" };
const STATUS_PARTS = { todo: 0, doing: 1, done: 2 };
export const isPercent = how => /^percent_/.test(how);
// The ways to count that say something about a column of this type; the lists of the page show only them.
export function rollupsFor(column) {
  const isDated = ["date", "created", "edited"].includes(column.type);
  const isFree = ["formula", "rollup"].includes(column.type);
  const groups = [["sum", "average", "median", "min", "max", "range"], ["earliest", "latest", "period", "days"],
    ["checked", "unchecked", "percent_checked", "percent_unchecked"], ["todo", "doing", "done", "percent_todo", "percent_doing",
      "percent_done"]];
  const isFor = [column.type === "number" || isFree, isDated || isFree, column.type === "checkbox" || isFree, column.type === "status"];
  const taken = groups.flatMap((names, index) => (isFor[index] ? [] : names));
  return Object.entries(ROLLUPS).filter(([how]) => !taken.includes(how));
}

// "[[StudioDocs/X.md#Таблица]]; back Задачи; one"  ->  { path, name, back, isOne }.  "this" is the table itself.
export function readRelation(detail) {
  const [goal = "", ...words] = String(detail).split(";").map(part => part.trim());
  const inner = goal.replace(/^\[\[|\]\]$/g, "");
  const hash = inner.indexOf("#");
  const isPath = /\.md(#|$)/i.test(inner);
  return { path: isPath ? (hash < 0 ? inner : inner.slice(0, hash)) : "", name: isPath ? (hash < 0 ? "" : inner.slice(hash + 1)) : inner,
    back: words.find(word => /^back\s/.test(word))?.slice(5).trim() || "", isOne: words.includes("one") };
}

export function writeRelation({ path, name, back, isOne }) {
  return [path ? `[[${path}${name ? `#${name}` : ""}]]` : name || "this", back ? `back ${back}` : "", isOne ? "one" : ""]
    .filter(Boolean).join("; ");
}

export function readRollup(detail) {
  const [relation = "", column = "", how = "show"] = String(detail).split(";").map(part => part.trim());
  return { relation, column, how: Object.hasOwn(ROLLUPS, how) ? how : "show" };
}

// "Проверено", "Истекло" or nothing: filters, groups and formulas ask for this word.
export const VERIFIED_STATES = ["Проверено", "Истекло"];
export function verifiedState(cell, now) {
  const [, , , last] = String(cell || "").match(VERIFIED_CELL) || [];
  return !cell ? "" : last && last < new Date(now).toISOString().slice(0, 10) ? VERIFIED_STATES[1] : VERIFIED_STATES[0];
}

// How far the clock of a zone stands from UTC at that moment, in ms. time: the moment as the clock of the zone shows it, read as UTC.
export function zoneShift(zone, time) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric",
    day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(new Date(time)).map(part => [part.type, Number(part.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - Math.floor(time / 60000) * 60000;
}

export const columnAt = (table, name) => table.columns.findIndex(column => column.name.toLowerCase() === String(name).trim().toLowerCase());
export const rowTitle = row => titleText(row.cells[0] || "");

// column: where the values come from, its groups say which status is "done".
export function summarise(values, how, column = null) {
  const filled = values.flatMap(value => (Array.isArray(value) ? value : [value]))
    .filter(value => value !== null && value !== undefined && value !== "");
  const numbers = filled.map(value => (typeof value === "number" ? value : typeof value === "boolean" ? Number(value)
    : isDate(value) ? value.start : Number(textOf(value).replace(",", ".")))).filter(Number.isFinite)
      .sort((first, second) => first - second);
  const sum = numbers.reduce((total, value) => total + value, 0);
  const dates = filled.map(value => (isDate(value) ? value : dateOf(textOf(value)))).filter(Boolean)
    .sort((first, second) => first.start - second.start);
  const isBlank = value => value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);
  const share = count => (values.length ? Math.round(count / values.length * 1000) / 10 : null);
  const middle = Math.floor(numbers.length / 2);
  const part = STATUS_PARTS[how.replace(/^percent_/, "")];
  if (part !== undefined) {
    const count = values.filter(value => column?.groups?.[part]?.includes(value)).length;
    return isPercent(how) ? share(count) : count;
  }
  const last = dates.length ? Math.max(...dates.map(date => date.end || date.start)) : 0;
  switch (how) {
    case "count": return values.length;
    case "values": return filled.length;
    case "filled": return values.filter(value => !isBlank(value)).length;
    case "empty": return values.filter(isBlank).length;
    case "distinct": return new Set(filled.map(textOf)).size;
    case "unique": return [...new Map(filled.map(value => [textOf(value), value])).values()];
    case "sum": return numbers.length ? sum : null;
    case "average": return numbers.length ? sum / numbers.length : null;
    case "median": return !numbers.length ? null : numbers.length % 2 ? numbers[middle] : (numbers[middle - 1] + numbers[middle]) / 2;
    case "min": return numbers[0] ?? null;
    case "max": return numbers[numbers.length - 1] ?? null;
    case "range": return numbers.length ? numbers[numbers.length - 1] - numbers[0] : null;
    case "earliest": return dates[0] || null;
    case "latest": return dates[dates.length - 1] || null;
    case "period": return dates.length ? { start: dates[0].start, end: last > dates[0].start ? last : null,
      hasTime: dates.some(date => date.hasTime) }
      : null;
    case "days": return dates.length ? Math.round((last - dates[0].start) / DAY_MS) : null;
    case "checked": return values.filter(value => value === true).length;
    case "unchecked": return values.filter(value => value !== true).length;
    case "percent_unchecked": return share(values.filter(value => value !== true).length);
    case "percent_checked": return share(values.filter(value => value === true).length);
    case "percent_filled": return share(values.filter(value => !isBlank(value)).length);
    case "percent_empty": return share(values.filter(isBlank).length);
    default: return filled;
  }
}

// related({ path, name }, from) gives the parsed table a relation leads to, null when it is not known yet, or { problem: "words" };
// from is the page of the table with the relation (table.path), so a path in it is read from the right place.
// Returns read(row, column) -> typed value; a broken formula gives { problem: "words", place: { at, end } }.
// known and trail go to the readers of the related tables: one reader for a table, one chain through all of them.
export function createReader(table, { related = () => null, now = 0, mailOf = () => "", known = new Map(), trail = [] } = {}) {
  const kept = new Map();
  const trees = new Map();
  const targets = new Map();
  known.set(table, read);

  function targetOf(column) {
    if (!targets.has(column.name)) {
      const goal = readRelation(column.detail);
      const isSelf = !goal.path && (goal.name === "this" || goal.name.toLowerCase() === table.name.toLowerCase());
      const found = isSelf ? table : related(goal, table.path);
      const isTable = !!found?.columns;
      targets.set(column.name, { goal, table: isTable ? found : null, problem: found?.problem || "",
        read: !isTable ? () => null : known.get(found) || createReader(found, { related, now, mailOf, known, trail }) });
    }
    return targets.get(column.name);
  }

  function relatedRows(row, column) {
    const target = targetOf(column);
    if (!target.table) {
      return [];
    }
    const wanted = relationNames(row.cells[columnAt(table, column.name)] || "").map(name => name.toLowerCase());
    return wanted.map(name => target.table.rows.find(entry => rowTitle(entry).toLowerCase() === name)).filter(Boolean);
  }

  function rollup(row, column) {
    const rule = readRollup(column.detail);
    const relation = table.columns[columnAt(table, rule.relation)];
    const target = relation?.type === "relation" ? targetOf(relation) : null;
    if (target?.problem) {
      return { problem: target.problem };
    }
    const goal = target?.table?.columns[columnAt(target.table, rule.column)];
    if (!goal) {
      return { problem: `Сводке нужна связь и колонка: «${column.detail}»` };
    }
    const values = relatedRows(row, relation).map(entry => (goal === target.table.columns[0] ? rowTitle(entry) : target.read(entry, goal)));
    return values.find(value => value?.problem) || summarise(values, rule.how, goal);
  }

  // The value of a column as formulas see it: dates are dates, a relation is a list of rows with .prop().
  function valueFor(row, name) {
    if (name === "#id") {
      const own = table.columns.findIndex(entry => entry.type === "id");
      return own >= 0 ? row.cells[own] : titleTarget(row.cells[0] || "") || `${table.name} ${row.row}`;
    }
    const index = columnAt(table, name);
    if (index < 0) {
      throw new FormulaError(`Нет колонки «${name}»${table.name ? ` в таблице «${table.name}»` : ""}`);
    }
    const column = table.columns[index];
    const value = read(row, column);
    if (value?.problem) {
      throw new FormulaError(value.problem);
    }
    if (column.type === "relation") {
      const target = targetOf(column);
      if (target.problem) {
        throw new FormulaError(target.problem);
      }
      return target.table ? relatedRows(row, column).map(entry => target.read.rowValue(entry)) : value;
    }
    if (["date", "created", "edited"].includes(column.type)) {
      return dateOf(value);
    }
    return column.type === "person" && value.includes(",") ? value.split(",").map(person => person.trim()).filter(Boolean)
      : index ? value : rowTitle(row);
  }

  function formula(row, column) {
    if (!trees.has(column.name)) {
      try {
        trees.set(column.name, { tree: parseFormula(column.detail) });
      } catch (error) {
        trees.set(column.name, { problem: error.message, place: error.place });
      }
    }
    const { tree, problem, place } = trees.get(column.name);
    if (problem) {
      return { problem, place };
    }
    try {
      return runFormula(tree, { now, mailOf, read: name => valueFor(row, name) });
    } catch (error) {
      return { problem: error.message, place: error.place };
    }
  }

  function read(row, column) {
    if (column.type === "verification") {
      return verifiedState(row.cells[columnAt(table, column.name)], now);
    }
    if (!["formula", "rollup"].includes(column.type)) {
      return readValue(row.cells[columnAt(table, column.name)] ?? "", column);
    }
    const key = `${row.at}/${column.name}`;
    const tooLong = names => ({ problem: `Цепочка формул и сводок длиннее ${CHAIN_LIMIT}: ${names.join(" → ")}` });
    if (!kept.has(key)) {
      const place = { table, key, name: column.name, chain: [column.name] };
      const again = trail.findIndex(entry => entry.table === table && entry.key === key);
      if (again >= 0) {
        return { problem: `Формула ссылается сама на себя: ${[...trail.slice(again), place].map(entry => entry.name).join(" → ")}` };
      }
      if (trail.length >= CHAIN_LIMIT) {
        return tooLong([...trail, place].map(entry => entry.name));
      }
      trail.push(place);
      try {
        kept.set(key, { value: column.type === "formula" ? formula(row, column) : rollup(row, column), chain: place.chain });
      } finally {
        trail.pop();
      }
    }
    const { value, chain } = kept.get(key);
    const above = trail[trail.length - 1];
    if (above && chain.length >= above.chain.length) {
      above.chain = [above.name, ...chain];
    }
    // A value counted before is as deep as it was: the answer does not depend on which column was read first.
    return trail.length + chain.length > CHAIN_LIMIT && !value?.problem ? tooLong([...trail.map(entry => entry.name), ...chain]) : value;
  }
  read.relatedRows = relatedRows;
  read.targetOf = targetOf;
  read.valueFor = valueFor;
  read.rowValue = row => ({ title: rowTitle(row), row: row.row, page: titleTarget(row.cells[0] || ""), prop: name => valueFor(row, name) });
  // A formula out of the table's own columns: actions of buttons and rules, the probe of the editor.
  // values: variables of a rule or a button that stand beside the columns.
  read.count = (row, text, values = {}) => runFormula(parseFormula(text), { now, mailOf,
    read: name => (Object.hasOwn(values, name) ? values[name] : valueFor(row, name)) });
  return read;
}

export const plain = value => (isDate(value) ? dateText(value) : isRow(value) ? value.title : Array.isArray(value) ? value.map(plain)
  : value && value.problem ? "" : typeof value === "number" ? Math.round(value * 1e6) / 1e6 : value);
// Values as an agent reads them: formulas and rollups as numbers and words, dates as text.
export const plainValue = value => (value && value.problem ? `ошибка: ${value.problem}` : plain(value));

// ---------------- filters ----------------
const isBlank = value => value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);

export function compareValues(first, second, column) {
  if (isBlank(first) || isBlank(second)) {
    return isBlank(first) - isBlank(second);
  }
  if (typeof first === "number" || typeof first === "boolean") {
    return Number(first) - Number(second);
  }
  if (column && CHOICE_TYPES.includes(column.type) && column.options.length) {
    const place = value => {
      const index = column.options.indexOf(Array.isArray(value) ? value[0] : value);
      return index < 0 ? column.options.length : index;
    };
    return place(first) - place(second);
  }
  return textOf(first).localeCompare(textOf(second), "ru", { numeric: true });
}

const dayText = time => new Date(time).toISOString().slice(0, 10);

// The first and the last day of the week, month or year that stands `shift` of them away from today.
function spanOf(unit, shift, today) {
  const date = new Date(today);
  if (unit === "week") {
    const monday = today - ((date.getUTCDay() + 6) % 7) * DAY_MS + shift * 7 * DAY_MS;
    return [monday, monday + 6 * DAY_MS];
  }
  const [year, month] = [date.getUTCFullYear(), date.getUTCMonth()];
  return unit === "month" ? [Date.UTC(year, month + shift, 1), Date.UTC(year, month + shift + 1, 0)]
    : [Date.UTC(year + shift, 0, 1), Date.UTC(year + shift, 11, 31)];
}

function dayOf(text, today) {
  const match = text.trim().match(/^(?:today|сегодня)\s*(?:([+-])\s*(\d+)\s*(week|month|year)?s?)?$/i);
  if (!match) {
    return /^\d{4}-\d{2}-\d{2}$/.test(text.trim()) ? text.trim() : "";
  }
  const shift = Number(`${match[1] || "+"}${match[2] || 0}`);
  if (!match[3] || match[3] === "week") {
    return dayText(today + shift * DAY_MS * (match[3] ? 7 : 1));
  }
  const date = new Date(today);
  const months = shift * (match[3] === "year" ? 12 : 1);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months + 1, 0)).getUTCDate();
  return dayText(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, Math.min(date.getUTCDate(), last)));
}

// Words of a filter that mean another day every day: today, today+7, today-1month, week, month-1, year+1, today-7..today,
// 2026-12-01..2026-12-31.
// -> ["2026-12-21", "2026-12-27"], a single day twice, or null when these are no days.
export function daysOf(text, now = 0) {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const span = String(text).trim().match(/^(week|month|year)\s*([+-]\s*\d+)?$/i);
  if (span) {
    return spanOf(span[1].toLowerCase(), Number((span[2] || "0").replace(/\s/g, "")), today).map(dayText);
  }
  const [first, second = first] = String(text).split("..");
  const days = [dayOf(first, today), dayOf(second, today)];
  return days[0] && days[1] ? days.sort() : null;
}

const isMe = text => /^(me|я)$/i.test(String(text).trim());
export function wantedValue(text, context) {
  const days = /^(today|сегодня)/i.test(text.trim()) && !text.includes("..") ? daysOf(text, context.now) : null;
  return days ? days[0] : isMe(text) && context.me ? context.me : text;
}

const DAY_START = /^\d{4}-\d{2}-\d{2}/;
function passesDays(text, sign, [first, last]) {
  const day = text.slice(0, 10);
  const isIn = day >= first && day <= last;
  return { "=": isIn, "!=": !isIn, ">": day > last, "<": day < first, ">=": day >= first, "<=": day <= last }[sign];
}

export function passes(row, column, filter, read, context = {}) {
  const known = plain(read(row, column));
  // Several people in one cell are asked one by one, as several options are.
  const value = column.type === "person" && known.includes(",") ? known.split(",").map(name => name.trim()) : known;
  const wanted = wantedValue(filter.value, context);
  const text = (index => (Array.isArray(index) ? index.join(", ") : textOf(index)))(column === context.first ? rowTitle(row) : value);
  if (typeof value === "boolean") {
    return (value === /^(\[x\]|да|yes|true|1)$/i.test(wanted.trim())) === (filter.sign !== "!=");
  }
  if (filter.sign === "~" || filter.sign === "!~") {
    return text.toLowerCase().includes(wanted.toLowerCase()) === (filter.sign === "~");
  }
  // "me" in a column of people is also a group I am in. context.groups: the names of my groups.
  if (column.type === "person" && isMe(filter.value) && context.groups?.length && ["=", "!="].includes(filter.sign)) {
    const mine = [context.me, ...context.groups].map(name => String(name).toLowerCase());
    return [value].flat().some(name => mine.includes(String(name).trim().toLowerCase())) === (filter.sign === "=");
  }
  if (Array.isArray(value)) {
    const isIn = wanted ? value.some(option => textOf(option).toLowerCase() === wanted.toLowerCase()) : !value.length;
    return isIn === (filter.sign !== "!=");
  }
  const days = daysOf(wanted, context.now);
  if (days && (DAY_START.test(text) || ["date", "created", "edited"].includes(column.type))) {
    return DAY_START.test(text) ? passesDays(text, filter.sign, days) : filter.sign === "!=";
  }
  if (filter.sign === "=" || filter.sign === "!=") {
    const isSame = text.trim().toLowerCase() === wanted.trim().toLowerCase()
      || (typeof value === "number" && value === Number(wanted.replace(",", ".")) && wanted.trim() !== "");
    return isSame === (filter.sign === "=");
  }
  if (isBlank(value) || !wanted.trim()) {
    return false;
  }
  const number = Number(wanted.replace(/[\s\u00a0]/g, "").replace(",", "."));
  const order = typeof value === "number" ? (Number.isFinite(number) ? value - number : NaN)
    : text.localeCompare(wanted, "ru", { numeric: true });
  return { ">": order > 0, "<": order < 0, ">=": order >= 0, "<=": order <= 0 }[filter.sign];
}

// where ("Статус" = "Новый" or "Цена" > "5") and not "Кто" = "me"
//   -> { kind: "and" | "or", items } | { kind: "not", item } | { kind: "test", column, sign, value }
export function parseWhere(text) {
  const rule = /\s*(?:"((?:[^"\\]|\\.)*)"|(!=|>=|<=|!~|=|>|<|~)|(\()|(\))|(and|or|not)(?![\p{L}\p{N}])|([^\s()"=<>!~]+))/uy;
  const tokens = [];
  const source = String(text).trimEnd();
  for (rule.lastIndex = 0; rule.lastIndex < source.length;) {
    const place = rule.lastIndex;
    const match = rule.exec(source);
    if (!match) {
      throw new Error(`Условие непонятно с места «${source.slice(place, place + 15)}»`);
    }
    tokens.push(match[1] !== undefined ? { word: match[1].replace(/\\(.)/g, "$1") } : match[6] !== undefined ? { word: match[6] }
      : { sign: match[2] || match[3] || match[4] || match[5] });
  }
  let at = 0;
  const isSign = sign => tokens[at]?.sign === sign;
  const test = () => {
    if (isSign("not")) {
      at++;
      return { kind: "not", item: test() };
    }
    if (isSign("(")) {
      at++;
      const inner = either();
      if (!isSign(")")) {
        throw new Error("В условии не закрыта скобка");
      }
      at++;
      return inner;
    }
    const [column, sign, value] = tokens.slice(at, at + 3);
    if (!column?.word || !sign?.sign || value?.word === undefined) {
      throw new Error("Условие пишется так: \"Колонка\" = \"значение\"");
    }
    at += 3;
    return { kind: "test", column: column.word, sign: sign.sign, value: value.word };
  };
  const chain = (kind, next) => () => {
    const items = [next()];
    while (isSign(kind)) {
      at++;
      items.push(next());
    }
    return items.length === 1 ? items[0] : { kind, items };
  };
  const either = chain("or", chain("and", test));
  const tree = either();
  if (at < tokens.length) {
    throw new Error("В условии лишние слова");
  }
  return tree;
}

const quote = text => `"${String(text).replace(/[\\"]/g, "\\$&").replace(/[;|\r\n]/g, " ")}"`;
export function writeWhere(tree) {
  if (!tree) {
    return "";
  }
  if (tree.kind === "test") {
    return `${quote(tree.column)} ${tree.sign} ${quote(tree.value)}`;
  }
  if (tree.kind === "not") {
    return `not (${writeWhere(tree.item)})`;
  }
  return tree.items.map(item => (["and", "or"].includes(item.kind) ? `(${writeWhere(item)})` : writeWhere(item))).join(` ${tree.kind} `);
}

function passesTree(tree, test) {
  switch (tree.kind) {
    case "and": return tree.items.every(item => passesTree(item, test));
    case "or": return tree.items.some(item => passesTree(item, test));
    case "not": return !passesTree(tree.item, test);
    default: return test(tree);
  }
}

// context: { now: studio time, me: name of the reader }
export function viewRows(table, view, read = createReader(table), context = {}) {
  if (!view) {
    return table.rows;
  }
  const place = { ...context, first: table.columns[0] };
  const test = (row, filter) => {
    const column = table.columns[columnAt(table, filter.column)];
    return !column || passes(row, column, filter, read, place);
  };
  let tree = null;
  try {
    tree = view.where ? parseWhere(view.where) : null;
  } catch {
    tree = null;   // a broken condition hides nothing; the page shows its words
  }
  const sorts = (view.sorts || []).filter(sort => columnAt(table, sort.column) >= 0);
  const kept = openRows(table, nestedRows(table, view.nested), view).filter(row => (view.filters || []).every(filter => test(row, filter))
    && (!tree || passesTree(tree, filter => test(row, filter))));
  return kept.sort((first, second) => {
    for (const sort of sorts) {
      const column = table.columns[columnAt(table, sort.column)];
      const values = [first, second].map(row => (column === table.columns[0] ? rowTitle(row) : plain(read(row, column))));
      const order = compareValues(values[0], values[1], column);
      if (order) {
        return sort.descending && !isBlank(values[0]) && !isBlank(values[1]) ? -order : order;
      }
    }
    return first.row - second.row;
  });
}

// "about В архиве: archive": a ticked row lies in the archive, no view shows it but the ones with the word "archived".
export const archiveColumn = table => table.columns.find(column => column.about?.archive && column.type === "checkbox") || null;
function openRows(table, rows, view) {
  const index = table.columns.indexOf(archiveColumn(table));
  return index < 0 || view.archived === "all" ? rows : rows.filter(row => (/^\[x\]$/i.test(row.cells[index])) === !!view.archived);
}

// Which rows of the tree a view shows: "nested parents", "nested children"; everything else keeps all of them.
function nestedRows(table, nested) {
  const index = columnAt(table, table.extras.find(extra => extra.kind === "subitems")?.name || "");
  if (index < 0 || !["parents", "children"].includes(nested)) {
    return [...table.rows];
  }
  return table.rows.filter(row => (relationNames(row.cells[index]).length > 0) === (nested === "children"));
}

// The colour of a row by the first rule that holds. A rule "paint cell red Цена > 5" colours only the cell of its column: paintOf(...,
// column). "paint red where ("Цена" > "5" and "Статус" = "Готово")" takes a whole condition.
export function paintOf(table, view, row, read, context = {}, column = null) {
  const place = { ...context, first: table.columns[0] };
  const holds = test => {
    const tested = table.columns[columnAt(table, test.column)];
    return !!tested && passes(row, tested, test, read, place);
  };
  const found = (view.paints || []).find(paint => {
    if (column ? !paint.isCell || paint.column.toLowerCase() !== column.name.toLowerCase() : paint.isCell) {
      return false;
    }
    try {
      return paint.where ? passesTree(parseWhere(paint.where), holds) : holds(paint);
    } catch {
      return false;   // the check of the line says what is wrong with it
    }
  });
  return found ? found.colour : "";
}

// Columns a view shows, in its order: "show" lists them, "hide" takes some away.
export function viewColumns(table, view) {
  const names = name => table.columns[columnAt(table, name)];
  const listed = (view?.show || []).map(names).filter(column => column && !column.isDeleted);
  const base = listed.length ? listed : table.columns.filter(column => !column.isDeleted);
  const hidden = new Set((view?.hide || []).map(name => name.toLowerCase()));
  const shown = base.filter(column => !hidden.has(column.name.toLowerCase()));
  return shown.length ? shown : table.columns.slice(0, 1);
}

// ---------------- groups and totals ----------------
const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

function dateGroup(text, by) {
  const day = text.slice(0, 10);
  if (by === "year") {
    return { key: day.slice(0, 4), label: day.slice(0, 4) };
  }
  if (by === "month") {
    return { key: day.slice(0, 7), label: `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}` };
  }
  if (by === "week") {
    const moment = new Date(`${day}T00:00:00Z`);
    const monday = new Date(moment.getTime() - ((moment.getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
    return { key: monday, label: `Неделя с ${monday.split("-").reverse().slice(0, 2).join(".")}` };
  }
  return { key: day, label: day.split("-").reverse().join(".") };
}

// What a view says about its groups: their order ("groupsort name desc", "groups Готово, Новый"), the hidden ones, the empty ones.
export function orderGroups(groups, view, valueOf = group => group.rows.length) {
  const [by = "", way = ""] = (view.groupsort || "").split(/\s+/);
  const nameOf = group => cleanGroup(group.label).toLowerCase();
  const wanted = (view.groups || []).map(name => name.toLowerCase());
  const hidden = new Set((view.hidegroups || []).map(name => name.toLowerCase()));
  const place = group => {
    const index = wanted.indexOf(nameOf(group));
    return index < 0 ? wanted.length : index;
  };
  const shown = groups.filter(group => !hidden.has(nameOf(group)) && !(view.noempty && !group.rows.length));
  const order = { name: (first, second) => first.label.localeCompare(second.label, "ru", { numeric: true }),
    value: (first, second) => valueOf(first) - valueOf(second) }[by];
  if (order) {
    // "Без значения" stands last whichever way the others go.
    return shown.sort((first, second) => (!first.key - !second.key) || (way === "desc" ? -1 : 1) * order(first, second));
  }
  return wanted.length ? shown.sort((first, second) => place(first) - place(second)) : shown;
}

export const cleanGroup = label => String(label).replace(/[,;|\r\n]+/g, " ").trim();

// [{ key, label, value (what a new row of the group gets), rows }] in the order of the options, then as met; empty values stand last.
export function groupRows(table, rows, name, read, by = "") {
  const column = table.columns[columnAt(table, name)];
  if (!column) {
    return [];
  }
  const groups = new Map();
  const put = (key, label, value) => {
    if (!groups.has(key)) {
      groups.set(key, { key, label, value, rows: [] });
    }
    return groups.get(key);
  };
  if (column.type === "status" && by === "group") {
    column.groups.forEach((options, index) => put(`group ${index}`, ["Не начато", "Идёт", "Готово"][index] || "Другое", options[0] || ""));
  } else if (column.type === "checkbox") {
    put("false", "Нет", "[ ]");
    put("true", "Да", "[x]");
  } else if (CHOICE_TYPES.includes(column.type)) {
    column.options.forEach(option => put(option, option, option));
  }
  const met = [];
  for (const row of rows) {
    const value = column === table.columns[0] ? rowTitle(row) : plain(read(row, column));
    const values = Array.isArray(value) ? (value.length ? value : [""]) : [value];
    for (const entry of values) {
      if (typeof entry === "boolean") {
        put(String(entry), entry ? "Да" : "Нет", entry ? "[x]" : "[ ]").rows.push(row);
      } else if (isBlank(entry)) {
        met.push(row);
      } else if (column.type === "status" && by === "group") {
        const index = column.groups.findIndex(options => options.includes(entry));
        put(`group ${index}`, "Другое", entry).rows.push(row);
      } else if (/^\d{4}-\d{2}-\d{2}/.test(textOf(entry))) {
        const { key, label } = dateGroup(textOf(entry), by || "day");
        put(key, label, key.length === 10 ? key : key.length === 7 ? `${key}-01` : `${key}-01-01`).rows.push(row);
      } else if (typeof entry === "number" && Number(by) > 0) {
        const from = Math.floor(entry / Number(by)) * Number(by);
        put(String(from), `${from}–${from + Number(by)}`, String(from)).rows.push(row);
      } else {
        const key = by === "letter" ? textOf(entry)[0].toUpperCase() : textOf(entry);
        put(key, column.type === "place" && by !== "letter" ? readPlace(key).name : key, key).rows.push(row);
      }
    }
  }
  const isOrdered = CHOICE_TYPES.includes(column.type) || column.type === "checkbox";
  const list = isOrdered ? [...groups.values()]
    : [...groups.values()].sort((first, second) => first.key.localeCompare(second.key, "ru", { numeric: true }));
  return met.length ? [...list, { key: "", label: "Без значения", value: "", rows: met }] : list;
}

// Which conditions find the rows of one group again: { filters: [...], where } for a view that shows only them.
export function groupTests(table, name, by, group, read) {
  const column = table.columns[columnAt(table, name)];
  const test = (sign, value) => ({ column: column.name, sign, value: String(value) });
  const all = (...filters) => ({ filters, where: "" });
  const any = values => (values.length === 1 ? all(test("=", values[0])) : { filters: [], where: writeWhere({ kind: "or",
    items: values.map(value => ({ kind: "test", ...test("=", value) })) }) });
  if (!group.key) {
    return all(test("=", ""));
  }
  if (column.type === "checkbox" || group.key === "true" || group.key === "false") {
    return all(test("=", group.key === "true" ? "да" : "нет"));
  }
  if (column.type === "status" && by === "group") {
    return any(column.groups[Number(group.key.split(" ")[1])] || [""]);
  }
  if (/^\d{4}(-\d{2}){0,2}$/.test(group.key) && ["", "day", "week", "month", "year"].includes(by || "") && typeof read(group.rows[0],
    column) !== "number") {
    const first = Date.parse(`${group.key.padEnd(7, "-01").padEnd(10, "-01")}T00:00:00Z`);
    const date = new Date(first);
    const last = by === "year" ? Date.UTC(date.getUTCFullYear(), 11, 31) : by === "month" ? Date.UTC(date.getUTCFullYear(),
      date.getUTCMonth() + 1, 0)
      : first + (by === "week" ? 6 : 0) * DAY_MS;
    return last === first ? all(test("=", dayText(first))) : all(test(">=", dayText(first)), test("<=", dayText(last)));
  }
  if (Number(by) > 0) {
    return all(test(">=", group.key), test("<", Number(group.key) + Number(by)));
  }
  if (by === "letter") {
    return any([...new Set(group.rows.map(row => (column === table.columns[0] ? rowTitle(row) : textOf(plain(read(row, column))))))]);
  }
  return all(test("=", group.key));
}

// The groups a view shows, in the order it asks for. which: "group" or "sub".
export function viewGroups(table, rows, view, read, which = "group") {
  const groups = view[which] ? groupRows(table, rows, view[which], read, which === "sub" ? view.subby : view.by) : [];
  return which === "group" ? orderGroups(groups, view) : groups;
}

const NEXT_GROUP = { day: date => date.setUTCDate(date.getUTCDate() + 1), week: date => date.setUTCDate(date.getUTCDate() + 7),
  month: date => date.setUTCMonth(date.getUTCMonth() + 1), year: date => date.setUTCFullYear(date.getUTCFullYear() + 1) };
const LONGEST_LINE = 400;
// A line goes through every day or month in between: without the empty ones a gap would look like a short step.
function withEmptyDates(groups, by) {
  const dated = groups.filter(group => /^\d{4}(-\d{2}){0,2}$/.test(group.key));
  if (dated.length < 2 || dated.length + 1 < groups.length) {
    return groups;
  }
  const unit = Object.hasOwn(NEXT_GROUP, by) ? by : "day";
  const known = new Map(dated.map(group => [group.key, group]));
  const full = [];
  const last = dated[dated.length - 1].key;
  const moment = new Date(`${dated[0].key.padEnd(7, "-01").padEnd(10, "-01")}T00:00:00Z`);
  for (let count = 0; count < LONGEST_LINE; count++) {
    const { key, label } = dateGroup(moment.toISOString().slice(0, 10), unit);
    full.push(known.get(key) || { key, label, value: key, rows: [] });
    if (key >= last) {
      return [...full, ...groups.filter(group => !group.key)];
    }
    NEXT_GROUP[unit](moment);
  }
  return groups;
}

// Numbers of a chart: [{ key, label, value, rows, parts: [{ key, label, value, rows }] }]. view.chart: column, bar, line, donut, number;
// view.count: a column to count, else the rows; view.size: how it is counted; nozero, cumulative, groupsort, groups, hidegroups: spec
// WK-03.
export function chartNumbers(table, rows, view, read) {
  const measure = table.columns[columnAt(table, view.count || "")];
  const how = view.size || (measure ? "sum" : "count");
  const valueOf = list => {
    const value = measure ? summarise(list.map(row => read(row, measure)), how, measure) : list.length;
    return typeof value === "number" ? value : 0;
  };
  if (view.chart === "number" || !view.group) {
    return [{ key: "", label: view.name, value: valueOf(rows), rows, parts: [] }];
  }
  const groups = groupRows(table, rows, view.group, read, view.by);
  const full = view.chart === "line" && !view.nozero ? withEmptyDates(groups, view.by) : groups;
  const counted = full.map(group => ({ ...group, count: group.rows.length, value: valueOf(group.rows) }));
  const ordered = orderGroups(counted, view, group => group.value).filter(group => !view.nozero || group.value);
  const parts = group => (view.sub ? groupRows(table, group.rows, view.sub, read, view.subby).map(entry =>
    ({ key: entry.key, label: entry.label, value: valueOf(entry.rows), rows: entry.rows })) : []);
  const numbers = ordered.map(({ key, label, value, rows: own }) => ({ key, label, value, rows: own, parts: parts({ rows: own }) }));
  return view.cumulative ? runningTotals(numbers) : numbers;
}

function runningTotals(numbers) {
  const sums = new Map();
  const names = [...new Set(numbers.flatMap(group => group.parts.map(part => part.label)))];
  let sum = 0;
  return numbers.map(group => {
    sum += group.value;
    group.parts.forEach(part => sums.set(part.label, (sums.get(part.label) || 0) + part.value));
    return { ...group, value: sum, parts: names.map(name => ({ rows: [], key: name, ...group.parts.find(part => part.label === name),
      label: name, value: sums.get(name) || 0 })) };
  });
}

// ---------------- sub-items and order of work ----------------
// Rows as a tree by the "subitems" column: [{ row, level, count }]. A circle of parents is shown flat.
export function treeRows(table, rows, nested = "") {
  const name = ["flat", "parents", "children"].includes(nested) ? "" : table.extras.find(extra => extra.kind === "subitems")?.name;
  const index = name ? columnAt(table, name) : -1;
  if (index < 0) {
    return rows.map(row => ({ row, level: 0, count: 0, parent: "" }));
  }
  const parentOf = row => (relationNames(row.cells[index])[0] || "").toLowerCase();
  const titles = new Set(rows.map(row => rowTitle(row).toLowerCase()));
  const inside = new Map();
  rows.forEach(row => parentOf(row) && inside.set(parentOf(row), [...(inside.get(parentOf(row)) || []), row]));
  const result = [];
  const placed = new Set();
  const add = (row, level) => {
    if (placed.has(row) || level > 20) {
      return;
    }
    placed.add(row);
    const children = (inside.get(rowTitle(row).toLowerCase()) || []).filter(entry => entry !== row && !placed.has(entry));
    result.push({ row, level, count: children.length, parent: parentOf(row) });
    children.forEach(child => add(child, level + 1));
  };
  rows.filter(row => !parentOf(row) || !titles.has(parentOf(row))).forEach(row => add(row, 0));
  rows.forEach(row => add(row, 0));
  return result;
}

// What a new row holds before anybody fills it: "about Статус: default Новый", "about Кто: default me", "about Срок: default today+7".
export function defaultValues(table, place) {
  return Object.fromEntries(table.columns.filter(column => column.about?.default && !COMPUTED_TYPES.includes(column.type)
    && !STAMP_TYPES.includes(column.type)).map(column => [column.name, wantedValue(String(column.about.default), place)]));
}

export { parseTable };
