// Hands inside of a scheme, a table of a base and a pool: their buttons, keys, borders and «+» (spec BD-03 §21).
import { cellField, linesOf, paintField, paintOf } from "./shared/cells.mjs";
import { sheetNow } from "./shared/graph_actions.mjs";
import { createObject, topLayer } from "./shared/objects.mjs";
import { addField, columnsIn, ENTITY_ROWS, removeField, rowBounds } from "./shared/widget_entity.mjs";
import { addLane, isUpright, layoutPool, removeLane, resizeLane } from "./shared/widget_pool.mjs";
import { spotAt } from "./shared/widgets.mjs";
import { toast } from "./dom.mjs";
import { openFocus } from "./focus.mjs";
import { colorMenu } from "./properties_widgets.mjs";

const NAMES = ["a", "b", "c"];
const PLUS_AWAY = 24;
const REACH = 7;

const careful = run => {
  try {
    return run();
  } catch (error) {
    toast(error.message, { isBad: true });
    return null;
  }
};

// ---------------------------------------------------------------- a table of a base

function newField(tools, object, after = "") {
  const made = careful(() => addField(object, after));
  if (made) {
    tools.editInside(object, made.set);
    tools.choosePart(object.id, { kind: "cell", key: made.key, name: "a" });
    tools.editSpot(object.id, { kind: "cell", key: made.key, name: "a" });
  }
}

function entityButtons(bar, object, spot) {
  const { tools } = bar;
  const row = spot?.kind === "cell" ? spot.key : "";
  const edit = set => tools.editInside(object, set);
  const marks = String((row && object[cellField(row, "c")]) || "").split(/[\s,]+/).filter(Boolean);
  const mark = name => edit({ columnsCount: 3, [cellField(row, "c")]: (marks.includes(name) ? marks.filter(entry => entry !== name)
    : [...marks, name]).join(" ") || null });
  return [
    colorMenu(bar, (row && paintOf(object, row)) || object.color,
      [...(row ? [{ name: "row", label: "Поле", run: color => edit({ [paintField(row)]: color
      || null }) }] : []), { name: "table", label: "Таблица", run: color => edit({ color: color || null }) }]),
    bar.button("row", "Новое поле (Enter в последнем)", () => newField(tools, object, row), { "data-action": "field-add" }),
    row ? bar.menuButton("header", "Поле: ключи", () => [
      ...[["PK", "Главный ключ"], ["FK", "Ссылка на другую таблицу"], ["UQ", "Без повторов"], ["NN", "Не пустое"]].map(([name, label]) => ({
        name: `key_${name}`, icon: marks.includes(name) ? "check" : "", label: `${name}: ${label}`, run: () => mark(name) })),
    ]) : null,
    bar.menuButton("column", "Колонки: имя, тип, ключи", () => [1, 2, 3].map(count => ({ name: `columns_${count}`,
      icon: columnsIn(object) === count ? "check" : "", label: ["Только имя", "Имя и тип", "Имя, тип и ключи"][count - 1],
      run: () => edit({ columnsCount: count }) }))),
  ];
}

// After the words of a cell: the next one; after the last field a new one.
function stepInEntity(object, spot, { isTab, isBack }) {
  if (spot.kind === "title") {
    const [first] = linesOf(object, "rows");
    return first ? { spot: { kind: "cell", key: first, name: "a" }, isTyped: true } : { grow: careful(() => addField(object))?.set };
  }
  const rows = linesOf(object, "rows");
  const count = columnsIn(object);
  const place = rows.indexOf(spot.key) * count + NAMES.indexOf(spot.name) + (isTab ? 1 : count) * (isBack ? -1 : 1);
  if (place < 0) {
    return { spot: { kind: "title", key: "title" }, isTyped: false };
  }
  if (place >= rows.length * count) {
    return rows.length < ENTITY_ROWS ? { grow: addField(object).set } : null;
  }
  return { spot: { kind: "cell", key: rows[Math.floor(place / count)], name: NAMES[place % count] }, isTyped: true };
}

// Beside a chosen field stand two more dots: a line from here belongs to the field and goes with it.
function fieldHandles(tools, object) {
  const { part, view } = tools;
  const box = part?.id === object.id && part.kind === "cell" && rowBounds(object, part.key);
  return !box ? [] : [["left", box.x - 12 / view.camera.zoom], ["right", box.x + box.width + 12 / view.camera.zoom]].map(([side, edge]) => {
    const [screenX, screenY] = view.toScreen(edge, box.y + box.height / 2);
    return { x: screenX, y: screenY, isRound: true, cursor: "crosshair", begin: () => fieldLine(tools, object, part.key, side) };
  });
}

function fieldLine(tools, object, key, side) {
  const { store, view } = tools;
  const draft = createObject("connector", { fromId: object.id, fromPart: key, fromSide: side, style: "elbow", toEnd: "crow" });
  const goal = world => {
    const target = tools.solidAt(world, object.id);
    const spot = target?.type === "entity" ? spotAt(target, ...world, store.objects) : null;
    return { target, end: target ? { toId: target.id, ...(spot?.kind === "cell" ? { toPart: spot.key } : {}) }
      : { toX: Math.round(world[0]), toY: Math.round(world[1]) } };
  };
  const clear = () => {
    tools.pendingStart = null;
    tools.target = null;
    view.invalidate();
  };
  return {
    move: ({ world }) => {
      const { target, end } = goal(world);
      tools.target = target;
      tools.pendingStart = { ...draft, ...end };
      view.invalidate();
    },
    finish: ({ world }) => {
      const line = { ...draft, ...goal(world).end, z: topLayer(store.objects.values()) + 1 };
      clear();
      store.add([line]);
      tools.select([line.id], { isAlone: true });
    },
    cancel: clear,
  };
}

const entityWidget = {
  buttons: entityButtons,
  step: stepInEntity,
  removal: (object, spot) => (spot.kind === "cell" ? (spot.name === "a" ? removeField(object, spot.key)
    : { [cellField(spot.key, spot.name)]: null })
    : { text: "" }),
  trash: (bar, object) => (bar.tools.partSpot?.kind === "cell" ? bar.button("trash", "Убрать поле", () => {
    bar.tools.editInside(object, removeField(object, bar.tools.partSpot.key));
    bar.tools.choosePart(object.id, null);
  }) : null),
  pluses: (tools, object) => (object.height * tools.view.camera.zoom < 50 ? [] : [{ x: object.x, y: object.y + object.height, shiftX: 26,
    shiftY: PLUS_AWAY, label: "Поле", run: () => newField(tools, object) }]),
  // A table is as large as its words need; a pull at a corner does not change it.
  size: (object, set, { isAlone }) => ({ width: object.width, height: object.height, ...(isAlone ? { x: object.x, y: object.y } : {}) }),
};

// ---------------------------------------------------------------- a pool with lanes

// The border after a lane that has no lanes inside, near this point.
function laneBorder(object, [x, y], reach) {
  const isDown = isUpright(object);
  return layoutPool(object).rows.find(row => row.isLeaf && (isDown ? Math.abs(row.x + row.width - x) <= reach && y >= row.y && y <= row.y
    + row.height
    : Math.abs(row.y + row.height - y) <= reach && x >= row.x && x <= row.x + row.width)) || null;
}

function dragBorder(tools, object, start, key) {
  let set = {};
  return {
    move: ({ world }) => {
      set = careful(() => resizeLane(object, key, isUpright(object) ? world[0] - start.world[0] : world[1] - start.world[1])) || set;
      tools.store.preview([{ id: object.id, set }]);
    },
    finish: () => {
      tools.store.dropPreview();
      tools.editInside(object, set);
    },
    cancel: () => tools.store.dropPreview(),
    click: point => tools.tap(point, start),
  };
}

function newLane(tools, object, where) {
  const made = careful(() => addLane(object, where));
  if (made) {
    tools.addAndType(object, made, "lane");
  }
}

function poolButtons(bar, object, spot) {
  const { tools } = bar;
  const lane = spot?.kind === "lane" ? spot : null;
  const isDown = isUpright(object);
  return [
    colorMenu(bar, lane ? lane.color : object.color, [...(lane ? [{ name: "lane", label: "Дорожка", run: color => tools.editInside(object,
      { [paintField(lane.key)]: color || null }) }] : []), { name: "pool", label: "Бассейн", run: color => tools.editInside(object,
        { color: color || null }) }]),
    bar.button("row", "Новая дорожка", () => newLane(tools, object, { after: lane?.key || "" }), { "data-action": "lane-add" }),
    lane ? bar.button("child", "Дорожка внутри этой", () => newLane(tools, object, { inside: lane.key }), { "data-action": "lane-inside" })
      : null,
    bar.button("edit", lane ? "Название дорожки" : "Название бассейна", () => (lane ? tools.editSpot(object.id, lane)
      : tools.editSpot(object.id, { kind: "pool", key: "title" }))),
    bar.button("lanes", isDown ? "Положить дорожки" : "Поставить дорожки", () => tools.editInside(object,
      { direction: isDown ? "right" : "down",
      width: object.height, height: object.width })),
  ];
}

const poolWidget = {
  buttons: poolButtons,
  begin(tools, object, start) {
    const border = tools.selection.has(object.id) && !object.locked ? laneBorder(object, start.world, REACH / tools.view.camera.zoom)
      : null;
    return border && dragBorder(tools, object, start, border.key);
  },
  cursor: (tools, object, world) => (tools.selection.has(object.id) && laneBorder(object, world, REACH / tools.view.camera.zoom)
    ? (isUpright(object) ? "col-resize" : "row-resize") : ""),
  step: () => null,
  removal: (object, spot) => (spot.kind === "lane" ? careful(() => removeLane(object, spot.key)) || {} : {}),
  pluses: (tools, object) => [{ ...(isUpright(object) ? { x: object.x + object.width, y: object.y, shiftX: PLUS_AWAY, shiftY: 22 }
    : { x: object.x, y: object.y + object.height, shiftX: 26, shiftY: PLUS_AWAY }), label: "Дорожка", run: () => newLane(tools, object,
      {}) }],
  size: () => ({}),
};

// ---------------------------------------------------------------- the scheme itself

const isLinked = object => !!object.script;

const diagramWidget = {
  buttons: (bar, object) => [
    !object.node ? bar.button("scheme", isLinked(object) ? "Текст схемы" : "Оформление схемы", () => bar.screen.side.toggle("scheme"),
      { "data-action": "scheme-text" }) : null,
    colorMenu(bar, object.color, [{ name: "scheme", label: "Схема", run: color => bar.tools.change({ color: color || null }) }]),
    bar.button("edit", "Название", () => bar.tools.editSpot(object.id, { kind: "title", key: "title" })),
    !object.node ? bar.button("fit", "На весь экран", () => openFocus(bar.screen, object.id), { "data-action": "scheme-full" }) : null,
  ],
  step: () => null,
  removal: () => ({ text: "" }),
  size: () => ({}),
  tip: object => (isLinked(object) && !sheetNow(object) ? "В тексте схемы ошибка" : ""),
};

export const SCHEME_WIDGETS = { entity: entityWidget, pool: poolWidget, diagram: diagramWidget };
export const schemeHandles = (tools, object) => (object.type === "entity" ? fieldHandles(tools, object) : []);
