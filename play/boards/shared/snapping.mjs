// Equal spacing while something is dragged: the same gap as between two neighbours, or the middle between them.
function along(axis) {
  return axis === "x" ? { start: "x", size: "width", across: "y", depth: "height" }
    : { start: "y", size: "height", across: "x", depth: "width" };
}

function bestGap(moving, others, axis, tolerance) {
  const { start, size, across, depth } = along(axis);
  const end = box => box[start] + box[size];
  const beside = others.filter(other => other[across] < moving[across] + moving[depth] && other[across] + other[depth] > moving[across])
    .sort((first, second) => first[start] - second[start]);
  const level = moving[across] + moving[depth] / 2;
  const mark = (from, to) => (axis === "x" ? [from, level, to, level] : [level, from, level, to]);
  let found = null;
  const offer = (at, marks) => {
    const shift = at - moving[start];
    if (Math.abs(shift) <= tolerance && (!found || Math.abs(shift) < Math.abs(found.shift))) {
      found = { shift, marks: marks.map(([from, to]) => mark(from, to)) };
    }
  };
  for (let i = 1; i < beside.length; i++) {
    const [before, after] = [beside[i - 1], beside[i]];
    const gap = after[start] - end(before);
    if (gap <= 0) {
      continue;
    }
    offer(end(after) + gap, [[end(before), after[start]], [end(after), end(after) + gap]]);
    offer(before[start] - gap - moving[size], [[before[start] - gap, before[start]], [end(before), after[start]]]);
    if (gap > moving[size]) {
      const free = (gap - moving[size]) / 2;
      offer(end(before) + free, [[end(before), end(before) + free], [after[start] - free, after[start]]]);
    }
  }
  return found;
}

// Returns { shiftX, shiftY, guides } like snapBounds; the axes that are already settled are left alone.
export function snapGaps(moving, others, tolerance, { x: isSettledX = false, y: isSettledY = false } = {}) {
  const horizontal = isSettledX ? null : bestGap(moving, others, "x", tolerance);
  const vertical = isSettledY ? null : bestGap(moving, others, "y", tolerance);
  return { shiftX: horizontal?.shift || 0, shiftY: vertical?.shift || 0,
    guides: [...(horizontal?.marks || []), ...(vertical?.marks || [])] };
}
