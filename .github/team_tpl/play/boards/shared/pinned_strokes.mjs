// A drawing over a sticky, a shape or a picture belongs to it: goes with it, grows with it, leaves with it. The stroke keeps the number of
// the thing in `pinnedTo`. And a part of a stroke rubbed out. Used by the page and the service.
import { boundsOf, holdsPoint, simplifyStroke, strokePoints, turnPoint } from "./geometry.mjs";
import { changeFor, createObject, isContainer, isSolid } from "./objects.mjs";

const SHARE_ON = 0.8;
const PLACES = ["x", "y", "width", "height"];
const LEFT_OUT = ["id", "type", "x", "y", "width", "height", "points", "pressure", "angle", "author", "authorName", "created"];

const mayCarry = object => isSolid(object) && !isContainer(object)
  && !["pen", "frame", "comment", "divider", "slide", "deck", "prototype"].includes(object.type);

// The topmost thing under most of the stroke.
export function hostOf(stroke, objects) {
  const points = strokePoints(stroke);
  let host = null;
  for (const object of objects.values()) {
    if (mayCarry(object) && (object.z || 0) <= (stroke.z || 0) && (!host || (object.z || 0) > (host.z || 0))) {
      const bounds = boundsOf(object);
      const inside = points.filter(point => holdsPoint(bounds, ...turnPoint(object, ...point, true))).length;
      host = inside >= points.length * SHARE_ON ? object : host;
    }
  }
  return host;
}

// After a move: a stroke that was dragged off its thing is free, one put on a thing belongs to it.
export function pinChanges(ids, objects) {
  return ids.map(id => objects.get(id)).filter(object => object?.type === "pen").flatMap(stroke => {
    const wanted = hostOf(stroke, objects)?.id ?? null;
    return wanted === (stroke.pinnedTo ?? null) ? [] : [{ id: stroke.id, set: { pinnedTo: wanted } }];
  });
}

// More changes of the same step: the thing was stretched or removed, its drawings follow. Moves carry them already (layout.mjs).
export function followHost(changes, objects) {
  const hosts = new Map(changes.filter(({ id, set }) => objects.has(id) && (set.deleted || PLACES.some(field => field in set)))
    .map(({ id, set }) => [id, set]));
  if (!hosts.size) {
    return [];
  }
  const changed = new Set(changes.map(({ id }) => id));
  const more = [];
  for (const stroke of objects.values()) {
    const set = stroke.type === "pen" && !changed.has(stroke.id) && hosts.get(stroke.pinnedTo);
    if (!set) {
      continue;
    }
    if (set.deleted) {
      more.push({ id: stroke.id, set: { deleted: true } });
      continue;
    }
    const before = boundsOf(objects.get(stroke.pinnedTo));
    const after = { ...before, ...Object.fromEntries(PLACES.filter(field => field in set).map(field => [field, set[field]])) };
    const [across, down] = [after.width / before.width, after.height / before.height];
    more.push({ id: stroke.id, set: { x: Math.round(after.x + (stroke.x - before.x) * across),
      y: Math.round(after.y + (stroke.y - before.y) * down),
      width: Math.max(1, Math.round(stroke.width * across)), height: Math.max(1, Math.round(stroke.height * down)) } });
  }
  return more;
}

// ---------------------------------------------------------------- a part of a stroke

function dense(points, pressures, step) {
  const all = [];
  points.forEach((point, index) => {
    const next = points[index + 1];
    all.push([...point, pressures?.[index]]);
    if (!next) {
      return;
    }
    const count = Math.min(200, Math.floor(Math.hypot(next[0] - point[0], next[1] - point[1]) / step));
    for (let i = 1; i <= count; i++) {
      const share = i / (count + 1);
      all.push([point[0] + (next[0] - point[0]) * share, point[1] + (next[1] - point[1]) * share,
        pressures ? pressures[index] + ((pressures[index + 1] ?? pressures[index]) - pressures[index]) * share : undefined]);
    }
  });
  return all;
}

// What stays of the stroke when circles of this radius have gone over it at these places: pieces, each an array of points on the board
// [x, y, pressure]. null = the stroke was not touched.
export function cutStroke(stroke, places, radius) {
  const reach = radius + (stroke.lineWidth || 4) / 2;
  const points = strokePoints(stroke).map(point => turnPoint(stroke, ...point));
  const pieces = [[]];
  let isTouched = false;
  for (const point of dense(points, stroke.pressure, Math.max(1, radius / 3))) {
    if (places.some(([left, top]) => Math.hypot(point[0] - left, point[1] - top) <= reach)) {
      isTouched = true;
      pieces.at(-1).length && pieces.push([]);
    } else {
      pieces.at(-1).push(point);
    }
  }
  return isTouched ? pieces.filter(piece => piece.length > 1) : null;
}

// The changes: the first piece stays the same object, the others are new, everything else about them is as it was.
export function cutChanges(stroke, pieces) {
  if (!pieces.length) {
    return [{ id: stroke.id, set: { deleted: true } }];
  }
  const look = Object.fromEntries(Object.entries(stroke).filter(([field]) => !LEFT_OUT.includes(field) && !field.startsWith("votes.")
    && !field.startsWith("react.")));
  return pieces.map((piece, index) => {
    const kept = simplifyStroke(piece, 0.5);
    const left = Math.min(...kept.map(point => point[0]));
    const top = Math.min(...kept.map(point => point[1]));
    const fields = { x: Math.round(left), y: Math.round(top),
      width: Math.max(1, Math.round(Math.max(...kept.map(point => point[0])) - left)),
      height: Math.max(1, Math.round(Math.max(...kept.map(point => point[1])) - top)),
      points: kept.flatMap(point => [Math.round(point[0] - left), Math.round(point[1] - top)]),
      ...(stroke.pressure ? { pressure: kept.map(point => Math.round(point[2])) } : {}) };
    return index ? changeFor(createObject("pen", { ...look, ...fields })) : { id: stroke.id, set: { ...fields, angle: null } };
  });
}
