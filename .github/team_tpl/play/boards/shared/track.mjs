// The path of a told walk over a board: where the teller looked and pointed, sample after sample, as one flat list of whole numbers.
export const TRACK = { fields: 6, mostSeconds: 300, sampleMs: 250, mostNumbers: 7800 };
const PART = 10;   // times are kept in tenths of a second

// sample = { seconds, x, y, width, pointerX, pointerY }: the middle of the screen, how much of the board is seen across, the pointer.
export function addSample(track, { seconds, x, y, width, pointerX, pointerY }) {
  const next = [seconds * PART, x, y, width, pointerX, pointerY].map(Math.round);
  const last = track.slice(-TRACK.fields);
  const isSame = last.length && next.slice(1).every((value, index) => value === last[index + 1]);
  if (isSame || track.length + TRACK.fields > TRACK.mostNumbers) {
    return;
  }
  // After a rest the last place is said once more, otherwise the walk to the next one would take the whole rest.
  if (last.length && next[0] - last[0] > PART && track.length + TRACK.fields * 2 <= TRACK.mostNumbers) {
    track.push(next[0] - 3, ...last.slice(1));
  }
  track.push(...next);
}

// Where everything is at this second, between two samples in proportion.
export function placeAt(track, seconds) {
  const count = Math.floor(track.length / TRACK.fields);
  if (!count) {
    return null;
  }
  const time = seconds * PART;
  let [low, high] = [0, count - 1];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (track[middle * TRACK.fields] <= time) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  const from = track.slice(low * TRACK.fields, (low + 1) * TRACK.fields);
  const to = low + 1 < count ? track.slice((low + 1) * TRACK.fields, (low + 2) * TRACK.fields) : from;
  const share = to[0] > from[0] ? Math.max(0, Math.min(1, (time - from[0]) / (to[0] - from[0]))) : 0;
  const [, x, y, width, pointerX, pointerY] = from.map((value, index) => value + (to[index] - value) * share);
  return { x, y, width, pointerX, pointerY };
}
