// Automatic places: nobody who adds things through an operation has to count pixels. Everything here returns places that do not overlap.
import { BOARD_RULES, createObject, isSolid } from "./objects.mjs";
import { boundsOf, touches, uniteBounds } from "./geometry.mjs";
import { LINE_HEIGHT, labelPlate, measureText, wrapText } from "./text.mjs";

const { gap: GAP, framePadding: PADDING } = BOARD_RULES;
const TITLE_ROOM = 60;
const BLOCK_GAP = 100;
const WIDEST_BOARD = 5200;
const NODE_TEXT = 18;
const NODE_TEXT_WIDTH = 190;
const LAYER_GAP = 90;
const LANE = 26;
const TRACK = 16;        // between two lines that run side by side in one gap
const SHAPE_MARGIN = 30; // from a shape to the nearest line across: room for the turn and the head of the arrow
const LABEL_MARGIN = 14; // the same for the words of a line
const SWEEPS = 10;
const SHAPE_ROOM = { diamond: 1.75, ellipse: 1.35, cloud: 1.5, triangle: 2, cylinder: 1.25 };
const ARROW = /\s*(<-->|<->|-->|->|→|---|--)\s*/;

// ---------------------------------------------------------------- moving things together

// A frame carries what lies in it; a group goes as one.
export function carriedWith(ids, objects) {
  const carried = new Set(ids);
  const groups = new Set([...ids].map(id => objects.get(id)).filter(object => object && object.group).map(object => object.group));
  for (const object of objects.values()) {
    if (groups.has(object.group)) {
      carried.add(object.id);
    }
  }
  for (const object of objects.values()) {
    if (object.frame && carried.has(object.frame)) {
      carried.add(object.id);
    }
  }
  return carried;
}

// Changes that move the objects by a distance; free ends and bends of the connectors between them go along.
export function shiftChanges(ids, shiftX, shiftY, objects) {
  const moved = ids instanceof Set ? ids : new Set(ids);
  const changes = [];
  const movedEnd = (connector, end) => (connector[`${end}Id`] && objects.has(connector[`${end}Id`])
    ? moved.has(connector[`${end}Id`]) : moved.has(connector.id));
  for (const object of objects.values()) {
    if (object.type !== "connector") {
      if (moved.has(object.id) || (object.type === "comment" && moved.has(object.target))) {
        changes.push({ id: object.id, set: { x: Math.round(object.x + shiftX), y: Math.round(object.y + shiftY) } });
      }
      continue;
    }
    const set = {};
    for (const end of ["from", "to"]) {
      if (Number.isFinite(object[`${end}X`]) && movedEnd(object, end)) {
        set[`${end}X`] = Math.round(object[`${end}X`] + shiftX);
        set[`${end}Y`] = Math.round(object[`${end}Y`] + shiftY);
      }
    }
    if (object.bends) {
      const both = movedEnd(object, "from") && movedEnd(object, "to");
      const any = movedEnd(object, "from") || movedEnd(object, "to");
      if (both) {
        set.bends = object.bends.map((value, index) => Math.round(value + (index % 2 ? shiftY : shiftX)));
      } else if (any) {
        set.bends = null;
        set.textAt = null;
      }
    }
    if (Object.keys(set).length) {
      changes.push({ id: object.id, set });
    }
  }
  return changes;
}

// ---------------------------------------------------------------- free places

const solidIn = (objects, frameId) => [...objects.values()].filter(object => isSolid(object) && object.type !== "frame"
  && object.frame === frameId);

// What takes room on the board by itself: frames with their titles and things outside of frames.
export function topBlocks(objects) {
  return [...objects.values()].filter(object => isSolid(object) && !(object.frame && objects.has(object.frame))).map(object => {
    const bounds = boundsOf(object);
    return { id: object.id, bounds: object.type === "frame"
      ? { ...bounds, y: bounds.y - TITLE_ROOM, height: bounds.height + TITLE_ROOM } : bounds };
  });
}

// A place for a new block of this size: to the right of everything, or under everything when the board is already wide.
export function freePlace(objects) {
  const all = uniteBounds(topBlocks(objects).map(block => block.bounds));
  if (!all) {
    return { x: 0, y: 0 };
  }
  if (all.width <= WIDEST_BOARD) {
    return { x: Math.round(all.x + all.width + BLOCK_GAP), y: Math.round(all.y + TITLE_ROOM) };
  }
  return { x: Math.round(all.x), y: Math.round(all.y + all.height + BLOCK_GAP + TITLE_ROOM) };
}

// The frame gets a new size; if it would run into a neighbour, everything beyond the old edge moves by the same distance, so nothing can
// meet.
export function resizeFrame(frame, width, height, objects) {
  const changes = [];
  const places = new Map(objects);
  const next = { ...boundsOf(frame), width, height };
  const claimed = { ...next, y: next.y - TITLE_ROOM, height: next.height + TITLE_ROOM };
  for (const [axis, size] of [["y", "height"], ["x", "width"]]) {
    const growth = next[size] - frame[size];
    if (growth <= 0) {
      continue;
    }
    const oldEdge = frame[axis] + frame[size];
    const others = topBlocks(places).filter(block => block.id !== frame.id);
    if (!others.some(block => touches(block.bounds, claimed, GAP))) {
      continue;
    }
    const beyond = others.filter(block => block.bounds[axis] >= oldEdge).map(block => block.id);
    const shifted = shiftChanges(carriedWith(beyond, places), axis === "x" ? growth : 0, axis === "y" ? growth : 0, places);
    for (const change of shifted) {
      places.set(change.id, { ...places.get(change.id), ...change.set });
      changes.push(change);
    }
  }
  if (width !== frame.width || height !== frame.height) {
    changes.push({ id: frame.id, set: { width: Math.round(width), height: Math.round(height) } });
  }
  return changes;
}

// Places for new things in a frame around what is already there. Returns { places, changes }: changes grow the frame and move the
// neighbours.
export function placeInFrame(frame, sizes, objects, { obstacles = solidIn(objects, frame.id) } = {}) {
  const cellWidth = Math.max(...sizes.map(size => size.width));
  const width = Math.max(frame.width, cellWidth + PADDING * 2);
  const columns = Math.max(1, Math.floor((width - PADDING * 2 + GAP) / (cellWidth + GAP)));
  const taken = obstacles.map(boundsOf);
  const places = [];
  let top = frame.y + PADDING;
  let next = 0;
  while (next < sizes.length) {
    let rowHeight = 0;
    for (let column = 0; column < columns && next < sizes.length; column++) {
      const size = sizes[next];
      const place = { x: frame.x + PADDING + column * (cellWidth + GAP), y: top, width: size.width, height: size.height };
      if (!taken.some(bounds => touches(bounds, place, GAP / 3))) {
        places.push(place);
        taken.push(place);
        rowHeight = Math.max(rowHeight, size.height);
        next += 1;
      }
    }
    const blockers = taken.map(bounds => bounds.y + bounds.height).filter(bottom => bottom > top);
    top = rowHeight ? top + rowHeight + GAP : Math.min(...blockers) + GAP;
  }
  const bottom = Math.max(...places.map(place => place.y + place.height)) + PADDING;
  return { places, changes: resizeFrame(frame, width, Math.max(frame.height, bottom - frame.y), objects) };
}

// ---------------------------------------------------------------- tidying

function readingOrder(units) {
  const height = units.reduce((sum, unit) => sum + unit.bounds.height, 0) / (units.length || 1);
  const row = unit => Math.round((unit.bounds.y + unit.bounds.height / 2) / Math.max(1, height));
  return [...units].sort((first, second) => row(first) - row(second) || first.bounds.x - second.bounds.x);
}

function unitsOf(objects) {
  const byGroup = new Map();
  for (const object of objects) {
    const key = object.group || object.id;
    byGroup.set(key, [...(byGroup.get(key) || []), object]);
  }
  return [...byGroup.values()].map(members => ({ members, bounds: uniteBounds(members.map(boundsOf)) }));
}

function shelves(units, limit) {
  const places = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const unit of units) {
    if (x > 0 && x + unit.bounds.width > limit) {
      x = 0;
      y += rowHeight + GAP;
      rowHeight = 0;
    }
    places.push([x, y]);
    x += unit.bounds.width + GAP;
    rowHeight = Math.max(rowHeight, unit.bounds.height);
  }
  return places;
}

function columnsByColor(units) {
  const columns = new Map();
  units.forEach((unit, index) => {
    const color = unit.members[0].color || "";
    columns.set(color, [...(columns.get(color) || []), index]);
  });
  const places = [];
  let x = 0;
  for (const indexes of columns.values()) {
    let y = 0;
    for (const index of indexes) {
      places[index] = [x, y];
      y += units[index].bounds.height + GAP;
    }
    x += Math.max(...indexes.map(index => units[index].bounds.width)) + GAP;
  }
  return places;
}

// how: grid | row | column | color. Returns Map id -> { x, y } relative to the corner, without overlaps.
export function tidyPlaces(objects, how) {
  const units = readingOrder(unitsOf(objects));
  const area = units.reduce((sum, unit) => sum + (unit.bounds.width + GAP) * (unit.bounds.height + GAP), 0);
  const widest = Math.max(...units.map(unit => unit.bounds.width));
  const limit = { grid: Math.max(widest, Math.sqrt(area * 1.5)), row: Infinity, column: 0 }[how];
  const places = how === "color" ? columnsByColor(units) : shelves(units, limit);
  const result = new Map();
  units.forEach((unit, index) => {
    for (const member of unit.members) {
      result.set(member.id, { x: places[index][0] + member.x - unit.bounds.x, y: places[index][1] + member.y - unit.bounds.y });
    }
  });
  return result;
}

// Tidies the contents of a frame and fits the frame around them. Locked things and pen strokes stay where they are.
export function arrangeFrame(frame, objects, how) {
  const contents = solidIn(objects, frame.id).filter(object => object.type !== "pen");
  const movable = contents.filter(object => !object.locked);
  if (!movable.length) {
    return [];
  }
  if (movable.length < contents.length) {
    const { places, changes } = placeInFrame(frame, movable.map(boundsOf), objects,
      { obstacles: contents.filter(object => object.locked) });
    return [...changes, ...movable.map((object, index) => ({ id: object.id, set: { x: places[index].x, y: places[index].y } }))];
  }
  const inside = new Set(movable.map(object => object.id));
  const connectors = [...objects.values()].filter(object => object.type === "connector" && inside.has(object.fromId)
    && inside.has(object.toId));
  const changes = [];
  let relative;
  let extent = null;
  if (how === "diagram") {
    const edges = connectors.map(connector => ({ id: connector.id, from: connector.fromId, to: connector.toId, label: connector.text }));
    const plan = layerNodes(movable.map(object => ({ key: object.id, width: object.width, height: object.height })), edges, "down");
    relative = plan.places;
    extent = plan;
    for (const connector of connectors) {
      const { bends, sides, textAt } = plan.routes.get(connector.id);
      const settled = bends && bends.map((value, index) => Math.round(value + (index % 2 ? frame.y : frame.x) + PADDING));
      changes.push({ id: connector.id, set: { bends: settled || null, fromSide: sides[0] || null, toSide: sides[1] || null, textAt } });
    }
  } else {
    relative = tidyPlaces(movable, how);
    changes.push(...connectors.filter(connector => connector.bends || connector.textAt)
      .map(connector => ({ id: connector.id, set: { bends: null, textAt: null } })));
  }
  const placed = movable.map(object => ({ id: object.id, bounds: { ...boundsOf(object), ...relative.get(object.id) } }));
  const all = uniteBounds(placed.map(entry => entry.bounds));
  changes.push(...placed.map(({ id, bounds }) => ({ id,
    set: { x: Math.round(frame.x + PADDING + bounds.x), y: Math.round(frame.y + PADDING + bounds.y) } })));
  const { width, height } = extent || { width: all.x + all.width, height: all.y + all.height };
  return [...changes, ...resizeFrame(frame, width + PADDING * 2, height + PADDING * 2, objects)];
}

// ---------------------------------------------------------------- diagrams from text

const NODE_FORMS = [
  [/^\[\((.+)\)\]$/, "cylinder"], [/^\(\((.+)\)\)$/, "ellipse"], [/^\(\[(.+)\]\)$/, "ellipse"], [/^\{\{?(.+?)\}?\}$/, "diamond"],
  [/^\[(.+)\]$/, "rectangle"], [/^\((.+)\)$/, "ellipse"],
];

function readNode(text) {
  const named = text.match(/^([\p{L}\d_]+)([[({].*[\])}])$/u);
  const body = named ? named[2] : text;
  for (const [pattern, shape] of NODE_FORMS) {
    const match = body.match(pattern);
    if (match) {
      const label = match[1].replace(/^"(.*)"$/, "$1").trim();
      return { key: (named ? named[1] : label).toLowerCase(), text: label, shape };
    }
  }
  return { key: text.toLowerCase(), text, shape: "" };
}

// "A -> B: label", "A -- B", "A <-> B", "A -> B -> C", "{Question?}", "[Box]", "(Oval)", "# Title"; simple Mermaid flowcharts are
// understood too.
export function parseDiagram(source) {
  const nodes = new Map();
  const edges = [];
  let title = "";
  let direction = "";
  function remember(text) {
    const node = readNode(text.trim());
    const known = nodes.get(node.key);
    if (!known) {
      nodes.set(node.key, { ...node, shape: node.shape || "rounded" });
    } else if (node.shape) {
      Object.assign(known, { text: node.text, shape: node.shape });
    }
    return node.key;
  }
  for (const rawLine of String(source).split(/\r?\n|;\s*(?=\S)/)) {
    const line = rawLine.trim().replace(/;$/, "");
    const heading = line.match(/^#+\s*(.*)$/);
    const mermaid = line.match(/^(?:graph|flowchart)\s+(TD|TB|LR)\b/i);
    if (!line || line.startsWith("%%") || line.startsWith("```")) {
      continue;
    }
    if (heading) {
      title = title || heading[1];
      continue;
    }
    if (mermaid) {
      direction = mermaid[1].toUpperCase() === "LR" ? "right" : "down";
      continue;
    }
    const parts = line.split(ARROW);
    if (parts.length === 1) {
      remember(line);
      continue;
    }
    const last = parts.length - 1;
    const tail = parts[last].match(/^(.*?):\s+(.*)$/) || parts[last].match(/^(.*?):(.+)$/);
    const commonLabel = tail ? tail[2].trim() : "";
    if (tail) {
      parts[last] = tail[1];
    }
    let from = parts[0].trim();
    for (let i = 1; i < parts.length; i += 2) {
      const piped = parts[i + 1].match(/^\|([^|]*)\|\s*(.*)$/);
      const target = (piped ? piped[2] : parts[i + 1]).trim();
      if (from && target) {
        edges.push({ from: remember(from), to: remember(target), arrow: parts[i], label: piped
          ? piped[1].trim() : (i === last - 1 ? commonLabel : "") });
      }
      from = target;
    }
  }
  return { nodes: [...nodes.values()], edges, title, direction };
}

function nodeSize({ text, shape }) {
  const { lines } = wrapText(text, NODE_TEXT_WIDTH, NODE_TEXT);
  const room = SHAPE_ROOM[shape] || 1;
  const textWidth = Math.max(...lines.map(line => measureText(line, NODE_TEXT)));
  const even = value => Math.ceil(value / 2) * 2;
  return { width: even(Math.max(150, (textWidth + 44) * room)),
    height: even(Math.max(70, (lines.length * NODE_TEXT * LINE_HEIGHT + 40) * room)) };
}

// Back edges are turned round for the layering, so cycles are allowed.
function backEdges(nodes, edges) {
  const outgoing = new Map(nodes.map(node => [node.key, []]));
  edges.forEach((edge, index) => outgoing.get(edge.from).push({ index, to: edge.to }));
  const state = new Map();
  const back = new Set();
  for (const root of nodes) {
    if (state.has(root.key)) {
      continue;
    }
    const stack = [{ key: root.key, next: 0 }];
    state.set(root.key, "open");
    while (stack.length) {
      const top = stack[stack.length - 1];
      const step = outgoing.get(top.key)[top.next];
      top.next += 1;
      if (!step) {
        state.set(top.key, "done");
        stack.pop();
      } else if (state.get(step.to) === "open") {
        back.add(step.index);
      } else if (!state.has(step.to)) {
        state.set(step.to, "open");
        stack.push({ key: step.to, next: 0 });
      }
    }
  }
  return back;
}

function longestLayers(nodes, arcs) {
  const layer = new Map(nodes.map(node => [node.key, 0]));
  const waiting = new Map(nodes.map(node => [node.key, 0]));
  arcs.forEach(arc => waiting.set(arc.to, waiting.get(arc.to) + 1));
  const ready = nodes.filter(node => !waiting.get(node.key)).map(node => node.key);
  while (ready.length) {
    const key = ready.shift();
    for (const arc of arcs.filter(entry => entry.from === key)) {
      layer.set(arc.to, Math.max(layer.get(arc.to), layer.get(key) + 1));
      waiting.set(arc.to, waiting.get(arc.to) - 1);
      if (!waiting.get(arc.to)) {
        ready.push(arc.to);
      }
    }
  }
  return layer;
}

const average = values => values.reduce((sum, value) => sum + value, 0) / values.length;

const distanceBetween = (first, second) => (first.room + second.room) / 2 + (first.isLane || second.isLane ? LANE : GAP * 2);

// Wishes become places with the needed distance between neighbours: the mean of "pushed right" and "pushed left" keeps every distance.
function separate(row, wishes) {
  const distance = index => distanceBetween(row[index - 1], row[index]);
  const right = [];
  const left = [];
  row.forEach((_, index) => {
    right[index] = index ? Math.max(wishes[index], right[index - 1] + distance(index)) : wishes[index];
  });
  for (let index = row.length - 1; index >= 0; index--) {
    left[index] = index < row.length - 1 ? Math.min(wishes[index], left[index + 1] - distance(index + 1)) : wishes[index];
  }
  row.forEach((entry, index) => {
    entry.center = (right[index] + left[index]) / 2;
  });
}

// Which of two groups of lines in one gap goes above the other. A line that comes down at some place must turn before a stranger that leaves
// downwards at the same place, otherwise both lie on each other. Returns the number of tracks; every group gets its `track`.
function assignTracks(groups) {
  const near = (first, second) => first.some(value => second.some(other => Math.abs(value - other) < TRACK / 2));
  const before = new Map(groups.map(group => [group, groups.filter(other => other !== group && near(other.comesDown, group.goesDown))]));
  const tracks = [];
  const waiting = [...groups].sort((first, second) => first.left - second.left);
  while (waiting.length) {
    const free = waiting.findIndex(group => !before.get(group).some(other => waiting.includes(other)));
    const [group] = waiting.splice(Math.max(0, free), 1);
    let track = Math.max(0, ...before.get(group).filter(other => other.track !== undefined).map(other => other.track + 1));
    while ((tracks[track] || []).some(other => other.left < group.right + TRACK && group.left < other.right + TRACK)) {
      track += 1;
    }
    tracks[track] = [...(tracks[track] || []), group];
    group.track = track;
  }
  return tracks.length;
}

// Where on a way made of straight pieces a point lies, 0 to 1.
function shareOf(points, [x, y]) {
  let length = 0;
  let best = { distance: Infinity, at: 0 };
  for (let i = 1; i < points.length; i++) {
    const [startX, startY] = points[i - 1];
    const step = Math.hypot(points[i][0] - startX, points[i][1] - startY);
    const along = step ? Math.min(1, Math.max(0, ((x - startX) * (points[i][0] - startX) + (y - startY) * (points[i][1] - startY)) / step ** 2)) : 0;
    const distance = Math.hypot(startX + (points[i][0] - startX) * along - x, startY + (points[i][1] - startY) * along - y);
    if (distance < best.distance - 0.01) {
      best = { distance, at: length + step * along };
    }
    length += step;
  }
  return length ? best.at / length : 0.5;
}

// nodes: [{ key, width, height }], edges: [{ id, from, to, label }].
// Returns places relative to 0, 0, the way of every edge ({ bends, sides, textAt }) and the size with the outer tracks.
// Nothing lies on anything: the words of an edge stand in a row of their own between the layers, lines turn only in the gaps between rows,
// and lines of different origin have different tracks there (2026-12-28: every line ran through the middle, the words covered each other).
export function layerNodes(nodes, edges, direction) {
  const sideways = direction === "right";
  const across = size => (sideways ? size.height : size.width);
  const along = size => (sideways ? size.width : size.height);
  const plates = new Map(edges.filter(edge => edge.label).map(edge => [edge.id, labelPlate(edge.label)]));
  const acrossOf = edge => (plates.has(edge.id) ? across(plates.get(edge.id)) : 0);
  // Lines from a shape to itself stand beside it, one outside of the other; loopSide = how far from the shape.
  const loops = new Map();
  const loopSide = new Map();
  for (const edge of edges.filter(entry => entry.from === entry.to)) {
    const reached = loops.get(edge.from) || 0;
    const half = acrossOf(edge) / 2;
    loopSide.set(edge.id, reached + Math.max(LANE, half + 10));
    loops.set(edge.from, loopSide.get(edge.id) + half);
  }
  const real = edges.filter(edge => edge.from !== edge.to);
  const back = backEdges(nodes, real);
  const arcs = real.map((edge, index) => {
    const isBack = back.has(index);
    return { from: isBack ? edge.to : edge.from, to: isBack ? edge.from : edge.to, edge, isBack };
  });
  const layerOf = longestLayers(nodes, arcs);

  // Shapes stand in the even rows, words in the odd ones; an odd row without words does not exist.
  const wordsIn = new Map();
  for (const arc of arcs.filter(entry => !entry.isBack && plates.has(entry.edge.id))) {
    const [first, last] = [layerOf.get(arc.from) * 2 + 1, layerOf.get(arc.to) * 2 - 1];
    const cost = row => (wordsIn.get(row) || 0) * 10 + Math.abs(row - (first + last) / 2);
    arc.wordsRow = first;
    for (let row = first + 2; row <= last; row += 2) {
      arc.wordsRow = cost(row) < cost(arc.wordsRow) ? row : arc.wordsRow;
    }
    wordsIn.set(arc.wordsRow, (wordsIn.get(arc.wordsRow) || 0) + 1);
  }
  const numbers = [...new Set([...[...layerOf.values()].map(layer => layer * 2), ...wordsIn.keys()])].sort((first, second) => first - second);
  const rowNumber = new Map(numbers.map((number, index) => [number, index]));
  const rows = numbers.map(() => []);
  const entries = new Map();
  const enter = (entry, row) => {
    const full = { room: entry.across, ...entry, above: [], below: [], row };
    rows[row].push(full);
    entries.set(entry.key, full);
  };
  for (const node of nodes) {
    const room = across(node) + 2 * (loops.get(node.key) || 0);
    enter({ key: node.key, across: across(node), along: along(node), room }, rowNumber.get(layerOf.get(node.key) * 2));
  }
  arcs.forEach((arc, index) => {
    arc.chain = [arc.from];
    const [first, last] = [rowNumber.get(layerOf.get(arc.from) * 2), rowNumber.get(layerOf.get(arc.to) * 2)];
    for (let row = first + 1; row < last && !arc.isBack; row++) {
      const isWords = arc.wordsRow !== undefined && rowNumber.get(arc.wordsRow) === row;
      const plate = isWords && plates.get(arc.edge.id);
      const key = `lane ${index} ${row}`;
      enter({ key, across: isWords ? across(plate) : 4, along: isWords ? along(plate) : 0, isLane: true, isWords }, row);
      arc.chain.push(key);
      arc.wordsKey = isWords ? key : arc.wordsKey;
    }
    arc.chain.push(arc.to);
    if (!arc.isBack || last === first + 1) {
      for (let i = 1; i < arc.chain.length; i++) {
        entries.get(arc.chain[i - 1]).below.push(arc.chain[i]);
        entries.get(arc.chain[i]).above.push(arc.chain[i - 1]);
      }
    }
  });
  orderRows(rows, entries);
  const everything = rows.flat();
  const leftmost = Math.min(...everything.map(entry => entry.center - entry.room / 2));
  everything.forEach(entry => {
    entry.center = Math.round(entry.center - leftmost - entry.across / 2) + entry.across / 2;
  });

  // A way back goes round the outside on its own track: straight out when nothing stands beside the shape, otherwise through the gap.
  const widest = Math.max(...everything.map(entry => entry.center + entry.room / 2));
  const returning = arcs.filter(arc => arc.isBack)
    .sort((first, second) => (layerOf.get(first.to) - layerOf.get(first.from)) - (layerOf.get(second.to) - layerOf.get(second.from)));
  const usedSides = new Set(loops.keys());
  const leavesAside = entry => {
    const isFree = rows[entry.row][rows[entry.row].length - 1] === entry && !usedSides.has(entry.key);
    usedSides.add(entry.key);
    return isFree;
  };
  let outside = widest;
  for (const arc of returning) {
    const half = acrossOf(arc.edge) / 2;
    arc.outer = outside + LANE + half;
    outside = arc.outer + half;
    arc.source = entries.get(arc.edge.from);
    arc.target = entries.get(arc.edge.to);
    arc.isSourceAside = leavesAside(arc.source);
    arc.isTargetAside = leavesAside(arc.target);
  }

  // Everything that runs across in a gap. Gap 0 lies above the first row. Lines of one origin share a track, like a trunk with branches.
  const gaps = Array.from({ length: rows.length + 1 }, () => new Map());
  const run = (gap, name, start, end, comesDown, goesDown) => {
    const group = gaps[gap].get(name) || { left: Infinity, right: -Infinity, comesDown: [], goesDown: [] };
    group.left = Math.min(group.left, start, end);
    group.right = Math.max(group.right, start, end);
    group.comesDown.push(...comesDown);
    group.goesDown.push(...goesDown);
    gaps[gap].set(name, group);
    return group;
  };
  for (const arc of arcs.filter(entry => !entry.isBack)) {
    arc.runs = arc.chain.slice(1).map((key, index) => {
      const [before, after] = [entries.get(arc.chain[index]), entries.get(key)];
      return Math.abs(before.center - after.center) <= 0.5 ? null
        : { before, after, group: run(after.row, before.key, before.center, after.center, [before.center], [after.center]) };
    }).filter(Boolean);
  }
  returning.forEach((arc, index) => {
    arc.leaving = arc.isSourceAside ? null : run(arc.source.row + 1, `back ${index}`, arc.source.center, arc.outer, [arc.source.center], []);
    arc.arriving = arc.isTargetAside ? null : run(arc.target.row, `return ${index}`, arc.target.center, arc.outer, [], [arc.target.center]);
  });

  // Now the heights: a gap is as high as its tracks need.
  const isWordsRow = row => numbers[row] % 2 === 1;
  const marginOf = row => (isWordsRow(row) ? LABEL_MARGIN : SHAPE_MARGIN);
  let line = 0;
  gaps.forEach((groups, index) => {
    const count = assignTracks([...groups.values()]);
    const [isFirst, isLast] = [index === 0, index === rows.length];
    const above = isFirst ? 0 : marginOf(index - 1);
    const below = isLast ? 0 : marginOf(index);
    const needed = count ? above + below + (count - 1) * TRACK : 0;
    const least = isFirst || isLast ? 0 : (isWordsRow(index - 1) || isWordsRow(index) ? SHAPE_MARGIN + LABEL_MARGIN : LAYER_GAP);
    const height = Math.max(needed, least);
    groups.forEach(group => {
      group.line = Math.round(line + above + (height - needed) / 2 + group.track * TRACK);
    });
    line += height;
    if (!isLast) {
      const thickness = Math.max(...rows[index].map(entry => entry.along));
      rows[index].forEach(entry => {
        entry.middle = Math.round(line + thickness / 2);
      });
      line += thickness;
    }
  });

  const point = (acrossLine, alongLine) => (sideways ? [alongLine, acrossLine] : [acrossLine, alongLine]);
  const places = new Map(nodes.map(node => {
    const entry = entries.get(node.key);
    const [x, y] = point(entry.center - entry.across / 2, Math.round(entry.middle - entry.along / 2));
    return [node.key, { x, y }];
  }));
  const [exit, entrance, outer] = sideways ? ["right", "left", "bottom"] : ["bottom", "top", "right"];
  const ending = (entry, side) => ({ [exit]: point(entry.center, entry.middle + entry.along / 2),
    [entrance]: point(entry.center, entry.middle - entry.along / 2), [outer]: point(entry.center + entry.across / 2, entry.middle) }[side]);
  const routes = new Map();
  const settle = (edge, corners, sides, words) => {
    const way = [ending(entries.get(edge.from), sides[0]), ...corners, ending(entries.get(edge.to), sides[1])];
    routes.set(edge.id, { bends: corners.length ? corners.flat().map(Math.round) : null, sides,
      textAt: plates.has(edge.id) && words ? shareOf(way, words) : null });
  };
  for (const arc of arcs.filter(entry => !entry.isBack)) {
    const corners = arc.runs.flatMap(({ before, after, group }) => [point(before.center, group.line), point(after.center, group.line)]);
    const words = entries.get(arc.wordsKey);
    settle(arc.edge, corners, [exit, entrance], words && point(words.center, words.middle));
  }
  const lineOf = (group, entry) => (group ? group.line : entry.middle);
  returning.forEach((arc, index) => {
    const [start, end] = [lineOf(arc.leaving, arc.source), lineOf(arc.arriving, arc.target)];
    const corners = [...(arc.leaving ? [point(arc.source.center, start)] : []), point(arc.outer, start), point(arc.outer, end),
      ...(arc.arriving ? [point(arc.target.center, end)] : [])];
    // The lines of the outer neighbours pass this track: the words stand where none of them does.
    const passing = returning.slice(index + 1).flatMap(other => [lineOf(other.leaving, other.source), lineOf(other.arriving, other.target)]);
    const half = plates.has(arc.edge.id) ? along(plates.get(arc.edge.id)) / 2 + 6 : 0;
    const isClear = value => passing.every(other => Math.abs(other - value) > half);
    const candidates = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82].map(share => start + (end - start) * share);
    const middle = candidates.find(isClear) || candidates[0];
    settle(arc.edge, corners, [arc.isSourceAside ? outer : exit, arc.isTargetAside ? outer : entrance], point(arc.outer, middle));
  });
  for (const edge of edges.filter(entry => entry.from === entry.to)) {
    const entry = entries.get(edge.from);
    const side = entry.center + entry.across / 2 + loopSide.get(edge.id);
    const top = entry.middle - entry.along / 2 - 20;
    // Long words must not stick out into the gap, other lines run there.
    const half = plates.has(edge.id) ? along(plates.get(edge.id)) / 2 : 0;
    const middle = Math.min(entry.middle, Math.max((entry.middle + top) / 2, top + 6 + half));
    settle(edge, [point(side, entry.middle), point(side, top), point(entry.center, top)], [outer, entrance], point(side, middle));
  }
  const [width, height] = point(outside, line);
  return { places, routes, width: Math.ceil(width), height: Math.ceil(height) };
}

function orderRows(rows, entries) {
  const neighboursOf = (entry, down) => (down ? entry.above : entry.below).map(key => entries.get(key));
  rows.forEach(row => row.forEach((entry, index) => {
    entry.order = index;
  }));
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    const down = sweep % 2 === 0;
    for (const row of down ? rows : [...rows].reverse()) {
      const weights = new Map(row.map(entry => {
        const neighbours = neighboursOf(entry, down);
        return [entry, neighbours.length ? average(neighbours.map(other => other.order)) : entry.order];
      }));
      row.sort((first, second) => weights.get(first) - weights.get(second) || first.order - second.order);
      row.forEach((entry, index) => {
        entry.order = index;
      });
    }
  }
  rows.forEach(row => separate(row, row.map(() => 0)));
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    const down = sweep % 2 === 0;
    for (const row of down ? rows : [...rows].reverse()) {
      separate(row, row.map(entry => {
        const neighbours = neighboursOf(entry, down);
        return neighbours.length ? average(neighbours.map(other => other.center)) : entry.center;
      }));
    }
  }
  // Small steps in a line look like a mistake: what has one neighbour stands exactly under or over it, when there is room.
  const straighten = (row, down) => row.forEach((entry, index) => {
    const neighbours = neighboursOf(entry, down);
    if (neighbours.length !== 1) {
      return;
    }
    const [previous, next] = [row[index - 1], row[index + 1]];
    const lowest = previous ? previous.center + distanceBetween(previous, entry) : -Infinity;
    const highest = next ? next.center - distanceBetween(entry, next) : Infinity;
    entry.center = Math.min(highest, Math.max(lowest, neighbours[0].center));
  });
  for (let sweep = 0; sweep < 4; sweep++) {
    rows.forEach(row => straighten(row, true));
    [...rows].reverse().forEach(row => straighten(row, false));
  }
  rows.forEach(row => straighten(row, true));
}

// Text -> a frame with shapes and connectors, ready to be added at x, y.
export function buildDiagram({ text, title = "", direction = "", x = 0, y = 0, z = 0 }) {
  const parsed = parseDiagram(text);
  if (!parsed.nodes.length) {
    throw new Error("В схеме нет ни одного узла. Пример: «Меню -> Игра: старт» и «Игра -> {Победа?}», каждая связь с новой строки");
  }
  const way = direction || parsed.direction || "down";
  const sized = parsed.nodes.map(node => ({ ...node, ...nodeSize(node) }));
  const edges = parsed.edges.map((edge, index) => ({ ...edge, id: index }));
  const { places, routes, width, height } = layerNodes(sized, edges, way);
  const frame = createObject("frame", {
    x, y, z, text: title || parsed.title || "Схема", width: width + PADDING * 2, height: height + PADDING * 2,
  });
  const shapes = new Map(sized.map((node, index) => [node.key, createObject("shape", {
    ...places.get(node.key), x: places.get(node.key).x + x + PADDING, y: places.get(node.key).y + y + PADDING, width: node.width,
      height: node.height,
    text: node.text, shape: node.shape, color: { diamond: "yellow", ellipse: "green", cylinder: "blue" }[node.shape] || "white",
      frame: frame.id, z: z + index + 1,
  })]));
  const connectors = edges.map((edge, index) => {
    const { bends, sides, textAt } = routes.get(edge.id);
    const connector = createObject("connector", {
      fromId: shapes.get(edge.from).id, toId: shapes.get(edge.to).id, fromSide: sides[0], toSide: sides[1], style: "elbow",
      fromEnd: edge.arrow.startsWith("<") ? "arrow" : "none", toEnd: ["--", "---"].includes(edge.arrow) ? "none" : "arrow",
        z: z + sized.length + index + 1,
    });
    if (edge.label) {
      connector.text = edge.label;
      connector.textAt = textAt;
    }
    if (bends) {
      connector.bends = bends.map((value, position) => value + (position % 2 ? y : x) + PADDING);
    }
    return connector;
  });
  const names = Object.fromEntries([...shapes.values()].map(shape => [shape.text, shape.id]));
  return { frame, names, connectors, objects: [frame, ...shapes.values(), ...connectors] };
}

// A frame with notes in a grid, ready to be added at x, y.
export function buildNotes({ title, notes, color = "yellow", x = 0, y = 0, z = 0, columns = 0, size = BOARD_RULES.noteSize }) {
  const across = columns || Math.min(6, notes.length, Math.ceil(Math.sqrt(notes.length * 1.4))) || 1;
  const rows = Math.max(1, Math.ceil(notes.length / across));
  const frame = createObject("frame", {
    x, y, z, text: title, width: PADDING * 2 + across * (size + GAP) - GAP, height: PADDING * 2 + rows * (size + GAP) - GAP,
  });
  const stickies = notes.map((note, index) => createObject("sticky", {
    text: typeof note === "string" ? note : note.text, color: note.color || color, width: size, height: size, frame: frame.id,
      z: z + index + 1,
    x: x + PADDING + (index % across) * (size + GAP), y: y + PADDING + Math.floor(index / across) * (size + GAP),
  }));
  return { frame, stickies, objects: [frame, ...stickies] };
}

export function frameAt(bounds, objects) {
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  let found = null;
  for (const object of objects.values()) {
    if (object.type === "frame" && centerX >= object.x && centerX <= object.x + object.width && centerY >= object.y
      && centerY <= object.y + object.height
      && (!found || object.width * object.height < found.width * found.height)) {
      found = object;
    }
  }
  return found;
}

