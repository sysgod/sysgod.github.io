// Typing on an object: a textarea lies exactly over the words, the canvas shows the rest. In a widget it lies over one part of it.
import { isWidget, TRAITS } from "./shared/objects.mjs";
import { centerOf, pointAlong, routeConnector } from "./shared/geometry.mjs";
import { textHeight } from "./shared/draw.mjs";
import { FONT_FAMILY, FONT_STACKS, LINE_HEIGHT, measureText } from "./shared/text.mjs";
import { stackOf } from "./shared/fonts.mjs";
import { looksOf } from "./shared/word_looks.mjs";
import { createRichArea } from "./rich_editor.mjs";
import { askLink, typeBar } from "./type_bar.mjs";
import { blockWidget } from "./blocks.mjs";

export const EDITABLE = TRAITS.editable;
const WRITTEN = ["code"];
const RICH = ["sticky", "shape", "text"];   // here a part of the words may look different
const LONGEST = { body: 100000, cell: 2000 };
const NODE_FIELD = 290;
const ONE_LINE = ["column", "row", "lane", "bar", "label"];

// The words go to the board without the spaces around them, their looks move along.
function looksAround(letters) {
  const words = letters.map(letter => letter.text.trim());
  const first = words.findIndex(Boolean);
  const last = words.length - [...words].reverse().findIndex(Boolean);
  return first < 0 ? null : looksOf(letters.slice(first, last));
}

export const withTyping = Base => class extends Base {
  edit(id, { isNew = false, firstLetter = "" } = {}) {
    const object = this.store.objects.get(id);
    if (!object || !this.store.canEdit || object.locked) {
      return;
    }
    if (blockWidget(object.type)?.edit?.(this, object)) {
      return;
    }
    if (WRITTEN.includes(object.type)) {
      this.openEditor(object, { value: object.body || "", spot: { kind: "body", field: "body" }, longest: LONGEST.body });
      return;
    }
    if (isWidget(object) && object.type !== "chart") {
      const spot = this.partSpot || this.mainSpot(object);
      if (spot) {
        this.choosePart(id, spot);
        this.editSpot(id, spot, { firstLetter });
      }
      return;
    }
    if (EDITABLE.includes(object.type)) {
      this.openEditor(object, { value: object.text || "", isNew, firstLetter });
    }
  }

  // One part of a widget: a cell, a card, a branch. isKept: an empty new part stays (the first cell of a new table).
  editSpot(id, { kind, key, name }, { isNew = false, isKept = false, firstLetter = "" } = {}) {
    const object = this.store.objects.get(id);
    const spot = object && this.store.canEdit && !object.locked ? this.spotOf(object, { kind, key, name }) : null;
    if (spot?.field) {
      const { field } = spot;
      this.openEditor(object, { value: spot.text, spot: { kind, key, name, field }, isNew, isKept, firstLetter, longest: LONGEST.cell });
    }
  }

  openEditor(object, { value, spot = null, isNew = false, isKept = false, firstLetter = "", longest = 5000 }) {
    this.commitText();
    const { id } = object;
    const isRich = !spot && RICH.includes(object.type);
    const hint = text => this.emit("hint", { text });
    const area = isRich ? createRichArea({ value: firstLetter || value, looks: firstLetter ? "" : object.looks, longest,
      theme: () => this.view.theme, onLink: target => askLink(target, hint) }) : document.createElement("textarea");
    area.setAttribute("aria-label", "Текст");
    if (!isRich) {
      area.id = "editor";
      area.maxLength = longest;
      area.value = firstLetter || value;
    }
    this.editing = { id, area, isNew, isKept, spot, before: value };
    this.view.hiddenId = spot ? "" : id;
    this.stage.append(area);
    if (isRich) {
      area.begin();
      this.editing.bar = typeBar({ area, theme: () => this.view.theme, hint, host: this.stage.parentElement });
      area.addEventListener("pastewords", event => this.pasteLong?.(event, area));
    }
    area.addEventListener("input", () => this.placeEditor());
    // While a window of the bar is open (an address of a link) the words wait for it.
    area.addEventListener("blur", () => area.isHeld || this.commitText());
    area.addEventListener("keydown", event => {
      event.stopPropagation();
      if (spot && this.typeKey(event, spot, isNew)) {
        event.preventDefault();
        return;
      }
      const isOneLine = !spot && TRAITS.oneLine.includes(object.type);
      if (event.key === "Escape" || (event.key === "Enter" && (isOneLine || event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        this.commitText();
      }
    });
    this.placeEditor();
    area.focus({ preventScroll: true });
    if (firstLetter || spot?.kind === "body") {
      const end = firstLetter ? firstLetter.length : 0;
      area.setSelectionRange(end, end);
    } else {
      area.select();
    }
    this.showWhileTyping(object);
    this.emit("selection");
  }

  // Keys that finish one part and go on to the next. In code Enter and Tab are letters.
  typeKey(event, spot, isNew) {
    const { key, shiftKey, ctrlKey, metaKey } = event;
    if (spot.kind === "body") {
      if (key === "Tab") {
        const { area } = this.editing;
        area.setRangeText("  ", area.selectionStart, area.selectionEnd, "end");
        return true;
      }
      return false;
    }
    const isEnter = key === "Enter" && (!shiftKey || ONE_LINE.includes(spot.kind));
    if (key !== "Tab" && !isEnter) {
      return false;
    }
    const { id, area } = this.editing;
    const hasWords = !!area.value.trim();
    this.commitText();
    if (!isNew || hasWords) {
      const isCell = spot.kind === "cell";
      if (key === "Tab" || isCell || isNew) {
        this.goOn(id, spot, { isTab: key === "Tab", isBack: shiftKey && key === "Tab", isNew: isNew && !ctrlKey && !metaKey });
      }
    }
    return true;
  }

  // The keyboard of a phone covers the lower half, so the object goes to the upper part of the screen.
  showWhileTyping(object) {
    const { spot } = this.editing;
    const bounds = (spot && spot.kind !== "body" && this.spotOf(object, spot)) || this.view.drawingOf(object).bounds;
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
    const { id, area, spot, part } = this.editing;
    const object = this.store.objects.get(id);
    if (part) {
      part.place();
      return;
    }
    if (spot) {
      this.placeOverSpot(object, area, spot);
      return;
    }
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
      const [x, y] = pointAlong(points, object.textAt ?? 0.5);
      box = { x: x - 100, y: y - 16, width: 200, height: 32 };
    } else if (object.type === "chart") {
      box = { x: object.x + 10, y: object.y + 8, width: object.width - 20, height: 34 };
      align = "left";
    } else if (["link", "media", "embed"].includes(object.type)) {
      box = { x: object.x + 14, y: object.y + 10, width: object.width - 20, height: 34 };
      align = "left";
    } else {
      const live = { ...object, text: text || " " };
      if (object.type === "text") {
        live.height = textHeight(live);
        box = live;
      }
      const drawing = this.view.partsFor({ ...live, text: text || "Ж", looks: area.looks?.() }).find(part => part.lines);
      if (drawing) {
        const { anchor, ...whole } = drawing.whole || drawing;
        ({ color } = whole);
        isBold = whole.bold;
        ({ size } = drawing);
        align = { start: "left", middle: "center", end: "right" }[anchor];
        paddingTop = Math.max(0, drawing.lines[0].y - box.y - size * 1.02);
      }
    }
    const [left, top] = this.view.toScreen(box.x, box.y);
    const stage = this.stage.getBoundingClientRect();
    const inset = ["sticky", "shape"].includes(object.type) ? 0.08 * box.width * zoom : 0;
    Object.assign(area.style, {
      left: `${left - stage.left}px`, top: `${top - stage.top}px`, width: `${box.width * zoom}px`, height: `${box.height * zoom}px`, color,
        textAlign: align,
      font: `${isBold ? "600 " : ""}${size * zoom}px/${LINE_HEIGHT} ${stackOf(object.font)}`, padding: `${paddingTop * zoom}px ${inset}px 0`,
    });
    area.style.transform = object.angle ? `rotate(${object.angle}deg)` : "";
    area.className = `on-${object.type}`;
    this.editing.bar?.place();
  }

  // The field covers its part with its own ground, so the old words never shine through. It grows with what is typed.
  placeOverSpot(object, area, spot) {
    const live = spot.kind === "body" ? { ...object, size: object.textSize || 14, align: "left" } : this.spotOf(object, spot);
    if (!live) {
      // Somebody has removed this part while it was being typed in: the words go to the clipboard of the toast, not into nothing.
      this.loseEditor();
      return;
    }
    const { zoom } = this.view.camera;
    const [left, top] = this.view.toScreen(live.x, live.y);
    const stage = this.stage.getBoundingClientRect();
    const isCode = object.type === "code";
    const size = Math.max(live.size * zoom, spot.kind === "body" ? 12 : 11);
    const inset = Math.max(4, (spot.kind === "body" ? 20 : 10) * zoom);
    // A branch is as wide as its words, so its field grows with them; a cell and a card keep their width and grow down.
    const words = spot.kind === "node" ? Math.min(NODE_FIELD, Math.max(...area.value.split("\n").map(line => measureText(line, size, true)))
      + inset * 2 + 6) : 0;
    const width = Math.max(live.width * zoom, words, spot.kind === "body" ? 240 : 80);
    Object.assign(area.style, {
      left: `${left - stage.left}px`, top: `${top - stage.top}px`, width: `${width}px`,
      minHeight: `${live.height * zoom}px`, height: "0px", textAlign: live.align || "left", padding: `${inset * 0.8}px ${inset}px`,
      font: `${live.bold ? "600 " : ""}${size}px/${LINE_HEIGHT} ${isCode ? FONT_STACKS.mono : FONT_FAMILY}`,
    });
    area.style.height = `${area.scrollHeight}px`;
    area.className = `on-spot on-${spot.kind}`;
  }

  loseEditor() {
    const text = this.editing.area.value.trim();
    this.closeEditor();
    this.emit("lostwords", { text });
  }

  commitText() {
    if (!this.editing) {
      return;
    }
    const { id, area, isNew, isKept, spot, before, part } = this.editing;
    if (part) {
      this.closeEditor();
      return;
    }
    const text = spot?.kind === "body" ? area.value.replace(/\s+$/, "") : area.value.trim();
    const object = this.store.objects.get(id);
    this.closeEditor();
    if (spot) {
      if (object && isNew && !text) {
        this.store.undo();
      } else if (object && text !== before) {
        this.editInside(object, { [spot.field]: text }, { isUndoable: !isNew || isKept });
      }
      return;
    }
    if (!object) {
      return;
    }
    if (isNew && object.type === "text" && !text) {
      this.store.undo();
      return;
    }
    const set = { text };
    const looks = area.looks ? looksAround(area.letters()) : null;
    if (looks !== (object.looks || null)) {
      set.looks = looks;
    }
    if (object.type === "text") {
      set.height = textHeight({ ...object, text, looks });
    }
    // The words of a new object belong to the same step as the object, so one Ctrl+Z takes both.
    this.store.edit([{ id, set }], { isUndoable: !isNew });
  }

  closeEditor() {
    const { area, part, bar } = this.editing;
    this.editing = null;
    bar?.remove();
    part?.close();
    this.view.hiddenId = "";
    area.remove();
    this.view.invalidate();
    this.emit("selection");
  }
};
