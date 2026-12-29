// Automatic places: nobody who adds things through an operation has to count pixels. Everything here returns places that do not overlap.
import { BOARD_RULES, createObject, isContainer, isSolid, TRAITS } from "./objects.mjs";
import { boundsOf, touches, uniteBounds } from "./geometry.mjs";
import { layerNodes } from "./diagram.mjs";

const { gap: GAP, framePadding: PADDING } = BOARD_RULES;
const TITLE_ROOM = 60;
const BUNDLED = ["sticky", "shape", "text", "picture", "sticker", "card", "link", "wiki"];   // what a bundle keeps (bundles.mjs)
const BLOCK_GAP = 100;
const WIDEST_BOARD = 5200;

// ---------------------------------------------------------------- moving things together

// A frame and lanes carry what lies on them, lanes in a frame too; a group goes as one.
export function carriedWith(ids, objects) {
  const carried = new Set(ids);
  const groups = new Set([...ids].map(id => objects.get(id)).filter(object => object && object.group).map(object => object.group));
  for (const object of objects.values()) {
    if (groups.has(object.group)) {
      carried.add(object.id);
    }
  }
  // A deck carries its slides, a slide its things, a grid on it its own.
  for (let known = -1; known < carried.size;) {
    known = carried.size;
    for (const object of objects.values()) {
      if ((object.frame && carried.has(object.frame)) || (object.pinnedTo && carried.has(object.pinnedTo))) {
        carried.add(object.id);
      }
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

// A widget grew (a new row, a longer text): what stood beside it moves away, and its frame grows when it has to. For operations in words:
// their caller does not see that things began to cover each other. A person at the page sees it and moves things as they like.
export function growWidget(object, size, objects) {
  const next = { ...boundsOf(object), ...size };
  const changes = [];
  const places = new Map(objects);
  const take = more => more.forEach(change => {
    places.set(change.id, { ...places.get(change.id), ...change.set });
    changes.push(change);
  });
  const frame = object.frame && objects.get(object.frame);
  for (const [axis, side] of [["x", "width"], ["y", "height"]]) {
    const oldEdge = object[axis] + object[side];
    const growth = next[axis] + next[side] - oldEdge;
    const peers = frame ? solidIn(places, frame.id).map(peer => ({ id: peer.id, bounds: boundsOf(peer) })) : topBlocks(places);
    const others = peers.filter(peer => peer.id !== object.id);
    if (growth > 0 && others.some(peer => touches(peer.bounds, next) && !touches(peer.bounds, boundsOf(object)))) {
      const beyond = others.filter(peer => peer.bounds[axis] >= oldEdge).map(peer => peer.id);
      take(shiftChanges(carriedWith(beyond, places), axis === "x" ? growth : 0, axis === "y" ? growth : 0, places));
    }
  }
  take([{ id: object.id, set: next }]);
  if (frame) {
    const inside = uniteBounds(solidIn(places, frame.id).map(boundsOf));
    take(resizeFrame(places.get(frame.id), Math.max(frame.width, inside.x + inside.width - frame.x + PADDING),
      Math.max(frame.height, inside.y + inside.height - frame.y + PADDING), places));
  }
  const merged = new Map();
  changes.forEach(({ id, set }) => merged.set(id, { ...merged.get(id), ...set }));
  return [...merged].map(([id, set]) => ({ id, set }));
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
  for (const { id, bounds } of placed.filter(entry => isContainer(objects.get(entry.id)))) {
    const lanes = objects.get(id);
    const onLanes = [...objects.values()].filter(object => object.frame === id).map(object => object.id);
    changes.push(...shiftChanges(onLanes, Math.round(frame.x + PADDING + bounds.x) - lanes.x,
      Math.round(frame.y + PADDING + bounds.y) - lanes.y, objects));
  }
  changes.push(...placed.map(({ id, bounds }) => ({ id,
    set: { x: Math.round(frame.x + PADDING + bounds.x), y: Math.round(frame.y + PADDING + bounds.y) } })));
  const { width, height } = extent || { width: all.x + all.width, height: all.y + all.height };
  return [...changes, ...resizeFrame(frame, width + PADDING * 2, height + PADDING * 2, objects)];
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

// The smallest frame or lanes under the middle of these bounds. Lanes themselves lie only on a frame, a scheme also in a larger scheme.
export function frameAt(bounds, objects, { type = "" } = {}) {
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  let found = null;
  const mayHold = object => isContainer(object) && (object.type !== "bundle" || BUNDLED.includes(type)) && (type !== object.type
    || (TRAITS.nested.includes(type) && object.width * object.height > bounds.width * bounds.height));
  for (const object of objects.values()) {
    if ((object.type === "frame" || mayHold(object)) && centerX >= object.x && centerX <= object.x
      + object.width && centerY >= object.y
      && centerY <= object.y + object.height
      && (!found || object.width * object.height < found.width * found.height)) {
      found = object;
    }
  }
  return found;
}

