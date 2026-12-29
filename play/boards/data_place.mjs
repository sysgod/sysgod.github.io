// Where a view of data is worked with: the widget on the board or the whole screen. Both answer the same questions, so a press and a drag
// mean the same in both (data_drag.mjs). A place knows its view, its layout, where a spot lies on the screen and which rows are chosen.
import { layoutOf } from "./shared/widgets.mjs";
import { cellField, cellsOf } from "./shared/cells.mjs";
import { dayNow, factsNow } from "./shared/draw_records.mjs";
import { wholeSpan } from "./shared/view_timeline.mjs";
import { NAME, readSet, setValue, valueOf } from "./shared/records.mjs";
import { fieldOf, mendDays, spanFields } from "./shared/records_query.mjs";
import { addRow, editRows, readData } from "./data_actions.mjs";
import { addField, addGroup, calcMenu, daysMenu, fieldMenu, fieldWindow, filterWindow, groupMenu, markMenu,
  viewEntries } from "./data_menus.mjs";
import { openMenu, toast } from "./dom.mjs";
import { openFocus } from "./focus.mjs";
import { openRecord } from "./record_panel.mjs";
import { editValue } from "./value_editors.mjs";
import { askForData, mayEditHome } from "./home_data.mjs";

export class DataPlace {
  constructor(screen, id) {
    this.screen = screen;
    this.store = screen.store;
    this.id = id;
    this.chosen = new Set();
    this.search = "";
  }

  get view() {
    return this.store.objects.get(this.id);
  }

  // The news of the board where the rows live.
  hurry() {
    this.store.hurry();
    this.store.linked?.hurry();
  }

  // The same object as long as nothing in it changes: layouts are kept by it.
  get data() {
    return readData(this.view, this.store.objects, this.search);
  }

  // Rows of another board are changed with the rights the person has there.
  get canEdit() {
    return this.mayLook && mayEditHome(this.store, this.view.home);
  }

  // May the look of the view be set up here: on the board only by those who change it.
  get mayLook() {
    return this.store.canEdit && !!this.view && !this.view.locked;
  }

  setLook(set) {
    this.store.edit([{ id: this.id, set }]);
  }

  get today() {
    return dayNow();
  }

  spotAt(x, y) {
    const { spots } = this.layout;
    for (let i = spots.length - 1; i >= 0; i--) {
      const spot = spots[i];
      if (x >= spot.x && y >= spot.y && x <= spot.x + spot.width && y <= spot.y + spot.height && this.isSeen(spot, x, y)) {
        return spot;
      }
    }
    return null;
  }

  isSeen() {
    return true;
  }

  anchorOf(spot) {
    const { x, y, width, height } = this.toClient(spot);
    return { x, y: y + height, width };
  }

  openRow(id) {
    openRecord(this.screen, id, { setField: key => fieldWindow(this, key) });
  }

  // Puts the hand into a value. After Enter it goes one row down, after Tab to the next field.
  editCell(record, field, { firstLetter = "", ids = null } = {}) {
    const spot = this.spotOf(record.id, field.key);
    if (!spot) {
      return;
    }
    const isChosen = this.chosen.has(record.id) && this.chosen.size > 1;
    editValue({ screen: this.screen, ids: ids || (isChosen ? [record.id, ...[...this.chosen].filter(id => id !== record.id)] : [record.id]),
      field, set: () => this.data.set, records: () => this.data.records }, this.toClient(spot), { firstLetter,
      setField: key => fieldWindow(this, key), onDone: how => {
        if (how) {
          this.goOn(record.id, field.key, how);
        }
        this.takeKeys?.();
      } });
  }

  // The same window at any place of the screen: for many rows, from a menu.
  editAt(record, field, box, ids) {
    editValue({ screen: this.screen, ids, field, set: () => this.data.set, records: () => this.data.records }, box,
      { setField: key => fieldWindow(this, key) });
  }

  spotOf(id, name) {
    const { spots } = this.layout;
    return spots.find(spot => spot.key === id && spot.kind === "cell" && spot.name === name)
      || spots.find(spot => spot.key === id && ["card", "rowname", "bar"].includes(spot.kind));
  }

  goOn(id, name, how) {
    const cells = this.layout.spots.filter(spot => spot.kind === "cell");
    const here = cells.findIndex(spot => spot.key === id && spot.name === name);
    if (here < 0) {
      return;
    }
    const next = how === "down" ? cells.slice(here + 1).find(spot => spot.name === name) : how === "right" ? cells[here + 1]
      : cells[here - 1];
    if (next) {
      this.choose?.(next);
      if (["name", "text", "number", "link"].includes(next.column.kind) && how !== "down") {
        this.editCell(next.record, next.column);
      }
    }
  }

  // A new row with its name ready to be written.
  startRow({ groups = [], under = "", after = "", values = {} } = {}) {
    const id = addRow(this.store, this.id, { groups, under, after, values });
    if (id) {
      this.reveal(id);
      requestAnimationFrame(() => {
        const record = this.store.objects.get(id);
        if (record && this.spotOf(id, NAME)) {
          this.editCell(record, fieldOf(this.data.set, NAME), { ids: [id] });
        } else if (record) {
          this.openRow(id);
        }
      });
    }
    return id;
  }

  flip(key, name = "fold") {
    if (!this.mayLook) {
      toast("Сворачивать здесь могут те, кто меняет доску");
      return;
    }
    this.setLook({ [cellField(key, name)]: cellsOf(this.view).get(key)?.[name] ? null : 1 });
  }

  // Which fields and values a square of a kanban stands for.
  groupsAt({ column, lane, group }) {
    const { layout } = this;
    const { set, view } = this.data;
    return group ? [{ field: readSet(set).byKey.get(view.groupBy), group }] : [{ field: layout.columnField, group: column },
      { field: layout.laneField, group: lane }].filter(entry => entry.field && entry.group);
  }

  // One press. isSecond: the view was already being worked with, so a cell opens; the first press on the board only chooses the widget.
  tap(spot, event, { isSecond = true } = {}) {
    if (!spot) {
      return false;
    }
    const { set } = this.data;
    const anchor = () => this.anchorOf(spot);
    const guard = run => () => (this.canEdit ? run() : toast("Менять таблицу могут те, кому открыта правка доски"));
    const deeds = {
      ask: () => askForData(this.screen, this.view),
      open: () => openFocus(this.screen, this.id), more: () => openFocus(this.screen, this.id),
      views: guard(() => openMenu(anchor(), viewEntries(this.view.view, kind => this.store.edit([{ id: this.id, set: { view: kind } }])))),
      filters: guard(() => filterWindow(this)),
      openrow: () => this.openRow(spot.key), card: () => this.openRow(spot.key), rowname: () => this.openRow(spot.key),
      bar: () => this.openRow(spot.key),
      fold: () => this.flip(spot.key.slice(2)), group: () => this.flip(spot.key),
      groupname: () => groupMenu(this, anchor(), spot),
      row: () => this.pick(spot.key, event),
      field: () => fieldMenu(this, anchor(), spot.key), newfield: guard(() => addField(this, anchor())),
      calc: guard(() => calcMenu(this, anchor(), spot.key)),
      newrow: guard(() => this.startRow({ groups: this.data.view.groupBy ? this.groupsAt(spot) : [] })),
      newcard: guard(() => this.startRow({ groups: this.groupsAt(spot) })),
      column: () => (spot.column.isFolded ? this.flip(spot.key) : groupMenu(this, anchor(), spot)),
      lane: () => (spot.lane.isFolded ? this.flip(spot.key) : groupMenu(this, anchor(), spot)),
      square: () => spot.column.isFolded && this.flip(spot.column.id),
      newcolumn: guard(() => addGroup(this, this.layout.columnField)), newlane: guard(() => addGroup(this, this.layout.laneField)),
      mend: guard(() => editRows(this.store, [spot.key], record => mendDays(record, spanFields(this.view, set), set, this.today))),
      goto: () => this.goToDay(spot.days.from), mark: () => markMenu(this, anchor(), spot.key), days: () => daysMenu(this, anchor()),
      link: guard(() => this.linkRow(spot)),
    };
    if (spot.kind === "cell") {
      this.choose?.(spot);
      if (isSecond && this.canEdit) {
        this.editCell(spot.record, spot.column);
      }
      return true;
    }
    if (!deeds[spot.kind]) {
      return false;
    }
    // On the board the first press on what changes something only chooses the widget; ways in and out work at once.
    if (!isSecond && ["newrow", "newcard", "calc", "field", "column", "lane", "groupname", "newcolumn", "newlane",
      "row"].includes(spot.kind)) {
      return false;
    }
    deeds[spot.kind]();
    return true;
  }

  // The field «Зависит от» of this bar: made when the table has none.
  linkRow(spot) {
    const field = this.dependsField();
    this.editCell(this.store.objects.get(spot.key), field);
  }

  dependsField() {
    const { set } = this.data;
    const known = readSet(set).fields.find(field => field.kind === "depends");
    if (known) {
      return known;
    }
    const key = `c${Math.random().toString(36).slice(2, 7)}`;
    this.store.edit([{ id: set.id, set: { [cellField(key, "title")]: "Зависит от", [cellField(key, "kind")]: "depends",
      [cellField(key, "order")]: readSet(set).fields.length + 1 } }]);
    return readSet(this.data.set).byKey.get(key);
  }

  // `to` waits for `from`.
  joinRows(from, to) {
    const field = this.dependsField();
    const { set, byId } = this.data;
    const waits = (id, seen = new Set()) => id === to || (!seen.has(id) && !!seen.add(id) && byId.has(id)
      && valueOf(byId.get(id), field, set).some(entry => waits(entry, seen)));
    if (from === to || waits(from)) {
      toast("Так получится круг: каждая будет ждать другую", { isBad: true });
      return;
    }
    editRows(this.store, [to], record => setValue(record, field, [...new Set([...valueOf(record, field, set), from])]));
  }

  pick(id, event) {
    const rows = this.layout.spots.filter(spot => spot.kind === "row").map(spot => spot.key);
    if (event?.shiftKey && this.lastPick) {
      const [first, last] = [rows.indexOf(this.lastPick), rows.indexOf(id)].sort((one, other) => one - other);
      rows.slice(Math.max(0, first), last + 1).forEach(row => this.chosen.add(row));
    } else if (this.chosen.has(id)) {
      this.chosen.delete(id);
    } else {
      this.chosen.add(id);
    }
    this.lastPick = id;
    this.changedChoice();
  }

  facts() {
    return factsNow();
  }

  changedChoice() {
    this.redraw();
  }

  wholeDays() {
    const span = wholeSpan(this.data, this.view, this.today);
    const show = day => new Date(day * 86400000).toISOString().slice(0, 10);
    const spare = Math.max(1, Math.round((span.until - span.from) * 0.04));
    return { start: show(span.from - spare), end: show(span.until + spare) };
  }
}

const places = new WeakMap();

export class BoardPlace extends DataPlace {
  isBoard = true;

  // One place for a widget as long as the board is open, so its chosen rows are remembered.
  static of(screen, id) {
    const known = places.get(screen) || new Map();
    places.set(screen, known);
    if (!known.has(id)) {
      known.set(id, new BoardPlace(screen, id));
    }
    return known.get(id);
  }

  get layout() {
    const { body, spots } = layoutOf(this.view, this.store.objects);
    return { ...body, spots };
  }

  toClient({ x, y, width, height }) {
    const { view } = this.screen;
    const [left, top] = view.toScreen(x, y);
    const box = view.canvas.getBoundingClientRect();
    const { zoom } = view.camera;
    return { x: box.left + left, y: box.top + top, width: width * zoom, height: height * zoom };
  }

  // Rows are chosen on the whole screen; on the board a press on the handle opens the row.
  pick(id) {
    this.openRow(id);
  }

  redraw() {
    this.screen.view.invalidate();
  }

  // What a drag shows over the board (data_hands.mjs draws it).
  mark(mark) {
    this.screen.dataMark = mark;
    this.redraw();
  }

  // On the board the whole widget is seen anyway.
  reveal() {
    return this.redraw();
  }

  leave() {
    return this.redraw();
  }

  showField() {
    return this.redraw();
  }

  fitDays() {
    this.setLook(this.wholeDays());
  }

  goToDay(day = null) {
    const { layout } = this;
    const first = (day ?? Math.floor(Date.parse(`${this.today}T00:00:00Z`) / 86400000)) - Math.ceil((layout.until - layout.from) / 6);
    if (!this.canEdit) {
      openFocus(this.screen, this.id);
      return;
    }
    this.store.edit([{ id: this.id, set: { start: new Date(first * 86400000).toISOString().slice(0, 10), end: null } }]);
  }
}
