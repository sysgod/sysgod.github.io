// Ready pictures of the board, square by square, for places where many things are seen at once: the board is moved by moving the pictures,
// not by painting every thing again. What is being dragged or typed on lies above them and is painted in every frame.
//   a tile that got old is shown until the new one is ready, so nothing blinks
//   while the scale changes, the tiles of the last scale are stretched; where there are none, a rough picture of the whole board shows
import { growBounds, touches } from "./shared/geometry.mjs";
import { SMALLEST_LETTERS } from "./paint.mjs";
import { sparing } from "./sparing.mjs";

const MANY = 120;            // fewer things than this in sight are painted as they are
const AT_ONCE = 3000;        // so many are painted in one go when there is nothing to show yet
const BUDGET_MS = 7;
const MOST_IN_FRAME = 6;
const SIDE = 256;            // points of the screen; a larger one takes longer than a frame
const SIDE_FOR_SLOW = 128;
const MANY_FOR_SLOW = 40;     // without a graphics card words are dear, a ready picture is not
const AHEAD_MS = 3;
const MOST_SLOTS = 200;
const SPARE = 3;             // kept tiles, in screens
const EDGE = 24;             // shadows and thick lines reach outside of the bounds
const ROUGH_SIDE = 2048;
const ROUGH_PAUSE_MS = 1200;
const ROUGH_STEP = 4000;
const NOTHING = new Set();

export class Tiles {
  constructor(view) {
    this.view = view;
    this.zoom = 0;
    this.tiles = new Map();
    this.older = null;
    this.live = NOTHING;
    this.leaving = new Set();
    this.rough = null;
    this.roughWork = null;
    this.isBusy = false;     // something is still to be painted; the gates wait for it
  }

  // ---------------------------------------------------------------- what is painted wrongly now

  dropAll() {
    this.tiles.clear();
    this.older = null;
    this.rough = null;
    this.roughWork = null;
  }

  staleAll() {
    this.tiles.forEach(tile => {
      tile.isStale = true;
    });
    this.roughOldAt = performance.now();
  }

  stale(bounds) {
    if (!bounds || !this.tiles.size) {
      return;
    }
    const area = growBounds(bounds, EDGE);
    this.roughOldAt = performance.now();
    this.tiles.forEach(tile => {
      tile.isStale = tile.isStale || touches(area, tile.area);
    });
  }

  isLive(id) {
    return this.live.has(id);
  }

  // What moves under a hand, here or on another page, with the lines that hold on to it.
  takeLive() {
    const { view } = this;
    const { draft, remoteDrafts } = view.store;
    if (!this.tiles.size && !this.live.size) {
      return;
    }
    const next = new Set(draft.keys());
    remoteDrafts.forEach(({ sets }) => sets.forEach((_, id) => next.add(id)));
    view.hiddenId && next.add(view.hiddenId);
    [...next].forEach(id => view.scene.followers?.get(id)?.forEach(follower => next.add(follower)));
    const placeOf = id => view.scene.places?.get(id)?.bounds;
    const before = this.live;
    this.live = next.size ? next : NOTHING;
    next.forEach(id => before.has(id) || this.stale(placeOf(id)));
    before.forEach(id => {
      if (!next.has(id)) {
        this.stale(placeOf(id));
        this.leaving.add(id);
      }
    });
  }

  // Anything else a picture depends on. Another theme is another picture; the rest is shown until the new one is there.
  lookAround() {
    const { view } = this;
    const look = [view.drawn, view.fades, view.factsVersion, view.hidesLine];
    const side = sparing.isOn ? SIDE_FOR_SLOW : SIDE;
    if (view.theme !== this.theme || view.ratio !== this.ratio || side !== this.side) {
      this.dropAll();
      this.side = side;
    } else if (look.some((value, index) => value !== this.look[index])) {
      this.staleAll();
    }
    this.look = look;
    this.theme = view.theme;
    this.ratio = view.ratio;
  }

  // ---------------------------------------------------------------- painting

  isWanted(area) {
    return this.view.scene.countIn(area) >= (sparing.isOn ? MANY_FOR_SLOW : MANY);
  }

  // Paints everything but the pins, the titles and what lies above. The sheet is in points of the screen.
  draw(area) {
    const { view } = this;
    const { zoom } = view.camera;
    const startedAt = performance.now();
    this.lookAround();
    this.takeLive();
    if (this.zoom !== zoom && (!view.isZooming || !this.tiles.size)) {
      this.older = this.tiles.size ? { zoom: this.zoom, tiles: this.tiles } : null;
      this.tiles = new Map();
      this.zoom = zoom;
    }
    const isSettled = this.zoom === zoom;
    const slots = this.slotsOf(area);
    isSettled && slots && this.paintMissing(slots, view.scene.countIn(area));
    this.show(slots || []);
    this.paintAbove(area, slots || []);
    const isAllThere = !!slots && slots.every(({ key }) => this.tiles.has(key) && !this.tiles.get(key).isStale);
    if (isSettled && isAllThere) {
      this.older = null;
      this.leaving.clear();
      this.forgetFar(slots);
      this.paintAhead(area, startedAt);
    }
    const isRoughReady = this.paintRough();
    this.isBusy = !(isSettled && isAllThere);
    if (this.isBusy || !isRoughReady) {
      view.invalidate();
    }
  }

  // The squares of the scale of the tiles that are in sight; null when there would be too many of them.
  slotsOf(area) {
    const size = this.side / this.zoom;
    const [left, top] = [Math.floor(area.x / size), Math.floor(area.y / size)];
    const [right, bottom] = [Math.floor((area.x + area.width) / size), Math.floor((area.y + area.height) / size)];
    if (this.zoom !== this.view.camera.zoom && (right - left + 1) * (bottom - top + 1) > MOST_SLOTS) {
      return null;
    }
    const slots = [];
    for (let column = left; column <= right; column++) {
      for (let row = top; row <= bottom; row++) {
        slots.push({ key: `${column} ${row}`, column, row, area: { x: column * size, y: row * size, width: size, height: size } });
      }
    }
    return slots;
  }

  paintMissing(slots, count) {
    const startedAt = performance.now();
    const isFirst = !this.tiles.size && !this.older && count < AT_ONCE;
    const wanted = slots.filter(({ key }) => !this.tiles.has(key));
    const old = slots.filter(({ key }) => this.isOld(this.tiles.get(key)));
    let painted = 0;
    for (const slot of [...wanted, ...old]) {
      if (!isFirst && painted && (painted >= MOST_IN_FRAME || performance.now() - startedAt > BUDGET_MS)) {
        return;
      }
      if (!isFirst && !this.prepare(slot, startedAt + BUDGET_MS)) {
        return;
      }
      this.paintTile(slot);
      painted += 1;
    }
  }

  // Lays out the words of what lies on a tile, as many as fit into the frame. True: all is ready to be painted.
  prepare({ area }, until) {
    const { view, zoom } = this;
    for (const object of view.scene.inArea(growBounds(area, EDGE))) {
      const drawing = view.drawingOf(object);
      if (!drawing.isReady && !view.isPlain(object, zoom)) {
        if (performance.now() > until) {
          return false;
        }
        drawing.parts;   // counted and kept
      }
    }
    return true;
  }

  // One square just outside of the screen, when there is time left in the frame: the next move of the hand finds it ready.
  paintAhead(area, startedAt) {
    const next = this.slotsOf(growBounds(area, this.side / this.zoom))?.find(({ key }) => !this.tiles.has(key));
    if (next && performance.now() - startedAt < AHEAD_MS) {
      this.prepare(next, startedAt + BUDGET_MS) && this.paintTile(next);
      this.view.invalidate();
    }
  }

  isOld(tile) {
    if (tile && !tile.isStale) {
      // A picture that was not loaded yet, or another one under the same name.
      tile.isStale = [...tile.pictures].some(([id, image]) => (this.view.pictures.get(id)?.image || null) !== image);
    }
    return !!tile?.isStale;
  }

  paintTile({ key, column, row, area }) {
    const { view, zoom, ratio, side } = this;
    const canvas = this.tiles.get(key)?.canvas || document.createElement("canvas");
    canvas.width = side * ratio;
    canvas.height = side * ratio;
    const context = canvas.getContext("2d");
    context.setTransform(zoom * ratio, 0, 0, zoom * ratio, -column * side * ratio, -row * side * ratio);
    const tile = { canvas, area, pictures: new Map(), moving: new Set(), isStale: false };
    let current = null;
    const pictures = id => {
      const image = view.pictureOf(id);
      if (view.isMovie(id) && view.isPlaying(id)) {
        tile.moving.add(current.id);
      } else {
        tile.pictures.set(id, image || null);
      }
      return image;
    };
    const reach = growBounds(area, EDGE);
    for (const object of view.scene.inArea(reach)) {
      if (object.type !== "comment" && !this.live.has(object.id) && touches(view.drawingOf(object).bounds || NOWHERE, reach)) {
        current = object;
        view.paintObject(context, object, { zoom, pictures, smallest: SMALLEST_LETTERS });
      }
    }
    this.tiles.delete(key);
    this.tiles.set(key, tile);
  }

  // Where a tile is missing: the tiles of the scale before, and under them the rough picture.
  show(slots) {
    const { view, side } = this;
    const { context, camera, ratio } = view;
    const share = camera.zoom / this.zoom;
    const [left, top] = [Math.round(-camera.x * camera.zoom * ratio), Math.round(-camera.y * camera.zoom * ratio)];
    const size = side * share * ratio;
    const boxOf = ({ column, row }) => {
      const [x, y] = [Math.round(left + column * size), Math.round(top + row * size)];
      return [x, y, Math.round(left + (column + 1) * size) - x, Math.round(top + (row + 1) * size) - y];
    };
    context.setTransform(1, 0, 0, 1, 0, 0);
    const missing = slots.filter(({ key }) => !this.tiles.has(key));
    if (missing.length || !slots.length) {
      context.save();
      if (slots.length) {
        context.beginPath();
        missing.forEach(slot => context.rect(...boxOf(slot)));
        context.clip();
      }
      this.showBehind(context, left, top);
      context.restore();
    }
    slots.forEach(slot => {
      const tile = this.tiles.get(slot.key);
      tile && context.drawImage(tile.canvas, ...boxOf(slot));
    });
  }

  showBehind(context, left, top) {
    const { view, older, rough } = this;
    const scale = view.camera.zoom * view.ratio;
    if (older) {
      older.tiles.forEach(({ canvas, area }) => context.drawImage(canvas, left + area.x * scale, top + area.y * scale, area.width * scale,
        area.height * scale));
    } else if (rough) {
      const { canvas, area } = rough;
      context.drawImage(canvas, left + area.x * scale, top + area.y * scale, area.width * scale, area.height * scale);
    }
  }

  paintAbove(area, slots) {
    const { view } = this;
    const above = new Set([...this.live, ...this.leaving]);
    slots.forEach(({ key }) => this.tiles.get(key)?.moving.forEach(id => above.add(id)));
    if (!above.size) {
      return;
    }
    const { context, camera, ratio } = view;
    const scale = camera.zoom * ratio;
    context.setTransform(scale, 0, 0, scale, -camera.x * scale, -camera.y * scale);
    [...above].map(id => view.scene.held?.get(id)).filter(object => object && object.type !== "comment"
      && touches(view.drawingOf(object).bounds || NOWHERE, area)).sort(view.scene.order)
      .forEach(object => view.paintObject(context, object, view.paintNow));
  }

  forgetFar(slots) {
    if (this.tiles.size > slots.length * SPARE + 8) {
      const seen = new Set(slots.map(({ key }) => key));
      [...this.tiles.keys()].filter(key => !seen.has(key)).slice(0, this.tiles.size - slots.length * SPARE)
        .forEach(key => this.tiles.delete(key));
    }
  }

  // ---------------------------------------------------------------- the rough picture of the whole board: boxes only, painted bit by bit

  paintRough() {
    const { view } = this;
    const isOld = this.rough && this.rough.madeAt < this.roughOldAt && performance.now() - this.roughOldAt > ROUGH_PAUSE_MS;
    if (!this.roughWork && (!this.rough || isOld)) {
      const area = view.scene.bounds();
      if (!area) {
        return true;
      }
      const scale = Math.min(1, ROUGH_SIDE / Math.max(area.width, area.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(area.width * scale) || 1;
      canvas.height = Math.ceil(area.height * scale) || 1;
      const context = canvas.getContext("2d");
      context.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale);
      this.roughWork = { canvas, context, area, list: view.layers().slice(), next: 0, madeAt: performance.now() };
    }
    const work = this.roughWork;
    if (!work) {
      return true;
    }
    work.list.slice(work.next, work.next + ROUGH_STEP).forEach(object => {
      if (Number.isFinite(object.width) && !["comment", "connector", "pen"].includes(object.type)) {
        view.drawPlain(object, work.context);
      }
    });
    work.next += ROUGH_STEP;
    if (work.next >= work.list.length) {
      this.rough = { canvas: work.canvas, area: work.area, madeAt: work.madeAt };
      this.roughWork = null;
    }
    return !this.roughWork;
  }
}

const NOWHERE = Object.freeze({ x: 1e12, y: 1e12, width: 0, height: 0 });
