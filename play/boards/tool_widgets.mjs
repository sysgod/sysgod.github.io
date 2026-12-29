// Hands inside of a widget: choose a cell, a card, a bar or a branch, drag it, add beside it. What each widget can do is in
// widget_hands.mjs.
import { createObject, isWidget, topLayer } from "./shared/objects.mjs";
import { rangeOf } from "./shared/cell_looks.mjs";
import { cellField } from "./shared/cells.mjs";
import { addCard } from "./shared/widget_kanban.mjs";
import { addBar, dayText } from "./shared/widget_timeline.mjs";
import { foldNode } from "./shared/widget_mind.mjs";
import { parseRows, pasteRows, tableFromRows } from "./shared/widget_table.mjs";
import { layoutOf, spotAt, tipAt, widgetChange } from "./shared/widgets.mjs";
import { uniteBounds } from "./shared/geometry.mjs";
import { HANDLE_REACH } from "./tool_handles.mjs";
import { blockWidget, collect } from "./blocks.mjs";
import { copyThought, dropLink, finishLink, pasteThought } from "./extras_mind.mjs";
import { isTyping } from "./tool_actions.mjs";
import { starterOf } from "./widget_starters.mjs";
import { beginDragInside, borderAt, neighbourOf, plusesOf, removalOf, sizedWidget, stepAfterTyping } from "./widget_hands.mjs";

const NO_CORNERS = ["kanban", "mindmap", "timeline", "people", "deck", "prototype"];
const PARTS = ["cell", "card", "column", "bar", "row", "node", "lane", "title", "person"];

export const withWidgets = Base => class extends Base {
  // ---------------------------------------------------------------- the chosen part

  // The chosen part as it is now, or null when somebody has removed it.
  get partSpot() {
    const object = this.part && this.store.objects.get(this.part.id);
    return object && this.selection.has(object.id) ? this.spotOf(object, this.part) : null;
  }

  // All chosen cells of a table: one, or a rectangle up to the cell that was pressed with Shift.
  get partCells() {
    const object = this.part && this.store.objects.get(this.part.id);
    return this.partRange.filter(cell => this.spotOf(object, { kind: "cell", ...cell }));
  }

  // The same with the cells that lie hidden under a merged one.
  get partRange() {
    const spot = this.partSpot;
    const object = spot && this.store.objects.get(this.part.id);
    return object?.type === "table" && spot.kind === "cell" ? rangeOf(object, spot, this.part.till || spot) : [];
  }

  // Shift and a press (on a phone «Выбрать ещё») choose the cells up to this one. true: the press did its work.
  stretchPart(object, world) {
    const spot = object?.type === "table" && this.part?.id === object.id && this.partSpot?.kind === "cell"
      && spotAt(object, ...world, this.store.objects);
    return !!spot && this.stretchTo(spot);
  }

  stretchTo({ key, name }) {
    this.part = { ...this.part, till: { key, name } };
    this.view.invalidate();
    this.emit("selection");
    return true;
  }

  spotOf(object, { kind, key, name }) {
    return layoutOf(object, this.store.objects).spots.find(spot => spot.kind === kind && spot.key === key && spot.name === name) || null;
  }

  select(ids, options) {
    super.select(ids, options);
    if (this.part && !(this.selection.size === 1 && this.selection.has(this.part.id))) {
      this.part = null;
    }
  }

  choosePart(id, spot) {
    this.part = spot && PARTS.includes(spot.kind) ? { id, kind: spot.kind, key: spot.key, name: spot.name } : null;
    this.view.invalidate();
    this.emit("selection");
  }

  // Every change inside of a widget goes through here: it may have a new size after it.
  editInside(object, set, options) {
    return Object.keys(set).length > 0 && this.store.edit([{ id: object.id, set: widgetChange(object, set) }], options);
  }

  // ---------------------------------------------------------------- presses

  // Returns true when the press did its work: a box of a list, a fold, «+ Карточка».
  tapInside(object, world) {
    if (blockWidget(object.type)?.tap?.(this, object, world) || finishLink(this, object, world)) {
      return;
    }
    const spot = spotAt(object, ...world, this.store.objects);
    this.choosePart(object.id, spot);
    if (!spot || !this.store.canEdit || object.locked) {
      return;
    }
    if (spot.kind === "fold") {
      this.editInside(object, foldNode(object, spot.key));
    } else if (spot.kind === "add") {
      this.addAndType(object, addCard(object, spot.key, ""), "card");
    }
  }

  // A new part and its words are one step for Ctrl+Z.
  addAndType(object, { key, set }, kind) {
    this.editInside(object, set);
    this.choosePart(object.id, { kind, key });
    this.editSpot(object.id, { kind, key }, { isNew: true });
  }

  typeInside(object, world) {
    if (blockWidget(object.type)?.type?.(this, object, world)) {
      return;
    }
    const spot = spotAt(object, ...world, this.store.objects);
    if (spot?.field) {
      this.choosePart(object.id, spot);
      this.editSpot(object.id, spot);
    } else if (object.type === "timeline" && !spot) {
      const { rows, span, left } = layoutOf(object, this.store.objects);
      const row = rows.find(entry => world[1] >= entry.y && world[1] <= entry.y + entry.height);
      if (row && world[0] > left) {
        const start = span.from + Math.floor((world[0] - left) / span.dayWidth);
        this.addAndType(object, addBar(object, row.key, { text: "", start: dayText(start), end: dayText(start + 4) }), "bar");
      }
    } else if (!spot) {
      this.edit(object.id);
    }
  }

  beginInside(start, object) {
    if (!isWidget(object) || start.event.shiftKey || start.event.altKey || (this.selection.size > 1 && this.selection.has(object.id))) {
      return null;
    }
    const brought = blockWidget(object.type);
    if (brought) {
      return brought.begin?.(this, object, start) || null;
    }
    const reach = HANDLE_REACH[start.kind] / 2 / this.view.camera.zoom;
    const border = this.selection.has(object.id) ? borderAt(object, start.world, reach) : null;
    const action = beginDragInside(this, object, start.world, { border, reach });
    return action && { ...action, click: point => this.tap(point, start), cancel: () => {
      this.dropMark = null;
      this.store.dropPreview();
    } };
  }

  cursorInside(object, world) {
    const brought = blockWidget(object.type);
    if (brought) {
      return brought.cursor?.(this, object, world) || "move";
    }
    const border = this.selection.has(object.id) ? borderAt(object, world, HANDLE_REACH.mouse / 2 / this.view.camera.zoom) : null;
    if (border) {
      return border.kind === "column" ? "col-resize" : border.kind === "row" ? "row-resize" : "ew-resize";
    }
    const spot = spotAt(object, ...world, this.store.objects);
    return spot && ["check", "fold", "add"].includes(spot.kind) ? "pointer" : "move";
  }

  // The number under the mouse on a chart. On a phone a press on the mark tells it.
  showTip(object, world, x, y) {
    const text = (object?.type === "chart" || blockWidget(object?.type) ? tipAt(object, ...world, this.store.objects) : "")
      || (object && collect("tip", object)[0]);
    if (!text) {
      this.tip?.remove();
      this.tip = null;
      return;
    }
    if (!this.tip) {
      this.tip = document.createElement("div");
      this.tip.className = "tip";
      this.stage.append(this.tip);
      // The pointer went over a bar or a panel: the words belong to nothing there.
      const watch = new AbortController();
      document.addEventListener("pointermove", event => {
        if (event.target.tagName !== "CANVAS" || !this.tip) {
          watch.abort();
          this.tip?.remove();
          this.tip = null;
        }
      }, { capture: true, signal: watch.signal });
    }
    this.tip.textContent = text;
    this.tip.style.transform = `translate(${Math.min(x + 14, this.view.width - 180)}px, ${Math.max(8, y - 40)}px)`;
  }

  // ---------------------------------------------------------------- handles and what lies over the board

  handles(kind) {
    const list = super.handles(kind);
    const [object] = this.selected;
    if (!list.length || this.selection.size !== 1 || !isWidget(object)) {
      return list;
    }
    const kept = list.filter(handle => (handle.isDot ? this.part?.kind !== "node" : !NO_CORNERS.includes(object.type)));
    const brought = blockWidget(object.type);
    const pluses = (brought ? brought.pluses?.(this, object) || [] : plusesOf(this, object)).map(plus => {
      const { shiftX = 0, shiftY = 0, run, label } = plus;
      const [screenX, screenY] = this.view.toScreen(plus.x, plus.y);
      return { x: screenX + shiftX, y: screenY + shiftY, isPlus: true, label, cursor: "pointer",
        begin: () => ({ click: run, finish: run }) };
    });
    return [...kept, ...pluses];
  }

  // What a pull at a corner means for a widget: a table stretches its lines, a text finds its own height, a kanban has its own size.
  sizeOfWidget(object, set, more) {
    const brought = blockWidget(object.type);
    return brought ? brought.size?.(object, set, more) || {} : isWidget(object) ? sizedWidget(object, set, more) : {};
  }

  draw(context) {
    super.draw(context);
    const { view } = this;
    const { camera, theme } = view;
    const box = ({ x, y, width, height }, grow = 0) => [(x - camera.x) * camera.zoom - grow, (y - camera.y) * camera.zoom - grow,
      width * camera.zoom + grow * 2, height * camera.zoom + grow * 2];
    const spot = this.editing ? null : this.partSpot;
    context.strokeStyle = theme.accent;
    if (spot) {
      context.lineWidth = 2.5;
      const cells = this.part.till ? this.partCells : [];
      const table = cells.length > 1 && this.store.objects.get(this.part.id);
      if (table) {
        const all = uniteBounds(cells.map(cell => this.spotOf(table, { kind: "cell", ...cell })).filter(Boolean));
        context.globalAlpha = 0.14;
        context.fillStyle = theme.accent;
        context.fillRect(...box(all));
        context.globalAlpha = 1;
        context.strokeRect(...box(all, 1));
      }
      context.strokeRect(...box(spot, 1));
    }
    if (this.dropMark) {
      const { ghost, line } = this.dropMark;
      context.globalAlpha = 0.25;
      context.fillStyle = theme.accent;
      context.fillRect(...box(ghost));
      context.globalAlpha = 1;
      if (line) {
        context.fillRect(...box(line));
      }
    }
    this.overlay?.(context);
    context.lineWidth = 1.5;
  }

  // ---------------------------------------------------------------- keys

  plainKey(event) {
    const spot = this.partSpot;
    const object = spot && this.store.objects.get(this.part.id);
    const [alone] = this.selected;
    const brought = this.selection.size === 1 && blockWidget(alone?.type)?.key?.(this, event, alone);
    if (brought) {
      return brought;
    }
    return (spot && this.partKey(event, object, spot)) || super.plainKey(event);
  }

  partKey(event, object, spot) {
    const { code, key, shiftKey, altKey } = event;
    if (code === "Escape") {
      return () => dropLink(this) || this.choosePart(object.id, null);
    }
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[code];
    if (arrow && shiftKey && spot.kind === "cell" && object.type === "table") {
      const last = this.spotOf(object, { kind: "cell", ...this.part.till }) || spot;
      const next = neighbourOf(object, last, arrow, this.store.objects);
      return () => next && this.stretchTo(next);
    }
    if (arrow) {
      const next = neighbourOf(object, spot, arrow, this.store.objects);
      return () => next && this.choosePart(object.id, next);
    }
    if (!this.store.canEdit || object.locked) {
      return null;
    }
    if (code === "Tab" || code === "Enter") {
      return () => (code === "Enter" && spot.kind !== "node" ? this.editSpot(object.id, spot)
        : this.goOn(object.id, spot, { isTab: code === "Tab", isBack: shiftKey }));
    }
    if (code === "F2") {
      return () => this.editSpot(object.id, spot);
    }
    if (code === "Delete" || code === "Backspace") {
      return () => this.removePart();
    }
    // Letters go straight into the chosen place, as in Excel. A place is chosen by a press, so no tool key is lost by accident.
    return key.length === 1 && key !== " " && !altKey ? () => this.editSpot(object.id, spot, { firstLetter: key }) : null;
  }

  removePart() {
    const spot = this.partSpot;
    if (!spot || !this.store.canEdit) {
      return false;
    }
    const object = this.store.objects.get(this.part.id);
    const cells = this.partCells;
    const set = cells.length > 1 ? Object.fromEntries(cells.map(({ key, name }) => [cellField(key, name), null])) : blockWidget(object.type)?.removal?.(object, spot) || removalOf(object, spot);
    if (!Object.keys(set).length) {
      this.emit("hint", { text: spot.kind === "node" ? "Середину карты нельзя убрать, только всю карту"
        : "Последнюю колонку или строку не убрать" });
      return true;
    }
    this.editInside(object, set);
    if (spot.kind !== "cell") {
      this.choosePart(object.id, null);
    }
    return true;
  }

  // After the words: the next cell, a new branch, a new card.
  goOn(id, spot, how) {
    const object = this.store.objects.get(id);
    const { step: brought } = blockWidget(object?.type) || {};
    const stepOf = thing => (brought ? brought(thing, spot, how) : stepAfterTyping(thing, spot, how, this.store.objects));
    const step = object && stepOf(object);
    if (step?.set) {
      this.addAndType(object, step, step.kind);
    } else if (step?.grow) {
      this.editInside(object, step.grow);
      const next = stepOf(this.store.objects.get(id));
      this.choosePart(id, next.spot);
      this.editSpot(id, next.spot);
    } else if (step?.spot) {
      this.choosePart(id, step.spot);
      if (step.isTyped) {
        this.editSpot(id, step.spot);
      }
    }
  }

  // ---------------------------------------------------------------- clipboard and new widgets

  copy(event) {
    const spot = this.partSpot;
    const isThought = spot?.kind === "node";
    if (spot && !isTyping(event.target) && event.clipboardData && (event.type === "copy" || isThought)) {
      event.preventDefault();
      if (isThought) {
        copyThought(this, event, this.store.objects.get(this.part.id), spot);
        return false;
      }
      event.clipboardData.setData("text/plain", spot.text || "");
      return false;
    }
    return super.copy(event);
  }

  paste(event) {
    const text = event.clipboardData?.getData("text/plain") || "";
    if (isTyping(event.target) || !this.store.canEdit || !text.trim() || event.clipboardData.files.length) {
      super.paste(event);
      return;
    }
    const [alone] = this.selected;
    if (this.selection.size === 1 && blockWidget(alone?.type)?.paste?.(this, event, alone, text)) {
      event.preventDefault();
      return;
    }
    if (pasteThought(this, event, text)) {
      event.preventDefault();
      return;
    }
    const spot = this.partSpot;
    if (spot?.kind === "cell") {
      event.preventDefault();
      const object = this.store.objects.get(this.part.id);
      this.editInside(object, pasteRows(object, spot.key, spot.name, parseRows(text)));
    } else if (/\t/.test(text) && !event.clipboardData.types.includes("application/x-studio-boards")) {
      event.preventDefault();
      const rows = parseRows(text);
      const made = this.addWidget("table", tableFromRows(rows));
      this.emit("pastedrows", { id: made.id, rows });
    } else {
      super.paste(event);
    }
  }

  // A widget made by a button or by a paste stands on free room near the middle of the screen.
  addWidget(type, set = null, { near = null } = {}) {
    if (!this.store.canEdit) {
      return null;
    }
    this.commitText();
    const brought = blockWidget(type);
    const start = set ? { set } : brought ? brought.starter(this) : starterOf(type,
      dayText(Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000)));
    const empty = createObject(type, { x: 0, y: 0 });
    const made = { ...empty, ...widgetChange(empty, start.set) };
    const [x, y] = this.freePoint(type, made, near);
    Object.assign(made, { x: Math.round(x - made.width / 2), y: Math.round(y - made.height / 2), z: topLayer(this.store.objects.values())
      + 1 });
    this.place(made);
    this.setTool("select");
    this.select([made.id], { isAlone: true });
    this.showWhole(made);
    if (start.typeAt) {
      const spot = start.typeAt === "whole" ? null : layoutOf(made, this.store.objects).spots.find(entry => entry.kind === start.typeAt);
      this.choosePart(made.id, spot);
      if (spot) {
        this.editSpot(made.id, spot, { isKept: true });
      } else {
        this.edit(made.id);
      }
    }
    return made;
  }

  // A chart needs a table: the chosen one, the only one on the board, or a small one that comes with the chart.
  addChart(chart = "bar", table = null) {
    const tables = [...this.store.objects.values()].filter(object => object.type === "table");
    const source = table || this.selected.find(object => object.type === "table") || (tables.length === 1 ? tables[0] : null)
      || this.addWidget("table", tableFromRows([["", "Доход", "Расход"], ["Янв", 12, 8], ["Фев", 18, 9], ["Мар", 26, 14]]));
    const near = [source.x + source.width + 320, source.y + source.height / 2];
    return this.addWidget("chart", { chart, source: source.id, text: "" }, { near });
  }

  showWhole(object) {
    const { view } = this;
    const area = view.visibleArea;
    if (object.x < area.x || object.y < area.y + 70 / view.camera.zoom || object.x + object.width > area.x + area.width
      || object.y + object.height > area.y + area.height) {
      view.flyTo(view.cameraFor(object, { margin: 60, largest: Math.max(0.6, Math.min(1, view.camera.zoom)) }));
    }
  }

  // What stands in the first line of a widget: used when a press asks to type and names no place.
  mainSpot(object) {
    const { spots } = layoutOf(object, this.store.objects);
    return spots.find(spot => spot.field) || null;
  }
};
