// The look of one place inside a widget: a cell, a whole row or column, a thought of a map. Every property is its own field
// `style.<key>.<name>.<property>` (name = "all" for a whole line, key = "all" for a whole column or table), so two people never collide.
// The properties and what may lie in them stand in fields.mjs (STYLE_RULES): the same names a sticky uses.
import { cellField, linesOf, textOf } from "./cells.mjs";

const known = new WeakMap();
const NOTHING = Object.freeze({});
export const LETTER_LOOKS = ["font", "textSize", "textColor", "highlight", "bold", "italic", "underline", "strike", "bullets", "href",
  "align", "valign", "turn"];

export const styleField = (key, name, property) => `style.${key}.${name}.${property}`;

// Map "key.name" -> { property: value }, or null when the object has no styles at all: then nothing has to be looked up.
function stylesOf(object) {
  if (!known.has(object)) {
    const styles = new Map();
    for (const [field, value] of Object.entries(object)) {
      if (field.startsWith("style.")) {
        const [, key, name, property] = field.split(".");
        const place = `${key}.${name}`;
        styles.set(place, { ...styles.get(place), [property]: value });
      }
    }
    known.set(object, styles.size ? styles : null);
  }
  return known.get(object);
}

export const ownStyle = (object, key, name = "all") => stylesOf(object)?.get(`${key}.${name}`) || NOTHING;

// The nearer word wins: the whole table, the column, the row, the cell.
export function cellStyle(object, row, column) {
  const styles = stylesOf(object);
  return styles ? { ...styles.get("all.all"), ...styles.get(`all.${column}`), ...styles.get(`${row}.all`),
    ...styles.get(`${row}.${column}`) }
    : NOTHING;
}

// scope: cell | row | column | table; cells: [{ key, name }] of the chosen place. A wider scope takes the same property off the
// cells in it, and a column writes into the cells of the rows that say otherwise: what was pressed last is what is seen.
export function lookChange(object, scope, cells, look) {
  const set = {};
  const styles = stylesOf(object) || new Map();
  const rows = new Set(cells.map(cell => cell.key));
  const columns = new Set(cells.map(cell => cell.name));
  for (const [property, given] of Object.entries(look)) {
    const value = given === undefined || given === "" ? null : given;
    const inScope = (key, name) => scope === "table" || (scope === "row" ? rows.has(key) : columns.has(name));
    if (scope === "cell") {
      cells.forEach(cell => {
        set[styleField(cell.key, cell.name, property)] = value;
      });
      continue;
    }
    for (const [place, kept] of styles) {
      const [key, name] = place.split(".");
      const isNarrower = name !== "all" || (scope === "table" && place !== "all.all");
      if (property in kept && isNarrower && key !== "all" && inScope(key, name)) {
        set[styleField(key, name, property)] = null;
      }
      if (property in kept && scope === "table" && place !== "all.all") {
        set[styleField(key, name, property)] = null;
      }
      if (property in kept && scope === "column" && name === "all" && key !== "all") {
        columns.forEach(column => {
          set[styleField(key, column, property)] = value;
        });
      }
    }
    if (scope === "table") {
      set[styleField("all", "all", property)] = value;
    } else {
      (scope === "row" ? rows : columns).forEach(line => {
        set[scope === "row" ? styleField(line, "all", property) : styleField("all", line, property)] = value;
      });
    }
  }
  return set;
}

// ---------------------------------------------------------------- merged cells: the first cell keeps the last one in `till`

// { spans: Map "row.column" -> { rows, columns }, covered: Set "row.column" }. A merge whose last cell is gone or stands before the first
// one is no merge any more: the cells are seen again, nothing in them is lost.
export function mergesOf(object, rows, columns) {
  const spans = new Map();
  const covered = new Set();
  const styles = stylesOf(object);
  if (!styles) {
    return { spans, covered };
  }
  const rowAt = new Map(rows.map((key, index) => [key, index]));
  const columnAt = new Map(columns.map((key, index) => [key, index]));
  const wanted = [...styles].filter(([, style]) => style.till).map(([place, { till }]) => {
    const [[row, column], [lastRow, lastColumn]] = [place.split("."), till.split(".")];
    return { place, row: rowAt.get(row), column: columnAt.get(column), lastRow: rowAt.get(lastRow), lastColumn: columnAt.get(lastColumn) };
  }).filter(merge => merge.lastRow >= merge.row && merge.lastColumn >= merge.column)
    .sort((first, second) => first.row - second.row || first.column - second.column);
  for (const { place, row, column, lastRow, lastColumn } of wanted) {
    const inside = [];
    for (let i = row; i <= lastRow; i++) {
      for (let j = column; j <= lastColumn; j++) {
        inside.push(`${rows[i]}.${columns[j]}`);
      }
    }
    if (inside.some(cell => covered.has(cell) || spans.has(cell)) || inside.length < 2) {
      continue;
    }
    spans.set(place, { rows: lastRow - row + 1, columns: lastColumn - column + 1 });
    inside.slice(1).forEach(cell => covered.add(cell));
  }
  return { spans, covered };
}

// The rectangle between two cells, as keys. A merged cell inside of it brings its whole self.
export function rangeOf(object, first, last) {
  const [rows, columns] = [linesOf(object, "rows"), linesOf(object, "columns")];
  const { spans } = mergesOf(object, rows, columns);
  const at = cell => [rows.indexOf(cell.key), columns.indexOf(cell.name)];
  const [[firstRow, firstColumn], [secondRow, secondColumn]] = [at(first), at(last)];
  let box = [Math.min(firstRow, secondRow), Math.min(firstColumn, secondColumn), Math.max(firstRow, secondRow),
    Math.max(firstColumn, secondColumn)];
  for (let isGrowing = true; isGrowing;) {
    isGrowing = false;
    for (const [place, span] of spans) {
      const [row, column] = at({ key: place.split(".")[0], name: place.split(".")[1] });
      const [endRow, endColumn] = [row + span.rows - 1, column + span.columns - 1];
      if (row <= box[2] && endRow >= box[0] && column <= box[3] && endColumn >= box[1]) {
        const next = [Math.min(box[0], row), Math.min(box[1], column), Math.max(box[2], endRow), Math.max(box[3], endColumn)];
        isGrowing = isGrowing || next.some((value, index) => value !== box[index]);
        box = next;
      }
    }
  }
  const [top, left, bottom, right] = box;
  return rows.slice(top, bottom + 1).flatMap(key => columns.slice(left, right + 1).map(name => ({ key, name })));
}

// One cell instead of many: the words of all go into it, one under another.
export function mergeCells(object, cells) {
  if (cells.length < 2) {
    return {};
  }
  const [first] = cells;
  const last = cells[cells.length - 1];
  const words = cells.map(cell => textOf(object, cell.key, cell.name)).filter(text => text.trim());
  const set = {};
  for (const cell of cells.slice(1)) {
    if (textOf(object, cell.key, cell.name)) {
      set[cellField(cell.key, cell.name)] = null;
    }
    if (ownStyle(object, cell.key, cell.name).till) {
      set[styleField(cell.key, cell.name, "till")] = null;
    }
  }
  if (words.length && words.join("\n") !== textOf(object, first.key, first.name)) {
    set[cellField(first.key, first.name)] = words.join("\n");
  }
  return { ...set, [styleField(first.key, first.name, "till")]: `${last.key}.${last.name}` };
}

export const splitCells = (object, cells) => Object.fromEntries(cells.filter(cell => ownStyle(object, cell.key, cell.name).till)
  .map(cell => [styleField(cell.key, cell.name, "till"), null]));

// A table as a sheet of Excel: its words and its merged cells.
export function sheetOf(object) {
  const [rows, columns] = [linesOf(object, "rows"), linesOf(object, "columns")];
  const merges = [...mergesOf(object, rows, columns).spans].map(([place, span]) => {
    const [row, column] = [rows.indexOf(place.split(".")[0]), columns.indexOf(place.split(".")[1])];
    return [{ row, column }, { row: row + span.rows - 1, column: column + span.columns - 1 }];
  });
  return { name: object.name || "Таблица", header: object.header !== false, merges,
    rows: rows.map(key => columns.map(name => textOf(object, key, name))) };
}

// A row or a column goes: merges that ended on it end on the line before it.
export function mergesWithout(object, keys, gone) {
  const index = keys.indexOf(gone);
  const set = {};
  for (const [place, { till }] of stylesOf(object) || []) {
    const ends = till?.split(".") || [];
    if (ends.includes(gone) && !place.split(".").includes(gone)) {
      const [key, name] = place.split(".");
      const next = ends.map(end => (end === gone ? keys[index - 1] : end)).join(".");
      set[styleField(key, name, "till")] = next === place ? null : next;
    }
  }
  return set;
}
