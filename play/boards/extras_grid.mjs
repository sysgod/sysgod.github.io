// Hands of the grid: pull a line, add and take rows and columns, write a title, put a new sticky into a cell.
import { holdsPoint } from "./shared/geometry.mjs";
import { cellField, linesOf, paintField, paintOf } from "./shared/cells.mjs";
import { createObject, topLayer } from "./shared/objects.mjs";
import { addGridLine, gridOf, moveGridLine, removeGridLine, sizeGridLine, thingsIn } from "./shared/widget_grid.mjs";
import { parseRows } from "./shared/widget_table.mjs";
import { layoutOf } from "./shared/widgets.mjs";
import { edgePanel } from "./extras_cells.mjs";
import { colorMenu } from "./properties_widgets.mjs";
import { HANDLE_REACH } from "./tool_handles.mjs";

const PLUS_AWAY = 24;
const LINES = { row: { keys: "rows", at: "y", size: "height" }, column: { keys: "columns", at: "x", size: "width" } };
const lookAt = (tools, object) => layoutOf(object, tools.store.objects);

function borderAt(tools, object, [x, y], kind) {
  if (!tools.selection.has(object.id)) {
    return null;
  }
  const reach = HANDLE_REACH[kind] / 2 / tools.view.camera.zoom;
  const { columns, rows } = lookAt(tools, object);
  const column = columns.find(line => Math.abs(line.x + line.width - x) <= reach);
  const row = rows.find(line => Math.abs(line.y + line.height - y) <= reach);
  return column ? { kind: "column", ...column } : row ? { kind: "row", ...row } : null;
}

// A new sticky in a cell: a double press on an empty place of it, or words from the clipboard.
export function noteInCell(tools, grid, { key, name }, text = "") {
  const spot = lookAt(tools, grid).spots.find(entry => entry.kind === "cell" && entry.key === key && entry.name === name);
  const { width, height } = createObject("sticky");
  return createObject("sticky", { color: tools.options.sticky.color, text, frame: grid.id, inCell: `${key}.${name}`,
    x: Math.round(spot.x + 18), y: Math.round(spot.y + spot.height - 18), width, height, z: topLayer(tools.store.objects.values()) + 1 });
}

function begin(tools, object, start) {
  const border = borderAt(tools, object, start.world, start.kind);
  if (!border || !tools.store.canEdit) {
    return null;
  }
  const { at, size } = LINES[border.kind];
  let set = {};
  return {
    move: ({ world }) => {
      set = sizeGridLine(border.kind, border.key, border[size] + world[at === "x" ? 0 : 1] - start.world[at === "x" ? 0 : 1]);
      tools.store.preview([{ id: object.id, set }]);
    },
    finish: () => tools.editInside(object, set),
    click: point => tools.tap(point, start),
    cancel: () => tools.store.dropPreview(),
  };
}

function type(tools, object, world) {
  const spot = lookAt(tools, object).spots.find(entry => holdsPoint(entry, ...world));
  if (!tools.store.canEdit || object.locked || spot?.kind !== "cell") {
    return false;
  }
  const note = noteInCell(tools, object, spot);
  tools.store.add([note]);
  tools.select([note.id], { isAlone: true });
  tools.edit(note.id, { isNew: true });
  return true;
}

function key(tools, event, object) {
  const spot = tools.partSpot;
  if (spot?.kind !== "cell" || !tools.store.canEdit || object.locked) {
    return null;
  }
  if (["Delete", "Backspace"].includes(event.code)) {
    const inside = thingsIn(object, tools.store.objects).filter(thing => thing.inCell === `${spot.key}.${spot.name}`);
    return () => (inside.length ? tools.store.edit(inside.map(thing => ({ id: thing.id, set: { deleted: true } })))
      : tools.emit("hint", { text: "Ячейка пустая. Всю сетку убирает корзина на панели" }));
  }
  const isLetter = event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;
  return event.code === "Enter" || isLetter ? () => type(tools, object, [spot.x + 4, spot.y + 4]) : null;
}

// Cells copied from Excel or Google Sheets become stickies, each in its cell, from the chosen one on.
function paste(tools, _, object, text) {
  const spot = tools.partSpot;
  if (spot?.kind !== "cell") {
    return false;
  }
  const [rows, columns] = [linesOf(object, "rows"), linesOf(object, "columns")];
  const [top, left] = [rows.indexOf(spot.key), columns.indexOf(spot.name)];
  const notes = parseRows(text).flatMap((line, down) => line.flatMap((words, along) => {
    const [row, column] = [rows[top + down], columns[left + along]];
    return row && column && words.trim() ? [noteInCell(tools, object, { key: row, name: column }, words.trim())] : [];
  }));
  if (notes.length) {
    tools.store.add(notes);
  }
  return notes.length > 0;
}

function buttons(bar, object, spot) {
  const { tools } = bar;
  const edit = set => tools.editInside(object, set);
  const isCell = spot?.kind === "cell";
  const lineMenu = (kind, line) => () => {
    const keys = linesOf(object, LINES[kind].keys);
    const index = keys.indexOf(line);
    const isRow = kind === "row";
    const add = place => () => {
      const set = addGridLine(object, kind, place);
      if (Object.keys(set).length) {
        edit(set);
      } else {
        tools.emit("hint", { text: "В сетке не больше 50 строк и 50 колонок" });
      }
    };
    return [
      { name: `${kind}_before`, icon: isRow ? "up" : "back", label: isRow ? "Вставить выше" : "Вставить слева", run: add(index) },
      { name: `${kind}_after`, icon: isRow ? "down" : "next", label: isRow ? "Вставить ниже" : "Вставить справа", run: add(index + 1) },
      index > 0 ? { name: `${kind}_back`, label: isRow ? "Передвинуть выше" : "Передвинуть влево",
        run: () => edit(moveGridLine(object, kind, line, -1)) } : null,
      index < keys.length - 1 ? { name: `${kind}_on`, label: isRow ? "Передвинуть ниже" : "Передвинуть вправо",
        run: () => edit(moveGridLine(object, kind, line, 1)) } : null,
      keys.length > 1 ? { name: `${kind}_remove`, icon: "trash", isBad: true, label: isRow ? "Убрать строку, вещи перейдут в соседнюю"
        : "Убрать колонку, вещи перейдут в соседнюю", run: () => {
          tools.choosePart(object.id, null);
          tools.store.edit(removeGridLine(object, tools.store.objects, kind, line));
        } } : null,
    ];
  };
  const paint = field => color => edit({ [field]: color || null });
  const color = spot && (isCell ? paintOf(object, spot.key, spot.name) || paintOf(object, spot.key) || paintOf(object, spot.name)
    : paintOf(object, spot.key));
  return [
    isCell ? colorMenu(bar, color, [{ name: "cell", label: "Ячейка", run: paint(paintField(spot.key, spot.name)) },
      { name: "row", label: "Строка", run: paint(paintField(spot.key)) },
      { name: "column", label: "Колонка", run: paint(paintField(spot.name)) }]) : null,
    spot && !isCell ? colorMenu(bar, color, [{ name: "line", label: "Цвет", run: paint(paintField(spot.key)) }]) : null,
    isCell || (spot && !spot.isColumn) ? bar.menuButton("row", "Строка", lineMenu("row", spot.key)) : null,
    isCell || spot?.isColumn ? bar.menuButton("column", "Колонка", lineMenu("column", isCell ? spot.name : spot.key)) : null,
    spot && !isCell ? bar.button("edit", "Название", () => tools.editSpot(object.id, spot)) : null,
    isCell ? bar.button("sticky", "Стикер в эту ячейку", () => type(tools, object, [spot.x + 4, spot.y + 4])) : null,
    bar.panelButton("edges", "Цвет линий", () => edgePanel(bar, object.id)),
    bar.button("header", object.header === false ? "Показать названия строк и колонок" : "Без названий строк и колонок",
      () => edit({ header: object.header === false }), { "aria-pressed": String(object.header !== false) }),
  ];
}

export const gridHands = {
  begin, type, key, paste, buttons,
  cursor: (tools, object, world) => ({ column: "col-resize", row: "row-resize" }[borderAt(tools, object, world, "mouse")?.kind] || "move"),
  pluses(tools, object) {
    const { zoom } = tools.view.camera;
    if (object.width * zoom < 130 || object.height * zoom < 90) {
      return [];
    }
    const add = kind => () => tools.editInside(object, addGridLine(object, kind));
    return [{ x: object.x + object.width, y: object.y, shiftX: PLUS_AWAY, shiftY: 22, label: "Колонка", run: add("column") },
      { x: object.x, y: object.y + object.height, shiftX: 26, shiftY: PLUS_AWAY, label: "Строка", run: add("row") }];
  },
  // A corner pulls all lines at once. A line never becomes smaller than what lies in it.
  size(object, set) {
    const of = (field, share, usual) => Object.fromEntries(linesOf(object, field).map(line => [cellField(line, "size"),
      Math.round(Math.max(60, (Number(object[cellField(line, "size")]) || usual) * share))]));
    return { ...of("columns", set.width / object.width, 240), ...of("rows", set.height / object.height, 236) };
  },
  starter: () => ({ set: gridOf(2, 3) }),
};
