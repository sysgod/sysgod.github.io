// Table and lanes: places of rows and columns, drawing, edits, rows of text in and out (Excel, CSV, Markdown).
import { cellField, cellsOf, linesOf, newKey, paintField, paintOf, withoutKeys } from "./cells.mjs";
import { cellStyle, mergesOf, mergesWithout } from "./cell_looks.mjs";
import { fillColor, lettersOn, strongColor } from "./colors.mjs";
import { bulleted } from "./parts.mjs";
import { roundedBox } from "./shapes.mjs";
import { clampLines, LINE_HEIGHT, measureText, wrapText } from "./text.mjs";

const TEXT = 15;
const MARGIN = 10;
const ROW = 40;
const COLUMN = 160;
const LANE_TITLE = 44;
const LANE = 160;
const TALLEST_WORDS = 220;   // words that stand upright ask for this height at most, then they wrap
const HARD_TEXT = 8;
export const TABLE_LIMITS = { rows: 500, columns: 50 };

const rowOf = (object, row) => cellsOf(object).get(row) || {};

// Words of a cell in the width they have. Upright words go along the height, their lines stand side by side.
function wrapCell(cell, width, height, isFixed) {
  const natural = isFixed ? 0 : Math.min(TALLEST_WORDS, measureText(cell.shown, cell.size, cell.bold) + MARGIN * 2 + 2);
  const along = cell.style.turn ? Math.max(height, natural) : width;
  return wrapText(cell.shown, Math.max(HARD_TEXT, along - MARGIN * 2), cell.size, cell.bold).lines;
}

const roomFor = cell => (cell.style.turn
  ? Math.max(0, ...cell.lines.map(line => measureText(line, cell.size, cell.bold))) + MARGIN * 2 + 2
  : Math.max(1, cell.lines.length) * cell.size * LINE_HEIGHT + MARGIN * 2);

export function layoutTable(object) {
  const { columnWidths = [], rowHeights = [], fixedSize = false } = object;
  const [rows, columns] = [linesOf(object, "rows"), linesOf(object, "columns")];
  const spots = [];
  let left = object.x;
  const places = columns.map((key, index) => {
    const width = columnWidths[index] || COLUMN;
    left += width;
    return { key, x: left - width, width };
  });
  const { spans, covered } = mergesOf(object, rows, columns);
  const cells = rows.map((key, index) => places.map((place, column) => {
    const isHeader = !!object.header && index === 0;
    const style = cellStyle(object, key, place.key);
    const text = String(rowOf(object, key)[place.key] ?? "");
    const span = spans.get(`${key}.${place.key}`) || { rows: 1, columns: 1 };
    const cell = { ...place, style, text, span, isHeader, isCovered: covered.has(`${key}.${place.key}`),
      shown: bulleted(text, style.bullets), size: style.textSize || TEXT, bold: style.bold ?? isHeader,
      width: places.slice(column, column + span.columns).reduce((sum, entry) => sum + entry.width, 0) };
    cell.lines = cell.isCovered ? [] : wrapCell(cell, cell.width, (rowHeights[index] || ROW) * span.rows, fixedSize);
    return cell;
  }));
  const heights = cells.map((row, index) => (fixedSize ? rowHeights[index] || ROW : Math.round(Math.max(rowHeights[index] || ROW,
    ...row.filter(cell => !cell.isCovered && cell.span.rows === 1).map(roomFor)))));
  // A merged cell with many words makes its last row taller.
  const tall = (index, count) => heights.slice(index, index + count).reduce((sum, height) => sum + height, 0);
  if (!fixedSize && spans.size) {
    cells.forEach((row, index) => row.filter(cell => cell.span.rows > 1).forEach(cell => {
      heights[index + cell.span.rows - 1] += Math.max(0, Math.round(roomFor(cell) - tall(index, cell.span.rows)));
    }));
  }
  let top = object.y;
  const lines = rows.map((key, index) => {
    for (const cell of cells[index].filter(entry => !entry.isCovered)) {
      const { style, isHeader, size, bold, span } = cell;
      const isNumber = !isHeader && /^[+-]?[\d\s]+([.,]\d+)?\s*[%$€₽]?$/.test(cell.text);
      const height = tall(index, span.rows);
      const room = Math.max(1, Math.floor((style.turn ? cell.width - MARGIN : height - MARGIN * 1.4) / (size * LINE_HEIGHT)));
      spots.push({ kind: "cell", key, name: cell.key, field: cellField(key, cell.key), x: cell.x, y: top, width: cell.width, height,
        text: cell.text, lines: fixedSize || style.turn ? clampLines(cell.lines, room) : cell.lines, size, bold, style, isHeader,
        isMerged: span.rows * span.columns > 1, align: style.align || (isNumber ? "right" : "left"), valign: style.valign || "top",
        color: paintOf(object, key, cell.key) || paintOf(object, key) || paintOf(object, cell.key) });
    }
    top += heights[index];
    return { key, y: top - heights[index], height: heights[index] };
  });
  return { width: Math.max(30, left - object.x), height: Math.max(20, top - object.y), spots, columns: places, rows: lines };
}

// The words of a cell. Upright ones are laid as usual in a turned box and turned around its corner.
function cellWords(spot, theme, fill) {
  const { style, size, bold } = spot;
  const isTurned = !!style.turn;
  const step = size * LINE_HEIGHT;
  const [along, across] = isTurned ? [spot.height, spot.width] : [spot.width, spot.height];
  const free = across - spot.lines.length * step;
  const start = { top: MARGIN, middle: free / 2, bottom: free - MARGIN }[isTurned && !style.valign ? "middle" : spot.valign];
  const at = { left: MARGIN, center: along / 2, right: along - MARGIN }[spot.align];
  const place = isTurned ? { x: 0, y: 0 } : spot;
  const words = { lines: spot.lines.map((text, index) => ({ text, x: place.x + at, y: place.y + start + step * (index + 0.78) })), size,
    bold,
    color: style.highlight ? lettersOn(fillColor(style.highlight)) : style.textColor ? strongColor(style.textColor, theme)
      : spot.color ? lettersOn(fill) : style.href ? theme.accent : theme.ink,
    anchor: { left: "start", center: "middle", right: "end" }[spot.align], italic: style.italic, underline: style.underline || !!style.href,
    strike: style.strike, font: style.font };
  const share = { left: 0, center: 0.5, right: 1 }[spot.align];
  const marks = style.highlight ? [{ fill: fillColor(style.highlight), path: words.lines.filter(line => line.text.trim()).map(line => {
    const width = measureText(line.text, size, bold) + 6;
    return roundedBox(line.x - width * share - 3 * (1 - share * 2), line.y - size * 0.92, width, step, 3);
  }).join("") }].filter(mark => mark.path) : [];
  const turn = style.turn === "up" ? [-90, spot.x, spot.y + spot.height] : [90, spot.x + spot.width, spot.y];
  return [...marks, words].map(part => (isTurned ? { ...part, turn } : part));
}

const edgesOf = (spots, right, bottom) => spots.map(spot => [
  spot.x + spot.width < right - 0.5 ? `M${spot.x + spot.width} ${spot.y}v${spot.height}` : "",
  spot.y + spot.height < bottom - 0.5 ? `M${spot.x} ${spot.y + spot.height}h${spot.width}` : ""].join("")).filter(Boolean);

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
      parts.push(...cellWords(spot, theme, fill));
    }
  }
  const edge = object.strokeColor ? strongColor(object.strokeColor, theme) : theme.sheetLine;
  if (object.stroke === "none") {
    return parts;
  }
  const inner = spots.some(spot => spot.isMerged) ? edgesOf(spots, x + width, y + height)
    : [...columns.slice(1).map(column => `M${column.x} ${y}v${height}`), ...rows.slice(1).map(row => `M${x} ${row.y}h${width}`)];
  if (inner.length) {
    parts.push({ path: inner.join(""), stroke: edge, strokeWidth: 1 });
  }
  parts.push({ path: roundedBox(x, y, width, height, 6), stroke: edge, strokeWidth: 1.5 });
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

// The same rows as numbers of a chart: no sizes, a chart draws them its own way.
export function chartNumbers(given, options) {
  const { rowHeights: _heights, columnWidths: _widths, ...set } = tableFromRows(given, options);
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
  return { ...withoutKeys(object, [key]), ...mergesWithout(object, keys, key), [line.keys]: without(keys, index),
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

// All lines as wide as this one (size) or each the same share of what they take together (no size).
export function evenLines(object, kind, size = 0) {
  const line = LINES[kind];
  const sizes = sizesOf(object, line);
  const each = Math.round(size || sizes.reduce((sum, value) => sum + value, 0) / sizes.length);
  return { [line.sizes]: sizes.map(() => each) };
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
