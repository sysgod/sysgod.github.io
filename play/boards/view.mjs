// The canvas: camera, painting, pictures, hit tests, minimap. Chosen by test/renderer_bench.mjs (spec BD-01 §4 «Рисование»).
import { BOARD_RULES, isSolid } from "./shared/objects.mjs";
import { boundsOf, centerOf, growBounds, hits, holdsPoint, touches, uniteBounds } from "./shared/geometry.mjs";
import { isInDeck } from "./shared/deck_slides.mjs";
import { isLayerLocked } from "./shared/board_layers.mjs";
import { pictureIn } from "./shared/names.mjs";
import { settingsOf } from "./shared/board_settings.mjs";
import { leavingOf } from "./shared/frames.mjs";
import { FRAME_TITLE_SIZE, fillColor, partsOf, THEMES } from "./shared/draw.mjs";
import { LIGHT_LETTERS, lettersOn } from "./shared/colors.mjs";
import { boundsForDrawing } from "./shared/svg.mjs";
import { FONT_FAMILY, wrapClamped } from "./shared/text.mjs";
import { dependsOn } from "./shared/widgets.mjs";
import { isFoldedAway } from "./shared/widget_mind.mjs";
import { readPicture } from "./api.mjs";
import { paintParts, SMALLEST_LETTERS } from "./paint.mjs";
import { preferences, reducedMotion } from "./preferences.mjs";
import { Scene } from "./scene.mjs";
import { sparing } from "./sparing.mjs";
import { Tiles } from "./tiles.mjs";
import { readMovie } from "./gif.mjs";

// Every new scale makes the browser cut all letters again, and a pinch has a new scale in each frame. While the scale changes, letters too
// small to read are left out, and each late frame leaves out larger ones; when the scale stands still, all of them are back.
// (Ready pictures of the texts were tried: making them costs more than it saves.)
const SMALLEST_WHILE_ZOOMING = 7;
const LARGEST_LEFT_OUT = 16;
const LATE_FRAME_MS = 25;
const ZOOM_SETTLED_MS = 120;
const PLAIN_BELOW = 14;
const DOT_STEP = 26;
const MOVE_MS = 250;
const GLIDE = 0.22;
const PIN_PIXELS = 34;
const LARGEST_EXPORT = 8000;
const MANY_ON_MINIMAP = 4000;
const LARGEST_RATIO = 2;
const NO_NAME_COLOR = "#868e96";
const PERSON_COLORS = ["#e8590c", "#2f9e44", "#7048e8", "#d6336c", "#0c8599", "#1c7ed6", "#e03131"];

export const personColor = name => PERSON_COLORS[[...String(name)].reduce((sum, letter) => sum + letter.charCodeAt(0),
  0) % PERSON_COLORS.length];

// A turned object is painted straight on a turned sheet.
function turned(context, object, paint) {
  if (!object.angle) {
    paint();
    return;
  }
  const [x, y] = centerOf(boundsOf(object));
  context.save();
  context.translate(x, y);
  context.rotate(object.angle * Math.PI / 180);
  context.translate(-x, -y);
  paint();
  context.restore();
}

const NOWHERE = Object.freeze({ x: 1e12, y: 1e12, width: 0, height: 0 });

// The parts are counted when they are painted for the first time: of a large board most things are never seen near.
class Drawing {
  constructor(view, object, about) {
    Object.assign(this, about);
    this.view = view;
    this.object = object;
  }

  // Whether the words are already laid out into lines: that is the dear part of painting a thing for the first time.
  get isReady() {
    return !!this.known;
  }

  get parts() {
    this.known ??= this.view.partsFor(this.object);
    return this.known;
  }
}

export class BoardView {
  constructor(canvas, store) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.store = store;
    this.camera = { x: 0, y: 0, zoom: 1 };
    this.facts = new Map();
    this.factsVersion = 0;
    this.drawn = new WeakMap();
    this.pictures = new Map();
    this.playing = new Map();
    this.cursors = new Map();
    this.overlays = [];
    this.selection = new Set();
    this.hiddenId = "";
    this.grid = "dots";
    this.showsHidden = false;
    this.isDirty = true;
    this.zoomedAt = -Infinity;
    this.drawnAt = 0;
    this.smallest = SMALLEST_LETTERS;
    this.reducedMotion = reducedMotion;
    this.stop = new AbortController();
    this.scene = new Scene(this);
    this.tiles = new Tiles(this);
    this.takeLook();
    preferences.addEventListener("change", () => {
      this.takeLook();
      this.drawn = new WeakMap();
      this.invalidate();
    }, { signal: this.stop.signal });
    store.addEventListener("objects", ({ detail }) => {
      this.scene.changed(detail?.ids);
      if (this.groundColor !== settingsOf(store.objects).color) {
        this.takeLook();
        this.drawn = new WeakMap();
      }
      this.invalidate();
    });
    store.addEventListener("people", () => this.placeCursors());
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
    const frame = () => {
      if (this.stop.signal.aborted) {
        return;
      }
      if (this.isDirty || (this.smallest > SMALLEST_LETTERS && !this.isZooming)) {
        this.isDirty = false;
        this.draw();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  close() {
    this.stop.abort();
    this.observer.disconnect();
    clearTimeout(this.movieTimer);
    this.pictures.forEach(entry => {
      entry.image?.close();
      entry.movie?.close();
    });
  }

  // What the person chose for all boards: theme, signs on colours, cursors of the others.
  takeLook() {
    // Letters on the board itself follow its own colour, whatever theme the person has chosen.
    this.groundColor = settingsOf(this.store.objects).color;
    const isDark = this.groundColor ? lettersOn(fillColor(this.groundColor)) === LIGHT_LETTERS : preferences.isDark;
    this.theme = isDark ? THEMES.dark : THEMES.light;
    this.marksColors = preferences.get("marksColors");
    this.showsCursors = preferences.get("showsCursors");
  }

  invalidate() {
    this.isDirty = true;
  }

  resize() {
    const box = this.canvas.getBoundingClientRect();
    this.ratio = sparing.isOn ? 1 : Math.min(LARGEST_RATIO, devicePixelRatio || 1);
    this.width = box.width;
    this.height = box.height;
    this.left = box.left;
    this.top = box.top;
    this.canvas.width = Math.round(box.width * this.ratio);
    this.canvas.height = Math.round(box.height * this.ratio);
    this.isDirty = false;
    this.draw();
  }

  // ---------------------------------------------------------------- camera

  toWorld(x, y) {
    return [this.camera.x + (x - this.left) / this.camera.zoom, this.camera.y + (y - this.top) / this.camera.zoom];
  }

  toScreen(x, y) {
    return [(x - this.camera.x) * this.camera.zoom + this.left, (y - this.camera.y) * this.camera.zoom + this.top];
  }

  get visibleArea() {
    return { x: this.camera.x, y: this.camera.y, width: this.width / this.camera.zoom, height: this.height / this.camera.zoom };
  }

  // holdCamera(camera) -> camera: a group of a meeting that stays in its own frame (meeting_groups.mjs).
  moveCamera(wanted) {
    const camera = this.holdCamera ? this.holdCamera(wanted) : wanted;
    cancelAnimationFrame(this.flight);
    if (camera.zoom !== this.camera.zoom) {
      this.zoomedAt = performance.now();
    }
    this.camera = camera;
    this.invalidate();
    this.onCamera && this.onCamera();
  }

  get isZooming() {
    return performance.now() - this.zoomedAt < ZOOM_SETTLED_MS;
  }

  panBy(screenX, screenY) {
    this.moveCamera({ ...this.camera, x: this.camera.x - screenX / this.camera.zoom, y: this.camera.y - screenY / this.camera.zoom });
  }

  // The point under the finger stays under the finger.
  zoomAt(x, y, factor) {
    const zoom = Math.min(BOARD_RULES.zoomMax, Math.max(BOARD_RULES.zoomMin, this.camera.zoom * factor));
    const [worldX, worldY] = this.toWorld(x, y);
    this.moveCamera({ zoom, x: worldX - (x - this.left) / zoom, y: worldY - (y - this.top) / zoom });
  }

  zoomCenter(factor) {
    this.zoomAt(this.left + this.width / 2, this.top + this.height / 2, factor);
  }

  flyTo(wanted) {
    const target = this.holdCamera ? this.holdCamera(wanted) : wanted;
    if (this.reducedMotion.matches) {
      this.moveCamera(target);
      return;
    }
    const from = this.camera;
    const startedAt = performance.now();
    const tick = now => {
      const progress = Math.min(1, (now - startedAt) / MOVE_MS);
      const eased = 1 - (1 - progress) ** 3;
      const zoom = from.zoom * (target.zoom / from.zoom) ** eased;
      const mix = (start, end) => start + (end - start) * eased;
      const middleX = mix(from.x + this.width / 2 / from.zoom, target.x + this.width / 2 / target.zoom);
      const middleY = mix(from.y + this.height / 2 / from.zoom, target.y + this.height / 2 / target.zoom);
      this.zoomedAt = from.zoom === target.zoom ? this.zoomedAt : now;
      this.camera = progress === 1 ? target : { zoom, x: middleX - this.width / 2 / zoom, y: middleY - this.height / 2 / zoom };
      this.invalidate();
      this.onCamera && this.onCamera();
      if (progress < 1) {
        this.flight = requestAnimationFrame(tick);
      }
    };
    cancelAnimationFrame(this.flight);
    this.flight = requestAnimationFrame(tick);
  }

  // Bars lie over the canvas, so "the whole screen" is what they leave free. bottom: one more thing in the way, such as a sheet.
  cameraFor(bounds, { margin = 40, bottom = 0, largest = 1.5, isBare = false } = {}) {
    const bars = isBare ? { top: 0, left: 0, bottom } : this.width < 700
      ? { top: 60, left: 0, bottom: Math.max(62, bottom) } : { top: 66, left: 66, bottom };
    const wide = Math.max(60, this.width - margin * 2 - bars.left);
    const high = Math.max(60, this.height - margin * 2 - bars.top - bars.bottom);
    const zoom = Math.max(BOARD_RULES.zoomMin, Math.min(wide / bounds.width, high / bounds.height, largest));
    return {
      zoom, x: bounds.x + bounds.width / 2 - (this.width + bars.left) / 2 / zoom,
        y: bounds.y + bounds.height / 2 - (this.height + bars.top - bars.bottom) / 2 / zoom,
    };
  }

  contentBounds() {
    return this.scene.bounds();
  }

  fitAll({ isInstant = false } = {}) {
    const content = this.contentBounds() || { x: -400, y: -300, width: 800, height: 600 };
    const camera = this.cameraFor(content, { margin: this.width < 700 ? 16 : 30, largest: 1 });
    if (isInstant) {
      this.moveCamera(camera);
    } else {
      this.flyTo(camera);
    }
  }

  // ---------------------------------------------------------------- objects

  // One format alone (scheme_focus.mjs); "" shows the whole board again.
  showOnly(id) {
    this.onlyId = id;
    this.sorted = null;
    this.invalidate();
  }

  isHere(object) {
    this.scene.layers();
    return !this.scene.only || this.scene.only.has(object.id);
  }

  // Everything that is shown, in the order of painting (scene.mjs). Another rule who is shown is told by `view.sorted = null`.
  layers() {
    return this.scene.layers();
  }

  get sorted() {
    return this.scene.list;
  }

  set sorted(_) {
    this.scene.forget();
    this.tiles.staleAll();
  }

  // What to paint for an object. An object never changes in place, so the object itself is the key; a connector also looks at its two ends.
  drawingOf(object) {
    const { objects } = this.store;
    const from = object.fromId && objects.get(object.fromId);
    const to = object.toId && objects.get(object.toId);
    const source = dependsOn(object, objects);
    const known = this.drawn.get(object);
    const isCard = object.type === "card" || object.type === "wiki";
    // A line with bridges looks at all other lines, so it is counted anew whenever the board changes.
    const board = object.jumps ? this.scene.revision : null;
    if (known && known.from === from && known.to === to && known.source === source && known.board === board
      && (!isCard || known.factsVersion === this.factsVersion)) {
      return known;
    }
    const drawing = new Drawing(this, object, { from, to, source, board, factsVersion: this.factsVersion,
      bounds: boundsForDrawing(object, objects) });
    this.drawn.set(object, drawing);
    return drawing;
  }

  // The same without memory: for an object that is being typed on right now.
  partsFor(object, theme = this.theme) {
    return partsOf(object, { objects: this.store.objects, theme, facts: this.facts, today: localDay(), hidesAuthors: this.hidesAuthors,
      marksColors: this.marksColors });
  }

  // A comment pin keeps its size on the screen; its tail stays on the place it was put on.
  pinBounds(pin) {
    const side = PIN_PIXELS / this.camera.zoom;
    return { x: pin.x, y: pin.y - side, width: side, height: side };
  }

  isPinShown(pin) {
    const about = pin.part && this.store.objects.get(pin.target);
    // A talk about a row of data stands in the window of the row, not on the board.
    return pin.type === "comment" && !this.hidesTalk && pin.part !== "record"
      && (!pin.resolved || this.showsResolved || this.selection.has(pin.id))
      && !(about?.type === "mindmap" && isFoldedAway(about, pin.part));
  }

  pictureOf(id) {
    const known = this.pictures.get(id);
    if (known) {
      return known.movie && this.isPlaying(id) ? this.movingImage(known.movie) : known.image;
    }
    // Pictures the page paints itself, "synced:…", are put there by whoever paints them.
    if (id.includes(":")) {
      return null;
    }
    const entry = { image: null, movie: null };
    this.pictures.set(id, entry);
    readPicture(id).then(async blob => {
      entry.image = await createImageBitmap(blob);
      this.invalidate();
      entry.movie = await readMovie(blob).catch(() => null);
      if (entry.movie) {
        this.invalidate();
        this.onMovie?.();
      }
    }).catch(() => setTimeout(() => this.pictures.delete(id), 15000));
    return null;
  }

  // ---------------------------------------------------------------- moving pictures

  isMovie(id) {
    return !!this.pictures.get(id)?.movie;
  }

  // The button on the picture is stronger than the setting for all pictures.
  isPlaying(id) {
    return this.playing.get(id) ?? (preferences.get("playsGifs") && !this.reducedMotion.matches);
  }

  playMovie(id, isOn) {
    this.playing.set(id, isOn);
    this.invalidate();
  }

  // The next frame of the picture asks for the next drawing, so a board without moving pictures on the screen stays asleep.
  movingImage(movie) {
    const now = performance.now();
    const { image, next } = movie.frameAt(now);
    if (!this.movieTimer || now + next < this.movieDue) {
      clearTimeout(this.movieTimer);
      this.movieDue = now + next;
      this.movieTimer = setTimeout(() => {
        this.movieTimer = 0;
        this.invalidate();
      }, next);
    }
    return image;
  }

  // The topmost object at a point of the board. A frame is taken by its title or edge: its inside is free for panning and selecting.
  objectAt(x, y, { tolerance = 6, accepts = () => true } = {}) {
    const reach = tolerance / this.camera.zoom;
    // The name of a frame keeps its size on the screen, so far from the board it stands high above the frame.
    const around = growBounds({ x, y, width: 0, height: 0 }, Math.max(reach + 12, 34 / Math.min(1, this.camera.zoom) + reach));
    const layers = this.scene.inArea(around);
    const pin = [...this.scene.pins].filter(object => this.isPinShown(object) && accepts(object)
      && holdsPoint(growBounds(this.pinBounds(object), reach / 2), x, y)).sort(this.scene.order).at(-1);
    if (pin) {
      return pin;
    }
    for (let i = layers.length - 1; i >= 0; i--) {
      const object = layers[i];
      if (object.type === "comment" || isLayerLocked(object, this.store.objects)) {
        continue;
      }
      const drawing = this.drawingOf(object);
      if (!accepts(object) || !drawing.bounds || !holdsPoint(growBounds(drawing.bounds, reach + 12), x, y)) {
        continue;
      }
      const isHit = object.type === "frame" ? this.isOnFrame(object, x, y, reach) : hits(object, x, y, reach, this.store.objects);
      if (isHit) {
        return object;
      }
    }
    return null;
  }

  isOnFrame(frame, x, y, reach) {
    // A slide is a card: it is taken anywhere, the deck writes its name.
    if (isInDeck(frame, this.store.objects)) {
      return holdsPoint(boundsOf(frame), x, y);
    }
    const title = { x: frame.x, y: frame.y - 34 / Math.min(1, this.camera.zoom), width: frame.width,
      height: 34 / Math.min(1, this.camera.zoom) };
    const outer = holdsPoint(growBounds(boundsOf(frame), reach), x, y);
    const inner = holdsPoint(growBounds(boundsOf(frame), -reach), x, y);
    return holdsPoint(title, x, y) || (outer && !inner);
  }

  // Pins lie outside of the net of cells: their size does not follow the scale.
  withPins(objects) {
    return objects === this.scene.list ? objects : [...objects, ...this.scene.pins];
  }

  // share: 0 = everything the box touches, 0.9 = only what it covers almost whole ("Точный выбор").
  objectsIn(area, { share = 0 } = {}) {
    return this.withPins(this.scene.inArea(area)).filter(object => {
      const { bounds } = this.drawingOf(object);
      return bounds && touches(bounds, area) && !isLayerLocked(object, this.store.objects)
        && (!share || coveredShare(bounds, area) >= share)
        && (object.type !== "frame" || holdsPoint(area, object.x, object.y));
    });
  }

  // ---------------------------------------------------------------- painting

  draw() {
    const { context, camera, ratio, theme } = this;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = this.ground;
    context.fillRect(0, 0, this.width, this.height);
    this.drawGrid();
    const area = this.visibleArea;
    const { zoom } = camera;
    const transform = () => context.setTransform(zoom * ratio, 0, 0, zoom * ratio, -camera.x * zoom * ratio, -camera.y * zoom * ratio);
    this.smallest = this.smallestLetters();
    const paint = { zoom, pictures: id => this.pictureOf(id), smallest: this.smallest };
    this.paintNow = paint;
    if (this.tiles.isWanted(area)) {
      this.tiles.draw(area);
      transform();
    } else {
      transform();
      for (const object of this.scene.inArea(area)) {
        if (object.type !== "comment" && touches(this.drawingOf(object).bounds || NOWHERE, area)) {
          this.paintObject(context, object, paint);
        }
      }
    }
    const titles = [...this.scene.frames].filter(frame => touches(this.drawingOf(frame).bounds, area)
      && !isInDeck(frame, this.store.objects));
    const pins = [...this.scene.pins].filter(pin => touches(growBounds(this.pinBounds(pin), PIN_PIXELS / zoom), area));
    context.setLineDash([]);
    pins.filter(pin => this.isPinShown(pin)).sort(this.scene.order).forEach(pin => this.drawPin(pin, paint));
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    titles.forEach(frame => this.drawTitle(frame));
    this.overlays.forEach(overlay => overlay(context, this));
    this.drawCursors();
    this.onDraw && this.onDraw();
  }

  // So small on the screen that a box says the same.
  isPlain({ type, width, height }, zoom) {
    return type !== "frame" && type !== "connector" && type !== "pen" && Math.max(width, height) * zoom < PLAIN_BELOW;
  }

  // One thing on a sheet whose units are those of the board: here and on a tile (tiles.mjs).
  paintObject(context, object, paint) {
    if (this.isPlain(object, paint.zoom)) {
      this.drawPlain(object, context);
      return;
    }
    const { parts } = this.drawingOf(object);
    const isTyped = object.id === this.hiddenId;
    const shown = isTyped ? parts.filter(part => part.path && object.type !== "connector") : parts;
    const alpha = (object.opacity ?? 1) * (object.hidden ? 0.35 : 1) * (this.fades?.(object) ? 0.15 : 1);
    turned(context, object, () => paintParts(context, shown, { ...paint, alpha }));
  }

  // The colour of this board, the same for everybody; without one the theme says it.
  get ground() {
    const { color } = settingsOf(this.store.objects);
    return color ? fillColor(color) : this.theme.board;
  }

  smallestLetters() {
    const now = performance.now();
    this.frameMs = now - this.drawnAt;   // page_health.mjs
    const isLate = this.frameMs > LATE_FRAME_MS;
    this.drawnAt = now;
    if (!this.isZooming) {
      return SMALLEST_LETTERS;
    }
    const before = Math.max(SMALLEST_WHILE_ZOOMING, this.smallest);
    return this.smallest > SMALLEST_LETTERS && isLate ? Math.min(LARGEST_LEFT_OUT, before * 1.3) : before;
  }

  drawPin(pin, paint) {
    const { context, camera, ratio } = this;
    const scale = PIN_PIXELS / pin.height * ratio;
    context.setTransform(scale, 0, 0, scale, (pin.x - camera.x) * camera.zoom * ratio - pin.x * scale,
      (pin.y - camera.y) * camera.zoom * ratio - (pin.y + pin.height) * scale);
    paintParts(context, this.drawingOf(pin).parts, { ...paint, zoom: 1, smallest: SMALLEST_LETTERS });
  }

  drawPlain(object, context = this.context) {
    const { theme } = this;
    if (object.type === "text") {
      context.globalAlpha = 0.25;
      context.fillStyle = theme.ink;
    } else {
      context.fillStyle = object.type === "picture" ? theme.muted : fillColor(object.color
        || (object.type === "sticky" ? "yellow" : "gray"));
    }
    context.fillRect(object.x, object.y, object.width, object.height);
    context.globalAlpha = 1;
  }

  // Dots, lines or nothing: the choice of the person, kept in this browser.
  drawGrid() {
    const { context, camera, theme, grid } = this;
    if (grid === "none") {
      return;
    }
    let step = BOARD_RULES.grid;
    while (step * camera.zoom < DOT_STEP) {
      step *= 2;
    }
    const size = step * camera.zoom;
    const startX = -((camera.x * camera.zoom) % size + size) % size;
    const startY = -((camera.y * camera.zoom) % size + size) % size;
    context.fillStyle = theme.dot;
    context.globalAlpha = grid === "lines" ? 0.55 : 1;
    for (let x = startX; x < this.width; x += size) {
      if (grid === "lines") {
        context.fillRect(x, 0, 1, this.height);
        continue;
      }
      for (let y = startY; y < this.height; y += size) {
        context.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
      }
    }
    for (let y = startY; grid === "lines" && y < this.height; y += size) {
      context.fillRect(0, y, this.width, 1);
    }
    context.globalAlpha = 1;
  }

  drawTitle(frame) {
    const { context, camera, theme } = this;
    const width = frame.width * camera.zoom;
    if (width < 44 || frame.id === this.hiddenId) {
      return;
    }
    const size = Math.max(12, Math.min(22 * camera.zoom, 30));
    const [text] = wrapClamped(frame.text || "", width, size, 1, true);
    context.fillStyle = this.selection.has(frame.id) ? theme.accent : theme.muted;
    context.font = `600 ${size}px ${FONT_FAMILY}`;
    context.textAlign = "left";
    context.fillText(text, (frame.x - camera.x) * camera.zoom + 2, (frame.y - camera.y) * camera.zoom - size * 0.45);
  }

  placeCursors() {
    const present = new Set(this.store.people.map(person => person.client));
    this.store.people.forEach(({ client, name, ...place }) => {
      const known = this.cursors.get(client) || { x: place.x, y: place.y };
      this.cursors.set(client, { ...known, name, toX: place.x, toY: place.y });
    });
    this.cursors.forEach((_, client) => present.has(client) || this.cursors.delete(client));
    this.invalidate();
  }

  drawCursors() {
    if (!this.showsCursors) {
      return;
    }
    const { context, camera } = this;
    let isMoving = false;
    this.cursors.forEach(cursor => {
      if (!Number.isFinite(cursor.toX)) {
        return;
      }
      const glide = sparing.isOn || this.reducedMotion.matches || !Number.isFinite(cursor.x) ? 1 : GLIDE;
      cursor.x = (cursor.x ?? cursor.toX) + (cursor.toX - (cursor.x ?? cursor.toX)) * glide;
      cursor.y = (cursor.y ?? cursor.toY) + (cursor.toY - (cursor.y ?? cursor.toY)) * glide;
      isMoving = isMoving || Math.hypot(cursor.toX - cursor.x, cursor.toY - cursor.y) * camera.zoom > 0.5;
      const x = (cursor.x - camera.x) * camera.zoom;
      const y = (cursor.y - camera.y) * camera.zoom;
      const color = this.hidesNames ? NO_NAME_COLOR : personColor(cursor.name);
      context.fillStyle = color;
      context.strokeStyle = "#ffffff";
      context.lineWidth = 1.5;
      const arrow = new Path2D(`M${x} ${y}l5 15l3.4-6.2l6.8-1.6z`);
      context.fill(arrow);
      context.stroke(arrow);
      if (this.hidesNames) {
        return;
      }
      context.font = `600 12px ${FONT_FAMILY}`;
      context.textAlign = "left";
      const width = context.measureText(cursor.name).width + 12;
      context.beginPath();
      context.roundRect(x + 12, y + 14, width, 20, 6);
      context.fillStyle = color;
      context.fill();
      context.fillStyle = "#ffffff";
      context.fillText(cursor.name, x + 18, y + 28);
    });
    if (isMoving) {
      this.invalidate();
    }
  }

  // The minimap shows plain boxes only; it is painted after the board and never slows a drag.
  drawMinimap(canvas) {
    const context = canvas.getContext("2d");
    const { width, height } = canvas;
    const content = this.contentBounds();
    context.fillStyle = this.theme.card;
    context.fillRect(0, 0, width, height);
    const view = this.visibleArea;
    const all = growBounds(content ? uniteBounds([content, view]) : view, 20);
    const scale = Math.min(width / all.width, height / all.height);
    const place = { scale, x: all.x - (width / scale - all.width) / 2, y: all.y - (height / scale - all.height) / 2 };
    const { rough } = this.tiles;
    if (rough && this.layers().length > MANY_ON_MINIMAP) {
      const { area } = rough;
      context.drawImage(rough.canvas, (area.x - place.x) * scale, (area.y - place.y) * scale, area.width * scale, area.height * scale);
    } else {
      this.drawBoxes(context, place);
    }
    context.strokeStyle = this.theme.accent;
    context.lineWidth = 2 * (canvas.width / canvas.clientWidth || 1);
    context.strokeRect((view.x - place.x) * scale, (view.y - place.y) * scale, view.width * scale, view.height * scale);
    return place;
  }

  drawBoxes(context, { x, y, scale }) {
    for (const object of this.layers()) {
      if (isSolid(object)) {
        context.fillStyle = object.type === "frame" ? this.theme.sheetLine : fillColor(object.color || "gray");
        context.globalAlpha = object.type === "frame" ? 0.5 : 1;
        context.fillRect((object.x - x) * scale, (object.y - y) * scale, Math.max(1.5, object.width * scale),
          Math.max(1.5, object.height * scale));
      }
    }
    context.globalAlpha = 1;
  }

  // side: the longest side of the picture in pixels. isClear: without the colour of the board behind. isLight: for paper, always light.
  // opened: closed frames a person has let out; the others are not on the picture (closed_ticks.mjs).
  async toPicture(area, { type = "image/png", side = 0, isClear = false, ids = null, isLight = false, opened = [] } = {}) {
    const theme = isLight ? THEMES.light : this.theme;
    const { objects: left } = leavingOf(this.store.objects, opened);
    const objects = this.layers().filter(object => object.type !== "comment" && left.has(object.id) && (!ids || ids.has(object.id))
      && touches(this.drawingOf(object).bounds || { x: 1e9, y: 1e9, width: 0, height: 0 }, area));
    await Promise.all(objects.map(pictureIn).filter(file => file && !(this.pictures.get(file) || {}).image)
      .map(async file => this.pictures.set(file, { image: await createImageBitmap(await readPicture(file)) })));
    const longest = Math.max(area.width, area.height);
    const scale = side ? Math.min(side, LARGEST_EXPORT) / longest : Math.min(2, LARGEST_EXPORT / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(area.width * scale);
    canvas.height = Math.ceil(area.height * scale);
    const context = canvas.getContext("2d");
    if (!isClear) {
      context.fillStyle = settingsOf(this.store.objects).color ? this.ground : theme.board;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale);
    for (const object of objects) {
      turned(context, object, () => paintParts(context, theme === this.theme ? this.drawingOf(object).parts : this.partsFor(object, theme),
        { zoom: 1, pictures: id => this.pictures.get(id)?.image, alpha: object.opacity ?? 1 }));
      if (object.type === "frame" && !isInDeck(object, this.store.objects)) {
        context.setLineDash([]);
        context.fillStyle = theme.muted;
        context.font = `600 ${FRAME_TITLE_SIZE}px ${FONT_FAMILY}`;
        context.textAlign = "left";
        context.fillText(wrapClamped(object.text || "", object.width, FRAME_TITLE_SIZE, 1, true)[0], object.x + 2, object.y - 10);
      }
    }
    return new Promise(resolve => canvas.toBlob(resolve, type));
  }
}

// A line may be flat: its width or height is zero, so sides are compared, not areas.
function coveredShare(bounds, area) {
  const along = (start, size, from, length) => (size < 1 ? Number(start >= from && start <= from + length)
    : Math.max(0, Math.min(start + size, from + length) - Math.max(start, from)) / size);
  return along(bounds.x, bounds.width, area.x, area.width) * along(bounds.y, bounds.height, area.y, area.height);
}

function localDay() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
