// What lies where on an open board: the things in the order they are painted, and a net of cells that says at once what lies in a place.
// A change touches only what has changed and what hangs on it, so a board of a hundred thousand things is moved as easily as a small one.
import { byLayer, isHidden, isPlaceless } from "./shared/objects.mjs";
import { layerOrder } from "./shared/board_layers.mjs";
import { idsInside } from "./shared/format_part.mjs";
import { BLOCK_DRAWERS } from "./shared/drawers.mjs";
import { uniteBounds } from "./shared/geometry.mjs";

const CELL = 1024;
const WIDE_CELLS = 64;     // what covers more cells than this lies beside the net
const ONE_BY_ONE = 60;     // more changes than this are put into the order in one pass
const KEPT_ANSWERS = 24;
const HOLDS = ["fromId", "toId", "source", "tailTo", "target", "record"];
const keyOf = (column, row) => column * 1048576 + row;

export class Scene {
  constructor(view) {
    this.view = view;
    this.revision = 0;
    this.forget();
  }

  get objects() {
    return this.view.store.objects;
  }

  // Everything is counted anew: another set of things, or another rule who is shown.
  forget() {
    this.list = null;
    this.places = null;
    this.revision += 1;
    this.answers = new Map();
  }

  isShown(object) {
    const { view, objects } = this;
    return !!object && (!this.only || this.only.has(object.id)) && !isPlaceless(object) && (view.showsHidden || !isHidden(object, objects))
      && (!object.depend || !view.hidesLine?.(object)) && !view.hidesChain?.(object);
  }

  get order() {
    return layerOrder(this.objects, byLayer);
  }

  layers() {
    if (!this.list) {
      const { objects, view } = this;
      this.only = view.onlyId ? idsInside(objects.get(view.onlyId), objects) : null;
      this.list = [...objects.values()].filter(object => this.isShown(object)).sort(this.order);
      this.held = new Map(this.list.map(object => [object.id, object]));
    }
    return this.list;
  }

  // ---------------------------------------------------------------- a change

  // What a change of these things may do to others: a layer or a hidden frame decides about all that lie in it.
  isFarReaching(before, now) {
    const [type, hidden] = [now?.type || before?.type, !!before?.hidden !== !!now?.hidden];
    return type === "layer" || (type === "frame" && (hidden || (!!before && before.frame !== now?.frame)))
      || (hidden && this.followers?.has((now || before).id));
  }

  // ids: what has changed, null = the whole board. Tells the tiles what is painted wrongly now.
  changed(ids) {
    const { view, objects } = this;
    this.revision += 1;
    this.answers.clear();
    const touched = ids && [...ids];
    if (!touched?.length || !this.list || view.onlyId || touched.length > this.list.length / 2 + ONE_BY_ONE
      || touched.some(id => this.isFarReaching(this.held.get(id), objects.get(id)))) {
      this.forget();
      view.tiles.staleAll();
      return;
    }
    this.reorder(touched);
    if (this.places) {
      const about = new Set(touched);
      touched.forEach(id => this.followers.get(id)?.forEach(follower => about.add(follower)));
      this.restless.forEach(id => about.add(id));
      view.tiles.takeLive();
      about.forEach(id => this.replace(id));
    }
  }

  reorder(ids) {
    const { list, held, objects, order } = this;
    const next = ids.map(id => objects.get(id)).filter(object => this.isShown(object));
    if (ids.length > ONE_BY_ONE) {
      const gone = new Set(ids);
      const rest = list.filter(object => !gone.has(object.id));
      next.sort(order);
      const merged = [];
      let place = 0;
      for (const object of rest) {
        while (place < next.length && order(next[place], object) < 0) {
          merged.push(next[place]);
          place += 1;
        }
        merged.push(object);
      }
      this.list = merged.concat(next.slice(place));
    } else {
      for (const id of ids) {
        const old = held.get(id);
        old && list.splice(this.findPlace(old), 1);
      }
      next.forEach(object => list.splice(this.findPlace(object), 0, object));
    }
    ids.forEach(id => held.delete(id));
    next.forEach(object => held.set(object.id, object));
  }

  // The first place in the list that is not before this object.
  findPlace(object) {
    const { list, order } = this;
    let [low, high] = [0, list.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (list[middle] !== object && order(list[middle], object) < 0) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low;
  }

  // ---------------------------------------------------------------- places

  build() {
    this.places = new Map();
    this.cells = new Map();
    this.wide = new Set();
    this.followers = new Map();
    this.restless = new Set();
    this.pins = new Set();
    this.frames = new Set();
    this.layers().forEach(object => this.put(object));
  }

  put(object) {
    const { bounds } = this.view.drawingOf(object);
    const place = { object, bounds, cells: null };
    this.places.set(object.id, place);
    for (const field of HOLDS) {
      const holder = object[field];
      if (typeof holder === "string" && holder) {
        this.followers.has(holder) || this.followers.set(holder, new Set());
        this.followers.get(holder).add(object.id);
      }
    }
    if (BLOCK_DRAWERS[object.type]?.depends && !object.tailTo && object.type !== "shape" || object.type === "mindmap" || object.jumps
      || object.depend) {
      this.restless.add(object.id);
    }
    object.type === "comment" && this.pins.add(object);
    object.type === "frame" && this.frames.add(object);
    if (!bounds || object.type === "comment") {
      return;
    }
    const [left, top] = [Math.floor(bounds.x / CELL), Math.floor(bounds.y / CELL)];
    const [right, bottom] = [Math.floor((bounds.x + bounds.width) / CELL), Math.floor((bounds.y + bounds.height) / CELL)];
    if (!((right - left + 1) * (bottom - top + 1) <= WIDE_CELLS)) {
      this.wide.add(object);
      return;
    }
    place.cells = [];
    for (let column = left; column <= right; column++) {
      for (let row = top; row <= bottom; row++) {
        const key = keyOf(column, row);
        this.cells.has(key) || this.cells.set(key, new Set());
        this.cells.get(key).add(object);
        place.cells.push(key);
      }
    }
  }

  take(id) {
    const place = this.places.get(id);
    if (!place) {
      return null;
    }
    const { object, cells } = place;
    this.places.delete(id);
    cells?.forEach(key => {
      const cell = this.cells.get(key);
      cell.delete(object);
      cell.size || this.cells.delete(key);
    });
    [this.wide, this.pins, this.frames].forEach(set => set.delete(object));
    this.restless.delete(id);
    HOLDS.forEach(field => this.followers.get(object[field])?.delete(id));
    return place;
  }

  replace(id) {
    const { tiles } = this.view;
    const before = this.take(id);
    const now = this.held.get(id);
    now && this.put(now);
    if (!tiles.isLive(id)) {
      tiles.stale(before?.bounds);
      tiles.stale(this.places.get(id)?.bounds);
    }
  }

  // ---------------------------------------------------------------- questions

  // Everything whose cells touch the area, in the order of painting. The caller still compares the bounds.
  inArea(area) {
    this.places || this.build();
    const range = rangeOf(area);
    const { left, top, right, bottom } = range;
    if (range.count >= this.cells.size) {
      return this.layers();
    }
    const key = `${left} ${top} ${right} ${bottom}`;
    const known = this.answers.get(key);
    if (known) {
      return known;
    }
    const found = new Set(this.wide);
    this.eachCell(range, cell => cell.forEach(object => found.add(object)));
    const answer = found.size > this.list.length / 4 ? this.list.filter(object => found.has(object)) : [...found].sort(this.order);
    this.answers.size >= KEPT_ANSWERS && this.answers.delete(this.answers.keys().next().value);
    this.answers.set(key, answer);
    return answer;
  }

  // About how many things lie there: one that lies in two cells is counted twice.
  countIn(area) {
    this.places || this.build();
    const range = rangeOf(area);
    if (range.count >= this.cells.size) {
      return this.list.length;
    }
    let count = this.wide.size;
    this.eachCell(range, cell => {
      count += cell.size;
    });
    return count;
  }

  eachCell({ left, top, right, bottom }, look) {
    for (let column = left; column <= right; column++) {
      for (let row = top; row <= bottom; row++) {
        const cell = this.cells.get(keyOf(column, row));
        cell && look(cell);
      }
    }
  }

  // The box around everything that is shown.
  bounds() {
    this.places || this.build();
    if (this.boundsRevision !== this.revision) {
      this.boundsRevision = this.revision;
      this.allBounds = uniteAll(this.places.values());
    }
    return this.allBounds;
  }
}

function rangeOf(area) {
  const [left, top] = [Math.floor(area.x / CELL), Math.floor(area.y / CELL)];
  const [right, bottom] = [Math.floor((area.x + area.width) / CELL), Math.floor((area.y + area.height) / CELL)];
  return { left, top, right, bottom, count: (right - left + 1) * (bottom - top + 1) };
}

// The same as uniteBounds, for a list too long to be spread into the arguments of a function.
function uniteAll(places) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { bounds } of places) {
    if (bounds) {
      left = Math.min(left, bounds.x);
      top = Math.min(top, bounds.y);
      right = Math.max(right, bounds.x + bounds.width);
      bottom = Math.max(bottom, bounds.y + bounds.height);
    }
  }
  return left <= right ? uniteBounds([{ x: left, y: top, width: right - left, height: bottom - top }]) : null;
}
