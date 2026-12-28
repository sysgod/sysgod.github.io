// What a hand does on the canvas: choose, drag, select by a box. Mouse, pen and touch come through pointer events.
// Spec BD-01 §6: on touch one finger moves the canvas and drags a chosen object, two fingers zoom.
// Other hands live beside: tool_handles, tool_create, tool_text, tool_actions, tool_keys.
import { isSolid, isWidget } from "./shared/objects.mjs";
import { boundsOf, growBounds, touches, uniteBounds } from "./shared/geometry.mjs";
import { carriedWith, frameAt, shiftChanges } from "./shared/layout.mjs";
import { withActions } from "./tool_actions.mjs";
import { boxBetween, withCreation } from "./tool_create.mjs";
import { HANDLE_REACH, withHandles } from "./tool_handles.mjs";
import { withKeys } from "./tool_keys.mjs";
import { withLayers } from "./tool_layers.mjs";
import { withLines } from "./tool_lines.mjs";
import { withLook } from "./tool_look.mjs";
import { withPens } from "./tool_pen.mjs";
import { withTyping } from "./tool_text.mjs";
import { withWidgets } from "./tool_widgets.mjs";

const DRAG_STARTS_AT = { mouse: 3, pen: 4, touch: 8 };
const LONG_PRESS_MS = 450;
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_REACH = 24;

const Hands = withLayers(withPens(withLook(withKeys(withActions(withTyping(withCreation(withHandles(EventTarget))))))));

export class BoardTools extends withLines(withWidgets(Hands)) {
  constructor(view, store, stage) {
    super();
    this.view = view;
    this.store = store;
    this.stage = stage;
    this.tool = "select";
    this.options = {
      sticky: { color: "yellow" }, shape: { shape: "rounded", color: "white" }, connector: { style: "elbow" },
        pen: { color: "black", lineWidth: 4 },
      marker: { color: "yellow", lineWidth: 18 }, smart: { color: "black", lineWidth: 3 }, frame: {},
    };
    this.pointers = new Map();
    this.action = null;
    this.guides = [];
    this.sticks = { toThings: true, toGrid: false };
    this.isAdding = false;
    this.pasteCount = 0;
    this.part = null;
    this.dropMark = null;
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
      this.loseEditor();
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
      } else {
        const under = this.view.objectAt(...world);
        cursor = under ? (isWidget(under) ? this.cursorInside(under, world) : "move") : cursor;
        this.showTip(under, world, event.clientX, event.clientY);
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
    if (tool === "smart") {
      return this.beginSmart(start);
    }
    if (tool === "lasso") {
      return this.beginLasso(start);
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
      return this.beginInside(start, object) || this.beginDrag(start, object);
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
      } else if (["card", "wiki", "link", "picture", "media", "embed"].includes(object.type)) {
        this.emit("openlink", { object });
      } else {
        this.select([object.id], { isAlone: true });
        if (isWidget(object)) {
          this.typeInside(object, point.world);
        } else if (object.type === "connector" && this.store.canEdit && !object.locked) {
          this.typeOnLine(object, point.world);
        } else {
          this.edit(object.id);
        }
      }
      return;
    }
    if (point.event.shiftKey || this.isAdding) {
      if (object) {
        this.toggle(object.id);
      }
      return;
    }
    // One more press inside a chosen group chooses the thing itself.
    const isInGroup = object?.group && this.selection.has(object.id) && this.selection.size > 1;
    this.select(object ? [object.id] : [], { isAlone: isInGroup });
    if (object && isWidget(object) && this.selection.size === 1) {
      this.tapInside(object, point.world);
      this.showTip(object, point.world, point.x, point.y);
    }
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
          [shiftX, shiftY] = this.stick(bounds, others, shiftX, shiftY);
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
      const frame = frameAt(boundsOf(object), objects, { type: object.type });
      const wanted = frame ? frame.id : null;
      return wanted === (object.frame ?? null) ? [] : [{ id: object.id, set: { frame: wanted } }];
    });
  }
}
