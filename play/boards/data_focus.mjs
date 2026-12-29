// Data on the whole screen (focus.mjs): the same drawing as on the board, with scrolling, a bar of settings, a choice of many rows and
// keys.
import { THEMES } from "./shared/colors.mjs";
import { drawBody, homeState, layoutBody, talkOf } from "./shared/draw_records.mjs";
import { FIELD_KINDS, NAME, nameOfRecord, readSet, setValue, textOfValue, valueOf, VIEW_KINDS } from "./shared/records.mjs";
import { fieldOf, filtersOf, sortsOf } from "./shared/records_query.mjs";
import { dayAt } from "./shared/view_timeline.mjs";
import { anotherView, editRows, ownCopy, removeRows, rowMenu, rowWords, saveCsv } from "./data_actions.mjs";
import { beginDataDrag, borderOf } from "./data_drag.mjs";
import { addMark, fieldsWindow, filterWindow, lookWindow, sortWindow } from "./data_menus.mjs";
import { DataPlace } from "./data_place.mjs";
import { importRows } from "./data_files.mjs";
import { linkElsewhere } from "./home_data.mjs";
import { isGuest } from "./api.mjs";
import { element, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { paintParts } from "./paint.mjs";
import { closeRecord } from "./record_panel.mjs";
import { refreshLabel, refreshRows } from "./tracker_watch.mjs";
import { isFromTracker } from "./shared/tracker_rows.mjs";

const LAYERS = ["body", "left", "head", "corner", "foot", "footleft"];
const DRAG_FROM = 4;
const LONG_PRESS_MS = 380;
const SCROLL_EDGE = 40;
const KIND_ICON = { table: "table", kanban: "kanban", timeline: "timeline", matrix: "matrix", journey: "journey" };

class DataFocus extends DataPlace {
  constructor(host) {
    super(host.screen, host.id);
    this.host = host;
    this.stop = new AbortController();
    this.local = null;
    const { signal } = this.stop;
    this.canvas = element("canvas", { class: "datacanvas", tabindex: "0", role: "application", "aria-label": "Таблица данных" });
    this.sizer = element("div", { class: "datasizer" });
    this.scroller = element("div", { class: "datascroll" }, this.canvas, this.sizer);
    this.teller = element("p", { class: "datateller", role: "status" });
    this.findInput = element("input", { type: "search", class: "datafind", placeholder: "Найти в таблице", "aria-label": "Найти в таблице",
      oninput: () => {
        this.search = this.findInput.value;
        this.scroller.scrollTop = 0;
        this.changed();
      } });
    this.bar = element("div", { class: "databar" });
    this.rowsBar = element("div", { class: "databar rowsbar", hidden: true });
    this.node = element("div", { class: "datafocus" }, this.bar, this.rowsBar, this.scroller, this.teller);
    this.node.place = this;   // for the gates
    host.box.append(this.node);
    this.scroller.addEventListener("scroll", () => this.redraw(), { signal, passive: true });
    this.canvas.addEventListener("pointerdown", event => this.down(event), { signal });
    this.canvas.addEventListener("pointermove", event => this.move(event), { signal });
    this.canvas.addEventListener("pointerup", event => this.up(event), { signal });
    this.canvas.addEventListener("pointercancel", () => this.cancel(), { signal });
    this.canvas.addEventListener("contextmenu", event => this.menuAt(event), { signal });
    // The late mouse press after a touch (tools.mjs): the window that the touch has opened must not get it.
    addEventListener("pointerdown", () => {
      this.isLatePressDue = false;
    }, { signal, capture: true });
    for (const name of ["mousedown", "mouseup", "click"]) {
      addEventListener(name, event => {
        if (this.isLatePressDue) {
          event.preventDefault();
          event.stopPropagation();
        }
      }, { signal, capture: true });
    }
    // A finger that carries something must not scroll the page under it.
    this.canvas.addEventListener("touchmove", event => this.drag?.isOn && event.preventDefault(), { signal, passive: false });
    this.watcher = new ResizeObserver(() => this.changed());
    this.watcher.observe(this.scroller);
    this.themes = matchMedia("(prefers-color-scheme: dark)");
    this.themes.addEventListener("change", () => this.redraw(), { signal });
    this.changed();
    if (this.view.view === "timeline" && !this.view.end) {
      this.goToDay();
    }
    if (matchMedia("(pointer: fine)").matches) {
      this.canvas.focus({ preventScroll: true });
    }
  }

  // ---------------------------------------------------------------- the view, for a reader with their own settings over it

  get view() {
    const object = this.store.objects.get(this.id) || this.host.object;
    if (!this.local) {
      return object;
    }
    if (this.known?.object !== object || this.known.local !== this.local) {
      const view = { ...object, ...this.local };
      Object.keys(view).forEach(field => view[field] === null && delete view[field]);
      this.known = { object, local: this.local, view };
    }
    return this.known.view;
  }


  get mayLook() {
    return true;
  }

  setLook(set) {
    if (super.mayLook) {
      super.setLook(set);
      return;
    }
    this.local = { ...this.local, ...set };
    this.store.emit("objects", { ids: [] });
  }

  // ---------------------------------------------------------------- what is seen

  get layout() {
    const { clientWidth: width, clientHeight: height, scrollLeft: scrollX, scrollTop: scrollY } = this.scroller;
    const { view } = this;
    const answer = this.data;
    const mark = `${width}|${height}|${scrollX}|${scrollY}|${this.search}`;
    if (this.laid?.answer !== answer || this.laid.view !== view || this.laid.mark !== mark) {
      this.laid = { answer, view, mark, layout: layoutBody(view, answer, { x: 0, y: 0, width: Math.max(80, width),
        height: Math.max(80, height) }, { scrollX, scrollY, isFocus: true }) };
    }
    return this.laid.layout;
  }

  changed() {
    if (this.stop.signal.aborted || !this.store.objects.has(this.id)) {
      return;
    }
    const { set, byId } = this.data;
    if (!set) {
      this.showMissing();
      return;
    }
    this.missing?.remove();
    this.node.hidden = false;
    for (const id of this.chosen) {
      if (!byId.has(id)) {
        this.chosen.delete(id);
      }
    }
    this.showBar();
    this.showRowsBar();
    const { contentWidth, contentHeight } = this.layout;
    Object.assign(this.sizer.style, { width: `${Math.ceil(contentWidth)}px`, height: `${Math.ceil(contentHeight + 24)}px` });
    this.redraw();
  }

  // Rows of another board: they are on their way, or the board is closed to this person. Opens by itself when they come.
  showMissing() {
    const state = homeState.get(this.view.home);
    this.missing?.remove();
    this.missing = element("div", { class: "state" }, ...(state === "loading" ? [element("p", {}, "Читаю строки с другой доски")] : [
      element("h1", {}, this.view.home ? "Нет доступа к данным" : "Данных больше нет"), element("p", {}, this.view.home
        ? "Строки этой таблицы лежат на доске, которая вам не открыта." : "Строки этой таблицы убрали. Их можно вернуть из корзины доски."),
      this.view.home ? element("button", { type: "button", class: "primary", "data-action": "data-ask",
        onclick: () => this.tap({ kind: "ask" })
      }, "Попросить доступ") : null]));
    this.node.hidden = true;
    this.host.box.append(this.missing);
  }

  showBar() {
    const { view, set, shown, records } = this.data;
    const kind = view.view || "table";
    const [filters, sorts] = [filtersOf(view).length, sortsOf(view).length];
    const state = JSON.stringify([kind, filters, sorts, this.canEdit, readSet(set).fields.length]);
    this.teller.textContent = `${shown.length === records.length ? rowWords(records.length) : `${shown.length} из ${records.length}`}`;
    if (state === this.barState) {
      return;
    }
    this.barState = state;
    const button = (name, face, label, run, count = 0) => element("button", { type: "button", class: `ghost${count ? " is-on" : ""}`,
      "data-action": name, "aria-label": count ? `${label}: ${count}` : label, onclick: run }, icon(face, 18), element("span", {}, label),
    count ? element("b", {}, String(count)) : null);
    this.bar.replaceChildren(element("div", { class: "segments", role: "group", "aria-label": "Вид" }, Object.entries(VIEW_KINDS)
      .map(([name, label]) => element("button", { type: "button", "data-kind": name, "aria-pressed": String(name === kind), title: label,
        onclick: () => {
          this.scroller.scrollTo(0, 0);
          this.setLook({ view: name });
        } }, icon(KIND_ICON[name], 18), element("span", {}, label)))),
    ...[button("data-fields", "columns", "Поля", () => fieldsWindow(this)),
      button("data-filter", "funnel", "Отбор", () => filterWindow(this), filters),
      button("data-sort", "sort", "Порядок", () => sortWindow(this), sorts),
      button("data-look", "edit", "Вид", () => lookWindow(this))].filter(node => this.canEdit || node.dataset.action !== "data-fields"),
    kind === "timeline" ? button("data-fit", "fit", "Вместить всё", () => this.fitDays()) : "",
    kind === "timeline" ? button("data-today", "next", "Сегодня", () => this.goToDay()) : "",
    element("span", { class: "grow" }), this.findInput,
    this.canEdit ? element("button", { type: "button", class: "primary", "data-action": "data-row", onclick: () => this.startRow() },
      icon("plus", 18), element("span", {}, "Строка")) : "");
  }

  showRowsBar() {
    const count = this.chosen.size;
    this.rowsBar.hidden = !count;
    if (count) {
      const deed = (name, face, label, run, more = {}) => element("button", { type: "button", class: "ghost", "data-action": name,
        onclick: run,
        ...more }, icon(face, 18), element("span", {}, label));
      this.rowsBar.replaceChildren(element("b", { role: "status" }, `Выбрано: ${rowWords(count)}`), ...(this.canEdit ? [
        deed("rows-change", "edit", "Изменить поле", event => this.changeField(event.currentTarget)),
        deed("rows-more", "more", "Ещё", event => rowMenu(this, event.currentTarget, [...this.chosen], field => this.editMany(field))),
        deed("rows-remove", "trash", "Убрать", () => removeRows(this.store, this.id, [...this.chosen]))] : []),
      element("span", { class: "grow" }), deed("rows-all", "check", "Все", () => {
        this.data.shown.forEach(record => this.chosen.add(record.id));
        this.changedChoice();
      }), deed("rows-none", "close", "Снять", () => {
        this.chosen.clear();
        this.changedChoice();
      }));
    }
  }

  changedChoice() {
    this.showRowsBar();
    this.redraw();
  }

  changeField(anchor) {
    openMenu(anchor, readSet(this.data.set).fields.filter(field => !["formula", "updates", "files"].includes(field.kind))
      .map(field => ({ name: `change_${field.key}`, label: field.title, run: () => this.editMany(field) })));
  }

  // One window, the value goes to all chosen rows.
  editMany(field) {
    const ids = [...this.chosen];
    const record = this.store.objects.get(ids[0]);
    const box = (this.rowsBar.hidden ? this.bar : this.rowsBar).getBoundingClientRect();
    this.editAt(record, field, { x: box.left + 12, y: box.bottom, width: 280, height: 38 }, ids);
  }

  redraw() {
    if (!this.isDue) {
      this.isDue = true;
      requestAnimationFrame(() => {
        this.isDue = false;
        if (!this.stop.signal.aborted && this.store.objects.has(this.id) && this.scroller.isConnected) {
          this.paint();
        }
      });
    }
  }

  paint() {
    const { canvas, scroller, layout } = this;
    const { clientWidth: width, clientHeight: height } = scroller;
    const sharp = Math.min(2.5, devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * sharp) || canvas.height !== Math.round(height * sharp)) {
      Object.assign(canvas, { width: Math.round(width * sharp), height: Math.round(height * sharp) });
      Object.assign(canvas.style, { width: `${width}px`, height: `${height}px` });
    }
    const context = canvas.getContext("2d");
    const theme = document.documentElement.dataset.theme === "dark" ? THEMES.dark : THEMES.light;
    context.setTransform(sharp, 0, 0, sharp, 0, 0);
    context.fillStyle = theme.card;
    context.fillRect(0, 0, width, height);
    const answer = this.data;
    const { parts, windows } = drawBody(this.view, { theme, answer, talk: talkOf(this.store.objects), facts: this.facts(),
      chosen: this.chosen }, layout);
    const paint = { zoom: 1, pictures: id => this.screen.view.pictureOf(id) };
    for (const layer of LAYERS) {
      const own = parts.filter(part => part.layer === layer);
      const window = windows[layer] || layout.area;
      if (own.length) {
        context.save();
        context.beginPath();
        context.rect(window.x, window.y, window.width, window.height);
        context.clip();
        paintParts(context, own, paint);
        context.restore();
      }
    }
    context.setLineDash([]);
    context.globalAlpha = 1;
    this.windows = windows;
    const active = this.active && layout.spots.find(spot => spot.kind === "cell" && spot.key === this.active.key
      && spot.name === this.active.name);
    if (active) {
      const box = windows[active.isSticky ? "left" : "body"];
      context.save();
      context.beginPath();
      context.rect(box.x, box.y, box.width, box.height);
      context.clip();
      context.strokeStyle = theme.accent;
      context.lineWidth = 2;
      context.strokeRect(active.x + 1, active.y + 1, active.width - 2, active.height - 2);
      context.restore();
    }
    this.paintDrag(context, theme);
    // Pictures come later: look again when one has arrived.
    if (parts.some(part => part.picture && !paint.pictures(part.picture))) {
      clearTimeout(this.waiter);
      this.waiter = setTimeout(() => this.redraw(), 300);
    }
  }

  paintDrag(context, theme) {
    if (this.dragMark) {
      drawMark(context, this.dragMark, theme, point => point, 1);
    }
  }

  mark(mark) {
    this.dragMark = mark;
    this.redraw();
  }

  // ---------------------------------------------------------------- places

  toClient({ x, y, width, height }) {
    const box = this.canvas.getBoundingClientRect();
    return { x: box.left + x, y: box.top + y, width, height };
  }

  at(event) {
    const box = this.canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  }

  // A cell that scrolled under the standing column or the heading is not there for a press.
  isSeen(spot, x, y) {
    const { windows = {} } = this;
    const layer = ["cell", "openrow", "row", "fold", "group", "groupname", "newrow", "rowname", "lane", "newlane"].includes(spot.kind)
      ? (spot.kind === "cell"
      && !spot.isSticky ? "body" : "left") : ["field", "newfield"].includes(spot.kind) ? (spot.isSticky ? "corner" : "head")
      : spot.kind === "calc" ? (spot.isSticky ? "footleft" : "foot") : ["column", "stage", "newcolumn", "mark", "days"].includes(spot.kind)
        ? "head" : "body";
    const box = windows[layer];
    return !box || (x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height);
  }

  reveal(id) {
    this.changed();
    const line = this.layout.lines?.find(entry => entry.kind === "record" && entry.record.id === id);
    if (line) {
      const { bodyHeight } = this.layout;
      const { scrollTop } = this.scroller;
      if (line.top < scrollTop || line.top + line.height > scrollTop + bodyHeight) {
        this.scroller.scrollTop = Math.max(0, line.top - bodyHeight / 2);
      }
      return;
    }
    // In a kanban the new card stands low in its square.
    const row = this.layout.lanes?.find(lane => lane.cells.some(cell => cell.cards.some(card => card.record.id === id)));
    const card = row?.cells.flatMap(cell => cell.cards).find(entry => entry.record.id === id);
    if (card && (row.top + card.top + 120 > this.scroller.scrollTop + this.layout.bodyHeight || row.top
      + card.top < this.scroller.scrollTop)) {
      this.scroller.scrollTop = row.top + card.top - 80;
    }
  }

  // The new field and the place for the next one come into sight.
  showField(key) {
    this.changed();
    const spot = this.layout.spots.find(entry => entry.kind === "field" && entry.key === key);
    if (!spot) {
      this.scroller.scrollLeft = this.scroller.scrollWidth;
    } else if (spot.x + spot.width > this.layout.area.width - 160) {
      this.scroller.scrollLeft += spot.x + spot.width - this.layout.area.width + 170;
    }
  }

  leave() {
    this.host.close();
  }

  fitDays() {
    this.setLook(this.wholeDays());
  }

  goToDay(day = null) {
    if (this.view.end || (day !== null && (day < this.layout.from || day > this.layout.until))) {
      this.setLook({ start: null, end: null });
      this.changed();
    }
    const { layout } = this;
    const wanted = day ?? Math.floor(Date.parse(`${this.today}T00:00:00Z`) / 86400000);
    this.scroller.scrollLeft = Math.max(0, (wanted - layout.from) * layout.dayWidth - (layout.area.width - layout.names) * 0.25);
    this.redraw();
  }

  // ---------------------------------------------------------------- hands

  down(event) {
    if (event.button) {
      return;
    }
    const at = this.at(event);
    this.press = { x: event.clientX, y: event.clientY, at, id: event.pointerId, isTouch: event.pointerType !== "mouse" };
    const begin = () => {
      const action = beginDataDrag(this, at);
      this.drag = action && { action, isOn: false };
    };
    if (this.press.isTouch) {
      this.timer = setTimeout(() => {
        begin();
        if (this.drag) {
          this.drag.isOn = true;
          this.canvas.setPointerCapture(event.pointerId);
          navigator.vibrate?.(12);
          this.drag.action.move(at);
        }
      }, LONG_PRESS_MS);
    } else {
      begin();
      this.canvas.setPointerCapture(event.pointerId);
    }
  }

  move(event) {
    const at = this.at(event);
    if (!this.press) {
      this.canvas.style.cursor = event.pointerType === "mouse" ? this.cursorAt(at) : "";
      return;
    }
    const far = Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y);
    if (far > DRAG_FROM * 2) {
      this.press.hasMoved = true;
    }
    if (this.press.isTouch && !this.drag?.isOn) {
      if (far > DRAG_FROM * 2) {
        clearTimeout(this.timer);
      }
      return;
    }
    if (this.drag && (this.drag.isOn || far > DRAG_FROM)) {
      this.drag.isOn = true;
      this.canvas.style.cursor = this.drag.action.cursor || "grabbing";
      this.drag.action.move(at);
      this.pullAlong(at);
    }
  }

  // The view follows a hand that carries something to its edge.
  pullAlong([x, y]) {
    const { width, height } = this.layout.area;
    const step = (value, size) => (value < SCROLL_EDGE ? -12 : value > size - SCROLL_EDGE ? 12 : 0);
    this.scroller.scrollBy(step(x, width), step(y, height));
  }

  up(event) {
    clearTimeout(this.timer);
    const { press, drag } = this;
    this.press = null;
    this.drag = null;
    if (drag?.isOn) {
      drag.action.finish(this.at(event));
      this.changed();
      return;
    }
    if (press && !press.hasMoved) {
      this.isLatePressDue = press.isTouch;
      this.canvas.focus({ preventScroll: true });
      const spot = this.spotAt(...press.at);
      if (spot?.kind === "days" || spot?.kind === "line") {
        this.pressDays(spot, press.at, event);
      } else {
        this.tap(spot, event);
      }
    }
  }

  // The second press on a day makes a milestone, on an empty line of a row its days.
  pressDays(spot, at, event) {
    const now = performance.now();
    const isDouble = this.lastPress && now - this.lastPress < 400;
    this.lastPress = isDouble ? 0 : now;
    clearTimeout(this.dayTimer);
    if (spot.kind === "line") {
      if (isDouble && this.canEdit) {
        this.openRow(spot.key);
      }
      return;
    }
    if (isDouble && this.canEdit) {
      addMark(this, new Date(dayAt(this.layout, at[0]) * 86400000).toISOString().slice(0, 10));
      return;
    }
    this.dayTimer = setTimeout(() => this.tap(spot, event), 260);
  }

  cancel() {
    clearTimeout(this.timer);
    this.drag?.action.cancel?.();
    this.drag = null;
    this.press = null;
  }

  cursorAt(at) {
    if (this.canEdit && borderOf(this, at)) {
      return "col-resize";
    }
    const spot = this.spotAt(...at);
    return !spot || ["square", "line"].includes(spot.kind) ? "default" : spot.kind === "link" ? "crosshair" : spot.kind === "cell"
      ? "cell" : "pointer";
  }

  menuAt(event) {
    event.preventDefault();
    const spot = this.spotAt(...this.at(event));
    if (spot?.record) {
      const ids = this.chosen.has(spot.record.id) ? [...this.chosen] : [spot.record.id];
      rowMenu(this, { x: event.clientX, y: event.clientY }, ids, field => (ids.length > 1 ? this.editMany(field)
        : this.editAt(spot.record, field, { x: event.clientX, y: event.clientY, width: 260, height: 38 }, ids)));
    } else if (spot && ["field", "column", "lane", "groupname"].includes(spot.kind)) {
      this.tap(spot, event);
    }
  }

  // ---------------------------------------------------------------- keys

  choose(spot) {
    this.active = { key: spot.key, name: spot.name };
    this.tellActive();
    this.redraw();
  }

  tellActive() {
    const { set, byId } = this.data;
    const record = byId.get(this.active?.key);
    const field = record && fieldOf(set, this.active.name);
    if (field) {
      this.canvas.setAttribute("aria-label", `${nameOfRecord(record)}. ${field.title || FIELD_KINDS[field.kind]}: ${textOfValue(valueOf(
        record, field, set), field, set, byId) || "пусто"}`);
    }
  }

  key(event) {
    const { code, key } = event;
    if ((event.ctrlKey || event.metaKey) && code === "KeyF") {
      this.findInput.focus();
      return true;
    }
    if (event.target !== this.canvas) {
      return false;
    }
    if (code === "Escape" && (this.active || this.chosen.size)) {
      this.active = null;
      this.chosen.clear();
      this.changedChoice();
      return true;
    }
    if ((this.view.view || "table") !== "table" || event.ctrlKey || event.metaKey || event.altKey) {
      return false;
    }
    const { lines, columns } = this.layout;
    const rows = lines.filter(line => line.kind === "record").map(line => line.record);
    const names = [NAME, ...columns.map(column => column.key).filter(name => name !== NAME)];
    const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], Tab: [event.shiftKey ? -1 : 1, 0] }[code];
    if (step && rows.length) {
      const all = [NAME, ...readSet(this.data.set).fields.map(field => field.key)].filter(name => names.includes(name)
        || this.laidOut(name));
      const row = Math.max(0, Math.min(rows.length - 1, this.active ? rows.findIndex(record => record.id === this.active.key) + step[1]
        : 0));
      const column = Math.max(0, Math.min(all.length - 1, this.active ? all.indexOf(this.active.name) + step[0] : 0));
      this.active = { key: rows[row].id, name: all[column] };
      this.showActive();
      this.tellActive();
      return true;
    }
    const record = this.active && this.data.byId.get(this.active.key);
    if (!record) {
      return false;
    }
    const field = fieldOf(this.data.set, this.active.name);
    if (code === "Space") {
      this.pick(record.id, event);
      return true;
    }
    if (!this.canEdit || !field) {
      return false;
    }
    if (code === "Enter" || code === "F2") {
      this.editCell(record, field);
      return true;
    }
    if (code === "Delete" || code === "Backspace") {
      if (!["formula", "updates", "files"].includes(field.kind)) {
        editRows(this.store, this.chosen.has(record.id) ? [...this.chosen] : [record.id], entry => setValue(entry, field,
          ["multi", "person", "depends"].includes(field.kind) ? [] : field.kind === "check" ? false : ""));
      }
      return true;
    }
    if (key.length === 1 && ["name", "text", "number", "link"].includes(field.kind)) {
      this.editCell(record, field, { firstLetter: key });
      return true;
    }
    return false;
  }

  // After a value is written the arrows work again. A press on another field keeps its own focus.
  takeKeys() {
    setTimeout(() => {
      if (document.activeElement === document.body && !document.querySelector(".menu, .layer") && this.canvas.isConnected) {
        this.canvas.focus({ preventScroll: true });
      }
    });
  }

  laidOut(name) {
    return !!this.layout.columns.find(column => column.key === name);
  }

  showActive() {
    this.reveal(this.active.key);
    const { stickyRight, area } = this.layout;
    const spot = this.layout.spots.find(entry => entry.kind === "cell" && entry.key === this.active.key && entry.name === this.active.name);
    if (spot && !spot.isSticky) {
      const over = spot.x + spot.width - area.width;
      this.scroller.scrollLeft += spot.x < stickyRight ? spot.x - stickyRight : over > 0 ? over : 0;
    } else if (spot) {
      this.scroller.scrollLeft = 0;
    }
    this.redraw();
  }

  // ---------------------------------------------------------------- the menu of the whole

  menu() {
    const { screen, id, store } = this;
    return [
      this.canEdit ? { name: "data_another", icon: "copy", label: "Ещё один вид тех же строк", run: () => {
        const kind = this.view.view || "table";
        this.leave();
        anotherView(screen, id, kind);
      } } : null,
      this.canEdit ? { name: "data_own", icon: "copy", label: "Своя копия, дальше отдельно", run: () => {
        this.leave();
        ownCopy(screen, id);
      } } : null,
      super.mayLook && !isGuest() ? { name: "data_link", icon: "link", label: "Поставить и на другую доску",
        run: () => linkElsewhere(screen, this.view) } : null,
      this.canEdit ? { name: "data_import", icon: "import", label: "Строки из файла CSV", run: () => importRows(this) } : null,
      this.canEdit && isFromTracker(this.data.set) ? { name: "data_refresh", icon: "undo", label: refreshLabel(this.data.set),
        run: () => refreshRows(store, this.data.set) } : null,
      { name: "data_csv", icon: "export", label: "Скачать CSV", run: () => saveCsv(store, id, this.search) },
      { name: "data_history", icon: "history", label: "Что менялось", run: () => this.showHistory() },
    ];
  }

  async showHistory() {
    const { openDataHistory } = await import("./data_history.mjs");
    openDataHistory(this);
  }

  close() {
    closeRecord();
    this.stop.abort();
    this.watcher.disconnect();
    clearTimeout(this.timer);
    clearTimeout(this.waiter);
    this.node.remove();
    this.missing?.remove();
  }
}

// The thing in the hand: its name beside the pointer, the line or the box where it would go, a wire to the next bar.
export function drawMark(context, { label, at, line, ghost, wire }, theme, toScreen, zoom) {
  const box = area => {
    const [left, top] = toScreen([area.x, area.y]);
    return [left, top, area.width * zoom, area.height * zoom];
  };
  context.setLineDash([]);
  context.fillStyle = theme.accent;
  if (ghost) {
    context.globalAlpha = 0.18;
    context.fillRect(...box(ghost));
    context.globalAlpha = 1;
  }
  if (line) {
    const [x, y, width, height] = box(line);
    context.fillRect(x, y, Math.max(3, width), Math.max(3, height));
  }
  if (wire) {
    const [[startX, startY], [endX, endY]] = wire.map(toScreen);
    context.strokeStyle = theme.accent;
    context.lineWidth = 2.5;
    context.beginPath();
    context.moveTo(startX, startY);
    context.lineTo(endX, endY);
    context.stroke();
  }
  if (label) {
    const [x, y] = toScreen(at);
    context.font = "600 13px \"Segoe UI\", system-ui, sans-serif";
    context.textAlign = "left";
    const words = label.length > 42 ? `${label.slice(0, 41)}…` : label;
    const { width } = context.measureText(words);
    const left = Math.max(4, Math.min(context.canvas.clientWidth - width - 24, x + 14));
    context.fillStyle = theme.ink;
    context.beginPath();
    context.roundRect(left, y + 14, width + 20, 28, 8);
    context.fill();
    context.fillStyle = theme.card;
    context.fillText(words, left + 10, y + 33);
  }
}

export const dataFocus = host => new DataFocus(host);
