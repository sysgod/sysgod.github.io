// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A Notion-like table kept in Markdown as a fenced block (spec WK-01 §4 «Таблица в документе»). Shared with the page, so no imports.
// Values, filters, sorting, groups, formulas and relations: tabledata.mjs. The lines above the rows: spec WK-02 «База данных».
// Every change returns the block with only the touched lines rewritten. A plain Markdown table is read by the same functions, all columns
// are text.

export const COLUMN_TYPES = {
  text: "Текст", number: "Число", select: "Выбор", multi: "Несколько", date: "Дата", checkbox: "Галочка", person: "Человек", link: "Ссылка",
  item: "Запись трекера", status: "Статус", files: "Файлы", email: "Почта", phone: "Телефон", place: "Место", formula: "Формула",
  relation: "Связь", rollup: "Сводка по связи", id: "Номер", button: "Кнопка", created: "Когда создано", edited: "Когда изменено",
  creator: "Кто создал", editor: "Кто изменил", verification: "Проверено",
};
const TYPE_ALIASES = { url: "link", relation_to: "relation" };
export const VIEW_KINDS = { table: "Таблица", board: "Доска", list: "Список", gallery: "Галерея", calendar: "Календарь",
  timeline: "Шкала времени", chart: "График", feed: "Лента", form: "Форма", map: "Карта", dashboard: "Панель" };
export const CHOICE_TYPES = ["select", "multi", "status"];
export const COMPUTED_TYPES = ["formula", "rollup", "button"];
export const STAMP_TYPES = ["created", "edited", "creator", "editor", "id"];
export const COLOURS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
export const STATUS_GROUPS = ["Не начато", "Идёт", "Готово"];
const FILTER = /^(.+?)\s+(=|!=|>=|<=|>|<|~|!~)\s*(.*)$/;
// Every word a view line may hold, and what stands after it. The reader, the writer, renaming and the check of a line all use this one
// list.
//   column: name of a column; word: one word or a phrase; columns: names of columns; names: any names; pairs: "name value"; flag: nothing.
// sort, filter, where, paint and row (a row of widgets on a dashboard) have a form of their own.
export const VIEW_SETTINGS = {
  group: "column", date: "column", cover: "word", sub: "column", end: "column", by: "word", size: "word", chart: "word", count: "column",
  text: "word", open: "word", button: "word",
  subby: "word", from: "word", icon: "word", tab: "word", load: "word", height: "word", freeze: "word", fit: "word", shift: "word",
  groupsort: "word", nested: "word", weekstart: "word", place: "column", stack: "word", palette: "word", gridlines: "word", xname: "word",
  yname: "word", labels: "word", goal: "word", legend: "word", center: "word", template: "word", respondent: "column", access: "word",
  thanks: "word", color: "word", title: "word", sign: "word", link: "word", own: "word",
  show: "columns", hide: "columns", ask: "columns", side: "columns", pin: "columns", groups: "names", hidegroups: "names",
  width: "pairs", calc: "pairs",
  wrap: "flag", noicons: "flag", nolines: "flag", noname: "flag", nosplit: "flag", noweekends: "flag", noempty: "flag",
    colourcolumns: "flag",
  nozero: "flag", cumulative: "flag", smooth: "flag", area: "flag", heat: "flag", closed: "flag", nosides: "flag", nodescription: "flag",
  again: "flag", copy: "flag", anonymous: "flag", archived: "flag",
};
const wordsOf = kind => Object.keys(VIEW_SETTINGS).filter(word => VIEW_SETTINGS[word] === kind);
const VIEW_WORDS = Object.keys(VIEW_SETTINGS).filter(word => ["column", "word"].includes(VIEW_SETTINGS[word]));
const VIEW_LISTS = [...wordsOf("columns"), ...wordsOf("names")];
const VIEW_PAIRS = wordsOf("pairs");
const VIEW_FLAGS = wordsOf("flag");
// 2026-12-28, 2026-12-28 14:00, 2026-12-28 → 2026-12-30, and a reminder at the end: ⏰0m, ⏰15m, ⏰1h, ⏰1d
// Who looked at the row, when, and until when it holds: "Алёна 2026-12-28 → 2027-03-28"; without the end it holds for good.
export const VERIFIED_CELL = /^(.+?) (\d{4}-\d{2}-\d{2})(?: → (\d{4}-\d{2}-\d{2}))?$/;
export const DATE_CELL = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?( → \d{4}-\d{2}-\d{2}( \d{2}:\d{2})?)?( ⏰\d+[mhd])?$/;
const YES = /^(\[x\]|да|yes|true|1)$/i;

const split = text => text.match(/[^\n]*\n|[^\n]+$/g) || [];
const bare = line => line.replace(/\r?\n$/, "");
const listOf = text => String(text).split(",").map(part => part.trim()).filter(Boolean);
const safeWord = text => String(text).replace(/[\r\n;|]+/g, " ").trim();
// A formula keeps its own signs, ";" and "||" too; its lines stand in the document with <br>, as lines of a cell do.
const writeLines = text => String(text).trim().replace(/\r?\n/g, "<br>");
const readLines = text => text.replace(/<br\s*\/?>/gi, "\n");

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
  const column = { name: match[1], type, options: [], colours: {}, detail: CHOICE_TYPES.includes(type) ? ""
    : type === "formula" ? readLines(text) : text };
  if (type === "status") {
    const groups = text.split(/\s\/\s/).map(readOptions);
    return { ...column, options: groups.flatMap(group => group.options), groups: groups.map(group => group.options),
      colours: Object.assign({}, ...groups.map(group => group.colours)) };
  }
  return CHOICE_TYPES.includes(type) ? { ...column, ...readOptions(text) } : column;
}

const readPairs = text => Object.fromEntries(listOf(text).map(part => part.match(/^(.+)\s+(\S+)$/)).filter(Boolean)
  .map(match => [match[1], match[2]]));

// "red Цена > 5" colours the row, "cell red Цена > 5" its cell, "red where ("Цена" > "5" and "Кто" = "me")" takes a whole condition.
export function readPaint(text) {
  const [, cell, colour, rest] = text.match(/^(cell\s+)?(\w+)\s+(.*)$/) || [];
  const where = rest?.match(/^where\s+(.+)$/)?.[1];
  const filter = where ? null : rest?.match(FILTER);
  if (!COLOURS.includes(colour) || (!where && !filter)) {
    return null;
  }
  return { colour, isCell: !!cell, ...(where ? { where, column: "", sign: "", value: "" } : { column: filter[1], sign: filter[2],
    value: filter[3] }) };
}

const writePaint = paint => `paint ${paint.isCell && !paint.where ? "cell " : ""}${paint.colour} ${
  paint.where ? `where ${safeWord(paint.where)}`
  : `${paint.column} ${paint.sign} ${safeWord(paint.value)}`}`;

// "row Доска 50, Сумма 25, [[X.md#Другая]] Доска 25 height 300" -> { widgets: [{ name, share }], height }
function readWidgets(text) {
  const [, list, height] = text.match(/^(.*?)(?:\s+height\s+(\d+))?$/);
  return { height: Number(height) || 0, widgets: listOf(list).map(part => {
    const [, name, share] = part.match(/^(.*?)(?:\s+(\d+))?$/);
    return { name: name.trim(), share: Number(share) || 0 };
  }) };
}

// "Доска 2" ends in a number, so its share is always written: else the number would be read as the share.
const writeWidgets = ({ widgets, height }) => widgets.map(({ name, share }) => ({ name, share: share || (/\s\d+$/.test(name)
  ? Math.floor(100 / widgets.length) : 0) }))
  .map(({ name, share }) => `${safeWord(name).replace(/,/g, " ")}${share ? ` ${Math.round(share)}` : ""}`)
  .join(", ") + (height ? ` height ${Math.round(height)}` : "");

export function readView(line) {
  const match = bare(line).match(/^\s*view\s+(.+?)\s*:\s*([a-z]+)\s*(?:;(.*))?$/i);
  if (!match) {
    return null;
  }
  const kind = match[2].toLowerCase();
  const view = { name: match[1], kind: Object.hasOwn(VIEW_KINDS, kind) ? kind : "table", group: "", date: "", cover: "", sorts: [],
    filters: [], paints: [], rows: [], where: "", wrap: false };
  for (const part of (match[3] || "").split(";").map(text => text.trim()).filter(Boolean)) {
    const [word] = part.split(/\s/, 1);
    const value = part.slice(word.length).trim();
    if (VIEW_WORDS.includes(word) || word === "where") {
      view[word] = value;
    } else if (VIEW_LISTS.includes(word)) {
      view[word] = listOf(value);
    } else if (VIEW_PAIRS.includes(word)) {
      view[word] = readPairs(value);
    } else if (VIEW_FLAGS.includes(word)) {
      view[word] = true;
    } else if (word === "row") {
      view.rows.push(readWidgets(value));
    } else if (word === "paint") {
      const paint = readPaint(value);
      if (paint) {
        view.paints.push(paint);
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
  let detail = column.type === "formula" ? writeLines(column.detail || "") : safeWord(column.detail || "");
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
  parts.push(...VIEW_FLAGS.filter(word => view[word]));
  (view.rows || []).filter(row => row.widgets.length).forEach(row => parts.push(`row ${writeWidgets(row)}`));
  (view.sorts || []).forEach(sort => parts.push(`sort ${sort.column}${sort.descending ? " desc" : ""}`));
  (view.filters || []).forEach(filter => parts.push(`filter ${filter.column} ${filter.sign} ${safeWord(filter.value)}`));
  if (view.where) {
    parts.push(`where ${safeWord(view.where)}`);
  }
  (view.paints || []).forEach(paint => parts.push(writePaint(paint)));
  return parts.join("; ");
}

// The other lines above the rows. With a name and words of their own: "template Баг: ...", "rule Готово: ...", "about Цена: note Сколько
// стоит", "question Заявка / Имя: help Как к вам обращаться", "layout heading: Статус, Кто". Once in a table: "subitems Родитель", "depends
// Ждёт; shift gap", "tasks Статус, Кто, Срок", "sprints Спринт; weeks 2", "lock views".
export const NAMED_EXTRAS = ["template", "rule", "about", "question", "layout"];
export const SINGLE_EXTRAS = ["subitems", "depends", "tasks", "sprints", "lock"];
const NAMED_LINE = new RegExp(`^\\s*(${NAMED_EXTRAS.join("|")})\\s+(.+?)\\s*:\\s*(.*)$`, "i");
const SINGLE_LINE = new RegExp(`^\\s*(${SINGLE_EXTRAS.join("|")})\\s+([^;]+?)\\s*(?:;\\s*(.*?))?\\s*$`, "i");

export function readExtra(line) {
  const named = bare(line).match(NAMED_LINE);
  if (named) {
    return { kind: named[1].toLowerCase(), name: named[2], text: named[3].trim() };
  }
  const single = bare(line).match(SINGLE_LINE);
  return single ? { kind: single[1].toLowerCase(), name: single[2], text: single[3] || "" } : null;
}

const writeExtra = extra => {
  const text = String(extra.text || "").replace(/\r?\n/g, "<br>").replace(/(?<!\|)\|(?!\|)/g, " ").trim();
  return `${extra.kind} ${safeWord(extra.name)}${NAMED_EXTRAS.includes(extra.kind) ? `: ${text}` : text ? `; ${text}` : ""}`;
};

// "note Сколько стоит; icon 💰; short" -> { note: "Сколько стоит", icon: "💰", short: true }. The words of a column: ABOUT_WORDS.
export const ABOUT_WORDS = ["note", "icon", "default", "look", "day", "clock", "zone", "one", "notify", "short", "fields", "pick", "format",
  "visible", "deleted", "fill", "when", "docs", "last", "archive", "wrap", "synced", "git"];
export function readWords(text) {
  return Object.fromEntries(String(text).split(";").map(part => part.trim()).filter(Boolean).map(part => {
    const [word] = part.split(/\s/, 1);
    return [word, part.slice(word.length).trim() || true];
  }));
}
export const writeWords = words => Object.entries(words).filter(([, value]) => value !== "" && value !== false && value !== null
  && value !== undefined)
  .map(([word, value]) => (value === true ? word : `${word} ${safeWord(value)}`)).join("; ");

export const aboutOf = (table, name) => readWords(table.extras.find(extra => extra.kind === "about"
  && extra.name.toLowerCase() === String(name).toLowerCase())?.text || "");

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
  table.columns.forEach(column => {
    column.about = aboutOf(table, column.name);
    column.isDeleted = !!column.about.deleted;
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
  if (column.type === "verification" && !VERIFIED_CELL.test(text)) {
    refuse("нужно «Имя ГГГГ-ММ-ДД» или «Имя ГГГГ-ММ-ДД → ГГГГ-ММ-ДД»");
  }
  if (column.type === "person" && column.about?.one && listOf(text).length > 1) {
    refuse("можно одного человека");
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

const NO_WORDS = /^(нет|no|false|0|-|\[ ?\])$/i;
const RUSSIAN_DAY = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?$/;
const twoDigits = text => String(text).padStart(2, "0");
// What a cell becomes when its column gets another type: "да" a tick, "1 200 ₽" a number, "03.12.2026" a date. null: it does not fit.
export function translateCell(cell, from, to) {
  if (!cell || from.type === to.type) {
    return cell;
  }
  const text = from.type === "relation" ? relationNames(cell).join(", ") : from.type === "checkbox" ? (YES.test(cell.trim()) ? "да" : "нет")
    : cell.trim();
  if (to.type === "checkbox") {
    return YES.test(text) ? "[x]" : NO_WORDS.test(text) ? "[ ]" : null;
  }
  if (to.type === "number") {
    const digits = from.type === "checkbox" ? String(Number(text === "да")) : text;
    const bare = digits.replace(/[^\d.,\-−]/g, "").replace("−", "-");
    return [digits, bare].find(entry => entry && readValue(entry, to) !== null) ?? null;
  }
  if (to.type === "date") {
    const [, day, month, year, hours, minutes] = text.match(RUSSIAN_DAY) || [];
    const written = day ? `${year}-${twoDigits(month)}-${twoDigits(day)}${hours ? ` ${twoDigits(hours)}:${minutes}` : ""}` : text;
    return DATE_CELL.test(written) ? written : null;
  }
  try {
    return formatValue(text, { ...to, options: [] });
  } catch {
    return null;
  }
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
const numberIn = cell => Number(String(cell).match(/(\d+)$/)?.[1] || 0);
// The largest number a column of numbers ever gave: a deleted row leaves its own in "about Номер: last 17", nobody gets it again.
export const lastNumber = (table, index) => table.rows.reduce((most, row) => Math.max(most, numberIn(row.cells[index])),
  Number(table.columns[index].about?.last) || 0);

function nextNumbers(table) {
  const last = table.columns.map((column, index) => (column.type === "id" ? lastNumber(table, index) : 0));
  return index => ++last[index];
}

// After rows left the table: was = the table before that.
export function keepNumbers(raw, was) {
  const table = parseTable(raw);
  return was.columns.reduce((text, column, index) => {
    const own = column.type === "id" ? table.columns.findIndex(entry => entry.name === column.name) : -1;
    const most = own >= 0 ? lastNumber(was, index) : 0;
    return most > (own >= 0 ? lastNumber(table, own) : 0) ? setAbout(text, column.name, { last: most }) : text;
  }, raw);
}

// change = { note: "...", short: true, icon: "" }: an empty value takes the word away, the last word takes the line away.
export function setAbout(raw, name, change) {
  const table = parseTable(raw);
  const column = table.columns[findColumn(table, name)];
  const text = writeWords({ ...column.about, ...change });
  return setExtra(raw, "about", column.name, text ? { kind: "about", name: column.name, text } : null);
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
  return keepNumbers(changeLines(raw, table => {
    const places = [...new Set(rows)].map(row => requireRow(table, row).at).sort((first, second) => second - first);
    places.forEach(place => table.lines.splice(place, 1));
  }), parseTable(raw));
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
    const last = table.rows.length ? table.rows[table.rows.length - 1].at : table.headerAt
      + (/\|/.test(table.lines[table.headerAt + 1] || "") ? 1 : 0);   // under the line of dashes, if the empty table has one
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

export const deleteRow = (raw, row) => deleteRows(raw, [row]);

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

function checkNewName(table, name, own) {
  const clean = safeWord(name).replace(/:/g, " ").trim();
  const known = table.columns.find(column => column !== own && column.name.toLowerCase() === clean.toLowerCase());
  if (!clean || known) {
    throw new Error(!clean ? "Назовите колонку" : known.isDeleted ? `Колонка «${clean}» лежит в корзине базы: верните её или сотрите`
      : `Колонка «${clean}» уже есть`);
  }
  return clean;
}

// place: the column stands before this one of the table, without it the last.
export const MOST_COLUMNS = 500;
export function addColumn(raw, column, place) {
  return changeLines(raw, (table, withEnding) => {
    if (table.columns.length >= MOST_COLUMNS) {
      throw new Error(`В таблице уже ${MOST_COLUMNS} колонок, больше нельзя`);
    }
    const name = checkNewName(table, column.name);
    const at = place === undefined ? table.columns.length : findColumn(table, place);
    mapRows(table, (cells, isHeader) => cells.toSpliced(at, 0, isHeader ? name : (column.type === "checkbox" ? "[ ]" : "")));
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
    const own = [table.columns[index].at, table.extras.find(extra => extra.kind === "about"
      && extra.name.toLowerCase() === table.columns[index].name.toLowerCase())?.at].filter(place => place !== undefined);
    own.sort((first, second) => second - first).forEach(place => table.lines.splice(place, 1));
  });
}

function renameInView(view, rename) {
  const next = {};
  for (const word of [...wordsOf("column"), "cover", "freeze"]) {
    next[word] = view[word] ? rename(view[word]) : view[word];
  }
  for (const word of wordsOf("columns")) {
    next[word] = view[word]?.map(name => (name.endsWith("!") ? `${rename(name.slice(0, -1))}!` : rename(name)));
  }
  for (const word of VIEW_PAIRS) {
    next[word] = view[word] && Object.fromEntries(Object.entries(view[word]).map(([name, value]) => [rename(name), value]));
  }
  next.where = rename.inText(view.where || "");
  next.paints = (view.paints || []).map(paint => ({ ...paint, column: rename(paint.column),
    ...(paint.where ? { where: rename.inText(paint.where) } : {}) }));
  return next;
}

// Formulas, rollups, rules and sub-items of the same table follow the new name of a column too.
function renameInLines(table, withEnding, rename) {
  for (const column of table.columns.filter(entry => entry.at !== undefined && ["formula", "rollup"].includes(entry.type))) {
    const detail = column.type === "formula" ? rename.inText(column.detail, true)
      : column.detail.split(";").map(part => rename(part.trim())).join("; ");
    if (detail !== column.detail) {
      table.lines[column.at] = withEnding(writeColumn({ ...column, detail }));
    }
  }
  for (const extra of table.extras) {
    if (["about", "question", "layout"].includes(extra.kind)) {
      const [view, own] = extra.name.split(" / ");
      const name = extra.kind === "about" ? rename(extra.name) : extra.kind === "question" && own ? `${view} / ${rename(own)}` : extra.name;
      const text = extra.kind === "layout" ? extra.text.split(/(,\s*)/).map(rename).join("") : rename.inText(extra.text);
      if (name !== extra.name || text !== extra.text) {
        table.lines[extra.at] = withEnding(writeExtra({ ...extra, name, text }));
      }
      continue;
    }
    const words = extra.text.split(/(?<=\bwhen\s|\bset\s|,\s)(?=\S)/).map(part => {
      const name = part.match(/^(.+?)(?=\s*(?:=|!=|>|<|~)|\s+do\s)/)?.[1];
      return name && rename(name) !== name ? rename(name) + part.slice(name.length) : part;
    }).join("");
    const next = { ...extra, name: SINGLE_EXTRAS.includes(extra.kind) ? extra.name.split(/(,\s*)/).map(rename).join("") : extra.name,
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
    const next = { ...old, ...change, name: isRenamed ? checkNewName(table, change.name, old) : old.name };
    if (old.at !== undefined) {
      table.lines[old.at] = withEnding(writeColumn(next));
    } else if (next.type !== "text" && !table.isPlain) {
      table.lines.splice(1, 0, withEnding(writeColumn(next)));
      table.headerAt++;
      table.rows.forEach(row => row.at++);
      [...table.views, ...table.extras, ...table.columns.filter(entry => entry.at !== undefined)].forEach(entry => entry.at++);
    }
    if (next.type !== old.type && index && ![...COMPUTED_TYPES, "id"].some(type => type === old.type || type === next.type)) {
      table.rows.forEach(row => {
        const words = translateCell(row.cells[index], old, next);
        if (words !== null && words !== row.cells[index]) {
          row.cells[index] = words;
          table.lines[row.at] = withEnding(joinRow(row.cells));
        }
      });
    }
    if (old.type === "id" && next.type === "id" && next.detail !== old.detail) {
      // New letters stand before the old numbers: BUG-7 becomes FIX-7, so one table never holds two kinds of numbers.
      table.rows.filter(row => numberIn(row.cells[index])).forEach(row => {
        row.cells[index] = `${next.detail ? `${next.detail}-` : ""}${numberIn(row.cells[index])}`;
        table.lines[row.at] = withEnding(joinRow(row.cells));
      });
    }
    if (isRenamed) {
      const rename = text => (text === old.name ? next.name : text);
      // In a formula only the words of prop("...") are the name of a column, a text that happens to be the same stays.
      const inProp = new RegExp(`(\\bprop\\(\\s*)(["'])${old.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\2`, "g");
      const bareName = new RegExp(`(?<![\\p{L}\\p{N}_"'.])${old.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_"'(])`, "gu");
      const isWord = /^[\p{L}_][\p{L}\p{N}_]*$/u.test(old.name) && /^[\p{L}_][\p{L}\p{N}_]*$/u.test(next.name);
      rename.inText = (text, isFormula) => {
        if (!isFormula) {
          return text.replaceAll(`"${old.name}"`, `"${next.name}"`).replaceAll(`{${old.name}}`, `{${next.name}}`);
        }
        const named = text.replace(inProp, (whole, before, mark) => `${before}${mark}${next.name}${mark}`);
        // Цена * 2 without prop() works too; words in quotation marks are left alone.
        return named.split(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/).map((part, place) => (place % 2 ? part
          : part.replace(bareName, isWord ? next.name : `prop("${next.name}")`))).join("");
      };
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
      if (view && view.name !== name) {
        table.extras.filter(extra => extra.kind === "question" && extra.name.startsWith(`${name} / `)).forEach(extra => {
          table.lines[extra.at] = withEnding(writeExtra({ ...extra, name: `${view.name} / ${extra.name.slice(name.length + 3)}` }));
        });
      }
      // A dashboard names its widgets: a renamed view keeps its place there, a removed one leaves it.
      if (!view || view.name !== name) {
        table.views.filter(entry => entry !== old && entry.rows?.some(row => row.widgets.some(widget => widget.name === name)))
          .forEach(entry => {
          const rows = entry.rows.map(row => ({ ...row, widgets: row.widgets.map(widget => (widget.name === name ? { ...widget,
            name: view?.name || "" } : widget))
            .filter(widget => widget.name) })).filter(row => row.widgets.length);
          table.lines[entry.at] = withEnding(writeView({ ...entry, rows }));
        });
      }
      table.lines.splice(old.at, 1, ...line);
    } else {
      const last = table.views.length ? table.views[table.views.length - 1].at + 1 : table.headerAt;
      table.lines.splice(last, 0, ...line);
    }
  });
}

// The views stand in the order of names; one that is not named keeps its place after them.
export function orderViews(raw, names) {
  return changeLines(raw, table => {
    const place = view => (names.indexOf(view.name) < 0 ? names.length : names.indexOf(view.name));
    const lines = [...table.views].sort((first, second) => place(first) - place(second)).map(view => table.lines[view.at]);
    table.views.map(view => view.at).forEach((at, index) => {
      table.lines[at] = lines[index];
    });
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
    throw new Error("Нужна строка вида: column Имя: тип, view Имя: вид, rule Имя: when ... do ..., "
      + "template Имя: ..., about Колонка: note ..., "
      + "subitems Колонка");
  }
  return setExtra(raw, extra.kind, extra.name, extra);
}

// extra = null removes the line. SINGLE_EXTRAS stand once in a table.
export function setExtra(raw, kind, name, extra) {
  return changeLines(raw, (table, withEnding) => {
    if (table.isPlain) {
      throw new Error("У простой таблицы нет настроек");
    }
    const isOnce = SINGLE_EXTRAS.includes(kind);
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
