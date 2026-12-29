// The keyboard on a board.
import { BOARD_RULES, isHidden, isSolid, isThing } from "./shared/objects.mjs";
import { boundsOf, touches, uniteBounds } from "./shared/geometry.mjs";
import { keyOfBlock, toolByKey } from "./blocks.mjs";
import { preferences } from "./preferences.mjs";
import { isTyping } from "./tool_actions.mjs";
import { WRITTEN } from "./tool_look.mjs";

const ROW = 80;

const KEY_TOOL = {
  KeyV: "select", KeyH: "hand", KeyN: "sticky", KeyT: "text", KeyS: "shape", KeyL: "connector", KeyF: "frame", KeyP: "pen", KeyM: "marker",
    KeyE: "eraser", KeyC: "comment", KeyQ: "lasso",
};

export const withKeys = Base => class extends Base {
  keyDown(event) {
    if (isTyping(event.target) || document.querySelector(".layer, .menu") || this.isPresenting) {
      return;
    }
    const isControl = event.ctrlKey || event.metaKey;
    // A program that reads the screen takes single keys for itself, and a voice program types letters (WCAG 2.1.4).
    if (!isControl && !event.altKey && event.key.length === 1 && event.key !== " " && !preferences.get("hasSingleKeys")) {
      return;
    }
    // A chosen cell takes letters and digits before any tool key: "2" over a cell is a number, not the second tool of the bar.
    const isForPlace = !!this.partSpot && !isControl && !event.altKey && event.key.length === 1 && event.key !== " ";
    const brought = isForPlace ? null : keyOfBlock(event, this.screen);
    const run = brought ? () => brought.run(this.screen, event) : isControl ? this.controlKey(event) : this.plainKey(event);
    if (run) {
      event.preventDefault();
      run();
    }
  }

  controlKey({ code, shiftKey, altKey }) {
    const { store, view } = this;
    if (altKey) {
      return { KeyC: () => this.copyLook(), KeyV: () => this.pasteLook() }[code];
    }
    const side = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "top", ArrowDown: "bottom" }[code];
    const letters = { KeyB: "bold", KeyI: "italic", KeyU: "underline", ...(shiftKey ? { KeyX: "strike" } : {}) }[code];
    if (store.canEdit && side && this.selection.size === 1 && isSolid(this.selected[0]) && this.selected[0].type !== "frame") {
      return () => this.growNext(this.selected[0], side);
    }
    if (store.canEdit && letters && this.selected.some(object => WRITTEN.includes(object.type))) {
      return () => this.turnLetters(letters);
    }
    return {
      KeyZ: () => (shiftKey ? store.redo() : store.undo()), KeyY: () => store.redo(), KeyD: () => this.duplicate(),
      KeyA: () => this.select([...store.objects.values()].filter(isThing).filter(object => this.view.isHere(object))
        .map(object => object.id), { isAlone: true }),
      KeyF: () => this.emit("command", { name: "find" }), KeyK: () => this.emit("command", { name: "link" }),
      KeyP: () => this.emit("command", { name: "print" }), KeyS: () => this.emit("command", { name: "saved" }),
      KeyG: () => store.canEdit && this.group(), KeyH: shiftKey ? () => store.canEdit && this.hide() : null,
      KeyL: shiftKey ? () => store.canEdit && this.lock() : null,
        Digit0: () => view.zoomCenter(1 / view.camera.zoom),
      BracketRight: () => store.canEdit && this.order(1), BracketLeft: () => store.canEdit && this.order(-1),
        Equal: () => view.zoomCenter(1.25), Minus: () => view.zoomCenter(0.8),
    }[code];
  }

  // On when any of the chosen is without it, otherwise off for all.
  turnLetters(name) {
    const written = object => WRITTEN.includes(object.type);
    const isOn = this.selected.filter(written).every(object => object[name]);
    this.change({ [name]: isOn ? null : true }, written);
  }

  // The next thing in reading order, so a board can be walked without a mouse.
  walk(step) {
    const order = [...this.store.objects.values()].filter(object => isSolid(object) && this.view.isHere(object) && !isHidden(object, this.store.objects))
      .sort((first, second) => Math.round((first.y - second.y) / ROW) || first.x - second.x);
    const index = order.findIndex(object => this.selection.has(object.id));
    const next = order[(index + step + order.length) % order.length];
    this.select([next.id], { isAlone: true });
    if (!touches(boundsOf(next), this.view.visibleArea)) {
      this.view.flyTo(this.view.cameraFor(boundsOf(next), { largest: this.view.camera.zoom }));
    }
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
    if ((code === "PageUp" || code === "PageDown") && this.selection.size && this.store.canEdit) {
      return () => this.orderStep(code === "PageUp" ? 1 : -1);
    }
    if (code === "Tab" && this.selection.size) {
      return () => this.walk(shiftKey ? -1 : 1);
    }
    if (code === "KeyG" || (shiftKey && code === "KeyM")) {
      return () => this.emit("command", { name: code === "KeyG" ? "grid" : "minimap" });
    }
    if ((code === "KeyR" || code === "KeyO") && !shiftKey) {
      return () => this.setTool("shape", { shape: code === "KeyR" ? "rectangle" : "ellipse" });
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
    const tool = KEY_TOOL[code] || toolByKey(code);
    return tool && !shiftKey && !event.altKey ? () => this.setTool(tool) : null;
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
};
