// A rough stroke of the pen becomes a clean thing: a line, an arrow, a rectangle, an ellipse, a diamond, a triangle. No browser, no server.
import { distanceToPath, simplifyStroke } from "./geometry.mjs";

const SMALLEST = 24;
const CLOSED_SHARE = 0.22;
const STRAIGHT_SHARE = 0.07;
const WORST_FIT = 0.075;
const HEAD_SHARE = 0.4;
const RING_POINTS = 40;

const lengthOf = points => points.reduce((sum, point, index) => (index
  ? sum + Math.hypot(point[0] - points[index - 1][0], point[1] - points[index - 1][1]) : 0), 0);

function outlines({ x, y, width, height }) {
  const [right, bottom, middleX, middleY] = [x + width, y + height, x + width / 2, y + height / 2];
  const ring = Array.from({ length: RING_POINTS + 1 }, (_, index) => {
    const angle = index / RING_POINTS * Math.PI * 2;
    return [middleX + Math.cos(angle) * width / 2, middleY + Math.sin(angle) * height / 2];
  });
  return {
    rectangle: [[x, y], [right, y], [right, bottom], [x, bottom], [x, y]], ellipse: ring,
    diamond: [[middleX, y], [right, middleY], [middleX, bottom], [x, middleY], [middleX, y]],
    triangle: [[middleX, y], [right, bottom], [x, bottom], [middleX, y]],
  };
}

// How far the stroke lies from an outline and the outline from the stroke: a triangle drawn inside a rectangle must not pass for one.
function misfit(points, outline, size) {
  const there = points.reduce((sum, point) => sum + distanceToPath(outline, ...point), 0) / points.length;
  const corners = outline.length > RING_POINTS ? outline.filter((_, index) => index % 4 === 0) : outline;
  const back = corners.reduce((sum, corner) => sum + distanceToPath(points, ...corner), 0) / corners.length;
  return (there + back) / 2 / size;
}

// A straight way with a small hook at its end is an arrow: the far point is the tip, what follows it is the head.
function findArrow(points, length) {
  const [start] = points;
  const far = points.reduce((best, point, index) => {
    const distance = Math.hypot(point[0] - start[0], point[1] - start[1]);
    return distance > best.distance ? { distance, index } : best;
  }, { distance: 0, index: 0 });
  const shaft = points.slice(0, far.index + 1);
  const head = points.slice(far.index);
  const tip = points[far.index];
  const isShaftStraight = Math.max(...shaft.map(point => distanceToPath([start, tip], ...point))) < far.distance * STRAIGHT_SHARE * 1.4;
  const headLength = lengthOf(head);
  const reach = Math.max(...head.map(point => Math.hypot(point[0] - tip[0], point[1] - tip[1])));
  const isHead = headLength > far.distance * 0.1 && reach < far.distance * HEAD_SHARE && headLength < length * 0.6;
  return isShaftStraight && isHead ? { kind: "arrow", from: start, to: tip } : null;
}

// Returns { kind: "line" | "arrow", from, to } or { kind: "shape", shape, x, y, width, height }, or null when it is just a drawing.
export function recognise(stroke) {
  const points = simplifyStroke(stroke, 1.5);
  const length = lengthOf(points);
  if (points.length < 2 || length < SMALLEST) {
    return null;
  }
  const [start, end] = [points[0], points[points.length - 1]];
  const gap = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const worst = Math.max(...points.map(point => distanceToPath([start, end], ...point)));
  if (gap > 0 && worst < gap * STRAIGHT_SHARE) {
    return { kind: "line", from: start, to: end };
  }
  const left = Math.min(...points.map(point => point[0]));
  const top = Math.min(...points.map(point => point[1]));
  const bounds = { x: left, y: top, width: Math.max(...points.map(point => point[0])) - left,
    height: Math.max(...points.map(point => point[1])) - top };
  if (gap > length * CLOSED_SHARE) {
    return findArrow(points, length);
  }
  if (Math.min(bounds.width, bounds.height) < SMALLEST) {
    return null;
  }
  const dense = points.flatMap((point, index) => {
    const next = points[index + 1] || start;
    return [0, 0.25, 0.5, 0.75].map(part => [point[0] + (next[0] - point[0]) * part, point[1] + (next[1] - point[1]) * part]);
  });
  const closed = [...points, start];
  const size = Math.sqrt(bounds.width * bounds.height);
  const [best] = Object.entries(outlines(bounds)).map(([shape, outline]) => {
    const back = misfit(dense, outline, size);
    return { shape, worth: back + distanceToPath(closed, ...outline[0]) / size * 0.1 };
  }).sort((first, second) => first.worth - second.worth);
  return best.worth < WORST_FIT ? { kind: "shape", shape: best.shape, ...bounds } : findArrow(points, length);
}
