// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A plain table of the text (GitHub Markdown) and everything that can be done with it: lines and columns, colours of cells, joined cells,
// widths, headings, the way to a table with views and back. The text stays an ordinary table: "<<" is a cell joined to the left one, "^^"
// to the one above; what a table looks like stands in a line of settings right under it (markdown.mjs).
import { isSettingsLine, readAttributes, writeAttributes } from "./markdown.js";
import { readValue, writeColumn } from "./table.js";

export const TO_LEFT = "<<";
export const TO_TOP = "^^";
const PAINTED = /^<span color="([a-z_]+)">([\s\S]*)<\/span>$/;
const RULE = /^[\s|:-]+$/;
export const MOST_LINES = 2000;

function splitCells(line) {
  const cells = [""];
  const text = line.trim().replace(/^\|/, "").replace(/(^|[^\\])\|$/, "$1");
  for (let index = 0; index < text.length; index++) {
    if (text[index] === "\\" && text[index + 1] === "|") {
      cells[cells.length - 1] += "\\|";
      index++;
    } else if (text[index] === "|") {
      cells.push("");
    } else {
      cells[cells.length - 1] += text[index];
    }
  }
  return cells.map(cell => cell.trim());
}

// { rows: [[cell]] (the first one is the line above the rule), align: [""|"left"|"center"|"right"], settings }
export function readPlain(raw) {
  const lines = raw.replace(/\r\n/g, "\n").split("\n").filter(line => line.trim());
  const settings = lines.length > 2 && isSettingsLine(lines[lines.length - 1]) ? readAttributes(lines[lines.length - 1]).attributes : null;
  const body = settings ? lines.slice(0, -1) : lines;
  const rule = body[1] !== undefined && RULE.test(body[1]) ? splitCells(body[1]) : [];
  const rows = body.filter((_, index) => index !== 1 || !rule.length).map(splitCells);
  const width = Math.max(1, ...rows.map(row => row.length));
  return { rows: rows.map(row => Array.from({ length: width }, (_, index) => row[index] ?? "")), settings: settings || {},
    align: Array.from({ length: width }, (_, index) => {
      const mark = rule[index] || "";
      return mark.startsWith(":") ? (mark.endsWith(":") ? "center" : "left") : mark.endsWith(":") ? "right" : "";
    }) };
}

const RULES = { "": "---", left: ":---", center: ":---:", right: "---:" };
const cellText = cell => String(cell).replace(/\r?\n/g, "<br>").replace(/(^|[^\\])\|/g, "$1\\|");
export function writePlain(table) {
  const line = cells => `| ${cells.map(cellText).join(" | ")} |`.replace(/ {2,}\|/g, " |");
  const settings = writeAttributes(table.settings).trim();
  return `${[line(table.rows[0]), `|${table.align.map(align => RULES[align] || "---").join("|")}|`, ...table.rows.slice(1).map(line),
    ...(settings ? [settings] : [])].join("\n")}\n`;
}

const copyOf = table => ({ rows: table.rows.map(row => [...row]), align: [...table.align], settings: { ...table.settings } });
const widthsOf = table => (table.settings.widths ? String(table.settings.widths).split(",").map(Number) : null);
const setWidths = (table, widths) => {
  const { widths: _, ...rest } = table.settings;
  table.settings = widths ? { ...rest, widths: widths.map(Math.round).join(",") } : rest;
};

// ---------------- joined cells ----------------
// The cell a joined one belongs to.
export function ownerOf(table, row, column) {
  let [line, place] = [row, column];
  for (let step = 0; step < MOST_LINES; step++) {
    const cell = table.rows[line]?.[place];
    if (cell === TO_LEFT && place > 0) {
      place--;
    } else if (cell === TO_TOP && line > 0) {
      line--;
    } else {
      break;
    }
  }
  return { row: line, column: place };
}

// Map "row:column" -> { rows, columns } for a cell that is shown; cells that are joined to another one are not in it.
export function spansOf(table) {
  const spans = new Map();
  table.rows.forEach((cells, row) => cells.forEach((cell, column) => {
    const owner = ownerOf(table, row, column);
    const known = spans.get(`${owner.row}:${owner.column}`) || { rows: 1, columns: 1 };
    spans.set(`${owner.row}:${owner.column}`, { rows: Math.max(known.rows, row - owner.row + 1),
      columns: Math.max(known.columns, column - owner.column + 1) });
  }));
  return spans;
}

// A joined cell whose owner went away becomes an empty one.
function mend(table) {
  table.rows.forEach((cells, row) => cells.forEach((cell, column) => {
    if ((cell === TO_LEFT && column === 0) || (cell === TO_TOP && row === 0)) {
      cells[column] = "";
    }
  }));
  return table;
}

// box: { top, bottom, left, right }, all inside. Grows until no joined cell is cut in two.
export function wholeBox(table, box) {
  const spans = spansOf(table);
  let next = { ...box };
  for (let isGrowing = true; isGrowing;) {
    isGrowing = false;
    for (const [place, { rows, columns }] of spans) {
      const [row, column] = place.split(":").map(Number);
      const isTouched = row <= next.bottom && row + rows - 1 >= next.top && column <= next.right && column + columns - 1 >= next.left;
      const grown = isTouched ? { top: Math.min(next.top, row), bottom: Math.max(next.bottom, row + rows - 1),
        left: Math.min(next.left, column), right: Math.max(next.right, column + columns - 1) } : next;
      if (JSON.stringify(grown) !== JSON.stringify(next)) {
        next = grown;
        isGrowing = true;
      }
    }
  }
  return next;
}

export const cellsOf = box => Array.from({ length: box.bottom - box.top + 1 }, (_, row) =>
  Array.from({ length: box.right - box.left + 1 }, (_unused, column) => ({ row: box.top + row, column: box.left + column }))).flat();

export function mergeCells(table, given) {
  const next = copyOf(table);
  const box = wholeBox(table, given);
  const isJoined = cell => cell === TO_LEFT || cell === TO_TOP;
  const words = cellsOf(box).map(({ row, column }) => table.rows[row][column]).filter(cell => cell && !isJoined(cell));
  cellsOf(box).forEach(({ row, column }) => {
    next.rows[row][column] = column > box.left ? TO_LEFT : row > box.top ? TO_TOP : words.join("<br>");
  });
  return next;
}

export function divideCells(table, given) {
  const next = copyOf(table);
  cellsOf(wholeBox(table, given)).forEach(({ row, column }) => {
    if ([TO_LEFT, TO_TOP].includes(next.rows[row][column])) {
      next.rows[row][column] = "";
    }
  });
  return next;
}

// ---------------- lines and columns ----------------
export function addRowAt(table, at) {
  const next = copyOf(table);
  next.rows.splice(at, 0, table.rows[0].map((_, column) => (table.rows[at]?.[column] === TO_TOP ? TO_TOP : "")));
  return mend(next);
}

export function addColumnAt(table, at) {
  const next = copyOf(table);
  next.rows.forEach((row, index) => row.splice(at, 0, table.rows[index][at] === TO_LEFT ? TO_LEFT : ""));
  next.align.splice(at, 0, "");
  const widths = widthsOf(table);
  widths?.splice(at, 0, 140);
  setWidths(next, widths);
  return mend(next);
}

// The words of a joined cell stay in the part that is left.
function keepOwner(table, next, isGone, goOn) {
  for (const [place, { rows, columns }] of spansOf(table)) {
    const [row, column] = place.split(":").map(Number);
    if (rows * columns > 1 && isGone(row, column)) {
      const [below, right] = goOn(row, column);
      if (below < row + rows && right < column + columns) {
        next.rows[below][right] = table.rows[row][column];
      }
    }
  }
}

export function removeRowAt(table, at) {
  if (table.rows.length < 2) {
    return table;
  }
  const next = copyOf(table);
  keepOwner(table, next, row => row === at, (row, column) => [row + 1, column]);
  next.rows.splice(at, 1);
  return mend(next);
}

export function removeColumnAt(table, at) {
  if (table.align.length < 2) {
    return table;
  }
  const next = copyOf(table);
  keepOwner(table, next, (row, column) => column === at, (row, column) => [row, column + 1]);
  next.rows.forEach(row => row.splice(at, 1));
  next.align.splice(at, 1);
  const widths = widthsOf(table);
  widths?.splice(at, 1);
  setWidths(next, widths);
  return mend(next);
}

const moved = (list, from, to) => {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};
// Joined cells cannot be carried across: the ones that pass the moved line come apart first.
const isAcross = (table, kind, at) => [...spansOf(table)].some(([place, span]) => {
  const start = Number(place.split(":")[kind === "row" ? 0 : 1]);
  const size = kind === "row" ? span.rows : span.columns;
  return size > 1 && at >= start && at < start + size;
});
export const mayMove = (table, kind, from, to) => ![from, to].some(at => isAcross(table, kind, at));

export function moveRow(table, from, to) {
  return { ...copyOf(table), rows: moved(table.rows, from, to) };
}

export function moveColumn(table, from, to) {
  const next = { ...copyOf(table), rows: table.rows.map(row => moved(row, from, to)), align: moved(table.align, from, to) };
  const widths = widthsOf(table);
  setWidths(next, widths && moved(widths, from, to));
  return next;
}

// ---------------- looks ----------------
export const colourOf = cell => cell.match(PAINTED)?.[1] || "";
export const wordsOf = cell => cell.match(PAINTED)?.[2] ?? cell;
const change = (table, cells, work) => {
  const next = copyOf(table);
  cells.filter(({ row, column }) => ![TO_LEFT, TO_TOP].includes(next.rows[row][column])).forEach(({ row, column }) => {
    next.rows[row][column] = work(next.rows[row][column]);
  });
  return next;
};
export const paintCells = (table, cells, colour) => change(table, cells, cell =>
  (colour ? `<span color="${colour}">${wordsOf(cell) || "&nbsp;"}</span>` : wordsOf(cell).replace(/^&nbsp;$/, "")));
export const clearCells = (table, cells) => change(table, cells, () => "");
export const setCell = (table, row, column, words) => change(table, [{ row, column }], cell => {
  const colour = colourOf(cell);
  return colour ? `<span color="${colour}">${words || "&nbsp;"}</span>` : words;
});
export const setAlign = (table, column, align) => (
  { ...copyOf(table), align: table.align.map((known, index) => (index === column ? align : known)) });
export function setSettings(table, changes) {
  const settings = Object.fromEntries(Object.entries({ ...table.settings, ...changes }).filter(([, value]) => value));
  return { ...copyOf(table), settings };
}

// ---------------- a table with views and back ----------------
const plainWords = cell => wordsOf(cell).replace(/&nbsp;/g, " ").trim();
function typeOf(values) {
  const filled = values.filter(Boolean);
  if (!filled.length) {
    return "text";
  }
  const all = rule => filled.every(value => rule.test(value));
  return all(/^-?\d{1,15}(?:[.,]\d+)?$/) ? "number" : all(/^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?$/) ? "date"
    : all(/^(?:\[[ xх]\]|да|нет|yes|no|true|false|✓|✅)$/i) ? "checkbox" : all(/^https?:\/\/\S+$/) ? "url" : "text";
}

export function toBase(table, name = "Таблица") {
  const known = new Map();
  const names = table.rows[0].map((cell, index) => {
    const words = plainWords([TO_LEFT, TO_TOP].includes(cell) ? "" : cell).replace(/<[^>]+>|[*`:]/g, " ").replace(/\s+/g, " ").trim()
      || `Колонка ${index + 1}`;
    const count = (known.get(words.toLowerCase()) || 0) + 1;
    known.set(words.toLowerCase(), count);
    return count > 1 ? `${words} ${count}` : words;
  });
  const rows = table.rows.slice(1).map((_, line) => table.align.map((_unused, column) => {
    const owner = ownerOf(table, line + 1, column);
    return plainWords(owner.row === 0 ? "" : table.rows[owner.row][owner.column]);   // a joined cell gives its words to every row
  }));
  const types = names.map((_, column) => (column ? typeOf(rows.map(row => row[column])) : "text"));
  const value = (cell, type) => (type === "number" ? cell.replace(",", ".") : type === "checkbox"
    ? (/^(?:\[[xх]\]|да|yes|true|✓|✅)$/i.test(cell) ? "[x]" : "[ ]") : cell);
  return `\`\`\`table ${name}\n${names.map((title, column) => (types[column] === "text" ? "" : `${writeColumn({ name: title, type: types[column] })}\n`)).join("")}`
    + `view Таблица: table\n| ${names.join(" | ")} |\n${rows.map(row => `| ${row.map((cell, column) => cellText(value(cell, types[column]))).join(" | ")} |\n`).join("")}\`\`\`\n`;
}

// table: as parseTable reads it; cells are taken as they are written.
export function fromBase(table) {
  const columns = table.columns.map((column, index) => ({ ...column, index })).filter(column => !column.isDeleted);
  return writePlain({ rows: [columns.map(column => column.name), ...table.rows.map(row => columns.map(column =>
    (column.type === "checkbox" ? (readValue(row.cells[column.index], column) ? "да" : "нет") : row.cells[column.index])))],
    align: columns.map(() => ""), settings: {} });
}
