// A right-angled way between two shapes that goes round all the others. The map of streets is made of the edges of the shapes, so the
// time depends on the number of shapes and not on the size of the board; a hard limit of steps keeps it short in any case.
const AWAY = 14;            // from a shape to the nearest line beside it
const TURN = 60;            // one more corner is worth this much way
const BUSY = 400;           // a street where another line runs already
const MOST_STEPS = 40000;
const MOST_TOGETHER = 700000;
const MANY_STREETS = 300;
const DIRECTIONS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const SIDE_DIRECTION = { right: 0, bottom: 1, left: 2, top: 3 };

const middleOf = (box, side) => ({ right: [box.x + box.width, box.y + box.height / 2], left: [box.x, box.y + box.height / 2],
  top: [box.x + box.width / 2, box.y], bottom: [box.x + box.width / 2, box.y + box.height] }[side]);

const unique = values => [...new Set(values.map(value => Math.round(value)))].sort((first, second) => first - second);

// A heap of [cost, state]: the cheapest comes out first.
class Heap {
  constructor() {
    this.items = [];
  }

  push(item) {
    const { items } = this;
    let at = items.push(item) - 1;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (items[parent][0] <= item[0]) {
        break;
      }
      items[at] = items[parent];
      at = parent;
    }
    items[at] = item;
  }

  pop() {
    const { items } = this;
    const first = items[0];
    const last = items.pop();
    if (items.length) {
      let at = 0;
      for (;;) {
        let child = at * 2 + 1;
        if (child >= items.length) {
          break;
        }
        child += child + 1 < items.length && items[child + 1][0] < items[child][0] ? 1 : 0;
        if (items[child][0] >= last[0]) {
          break;
        }
        items[at] = items[child];
        at = child;
      }
      items[at] = last;
    }
    return first;
  }
}

export class StreetMap {
  // boxes: Map key -> { x, y, width, height } of everything a line may not cross.
  constructor(boxes) {
    this.boxes = boxes;
    const list = [...boxes.values()];
    const lines = (from, size) => {
      const edges = unique(list.flatMap(box => [box[from] - AWAY, box[from] + box[size] / 2, box[from] + box[size] + AWAY]));
      const between = edges.slice(1).flatMap((value, index) => (value - edges[index] > AWAY * 2 ? [(value + edges[index]) / 2] : []));
      const outer = edges.length ? [edges[0] - AWAY * 2, edges[edges.length - 1] + AWAY * 2] : [];
      return unique([...edges, ...(edges.length < MANY_STREETS ? between : []), ...outer]);
    };
    this.columns = lines("x", "width");
    this.rows = lines("y", "height");
    this.busy = new Set();
    this.stepsLeft = MOST_TOGETHER;
    this.closed = new Set();
    const { columns, rows } = this;
    for (const box of list) {
      const inside = (values, from, size) => values.flatMap((value, index) => (value > box[from] - 1 && value < box[from] + box[size] + 1
        ? [index] : []));
      const across = inside(columns, "x", "width");
      const down = inside(rows, "y", "height");
      across.forEach(column => down.forEach(row => this.closed.add(row * columns.length + column)));
    }
  }

  // The way from one box to another: { points, sides }. from and to = keys; sides may be asked for. null when the limit is reached.
  route(from, to, wanted = []) {
    const { columns, rows, closed, busy } = this;
    const wide = columns.length;
    const [start, end] = [this.boxes.get(from), this.boxes.get(to)];
    if (!start || !end) {
      return null;
    }
    // The first free crossing straight out of the middle of a side.
    const doorsOf = (box, sides) => sides.flatMap(side => {
      const direction = SIDE_DIRECTION[side];
      const [stepX, stepY] = DIRECTIONS[direction];
      const [x, y] = middleOf(box, side).map(Math.round);
      const column = stepX ? columns.findIndex((value, index) => (stepX > 0 ? value > x && columns[index - 1] <= x : value < x
        && columns[index + 1] >= x)) : columns.indexOf(x);
      const row = stepY ? rows.findIndex((value, index) => (stepY > 0 ? value > y && rows[index - 1] <= y : value < y
        && rows[index + 1] >= y)) : rows.indexOf(y);
      return column < 0 || row < 0 || closed.has(row * wide + column) ? [] : [{ side, direction, place: row * wide + column, x, y }];
    });
    const all = ["right", "bottom", "left", "top"];
    const starts = doorsOf(start, wanted[0] ? [wanted[0]] : all);
    const ends = new Map(doorsOf(end, wanted[1] ? [wanted[1]] : all).map(door => [door.place, door]));
    if (!starts.length || !ends.size) {
      return wanted.length ? this.route(from, to) : null;
    }
    const [goalX, goalY] = [end.x + end.width / 2, end.y + end.height / 2];
    // On a large map a straight look at the goal matters more than the very shortest way.
    const hurry = wide > MANY_STREETS ? 3 : 1;
    const guess = place => hurry * (Math.max(0, Math.abs(columns[place % wide] - goalX) - end.width / 2)
      + Math.max(0, Math.abs(rows[Math.floor(place / wide)] - goalY) - end.height / 2));
    const best = new Map();
    const before = new Map();
    const heap = new Heap();
    for (const door of starts) {
      const state = door.place * 4 + door.direction;
      best.set(state, 0);
      before.set(state, door);
      heap.push([guess(door.place), state, 0]);
    }
    let found = null;
    const steps = Math.min(MOST_STEPS, this.stepsLeft);
    let step = 0;
    for (; heap.items.length && step < steps; step++) {
      const [, state, cost] = heap.pop();
      if (cost > best.get(state)) {
        continue;
      }
      if (state < 0) {
        found = state;
        break;
      }
      const [place, direction] = [state >> 2, state & 3];
      const door = ends.get(place);
      if (door) {
        // Into the shape: the last turn counts too.
        const final = -(state + 1);
        const total = cost + ((door.direction + 2) % 4 === direction ? 0 : TURN);
        if (total < (best.get(final) ?? Infinity) && door.direction !== direction) {
          best.set(final, total);
          before.set(final, state);
          heap.push([total, final, total]);
        }
      }
      for (let turn = 0; turn < 4; turn++) {
        if (turn === (direction + 2) % 4) {
          continue;
        }
        const [stepX, stepY] = DIRECTIONS[turn];
        const [column, row] = [place % wide + stepX, Math.floor(place / wide) + stepY];
        const next = row * wide + column;
        if (column < 0 || row < 0 || column >= wide || row >= rows.length || closed.has(next)) {
          continue;
        }
        const length = Math.abs(columns[column] - columns[place % wide]) + Math.abs(rows[row] - rows[Math.floor(place / wide)]);
        const street = Math.min(place, next) * 2 + (stepX ? 0 : 1);
        const total = cost + length + (turn === direction ? 0 : TURN) + (busy.has(street) ? BUSY : 0);
        const nextState = next * 4 + turn;
        if (total < (best.get(nextState) ?? Infinity)) {
          best.set(nextState, total);
          before.set(nextState, state);
          heap.push([total + guess(next), nextState, total]);
        }
      }
    }
    this.stepsLeft -= step;
    if (found === null) {
      return null;
    }
    const last = -found - 1;
    const places = [];
    let state = last;
    while (typeof before.get(state) === "number") {
      places.push(state >> 2);
      state = before.get(state);
    }
    places.push(state >> 2);
    places.reverse();
    places.slice(1).forEach((place, index) => {
      const [first, second] = [Math.min(place, places[index]), Math.max(place, places[index])];
      busy.add(first * 2 + (second - first === 1 ? 0 : 1));
    });
    const [startDoor, endDoor] = [before.get(state), ends.get(last >> 2)];
    const points = [[startDoor.x, startDoor.y], ...places.map(place => [columns[place % wide], rows[Math.floor(place / wide)]]),
      [endDoor.x, endDoor.y]];
    return { points: corners(points), sides: [startDoor.side, endDoor.side] };
  }
}

// Only the ends and the real corners.
export function corners(points) {
  return points.filter((point, index) => {
    const [before, after] = [points[index - 1], points[index + 1]];
    return !before || !after || !((before[0] === point[0] && point[0] === after[0]) || (before[1] === point[1] && point[1] === after[1]));
  });
}
