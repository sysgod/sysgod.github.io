// Ends, labels and crossings of a connector.
import { cellsOf } from "./cells.mjs";
import { circle } from "./shapes.mjs";
import { CONNECTOR_TEXT, labelPlate } from "./text.mjs";
import { pointAlong, routeConnector } from "./geometry.mjs";

const JUMP = 7;
const NEAR_END = 14;
export const ONE_LINE = 900;

// The tip and the direction in which the line comes to it.
function tipOf(points, size) {
  const [tipX, tipY] = points[points.length - 1];
  let index = points.length - 2;
  while (index > 0 && Math.hypot(points[index][0] - tipX, points[index][1] - tipY) < size * 0.8) {
    index -= 1;
  }
  return { tipX, tipY, angle: Math.atan2(tipY - points[index][1], tipX - points[index][0]) };
}

// Returns { stroke?, fill?, hollow? }: paths of the end. hollow is filled with the colour of the board, so the line does not show through.
export function lineEnd(kind, points, size) {
  const { tipX, tipY, angle } = tipOf(points, size);
  const at = (along, across) => {
    const x = tipX - Math.cos(angle) * along * size - Math.sin(angle) * across * size;
    const y = tipY - Math.sin(angle) * along * size + Math.cos(angle) * across * size;
    return `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
  };
  const round = (along, radius) => {
    const [x, y] = at(along, 0).split(" ").map(Number);
    return circle(x, y, radius * size);
  };
  const triangle = `M${at(0, 0)}L${at(0.95, 0.5)}L${at(0.95, -0.5)}z`;
  const diamond = `M${at(0, 0)}L${at(0.7, 0.4)}L${at(1.4, 0)}L${at(0.7, -0.4)}z`;
  const crow = `M${at(0.9, 0)}L${at(0, 0.5)}M${at(0.9, 0)}L${at(0, -0.5)}`;
  return {
    none: {},
    arrow: { stroke: `M${at(0.9, 0.43)}L${at(0, 0)}L${at(0.9, -0.43)}` },
    triangle: { fill: triangle }, triangle_open: { hollow: triangle },
    diamond: { fill: diamond }, diamond_open: { hollow: diamond },
    circle: { fill: round(0.4, 0.4) }, circle_open: { hollow: round(0.4, 0.4) },
    bar: { stroke: `M${at(0.35, 0.5)}L${at(0.35, -0.5)}` },
    crow: { stroke: crow }, crow_one: { stroke: `${crow}M${at(1.15, 0.5)}L${at(1.15, -0.5)}` },
    crow_zero: { stroke: crow, hollow: round(1.25, 0.35) },
    one_only: { stroke: `M${at(0.45, 0.45)}L${at(0.45, -0.45)}M${at(0.75, 0.45)}L${at(0.75, -0.45)}` },
    one_zero: { stroke: `M${at(0.35, 0.45)}L${at(0.35, -0.45)}`, hollow: round(0.95, 0.35) },
  }[kind] || {};
}

export function dashOf(part) {
  const style = part.dash === true ? "dash" : part.dash;
  if (style === "dot") {
    return [0.1, part.strokeWidth * 2.2];
  }
  return style === "dash" ? [part.strokeWidth * 3, part.strokeWidth * 2.5] : [];
}

function crossing([startX, startY], [endX, endY], [otherX, otherY], [untilX, untilY]) {
  const alongX = endX - startX;
  const alongY = endY - startY;
  const acrossX = untilX - otherX;
  const acrossY = untilY - otherY;
  const scale = alongX * acrossY - alongY * acrossX;
  if (Math.abs(scale) < 0.001) {
    return null;
  }
  const share = ((otherX - startX) * acrossY - (otherY - startY) * acrossX) / scale;
  const otherShare = ((otherX - startX) * alongY - (otherY - startY) * alongX) / scale;
  return share > 0 && share < 1 && otherShare > 0 && otherShare < 1 ? share : null;
}

// Little bridges where this straight or right-angled line goes over an older one.
export function jumpsOver(connector, points, objects) {
  const isUnder = other => other.type === "connector" && other.id !== connector.id && other.style !== "curve"
    && ((other.z || 0) < (connector.z || 0) || ((other.z || 0) === (connector.z || 0) && other.id < connector.id));
  const others = [...objects.values()].filter(isUnder).map(other => routeConnector(other, objects)).filter(Boolean);
  const parts = [`M${points[0][0]} ${points[0][1]}`];
  for (let i = 1; i < points.length; i++) {
    const [start, end] = [points[i - 1], points[i]];
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    const found = [];
    for (const { points: line } of others) {
      for (let j = 1; j < line.length; j++) {
        const share = crossing(start, end, line[j - 1], line[j]);
        if (share !== null && share * length > NEAR_END && (1 - share) * length > NEAR_END) {
          found.push(share * length);
        }
      }
    }
    const step = [(end[0] - start[0]) / length, (end[1] - start[1]) / length];
    let last = -JUMP * 3;
    for (const place of found.sort((first, second) => first - second)) {
      if (place - last < JUMP * 2) {
        continue;
      }
      last = place;
      const at = along => `${start[0] + step[0] * along} ${start[1] + step[1] * along}`;
      parts.push(`L${at(place - JUMP)}A${JUMP} ${JUMP} 0 0 1 ${at(place + JUMP)}`);
    }
    parts.push(`L${end[0]} ${end[1]}`);
  }
  return parts.join("");
}

// ---------------------------------------------------------------- a line under a hand: bends and labels

// The nearest place of a line to a point: { share, index, distance }; index = the segment it lies on.
export function placeOnLine(points, x, y) {
  let passed = 0;
  let best = { distance: Infinity, index: 1, along: 0 };
  for (let i = 1; i < points.length; i++) {
    const [startX, startY] = points[i - 1];
    const [stepX, stepY] = [points[i][0] - startX, points[i][1] - startY];
    const length = Math.hypot(stepX, stepY);
    const part = length ? Math.min(1, Math.max(0, ((x - startX) * stepX + (y - startY) * stepY) / length ** 2)) : 0;
    const distance = Math.hypot(startX + stepX * part - x, startY + stepY * part - y);
    if (distance < best.distance) {
      best = { distance, index: i, along: passed + length * part };
    }
    passed += length;
  }
  return { distance: best.distance, index: best.index, share: passed ? best.along / passed : 0.5 };
}

export const bendsOf = connector => (connector.bends || []).reduce((pairs, value, index) => {
  if (index % 2) {
    pairs[pairs.length - 1].push(value);
  } else {
    pairs.push([value]);
  }
  return pairs;
}, []);

const SIDE_OF = { "0,-1": "top", "1,0": "right", "0,1": "bottom", "-1,0": "left" };

// Pulls the segment `index` of a right-angled line sideways; the neighbours follow, the corners stay right.
export function pullSegment(route, index, shiftX, shiftY) {
  const { points } = route;
  const [start, end] = [points[index - 1], points[index]];
  const isFlat = Math.abs(start[1] - end[1]) < Math.abs(start[0] - end[0]);
  const move = point => (isFlat ? [point[0], point[1] + shiftY] : [point[0] + shiftX, point[1]]);
  const middle = share => [start[0] + (end[0] - start[0]) * share, start[1] + (end[1] - start[1]) * share];
  const isFirst = index === 1;
  const isLast = index === points.length - 1;
  const head = isFirst ? [middle(isLast ? 0.3 : 0.4), move(middle(isLast ? 0.3 : 0.4))] : [move(start)];
  const tail = isLast ? [move(middle(isFirst ? 0.7 : 0.6)), middle(isFirst ? 0.7 : 0.6)] : [move(end)];
  const bends = [...points.slice(1, Math.max(1, index - 1)), ...head, ...tail, ...points.slice(index + 1, -1)];
  return bends.flat().map(Math.round);
}

// The sides at which a line leaves its objects now: with its own bends it must not jump to another side.
export const sidesOfRoute = ({ start, end }) => ({
  ...(start.bounds ? { fromSide: SIDE_OF[start.direction.join()] } : {}),
    ...(end.bounds ? { toSide: SIDE_OF[end.direction.join()] } : {}) });

// Bends that lie on the straight way between their neighbours do nothing: they go when the hand lets go.
export function withoutIdleBends(points, reach) {
  const kept = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    if (placeOnLine([kept[kept.length - 1], points[i + 1]], ...points[i]).distance > reach) {
      kept.push(points[i]);
    }
  }
  return kept.slice(1).flat().map(Math.round);
}

// Every label of a line with the box it takes: the first one is the text of the line itself (key ""), the others are cells.
export function labelsOf(connector, points) {
  const size = connector.textSize || CONNECTOR_TEXT;
  const own = connector.text ? [{ key: "", field: "text", text: connector.text, share: connector.textAt ?? 0.5 }] : [];
  const more = [...cellsOf(connector)].filter(([, cell]) => cell.text)
    .map(([key, cell]) => ({ key, field: `cell.${key}.text`, text: String(cell.text), share: cell.at ?? 0.5 }));
  return [...own, ...more].map(label => {
    const { width, height } = labelPlate(label.text, size, connector.oneLine ? ONE_LINE : undefined);
    const [x, y] = pointAlong(points, label.share);
    return { ...label, kind: "label", size, align: "center", x: x - width / 2, y: y - height / 2, width, height };
  });
}
