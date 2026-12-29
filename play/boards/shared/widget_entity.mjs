// A table of a base on a scheme: a name and rows of fields in one, two or three columns (name, type, keys). A line may lead to one row
// (`fromPart` / `toPart` of the line = the key of the row), then it moves with the row.
import { cellField, cellsOf, linesOf, newKey, paintOf, withoutKeys } from "./cells.mjs";
import { borderOf, fillColor, lettersOn, strongColor } from "./colors.mjs";
import { roundedBox } from "./shapes.mjs";
import { clampLines, measureText, wrapText } from "./text.mjs";

const HEAD = 38;
const ROW = 30;
const SIZE = 15;
const MARGIN = 12;
const WIDEST = 260;
export const ENTITY_ROWS = 100;
const NAMES = ["a", "b", "c"];
export const columnsIn = object => Math.min(3, Math.max(1, object.columnsCount || 2));

export function layoutEntity(object) {
  const keys = linesOf(object, "rows");
  const cells = cellsOf(object);
  const names = NAMES.slice(0, columnsIn(object));
  const wide = names.map(name => Math.max(name === "a" ? 70 : 46, ...keys.map(key => Math.min(WIDEST, measureText(String(cells.get(key)?.[name] ?? ""), SIZE,
    name === "a") + MARGIN * 2))));
  const title = String(object.text || "");
  const needed = Math.max(150, Math.min(420, measureText(title, 17, true) + MARGIN * 2), wide.reduce((sum, width) => sum + width, 0));
  const width = Math.ceil(needed / 2) * 2;
  const spare = width - wide.reduce((sum, size) => sum + size, 0);
  const spots = [{ kind: "title", key: "title", field: "text", x: object.x, y: object.y, width, height: HEAD, text: title, size: 17, bold: true,
    align: "center", lines: clampLines(wrapText(title, width - MARGIN * 2, 17, true).lines, 1) }];
  let top = object.y + HEAD;
  const rows = keys.map(key => {
    let left = object.x;
    names.forEach((name, index) => {
      const size = wide[index] + (index === 0 ? spare : 0);
      const text = String(cells.get(key)?.[name] ?? "");
      spots.push({ kind: "cell", key, name, field: cellField(key, name), x: left, y: top, width: size, height: ROW, text, size: SIZE, bold: false,
        align: "left", lines: clampLines(wrapText(text, size - MARGIN * 2 + 2, SIZE).lines, 1) });
      left += size;
    });
    top += ROW;
    return { key, y: top - ROW, height: ROW };
  });
  return { width, height: Math.max(HEAD + 8, top - object.y), spots, rows };
}

export function drawEntity(object, { theme }, { width, height, spots, rows }) {
  const { x, y } = object;
  const color = fillColor(object.color || "blue");
  const stroke = object.strokeColor ? strongColor(object.strokeColor, theme) : borderOf(color);
  const parts = [{ path: roundedBox(x, y, width, height, 6), fill: theme.card, stroke, strokeWidth: object.lineWidth || 2 },
    { path: roundedBox(x + 1, y + 1, width - 2, HEAD - 1, 5), fill: color }];
  if (rows.length) {
    parts.push({ path: rows.map(row => `M${x} ${row.y}h${width}`).join(""), stroke: theme.sheetLine, strokeWidth: 1 });
  }
  for (const spot of spots) {
    const isTitle = spot.kind === "title";
    const isKey = !isTitle && /\bPK\b/.test(String(object[cellField(spot.key, "c")] ?? ""));
    const fill = !isTitle && paintOf(object, spot.key);
    if (fill && spot.name === "a") {
      parts.push({ path: roundedBox(x + 1, spot.y + 1, width - 2, spot.height - 2, 2), fill: fillColor(fill) });
    }
    parts.push({ lines: spot.lines.map(text => ({ text, x: isTitle ? x + width / 2 : spot.x + MARGIN, y: spot.y + spot.height / 2 + spot.size * 0.36 })),
      size: spot.size, bold: spot.bold || (isKey && spot.name === "a"), anchor: isTitle ? "middle" : "start",
      color: isTitle ? (object.textColor ? strongColor(object.textColor, theme) : lettersOn(color)) : fill ? lettersOn(fillColor(fill))
        : spot.name === "a" ? theme.ink : theme.muted });
  }
  return parts;
}

// The box of one row, for a line that leads to it.
export function rowBounds(object, key) {
  const index = linesOf(object, "rows").indexOf(key);
  return index < 0 ? null : { x: object.x, y: object.y + HEAD + index * ROW, width: object.width, height: ROW };
}

export function entityFields({ text = "", rows = [], columns = 0 }) {
  const list = rows.slice(0, ENTITY_ROWS);
  const count = columns || (list.some(row => row[2]) ? 3 : list.some(row => row[1]) ? 2 : list.length ? 1 : 2);
  const fields = { text: text.slice(0, 300), rows: list.map((_, index) => `r${index + 1}`), columnsCount: count };
  list.forEach((row, index) => NAMES.slice(0, count).forEach((name, column) => {
    if (row[column]) {
      fields[cellField(`r${index + 1}`, name)] = String(row[column]).slice(0, 300);
    }
  }));
  return { ...fields, ...entitySize({ x: 0, y: 0, ...fields, type: "entity" }) };
}

export function entitySize(object) {
  const { width, height } = layoutEntity(object);
  return { width, height };
}

export const entityRows = object => linesOf(object, "rows").map(key => NAMES.map(name => String(cellsOf(object).get(key)?.[name] ?? "")));

export function addField(object, after = "") {
  const rows = [...linesOf(object, "rows")];
  if (rows.length >= ENTITY_ROWS) {
    throw new Error(`Не больше ${ENTITY_ROWS} полей`);
  }
  const key = newKey("r");
  rows.splice(after && rows.includes(after) ? rows.indexOf(after) + 1 : rows.length, 0, key);
  return { key, set: { rows, [cellField(key, "a")]: "поле" } };
}

export const removeField = (object, key) => ({ ...withoutKeys(object, [key]), rows: linesOf(object, "rows").filter(row => row !== key) });
export const describeEntity = object => entityRows(object).map(row => `  ${row.filter(Boolean).join(" · ")}`);
