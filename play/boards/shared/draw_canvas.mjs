// How the block "canvas" is drawn: dividers, words along a line, rounded corners.
import { borderOf, fillColor, lettersOn, strongColor } from "./colors.mjs";
import { FONT_FAMILY, LINE_HEIGHT, measureText, wrapClamped } from "./text.mjs";
import { circle, roundedBox } from "./shapes.mjs";
import { signParts } from "./signs.mjs";

const WAVE = 24;
const ROUNDED = ["rectangle", "rounded"];

export { FONT_FAMILY };

function wave(x, y, width, height, isSharp) {
  const steps = Math.max(2, Math.round(width / WAVE));
  const step = width / steps;
  const parts = [`M${x} ${y}`];
  for (let i = 0; i < steps; i++) {
    const side = i % 2 ? 1 : -1;
    const [middle, end] = [x + step * (i + 0.5), x + step * (i + 1)];
    parts.push(isSharp ? `L${middle} ${y + side * height}L${end} ${y}` : `Q${middle} ${y + side * height * 2} ${end} ${y}`);
  }
  return parts.join("");
}

function drawDivider(object, { theme }) {
  const { x, width, divider: kind = "line", lineWidth = 3 } = object;
  const y = object.y + object.height / 2;
  const color = strongColor(object.color, theme);
  const line = { stroke: color, strokeWidth: lineWidth, round: true };
  const straight = `M${x} ${y}h${width}`;
  const high = Math.min(object.height / 2, 14);
  return {
    dash: () => [{ path: straight, ...line, dash: "dash", round: false }],
    dot: () => [{ path: straight, ...line, dash: "dot" }],
    double: () => [{ path: `M${x} ${y - lineWidth * 1.5}h${width}M${x} ${y + lineWidth * 1.5}h${width}`, ...line }],
    thick: () => [{ path: roundedBox(x, y - lineWidth * 1.5, width, lineWidth * 3, lineWidth * 1.5), fill: color }],
    wave: () => [{ path: wave(x, y, width, high / 2, false), ...line }],
    zigzag: () => [{ path: wave(x, y, width, high, true), ...line }],
    ends: () => [{ path: straight, ...line }, { path: `${circle(x, y, lineWidth * 2)}${circle(x + width, y, lineWidth * 2)}`, fill: color }],
    star: () => [{ path: `M${x} ${y}h${width / 2 - 22}M${x + width / 2 + 22} ${y}h${width / 2 - 22}`, ...line },
      { path: `M${x + width / 2} ${y - 9}l9 9l-9 9l-9-9z`, fill: color }],
    fade: () => [0.2, 0.5, 1, 0.5, 0.2].map((opacity, index) => ({ path: `M${x + width * index / 5} ${y}h${width / 5}`, ...line, round: false,
      opacity })),
  }[kind]?.() || [{ path: straight, ...line }];
}

// The outline of a plain box with corners of the wished size; null = the shape keeps its own outline.
export function cornersOf(object) {
  return object.radius === undefined || !ROUNDED.includes(object.shape || "rectangle") ? null
    : roundedBox(object.x, object.y, object.width, object.height, Math.min(object.radius, object.width / 2, object.height / 2));
}

// Words that follow the line: turned the way the line goes there, never upside down.
export function wordsAlong(text, points, share, { size, color, bold }) {
  const lengths = points.slice(1).map((point, index) => Math.hypot(point[0] - points[index][0], point[1] - points[index][1]));
  let left = lengths.reduce((sum, length) => sum + length, 0) * share;
  let index = 0;
  while (index < lengths.length - 1 && left > lengths[index]) {
    left -= lengths[index];
    index += 1;
  }
  const [from, to] = [points[index], points[index + 1]];
  const part = lengths[index] ? left / lengths[index] : 0;
  const [x, y] = [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part];
  let degrees = Math.atan2(to[1] - from[1], to[0] - from[0]) * 180 / Math.PI;
  degrees = degrees > 90 ? degrees - 180 : degrees <= -90 ? degrees + 180 : degrees;
  const words = text.replace(/\s*\n\s*/g, " ");
  return { degrees, x, y, width: measureText(words, size, bold), parts: [{ turn: [Math.round(degrees * 10) / 10, x, y],
    lines: [{ text: words, x: 0, y: -size * 0.45 }], size, bold, color, anchor: "middle" }] };
}

export const lineTextHeight = size => size * LINE_HEIGHT;

// The sign of a thing that leads somewhere: a round plate with an arrow on its upper right corner.
export const LEAD_SIZE = 26;
export const leadPlace = ({ x, y, width }) => [x + width - 4, y + 4];
export function leadSign(object, theme) {
  const [x, y] = leadPlace(object);
  return [{ path: circle(x, y, LEAD_SIZE / 2), fill: theme.card, stroke: theme.accent, strokeWidth: 2 },
    { path: `M${x - 5} ${y + 5}L${x + 5} ${y - 5}M${x - 3} ${y - 5}h8v8`, stroke: theme.accent, strokeWidth: 2.2, round: true }];
}

export const STACK_EDGE = 18;
const SHEETS = 3;

function drawBundle(object, { theme }) {
  const color = object.color ? strongColor(object.color, theme) : theme.muted;
  const { x, y, width, height } = object;
  const size = 20;
  return [{ path: roundedBox(x, y, width, height, 14), fill: theme.sheet, opacity: 0.75 },
    { path: roundedBox(x, y, width, height, 14), fill: color, opacity: 0.1 },
    { path: roundedBox(x, y, width, height, 14), stroke: color, strokeWidth: 2 },
    { lines: [{ text: wrapClamped((object.text || "").replace(/\n/g, " "), width - 40, size, 1, true)[0] || "", x: x + 20, y: y + 35 }], size, bold: true, color: theme.ink, anchor: "start" }];
}

// Clean sheets one over another. The top one is taken by the hand, the edges under it carry the stack.
function drawStack(object, { theme }) {
  const color = fillColor(object.color || "yellow");
  const { x, y, width } = object;
  const high = object.height - STACK_EDGE;
  const parts = [];
  for (let i = SHEETS; i >= 0; i--) {
    const down = i * STACK_EDGE / SHEETS;
    parts.push({ path: roundedBox(x + i * 3, y + down, width - i * 6, high, 4), fill: color, stroke: borderOf(color), strokeWidth: i ? 1 : 0.5 });
  }
  const letters = lettersOn(color);
  const [middleX, middleY] = [x + width / 2, y + high / 2];
  const arm = Math.min(width, high) * 0.13;
  return [...parts, { path: `M${middleX - arm} ${middleY}h${arm * 2}M${middleX} ${middleY - arm}v${arm * 2}`, stroke: letters,
    strokeWidth: Math.max(2, arm / 5), round: true, opacity: theme ? 0.45 : 0.4 }];
}

export const SYNCED = "synced:";

// What the page has read of the original stands there as one ready picture (synced_copies.mjs); until then, and in an SVG, only the name.
function drawSynced(object, { theme }) {
  const { x, y, width, height } = object;
  const picture = `${SYNCED}${object.id}`;
  const size = Math.min(20, height / 4);
  const line = wrapClamped(`Связанная копия: ${object.text || ""}`, Math.max(40, width - 32), size, 2, false);
  return [{ path: roundedBox(x, y, width, height, 6), fill: theme.card, stroke: theme.accent, strokeWidth: 1.5, dash: "dash" },
    { until: picture, lines: line.map((text, index) => ({ text, x: x + 16, y: y + 12 + size * (index * 1.35 + 1) })), size, color: theme.muted, anchor: "start" },
    { picture, x, y, width, height },
    { path: roundedBox(x, y, width, height, 6), stroke: theme.accent, strokeWidth: 1.5, dash: "dash" },
    { lines: [{ text: wrapClamped(object.text || "", Math.max(40, width), 16, 1, false)[0] || "", x, y: y - 8 }], size: 16, color: theme.accent, anchor: "start" }];
}

const drawSign = (object, { theme }) => signParts(object, strongColor(object.color || "gray", theme));

// Who made the picture, small, right under it: the licence asks for it.
export const creditParts = ({ credit, x, y, width, height }, theme) => (credit ? [{ lines: [{ text: wrapClamped(credit, Math.max(60, width), 11, 1)[0], x, y: y + height + 14 }],
  size: 11, color: theme.muted, anchor: "start" }] : []);

export const CANVAS_LOOKS = { types: { sign: { draw: drawSign }, synced: { draw: drawSynced }, divider: { draw: drawDivider }, bundle: { draw: drawBundle }, stack: { draw: drawStack } } };

const LOCK = [[0, 9, 18, 13], [4, 0, 10, 9]];
const STRIPE = 28;

function lockSign(x, y, size, color) {
  const scale = size / 22;
  const [[left, top, width, height], [arcLeft, , arcWidth, arcHeight]] = LOCK.map(part => part.map(value => value * scale));
  return [{ path: roundedBox(x + left, y + top, width, height, 3 * scale), fill: color },
    { path: `M${x + arcLeft} ${y + arcHeight}v${-arcHeight / 2}a${arcWidth / 2} ${arcWidth / 2} 0 0 1 ${arcWidth} 0v${arcHeight / 2}`,
      stroke: color, strokeWidth: 2.4 * scale }];
}

// A closed frame. Who may look inside sees a sign in its corner, the others a striped sheet with a lock and nothing of what lies there.
export function closedParts(object, theme) {
  const { x, y, width, height } = object;
  if (!object.isStub) {
    return lockSign(x + width - 34, y + 10, 24, theme.muted);
  }
  const stripes = [];
  const most = Math.min(400, Math.ceil((width + height) / STRIPE));
  for (let i = 1; i < most; i++) {
    const along = i * (width + height) / most;
    stripes.push(`M${x + Math.min(along, width)} ${y + Math.max(0, along - width)}L${x + Math.max(0, along - height)} ${y + Math.min(along, height)}`);
  }
  const size = Math.max(14, Math.min(width / 14, height / 6, 34));
  return [{ path: stripes.join(""), stroke: theme.sheetLine, strokeWidth: 1.5 },
    { path: roundedBox(x + width / 2 - size * 6, y + height / 2 - size * 2, size * 12, size * 4, size / 2), fill: theme.card,
      stroke: theme.sheetLine, strokeWidth: 1.5 },
    ...lockSign(x + width / 2 - size * 0.7, y + height / 2 - size * 1.5, size * 1.5, theme.muted),
    { lines: [{ text: "Содержимое закрыто", x: x + width / 2, y: y + height / 2 + size * 1.25 }], size, color: theme.muted, anchor: "middle" }];
}
