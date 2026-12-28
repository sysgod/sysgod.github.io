// What a hand does on the canvas: choose, drag, resize, connect, draw, type. Mouse, pen and touch come through pointer events.
// Spec BD-01 §6: on touch one finger moves the canvas and drags a chosen object, two fingers zoom.
import {
  BOARD_RULES, changeFor, createObject, DEFAULTS, isSolid, MAX_VOTES, newObjectId, shortText, topLayer, voterOf,
} from "./shared/objects.mjs";
import {
  alignObjects, boundsOf, centerOf, distributeObjects, growBounds, holds, holdsPoint, looseEnds, routeConnector, simplifyStroke, snapBounds,
    touches, uniteBounds,
} from "./shared/geometry.mjs";
import { carriedWith, frameAt, shiftChanges, tidyPlaces } from "./shared/layout.mjs";
import { strongColor, textHeight } from "./shared/draw.mjs";
import { FONT_FAMILY, LINE_HEIGHT } from "./shared/text.mjs";
import { layPictures, picturesIn } from "./pictures.mjs";

const DRAG_STARTS_AT = { mouse: 3, pen: 4, touch: 8 };
const HANDLE_REACH = { mouse: 10, pen: 14, touch: 22 };
const DOT_DISTANCE = 22;
const SMALLEST_SIDE = 20;
const LONG_PRESS_MS = 450;
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_REACH = 24;
const COPY_TYPE = "application/x-studio-boards";
const EDITABLE = ["sticky", "text", "shape", "frame", "connector", "link"];
const KEEPS_SHAPE = ["sticky", "picture"];
const CORNERS = [["left", "top"], ["right", "top"], ["right", "bottom"], ["left", "bottom"]];
const STROKE_NUMBERS = 6000;
const FREE_RINGS = 40;
const KEY_TOOL = {
  KeyV: "select", KeyH: "hand", KeyN: "sticky", KeyT: "text", KeyS: "shape", KeyL: "connector", KeyF: "frame", KeyP: "pen", KeyM: "marker",
    KeyE: "eraser", KeyC: "comment",
};
const STAYS_ON = ["pen", "marker", "eraser", "vote", "hand"];

const boxBetween = (x, y, toX, toY) => ({ x: Math.min(x, toX), y: Math.min(y, toY), width: Math.abs(toX - x), height: Math.abs(toY - y) });
const rounded = bounds => Object.fromEntries(Object.entries(bounds).map(([name, value]) => [name, Math.round(value)]));

export class BoardTools extends EventTarget {
  constructor(view, store, stage) {
    super();
    this.view = view;
    this.store = store;
    this.stage = stage;
    this.tool = "select";
    this.options = {
      sticky: { color: "yellow" }, shape: { shape: "rounded", color: "white" }, connector: { style: "elbow" },
        pen: { color: "black", lineWidth: 4 },
      marker: { color: "yellow", lineWidth: 18 },
    };
    this.pointers = new Map();
    this.action = null;
    this.guides = [];
    this.isAdding = false;
    this.pasteCount = 0;
    this.stop = new AbortController();
    const { signal } = this.stop;
    const listen = (target, name, run, more = {}) => target.addEventListener(name, run.bind(this), { signal, ...more });
    listen(view.canvas, "pointerdown", this.down);
    listen(view.canvas, "pointermove", this.move);
    listen(view.canvas, "pointerup", this.up);
    listen(view.canvas, "pointercancel", this.cancelAll);
    // After a touch the browser sends a late mouse press. By then the canvas may have moved, the press lands beside the open editor, takes
    // its focus and closes it, so a new sticky lost its words on phones (2026-12-28). The press is dropped here and not in "touchend":
    // Chrome waits for a listener that may cancel a touch on every move of the finger, and panning fell from 60 to 30 frames.
    listen(window, "pointerdown", () => {
      this.isLatePressDue = false;
    }, { capture: true });
    for (const name of ["mousedown", "mouseup", "click"]) {
      listen(window, name, this.dropLatePress, { capture: true });
    }
    listen(view.canvas, "wheel", this.wheel, { passive: false });
    listen(view.canvas, "dblclick", event => event.preventDefault());
    listen(view.canvas, "contextmenu", this.contextMenu);
    listen(window, "keydown", this.keyDown);
    listen(window, "keyup", this.keyUp);
    listen(window, "pagehide", this.commitText);
    listen(document, "copy", event => this.copy(event));
    listen(document, "cut", event => this.copy(event) && this.remove());
    listen(document, "paste", this.paste);
    listen(store, "objects", this.dropGone);
    view.overlays.push(context => this.draw(context));
  }

  close() {
    this.commitText();
    this.stop.abort();
  }

  emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  // ---------------------------------------------------------------- choosing

  get selection() {
    return this.view.selection;
  }

  get selected() {
    return [...this.selection].map(id => this.store.objects.get(id)).filter(Boolean);
  }

  select(ids, { isAlone = false } = {}) {
    const chosen = new Set(ids);
    if (!isAlone) {
      const groups = new Set([...chosen].map(id => this.store.objects.get(id)?.group).filter(Boolean));
      if (groups.size) {
        this.store.objects.forEach(object => groups.has(object.group) && chosen.add(object.id));
      }
    }
    this.view.selection = chosen;
    if (!chosen.size) {
      this.isAdding = false;
    }
    this.view.invalidate();
    this.emit("selection");
  }

  toggle(id) {
    const chosen = new Set(this.selection);
    const group = this.store.objects.get(id)?.group;
    const together = group ? [...this.store.objects.values()].filter(object => object.group === group).map(object => object.id) : [id];
    together.forEach(member => (this.selection.has(id) ? chosen.delete(member) : chosen.add(member)));
    this.select(chosen, { isAlone: true });
  }

  dropGone() {
    const alive = [...this.selection].filter(id => this.store.objects.has(id));
    if (alive.length !== this.selection.size) {
      this.select(alive, { isAlone: true });
    } else if (this.selection.size && !this.action) {
      this.emit("selection");
    }
    if (this.editing && !this.store.objects.has(this.editing.id)) {
      this.closeEditor();
    }
  }

  setTool(tool, options = {}) {
    this.commitText();
    if (!this.store.canEdit && !["select", "hand", "comment", "vote"].includes(tool)) {
      return;
    }
    this.tool = tool;
    this.pendingStart = null;
    if (this.options[tool]) {
      Object.assign(this.options[tool], options);
    }
    if (tool !== "select") {
      this.select([]);
    }
    this.view.canvas.dataset.tool = tool;
    this.view.invalidate();
    this.emit("tool");
  }

  // ---------------------------------------------------------------- pointers

  dropLatePress(event) {
    if (this.isLatePressDue) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  down(event) {
    if (this.editing) {
      this.commitText();
    }
    document.activeElement?.blur?.();
    this.view.canvas.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, [event.clientX, event.clientY]);
    clearTimeout(this.longPress);
    if (this.pointers.size === 2) {
      this.action?.cancel?.();
      this.action = this.beginPinch();
      return;
    }
    if (this.pointers.size > 2) {
      return;
    }
    const start = { x: event.clientX, y: event.clientY, world: this.view.toWorld(event.clientX, event.clientY), kind: event.pointerType
      || "mouse", event };
    const isPan = event.button === 1 || event.button === 2 || this.isSpaceHeld || this.tool === "hand";
    this.start = start;
    this.hasMoved = false;
    this.action = isPan ? this.beginPan(start) : this.begin(start);
    if (start.kind !== "mouse" && this.tool === "select") {
      this.longPress = setTimeout(() => this.pressLong(start), LONG_PRESS_MS);
    }
  }

  move(event) {
    const world = this.view.toWorld(event.clientX, event.clientY);
    this.store.cursor = world;
    if (!this.pointers.has(event.pointerId)) {
      this.hover(event, world);
      return;
    }
    const before = this.pointers.get(event.pointerId);
    this.pointers.set(event.pointerId, [event.clientX, event.clientY]);
    if (!this.action) {
      return;
    }
    if (this.pointers.size === 1 && !this.hasMoved) {
      if (Math.hypot(event.clientX - this.start.x, event.clientY - this.start.y) < DRAG_STARTS_AT[this.start.kind]) {
        return;
      }
      this.hasMoved = true;
      clearTimeout(this.longPress);
    }
    this.action.move?.({ x: event.clientX, y: event.clientY, world, event, before });
  }

  up(event) {
    clearTimeout(this.longPress);
    this.isLatePressDue = event.pointerType === "touch";
    if (!this.pointers.delete(event.pointerId) || !this.action) {
      return;
    }
    const { action } = this;
    if (action.isPinch) {
      // The finger that stays goes on moving the canvas; it never drags an object by accident.
      this.action = this.pointers.size === 1 ? this.beginPan(null) : null;
      this.hasMoved = true;
      return;
    }
    this.action = null;
    this.guides = [];
    this.marquee = null;
    this.target = null;
    const point = { x: event.clientX, y: event.clientY, world: this.view.toWorld(event.clientX, event.clientY), event };
    if (this.hasMoved) {
      action.finish?.(point);
    } else {
      action.cancel?.();
      action.click?.(point);
    }
    this.view.invalidate();
    this.emit("selection");
  }

  cancelAll() {
    clearTimeout(this.longPress);
    this.action?.cancel?.();
    this.action = null;
    this.pointers.clear();
    this.guides = [];
    this.marquee = null;
    this.target = null;
    this.view.invalidate();
  }

  pressLong(start) {
    const object = this.view.objectAt(...start.world, { tolerance: HANDLE_REACH[start.kind] / 2 });
    if (!object || this.hasMoved || object.type === "comment") {
      return;
    }
    this.action = null;
    this.isAdding = true;
    if (!this.selection.has(object.id)) {
      this.toggle(object.id);
    }
    this.emit("selection");
  }

  hover(event, world) {
    if (event.pointerType === "touch") {
      return;
    }
    let cursor = { hand: "grab", select: "default", text: "text" }[this.tool] || "crosshair";
    if (this.isSpaceHeld) {
      cursor = "grab";
    } else if (this.tool === "select") {
      const handle = this.handleAt(event.clientX, event.clientY, "mouse");
      if (handle) {
        cursor = handle.cursor;
      } else if (this.view.objectAt(...world)) {
        cursor = "move";
      }
    }
    const target = this.tool === "connector" ? this.solidAt(world) : null;
    if (this.target !== target) {
      this.target = target;
      this.view.invalidate();
    }
    this.view.canvas.style.cursor = cursor;
    if (this.pendingStart) {
      this.pendingStart.toX = world[0];
      this.pendingStart.toY = world[1];
      this.view.invalidate();
    }
  }

  beginPan(start) {
    return {
      move: point => this.view.panBy(point.x - point.before[0], point.y - point.before[1]),
      click: point => {
        if (start && start.event.button === 0 && this.tool === "select") {
          this.tap(point, start);
        }
      },
    };
  }

  beginPinch() {
    const measure = () => {
      const [first, second] = [...this.pointers.values()];
      return { x: (first[0] + second[0]) / 2, y: (first[1] + second[1]) / 2,
        distance: Math.hypot(first[0] - second[0], first[1] - second[1]) || 1 };
    };
    let last = measure();
    return {
      isPinch: true,
      move: () => {
        const next = measure();
        this.view.panBy(next.x - last.x, next.y - last.y);
        this.view.zoomAt(next.x, next.y, next.distance / last.distance);
        last = next;
      },
    };
  }

  // A mouse wheel zooms, two fingers on a touchpad move the canvas, a pinch on a touchpad (comes as Ctrl + wheel) zooms.
  wheel(event) {
    event.preventDefault();
    const isWheel = event.deltaMode === 1 || (event.deltaX === 0 && Math.abs(event.deltaY) >= 80 && Number.isInteger(event.deltaY));
    if (event.ctrlKey || event.metaKey || (isWheel && !event.shiftKey)) {
      const strength = isWheel ? Math.sign(event.deltaY) * 0.18 : Math.max(-40, Math.min(40, event.deltaY)) * 0.012;
      this.view.zoomAt(event.clientX, event.clientY, Math.exp(-strength));
    } else {
      this.view.panBy(event.shiftKey ? -event.deltaY : -event.deltaX, event.shiftKey ? 0 : -event.deltaY);
    }
  }

  contextMenu(event) {
    event.preventDefault();
    if (this.hasMoved || event.pointerType === "touch") {
      return;
    }
    const world = this.view.toWorld(event.clientX, event.clientY);
    const object = this.view.objectAt(...world);
    if (object && !this.selection.has(object.id)) {
      this.select([object.id]);
    }
    this.emit("contextmenu", { x: event.clientX, y: event.clientY, object, world });
  }

  // ---------------------------------------------------------------- what a press begins

  begin(start) {
    const { tool } = this;
    if (tool === "select") {
      return this.beginSelect(start);
    }
    if (tool === "pen" || tool === "marker") {
      return this.beginStroke(start);
    }
    if (tool === "eraser") {
      return this.beginErase(start);
    }
    if (tool === "connector") {
      return this.beginConnector(start);
    }
    if (tool === "frame" || tool === "shape" || tool === "sticky" || tool === "text") {
      return this.beginCreate(start);
    }
    const isTouch = start.kind !== "mouse";
    const click = point => {
      const object = this.view.objectAt(...point.world, { tolerance: HANDLE_REACH[start.kind] / 2 });
      if (tool === "vote") {
        this.vote(object, 1);
      } else {
        const target = object && object.type !== "comment" ? object.id : "";
        this.setTool("select");
        this.emit("comment", { x: Math.round(point.world[0]), y: Math.round(point.world[1]), target, thread: object?.type === "comment"
          ? object.id : "" });
      }
    };
    return isTouch ? { ...this.beginPan(start), click } : { click, finish: click };
  }

  beginSelect(start) {
    const handle = this.handleAt(start.x, start.y, start.kind);
    if (handle) {
      return handle.begin(start);
    }
    const object = this.view.objectAt(...start.world, { tolerance: HANDLE_REACH[start.kind] / 2 });
    const isMouse = start.kind === "mouse";
    if (object && object.type !== "comment" && !object.locked && this.store.canEdit && (isMouse || this.selection.has(object.id))) {
      return this.beginDrag(start, object);
    }
    if (isMouse && !object) {
      return this.beginMarquee(start);
    }
    return this.beginPan(start);
  }

  // A press without a drag: choose, open a comment, or, the second time in a row, edit.
  tap(point, start) {
    const object = this.view.objectAt(...point.world, { tolerance: HANDLE_REACH[start.kind] / 2 });
    const now = performance.now();
    const isDouble = this.lastTap && now - this.lastTap.at < DOUBLE_TAP_MS
      && Math.hypot(point.x - this.lastTap.x, point.y - this.lastTap.y) < DOUBLE_TAP_REACH;
    this.lastTap = isDouble ? null : { at: now, x: point.x, y: point.y };
    if (object?.type === "comment") {
      this.emit("comment", { thread: object.id });
      return;
    }
    if (isDouble) {
      if (!object) {
        this.create("text", point.world);
      } else if (["card", "wiki", "link", "picture"].includes(object.type)) {
        this.emit("openlink", { object });
      } else {
        this.select([object.id], { isAlone: true });
        this.edit(object.id);
      }
      return;
    }
    if (point.event.shiftKey || this.isAdding) {
      if (object) {
        this.toggle(object.id);
      }
      return;
    }
    this.select(object ? [object.id] : []);
  }

  beginMarquee(start) {
    const before = start.event.shiftKey ? [...this.selection] : [];
    return {
      move: ({ world }) => {
        this.marquee = boxBetween(...start.world, ...world);
        this.select([...before, ...this.view.objectsIn(this.marquee).filter(object => object.type !== "comment").map(object => object.id)]);
      },
      click: point => this.tap(point, start),
    };
  }

  beginDrag(start, object) {
    const isCopy = start.event.altKey;
    let ids = null;
    let base = null;
    let bounds = null;
    let others = null;
    let changes = [];
    const prepare = () => {
      if (!this.selection.has(object.id)) {
        this.select(start.event.shiftKey ? [...this.selection, object.id] : [object.id]);
      }
      if (isCopy) {
        this.duplicate({ shift: 0 });
      }
      base = new Map(this.store.objects);
      ids = carriedWith(this.selected.filter(chosen => !chosen.locked).map(chosen => chosen.id), base);
      const solid = [...ids].map(id => base.get(id)).filter(isSolid);
      bounds = uniteBounds(solid.map(boundsOf));
      const near = growBounds(this.view.visibleArea, 0);
      others = [...base.values()].filter(other => isSolid(other) && other.type !== "pen" && !ids.has(other.id)
        && touches(boundsOf(other), near)).map(boundsOf);
    };
    return {
      move: ({ world, event }) => {
        if (!ids) {
          prepare();
        }
        let shiftX = world[0] - start.world[0];
        let shiftY = world[1] - start.world[1];
        if (event.shiftKey) {
          [shiftX, shiftY] = Math.abs(shiftX) > Math.abs(shiftY) ? [shiftX, 0] : [0, shiftY];
        }
        this.guides = [];
        if (bounds && !event.ctrlKey) {
          const snapped = snapBounds({ ...bounds, x: bounds.x + shiftX, y: bounds.y + shiftY }, others,
            BOARD_RULES.snapPixels / this.view.camera.zoom);
          shiftX += snapped.shiftX;
          shiftY += snapped.shiftY;
          this.guides = snapped.guides;
        }
        changes = shiftChanges(ids, shiftX, shiftY, base);
        this.store.preview(changes);
      },
      finish: () => {
        this.store.dropPreview();
        this.saveMoved(changes, ids);
      },
      cancel: () => ids && this.store.dropPreview(),
      click: point => this.tap(point, start),
    };
  }

  // After a move every object belongs to the frame it now lies in; what came along with its frame stays in it.
  saveMoved(changes, moved = new Set(changes.map(change => change.id))) {
    const next = new Map(this.store.objects);
    changes.forEach(({ id, set }) => next.has(id) && next.set(id, { ...next.get(id), ...set }));
    const loose = [...moved].filter(id => !moved.has(next.get(id)?.frame));
    this.store.edit([...changes, ...this.membership(loose, next)]);
  }

  membership(ids, objects) {
    return ids.map(id => objects.get(id)).filter(object => object && isSolid(object) && object.type !== "frame").flatMap(object => {
      const frame = frameAt(boundsOf(object), objects);
      const wanted = frame ? frame.id : null;
      return wanted === (object.frame ?? null) ? [] : [{ id: object.id, set: { frame: wanted } }];
    });
  }

  // ---------------------------------------------------------------- handles

  // Where the handles are now, in pixels of the screen.
  handles(kind) {
    if (!this.selection.size || !this.store.canEdit || this.tool !== "select" || this.editing) {
      return [];
    }
    const chosen = this.selected;
    if (chosen.length === 1 && chosen[0].type === "connector") {
      const route = chosen[0].locked ? null : routeConnector(chosen[0], this.store.objects);
      return route ? ["from", "to"].map(end => {
        const [x, y] = this.view.toScreen(...(end === "from" ? route.points[0] : route.points[route.points.length - 1]));
        return { x, y, isRound: true, cursor: "grab", begin: () => this.beginEnd(chosen[0], end) };
      }) : [];
    }
    const solid = chosen.filter(object => isSolid(object) && !object.locked);
    const bounds = uniteBounds(solid.map(boundsOf));
    if (!bounds) {
      return [];
    }
    const [left, top] = this.view.toScreen(bounds.x, bounds.y);
    const [right, bottom] = this.view.toScreen(bounds.x + bounds.width, bounds.y + bounds.height);
    const list = CORNERS.map(([horizontal, vertical]) => ({
      x: horizontal === "left" ? left : right, y: vertical === "top" ? top : bottom,
      cursor: (horizontal === "left") === (vertical === "top") ? "nwse-resize" : "nesw-resize",
      begin: start => this.beginResize(start, solid, bounds, horizontal, vertical),
    }));
    const isRoomy = right - left > 50 && bottom - top > 30;
    if (solid.length === 1 && solid[0].type !== "pen" && isRoomy) {
      const distance = DOT_DISTANCE + (kind === "touch" ? 6 : 0);
      const middleX = (left + right) / 2;
      const middleY = (top + bottom) / 2;
      for (const [side, x, y] of [["top", middleX, top - distance], ["right", right + distance, middleY],
        ["bottom", middleX, bottom + distance], ["left", left - distance, middleY]]) {
        list.push({ x, y, isDot: true, side, cursor: "crosshair", begin: start => this.beginConnector(start, { object: solid[0], side }) });
      }
    }
    return list;
  }

  handleAt(x, y, kind) {
    let nearest = null;
    for (const handle of this.handles(kind)) {
      const distance = Math.hypot(handle.x - x, handle.y - y);
      if (distance <= HANDLE_REACH[kind] && (!nearest || distance < nearest.distance)) {
        nearest = { ...handle, distance };
      }
    }
    return nearest;
  }

  beginResize(start, objects, bounds, horizontal, vertical) {
    const isAlone = objects.length === 1;
    const keepsShape = !isAlone || KEEPS_SHAPE.includes(objects[0].type);
    let changes = [];
    return {
      move: ({ world, event }) => {
        const directionX = horizontal === "left" ? -1 : 1;
        const directionY = vertical === "top" ? -1 : 1;
        let width = Math.max(SMALLEST_SIDE, bounds.width + (world[0] - start.world[0]) * directionX);
        let height = Math.max(SMALLEST_SIDE, bounds.height + (world[1] - start.world[1]) * directionY);
        if (keepsShape !== event.shiftKey) {
          const scale = Math.max(width / bounds.width, height / bounds.height);
          width = bounds.width * scale;
          height = bounds.height * scale;
        }
        const x = horizontal === "left" ? bounds.x + bounds.width - width : bounds.x;
        const y = vertical === "top" ? bounds.y + bounds.height - height : bounds.y;
        const scaleX = width / bounds.width;
        const scaleY = height / bounds.height;
        changes = objects.map(object => {
          const set = rounded({
            x: x + (object.x - bounds.x) * scaleX, y: y + (object.y - bounds.y) * scaleY, width: Math.max(1, object.width * scaleX),
            height: Math.max(1, object.height * scaleY),
          });
          if (object.type === "text") {
            if (!isAlone) {
              set.textSize = Math.max(6, Math.round((object.textSize || DEFAULTS.text.textSize) * scaleX));
            }
            set.height = textHeight({ ...object, ...set });
            set.y = isAlone && vertical === "top" ? object.y : set.y;
          }
          return { id: object.id, set };
        });
        this.store.preview(changes);
      },
      finish: () => {
        this.store.dropPreview();
        const next = new Map(this.store.objects);
        changes.forEach(({ id, set }) => next.set(id, { ...next.get(id), ...set }));
        const frames = objects.filter(object => object.type === "frame").map(object => object.id);
        const inFrames = this.membership([...next.keys()], next)
          .filter(change => frames.includes(change.set.frame) || frames.includes(next.get(change.id).frame));
        this.store.edit([...changes, ...inFrames]);
      },
      cancel: () => this.store.dropPreview(),
    };
  }

  // ---------------------------------------------------------------- connectors

  solidAt(world, except = "") {
    const direct = this.view.objectAt(...world, { accepts: object => isSolid(object) && object.type !== "pen" && object.type !== "frame"
      && object.id !== except });
    return direct || this.view.objectAt(...world, { accepts: object => object.type === "frame" && object.id !== except });
  }

  endSet(end, world, object) {
    return object ? { [`${end}Id`]: object.id, [`${end}X`]: null, [`${end}Y`]: null, [`${end}Side`]: null }
      : { [`${end}Id`]: null, [`${end}X`]: Math.round(world[0]), [`${end}Y`]: Math.round(world[1]), [`${end}Side`]: null };
  }

  beginConnector(start, from = null) {
    const source = from ? from.object : this.solidAt(start.world);
    const side = from ? { fromSide: from.side } : {};
    const draft = createObject("connector", { ...this.options.connector,
      ...(source ? { fromId: source.id, ...side } : { fromX: start.world[0], fromY: start.world[1] }) });
    const show = world => {
      const target = this.solidAt(world, source?.id);
      this.target = target;
      this.pendingStart = { ...draft, ...(target ? { toId: target.id } : { toX: world[0], toY: world[1] }) };
      this.view.invalidate();
    };
    const save = world => {
      const target = this.solidAt(world, source?.id);
      this.pendingStart = null;
      const end = target ? { toId: target.id } : { toX: Math.round(world[0]), toY: Math.round(world[1]) };
      const begin = source ? {} : { fromX: Math.round(start.world[0]), fromY: Math.round(start.world[1]) };
      const connector = { ...draft, ...begin, ...end, z: topLayer(this.store.objects.values()) + 1 };
      this.store.add([connector]);
      this.setTool("select");
      this.select([connector.id]);
    };
    return {
      move: ({ world }) => show(world),
      finish: ({ world }) => save(world),
      cancel: () => {
        this.pendingStart = from ? null : this.pendingStart;
      },
      // Two presses do the same as a drag: first the start, then the end. Easier with a thumb.
      click: ({ world }) => {
        if (from) {
          return;
        }
        const waiting = this.pendingStart;
        if (waiting) {
          const target = this.solidAt(world, waiting.fromId);
          this.pendingStart = null;
          const { toId: _, toX: __, toY: ___, ...clean } = waiting;
          const end = target ? { toId: target.id } : { toX: Math.round(world[0]), toY: Math.round(world[1]) };
          const connector = { ...clean, ...end, ...(clean.fromId ? {} : { fromX: Math.round(clean.fromX), fromY: Math.round(clean.fromY) }),
            z: topLayer(this.store.objects.values()) + 1 };
          this.store.add([connector]);
          this.setTool("select");
          this.select([connector.id]);
          return;
        }
        this.pendingStart = { ...draft, toX: world[0], toY: world[1] };
        this.emit("hint", { text: "Теперь нажмите, куда вести связь" });
      },
    };
  }

  beginEnd(connector, end) {
    let set = null;
    return {
      move: ({ world }) => {
        const other = connector[end === "from" ? "toId" : "fromId"];
        this.target = this.solidAt(world, other);
        set = { ...this.endSet(end, world, this.target), ...(connector.bends ? { bends: null, textAt: null } : {}) };
        this.store.preview([{ id: connector.id, set }]);
      },
      finish: () => {
        this.store.dropPreview();
        this.store.edit([{ id: connector.id, set }]);
      },
      cancel: () => set && this.store.dropPreview(),
    };
  }

  // ---------------------------------------------------------------- new objects

  create(type, [x, y], fields = {}, { isTyped = true } = {}) {
    if (!this.store.canEdit) {
      return null;
    }
    const scale = type === "text" ? 1 : 0;
    const known = this.options[type] || {};
    const size = { width: fields.width || DEFAULTS[type].width, height: fields.height || DEFAULTS[type].height };
    const object = createObject(type, {
      ...known, ...fields, ...size, x: Math.round(x - (scale ? 0 : size.width / 2)), y: Math.round(y - size.height / 2),
        z: topLayer(this.store.objects.values()) + 1,
    });
    this.place(object);
    this.setTool("select");
    this.select([object.id]);
    if (isTyped && EDITABLE.includes(type)) {
      this.edit(object.id, { isNew: true });
    }
    return object;
  }

  // Uploaded pictures appear together: one undo takes all of them back. Several look for free room near the point.
  addPictures(pictures, point = null) {
    if (!this.store.canEdit || !pictures.length) {
      return;
    }
    const { places, ...block } = layPictures(pictures, BOARD_RULES.gap);
    const [middleX, middleY] = point && pictures.length === 1 ? point : this.freePoint("picture", block, point);
    const layer = topLayer(this.store.objects.values());
    const objects = pictures.map(({ file, name, url }, index) => {
      const { x, y, width, height } = places[index];
      const object = createObject("picture", { file, name, ...(url ? { url } : {}), width, height, z: layer + index + 1,
        x: Math.round(middleX - block.width / 2 + x), y: Math.round(middleY - block.height / 2 + y) });
      const frame = frameAt(boundsOf(object), this.store.objects);
      return frame ? { ...object, frame: frame.id } : object;
    });
    this.store.add(objects);
    this.setTool("select");
    this.select(objects.map(object => object.id), { isAlone: true });
  }

  place(object) {
    const next = new Map(this.store.objects).set(object.id, object);
    if (object.type === "frame") {
      object.order = Math.max(0, ...[...this.store.objects.values()].filter(other => other.type === "frame").map(frame => frame.order || 0))
        + 1;
      const inside = this.membership([...this.store.objects.keys()], next).filter(change => change.set.frame === object.id);
      this.store.edit([changeFor(object), ...inside]);
      return;
    }
    const frame = frameAt(boundsOf(object), this.store.objects);
    this.store.add([frame ? { ...object, frame: frame.id } : object]);
  }

  beginCreate(start) {
    const { tool } = this;
    let box = null;
    return {
      move: ({ world, event }) => {
        box = boxBetween(...start.world, ...world);
        if (event.shiftKey || tool === "sticky") {
          const side = Math.max(box.width, box.height);
          box = { x: world[0] < start.world[0] ? start.world[0] - side : start.world[0], y: world[1] < start.world[1]
            ? start.world[1] - side : start.world[1], width: side, height: side };
        }
        this.marquee = box;
        this.view.invalidate();
      },
      finish: () => {
        const size = rounded(box);
        if (size.width < SMALLEST_SIDE || (size.height < SMALLEST_SIDE && tool !== "text")) {
          this.create(tool, start.world);
          return;
        }
        const height = tool === "text" ? DEFAULTS.text.height : size.height;
        this.create(tool, [tool === "text" ? size.x : size.x + size.width / 2, size.y + height / 2], { width: size.width, height });
      },
      click: ({ world }) => this.create(tool, world),
    };
  }

  beginStroke(start) {
    const { tool, options } = this;
    const { color, lineWidth } = options[tool];
    const points = [start.world];
    this.stroke = { points, color, tool, lineWidth };
    const finish = () => {
      this.stroke = null;
      const { zoom } = this.view.camera;
      let tolerance = 0.7 / zoom;
      let kept = simplifyStroke(points, tolerance);
      while (kept.length * 2 > STROKE_NUMBERS) {
        tolerance *= 2;
        kept = simplifyStroke(kept, tolerance);
      }
      const left = Math.min(...kept.map(point => point[0]));
      const top = Math.min(...kept.map(point => point[1]));
      const width = Math.max(1, Math.max(...kept.map(point => point[0])) - left);
      const height = Math.max(1, Math.max(...kept.map(point => point[1])) - top);
      this.place(createObject("pen", {
        ...rounded({ x: left, y: top, width, height }), pen: tool, color,
          lineWidth: Math.max(1, Math.min(60, Math.round(lineWidth / zoom))),
        points: kept.flatMap(point => [Math.round(point[0] - left), Math.round(point[1] - top)]),
          z: topLayer(this.store.objects.values()) + 1,
      }));
    };
    return {
      move: ({ event }) => {
        const samples = event.getCoalescedEvents?.() || [];
        (samples.length ? samples : [event]).forEach(sample => points.push(this.view.toWorld(sample.clientX, sample.clientY)));
        this.view.invalidate();
      },
      finish, click: finish,
      cancel: () => {
        this.stroke = null;
      },
    };
  }

  // The eraser takes whole strokes of pen and marker and nothing else.
  beginErase(start) {
    const erased = new Set();
    const wipe = world => {
      const stroke = this.view.objectAt(...world, { tolerance: HANDLE_REACH[start.kind], accepts: object => object.type === "pen"
        && !object.locked });
      if (stroke) {
        erased.add(stroke.id);
        this.store.preview([...erased].map(id => ({ id, set: { deleted: true } })));
      }
    };
    const finish = () => {
      this.store.dropPreview();
      this.store.edit([...erased].map(id => ({ id, set: { deleted: true } })));
    };
    return {
      move: ({ world }) => wipe(world), finish,
      click: ({ world }) => {
        wipe(world);
        finish();
      },
      cancel: () => this.store.dropPreview(),
    };
  }

  // ---------------------------------------------------------------- typing on an object

  edit(id, { isNew = false, firstLetter = "" } = {}) {
    const object = this.store.objects.get(id);
    if (!object || !this.store.canEdit || object.locked || !EDITABLE.includes(object.type)) {
      return;
    }
    this.commitText();
    const area = document.createElement("textarea");
    area.id = "editor";
    area.maxLength = 5000;
    area.value = firstLetter || object.text || "";
    area.setAttribute("aria-label", "Текст");
    this.editing = { id, area, isNew };
    this.view.hiddenId = id;
    this.stage.append(area);
    area.addEventListener("input", () => this.placeEditor());
    area.addEventListener("blur", () => this.commitText());
    area.addEventListener("keydown", event => {
      event.stopPropagation();
      const isOneLine = ["frame", "connector", "link"].includes(object.type);
      if (event.key === "Escape" || (event.key === "Enter" && (isOneLine || event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        this.commitText();
      }
    });
    this.placeEditor();
    area.focus({ preventScroll: true });
    if (firstLetter) {
      area.setSelectionRange(firstLetter.length, firstLetter.length);
    } else {
      area.select();
    }
    this.showWhileTyping(object);
    this.emit("selection");
  }

  // The keyboard of a phone covers the lower half, so the object goes to the upper part of the screen.
  showWhileTyping(object) {
    const bounds = this.view.drawingOf(object).bounds;
    if (matchMedia("(pointer: coarse)").matches && bounds) {
      const zoom = Math.max(0.5, Math.min(1.2, this.view.camera.zoom, (this.view.width - 40) / Math.min(bounds.width, 600)));
      const [x, y] = centerOf(bounds);
      this.view.flyTo({ zoom, x: x - this.view.width / 2 / zoom, y: y - this.view.height * 0.26 / zoom });
    }
  }

  placeEditor() {
    if (!this.editing) {
      return;
    }
    const { id, area } = this.editing;
    const object = this.store.objects.get(id);
    const { zoom } = this.view.camera;
    const text = area.value;
    let box = object;
    let size = 16;
    let color = this.view.theme.ink;
    let align = "center";
    let isBold = object.bold;
    let paddingTop = 0;
    if (object.type === "frame") {
      size = Math.max(13, Math.min(22 * zoom, 30)) / zoom;
      box = { x: object.x, y: object.y - size * 1.6, width: Math.max(object.width, 160 / zoom), height: size * 1.5 };
      align = "left";
      isBold = true;
    } else if (object.type === "connector") {
      const { points } = routeConnector(object, this.store.objects);
      const [x, y] = centerOfPath(points);
      box = { x: x - 100, y: y - 16, width: 200, height: 32 };
    } else if (object.type === "link") {
      box = { x: object.x + 14, y: object.y + 10, width: object.width - 20, height: 34 };
      align = "left";
    } else {
      const live = { ...object, text: text || " " };
      if (object.type === "text") {
        live.height = textHeight(live);
        box = live;
      }
      const drawing = this.view.partsFor({ ...live, text: text || "Ж" }).find(part => part.lines);
      if (drawing) {
        ({ size, color, bold: isBold } = drawing);
        align = { start: "left", middle: "center", end: "right" }[drawing.anchor];
        paddingTop = Math.max(0, drawing.lines[0].y - box.y - size * 1.02);
      }
    }
    const [left, top] = this.view.toScreen(box.x, box.y);
    const stage = this.stage.getBoundingClientRect();
    const inset = ["sticky", "shape"].includes(object.type) ? 0.08 * box.width * zoom : 0;
    Object.assign(area.style, {
      left: `${left - stage.left}px`, top: `${top - stage.top}px`, width: `${box.width * zoom}px`, height: `${box.height * zoom}px`, color,
        textAlign: align,
      font: `${isBold ? "600 " : ""}${size * zoom}px/${LINE_HEIGHT} ${FONT_FAMILY}`, padding: `${paddingTop * zoom}px ${inset}px 0`,
    });
    area.className = `on-${object.type}`;
  }

  commitText() {
    if (!this.editing) {
      return;
    }
    const { id, area, isNew } = this.editing;
    const text = area.value.trim();
    const object = this.store.objects.get(id);
    this.closeEditor();
    if (!object) {
      return;
    }
    if (isNew && object.type === "text" && !text) {
      this.store.undo();
      return;
    }
    const set = { text };
    if (object.type === "text") {
      set.height = textHeight({ ...object, text });
    }
    // The words of a new object belong to the same step as the object, so one Ctrl+Z takes both.
    this.store.edit([{ id, set }], { isUndoable: !isNew });
  }

  closeEditor() {
    const { area } = this.editing;
    this.editing = null;
    this.view.hiddenId = "";
    area.remove();
    this.view.invalidate();
    this.emit("selection");
  }

  // ---------------------------------------------------------------- actions of buttons, menus and keys

  change(set, accepts = () => true) {
    this.store.edit(this.selected.filter(accepts).map(object => {
      const next = { ...set };
      if (object.type === "text" && ("textSize" in set || "bold" in set)) {
        next.height = textHeight({ ...object, ...set });
      }
      return { id: object.id, set: next };
    }));
  }

  remove() {
    if (!this.store.canEdit) {
      return;
    }
    const chosen = this.selected;
    const free = chosen.filter(object => !object.locked);
    if (chosen.length && !free.length) {
      this.emit("hint", { text: "Закреплено замком. Сначала снимите замок" });
      return;
    }
    const ids = free.map(object => object.id);
    if (!ids.length) {
      return;
    }
    const gone = new Set(ids);
    const outside = [...this.store.objects.values()].filter(object => gone.has(object.frame) && !gone.has(object.id));
    this.store.edit([...looseEnds(ids, this.store.objects), ...outside.map(object => ({ id: object.id, set: { frame: null } })),
      ...ids.map(id => ({ id, set: { deleted: true } }))]);
    this.select([]);
    this.emit("removed", { count: ids.length });
  }

  // Everything a copy needs: the chosen, what lies in chosen frames and the connectors between them.
  gather() {
    const ids = carriedWith(this.selection, this.store.objects);
    for (const object of this.store.objects.values()) {
      if (object.type === "connector" && ids.has(object.fromId) && ids.has(object.toId)) {
        ids.add(object.id);
      }
    }
    return [...ids].map(id => this.store.objects.get(id)).filter(object => object && !["comment", "reply"].includes(object.type));
  }

  insert(originals, { x: shiftX, y: shiftY }) {
    const names = new Map(originals.map(object => [object.id, newObjectId()]));
    const groups = new Map();
    const layer = topLayer(this.store.objects.values()) + 1;
    const copies = originals.map((original, index) => {
      const copy = Object.fromEntries(Object.entries(original)
        .filter(([name]) => !voterOf(name) && !["author", "authorName", "created", "item", "locked"].includes(name)));
      copy.id = names.get(original.id);
      copy.z = layer + index;
      for (const link of ["fromId", "toId", "frame"]) {
        if (copy[link]) {
          const known = names.get(copy[link]);
          if (known) {
            copy[link] = known;
          } else {
            delete copy[link];
          }
        }
      }
      if (copy.group) {
        groups.set(copy.group, groups.get(copy.group) || newObjectId());
        copy.group = groups.get(copy.group);
      }
      return copy;
    }).filter(copy => copy.type !== "connector" || ((copy.fromId || Number.isFinite(copy.fromX))
      && (copy.toId || Number.isFinite(copy.toX))));
    const map = new Map(copies.map(copy => [copy.id, copy]));
    shiftChanges(new Set(map.keys()), shiftX, shiftY, map).forEach(({ id, set }) => map.set(id, { ...map.get(id), ...set }));
    const world = new Map([...this.store.objects, ...map]);
    const homeless = [...map.values()].filter(copy => !copy.frame).map(copy => copy.id);
    this.membership(homeless, world).forEach(({ id, set }) => map.set(id, { ...map.get(id), ...(set.frame ? set : {}) }));
    this.store.add([...map.values()]);
    this.select(map.keys(), { isAlone: true });
    return [...map.values()];
  }

  duplicate({ shift = BOARD_RULES.gap } = {}) {
    if (this.store.canEdit && this.selection.size) {
      this.insert(this.gather(), { x: shift, y: shift });
    }
  }

  copy(event) {
    if (isTyping(event.target) || !this.selection.size || String(getSelection())) {
      return false;
    }
    const objects = this.gather();
    this.pasteCount = 0;
    this.memory = JSON.stringify(objects);
    if (event.clipboardData) {
      event.preventDefault();
      event.clipboardData.setData(COPY_TYPE, this.memory);
      event.clipboardData.setData("text/plain", objects.filter(object => object.text).map(object => object.text).join("\n")
        || shortText(objects[0]));
    }
    return true;
  }

  paste(event) {
    if (isTyping(event.target) || !this.store.canEdit) {
      return;
    }
    event.preventDefault();
    const pictures = picturesIn(event.clipboardData);
    const own = event.clipboardData.getData(COPY_TYPE);
    const text = event.clipboardData.getData("text/plain").trim();
    if (own) {
      this.pasteObjects(own);
    } else if (pictures.length) {
      this.emit("pictures", { pictures, world: this.pastePoint() });
    } else if (text) {
      this.pasteText(text);
    }
  }

  pasteObjects(json) {
    let objects;
    try {
      objects = JSON.parse(json);
    } catch (error) {
      return;
    }
    this.pasteCount += 1;
    const bounds = uniteBounds(objects.filter(isSolid).map(boundsOf));
    const isNear = bounds && touches(bounds, this.view.visibleArea);
    const step = BOARD_RULES.gap * this.pasteCount;
    const center = this.view.visibleArea;
    const shift = isNear || !bounds ? { x: step, y: step }
      : { x: center.x + center.width / 2 - bounds.x - bounds.width / 2, y: center.y + center.height / 2 - bounds.y - bounds.height / 2 };
    this.insert(objects, shift);
  }

  pastePoint() {
    const { cursor } = this.store;
    const area = this.view.visibleArea;
    return cursor && holdsPoint(area, ...cursor) ? cursor : [area.x + area.width / 2, area.y + area.height / 2];
  }

  pasteText(text) {
    const point = this.pastePoint();
    const code = text.match(/^(?:https?:\/\/\S*item\/)?([A-Za-z]-\d+(?:\.\d+)?)$/);
    if (code) {
      this.create("card", point, { code: code[1].toUpperCase() });
    } else if (/^https?:\/\/\S+$/.test(text)) {
      this.create("link", point, { url: text.slice(0, 2000) }, { isTyped: false });
    } else {
      this.create("sticky", point, { text: text.slice(0, 5000) }, { isTyped: false });
    }
  }

  // One sticky with a list becomes one sticky per line, in free room beside it.
  splitLines() {
    const [source] = this.selected;
    const lines = source.text.split("\n").map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean);
    const { id: _, author: __, authorName: ___, created: ____, group: _____, item: ______, ...look } = source;
    const layer = topLayer(this.store.objects.values());
    const across = Math.ceil(Math.sqrt(lines.length));
    const step = source.width + BOARD_RULES.gap;
    const block = { width: across * step, height: Math.ceil(lines.length / across) * step };
    const [middleX, middleY] = this.freePoint("sticky", block, [source.x + block.width / 2, source.y + step + block.height / 2]);
    const [left, top] = [middleX - block.width / 2, middleY - block.height / 2];
    const notes = lines.map((text, index) => createObject("sticky", {
      ...look, text, z: layer + index + 1, x: left + (index % across) * step, y: top + Math.floor(index / across) * step,
    }));
    const world = new Map([...this.store.objects, ...notes.map(note => [note.id, note])]);
    this.store.edit([...notes.map(changeFor), ...this.membership(notes.map(note => note.id), world)]);
    this.select(notes.map(note => note.id), { isAlone: true });
  }

  align(how) {
    this.arrangeBy(objects => alignObjects(objects, how));
  }

  distribute(axis) {
    this.arrangeBy(objects => distributeObjects(objects, axis));
  }

  tidy() {
    this.arrangeBy(objects => {
      const bounds = uniteBounds(objects.map(boundsOf));
      const places = tidyPlaces(objects, "grid");
      return Object.fromEntries([...places].map(([id, place]) => [id, { x: bounds.x + place.x, y: bounds.y + place.y }]));
    });
  }

  // Frames take their contents along when they are aligned.
  arrangeBy(plan) {
    const objects = this.selected.filter(object => isSolid(object) && !object.locked);
    const inside = new Set(objects.filter(object => objects.some(frame => frame.id === object.frame)).map(object => object.id));
    const free = objects.filter(object => !inside.has(object.id));
    if (free.length < 2) {
      return;
    }
    let world = new Map(this.store.objects);
    const collected = new Map();
    for (const [id, place] of Object.entries(plan(free))) {
      const object = world.get(id);
      const changes = shiftChanges(carriedWith([id], new Map([...world].map(([key, value]) => [key, { ...value, group: undefined }]))),
        (place.x ?? object.x) - object.x, (place.y ?? object.y) - object.y, world);
      world = new Map(world);
      changes.forEach(change => {
        world.set(change.id, { ...world.get(change.id), ...change.set });
        collected.set(change.id, { ...collected.get(change.id), ...change.set });
      });
    }
    this.saveMoved([...collected].map(([id, set]) => ({ id, set })), new Set(collected.keys()));
  }

  order(direction) {
    const layers = [...this.store.objects.values()].map(object => object.z || 0);
    const chosen = [...this.selected].sort((first, second) => (first.z || 0) - (second.z || 0));
    const base = direction > 0 ? Math.max(0, ...layers) + 1 : Math.min(0, ...layers) - chosen.length;
    this.store.edit(chosen.map((object, index) => ({ id: object.id, set: { z: base + index } })));
  }

  group() {
    const chosen = this.selected;
    const isGrouped = chosen.length && chosen[0].group && chosen.every(object => object.group === chosen[0].group);
    const id = isGrouped ? null : newObjectId();
    if (chosen.length > 1) {
      this.store.edit(chosen.map(object => ({ id: object.id, set: { group: id } })));
    }
  }

  lock() {
    const isLocked = this.selected.every(object => object.locked);
    this.store.edit(this.selected.map(object => ({ id: object.id, set: { locked: isLocked ? null : true } })));
  }

  vote(object, step) {
    if (!object || !this.store.canDiscuss || ["connector", "comment", "pen"].includes(object.type)) {
      return;
    }
    const name = `votes.${this.store.me.id}`;
    const count = Math.max(0, Math.min(MAX_VOTES, (object[name] || 0) + step));
    this.store.edit([{ id: object.id, set: { [name]: count || null } }]);
  }

  nudge(x, y) {
    const ids = carriedWith(this.selected.filter(object => !object.locked).map(object => object.id), this.store.objects);
    if (ids.size) {
      this.saveMoved(shiftChanges(ids, x, y, this.store.objects), ids);
    }
  }

  // The place nearest to the middle of the screen where a thing of this size covers nothing.
  freePoint(type, { width, height } = DEFAULTS[type], near = null) {
    const view = this.view.visibleArea;
    const middle = near || [view.x + view.width / 2, view.y + view.height / 2];
    const taken = [...this.store.objects.values()].filter(object => isSolid(object) && object.type !== "frame").map(boundsOf);
    // Inside a frame or outside of it, but never across its edge or over its title.
    const frames = [...this.store.objects.values()].filter(object => object.type === "frame")
      .map(frame => ({ inside: boundsOf(frame), whole: { ...boundsOf(frame), y: frame.y - 40, height: frame.height + 40 } }));
    const isClear = box => !taken.some(other => touches(other, box, BOARD_RULES.grid / 2))
      && frames.every(({ inside, whole }) => holds(inside, box) || !touches(whole, box));
    const step = BOARD_RULES.grid * 2;
    for (let ring = 0; ring < FREE_RINGS; ring++) {
      for (let across = -ring; across <= ring; across++) {
        for (let down = -ring; down <= ring; down += Math.abs(across) === ring ? 1 : Math.max(1, ring * 2)) {
          const [x, y] = [middle[0] + across * step, middle[1] + down * step];
          if (isClear({ x: x - width / 2, y: y - height / 2, width, height })) {
            return [x, y];
          }
        }
      }
    }
    return middle;
  }

  // ---------------------------------------------------------------- keys

  keyDown(event) {
    if (isTyping(event.target) || document.querySelector(".layer, .menu") || this.isPresenting) {
      return;
    }
    const isControl = event.ctrlKey || event.metaKey;
    const run = isControl ? this.controlKey(event) : this.plainKey(event);
    if (run) {
      event.preventDefault();
      run();
    }
  }

  controlKey({ code, shiftKey }) {
    const { store, view } = this;
    return {
      KeyZ: () => (shiftKey ? store.redo() : store.undo()), KeyY: () => store.redo(), KeyD: () => this.duplicate(),
      KeyA: () => this.select([...store.objects.values()].filter(object => !["comment", "reply"].includes(object.type))
        .map(object => object.id), { isAlone: true }),
      KeyG: () => store.canEdit && this.group(), KeyL: shiftKey ? () => store.canEdit && this.lock() : null,
        Digit0: () => view.zoomCenter(1 / view.camera.zoom),
      BracketRight: () => store.canEdit && this.order(1), BracketLeft: () => store.canEdit && this.order(-1),
        Equal: () => view.zoomCenter(1.25), Minus: () => view.zoomCenter(0.8),
    }[code];
  }

  plainKey(event) {
    const { code, key, shiftKey } = event;
    const step = shiftKey ? BOARD_RULES.grid * 2 : 4;
    const arrow = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[code];
    if (arrow) {
      return () => (this.selection.size && this.store.canEdit ? this.nudge(...arrow) : this.view.panBy(-arrow[0] * 15, -arrow[1] * 15));
    }
    if (key === "?" || (shiftKey && code === "Slash") || code === "F1") {
      return () => this.emit("help");
    }
    if (shiftKey && code === "Digit1") {
      return () => this.view.fitAll();
    }
    if (shiftKey && code === "Digit2") {
      return () => this.fitSelection();
    }
    if (code === "Escape") {
      return () => {
        this.cancelAll();
        this.pendingStart = null;
        this.setTool("select");
        this.select([]);
      };
    }
    if (code === "Space") {
      return () => {
        this.isSpaceHeld = true;
        this.view.canvas.style.cursor = "grab";
      };
    }
    if (code === "Delete" || code === "Backspace") {
      return () => this.remove();
    }
    if (code === "Enter" && this.selection.size === 1) {
      return () => this.edit([...this.selection][0]);
    }
    return KEY_TOOL[code] && !shiftKey && !event.altKey ? () => this.setTool(KEY_TOOL[code]) : null;
  }

  keyUp(event) {
    if (event.code === "Space") {
      this.isSpaceHeld = false;
      this.view.canvas.style.cursor = "";
    }
  }

  fitSelection() {
    const bounds = uniteBounds(this.selected.map(object => this.view.drawingOf(object).bounds).filter(Boolean));
    if (bounds) {
      this.view.flyTo(this.view.cameraFor(bounds, { margin: 80 }));
    }
  }

  // ---------------------------------------------------------------- what lies over the board

  draw(context) {
    const { view, store } = this;
    const { theme, camera } = view;
    const box = bounds => {
      const [x, y] = [(bounds.x - camera.x) * camera.zoom, (bounds.y - camera.y) * camera.zoom];
      return [x, y, bounds.width * camera.zoom, bounds.height * camera.zoom];
    };
    context.strokeStyle = theme.accent;
    context.lineWidth = 1.5;
    if (this.selection.size && this.selection.size <= 400) {
      for (const object of this.selected) {
        if (object.type === "connector") {
          const route = routeConnector(object, store.objects);
          if (route) {
            this.drawPath(context, route.points, theme.accent, 1.5);
          }
        } else {
          context.setLineDash(object.locked ? [5, 4] : []);
          context.strokeRect(...box(growBounds(boundsOf(object), 2 / camera.zoom)));
        }
      }
      context.setLineDash([]);
    }
    if (this.target) {
      context.lineWidth = 3;
      context.strokeRect(...box(growBounds(boundsOf(this.target), 4 / camera.zoom)));
      context.lineWidth = 1.5;
    }
    if (this.pendingStart) {
      const route = routeConnector(this.pendingStart, store.objects);
      if (route) {
        this.drawPath(context, route.points, theme.accent, Math.max(2, 3 * camera.zoom));
      }
    }
    if (this.stroke) {
      const { points, color, tool, lineWidth } = this.stroke;
      context.globalAlpha = tool === "marker" ? 0.4 : 1;
      this.drawPath(context, points, strongColor(color, theme), lineWidth);
      context.globalAlpha = 1;
    }
    if (!this.action || !this.hasMoved) {
      for (const handle of this.handles("mouse")) {
        context.beginPath();
        context.fillStyle = handle.isDot ? theme.accent : theme.card;
        context.strokeStyle = theme.accent;
        const [x, y] = [handle.x - view.left, handle.y - view.top];
        if (handle.isDot || handle.isRound) {
          context.arc(x, y, handle.isDot ? 5 : 6, 0, Math.PI * 2);
        } else {
          context.rect(x - 5, y - 5, 10, 10);
        }
        context.globalAlpha = handle.isDot ? 0.75 : 1;
        context.fill();
        context.globalAlpha = 1;
        if (!handle.isDot) {
          context.stroke();
        }
      }
    }
    if (this.marquee) {
      context.fillStyle = theme.accent;
      context.globalAlpha = 0.12;
      context.fillRect(...box(this.marquee));
      context.globalAlpha = 1;
      context.strokeStyle = theme.accent;
      context.strokeRect(...box(this.marquee));
    }
    context.strokeStyle = "#e03131";
    context.lineWidth = 1;
    for (const [fromX, fromY, toX, toY] of this.guides) {
      context.beginPath();
      context.moveTo((fromX - camera.x) * camera.zoom, (fromY - camera.y) * camera.zoom);
      context.lineTo((toX - camera.x) * camera.zoom, (toY - camera.y) * camera.zoom);
      context.stroke();
    }
    this.placeEditor();
  }

  drawPath(context, points, color, width) {
    const { camera } = this.view;
    context.beginPath();
    points.forEach(([x, y], index) => context[index ? "lineTo" : "moveTo"]((x - camera.x) * camera.zoom, (y - camera.y) * camera.zoom));
    context.strokeStyle = color;
    context.lineWidth = width;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.stroke();
    context.lineWidth = 1.5;
  }
}

export const isTyping = target => !!target?.closest?.("input, textarea, select, [contenteditable]");

function centerOfPath(points) {
  const middle = points[Math.floor((points.length - 1) / 2)];
  const next = points[Math.floor((points.length - 1) / 2) + 1] || middle;
  return [(middle[0] + next[0]) / 2, (middle[1] + next[1]) / 2];
}
