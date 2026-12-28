// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// What a table shows: values of formulas, relations and rollups, filters, sorting, groups, totals. Shared with the page.
import { dateOf, dateText, isDate, isEmpty, parseFormula, runFormula, textOf } from "./formula.js";
import { CHOICE_TYPES, parseTable, readValue, relationNames, titleText } from "./table.js";

const DAY_MS = 86400000;
const DEPTH_LIMIT = 6;
// The studio day, for "today" in formulas and filters: the page and the service must give the same answer.
export const STUDIO_OFFSET_MS = 3 * 3600000;
export const studioNow = time => time + STUDIO_OFFSET_MS;
export const studioMoment = time => new Date(studioNow(time)).toISOString().slice(0, 16).replace("T", " ");

export const ROLLUPS = { show: "Показать всё", unique: "Разные значения", count: "Сколько всего", values: "Сколько заполнено",
  distinct: "Сколько разных", empty: "Сколько пустых", sum: "Сумма", average: "Среднее", median: "Середина", min: "Меньшее", max: "Большее",
  range: "Размах", earliest: "Самая ранняя дата", latest: "Самая поздняя дата", checked: "Сколько отмечено",
  percent_checked: "Процент отмеченных", percent_filled: "Процент заполненных", percent_empty: "Процент пустых" };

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

const columnAt = (table, name) => table.columns.findIndex(column => column.name.toLowerCase() === String(name).trim().toLowerCase());
export const rowTitle = row => titleText(row.cells[0] || "");

export function summarise(values, how) {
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
  switch (how) {
    case "count": return values.length;
    case "values": return values.filter(value => !isBlank(value)).length;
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
    case "checked": return values.filter(value => value === true).length;
    case "percent_checked": return share(values.filter(value => value === true).length);
    case "percent_filled": return share(values.filter(value => !isBlank(value)).length);
    case "percent_empty": return share(values.filter(isBlank).length);
    default: return filled;
  }
}

// related({ path, name }) gives the parsed table a relation leads to, or null. Returns read(row, column) -> typed value;
// a broken formula gives { problem: "words" }.
export function createReader(table, { related = () => null, now = 0, depth = 0 } = {}) {
  const kept = new Map();
  const running = new Set();
  const trees = new Map();
  const targets = new Map();

  function targetOf(column) {
    if (!targets.has(column.name)) {
      const goal = readRelation(column.detail);
      const isSelf = !goal.path && (goal.name === "this" || goal.name.toLowerCase() === table.name.toLowerCase());
      const found = isSelf ? table : related(goal);
      targets.set(column.name, { goal, table: found, read: isSelf ? read
        : found && depth < DEPTH_LIMIT ? createReader(found, { related: inner => (inner.path || goal.path ? related({ ...inner,
          path: inner.path || goal.path }) : related(inner)), now, depth: depth + 1 }) : () => null });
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
    const goal = target?.table?.columns[columnAt(target.table, rule.column)];
    if (!goal) {
      return { problem: `Сводке нужна связь и колонка: «${column.detail}»` };
    }
    return summarise(relatedRows(row, relation).map(entry => target.read(entry, goal)), rule.how);
  }

  function formula(row, column) {
    if (!trees.has(column.name)) {
      try {
        trees.set(column.name, { tree: parseFormula(column.detail) });
      } catch (error) {
        trees.set(column.name, { problem: error.message });
      }
    }
    const { tree, problem } = trees.get(column.name);
    if (problem) {
      return { problem };
    }
    try {
      return runFormula(tree, { now, read: name => {
        const index = name === "#id" ? table.columns.findIndex(entry => entry.type === "id") : columnAt(table, name);
        if (index < 0) {
          throw new Error(`Нет колонки «${name}»`);
        }
        const value = read(row, table.columns[index]);
        if (value?.problem) {
          throw new Error(value.problem);
        }
        return ["date", "created", "edited"].includes(table.columns[index].type) ? dateOf(value) : index ? value : rowTitle(row);
      } });
    } catch (error) {
      return { problem: error.message };
    }
  }

  function read(row, column) {
    if (!["formula", "rollup"].includes(column.type)) {
      return readValue(row.cells[columnAt(table, column.name)] ?? "", column);
    }
    const key = `${row.at}/${column.name}`;
    if (!kept.has(key)) {
      if (running.has(key)) {
        return { problem: "Формула ссылается сама на себя" };
      }
      running.add(key);
      kept.set(key, column.type === "formula" ? formula(row, column) : rollup(row, column));
      running.delete(key);
    }
    return kept.get(key);
  }
  read.relatedRows = relatedRows;
  read.targetOf = targetOf;
  return read;
}

const plain = value => (isDate(value) ? dateText(value) : Array.isArray(value) ? value.map(plain)
  : value && value.problem ? "" : typeof value === "number" ? Math.round(value * 1e6) / 1e6 : value);
// Values as an agent reads them: formulas and rollups as numbers and words, dates as text.
export const plainValue = value => (value && value.problem ? `ошибка: ${value.problem}` : plain(value));

// ---------------- filters ----------------
const isBlank = value => value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);

function compareValues(first, second, column) {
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

// today, today+7, today-1, week, month, me: words of a filter that mean something else every day.
function wantedValue(text, context) {
  const day = text.trim().match(/^(?:today|сегодня)\s*([+-]\s*\d+)?$/i);
  if (day) {
    const shift = Number((day[1] || "0").replace(/\s/g, ""));
    return new Date(Math.floor((context.now || 0) / DAY_MS) * DAY_MS + shift * DAY_MS).toISOString().slice(0, 10);
  }
  return /^(me|я)$/i.test(text.trim()) && context.me ? context.me : text;
}

export function passes(row, column, filter, read, context = {}) {
  const value = plain(read(row, column));
  const wanted = wantedValue(filter.value, context);
  const text = (index => (Array.isArray(index) ? index.join(", ") : textOf(index)))(column === context.first ? rowTitle(row) : value);
  if (typeof value === "boolean") {
    return (value === /^(\[x\]|да|yes|true|1)$/i.test(wanted.trim())) === (filter.sign !== "!=");
  }
  if (filter.sign === "~" || filter.sign === "!~") {
    return text.toLowerCase().includes(wanted.toLowerCase()) === (filter.sign === "~");
  }
  if (Array.isArray(value)) {
    const isIn = wanted ? value.some(option => textOf(option).toLowerCase() === wanted.toLowerCase()) : !value.length;
    return isIn === (filter.sign !== "!=");
  }
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(wanted) && /^\d{4}-\d{2}-\d{2}/.test(text);
  const known = isDay ? text.slice(0, 10) : text;
  if (filter.sign === "=" || filter.sign === "!=") {
    const isSame = known.trim().toLowerCase() === wanted.trim().toLowerCase()
      || (typeof value === "number" && value === Number(wanted.replace(",", ".")) && wanted.trim() !== "");
    return isSame === (filter.sign === "=");
  }
  if (isBlank(value) || !wanted.trim()) {
    return false;
  }
  const number = Number(wanted.replace(/[\s\u00a0]/g, "").replace(",", "."));
  const order = typeof value === "number" ? (Number.isFinite(number) ? value - number : NaN)
    : known.localeCompare(wanted, "ru", { numeric: true });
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
  const kept = table.rows.filter(row => (view.filters || []).every(filter => test(row, filter))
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

export function paintOf(table, view, row, read, context = {}) {
  const found = (view.paints || []).find(paint => {
    const column = table.columns[columnAt(table, paint.column)];
    return column && passes(row, column, paint, read, context);
  });
  return found ? found.colour : "";
}

// Columns a view shows, in its order: "show" lists them, "hide" takes some away.
export function viewColumns(table, view) {
  const names = name => table.columns[columnAt(table, name)];
  const listed = (view?.show || []).map(names).filter(Boolean);
  const base = listed.length ? listed : table.columns;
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
        put(key, key, key).rows.push(row);
      }
    }
  }
  const isOrdered = CHOICE_TYPES.includes(column.type) || column.type === "checkbox";
  const list = isOrdered ? [...groups.values()]
    : [...groups.values()].sort((first, second) => first.key.localeCompare(second.key, "ru", { numeric: true }));
  return met.length ? [...list, { key: "", label: "Без значения", value: "", rows: met }] : list;
}

// Numbers of a chart: [{ label, value, colour, parts }]. chart: bar, column, line, donut, number; count: a column to add up, else rows.
export function chartNumbers(table, rows, view, read) {
  const measure = table.columns[columnAt(table, view.count || "")];
  const how = view.size || (measure ? "sum" : "count");
  const valueOf = list => (measure ? summarise(list.map(row => read(row, measure)), how) : list.length) || 0;
  if (view.chart === "number" || !view.group) {
    return [{ label: view.name, value: valueOf(rows), parts: [] }];
  }
  return groupRows(table, rows, view.group, read, view.by).map(group => ({ label: group.label, key: group.key, value: valueOf(group.rows),
    parts: view.sub ? groupRows(table, group.rows, view.sub, read).map(entry => ({ label: entry.label, value: valueOf(entry.rows) }))
    : [] }));
}

// ---------------- sub-items and order of work ----------------
// Rows as a tree by the "subitems" column: [{ row, level, count }]. A circle of parents is shown flat.
export function treeRows(table, rows) {
  const name = table.extras.find(extra => extra.kind === "subitems")?.name;
  const index = name ? columnAt(table, name) : -1;
  if (index < 0) {
    return rows.map(row => ({ row, level: 0, count: 0, parent: "" }));
  }
  const parentOf = row => (relationNames(row.cells[index])[0] || "").toLowerCase();
  const titles = new Set(rows.map(row => rowTitle(row).toLowerCase()));
  const result = [];
  const placed = new Set();
  const add = (row, level) => {
    if (placed.has(row) || level > 20) {
      return;
    }
    placed.add(row);
    const children = rows.filter(entry => entry !== row && parentOf(entry) === rowTitle(row).toLowerCase() && !placed.has(entry));
    result.push({ row, level, count: children.length, parent: parentOf(row) });
    children.forEach(child => add(child, level + 1));
  };
  rows.filter(row => !parentOf(row) || !titles.has(parentOf(row))).forEach(row => add(row, 0));
  rows.forEach(row => add(row, 0));
  return result;
}

// ---------------- rules ----------------
// "when added do set Дата=today do notify Алёна: Новая запись {Название}"
//   -> { trigger: { kind: "added" | "changed" | "test", column, sign, value }, actions: [{ kind, target, text }] }
export function parseRule(text) {
  const match = String(text).match(/^when\s+(.+?)\s+do\s+(.+)$/i);
  if (!match) {
    throw new Error("Правило пишется так: when Статус = Готово do set Дата=today do notify Алёна: {Название} готово");
  }
  const test = match[1].match(/^(.+?)\s+(=|!=|>=|<=|>|<|~)\s*(.*)$/);
  const trigger = /^added$/i.test(match[1]) ? { kind: "added" } : test
    ? { kind: "test", column: test[1], sign: test[2], value: test[3] } : { kind: "changed", column: match[1].replace(/\s+changed$/i, "") };
  return { trigger, actions: parseActions(`do ${match[2]}`) };
}

const ACTION = /^(set|notify|add|ticket|insert|open|ask)\s+(.+)$/i;
export function parseActions(text) {
  return String(text).split(/(?:^|\s+)do\s+(?=(?:set|notify|add|ticket|insert|open|ask)\s)/i).map(part => part.trim()).filter(Boolean)
    .map(part => {
      const match = part.match(ACTION);
      if (!match) {
        throw new Error(`Непонятное действие «${part.slice(0, 60)}». Есть: set, notify, add, ticket, insert, open`);
      }
      const kind = match[1].toLowerCase();
      if (kind === "set" || kind === "insert" || kind === "open") {
        return { kind, target: "", text: match[2].trim() };
      }
      const colon = match[2].indexOf(":");
      return { kind, target: (colon < 0 ? match[2] : match[2].slice(0, colon)).trim(),
        text: colon < 0 ? "" : match[2].slice(colon + 1).trim() };
    });
}

// "Статус=Новый, Цена=5" -> { Статус: "Новый", Цена: "5" }; a comma that is not followed by "Имя=" belongs to the value.
export function parseValues(text) {
  const values = {};
  for (const part of String(text).split(/,(?=[^,=]+=)/)) {
    const at = part.indexOf("=");
    if (at > 0) {
      values[part.slice(0, at).trim()] = part.slice(at + 1).trim();
    }
  }
  return values;
}

// {Название} becomes the value of that column, today becomes the date.
export function fillValues(text, table, row, read, { now, me = "" }) {
  const filled = String(text).replace(/\{([^{}]+)\}/g, (whole, name) => {
    const index = columnAt(table, name);
    return index < 0 ? whole : index ? textOf(plain(read(row, table.columns[index]))) : rowTitle(row);
  });
  return wantedValue(filled, { now, me });
}

export function readTemplates(table) {
  return table.extras.filter(extra => extra.kind === "template").map(({ name, text }) => {
    const [head, ...rest] = text.split(";").map(part => part.trim());
    const page = rest.concat(head).find(part => /^page\s/.test(part))?.slice(5).trim() || "";
    return { name, values: /^set\s/i.test(head) ? parseValues(head.slice(4)) : {}, page: page.replace(/^\[\[|\]\]$/g, "") };
  });
}

export { parseTable };
