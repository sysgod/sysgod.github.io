// Table and lanes: places of rows and columns, drawing, edits, rows of text in and out (Excel, CSV, Markdown).
import { cellField, cellsOf, linesOf, newKey, paintField, paintOf, withoutKeys } from "./cells.mjs";
import { fillColor, lettersOn } from "./colors.mjs";
import { roundedBox } from "./shapes.mjs";
import { clampLines, LINE_HEIGHT, measureText, wrapText } from "./text.mjs";

const TEXT = 15;
const MARGIN = 10;
const ROW = 40;
const COLUMN = 160;
const LANE_TITLE = 44;
const LANE = 160;
export const TABLE_LIMITS = { rows: 300, columns: 40 };

const rowOf = (object, row) => cellsOf(object).get(row) || {};

export function layoutTable(object) {
  const { columnWidths = [], rowHeights = [] } = object;
  const [rows, columns] = [linesOf(object, "rows"), linesOf(object, "columns")];
  const spots = [];
  let left = object.x;
  const places = columns.map((key, index) => {
    const width = columnWidths[index] || COLUMN;
    left += width;
    return { key, x: left - width, width };
  });
  let top = object.y;
  const lines = rows.map((key, index) => {
    const isHeader = object.header && index === 0;
    const texts = places.map(place => {
      const text = String(rowOf(object, key)[place.key] ?? "");
      return { ...place, text, lines: wrapText(text, place.width - MARGIN * 2, TEXT, isHeader).lines };
    });
    const tallest = Math.max(1, ...texts.map(cell => cell.lines.length)) * TEXT * LINE_HEIGHT + MARGIN * 2;
    const height = Math.round(Math.max(rowHeights[index] || ROW, tallest));
    for (const cell of texts) {
      const isNumber = !isHeader && /^[+-]?[\d\s]+([.,]\d+)?\s*[%$€₽]?$/.test(cell.text);
      spots.push({ kind: "cell", key, name: cell.key, field: cellField(key, cell.key), x: cell.x, y: top, width: cell.width, height,
        text: cell.text, lines: cell.lines, size: TEXT, bold: isHeader, align: isNumber ? "right" : "left", isHeader,
        color: paintOf(object, key, cell.key) || paintOf(object, key) || paintOf(object, cell.key) });
    }
    top += height;
    return { key, y: top - height, height };
  });
  return { width: Math.max(30, left - object.x), height: Math.max(20, top - object.y), spots, columns: places, rows: lines };
}

export function drawTable(object, { theme }, layout) {
  const { x, y } = object;
  const { width, height, spots, columns, rows } = layout;
  const parts = [{ path: roundedBox(x, y, width, height, 6), fill: theme.card }];
  for (const spot of spots) {
    const fill = spot.color ? fillColor(spot.color) : spot.isHeader ? theme.sheetLine : "";
    if (fill) {
      parts.push({ path: `M${spot.x} ${spot.y}h${spot.width}v${spot.height}h${-spot.width}z`, fill, opacity: spot.color ? 1 : 0.55 });
    }
    if (spot.text) {
      const at = { left: spot.x + MARGIN, right: spot.x + spot.width - MARGIN }[spot.align];
      parts.push({ lines: spot.lines.map((text, index) => ({ text, x: at, y: spot.y + MARGIN + TEXT * LINE_HEIGHT * (index + 0.78) })),
        size: TEXT, bold: spot.bold, color: spot.color ? lettersOn(fill) : theme.ink, anchor: spot.align === "left" ? "start" : "end" });
    }
  }
  const inner = [...columns.slice(1).map(column => `M${column.x} ${y}v${height}`), ...rows.slice(1).map(row => `M${x} ${row.y}h${width}`)];
  if (inner.length) {
    parts.push({ path: inner.join(""), stroke: theme.sheetLine, strokeWidth: 1 });
  }
  parts.push({ path: roundedBox(x, y, width, height, 6), stroke: theme.sheetLine, strokeWidth: 1.5 });
  return parts;
}

// ---------------------------------------------------------------- edits: each returns the fields to set

export function tableFromRows(given, { header = true } = {}) {
  const texts = given.slice(0, TABLE_LIMITS.rows).map(row => row.slice(0, TABLE_LIMITS.columns).map(value => String(value ?? "").trim()));
  const count = Math.max(1, ...texts.map(row => row.length));
  const rows = [].concat(newKey("r", Math.max(1, texts.length)));
  const columns = [].concat(newKey("c", count));
  const set = { rows, columns, header, rowHeights: rows.map(() => ROW) };
  set.columnWidths = columns.map((_, index) => {
    const widest = Math.max(0, ...texts.map(row => Math.max(0,
      ...(row[index] || "").split("\n").map(line => measureText(line, TEXT, true)))));
    return Math.round(Math.min(320, Math.max(90, widest + MARGIN * 2 + 8)));
  });
  texts.forEach((row, rowIndex) => row.forEach((value, index) => {
    if (value) {
      set[cellField(rows[rowIndex], columns[index])] = value;
    }
  }));
  return set;
}

const put = (list, index, value) => [...list.slice(0, index), value, ...list.slice(index)];
const without = (list, index) => list.filter((_, place) => place !== index);
const shifted = (list, from, to) => put(without(list, from), to, list[from]);
const LINES = { row: { keys: "rows", sizes: "rowHeights", usual: ROW }, column: { keys: "columns", sizes: "columnWidths", usual: COLUMN } };
const sizesOf = (object, line) => linesOf(object, line.keys).map((_, index) => object[line.sizes]?.[index] || line.usual);

// kind: row | column. A new line stands before the one with this index.
export function addLine(object, kind, index = Infinity) {
  const line = LINES[kind];
  const keys = linesOf(object, line.keys);
  const place = Math.min(index, keys.length);
  const usual = object.type === "lanes" ? LANE : line.usual;
  return { [line.keys]: put(keys, place, newKey(kind[0])), [line.sizes]: put(sizesOf(object, line), place, usual) };
}

export function removeLine(object, kind, key) {
  const line = LINES[kind];
  const keys = linesOf(object, line.keys);
  const index = keys.indexOf(key);
  if (index < 0 || keys.length < 2) {
    return {};
  }
  return { ...withoutKeys(object, [key]), [line.keys]: without(keys, index),
    [line.sizes]: without(sizesOf(object, line), index) };
}

export function moveLine(object, kind, key, to) {
  const line = LINES[kind];
  const keys = linesOf(object, line.keys);
  const from = keys.indexOf(key);
  const place = Math.max(0, Math.min(to, keys.length - 1));
  return from < 0 || from === place ? {} : { [line.keys]: shifted(keys, from, place),
    [line.sizes]: shifted(sizesOf(object, line), from, place) };
}

export function resizeLine(object, kind, key, size) {
  const line = LINES[kind];
  const smallest = kind === "row" ? 24 : 40;
  return { [line.sizes]: sizesOf(object, line)
    .map((value, index) => (linesOf(object, line.keys)[index] === key ? Math.round(Math.max(smallest, Math.min(1200, size))) : value)) };
}

export const paintCell = (key, name, color) => ({ [paintField(key, name)]: color || null });

// Pasted rows go into the cells from this one on; missing rows and columns appear.
export function pasteRows(object, rowKey, columnKey, texts) {
  let next = { ...object, rows: linesOf(object, "rows"), columns: linesOf(object, "columns") };
  const set = {};
  const take = more => {
    Object.assign(set, more);
    next = { ...next, ...more };
  };
  const firstRow = Math.max(0, next.rows.indexOf(rowKey));
  const firstColumn = Math.max(0, next.columns.indexOf(columnKey));
  while (next.rows.length < Math.min(TABLE_LIMITS.rows, firstRow + texts.length)) {
    take(addLine(next, "row"));
  }
  while (next.columns.length < Math.min(TABLE_LIMITS.columns, firstColumn + Math.max(...texts.map(row => row.length)))) {
    take(addLine(next, "column"));
  }
  texts.forEach((row, rowIndex) => row.forEach((value, index) => {
    const [key, name] = [next.rows[firstRow + rowIndex], next.columns[firstColumn + index]];
    if (key && name) {
      set[cellField(key, name)] = String(value).trim() || null;
    }
  }));
  return set;
}

export function rowsOf(object) {
  return linesOf(object, "rows").map(key => linesOf(object, "columns").map(name => String(rowOf(object, key)[name] ?? "")));
}

// ---------------------------------------------------------------- CSV and what Excel puts into the clipboard

// The divider is guessed from the first line outside quotes: Excel copies tabs, a Russian Excel saves «;».
export function parseRows(text) {
  const clean = String(text).replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  const first = clean.split("\n")[0].replace(/"[^"]*"/g, "");
  if (/^\s*\|.*\|\s*$/.test(first)) {
    return clean.split("\n").filter(line => !/^[\s|:-]+$/.test(line))
      .map(line => line.trim().replace(/^\||\|$/g, "").split("|").map(value => value.trim()));
  }
  const divider = ["\t", ";", ","].map(sign => [sign, first.split(sign).length]).sort((one, other) => other[1] - one[1])[0];
  const sign = divider[1] > 1 ? divider[0] : "\t";
  const rows = [[""]];
  let isQuoted = false;
  for (let i = 0; i < clean.length; i++) {
    const letter = clean[i];
    const row = rows[rows.length - 1];
    if (letter === "\"" && (isQuoted || row[row.length - 1] === "")) {
      if (isQuoted && clean[i + 1] === "\"") {
        row[row.length - 1] += "\"";
        i += 1;
      } else {
        isQuoted = !isQuoted;
      }
    } else if (letter === sign && !isQuoted) {
      row.push("");
    } else if (letter === "\n" && !isQuoted) {
      rows.push([""]);
    } else {
      row[row.length - 1] += letter;
    }
  }
  return rows;
}

// A value that begins like a formula gets an apostrophe: Excel must show it and never run it.
export function toCsv(rows) {
  const safe = value => (/^[=+@\t]|^-[^\d]/.test(value) ? `'${value}` : value);
  const quoted = value => (/[";\n,]/.test(value) ? `"${value.replace(/"/g, "\"\"")}"` : value);
  return `\ufeff${rows.map(row => row.map(value => quoted(safe(String(value)))).join(";")).join("\r\n")}\r\n`;
}

// ---------------------------------------------------------------- lanes: titled stripes, things lie on them as on a frame

const isUpright = object => object.direction === "down";

export function layoutLanes(object) {
  const { x, y, width, height } = object;
  const keys = linesOf(object, "rows");
  const whole = isUpright(object) ? width : height;
  const given = keys.map((_, index) => object.rowHeights?.[index] || LANE);
  const scale = whole / (given.reduce((sum, size) => sum + size, 0) || 1);
  let at = isUpright(object) ? x : y;
  const rows = keys.map((key, index) => {
    const size = given[index] * scale;
    at += size;
    return isUpright(object) ? { key, x: at - size, y, width: size, height } : { key, x, y: at - size, width, height: size };
  });
  const spots = rows.map(row => {
    const title = isUpright(object) ? { x: row.x, y: row.y, width: row.width, height: LANE_TITLE }
      : { x: row.x, y: row.y, width: LANE_TITLE * 3, height: row.height };
    const text = String(rowOf(object, row.key).text ?? "");
    return { kind: "lane", key: row.key, field: cellField(row.key, "text"), ...title, text, size: 16, bold: true, align: "center",
      color: paintOf(object, row.key),
      lines: clampLines(wrapText(text, title.width - 16, 16, true).lines, Math.max(1, Math.floor((title.height - 8) / 20))) };
  });
  return { width, height, rows, spots };
}

export function drawLanes(object, { theme }, { rows, spots }) {
  const parts = [];
  rows.forEach((row, index) => {
    const spot = spots[index];
    const fill = spot.color ? fillColor(spot.color) : theme.sheetLine;
    parts.push({ path: roundedBox(row.x, row.y, row.width, row.height, 2), fill: theme.sheet, stroke: theme.sheetLine, strokeWidth: 1.5 });
    parts.push({ path: roundedBox(spot.x, spot.y, spot.width, spot.height, 2), fill, opacity: spot.color ? 1 : 0.55 });
    const top = spot.y + (spot.height - spot.lines.length * 16 * LINE_HEIGHT) / 2;
    parts.push({ lines: spot.lines.map((text, line) => ({ text, x: spot.x + spot.width / 2, y: top + 16 * LINE_HEIGHT * (line + 0.78) })),
      size: 16, bold: true, color: spot.color ? lettersOn(fill) : theme.ink, anchor: "middle" });
  });
  return parts;
}

export function lanesFromTitles(titles) {
  const rows = [].concat(newKey("r", Math.max(1, titles.length)));
  return { rows, rowHeights: rows.map(() => LANE), ...Object.fromEntries(titles.map((title, index) => [cellField(rows[index], "text"),
    title])) };
}
