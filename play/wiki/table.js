// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A Notion-like table kept in Markdown as a fenced block (spec WK-01 §4 «Таблица в документе»). Shared with the page, so no imports.
// Values, filters, sorting, groups, formulas and relations: tabledata.mjs. The lines above the rows: spec WK-02 «База данных».
// Every change returns the block with only the touched lines rewritten. A plain Markdown table is read by the same functions, all columns
// are text.

export const COLUMN_TYPES = {
  text: "Текст", number: "Число", select: "Выбор", multi: "Несколько", date: "Дата", checkbox: "Галочка", person: "Человек", link: "Ссылка",
  item: "Запись трекера", status: "Статус", files: "Файлы", email: "Почта", phone: "Телефон", place: "Место", formula: "Формула",
  relation: "Связь", rollup: "Сводка по связи", id: "Номер", button: "Кнопка", created: "Когда создано", edited: "Когда изменено",
  creator: "Кто создал", editor: "Кто изменил",
};
const TYPE_ALIASES = { url: "link", relation_to: "relation" };
export const VIEW_KINDS = { table: "Таблица", board: "Доска", list: "Список", gallery: "Галерея", calendar: "Календарь",
  timeline: "Шкала времени", chart: "График", feed: "Лента", form: "Форма" };
export const CHOICE_TYPES = ["select", "multi", "status"];
export const COMPUTED_TYPES = ["formula", "rollup", "button"];
export const STAMP_TYPES = ["created", "edited", "creator", "editor", "id"];
export const COLOURS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
export const STATUS_GROUPS = ["Не начато", "Идёт", "Готово"];
const FILTER = /^(.+?)\s+(=|!=|>=|<=|>|<|~|!~)\s*(.*)$/;
// Words of a view line: one value, a list of columns, or a list of "column value" pairs.
const VIEW_WORDS = ["group", "date", "cover", "sub", "end", "by", "size", "chart", "count", "text", "open", "button"];
const VIEW_LISTS = ["show", "hide", "ask"];
const VIEW_PAIRS = ["width", "calc"];
// 2026-12-28, 2026-12-28 14:00, 2026-12-28 → 2026-12-30, and a reminder at the end: ⏰0m, ⏰15m, ⏰1h, ⏰1d
export const DATE_CELL = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?( → \d{4}-\d{2}-\d{2}( \d{2}:\d{2})?)?( ⏰\d+[mhd])?$/;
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

function readOptions(text) {
  const colours = {};
  const options = listOf(text).map(part => {
    const coloured = part.match(/^(.*?)\s*\{(\w+)\}$/);
    if (coloured && COLOURS.includes(coloured[2])) {
      colours[coloured[1]] = coloured[2];
      return coloured[1];
    }
    return part;
  });
  return { options, colours };
}

// { name, type, options, colours, groups (of a status), detail (the text after "=" of every other type) }
export function readColumn(line) {
  const match = bare(line).match(/^\s*column\s+(.+?)\s*:\s*([a-z_]+)\s*(?:=\s*(.*))?$/i);
  if (!match) {
    return null;
  }
  const word = match[2].toLowerCase();
  const type = Object.hasOwn(COLUMN_TYPES, word) ? word : TYPE_ALIASES[word] || "text";
  const text = (match[3] || "").trim();
  const column = { name: match[1], type, options: [], colours: {}, detail: CHOICE_TYPES.includes(type) ? "" : text };
  if (type === "status") {
    const groups = text.split(/\s\/\s/).map(readOptions);
    return { ...column, options: groups.flatMap(group => group.options), groups: groups.map(group => group.options),
      colours: Object.assign({}, ...groups.map(group => group.colours)) };
  }
  return CHOICE_TYPES.includes(type) ? { ...column, ...readOptions(text) } : column;
}

const readPairs = text => Object.fromEntries(listOf(text).map(part => part.match(/^(.+)\s+(\S+)$/)).filter(Boolean)
  .map(match => [match[1], match[2]]));

export function readView(line) {
  const match = bare(line).match(/^\s*view\s+(.+?)\s*:\s*([a-z]+)\s*(?:;(.*))?$/i);
  if (!match) {
    return null;
  }
  const kind = match[2].toLowerCase();
  const view = { name: match[1], kind: Object.hasOwn(VIEW_KINDS, kind) ? kind : "table", group: "", date: "", cover: "", sorts: [],
    filters: [], paints: [], where: "", wrap: false };
  for (const part of (match[3] || "").split(";").map(text => text.trim()).filter(Boolean)) {
    const [word] = part.split(/\s/, 1);
    const value = part.slice(word.length).trim();
    if (VIEW_WORDS.includes(word) || word === "where") {
      view[word] = value;
    } else if (VIEW_LISTS.includes(word)) {
      view[word] = listOf(value);
    } else if (VIEW_PAIRS.includes(word)) {
      view[word] = readPairs(value);
    } else if (word === "wrap") {
      view.wrap = true;
    } else if (word === "paint") {
      const [colour] = value.split(/\s/, 1);
      const filter = value.slice(colour.length).trim().match(FILTER);
      if (filter && COLOURS.includes(colour)) {
        view.paints.push({ colour, column: filter[1], sign: filter[2], value: filter[3] });
      }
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

const writeOption = (option, colours) => {
  const name = safeWord(option).replace(/[,{}]/g, " ").trim();
  return colours && colours[option] ? `${name} {${colours[option]}}` : name;
};

export function writeColumn(column) {
  let detail = safeWord(column.detail || "");
  if (column.type === "status" && column.groups) {
    detail = column.groups.map(group => group.map(option => writeOption(option, column.colours)).join(", ")).join(" / ");
  } else if (CHOICE_TYPES.includes(column.type)) {
    detail = (column.options || []).map(option => writeOption(option, column.colours)).join(", ");
  } else if (column.type === "relation" || column.type === "rollup") {
    detail = String(column.detail || "").replace(/[\r\n|]+/g, " ").trim();
  }
  return `column ${safeWord(column.name)}: ${column.type}${detail ? ` = ${detail}` : ""}`;
}

export function writeView(view) {
  const parts = [`view ${safeWord(view.name)}: ${view.kind}`];
  for (const word of VIEW_WORDS) {
    if (view[word]) {
      parts.push(`${word} ${safeWord(view[word])}`);
    }
  }
  for (const word of VIEW_LISTS) {
    if (view[word]?.length) {
      parts.push(`${word} ${view[word].join(", ")}`);
    }
  }
  for (const word of VIEW_PAIRS) {
    const pairs = Object.entries(view[word] || {}).map(pair => pair.join(" "));
    if (pairs.length) {
      parts.push(`${word} ${pairs.join(", ")}`);
    }
  }
  if (view.wrap) {
    parts.push("wrap");
  }
  (view.sorts || []).forEach(sort => parts.push(`sort ${sort.column}${sort.descending ? " desc" : ""}`));
  (view.filters || []).forEach(filter => parts.push(`filter ${filter.column} ${filter.sign} ${safeWord(filter.value)}`));
  if (view.where) {
    parts.push(`where ${safeWord(view.where)}`);
  }
  (view.paints || []).forEach(paint => parts.push(`paint ${paint.colour} ${paint.column} ${paint.sign} ${safeWord(paint.value)}`));
  return parts.join("; ");
}

// The other lines above the rows: "template Баг: ...", "rule Готово: ...", "subitems Родитель", "depends Ждёт".
export function readExtra(line) {
  const named = bare(line).match(/^\s*(template|rule)\s+(.+?)\s*:\s*(.*)$/i);
  if (named) {
    return { kind: named[1].toLowerCase(), name: named[2], text: named[3].trim() };
  }
  const plain = bare(line).match(/^\s*(subitems|depends)\s+(.+?)\s*$/i);
  return plain ? { kind: plain[1].toLowerCase(), name: plain[2], text: "" } : null;
}

const writeExtra = extra => `${extra.kind} ${safeWord(extra.name)}${["template", "rule"].includes(extra.kind)
  ? `: ${String(extra.text).replace(/[\r\n|]+/g, " ").trim()}` : ""}`;

// { name, isPlain, columns: [{ name, type, options }], views, rows: [{ row, cells }], lines, headerAt }. row counts from 1.
export function parseTable(raw) {
  const lines = split(raw);
  const isPlain = !/^\s*(`{3,}|~{3,})/.test(lines[0] || "");
  const table = { name: isPlain ? "" : bare(lines[0]).replace(/^\s*[`~]+\s*(table|linked)\s*/i, "").trim(), isPlain, columns: [],
    views: [], extras: [], rows: [], lines, headerAt: -1 };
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
    const extra = isPlain || column || view ? null : readExtra(line);
    if (column) {
      defined.set(column.name, { ...column, at: index });
    } else if (view) {
      table.views.push({ ...view, at: index });
    } else if (extra) {
      table.extras.push({ ...extra, at: index });
    } else if (line.includes("|")) {
      table.headerAt = index;
      table.columns = splitRow(line).map(name => ({ name, type: "text", options: [], colours: {}, detail: "",
        ...(defined.get(name) || {}) }));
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

// The words of a cell that is a link: a row with its own page keeps [its name](folder/page.md) in the first column.
export const titleText = cell => {
  const link = String(cell).trim().match(/^\[((?:[^\]\\]|\\.)*)\]\(<?([^)>]+)>?\)$/);
  return link ? link[1].replace(/\\(.)/g, "$1") : String(cell).trim();
};
export const titleTarget = cell => String(cell).trim().match(/^\[(?:[^\]\\]|\\.)*\]\(<?([^)>]+\.md)>?\)$/)?.[1] || "";
export const relationNames = cell => {
  const names = [...String(cell).matchAll(/\[\[([^\]]+)\]\]/g)].map(match => match[1].trim());
  return names.length ? names : listOf(cell);
};

export function readValue(cell, column) {
  if (column.type === "checkbox") {
    return YES.test(cell.trim());
  }
  if (column.type === "multi") {
    return listOf(cell);
  }
  if (column.type === "relation") {
    return relationNames(cell);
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
  if (column.type === "relation") {
    return (Array.isArray(value) ? value : relationNames(String(value))).map(name => `[[${String(name).replace(/[[\]]/g, "")}]]`)
      .join(", ");
  }
  const text = (Array.isArray(value) ? value.join(", ") : String(value)).trim();
  if (COMPUTED_TYPES.includes(column.type)) {
    refuse("это считается само, ячейку не заполняют");
  }
  if (column.type === "number" && readValue(text, column) === null) {
    refuse("нужно число");
  }
  if (column.type === "date" && !DATE_CELL.test(text)) {
    refuse("нужна дата ГГГГ-ММ-ДД, с временем ГГГГ-ММ-ДД ЧЧ:ММ, срок ГГГГ-ММ-ДД → ГГГГ-ММ-ДД");
  }
  if (column.type === "email" && !/^[^\s@]+@[^\s@]+$/.test(text)) {
    refuse("нужен адрес почты");
  }
  if (column.type === "item" && !/^[BTDIP]-\d+(\.\d+)?$/.test(text)) {
    refuse("нужен номер записи, например B-12");
  }
  const chosen = column.type === "multi" ? listOf(text) : [text];
  if (CHOICE_TYPES.includes(column.type) && column.options.length && chosen.some(option => !column.options.includes(option))) {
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

// A row that already holds these values keeps its line as it was written, and nobody becomes its editor.
function holdsValues(table, row, values) {
  return Object.entries(values).every(([name, value]) => {
    const index = findColumn(table, name);
    return row.cells[index] === formatValue(value, table.columns[index]);
  });
}

function putCells(table, cells, values) {
  for (const [name, value] of Object.entries(values)) {
    const index = findColumn(table, name);
    cells[index] = formatValue(value, table.columns[index]);
  }
  return joinRow(cells);
}

// Columns that fill themselves. stamp = { time: "2026-12-28 14:00", person: "Алёна" }; without it they stay as they are.
// numbers gives the next one of every column of numbers; it is there for a new row only.
function nextNumbers(table) {
  const last = table.columns.map((column, index) => (column.type === "id"
    ? table.rows.reduce((most, row) => Math.max(most, Number(row.cells[index].match(/(\d+)$/)?.[1] || 0)), 0) : 0));
  return index => ++last[index];
}

function stampCells(table, cells, stamp, numbers) {
  const isNew = !!numbers;
  table.columns.forEach((column, index) => {
    if (stamp && (column.type === "edited" || (isNew && column.type === "created"))) {
      cells[index] = stamp.time;
    } else if (stamp && (column.type === "editor" || (isNew && column.type === "creator"))) {
      cells[index] = stamp.person;
    } else if (isNew && column.type === "id") {
      cells[index] = `${column.detail ? `${column.detail}-` : ""}${numbers(index)}`;
    }
  });
  return cells;
}

export function setRow(raw, row, values, stamp) {
  return setRows(raw, [row], values, stamp);
}

export function setRows(raw, rows, values, stamp) {
  return changeLines(raw, table => {
    for (const row of rows) {
      const target = requireRow(table, row);
      if (holdsValues(table, target, values)) {
        continue;
      }
      const lineEnding = table.lines[target.at].match(/\r?\n?$/)[0];
      table.lines[target.at] = putCells(table, stampCells(table, [...target.cells], stamp, null), values) + lineEnding;
    }
  });
}

export function deleteRows(raw, rows) {
  return changeLines(raw, table => {
    const places = rows.map(row => requireRow(table, row).at).sort((first, second) => second - first);
    places.forEach(place => table.lines.splice(place, 1));
  });
}

// Moves a row to stand before another one (0 = to the end).
export function moveRow(raw, row, before) {
  return changeLines(raw, table => {
    const source = requireRow(table, row);
    const goal = before ? requireRow(table, before).at : table.rows[table.rows.length - 1].at + 1;
    if (!table.lines[source.at].endsWith("\n")) {
      return;
    }
    const [line] = table.lines.splice(source.at, 1);
    table.lines.splice(goal > source.at ? goal - 1 : goal, 0, line);
  });
}

export function addRow(raw, values = {}, stamp = null) {
  return addRows(raw, [values], stamp);
}

export function addRows(raw, list, stamp = null) {
  return changeLines(raw, (table, withEnding) => {
    if (table.headerAt < 0) {
      throw new Error("В таблице нет строки с названиями колонок");
    }
    const last = table.rows.length ? table.rows[table.rows.length - 1].at : table.headerAt + (table.isPlain ? 1 : 0);
    if (!table.lines[last].endsWith("\n")) {
      table.lines[last] = withEnding(table.lines[last]);
    }
    const numbers = nextNumbers(table);
    const lines = list.map(values => {
      const empty = table.columns.map(column => (column.type === "checkbox" ? "[ ]" : ""));
      return withEnding(putCells(table, stampCells(table, empty, stamp, numbers), values));
    });
    table.lines.splice(last + 1, 0, ...lines);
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

function renameInView(view, rename) {
  const next = {};
  for (const word of ["group", "date", "cover", "sub", "end", "count"]) {
    next[word] = view[word] ? rename(view[word]) : view[word];
  }
  for (const word of VIEW_LISTS) {
    next[word] = view[word]?.map(name => (name.endsWith("!") ? `${rename(name.slice(0, -1))}!` : rename(name)));
  }
  for (const word of VIEW_PAIRS) {
    next[word] = view[word] && Object.fromEntries(Object.entries(view[word]).map(([name, value]) => [rename(name), value]));
  }
  next.where = rename.inText(view.where || "");
  next.paints = (view.paints || []).map(paint => ({ ...paint, column: rename(paint.column) }));
  return next;
}

// Formulas, rollups, rules and sub-items of the same table follow the new name of a column too.
function renameInLines(table, withEnding, rename) {
  for (const column of table.columns.filter(entry => entry.at !== undefined && ["formula", "rollup"].includes(entry.type))) {
    const detail = column.type === "formula" ? rename.inText(column.detail)
      : column.detail.split(";").map(part => rename(part.trim())).join("; ");
    if (detail !== column.detail) {
      table.lines[column.at] = withEnding(writeColumn({ ...column, detail }));
    }
  }
  for (const extra of table.extras) {
    const words = extra.text.split(/(?<=\bwhen\s|\bset\s|,\s)(?=\S)/).map(part => {
      const name = part.match(/^(.+?)(?=\s*(?:=|!=|>|<|~)|\s+do\s)/)?.[1];
      return name && rename(name) !== name ? rename(name) + part.slice(name.length) : part;
    }).join("");
    const next = { ...extra, name: ["subitems", "depends"].includes(extra.kind) ? rename(extra.name) : extra.name,
      text: rename.inText(words) };
    if (next.name !== extra.name || next.text !== extra.text) {
      table.lines[extra.at] = withEnding(writeExtra(next));
    }
  }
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
      [...table.views, ...table.extras, ...table.columns.filter(entry => entry.at !== undefined)].forEach(entry => entry.at++);
    }
    if (isRenamed) {
      const rename = text => (text === old.name ? next.name : text);
      rename.inText = text => text.replaceAll(`"${old.name}"`, `"${next.name}"`).replaceAll(`{${old.name}}`, `{${next.name}}`);
      mapRows(table, (cells, isHeader) => (isHeader ? cells.map((cell, position) => (position === index ? next.name : cell)) : cells));
      table.views.forEach(view => {
        const renamed = { ...view, ...renameInView(view, rename),
          sorts: view.sorts.map(sort => ({ ...sort, column: rename(sort.column) })),
          filters: view.filters.map(filter => ({ ...filter, column: rename(filter.column) })) };
        table.lines[view.at] = withEnding(writeView(renamed));
      });
      renameInLines(table, withEnding, rename);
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

// Puts one line of the description of a table in place, written as it stands in the document:
// "column Цена: number = usd", "view Доска: board; group Статус", "rule ...", "template ...", "subitems Родитель", "depends Ждёт".
export function defineLine(raw, line) {
  const column = readColumn(line);
  if (column) {
    const isKnown = parseTable(raw).columns.some(entry => entry.name.toLowerCase() === column.name.toLowerCase());
    return isKnown ? changeColumn(raw, column.name, column) : addColumn(raw, column);
  }
  const view = readView(line);
  if (view) {
    return setView(raw, view.name, view);
  }
  const extra = readExtra(line);
  if (!extra) {
    throw new Error("Нужна строка вида: column Имя: тип, view Имя: вид, rule Имя: when ... do ..., template Имя: ..., subitems Колонка");
  }
  return setExtra(raw, extra.kind, extra.name, extra);
}

// extra = null removes the line. subitems and depends stand once in a table.
export function setExtra(raw, kind, name, extra) {
  return changeLines(raw, (table, withEnding) => {
    if (table.isPlain) {
      throw new Error("У простой таблицы нет настроек");
    }
    const isOnce = ["subitems", "depends"].includes(kind);
    const old = table.extras.find(entry => entry.kind === kind && (isOnce || entry.name === name));
    const line = extra ? [withEnding(writeExtra(extra))] : [];
    if (old) {
      table.lines.splice(old.at, 1, ...line);
    } else if (table.headerAt >= 0) {
      table.lines.splice(table.headerAt, 0, ...line);
    }
  });
}

export function deleteLine(raw, kind, name) {
  if (kind === "column") {
    return deleteColumn(raw, name);
  }
  return kind === "view" ? setView(raw, name, null) : setExtra(raw, kind, name, null);
}

export function newTable(name) {
  return `\`\`\`table ${safeWord(name) || "Таблица"}\ncolumn Статус: select = Новый, В работе, Готово\ncolumn Дата: date\n`
    + "view Таблица: table\nview Доска: board; group Статус\n| Название | Статус | Дата |\n| | Новый | |\n```\n";
}
