// The grid: cells into which things are put. A thing lies on the board as usual (`frame` = the grid) and knows its cell (`inCell`), so the
// order of the cells and their sizes come out the same for everybody: a cell is as big as what lies in it, never smaller than asked.
import { cellField, cellsOf, linesOf, newKey, paintOf, withoutKeys } from "./cells.mjs";
import { fillColor, lettersOn, strongColor } from "./colors.mjs";
import { applySet, isSolid } from "./objects.mjs";
import { roundedBox } from "./shapes.mjs";
import { clampLines, LINE_HEIGHT, wrapText } from "./text.mjs";

export const GRID_LIMITS = { rows: 50, columns: 50 };
const COLUMN = 240;
const ROW = 236;
const PAD = 18;
const GAP = 14;
const TITLE_HEIGHT = 44;
const TITLE_WIDTH = 130;
const TITLE = 16;
const SMALLEST = { row: 60, column: 60 };
const LARGEST = 4000;
const KEYS = { row: "rows", column: "columns" };

const sizeKept = (object, key, usual) => Number(cellsOf(object).get(key)?.size) || usual;
const isGrid = object => object?.type === "grid";
export const thingsIn = (grid, objects) => [...(objects?.values() || [])].filter(thing => thing.frame === grid.id && isSolid(thing));
const byRow = (first, second) => first.y - second.y || first.x - second.x || (first.id < second.id ? -1 : 1);

// Things of one cell stand in even rows. The size does not depend on their order, so nothing jumps while one of them is dragged.
function packing(things, inner) {
  const widest = Math.max(...things.map(thing => thing.width));
  const across = Math.max(1, Math.floor((inner + GAP) / (widest + GAP)));
  const tallest = Math.max(...things.map(thing => thing.height));
  return { widest, tallest, across, height: Math.ceil(things.length / across) * (tallest + GAP) - GAP };
}

function places(object, things) {
  const [rows, columns] = [linesOf(object, "rows"), linesOf(object, "columns")];
  const [left, top] = object.header === false ? [0, 0] : [TITLE_WIDTH, TITLE_HEIGHT];
  const cells = new Map();
  const lost = [];
  for (const thing of things) {
    const [row, column] = String(thing.inCell || "").split(".");
    if (rows.includes(row) && columns.includes(column)) {
      cells.set(thing.inCell, [...(cells.get(thing.inCell) || []), thing]);
    } else {
      lost.push(thing);
    }
  }
  const widest = new Map();
  for (const [place, inside] of cells) {
    const column = place.split(".")[1];
    widest.set(column, Math.max(widest.get(column) || 0, ...inside.map(thing => thing.width)));
  }
  let x = object.x + left;
  const wide = columns.map(key => {
    const width = Math.round(Math.max(sizeKept(object, key, COLUMN), widest.has(key) ? widest.get(key) + PAD * 2 : 0));
    x += width;
    return { key, x: x - width, width };
  });
  const widthOf = new Map(wide.map(column => [column.key, column.width]));
  const packs = new Map([...cells].map(([place, inside]) => [place, packing(inside, widthOf.get(place.split(".")[1]) - PAD * 2)]));
  const deepest = new Map();
  for (const [place, { height }] of packs) {
    const [row] = place.split(".");
    deepest.set(row, Math.max(deepest.get(row) || 0, height));
  }
  let y = object.y + top;
  const high = rows.map(key => {
    const height = Math.round(Math.max(sizeKept(object, key, ROW), deepest.has(key) ? deepest.get(key) + PAD * 2 : 0));
    y += height;
    return { key, y: y - height, height };
  });
  return { columns: wide, rows: high, width: x - object.x, height: y - object.y, left, top, cells, packs, lost };
}

const lineAt = (lines, value, from, size) => lines.find(line => value < line[from] + line[size]) || lines[lines.length - 1];
export function cellAt({ rows, columns }, x, y) {
  return `${lineAt(rows, y, "y", "height").key}.${lineAt(columns, x, "x", "width").key}`;
}

export function layoutGrid(object, objects) {
  const found = places(object, thingsIn(object, objects));
  const title = (line, box, isColumn) => {
    const text = String(cellsOf(object).get(line.key)?.text ?? "");
    return { kind: "title", key: line.key, field: cellField(line.key, "text"), ...box, text, size: TITLE, bold: true, align: "center",
      isColumn, color: paintOf(object, line.key), lines: clampLines(wrapText(text, box.width - 16, TITLE, true).lines,
        Math.max(1, Math.floor((box.height - 8) / (TITLE * LINE_HEIGHT)))) };
  };
  const spots = found.rows.flatMap(row => found.columns.map(column => ({ kind: "cell", key: row.key, name: column.key, x: column.x,
    y: row.y,
    width: column.width, height: row.height, text: "", count: found.cells.get(`${row.key}.${column.key}`)?.length || 0,
    color: paintOf(object, row.key, column.key) || paintOf(object, row.key) || paintOf(object, column.key) })));
  if (object.header !== false) {
    spots.push(...found.columns.map(column => title(column, { x: column.x, y: object.y, width: column.width, height: TITLE_HEIGHT }, true)),
      ...found.rows.map(row => title(row, { x: object.x, y: row.y, width: TITLE_WIDTH, height: row.height }, false)));
  }
  return { ...found, spots };
}

export function drawGrid(object, { theme }, { width, height, spots, columns, rows }) {
  const { x, y } = object;
  const parts = [{ path: roundedBox(x, y, width, height, 6), fill: theme.card }];
  for (const spot of spots) {
    const isTitle = spot.kind === "title";
    const fill = spot.color ? fillColor(spot.color) : isTitle ? theme.sheetLine : "";
    if (fill) {
      parts.push({ path: `M${spot.x} ${spot.y}h${spot.width}v${spot.height}h${-spot.width}z`, fill,
        opacity: spot.color ? (isTitle ? 1 : 0.5) : 0.45 });
    }
    if (spot.text) {
      const top = spot.y + (spot.height - spot.lines.length * TITLE * LINE_HEIGHT) / 2;
      parts.push({ lines: spot.lines.map((text, index) => ({ text, x: spot.x + spot.width / 2, y: top + TITLE * LINE_HEIGHT * (index
        + 0.78) })),
        size: TITLE, bold: true, color: spot.color ? lettersOn(fill) : theme.ink, anchor: "middle" });
    }
  }
  const edge = object.strokeColor ? strongColor(object.strokeColor, theme) : theme.sheetLine;
  if (object.stroke === "none") {
    return parts;
  }
  const from = object.header === false ? 1 : 0;
  const lines = [...columns.slice(from).map(column => `M${column.x} ${y}v${height}`),
    ...rows.slice(from).map(row => `M${x} ${row.y}h${width}`)];
  return [...parts, ...(lines.length ? [{ path: lines.join(""), stroke: edge, strokeWidth: 1.5 }] : []),
    { path: roundedBox(x, y, width, height, 6), stroke: edge, strokeWidth: 2 }];
}

// ---------------------------------------------------------------- edits

export function gridOf(rowCount, columnCount, titles = {}) {
  const rows = [].concat(newKey("r", rowCount));
  const columns = [].concat(newKey("c", columnCount));
  const words = (keys, list = []) => keys.flatMap((key, index) => (list[index] ? [[cellField(key, "text"), String(list[index])]] : []));
  return { rows, columns, header: true, ...Object.fromEntries([...words(rows, titles.rows), ...words(columns, titles.columns)]) };
}

export function addGridLine(object, kind, index = Infinity, text = "") {
  const keys = linesOf(object, KEYS[kind]);
  if (keys.length >= GRID_LIMITS[KEYS[kind]]) {
    return {};
  }
  const key = newKey(kind[0]);
  const place = Math.min(index, keys.length);
  return { [KEYS[kind]]: [...keys.slice(0, place), key, ...keys.slice(place)], ...(text ? { [cellField(key, "text")]: text } : {}) };
}

export function moveGridLine(object, kind, key, step) {
  const keys = linesOf(object, KEYS[kind]);
  const from = keys.indexOf(key);
  const to = from + step;
  if (from < 0 || to < 0 || to >= keys.length) {
    return {};
  }
  const next = keys.filter(other => other !== key);
  next.splice(to, 0, key);
  return { [KEYS[kind]]: next };
}

export function sizeGridLine(kind, key, size) {
  return { [cellField(key, "size")]: Math.round(Math.max(SMALLEST[kind], Math.min(LARGEST, size))) };
}

// The things of a removed line go to the line beside it: nothing leaves the board together with a row. Returns changes of many objects.
export function removeGridLine(object, objects, kind, key) {
  const keys = linesOf(object, KEYS[kind]);
  const index = keys.indexOf(key);
  if (index < 0 || keys.length < 2) {
    return [];
  }
  const heir = keys[index - 1] || keys[index + 1];
  const side = kind === "row" ? 0 : 1;
  const moved = thingsIn(object, objects).filter(thing => thing.inCell?.split(".")[side] === key).map(thing => {
    const place = thing.inCell.split(".");
    place[side] = heir;
    return { id: thing.id, set: { inCell: place.join(".") } };
  });
  return [{ id: object.id, set: { ...withoutKeys(object, [key]), [KEYS[kind]]: keys.filter(other => other !== key) } }, ...moved];
}

// ---------------------------------------------------------------- things in their places

// first: things a hand has just put, they take the place under their middle; the others keep the order in which they stand.
function ordered(inside, isPut, pack, { x, y }) {
  const list = inside.filter(thing => !isPut(thing)).sort(byRow);
  for (const thing of inside.filter(isPut).sort(byRow)) {
    const [middleX, middleY] = [thing.x + thing.width / 2, thing.y + thing.height / 2];
    const line = Math.max(0, Math.floor((middleY - y - PAD) / (pack.tallest + GAP)));
    const along = Math.max(0, Math.min(pack.across, Math.round((middleX - x - PAD) / (pack.widest + GAP) - 0.5 + 0.01)));
    list.splice(Math.min(list.length, line * pack.across + along), 0, thing);
  }
  return list;
}

// Changes that bring every thing to its place and the grid to its size. Asked twice, the second time there is nothing to do.
export function settleGrid(grid, objects, put = new Set()) {
  const things = thingsIn(grid, objects);
  const first = places(grid, things);
  const all = first.lost.length ? things.map(thing => (first.lost.includes(thing)
    ? { ...thing, inCell: cellAt(first, thing.x + thing.width / 2, thing.y + thing.height / 2) } : thing)) : things;
  const { rows, columns, cells, packs, width, height } = first.lost.length ? places(grid, all) : first;
  const isPut = thing => put.has(thing.id) || first.lost.some(lost => lost.id === thing.id);
  const changes = [];
  const tell = (object, wanted) => {
    const set = Object.fromEntries(Object.entries(wanted).filter(([field, value]) => object?.[field] !== value));
    if (Object.keys(set).length) {
      changes.push({ id: object.id, set });
    }
  };
  for (const [place, inside] of cells) {
    const [rowKey, columnKey] = place.split(".");
    const corner = { x: columns.find(column => column.key === columnKey).x, y: rows.find(row => row.key === rowKey).y };
    const pack = packs.get(place);
    ordered(inside, isPut, pack, corner).forEach((thing, index) => tell(objects.get(thing.id), { inCell: place,
      x: Math.round(corner.x + PAD + (index % pack.across) * (pack.widest + GAP)),
      y: Math.round(corner.y + PAD + Math.floor(index / pack.across) * (pack.tallest + GAP)) }));
  }
  tell(grid, { width, height });
  return changes;
}

// What an edit means for the grids: a thing let go over a cell belongs to it, the cell grows, the neighbours move away.
// changes and the answer: [{ id, set }]; objects: the board before the edit.
export function followGrids(changes, objects) {
  const isNew = changes.some(({ set }) => set.type === "grid");
  if (!isNew && ![...objects.values()].some(isGrid)) {
    return [];
  }
  const sets = new Map();
  changes.forEach(({ id, set }) => sets.set(id, { ...sets.get(id), ...set }));
  const next = new Map(objects);
  for (const [id, set] of sets) {
    const object = applySet(objects.get(id) || { id }, set);
    if (object.deleted || !object.type) {
      next.delete(id);
    } else {
      next.set(id, object);
    }
  }
  const affected = new Set();
  const put = new Set();
  const answer = [];
  for (const [id, set] of sets) {
    const [before, after] = [objects.get(id), next.get(id)];
    [before?.frame, after?.frame, id].filter(place => isGrid(next.get(place))).forEach(place => affected.add(place));
    const grid = after?.frame && next.get(after.frame);
    if (!isGrid(grid)) {
      if (after?.inCell) {
        answer.push({ id, set: { inCell: null } });
      }
      continue;
    }
    const isByHand = !set.inCell && ["x", "y", "frame"].some(field => field in set) && isSolid(after);
    const isCarried = sets.has(grid.id) && after.inCell && !set.frame;
    if (isByHand && !isCarried) {
      const seen = objects.get(grid.id) || grid;
      next.set(id, { ...after, inCell: cellAt(places(seen, thingsIn(seen, objects)), after.x + after.width / 2, after.y
        + after.height / 2) });
      put.add(id);
    }
  }
  for (const id of affected) {
    const settled = settleGrid(next.get(id), next, put);
    settled.forEach(({ id: thing, set }) => answer.push({ id: thing, set }));
    put.forEach(thing => {
      const place = next.get(thing);
      if (place.frame === id && place.inCell !== objects.get(thing)?.inCell) {
        answer.push({ id: thing, set: { inCell: place.inCell } });
      }
    });
  }
  return answer;
}

export function describeGrid(object, objects) {
  const { rows, columns, cells } = places(object, thingsIn(object, objects));
  const title = key => String(cellsOf(object).get(key)?.text || "").replace(/\s+/g, " ");
  return rows.flatMap((row, rowIndex) => columns.flatMap((column, index) => {
    const inside = cells.get(`${row.key}.${column.key}`);
    return inside ? [`[${title(row.key) || rowIndex + 1} × ${title(column.key) || index + 1}] ${inside.sort(byRow)
      .map(thing => String(thing.text || thing.name || thing.code || thing.type).replace(/\s+/g, " ")).join(" | ")}`] : [];
  }));
}
