// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Rows of a file into a table that stands already (spec WK-07): which column goes where, what is new, what does not fit. Shared with the
// page:
// the window shows the plan, the service counts the same one again.
import { listToTable, rowsToTable } from "./csv.js";
import { addColumn, addRows, changeColumn, CHOICE_TYPES, COMPUTED_TYPES, findColumn, parseTable, readValue, setRow, STAMP_TYPES, titleText,
  translateCell }
  from "./table.js";

const SHOWN = 5;
const MOST_PROBLEMS = 50;
const CLOSED = [...COMPUTED_TYPES, ...STAMP_TYPES];
const plainName = name => String(name).toLowerCase().replace(/[\s_.-]+/g, "");
export const NEW_COLUMN = "+";
export const openColumns = table => table.columns.filter(column => !column.isDeleted && !CLOSED.includes(column.type));

// given: a text of CSV or ready rows of cells -> { names, rows: [{ name: text }] }
export function readGiven(given) {
  const { raw, rows } = typeof given === "string" ? rowsToTable(given, "x") : listToTable(given, "x");
  return { names: parseTable(raw).columns.map(column => column.name), rows };
}

// { "Колонка файла": "Колонка базы" | "" | "+" }: the names a person gave, the rest by equal names. other: what an unknown one becomes.
export function matchColumns(names, table, given = {}, other = "") {
  const open = openColumns(table);
  const taken = new Set();
  return Object.fromEntries(names.map(name => {
    const wanted = Object.hasOwn(given, name) ? String(given[name] || "")
      : open.find(column => plainName(column.name) === plainName(name))?.name
      ?? (table.columns.some(column => plainName(column.name) === plainName(name)) ? "" : other);
    if (!wanted || wanted === NEW_COLUMN) {
      return [name, wanted];
    }
    const column = open.find(entry => entry.name.toLowerCase() === wanted.toLowerCase());
    if (!column) {
      throw new Error(`В базе нет колонки «${wanted}» или она считается сама. Есть: ${open.map(entry => entry.name).join(", ")}`);
    }
    if (taken.has(column.name)) {
      throw new Error(`Две колонки файла ведут в «${column.name}»`);
    }
    taken.add(column.name);
    return [name, column.name];
  }));
}

export function planRows(raw, file, { columns: given, key = "", other = "" } = {}) {
  const table = parseTable(raw);
  const columns = matchColumns(file.names, table, given, other);
  const problems = [];
  const options = new Map();
  const ready = file.rows.map((row, index) =>
    Object.fromEntries(Object.entries(columns).filter(([, target]) => target).flatMap(([name, target]) => {
    const cell = String(row[name] === true ? "да" : row[name] === false ? "нет" : row[name] ?? "").trim();
    if (!cell || target === NEW_COLUMN) {
      return cell ? [[name, cell]] : [];
    }
    const column = table.columns.find(entry => entry.name === target);
    const value = translateCell(cell, { type: "text" }, column);
    if (value === null) {
      problems.push({ row: index + 1, column: target, text: cell.slice(0, 80) });
      return [];
    }
    if (CHOICE_TYPES.includes(column.type)) {
      [readValue(value, column)].flat().filter(option => option && !column.options.includes(option))
        .forEach(option => options.set(target, new Set([...(options.get(target) || []), option])));
    }
    return value === "" ? [] : [[target, column.type === "checkbox" ? value === "[x]" : value]];
  })));
  const keyAt = key ? findColumn(table, key) : -1;
  const keyName = key ? table.columns[keyAt].name : "";
  if (key && !Object.values(columns).includes(keyName)) {
    throw new Error(`Колонка «${keyName}», по которой узнают строку, не сопоставлена ни с одной колонкой файла`);
  }
  const known = new Map(key ? table.rows.map(row => [titleText(row.cells[keyAt] || "").toLowerCase(), row.row]).filter(([value]) => value)
    : []);
  const [added, updated] = [[], []];
  for (const row of ready.filter(entry => Object.keys(entry).length)) {
    const found = key && row[keyName] !== undefined ? known.get(String(row[keyName]).toLowerCase()) : undefined;
    if (found) {
      updated.push({ row: found, values: row });
    } else {
      added.push(row);
    }
  }
  return { columns, added, updated, options, made: Object.keys(columns).filter(name => columns[name] === NEW_COLUMN),
    view: { columns, open: openColumns(table).map(column => column.name), rows: file.rows.length, added: added.length,
      updated: updated.length,
      first: ready.slice(0, SHOWN), problems: problems.slice(0, MOST_PROBLEMS), problem_count: problems.length,
      new_options: Object.fromEntries([...options].map(([column, values]) => [column, [...values]])) } };
}

// The text of the table with the rows in it. stamp as in table.mjs.
export function putRows(given, plan, stamp) {
  let raw = plan.made.reduce((text, name) => addColumn(text, { name, type: "text" }), given);
  for (const [column, values] of plan.options) {
    const old = parseTable(raw).columns.find(entry => entry.name === column);
    raw = changeColumn(raw, column, { ...old, options: [...old.options, ...values],
      ...(old.type === "status" ? { groups: old.groups.map((group, index) => (index ? group : [...group, ...values])) } : {}) });
  }
  for (const { row, values } of plan.updated) {
    raw = setRow(raw, row, values, stamp);
  }
  return addRows(raw, plan.added, stamp);
}
