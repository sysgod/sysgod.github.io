// Paths of SVG as numbers: read once, then put into any box. Own shapes, glyphs of the kits and foreign files go through here,
// so nothing but numbers and seven letters ever reaches the canvas or the picture of the server.
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const COUNT = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const KEPT_PATHS = 2000;
const known = new Map();

// The two flags of an arc may be written without a space after them: "a1 1 0 01.5.5".
function numbersOfArc(text) {
  const found = [];
  let rest = text;
  while (rest.trim()) {
    const isFlag = [3, 4].includes(found.length % 7);
    const match = rest.match(isFlag ? /^[\s,]*([01])/ : /^[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/i);
    if (!match) {
      break;
    }
    found.push(Number(match[1]));
    rest = rest.slice(match[0].length);
  }
  return found;
}

// An arc of an ellipse as cubic curves: only curves survive a turn and a stretch.
function arcToCurves([fromX, fromY], [givenX, givenY, tilt, isLarge, isSweep, toX, toY]) {
  let [radiusX, radiusY] = [Math.abs(givenX), Math.abs(givenY)];
  if (!radiusX || !radiusY || (fromX === toX && fromY === toY)) {
    return [["L", toX, toY]];
  }
  const angle = tilt * Math.PI / 180;
  const [cosine, sine] = [Math.cos(angle), Math.sin(angle)];
  const [halfX, halfY] = [(fromX - toX) / 2, (fromY - toY) / 2];
  const [ownX, ownY] = [cosine * halfX + sine * halfY, -sine * halfX + cosine * halfY];
  const stretch = ownX ** 2 / radiusX ** 2 + ownY ** 2 / radiusY ** 2;
  if (stretch > 1) {
    radiusX *= Math.sqrt(stretch);
    radiusY *= Math.sqrt(stretch);
  }
  const under = radiusX ** 2 * ownY ** 2 + radiusY ** 2 * ownX ** 2;
  const factor = (isLarge === isSweep ? -1 : 1) * Math.sqrt(Math.max(0, (radiusX ** 2 * radiusY ** 2 - under) / under));
  const [middleX, middleY] = [factor * radiusX * ownY / radiusY, -factor * radiusY * ownX / radiusX];
  const centerX = cosine * middleX - sine * middleY + (fromX + toX) / 2;
  const centerY = sine * middleX + cosine * middleY + (fromY + toY) / 2;
  const start = Math.atan2((ownY - middleY) / radiusY, (ownX - middleX) / radiusX);
  let sweep = Math.atan2((-ownY - middleY) / radiusY, (-ownX - middleX) / radiusX) - start;
  if (isSweep && sweep < 0) {
    sweep += Math.PI * 2;
  } else if (!isSweep && sweep > 0) {
    sweep -= Math.PI * 2;
  }
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 0.001));
  const step = sweep / count;
  const reach = 4 / 3 * Math.tan(step / 4);
  const place = (x, y) => [centerX + cosine * radiusX * x - sine * radiusY * y, centerY + sine * radiusX * x + cosine * radiusY * y];
  return Array.from({ length: count }, (_, index) => {
    const [first, second] = [start + step * index, start + step * (index + 1)];
    const end = index === count - 1 ? [toX, toY] : place(Math.cos(second), Math.sin(second));
    return ["C", ...place(Math.cos(first) - reach * Math.sin(first), Math.sin(first) + reach * Math.cos(first)),
      ...place(Math.cos(second) + reach * Math.sin(second), Math.sin(second) - reach * Math.cos(second)), ...end];
  });
}

// A path -> steps of M, L, C and Z with absolute numbers. What cannot be read ends the path, the way browsers do it.
export function stepsOf(path) {
  const kept = known.get(path);
  if (kept) {
    return kept;
  }
  const steps = [];
  let [x, y, startX, startY] = [0, 0, 0, 0];
  let turn = null;
  const go = (toX, toY) => {
    [x, y] = [toX, toY];
  };
  for (const [, letter, tail] of String(path).matchAll(/([a-z])([^a-z]*(?:e[-+]?\d[^a-z]*)*)/gi)) {
    const upper = letter.toUpperCase();
    const isRelative = letter !== upper;
    if (!Object.hasOwn(COUNT, upper)) {
      break;
    }
    if (upper === "Z") {
      steps.push(["Z"]);
      go(startX, startY);
      turn = null;
      continue;
    }
    const numbers = upper === "A" ? numbersOfArc(tail) : (tail.match(NUMBER) || []).map(Number);
    const count = COUNT[upper];
    for (let i = 0; i + count <= numbers.length; i += count) {
      const given = numbers.slice(i, i + count);
      const [baseX, baseY] = isRelative ? [x, y] : [0, 0];
      const points = upper === "A" ? given.map((value, index) => (index === 5 ? value + baseX : index === 6 ? value + baseY : value))
        : upper === "H" ? [given[0] + baseX, y] : upper === "V" ? [x, given[0] + baseY]
          : given.map((value, index) => value + (index % 2 ? baseY : baseX));
      const end = points.slice(-2);
      if (upper === "M") {
        steps.push([i ? "L" : "M", ...end]);
        if (!i) {
          [startX, startY] = end;
        }
        turn = null;
      } else if (["L", "H", "V"].includes(upper)) {
        steps.push(["L", ...end]);
        turn = null;
      } else if (upper === "A") {
        steps.push(...arcToCurves([x, y], points));
        turn = null;
      } else if (upper === "C" || upper === "S") {
        const first = upper === "C" ? points.slice(0, 2) : turn?.kind === "C" ? [2 * x - turn.x, 2 * y - turn.y] : [x, y];
        const second = points.slice(-4, -2);
        steps.push(["C", ...first, ...second, ...end]);
        turn = { kind: "C", x: second[0], y: second[1] };
      } else {
        const middle = upper === "Q" ? points.slice(0, 2) : turn?.kind === "Q" ? [2 * x - turn.x, 2 * y - turn.y] : [x, y];
        const pull = (from, axis) => from + (middle[axis] - from) * 2 / 3;
        steps.push(["C", pull(x, 0), pull(y, 1), pull(end[0], 0), pull(end[1], 1), ...end]);
        turn = { kind: "Q", x: middle[0], y: middle[1] };
      }
      go(...end);
    }
  }
  if (known.size > KEPT_PATHS) {
    known.clear();
  }
  known.set(path, steps);
  return steps;
}

const show = value => String(Math.round(value * 100) / 100);

// matrix: six numbers, as in SVG.
const through = (matrix, left, top) => [matrix[0] * left + matrix[2] * top + matrix[4], matrix[1] * left + matrix[3] * top + matrix[5]];

export const turned = (path, matrix) => stepsOf(path).map(([letter, ...numbers]) => {
  const placed = [];
  for (let i = 0; i < numbers.length; i += 2) {
    placed.push(...through(matrix, numbers[i], numbers[i + 1]).map(show));
  }
  return letter + placed.join(" ");
}).join("");

export const placed = (path, x, y, scaleX, scaleY = scaleX) => turned(path, [scaleX, 0, 0, scaleY, x, y]);

// The box around a path. Curves count with their pull points: never smaller than the picture, close enough for a frame.
export function boxOfPath(path) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [, ...numbers] of stepsOf(path)) {
    for (let i = 0; i < numbers.length; i += 2) {
      left = Math.min(left, numbers[i]);
      right = Math.max(right, numbers[i]);
      top = Math.min(top, numbers[i + 1]);
      bottom = Math.max(bottom, numbers[i + 1]);
    }
  }
  return left > right ? null : { x: left, y: top, width: right - left, height: bottom - top };
}

export const joined = (first, second) => [first[0] * second[0] + first[2] * second[1], first[1] * second[0] + first[3] * second[1],
  first[0] * second[2] + first[2] * second[3], first[1] * second[2] + first[3] * second[3],
  first[0] * second[4] + first[2] * second[5] + first[4], first[1] * second[4] + first[3] * second[5] + first[5]];
