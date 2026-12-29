// Studio Boards geometry: bounds, connector routes, hit tests, snapping, alignment. No browser, no server.
import { SIDES, TRAITS } from "./objects.mjs";
import { rowBounds } from "./widget_entity.mjs";

const STUB = 28;
const CURVE_SAMPLES = 24;
const DIRECTION = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };

export function boundsOf(object) {
  if (object.inDoc || TRAITS.placeless.includes(object.type)) {
    return null;
  }
  return { x: object.x || 0, y: object.y || 0, width: object.width || 1, height: object.height || 1 };
}

export function centerOf(bounds) {
  return [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2];
}

// Turns a point around the middle of an object by its angle; back = the other way, from the board into the object.
export function turnPoint(object, x, y, back = false) {
  if (!object.angle) {
    return [x, y];
  }
  const [middleX, middleY] = centerOf(boundsOf(object));
  const angle = object.angle * Math.PI / 180 * (back ? -1 : 1);
  const [alongX, alongY] = [x - middleX, y - middleY];
  return [middleX + alongX * Math.cos(angle) - alongY * Math.sin(angle), middleY + alongX * Math.sin(angle) + alongY * Math.cos(angle)];
}

// The straight box around a turned object.
export function turnedBounds(object) {
  const bounds = boundsOf(object);
  if (!object.angle) {
    return bounds;
  }
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([shareX, shareY]) =>
    turnPoint(object, bounds.x + bounds.width * shareX, bounds.y + bounds.height * shareY));
  return uniteBounds(corners.map(corner => ({ x: corner[0], y: corner[1], width: 0, height: 0 })));
}

export function uniteBounds(given) {
  const list = given.filter(Boolean);
  if (!list.length) {
    return null;
  }
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const bounds of list) {
    left = Math.min(left, bounds.x);
    top = Math.min(top, bounds.y);
    right = Math.max(right, bounds.x + bounds.width);
    bottom = Math.max(bottom, bounds.y + bounds.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function growBounds(bounds, by) {
  return { x: bounds.x - by, y: bounds.y - by, width: bounds.width + by * 2, height: bounds.height + by * 2 };
}

export function touches(first, second, gap = 0) {
  return first.x < second.x + second.width + gap && second.x < first.x + first.width + gap
    && first.y < second.y + second.height + gap && second.y < first.y + first.height + gap;
}

export function holds(outer, inner) {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width
    && inner.y + inner.height <= outer.y + outer.height;
}

export function holdsPoint(bounds, x, y) {
  return x >= bounds.x && y >= bounds.y && x <= bounds.x + bounds.width && y <= bounds.y + bounds.height;
}

export function sidePoint(bounds, side) {
  const [centerX, centerY] = centerOf(bounds);
  const [directionX, directionY] = DIRECTION[side];
  return [centerX + directionX * bounds.width / 2, centerY + directionY * bounds.height / 2];
}

function sideToward(bounds, [x, y]) {
  const [centerX, centerY] = centerOf(bounds);
  const horizontal = (x - centerX) / bounds.width;
  const vertical = (y - centerY) / bounds.height;
  if (Math.abs(horizontal) > Math.abs(vertical)) {
    return horizontal > 0 ? "right" : "left";
  }
  return vertical > 0 ? "bottom" : "top";
}

export function nearestSide(bounds, x, y) {
  const distance = side => {
    const [sideX, sideY] = sidePoint(bounds, side);
    return Math.hypot(sideX - x, sideY - y);
  };
  return [...SIDES].sort((first, second) => distance(first) - distance(second))[0];
}

function endOf(connector, end, objects) {
  const holder = connector[`${end}Id`] && objects.get(connector[`${end}Id`]);
  if (holder) {
    // A line to one row of a table of a base goes out of the row, to the left or to the right.
    const row = connector[`${end}Part`] && holder.type === "entity" ? rowBounds(holder, connector[`${end}Part`]) : null;
    return { bounds: row || turnedBounds(holder), side: connector[`${end}Side`], isRow: !!row, isMiddle: !!connector[`${end}Middle`]
      && (connector.style || "elbow") !== "elbow" };
  }
  if (Number.isFinite(connector[`${end}X`]) && Number.isFinite(connector[`${end}Y`])) {
    return { point: [connector[`${end}X`], connector[`${end}Y`]] };
  }
  return null;
}

// The line looks at the middle of an object and stops where it meets its edge.
function towardMiddle(bounds, towards) {
  const [middleX, middleY] = centerOf(bounds);
  const [alongX, alongY] = [towards[0] - middleX, towards[1] - middleY];
  const share = Math.min(1, Math.min(bounds.width / 2 / (Math.abs(alongX) || 0.001), bounds.height / 2 / (Math.abs(alongY) || 0.001)));
  const length = Math.hypot(alongX, alongY) || 1;
  return { point: [middleX + alongX * share, middleY + alongY * share], direction: [alongX / length, alongY / length], bounds };
}

function settleEnd(end, towards) {
  if (end.point) {
    const [x, y] = end.point;
    const horizontal = Math.abs(towards[0] - x) > Math.abs(towards[1] - y);
    const direction = horizontal ? [Math.sign(towards[0] - x) || 1, 0] : [0, Math.sign(towards[1] - y) || 1];
    return { point: end.point, direction };
  }
  if (end.isMiddle) {
    return towardMiddle(end.bounds, towards);
  }
  const side = end.isRow ? (towards[0] < centerOf(end.bounds)[0] ? "left" : "right") : end.side || sideToward(end.bounds, towards);
  return { point: sidePoint(end.bounds, side), direction: DIRECTION[side], bounds: end.bounds };
}

const pathLength = points => points.slice(1).reduce((sum, [x, y], index) => sum + Math.hypot(x - points[index][0], y - points[index][1]),
  0);

function segmentCrosses([startX, startY], [endX, endY], bounds) {
  const inner = growBounds(bounds, -1);
  return Math.min(startX, endX) < inner.x + inner.width && Math.max(startX, endX) > inner.x
    && Math.min(startY, endY) < inner.y + inner.height && Math.max(startY, endY) > inner.y;
}

// The cheapest of the simple right-angled ways between two short straight ends: short, few turns, never through its own objects.
function elbowPoints(start, end) {
  const from = [start.point[0] + start.direction[0] * STUB, start.point[1] + start.direction[1] * STUB];
  const to = [end.point[0] + end.direction[0] * STUB, end.point[1] + end.direction[1] * STUB];
  const middleX = (from[0] + to[0]) / 2;
  const middleY = (from[1] + to[1]) / 2;
  const obstacles = [start.bounds, end.bounds].filter(Boolean);
  const around = uniteBounds([...obstacles, { x: from[0], y: from[1], width: 0, height: 0 }, { x: to[0], y: to[1], width: 0, height: 0 }]);
  const columns = [middleX, around.x - STUB, around.x + around.width + STUB];
  const rows = [middleY, around.y - STUB, around.y + around.height + STUB];
  const ways = [[], [[to[0], from[1]]], [[from[0], to[1]]],
    ...columns.map(column => [[column, from[1]], [column, to[1]]]), ...rows.map(row => [[from[0], row], [to[0], row]])];
  let best = null;
  for (const way of ways) {
    const points = straighten([start.point, from, ...way, to, end.point]);
    const diagonal = points.slice(1).some(([x, y], index) => Math.abs(x - points[index][0]) > 0.5 && Math.abs(y - points[index][1]) > 0.5);
    if (diagonal) {
      continue;
    }
    const crossings = points.slice(1)
      .filter((point, index) => obstacles.some(bounds => segmentCrosses(points[index], point, bounds))).length;
    const cost = pathLength(points) + points.length * 30 + crossings * 5000;
    if (!best || cost < best.cost) {
      best = { cost, points };
    }
  }
  return best ? best.points : [start.point, end.point];
}

function straighten(points) {
  const kept = [];
  for (const point of points) {
    const previous = kept[kept.length - 1];
    if (previous && Math.abs(previous[0] - point[0]) < 0.5 && Math.abs(previous[1] - point[1]) < 0.5) {
      continue;
    }
    const before = kept[kept.length - 2];
    const sameColumn = before && Math.abs(before[0] - previous[0]) < 0.5 && Math.abs(previous[0] - point[0]) < 0.5;
    const sameRow = before && Math.abs(before[1] - previous[1]) < 0.5 && Math.abs(previous[1] - point[1]) < 0.5;
    if (sameColumn || sameRow) {
      kept.pop();
    }
    kept.push(point);
  }
  return kept;
}

const show = value => Math.round(value * 10) / 10;

export function roundedPath(points, radius) {
  const parts = [`M${show(points[0][0])} ${show(points[0][1])}`];
  for (let i = 1; i < points.length - 1; i++) {
    const [previous, corner, next] = [points[i - 1], points[i], points[i + 1]];
    const before = Math.hypot(corner[0] - previous[0], corner[1] - previous[1]) || 1;
    const after = Math.hypot(next[0] - corner[0], next[1] - corner[1]) || 1;
    const cut = Math.min(radius, before / 2, after / 2);
    const enter = [corner[0] + (previous[0] - corner[0]) * cut / before, corner[1] + (previous[1] - corner[1]) * cut / before];
    const leave = [corner[0] + (next[0] - corner[0]) * cut / after, corner[1] + (next[1] - corner[1]) * cut / after];
    parts.push(`L${show(enter[0])} ${show(enter[1])}Q${show(corner[0])} ${show(corner[1])} ${show(leave[0])} ${show(leave[1])}`);
  }
  const last = points[points.length - 1];
  parts.push(`L${show(last[0])} ${show(last[1])}`);
  return parts.join("");
}

function curveRoute(start, end) {
  const distance = Math.hypot(end.point[0] - start.point[0], end.point[1] - start.point[1]);
  const pull = Math.min(220, Math.max(30, distance / 2));
  const first = [start.point[0] + start.direction[0] * pull, start.point[1] + start.direction[1] * pull];
  const second = [end.point[0] + end.direction[0] * pull, end.point[1] + end.direction[1] * pull];
  const points = [];
  for (let i = 0; i <= CURVE_SAMPLES; i++) {
    const progress = i / CURVE_SAMPLES;
    const rest = 1 - progress;
    const weights = [rest ** 3, 3 * rest * rest * progress, 3 * rest * progress * progress, progress ** 3];
    const mix = axis => weights[0] * start.point[axis] + weights[1] * first[axis] + weights[2] * second[axis]
      + weights[3] * end.point[axis];
    points.push([mix(0), mix(1)]);
  }
  const path = `M${show(start.point[0])} ${show(start.point[1])}C${show(first[0])} ${show(first[1])} ${show(second[0])} ${show(second[1])} `
    + `${show(end.point[0])} ${show(end.point[1])}`;
  return { points, path };
}

export function pointAlong(points, share = 0.5) {
  let left = pathLength(points) * share;
  for (let i = 1; i < points.length; i++) {
    const step = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    if (step >= left && step > 0) {
      const progress = left / step;
      return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * progress,
        points[i - 1][1] + (points[i][1] - points[i - 1][1]) * progress];
    }
    left -= step;
  }
  return points[points.length - 1];
}

// objects: Map id -> object that is on the board now. Returns null when an end has nowhere to be.
export function routeConnector(connector, objects) {
  const from = endOf(connector, "from", objects);
  const to = endOf(connector, "to", objects);
  if (!from || !to) {
    return null;
  }
  const bends = [];
  for (let i = 0; i + 1 < (connector.bends || []).length; i += 2) {
    bends.push([connector.bends[i], connector.bends[i + 1]]);
  }
  const middle = end => end.point || centerOf(end.bounds);
  const start = settleEnd(from, bends[0] || middle(to));
  const end = settleEnd(to, bends[bends.length - 1] || middle(from));
  if (bends.length) {
    const points = [start.point, ...bends, end.point];
    return { points, path: roundedPath(points, { straight: 0, elbow: 12, curve: 60 }[connector.style || "elbow"]), start, end };
  }
  if (connector.style === "curve") {
    return { ...curveRoute(start, end), start, end };
  }
  const points = connector.style === "straight" ? [start.point, end.point] : elbowPoints(start, end);
  return { points, path: roundedPath(points, 12), start, end };
}

export function distanceToPath(points, x, y) {
  let nearest = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [startX, startY] = points[i - 1];
    const alongX = points[i][0] - startX;
    const alongY = points[i][1] - startY;
    const squared = alongX * alongX + alongY * alongY;
    const progress = squared ? Math.min(1, Math.max(0, ((x - startX) * alongX + (y - startY) * alongY) / squared)) : 0;
    nearest = Math.min(nearest, Math.hypot(startX + alongX * progress - x, startY + alongY * progress - y));
  }
  return points.length === 1 ? Math.hypot(points[0][0] - x, points[0][1] - y) : nearest;
}

// Pen points are kept relative to x, y in the size the stroke had at birth; resizing the object scales them.
export function strokePoints(object) {
  const pairs = [];
  let right = 1;
  let bottom = 1;
  for (let i = 0; i + 1 < (object.points || []).length; i += 2) {
    right = Math.max(right, object.points[i]);
    bottom = Math.max(bottom, object.points[i + 1]);
    pairs.push([object.points[i], object.points[i + 1]]);
  }
  const scaleX = right > 1 ? object.width / right : 1;
  const scaleY = bottom > 1 ? object.height / bottom : 1;
  return pairs.map(point => [object.x + point[0] * scaleX, object.y + point[1] * scaleY]);
}

export function simplifyStroke(points, tolerance) {
  if (points.length < 3) {
    return points;
  }
  const first = points[0];
  const last = points[points.length - 1];
  let farthest = 0;
  let farthestDistance = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const distance = distanceToPath([first, last], points[i][0], points[i][1]);
    if (distance > farthestDistance) {
      farthest = i;
      farthestDistance = distance;
    }
  }
  if (farthestDistance <= tolerance) {
    return [first, last];
  }
  return [...simplifyStroke(points.slice(0, farthest + 1), tolerance).slice(0, -1), ...simplifyStroke(points.slice(farthest), tolerance)];
}

export function hits(object, x, y, tolerance, objects) {
  if (object.type === "connector") {
    const route = routeConnector(object, objects);
    return !!route && distanceToPath(route.points, x, y) <= tolerance + (object.lineWidth || 3) / 2;
  }
  const [ownX, ownY] = turnPoint(object, x, y, true);
  if (object.type === "pen") {
    return distanceToPath(strokePoints(object), ownX, ownY) <= tolerance + (object.lineWidth || 4) / 2;
  }
  return holdsPoint(object.type === "comment" ? growBounds(boundsOf(object), tolerance / 2) : boundsOf(object), ownX, ownY);
}

// Lines through the edges and centres of the others; returns the correction and the guides to draw.
export function snapBounds(moving, others, tolerance) {
  const lines = (bounds, axis, size) => [bounds[axis], bounds[axis] + bounds[size] / 2, bounds[axis] + bounds[size]];
  function best(axis, size) {
    let found = null;
    for (const other of others) {
      for (const target of lines(other, axis, size)) {
        for (const own of lines(moving, axis, size)) {
          const shift = target - own;
          if (Math.abs(shift) <= tolerance && (!found || Math.abs(shift) < Math.abs(found.shift))) {
            found = { shift, at: target, other };
          }
        }
      }
    }
    return found;
  }
  const horizontal = best("x", "width");
  const vertical = best("y", "height");
  const guides = [];
  const settled = { ...moving, x: moving.x + (horizontal ? horizontal.shift : 0), y: moving.y + (vertical ? vertical.shift : 0) };
  if (horizontal) {
    const span = uniteBounds([settled, horizontal.other]);
    guides.push([horizontal.at, span.y, horizontal.at, span.y + span.height]);
  }
  if (vertical) {
    const span = uniteBounds([settled, vertical.other]);
    guides.push([span.x, vertical.at, span.x + span.width, vertical.at]);
  }
  return { shiftX: horizontal ? horizontal.shift : 0, shiftY: vertical ? vertical.shift : 0, guides };
}

// how: left | center | right | top | middle | bottom. Returns { id: { x } or { y } }.
export function alignObjects(objects, how) {
  const all = uniteBounds(objects.map(boundsOf));
  const place = {
    left: () => ({ x: all.x }),
    center: object => ({ x: all.x + (all.width - object.width) / 2 }),
    right: object => ({ x: all.x + all.width - object.width }),
    top: () => ({ y: all.y }),
    middle: object => ({ y: all.y + (all.height - object.height) / 2 }),
    bottom: object => ({ y: all.y + all.height - object.height }),
  }[how];
  return Object.fromEntries(objects.map(object => [object.id, place(object)]));
}

// Equal gaps between neighbours; the first and the last stay where they are.
export function distributeObjects(objects, axis) {
  const size = axis === "x" ? "width" : "height";
  const sorted = [...objects].sort((first, second) => first[axis] - second[axis]);
  const all = uniteBounds(objects.map(boundsOf));
  const gap = (all[size] - sorted.reduce((sum, object) => sum + object[size], 0)) / (sorted.length - 1);
  let next = all[axis];
  const placed = {};
  for (const object of sorted) {
    placed[object.id] = { [axis]: next };
    next += object[size] + gap;
  }
  return placed;
}

// When objects leave the board, their connectors keep the last place of the end, so the line does not vanish.
export function looseEnds(removedIds, objects) {
  const removed = new Set(removedIds);
  const changes = [];
  for (const connector of objects.values()) {
    if (connector.type !== "connector" || removed.has(connector.id) || !(removed.has(connector.fromId) || removed.has(connector.toId))) {
      continue;
    }
    const route = routeConnector(connector, objects);
    if (!route) {
      continue;
    }
    const set = {};
    for (const end of ["from", "to"]) {
      if (removed.has(connector[`${end}Id`])) {
        const [x, y] = end === "from" ? route.start.point : route.end.point;
        set[`${end}X`] = Math.round(x);
        set[`${end}Y`] = Math.round(y);
      }
    }
    changes.push({ id: connector.id, set });
  }
  return changes;
}
