// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A Notion-like table kept in Markdown as a fenced block (spec WK-01 §4 «Таблица в документе»). Shared with the page, so no imports.
// Every change returns the block with only the touched lines rewritten. A plain Markdown table is read by the same functions, all columns
// are text.

export const COLUMN_TYPES = {
  text: "Текст", number: "Число", select: "Выбор", multi: "Несколько", date: "Дата", checkbox: "Галочка", person: "Человек", link: "Ссылка",
  item: "Запись трекера",
};
export const VIEW_KINDS = { table: "Таблица", board: "Доска", gallery: "Галерея", calendar: "Календарь" };
const FILTER = /^(.+?)\s+(=|!=|>=|<=|>|<|~)\s*(.*)$/;
const YES = /^(\[x\]|да|yes|true|1)$/i;

const split = text => text.match(/[^\n]*\n|[^\n]+$/g) || [];
const bare = line => line.replace(/\r?\n$/, "");
const listOf = text => String(text).split(",").map(part => part.trim()).filter(Boolean);
const safeWord = text => String(text).replace(/[\r\n;|]+/g, " ").trim();

function splitRow(line) {
  const inner = bare(line).trim().replace(/^\|/, "");
  const cells = [];
  let cell = "";
  for (let at = 0; at < inner.length; at++) {
    if (inner[at] === "\\" && inner[at + 1] === "|") {
      cell += "|";
      at++;
    } else if (inner[at] === "|") {
      cells.push(cell);
      cell = "";
    } else {
      cell += inner[at];
    }
  }
  if (cell.trim()) {
    cells.push(cell);
  }
  return cells.map(text => text.trim().replace(/<br\s*\/?>/gi, "\n"));
}

const joinRow = cells => `| ${cells.map(cell => cell.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim()).join(" | ")} |`;

function readColumn(line) {
  const match = bare(line).match(/^\s*column\s+(.+?)\s*:\s*([a-z]+)\s*(?:=\s*(.*))?$/i);
  return match ? { name: match[1], type: Object.hasOwn(COLUMN_TYPES, match[2].toLowerCase()) ? match[2].toLowerCase() : "text",
    options: listOf(match[3] || "") }
    : null;
}

function readView(line) {
  const match = bare(line).match(/^\s*view\s+(.+?)\s*:\s*([a-z]+)\s*(?:;(.*))?$/i);
  if (!match) {
    return null;
  }
  const kind = match[2].toLowerCase();
  const view = { name: match[1], kind: Object.hasOwn(VIEW_KINDS, kind) ? kind : "table", group: "", date: "", cover: "", sorts: [],
    filters: [] };
  for (const part of (match[3] || "").split(";").map(text => text.trim()).filter(Boolean)) {
    const [word] = part.split(/\s/, 1);
    const value = part.slice(word.length).trim();
    if (["group", "date", "cover"].includes(word)) {
      view[word] = value;
    } else if (word === "sort") {
      view.sorts.push({ column: value.replace(/\s+(asc|desc)$/i, ""), descending: /\sdesc$/i.test(value) });
    } else if (word === "filter") {
      const filter = value.match(FILTER);
      if (filter) {
        view.filters.push({ column: filter[1], sign: filter[2], value: filter[3] });
      }
    }
  }
  return view;
}

function writeColumn(column) {
  const options = column.options && column.options.length ? ` = ${column.options.map(option => safeWord(option).replace(/,/g, " ")).join(", ")}` : "";
  return `column ${safeWord(column.name)}: ${column.type}${options}`;
}

function writeView(view) {
  const parts = [`view ${safeWord(view.name)}: ${view.kind}`];
  for (const word of ["group", "date", "cover"]) {
    if (view[word]) {
      parts.push(`${word} ${view[word]}`);
    }
  }
  (view.sorts || []).forEach(sort => parts.push(`sort ${sort.column}${sort.descending ? " desc" : ""}`));
  (view.filters || []).forEach(filter => parts.push(`filter ${filter.column} ${filter.sign} ${safeWord(filter.value)}`));
  return parts.join("; ");
}

// { name, isPlain, columns: [{ name, type, options }], views, rows: [{ row, cells }], lines, headerAt }. row counts from 1.
export function parseTable(raw) {
  const lines = split(raw);
  const isPlain = !/^\s*(`{3,}|~{3,})/.test(lines[0] || "");
  const table = { name: isPlain ? "" : bare(lines[0]).replace(/^\s*[`~]+\s*table\s*/i, "").trim(), isPlain, columns: [], views: [],
    rows: [], lines, headerAt: -1 };
  const defined = new Map();
  lines.forEach((line, index) => {
    if (table.headerAt >= 0) {
      const isRow = line.includes("|") && !(index === table.headerAt + 1 && /^[\s|:-]+$/.test(bare(line)));
      if (isRow) {
        table.rows.push({ row: table.rows.length + 1, at: index, cells: splitRow(line) });
      }
      return;
    }
    const column = isPlain ? null : readColumn(line);
    const view = isPlain || column ? null : readView(line);
    if (column) {
      defined.set(column.name, { ...column, at: index });
    } else if (view) {
      table.views.push({ ...view, at: index });
    } else if (line.includes("|")) {
      table.headerAt = index;
      table.columns = splitRow(line).map(name => ({ name, type: "text", options: [], ...(defined.get(name) || {}) }));
    }
  });
  table.rows.forEach(row => {
    row.cells = table.columns.map((_, index) => row.cells[index] ?? "");
  });
  return table;
}

export const writeTable = table => table.lines.join("");

export function findColumn(table, name) {
  const wanted = String(name).trim().toLowerCase();
  const index = table.columns.findIndex(column => column.name.toLowerCase() === wanted);
  if (index < 0) {
    throw new Error(`Нет колонки «${name}». Есть: ${table.columns.map(column => column.name).join(", ")}`);
  }
  return index;
}

export function readValue(cell, column) {
  if (column.type === "checkbox") {
    return YES.test(cell.trim());
  }
  if (column.type === "multi") {
    return listOf(cell);
  }
  if (column.type === "number") {
    const number = Number(cell.replace(/[\s\u00a0]/g, "").replace(",", "."));
    return cell.trim() && Number.isFinite(number) ? number : null;
  }
  return cell;
}

export function formatValue(value, column) {
  const refuse = help => {
    throw new Error(`«${column.name}»: ${help}, пришло «${String(value).slice(0, 60)}»`);
  };
  if (column.type === "checkbox") {
    return value === true || YES.test(String(value).trim()) ? "[x]" : "[ ]";
  }
  if (value === null || value === undefined || value === "") {
    return "";
  }
  const text = (Array.isArray(value) ? value.join(", ") : String(value)).trim();
  if (column.type === "number" && readValue(text, column) === null) {
    refuse("нужно число");
  }
  if (column.type === "date" && !/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(text)) {
    refuse("нужна дата ГГГГ-ММ-ДД");
  }
  if (column.type === "item" && !/^[BTDIP]-\d+(\.\d+)?$/.test(text)) {
    refuse("нужен номер записи, например B-12");
  }
  const chosen = column.type === "select" ? [text] : listOf(text);
  if (["select", "multi"].includes(column.type) && column.options.length && chosen.some(option => !column.options.includes(option))) {
    refuse(`можно ${column.options.join(", ")}`);
  }
  return text;
}

function changeLines(raw, change) {
  const table = parseTable(raw);
  const ending = /\r\n$/.test(table.lines[0]) ? "\r\n" : "\n";
  change(table, text => text + ending);
  return table.lines.join("");
}

function requireRow(table, row) {
  const found = table.rows[row - 1];
  if (!found) {
    throw new Error(`Нет строки ${row}, в таблице ${table.rows.length}`);
  }
  return found;
}

function putCells(table, cells, values) {
  for (const [name, value] of Object.entries(values)) {
    const index = findColumn(table, name);
    cells[index] = formatValue(value, table.columns[index]);
  }
  return joinRow(cells);
}

export function setRow(raw, row, values) {
  return changeLines(raw, table => {
    const target = requireRow(table, row);
    const lineEnding = table.lines[target.at].match(/\r?\n?$/)[0];
    table.lines[target.at] = putCells(table, [...target.cells], values) + lineEnding;
  });
}

export function addRow(raw, values = {}) {
  return changeLines(raw, (table, withEnding) => {
    if (table.headerAt < 0) {
      throw new Error("В таблице нет строки с названиями колонок");
    }
    const empty = table.columns.map(column => (column.type === "checkbox" ? "[ ]" : ""));
    const last = table.rows.length ? table.rows[table.rows.length - 1].at : table.headerAt + (table.isPlain ? 1 : 0);
    if (!table.lines[last].endsWith("\n")) {
      table.lines[last] = withEnding(table.lines[last]);
    }
    table.lines.splice(last + 1, 0, withEnding(putCells(table, empty, values)));
  });
}

export function deleteRow(raw, row) {
  return changeLines(raw, table => {
    table.lines.splice(requireRow(table, row).at, 1);
  });
}

function mapRows(table, change) {
  for (const target of [{ at: table.headerAt, cells: table.columns.map(column => column.name), isHeader: true }, ...table.rows]) {
    const lineEnding = table.lines[target.at].match(/\r?\n?$/)[0];
    table.lines[target.at] = joinRow(change([...target.cells], !!target.isHeader)) + lineEnding;
  }
  if (table.isPlain) {
    const lineEnding = table.lines[table.headerAt + 1].match(/\r?\n?$/)[0];
    const count = splitRow(table.lines[table.headerAt]).length;
    table.lines[table.headerAt + 1] = `|${"---|".repeat(count)}${lineEnding}`;
  }
}

function checkNewName(table, name) {
  const clean = safeWord(name).replace(/:/g, " ").trim();
  if (!clean || table.columns.some(column => column.name.toLowerCase() === clean.toLowerCase())) {
    throw new Error(clean ? `Колонка «${clean}» уже есть` : "Назовите колонку");
  }
  return clean;
}

export function addColumn(raw, column) {
  return changeLines(raw, (table, withEnding) => {
    const name = checkNewName(table, column.name);
    mapRows(table, (cells, isHeader) => [...cells, isHeader ? name : (column.type === "checkbox" ? "[ ]" : "")]);
    if (!table.isPlain && column.type !== "text") {
      table.lines.splice(1, 0, withEnding(writeColumn({ ...column, name })));
    }
  });
}

export function deleteColumn(raw, name) {
  return changeLines(raw, table => {
    const index = findColumn(table, name);
    if (table.columns.length === 1) {
      throw new Error("Это последняя колонка, удалите таблицу целиком");
    }
    mapRows(table, cells => cells.filter((_, position) => position !== index));
    if (table.columns[index].at !== undefined) {
      table.lines.splice(table.columns[index].at, 1);
    }
  });
}

// Type, options or name of a column. Views that name the column follow the new name.
export function changeColumn(raw, name, change) {
  return changeLines(raw, (table, withEnding) => {
    const index = findColumn(table, name);
    const old = table.columns[index];
    const isRenamed = change.name !== undefined && safeWord(change.name) !== old.name;
    const next = { ...old, ...change, name: isRenamed ? checkNewName(table, change.name) : old.name };
    if (old.at !== undefined) {
      table.lines[old.at] = withEnding(writeColumn(next));
    } else if (next.type !== "text" && !table.isPlain) {
      table.lines.splice(1, 0, withEnding(writeColumn(next)));
      table.headerAt++;
      table.rows.forEach(row => row.at++);
      table.views.forEach(view => view.at++);
    }
    if (isRenamed) {
      const rename = text => (text === old.name ? next.name : text);
      mapRows(table, (cells, isHeader) => (isHeader ? cells.map((cell, position) => (position === index ? next.name : cell)) : cells));
      table.views.forEach(view => {
        const renamed = { ...view, group: rename(view.group), date: rename(view.date), cover: rename(view.cover),
          sorts: view.sorts.map(sort => ({ ...sort, column: rename(sort.column) })),
          filters: view.filters.map(filter => ({ ...filter, column: rename(filter.column) })) };
        table.lines[view.at] = withEnding(writeView(renamed));
      });
    }
  });
}

// Puts a view in place of the one with the same name, or adds it. view = null removes it.
export function setView(raw, name, view) {
  return changeLines(raw, (table, withEnding) => {
    if (table.isPlain) {
      throw new Error("У простой таблицы нет видов");
    }
    const old = table.views.find(entry => entry.name === name);
    const line = view ? [withEnding(writeView(view))] : [];
    if (old) {
      table.lines.splice(old.at, 1, ...line);
    } else {
      const last = table.views.length ? table.views[table.views.length - 1].at + 1 : table.headerAt;
      table.lines.splice(last, 0, ...line);
    }
  });
}

function compareValues(first, second) {
  const isEmpty = value => value === null || value === "" || (Array.isArray(value) && !value.length);
  if (isEmpty(first) || isEmpty(second)) {
    return isEmpty(first) - isEmpty(second);
  }
  if (typeof first === "number" || typeof first === "boolean") {
    return Number(first) - Number(second);
  }
  return String(first).localeCompare(String(second), "ru", { numeric: true });
}

function passes(cell, column, filter) {
  const value = readValue(cell, column);
  if (column.type === "checkbox") {
    return (value === YES.test(filter.value)) === (filter.sign !== "!=");
  }
  if (Array.isArray(value)) {
    const isIn = filter.value ? value.some(option => option.toLowerCase() === filter.value.toLowerCase()) : !value.length;
    return filter.sign === "~" ? cell.toLowerCase().includes(filter.value.toLowerCase()) : isIn === (filter.sign !== "!=");
  }
  if (filter.sign === "~") {
    return cell.toLowerCase().includes(filter.value.toLowerCase());
  }
  if (filter.sign === "=" || filter.sign === "!=") {
    return (cell.trim().toLowerCase() === filter.value.trim().toLowerCase()) === (filter.sign === "=");
  }
  const wanted = readValue(filter.value, column);
  if (value === null || value === "" || wanted === null) {
    return false;
  }
  const order = compareValues(value, wanted);
  return { ">": order > 0, "<": order < 0, ">=": order >= 0, "<=": order <= 0 }[filter.sign];
}

export function viewRows(table, view) {
  if (!view) {
    return table.rows;
  }
  const columnAt = name => table.columns.findIndex(column => column.name === name);
  const filters = (view.filters || []).filter(filter => columnAt(filter.column) >= 0);
  const sorts = (view.sorts || []).filter(sort => columnAt(sort.column) >= 0);
  const kept = table.rows.filter(row => filters.every(filter => {
    const index = columnAt(filter.column);
    return passes(row.cells[index], table.columns[index], filter);
  }));
  return kept.sort((first, second) => {
    for (const sort of sorts) {
      const index = columnAt(sort.column);
      const values = [first, second].map(row => readValue(row.cells[index], table.columns[index]));
      const isEmpty = values.map(value => value === null || value === "");
      const order = compareValues(values[0], values[1]);
      if (order) {
        return sort.descending && !isEmpty[0] && !isEmpty[1] ? -order : order;
      }
    }
    return first.row - second.row;
  });
}

export function newTable(name) {
  return `\`\`\`table ${safeWord(name) || "Таблица"}\ncolumn Статус: select = Новый, В работе, Готово\ncolumn Дата: date\n`
    + "view Таблица: table\nview Доска: board; group Статус\n| Название | Статус | Дата |\n| | Новый | |\n```\n";
}
