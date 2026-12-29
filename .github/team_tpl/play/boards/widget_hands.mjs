// What can be done by hand inside of each widget: borders to pull, things to drag, «+» beside them, the next place for the keyboard.
// Pure rules over the object plus small actions for the pointer; the pointer itself is in tools.mjs.
import { cellField, linesOf, withoutKeys } from "./shared/cells.mjs";
import { layoutCode } from "./shared/widget_code.mjs";
import { addCard, addColumn, cardsIn, moveCard, removeColumn } from "./shared/widget_kanban.mjs";
import { addBrother, addNode, moveNode, nodeOf, removeNode } from "./shared/widget_mind.mjs";
import { addLine, layoutTable, moveLine, removeLine, resizeLine } from "./shared/widget_table.mjs";
import { addTimelineRow, dayText, moveBar, removeTimelineRow } from "./shared/widget_timeline.mjs";
import { addMate, addPerson, removePerson } from "./shared/widget_people.mjs";
import { insertBetween } from "./shared/mind_more.mjs";
import { layoutOf } from "./shared/widgets.mjs";
import { dragFreely } from "./extras_mind.mjs";

const PLUS_AWAY = 24;
// Behind a folded thought stand the numbers of what it hides.
const AFTER_FOLD = 54;
const NEAR_NODE = 160;
const MARK = 4;

const isInside = (box, [x, y]) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
const spotUnder = (spots, point, kinds) => [...spots].reverse().find(spot => kinds.includes(spot.kind) && isInside(spot, point));

// ---------------------------------------------------------------- borders

export function borderAt(object, [x, y], reach) {
  if (object.type === "table") {
    const { columns, rows } = layoutOf(object);
    const column = columns.find(entry => Math.abs(entry.x + entry.width - x) <= reach);
    const row = rows.find(entry => Math.abs(entry.y + entry.height - y) <= reach);
    return column ? { kind: "column", key: column.key, size: column.width } : row ? { kind: "row", key: row.key, size: row.height } : null;
  }
  if (object.type === "timeline") {
    const bar = spotUnder(layoutOf(object).spots, [x, y], ["bar"]);
    const near = Math.min(reach, bar ? bar.width / 4 : 0);
    return !bar ? null : x > bar.x + bar.width - near ? { kind: "end", key: bar.key } : x < bar.x + near ? { kind: "start", key: bar.key }
      : null;
  }
  return null;
}

// ---------------------------------------------------------------- dragging

const showLive = (tools, object, set) => {
  const { x, y, ...inside } = set;
  tools.store.preview([{ id: object.id, set: { ...inside, ...(x === undefined ? {} : { x, y }) } }]);
};

function dragLine(tools, object, start, { kind, key, size }) {
  let set = {};
  return {
    move: ({ world }) => {
      set = resizeLine(object, kind, key, size + (kind === "column" ? world[0] - start[0] : world[1] - start[1]));
      const { width, height } = layoutTable({ ...object, ...set });
      showLive(tools, object, { ...set, width, height });
    },
    finish: () => tools.editInside(object, set),
  };
}

function dragBar(tools, object, start, bar, edge) {
  const { span, rows } = layoutOf(object);
  // The days stay under the finger: the calendar does not grow while the bar is dragged.
  const frozen = { start: dayText(span.from), end: dayText(span.until) };
  let set = {};
  return {
    move: ({ world }) => {
      const days = Math.round((world[0] - start[0]) / span.dayWidth);
      const row = rows.find(entry => world[1] >= entry.y && world[1] <= entry.y + entry.height);
      const from = bar.bar.start + (edge === "end" ? 0 : days);
      const until = bar.bar.end + (edge === "start" ? 0 : days);
      set = moveBar(object, bar.key, { start: edge === "start" ? Math.min(from, until) : from, end: edge === "end" ? Math.max(from, until)
        : until,
        row: edge ? undefined : row?.key });
      showLive(tools, object, { ...frozen, ...set });
    },
    finish: () => {
      tools.editInside(object, set);
      tools.choosePart(object.id, bar);
    },
  };
}

function dragCard(tools, object, start, card) {
  const { columns, spots } = layoutOf(object);
  let place = null;
  return {
    move: ({ world }) => {
      const middleX = card.x + card.width / 2 + world[0] - start[0];
      const middleY = card.y + card.height / 2 + world[1] - start[1];
      const column = columns.reduce((best, entry) => (Math.abs(entry.x + entry.width / 2 - middleX) < Math.abs(best.x
        + best.width / 2 - middleX)
        ? entry : best));
      const others = spots.filter(spot => spot.kind === "card" && spot.column === column.key && spot.key !== card.key);
      const index = others.filter(spot => spot.y + spot.height / 2 < middleY).length;
      const before = others[index - 1];
      place = { column: column.key, index };
      tools.dropMark = { ghost: { ...card, x: middleX - card.width / 2, y: middleY - card.height / 2 },
        line: { x: column.x + 6, y: before ? before.y + before.height + 2 : column.y + 46 + 2, width: column.width - 12, height: MARK } };
      tools.view.invalidate();
    },
    finish: () => {
      tools.dropMark = null;
      tools.editInside(object, moveCard(object, card.key, place.column, place.index));
      tools.choosePart(object.id, card);
    },
  };
}

function dragColumn(tools, object, start, head) {
  const { columns, height } = layoutOf(object);
  const from = columns.findIndex(column => column.key === head.key);
  let to = from;
  return {
    move: ({ world }) => {
      const middle = head.x + head.width / 2 + world[0] - start[0];
      const others = columns.filter(column => column.key !== head.key);
      to = others.filter(column => column.x + column.width / 2 < middle).length;
      const next = others[to];
      const line = next ? next.x - 8 : others[others.length - 1].x + others[others.length - 1].width + 4;
      tools.dropMark = { ghost: { x: middle - head.width / 2, y: object.y + 12, width: head.width, height: height - 24 },
        line: { x: line, y: object.y + 12, width: MARK, height: height - 24 } };
      tools.view.invalidate();
    },
    finish: () => {
      tools.dropMark = null;
      const keys = linesOf(object, "columns").filter(key => key !== head.key);
      keys.splice(to, 0, head.key);
      tools.editInside(object, to === from ? {} : { columns: keys });
      tools.choosePart(object.id, head);
    },
  };
}

// Over the middle of a node: into it. Near its upper or lower edge: before or after it. Beside all: to the nearest node.
function dropOnMind(object, key, [x, y]) {
  const { nodes, isDown } = layoutOf(object);
  const gone = new Set();
  const take = node => {
    gone.add(node.key);
    node.children.forEach(take);
  };
  take(nodeOf(object, key));
  const free = nodes.filter(node => !gone.has(node.key));
  const distance = node => Math.hypot(Math.max(node.x - x, 0, x - node.x - node.width), Math.max(node.y - y, 0, y - node.y - node.height));
  const nearest = free.reduce((best, node) => (distance(node) < distance(best) ? node : best));
  if (distance(nearest) > NEAR_NODE) {
    return null;
  }
  const share = isDown ? (x - nearest.x) / nearest.width : (y - nearest.y) / nearest.height;
  if (nearest.depth && (share < 0.25 || share > 0.75) && distance(nearest) < 30) {
    const brothers = nodeOf(object, nearest.parent).children.filter(child => child.key !== key);
    const index = brothers.findIndex(child => child.key === nearest.key) + (share > 0.5 ? 1 : 0);
    const along = share > 0.5 ? 1 : 0;
    return { parent: nearest.parent, index, line: isDown
      ? { x: nearest.x + along * nearest.width - 2 + (along ? 4 : -4), y: nearest.y, width: MARK, height: nearest.height }
      : { x: nearest.x, y: nearest.y + along * nearest.height - 2 + (along ? 4 : -4), width: nearest.width, height: MARK } };
  }
  return { parent: nearest.key, index: Infinity, line: { x: nearest.x, y: nearest.y + nearest.height, width: nearest.width,
    height: MARK } };
}

function dragNode(tools, object, start, spot) {
  let drop = null;
  return {
    move: ({ world }) => {
      drop = dropOnMind(object, spot.key, world);
      tools.dropMark = { ghost: { ...spot, x: spot.x + world[0] - start[0], y: spot.y + world[1] - start[1] }, line: drop?.line };
      tools.view.invalidate();
    },
    finish: () => {
      tools.dropMark = null;
      tools.editInside(object, drop ? moveNode(object, spot.key, drop.parent, drop.index) : {});
      tools.choosePart(object.id, spot);
    },
  };
}

// The action of a drag that begins here, or null: then the whole widget goes.
export function beginDragInside(tools, object, start, { border }) {
  if (border && object.type === "table") {
    return dragLine(tools, object, start, border);
  }
  const spot = spotUnder(layoutOf(object, tools.store.objects).spots, start, ["node", "card", "column", "bar"]);
  if (!spot || (spot.kind === "node" && spot.key === "root") || (spot.kind === "column" && linesOf(object, "columns").length < 2)) {
    return null;
  }
  const begin = { node: object.freeNodes ? dragFreely : dragNode, card: dragCard, column: dragColumn, bar: dragBar }[spot.kind];
  const action = begin(tools, object, start, spot, border?.kind);
  const { move } = action;
  return { ...action, move: point => {
    if (!tools.selection.has(object.id)) {
      tools.select([object.id], { isAlone: true });
    }
    move(point);
  } };
}

// ---------------------------------------------------------------- «+» beside the widget

export function plusesOf(tools, object) {
  const { zoom } = tools.view.camera;
  const wide = object.width * zoom;
  const high = object.height * zoom;
  const add = set => tools.editInside(object, set);
  const right = object.x + object.width;
  const bottom = object.y + object.height;
  if (object.type === "mindmap") {
    const spot = tools.partSpot;
    if (!spot || zoom < 0.35) {
      return [];
    }
    const { isDown } = layoutOf(object);
    const node = nodeOf(object, spot.key);
    const child = index => () => tools.addAndType(object, addNode(object, spot.key, "", index), "node");
    if (isDown) {
      return [{ x: spot.x + spot.width / 2, y: spot.y + spot.height, shiftY: PLUS_AWAY, label: "Ветка", run: child(Infinity) }];
    }
    const isLeft = spot.node.side < 0 || (object.direction === "left" && spot.key === "root");
    const list = [{ x: isLeft ? spot.x : spot.x + spot.width, y: spot.y + spot.height / 2,
      shiftX: (isLeft ? -1 : 1) * (PLUS_AWAY + (spot.node.folded ? AFTER_FOLD * zoom : 0)), label: "Ветка",
        run: child(object.direction === "both" && spot.key === "root" ? Math.ceil(node.children.length / 2) : Infinity) }];
    return object.direction === "both" && spot.key === "root"
      ? [...list, { x: spot.x, y: spot.y + spot.height / 2, shiftX: -PLUS_AWAY, label: "Ветка слева", run: child(Infinity) }] : list;
  }
  if (wide < 130 || high < 90) {
    return [];
  }
  const corner = { x: right, y: object.y, shiftX: PLUS_AWAY, shiftY: 22 };
  const under = { x: object.x, y: bottom, shiftX: 26, shiftY: PLUS_AWAY };
  return {
    table: () => [{ ...corner, label: "Колонка", run: () => add(addLine(object, "column")) },
      { ...under, label: "Строка", run: () => add(addLine(object, "row")) }],
    kanban: () => [{ ...corner, label: "Колонка", run: () => tools.addAndType(object, addColumn(object, ""), "column") }],
    timeline: () => [{ ...under, label: "Ряд", run: () => tools.addAndType(object, addTimelineRow(object, ""), "row") }],
    lanes: () => [{ ...(object.direction === "down" ? corner : under), label: "Дорожка", run: () => add(newLane(object)) }],
  }[object.type]?.() || [];
}

// A new lane takes room of its own: the lanes that are there keep their size.
export function newLane(object, index = Infinity) {
  const size = object.direction === "down" ? "width" : "height";
  const count = Math.max(1, linesOf(object, "rows").length);
  const share = Math.round(object[size] / count);
  const heights = linesOf(object, "rows").map((_, place) => object.rowHeights?.[place] || share);
  const scale = object[size] / heights.reduce((sum, value) => sum + value, 0);
  const kept = heights.map(value => Math.round(value * scale));
  const line = addLine({ ...object, rowHeights: kept }, "row", index);
  const at = Math.min(index, kept.length);
  const rowHeights = [...kept.slice(0, at), share, ...kept.slice(at)];
  const key = line.rows[at];
  return { rows: line.rows, rowHeights, [cellField(key, "text")]: `Дорожка ${count + 1}`, [size]: object[size] + share };
}

// ---------------------------------------------------------------- size

export function sizedWidget(object, set, { isAlone, horizontal, vertical }) {
  const settle = (width, height) => ({ width: Math.round(width), height: Math.round(height),
    ...(isAlone && horizontal === "left" ? { x: Math.round(object.x + object.width - width) } : isAlone ? { x: object.x } : {}),
    ...(isAlone && vertical === "top" ? { y: Math.round(object.y + object.height - height) } : isAlone ? { y: object.y } : {}) });
  if (object.type === "table" && isAlone) {
    const { columns, rows } = layoutOf(object);
    const [wider, higher] = [set.width / object.width, set.height / object.height];
    const next = { columnWidths: columns.map(column => Math.max(40, Math.round(column.width * wider))),
      rowHeights: rows.map(row => Math.max(24, Math.round(row.height * higher))) };
    const { width, height } = layoutTable({ ...object, ...next });
    return { ...next, ...settle(width, height) };
  }
  if (object.type === "code") {
    const width = Math.max(220, set.width);
    return settle(width, layoutCode({ ...object, width }).height);
  }
  return ["chart", "lanes"].includes(object.type) ? {} : settle(object.width, object.height);
}

// ---------------------------------------------------------------- the keyboard

// The next part in the direction of an arrow: the nearest one whose middle lies that way.
export function neighbourOf(object, spot, [stepX, stepY], objects) {
  const middle = entry => [entry.x + entry.width / 2, entry.y + entry.height / 2];
  const [fromX, fromY] = middle(spot);
  const kinds = { cell: ["cell"], node: ["node"], lane: ["lane"], card: ["card", "column"], column: ["card", "column"], bar: ["bar", "row"],
    row: ["bar", "row"] }[spot.kind] || [spot.kind];
  let best = null;
  for (const entry of layoutOf(object, objects).spots.filter(other => other !== spot && kinds.includes(other.kind))) {
    const [x, y] = middle(entry);
    const along = (x - fromX) * stepX + (y - fromY) * stepY;
    const aside = Math.abs((x - fromX) * stepY) + Math.abs((y - fromY) * stepX);
    const cost = along + aside * 2.5;
    if (along > 4 && (!best || cost < best.cost)) {
      best = { entry, cost };
    }
  }
  return best?.entry || null;
}

export function removalOf(object, { kind, key, name }) {
  return {
    cell: () => ({ [cellField(key, name)]: null }), card: () => withoutKeys(object, [key]), bar: () => withoutKeys(object, [key]),
    column: () => removeColumn(object, key), row: () => removeTimelineRow(object, key), node: () => removeNode(object, key),
    lane: () => removeLine(object, "row", key), person: () => removePerson(object, key), title: () => ({ [cellField(key, "text")]: null }),
  }[kind]?.() || {};
}

// isTab: Tab, otherwise Enter. Returns a new part { key, set, kind }, a known one { spot, isTyped } or { grow } when a row is missing.
export function stepAfterTyping(object, spot, { isTab, isBack = false, isNew = false }, objects) {
  if (spot.kind === "node") {
    if (isNew && !isTab) {
      return null;
    }
    // Shift+Tab: a thought between this one and the one before it.
    const between = isTab && isBack && !isNew ? insertBetween(object, spot.key) : null;
    return { ...(between || (isTab && !isBack ? addNode(object, spot.key) : addBrother(object, spot.key))), kind: "node" };
  }
  if (spot.kind === "person") {
    return isNew && !isTab ? null : { ...(isTab ? addPerson(object, spot.key) : addMate(object, spot.key)), kind: "person" };
  }
  if (spot.kind === "card") {
    const card = cardsIn(object, object[cellField(spot.key, "column")]);
    const index = card.findIndex(entry => entry.key === spot.key) + 1;
    return isNew ? { ...addCard(object, object[cellField(spot.key, "column")], "", { index }), kind: "card" } : null;
  }
  if (spot.kind !== "cell") {
    return null;
  }
  const { spots } = layoutOf(object, objects);
  const [rows, columns] = [linesOf(object, "rows"), linesOf(object, "columns")];
  // Cells hidden under a merged one are stepped over.
  const seen = new Map(spots.map(entry => [`${entry.key}.${entry.name}`, entry]));
  const step = (isTab ? 1 : columns.length) * (isBack ? -1 : 1);
  let place = rows.indexOf(spot.key) * columns.length + columns.indexOf(spot.name) + step;
  const at = () => seen.get(`${rows[Math.floor(place / columns.length)]}.${columns[place % columns.length]}`);
  while (place >= 0 && place < rows.length * columns.length && !at()) {
    place += step;
  }
  if (place < 0) {
    return null;
  }
  if (place < rows.length * columns.length) {
    return { spot: at(), isTyped: true };
  }
  return isTab ? { grow: addLine(object, "row") } : { spot };
}

export const moveTableLine = (object, kind, key, step) =>
  moveLine(object, kind, key, linesOf(object, kind === "row" ? "rows" : "columns").indexOf(key) + step);
