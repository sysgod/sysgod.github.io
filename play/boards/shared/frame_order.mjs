// The order of frames by their place: row after row, left to right. A leaf.

// A row is everything whose middle lies beside the first frame of it.
export function byPlace(frames) {
  const left = [...frames].sort((first, second) => first.y - second.y || first.x - second.x);
  const ordered = [];
  while (left.length) {
    const [first] = left;
    const row = left.filter(frame => frame === first || (frame.y + frame.height / 2 < first.y + first.height
      && frame.y + frame.height / 2 > first.y));
    ordered.push(...row.sort((one, other) => one.x - other.x));
    row.forEach(frame => left.splice(left.indexOf(frame), 1));
  }
  return ordered;
}

const byNumber = (first, second) => (first.order ?? 100001) - (second.order ?? 100001) || first.y - second.y || first.x - second.x;

// isAuto: the board says that places decide, not numbers.
export const sortedFrames = (frames, isAuto) => (isAuto ? byPlace(frames) : [...frames].sort(byNumber));
