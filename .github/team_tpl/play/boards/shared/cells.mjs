// The inside of a widget. Every cell, card, bar and node is a separate field `cell.<key>.<name>`, so changes of two people never collide.
const known = new WeakMap();
const KEY_LETTERS = "abcdefghijkmnpqrstuvwxyz23456789";
const KEY_LENGTH = 5;

// Map key -> { name: value }. In a table the key is a row and the name is a column.
export function cellsOf(object) {
  let cells = known.get(object);
  if (!cells) {
    cells = new Map();
    for (const [field, value] of Object.entries(object)) {
      if (field.startsWith("cell.")) {
        const [, key, name] = field.split(".");
        cells.set(key, { ...cells.get(key), [name]: value });
      }
    }
    known.set(object, cells);
  }
  return cells;
}

export const cellField = (key, name) => `cell.${key}.${name}`;
export const paintField = (key, name = "all") => `paint.${key}.${name}`;
export const paintOf = (object, key, name = "all") => object[paintField(key, name)] || "";

// prefix tells what the key stands for: r row, c column, k card, b bar, n node.
export function newKey(prefix, count = 1) {
  const bytes = crypto.getRandomValues(new Uint8Array(KEY_LENGTH * count));
  const letters = [...bytes].map(byte => KEY_LETTERS[byte % KEY_LETTERS.length]).join("");
  const keys = Array.from({ length: count }, (_, index) => prefix + letters.slice(index * KEY_LENGTH, (index + 1) * KEY_LENGTH));
  return count === 1 ? keys[0] : keys;
}

// Rows or columns in their order. The order is one field: when two people add a line at the same moment, one order wins. The line that is
// missing in it still has its words, so it stands at the end and nothing anybody wrote is lost.
export function linesOf(object, field) {
  const ordered = object[field] || [];
  const isTable = ["table", "chart"].includes(object.type);
  const known = new Set(ordered);
  const missed = new Set();
  for (const [key, names] of cellsOf(object)) {
    for (const name of isTable && field === "columns" ? Object.keys(names) : [key]) {
      if (name[0] === field[0] && !known.has(name)) {
        missed.add(name);
      }
    }
  }
  return missed.size ? [...ordered, ...[...missed].sort()] : ordered;
}

// The fields that take a thing off the widget.
export function withoutKeys(object, keys) {
  const gone = new Set(keys);
  const isGone = field => /^(cell|paint|style)\./.test(field) && (gone.has(field.split(".")[1]) || gone.has(field.split(".")[2]));
  return Object.fromEntries(Object.keys(object).filter(isGone).map(field => [field, null]));
}

export function textOf(object, key, name = "text") {
  const value = object[cellField(key, name)];
  return value === undefined ? "" : String(value);
}

// Things with a place in a line: cards of a column, children of a node. Equal places are settled by the key, the same way for everybody.
export const byPlace = (first, second) => (first.order ?? 0) - (second.order ?? 0) || (first.key < second.key ? -1 : 1);

export function placeBetween(before, after) {
  if (before === undefined && after === undefined) {
    return 0;
  }
  return before === undefined ? after - 1 : after === undefined ? before + 1 : (before + after) / 2;
}
