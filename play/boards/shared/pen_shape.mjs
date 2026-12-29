// A line whose width follows the hand: thin where the pen touched lightly, thick where it pressed. A filled outline, not a stroke.
const THINNEST = 0.3;
const THICKEST = 1.7;
const SHARP_TURN = 0.6;

const show = value => Math.round(value * 100) / 100;
const circle = ([x, y], radius) => `M${show(x - radius)} ${show(y)}a${show(radius)} ${show(radius)} 0 1 0 ${show(radius * 2)} 0`
  + `a${show(radius)} ${show(radius)} 0 1 0 ${show(-radius * 2)} 0z`;

export const widthAt = (pressure, lineWidth) => lineWidth * (THINNEST + (THICKEST - THINNEST) * Math.max(0, Math.min(100, pressure)) / 100);

// The hand trembles, so every width leans on its neighbours.
const smooth = (values, index) => ((values[index - 1] ?? values[index]) + values[index] * 2 + (values[index + 1] ?? values[index])) / 4;

function side(points, isBack) {
  const list = isBack ? [...points].reverse() : points;
  const parts = [`${isBack ? "L" : "M"}${show(list[0][0])} ${show(list[0][1])}`];
  for (let i = 1; i < list.length - 1; i++) {
    parts.push(`Q${show(list[i][0])} ${show(list[i][1])} ${show((list[i][0] + list[i + 1][0]) / 2)} ${show((list[i][1]
      + list[i + 1][1]) / 2)}`);
  }
  const [x, y] = list[list.length - 1];
  return `${parts.join("")}L${show(x)} ${show(y)}`;
}

export function pressedPath(points, pressures, lineWidth) {
  const radii = points.map((_, index) => widthAt(smooth(pressures, index), lineWidth) / 2);
  if (points.length === 1) {
    return circle(points[0], radii[0]);
  }
  const left = [];
  const right = [];
  const joints = [circle(points[0], radii[0]), circle(points[points.length - 1], radii[points.length - 1])];
  points.forEach(([x, y], index) => {
    const before = points[index - 1] || points[index];
    const after = points[index + 1] || points[index];
    const angle = Math.atan2(after[1] - before[1], after[0] - before[0]);
    left.push([x + Math.sin(angle) * radii[index], y - Math.cos(angle) * radii[index]]);
    right.push([x - Math.sin(angle) * radii[index], y + Math.cos(angle) * radii[index]]);
    const turn = Math.atan2(y - before[1], x - before[0]) - Math.atan2(after[1] - y, after[0] - x);
    if (index && index < points.length - 1 && Math.abs(Math.sin(turn)) > SHARP_TURN) {
      joints.push(circle([x, y], radii[index]));
    }
  });
  return `${side(left, false)}${side(right, true)}z${joints.join("")}`;
}
