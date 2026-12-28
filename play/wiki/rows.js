// The document as a flat list of rows, one row for one block. Only a row that was really changed is written anew, all other bytes stay as
// they were. A container (a folding block, columns) is an "open" row, its content and a "close" row.
import { bare, parseBlocks, readAttributes, splitLines, toggleTitle, writeAttributes } from "./markdown.js";
import { newTable } from "./table.js";

export const TEXT_KINDS = ["paragraph", "heading", "item", "quote", "callout"];
export const GRID_KINDS = ["table", "database", "linked"];
// Rows shown as they are written in the file; they are changed as text in a window.
export const PLAIN_KINDS = ["frontmatter", "comment"];
export const TONES = { note: "Заметка", tip: "Совет", important: "Важно", warning: "Осторожно", caution: "Опасно" };
export const CALLOUT_ICONS = { note: "💡", tip: "✅", important: "📌", warning: "⚠️", caution: "⛔" };

let lastNumber = 0;
export const nextId = () => String(++lastNumber);
const withoutEnding = text => text.replace(/\r?\n$/, "");
const plainEndings = text => text.replace(/\r\n/g, "\n");
export const quoteText = raw => splitLines(raw).map(line => bare(line).replace(/^ {0,3}>[ \t]?/, "")).join("\n");
export const nextMarker = marker => (/^\d/.test(marker) ? `${Number.parseInt(marker, 10) + 1}${marker.replace(/^\d+/, "")}` : marker);
export const isNumbered = row => row.kind === "item" && /^\d/.test(row.marker);

// The settings of a block stand at the end of its last line: "текст <!-- color=red_bg -->"
function splitAttributes(text) {
  const at = text.lastIndexOf("\n") + 1;
  const { text: line, attributes } = readAttributes(text.slice(at));
  return { value: text.slice(0, at) + line, attributes };
}

function readCode(block, body) {
  const lines = body.split("\n");
  if (block.indented) {
    return { isIndented: true, info: "", value: lines.map(line => line.replace(/^( {4}|\t)/, "")).join("\n") };
  }
  const [, fence, info] = lines[0].match(/^(\s*[`~]{3,})(.*)$/);
  return { fence, info: info.trim(), value: lines.slice(1, block.closed ? -1 : undefined).join("\n") };
}

export function readFields(block) {
  const raw = plainEndings(block.raw);
  const body = withoutEnding(raw);
  switch (block.kind) {
    case "heading": return { lead: raw.startsWith("\uFEFF") ? "\uFEFF" : "", level: block.level, ...splitAttributes(block.text) };
    case "item": return { ...splitAttributes(body.slice(Math.min(block.prefix.length, body.length))), indent: block.prefix.match(/^\s*/)[0],
      marker: block.marker, gap: block.prefix.match(/^\s*\S+(\s*)/)[1] || " ", checked: block.checked };
    case "quote": return splitAttributes(quoteText(body));
    case "callout": return { tone: block.tone, icon: block.icon || "", attributes: block.color ? { color: block.color } : {},
      value: quoteText(body).split("\n").slice(1).join("\n") };
    case "code":
    case "widget": return { name: block.name, ...readCode(block, body) };
    case "open": {
      const { value, attributes } = splitAttributes(block.name === "toggle" ? toggleTitle(block).text : block.title);
      return { name: block.name, level: block.name === "toggle" ? toggleTitle(block).level : 0, value, attributes };
    }
    case "paragraph": {
      const indent = block.indent ? body.match(/^[ \t]*/)[0] : "";
      return { indent, ...splitAttributes(body.slice(indent.length)) };
    }
    default: return { value: body };
  }
}

function writeCode(row) {
  if (row.isIndented) {
    return row.value.split("\n").map(line => (line ? `    ${line}` : "")).join("\n");
  }
  const longest = Math.max(0, ...[...row.value.matchAll(/^\s*(`{3,}|~{3,})/gm)].map(match => match[1].length));
  const mark = row.fence.trim();
  const fence = longest >= mark.length ? row.fence.replace(mark, mark[0].repeat(longest + 1)) : row.fence;
  return `${fence}${row.info || row.name || ""}\n${row.value ? `${row.value}\n` : ""}${fence}`;
}

// A line break at the very end shows nothing and would leave a lonely "\\" in the file. Later lines of a list item stand under its words.
const withoutLastBreaks = value => value.replace(/(?:(?:\\| {2,})?\n[ \t]*)+$/, "").trimEnd();
const underItem = (row, value) => {
  const width = row.indent.length + row.marker.length + (row.gap || " ").length;
  return value.split("\n").map((line, index) => (index && line.trim() && !/^\s/.test(line) ? `${" ".repeat(width)}${line}` : line))
    .join("\n");
};

export function writeFields(row) {
  const isCode = ["code", "widget"].includes(row.kind);
  const value = isCode ? String(row.value ?? "").trimEnd() : withoutLastBreaks(String(row.value ?? ""));
  const settings = writeAttributes(row.attributes || {});
  const lines = value.split("\n");
  switch (row.kind) {
    case "heading": return `${row.lead || ""}${"#".repeat(row.level)} ${lines.map(line => line.replace(/\\$/, "").trim()).join(" ")}${settings}`;
    case "item": return `${row.indent}${row.marker}${row.gap || " "}${row.checked === null ? "" : `[${row.checked ? "x" : " "}] `}${underItem(row, value)}${settings}`;
    case "quote": return `${lines.map(line => `> ${line}`.trimEnd()).join("\n")}${settings}`;
    case "callout": return [`> [!${row.tone.toUpperCase()}]${row.icon ? ` ${row.icon}` : ""}${settings}`,
      ...(value ? lines : []).map(line => `> ${line}`.trimEnd())].join("\n");
    case "code":
    case "widget": return writeCode(row);
    case "divider": return "---";
    case "open": return `::: ${row.name}${row.level ? ` ${"#".repeat(row.level)}` : ""}${value ? ` ${lines.join(" ")}` : ""}${settings}`;
    case "close": return ":::";
    case "paragraph": return `${row.indent || ""}${value}${settings}`;
    default: return row.value;
  }
}

export function makeRow(block) {
  return { id: nextId(), block, kind: block.kind, raw: block.raw, isChanged: false, isNew: false, next: null, attributes: {},
    ...(block.kind === "blank" ? {} : readFields(block)) };
}

export function readRows(text) {
  const rows = parseBlocks(text).map(makeRow);
  rows.forEach((row, index) => {
    row.next = rows[index + 1] || null;
  });
  return rows;
}

export const newRow = (fields, value = "") => ({ id: nextId(), block: null, raw: "", isChanged: true, isNew: true, next: null,
  attributes: {},
  value, ...fields });

// Rows of a piece of Markdown that comes from outside: all of them are new here.
export const rowsOf = text => readRows(text.replace(/\r\n/g, "\n")).filter(row => row.kind !== "blank" && row.kind !== "frontmatter")
  .map(row => ({ ...row, isNew: true, next: null }));

export const rawOf = row => (row.isChanged ? `${writeFields(row)}${/\n$/.test(row.raw) || row.isNew ? "\n" : ""}` : row.raw);
const isEmptyNew = row => row.isNew && row.kind === "paragraph" && !row.value.trim();

function needsGap(before, row) {
  if (before.kind === "blank" || row.kind === "blank" || before.kind === "open" || row.kind === "close") {
    return false;
  }
  const isColumnEnd = before.kind === "close" && row.kind === "open" && row.name === "column";
  return !isColumnEnd && !(before.kind === "item" && row.kind === "item");
}

// Rows that stood side by side in the file are joined as they were. New neighbours get an empty line between them, list items do not.
// [{ row, raw }]; a piece without a row is an added empty line.
function joinPieces(rows) {
  const pieces = [];
  let before = null;
  for (const row of rows) {
    if (isEmptyNew(row)) {
      continue;
    }
    const isAsBefore = before && before.next === row && !before.isNew && !row.isNew;
    if (row.kind === "blank" && !isAsBefore && before && (before.kind === "blank" || before.kind === "open")) {
      continue;
    }
    if (before && !isAsBefore) {
      const last = pieces[pieces.length - 1];
      last.raw += last.raw.endsWith("\n") ? "" : "\n";
      if (needsGap(before, row)) {
        pieces.push({ row: null, raw: "\n" });
      }
    }
    pieces.push({ row, raw: rawOf(row) });
    before = row;
  }
  // The empty line that stood before a block that is gone from the end goes with it; a new last block ends its line.
  while (pieces.length > 1 && pieces[pieces.length - 1].row?.kind === "blank" && pieces[pieces.length - 1].row.next) {
    pieces.pop();
  }
  const last = pieces[pieces.length - 1];
  if (last?.row?.isNew && !last.raw.endsWith("\n")) {
    last.raw += "\n";
  }
  return pieces;
}

export const joinRows = rows => joinPieces(rows).map(piece => piece.raw).join("");

// ---------------- the tree inside the list ----------------
export function closingAt(rows, index) {
  let depth = 0;
  for (let at = index; at < rows.length; at++) {
    depth += rows[at].kind === "open" ? 1 : rows[at].kind === "close" ? -1 : 0;
    if (!depth) {
      return at;
    }
  }
  return rows.length - 1;
}

const widthOf = indent => String(indent || "").replace(/\t/g, "    ").length;
export const indentOf = row => (row.kind === "item" || row.kind === "paragraph" ? widthOf(row.indent) : 0);

// The last row that belongs to this one: the end of a container, the deeper items under a list item.
export function lastOf(rows, index) {
  const row = rows[index];
  if (row.kind === "open") {
    return closingAt(rows, index);
  }
  if (row.kind !== "item") {
    return index;
  }
  let last = index;
  for (let at = index + 1; at < rows.length; at++) {
    if (rows[at].kind === "blank") {
      continue;
    }
    if (!["item", "paragraph"].includes(rows[at].kind) || indentOf(rows[at]) <= indentOf(row)) {
      break;
    }
    last = at;
  }
  return last;
}

export function parentOf(rows, index) {
  let depth = 0;
  for (let at = index - 1; at >= 0; at--) {
    if (rows[at].kind === "close") {
      depth++;
    } else if (rows[at].kind === "open" && depth-- === 0) {
      return rows[at];
    }
  }
  return null;
}

// Columns with one column left, or a column with nothing in it, are taken away. Returns whether something changed.
export function tidyColumns(rows) {
  let isChanged = false;
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index];
    if (row.kind !== "open" || !["columns", "column"].includes(row.name)) {
      continue;
    }
    const end = closingAt(rows, index);
    const inside = rows.slice(index + 1, end);
    if (row.name === "column" && !inside.some(entry => entry.kind !== "blank") && row.isTouched) {
      rows.splice(index, end - index + 1);
      isChanged = true;
    } else if (row.name === "columns") {
      const columns = inside.filter((entry, at) => entry.kind === "open" && entry.name === "column" && parentOf(inside, at) === null);
      if (columns.length < 2) {
        const left = columns.length ? inside.slice(inside.indexOf(columns[0]) + 1, closingAt(inside, inside.indexOf(columns[0]))) : inside;
        rows.splice(index, end - index + 1, ...left);
        isChanged = true;
      }
    }
  }
  return isChanged;
}

// Numbers of a list follow each other after a row was added, taken away or moved.
export function renumber(rows) {
  const changed = [];
  const last = new Map();
  for (const row of rows) {
    if (row.kind === "blank") {
      continue;
    }
    const depth = indentOf(row);
    if (row.kind !== "item") {
      if (!(row.kind === "paragraph" && depth)) {
        last.clear();
      }
      continue;
    }
    [...last.keys()].filter(key => key > depth).forEach(key => last.delete(key));
    const before = last.get(depth);
    if (isNumbered(row) && before && isNumbered(before)) {
      const wanted = nextMarker(before.marker);
      if (row.marker !== wanted && (row.isNew || before.isNew || before.isRenumbered)) {
        Object.assign(row, { marker: wanted, isChanged: true, isRenumbered: true });
        changed.push(row);
      }
    }
    last.set(depth, row);
  }
  last.clear();
  rows.forEach(row => delete row.isRenumbered);
  return changed;
}

// ---------------- kinds a person chooses from ----------------
const item = (marker, checked) => ({ kind: "item", indent: "", marker, gap: " ", checked });
const widget = (name, value) => ({ make: () => [newRow({ kind: "widget", name, fence: "```", info: name }, value)] });
const container = (name, ...inside) => [newRow({ kind: "open", name, level: 0 }), ...inside, newRow({ kind: "close" })];
const paragraph = () => newRow({ kind: "paragraph" });
const columns = count => ({ make: () => container("columns", ...Array.from({ length: count }, () => container("column", paragraph()))
  .flat()) });
const table = text => ({ make: () => rowsOf(text) });

// turn: a text block can become this one. make: new rows. ask: the page asks for something first. words: what may be typed after "/".
export const BLOCK_KINDS = [
  { id: "text", group: "Основные", icon: "text", label: "Текст", words: "абзац text paragraph", turn: { kind: "paragraph" } },
  { id: "h1", icon: "h1", label: "Заголовок 1", words: "heading h1", turn: { kind: "heading", level: 1 } },
  { id: "h2", icon: "h2", label: "Заголовок 2", words: "heading h2", turn: { kind: "heading", level: 2 } },
  { id: "h3", icon: "h3", label: "Заголовок 3", words: "heading h3", turn: { kind: "heading", level: 3 } },
  { id: "list", icon: "list", label: "Список", words: "list bullet", turn: item("-", null) },
  { id: "number", icon: "number", label: "Нумерованный список", words: "список number", turn: item("1.", null) },
  { id: "check", icon: "check", label: "Чекбокс", words: "задача галочка todo checkbox", turn: item("-", false) },
  { id: "toggle", icon: "chevron", label: "Сворачиваемый блок", words: "свернуть toggle спойлер",
    turn: { kind: "open", name: "toggle", level: 0 } },
  { id: "toggle2", icon: "h2", label: "Сворачиваемый заголовок", words: "toggle heading",
    turn: { kind: "open", name: "toggle", level: 2 } },
  { id: "quote", icon: "quote", label: "Цитата", words: "quote", turn: { kind: "quote" } },
  { id: "callout", icon: "bulb", label: "Выноска", words: "важно заметка callout note", turn: { kind: "callout", tone: "note", icon: "" } },
  { id: "divider", icon: "minus", label: "Разделитель", words: "линия divider", make: () => [newRow({ kind: "divider" })] },
  { id: "subpage", icon: "page", label: "Новая вложенная страница", words: "подстраница page", ask: "subpage" },
  { id: "page", icon: "link", label: "Ссылка на страницу", words: "link page", ask: "page" },
  { id: "base", group: "Таблицы", icon: "table", label: "Таблица с видами", words: "база доска календарь галерея database board",
    ...table(newTable("Таблица")) },
  { id: "grid", icon: "table", label: "Простая таблица", words: "table", ...table("| Колонка 1 | Колонка 2 |\n|---|---|\n| | |\n") },
  { id: "linked", icon: "link", label: "Таблица с другой страницы", words: "связанная linked database", ask: "linked" },
  { id: "image", group: "Файлы и сайты", icon: "image", label: "Картинка", words: "изображение image picture", ask: "image" },
  { id: "gallery", icon: "image", label: "Несколько картинок", words: "галерея gallery", ask: "gallery" },
  { id: "video", icon: "video", label: "Видео", words: "video", ask: "video" },
  { id: "audio", icon: "audio", label: "Звук", words: "аудио audio музыка", ask: "audio" },
  { id: "file", icon: "file", label: "Файл", words: "file pdf", ask: "file" },
  { id: "bookmark", icon: "bookmark", label: "Закладка на сайт", words: "bookmark web ссылка", ask: "bookmark" },
  { id: "embed", icon: "frame", label: "Окно сайта", words: "embed youtube figma maps", ask: "embed" },
  { id: "code", group: "Ещё", icon: "code", label: "Код", words: "code", turn: { kind: "code", fence: "```", info: "" } },
  { id: "mermaid", icon: "flow", label: "Схема", words: "диаграмма mermaid flowchart",
    ...widget("mermaid", "flowchart LR\n  A[Начало] --> B[Конец]") },
  { id: "math", icon: "math", label: "Формула", words: "math equation tex", ...widget("math", "x = \\frac{a + b}{2}") },
  { id: "columns2", icon: "columns", label: "Две колонки", words: "columns", ...columns(2) },
  { id: "columns3", icon: "columns", label: "Три колонки", words: "columns", ...columns(3) },
  { id: "toc", icon: "menu", label: "Содержание", words: "оглавление toc table of contents", ...widget("toc", "") },
  { id: "breadcrumb", icon: "folder", label: "Путь к странице", words: "крошки breadcrumb", ...widget("breadcrumb", "") },
  { id: "subpages", icon: "page", label: "Список вложенных страниц", words: "subpages", ...widget("subpages", "") },
  { id: "synced", icon: "sync", label: "Общий блок", words: "синхронный synced", ask: "synced" },
  { id: "button", icon: "button", label: "Кнопка", words: "button", ask: "button" },
  { id: "item", icon: "check", label: "Запись трекера", words: "трекер баг задача tracker item bug", ask: "item" },
  { id: "board", icon: "board", label: "Доска", words: "board miro", ask: "board" },
  { id: "person", group: "В строке", icon: "person", label: "Человек", words: "упомянуть mention person", ask: "person" },
  { id: "date", icon: "calendar", label: "Дата или напоминание", words: "напомнить date remind", ask: "date" },
  { id: "emoji", icon: "smile", label: "Эмодзи", words: "смайл emoji", ask: "emoji" },
  { id: "inlinemath", icon: "math", label: "Формула в строке", words: "math equation", ask: "inlinemath" },
];

export function findKinds(typed) {
  const words = typed.toLowerCase();
  const found = BLOCK_KINDS.filter(entry => `${entry.label} ${entry.words}`.toLowerCase().split(" ").some(word => word.startsWith(words))
    || entry.label.toLowerCase().includes(words));
  // What is called so stands before what only has something to do with it.
  const isNamed = entry => entry.label.toLowerCase().startsWith(words);
  return words ? [...found.filter(isNamed), ...found.filter(entry => !isNamed(entry))] : found;
}

export function kindOf(row) {
  return BLOCK_KINDS.find(({ turn }) => turn && turn.kind === row.kind && (row.kind !== "heading" || turn.level === row.level)
    && (row.kind !== "open" || (row.name === "toggle" && !!turn.level === !!row.level))
    && (row.kind !== "item" || ((turn.checked === null) === (row.checked === null) && /^\d/.test(turn.marker) === isNumbered(row))));
}

// What typed characters at the start of a text block turn it into.
export const SHORTCUTS = [
  [/^(#{1,6}) $/, match => ({ kind: "heading", level: match[1].length })],
  [/^(?:[-*] )?\[([ xх]?)\] $/i, match => item("-", /[xх]/i.test(match[1]))],
  [/^[-*] $/, () => item("-", null)],
  [/^(\d+[.)]) $/, match => item(match[1], null)],
  [/^>{1,2} $/, () => ({ kind: "open", name: "toggle", level: 0 })],
  [/^["«|] $/, () => ({ kind: "quote" })],
  [/^!! $/, () => ({ kind: "callout", tone: "note", icon: "" })],
  [/^```$/, () => ({ kind: "code", fence: "```", info: "" })],
  [/^(---|—-|\*\*\*)$/, () => ({ kind: "divider" })],
];
