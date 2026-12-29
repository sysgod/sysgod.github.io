// A dashboard: rows of widgets, every widget is a view of this table or of another one. Everybody looks; who may shape the table turns on
// «Изменить панель» and then adds, moves, stretches and removes (spec WK-03 «Панель»). grid is the open table (tableview.js).
import { button, icon, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { newSource } from "./basedialogs.js";
import { followDrag } from "./tablebody.js";
import { parseTable, VIEW_KINDS, writeView } from "./table.js";
import { createTable } from "./tableview.js";
import { newView } from "./tableviews.js";
import { draftInto } from "./tableai.js";
import { viewDialog } from "./viewsettings.js";
import { VIEW_ICONS } from "./viewkinds.js";

const MOST_WIDGETS = 12;
const MOST_IN_ROW = 4;
const LEAST_SHARE = 15;
const HEIGHT = { least: 140, middle: 320, most: 1200, step: 20 };
const HEAD_HEIGHT = 46;
const PADDING = 20;
const NEW_KINDS = ["chart", "table", "board", "list", "calendar", "timeline", "gallery", "feed", "map"];

const copyRows = rows => rows.map(row => ({ ...row, widgets: row.widgets.map(widget => ({ ...widget })) }));
const countOf = rows => rows.reduce((sum, row) => sum + row.widgets.length, 0);

// Shares of a row always make a whole.
function level(widgets) {
  const own = widgets.map(widget => widget.share || 100 / widgets.length);
  const sum = own.reduce((total, share) => total + share, 0);
  const shares = own.map(share => Math.max(LEAST_SHARE, Math.round(share / sum * 100)));
  const extra = shares.reduce((total, share) => total + share, 0) - 100;
  shares[shares.indexOf(Math.max(...shares))] -= extra;
  widgets.forEach((widget, index) => {
    widget.share = shares[index];
  });
}

export function drawDashboard(grid) {
  const { view, table, memory, canShape } = grid;
  const isEditing = canShape && !!memory.isPanelOpen;
  const rows = copyRows(view.rows || []);
  rows.forEach(row => level(row.widgets));
  const viewOf = name => table.views.find(entry => entry.name.toLowerCase() === name.toLowerCase() && entry.kind !== "dashboard");

  const save = next => {
    const kept = next.filter(row => row.widgets.length);
    kept.forEach(row => level(row.widgets));
    return grid.changeView({ rows: kept });
  };
  // Takes a widget out and puts it to another place: { row, at } in an old row, or { before } for a row of its own.
  function move(from, goal) {
    const next = copyRows(rows);
    const [widget] = next[from.row].widgets.splice(from.at, 1);
    if (goal.before !== undefined) {
      next.splice(goal.before, 0, { height: rows[from.row].height, widgets: [{ ...widget, share: 100 }] });
    } else {
      if (goal.row !== from.row && next[goal.row].widgets.length >= MOST_IN_ROW) {
        toast(`В одном ряду не больше ${MOST_IN_ROW} виджетов`);
        return;
      }
      const at = goal.row === from.row && goal.at > from.at ? goal.at - 1 : goal.at;
      const share = goal.row === from.row ? widget.share : 100 / next[goal.row].widgets.length;
      next[goal.row].widgets.splice(at, 0, { ...widget, share });
    }
    save(next);
  }
  // A new widget joins the last row while it is short, else it begins a new one.
  function put(name) {
    const fresh = copyRows(grid.view.rows || []);
    const last = fresh[fresh.length - 1];
    if (last && last.widgets.length < 2) {
      last.widgets.push({ name, share: 50 });
      last.widgets[0].share = 50;
    } else {
      fresh.push({ widgets: [{ name, share: 100 }], height: 0 });
    }
    save(fresh);
  }

  function add() {
    if (countOf(rows) >= MOST_WIDGETS) {
      toast(`На панели уже ${MOST_WIDGETS} виджетов, больше не помещается. Уберите лишний`);
      return;
    }
    const shown = new Set(rows.flatMap(row => row.widgets.map(widget => widget.name.toLowerCase())));
    const ready = table.views.filter(entry => entry.kind !== "dashboard" && !shown.has(entry.name.toLowerCase()));
    const choose = run => () => {
      opened.close();
      run();
    };
    const create = (kind, words = {}) => choose(() => {
      const fresh = newView(grid, kind);
      if (fresh) {
        const name = words.name ? grid.freeViewName(words.name) : fresh.name;
        if (grid.replaceView(name, { ...fresh, ...words, name }, null, { isQuiet: true })) {
          put(name);
        }
      }
    });
    const entry = (label, sign, run) => button(label, run, { class: "result", icon: sign });
    const opened = openDialog("Добавить виджет", make("div", { class: "dialog-body widget-choice" },
      ready.length ? make("section", {}, make("strong", { text: "Готовые виды" }), ready.map(item => entry(item.name, VIEW_ICONS[item.kind],
        choose(() => put(item.name))))) : null,
      make("section", {}, make("strong", { text: "Новый" }), make("div", { class: "widget-kinds" }, entry("Число", "chart", create("chart",
        { name: "Число", chart: "number", group: "" })),
        NEW_KINDS.map(kind => entry(VIEW_KINDS[kind], VIEW_ICONS[kind], create(kind))))),
      button("Из другой таблицы", choose(() => newSource(grid, () => {}, put)), { class: "quiet", icon: "link" }),
      button("Новая панель по описанию", choose(() => draftInto(grid, "dashboard")), { class: "quiet", icon: "bulb",
        data: { role: "panel-words" } })));
  }

  function widgetMenu(anchor, place, item) {
    const { widgets } = rows[place.row];
    const resize = change => () => {
      const next = copyRows(rows);
      const wanted = Math.min(100 - LEAST_SHARE * (widgets.length - 1), Math.max(LEAST_SHARE, widgets[place.at].share + change));
      const others = 100 - widgets[place.at].share;
      next[place.row].widgets.forEach((widget, index) => {
        widget.share = index === place.at ? wanted : widget.share / others * (100 - wanted);
      });
      save(next);
    };
    const isAlone = widgets.length === 1;
    openMenu(anchor, [
      item ? { label: "Настроить", icon: "settings", run: () => viewDialog(grid, item.name) } : null,
      item && countOf(rows) < MOST_WIDGETS ? { label: "Дублировать", icon: "copy", run() {
        const name = grid.freeViewName(item.name);
        if (grid.replaceView(name, { ...item, name }, null, { isQuiet: true })) {
          put(name);
        }
      } } : null,
      place.at > 0 ? { label: "Левее", icon: "up", run: () => move(place, { row: place.row, at: place.at - 1 }) } : null,
      place.at < widgets.length - 1 ? { label: "Правее", icon: "down", run: () => move(place, { row: place.row, at: place.at + 2 }) }
        : null,
      place.row > 0 ? { label: "В ряд выше", icon: "up", run: () => move(place, { row: place.row - 1,
        at: rows[place.row - 1].widgets.length }) } : null,
      place.row < rows.length - 1 ? { label: "В ряд ниже", icon: "down", run: () => move(place, { row: place.row + 1, at: 0 }) } : null,
      isAlone ? null : { label: "Отдельным рядом", icon: "plus", run: () => move(place, { before: place.row + 1 }) },
      isAlone ? null : { label: "Шире", icon: "plus", run: resize(10) },
      isAlone ? null : { label: "Уже", icon: "close", run: resize(-10) },
      { label: "Убрать с панели", icon: "trash", danger: true, run() {
        const next = copyRows(rows);
        next[place.row].widgets.splice(place.at, 1);
        if (save(next)) {
          toast(`«${widgets[place.at].name}» убран с панели, сам вид остался вкладкой`, { label: "Вернуть",
            run: () => grid.changeView({ rows }) });
        }
      } },
    ], { label: widgets[place.at].name });
  }

  function dragWidget(box, place, start) {
    if (start.pointerType !== "mouse" || start.button || start.target.closest("button")) {
      return;
    }
    let goal = null;
    let mark = null;
    followDrag(start, { onMove(event) {
      box.classList.add("is-dragged");
      mark?.classList.remove("is-target", "is-after");
      goal = null;
      const under = document.elementsFromPoint(event.clientX, event.clientY).filter(element => grid.box.contains(element)
        && !box.contains(element));
      mark = under.map(element => element.closest(".dash-gap")).find(Boolean)
        || under.map(element => element.closest(".widget")).find(Boolean) || null;
      if (mark?.classList.contains("dash-gap")) {
        goal = { before: Number(mark.dataset.before) };
      } else if (mark) {
        const area = mark.getBoundingClientRect();
        const isAfter = event.clientX > area.left + area.width / 2;
        mark.classList.toggle("is-after", isAfter);
        goal = { row: Number(mark.dataset.row), at: Number(mark.dataset.at) + (isAfter ? 1 : 0) };
      }
      mark?.classList.add("is-target");
    }, onDrop() {
      box.classList.remove("is-dragged");
      mark?.classList.remove("is-target", "is-after");
      if (goal) {
        move(place, goal);
      }
    } });
  }

  // The edge between two neighbours moves both; the edge under a row changes its height.
  function dragEdge(line, place, start) {
    start.preventDefault();
    const { widgets } = rows[place.row];
    const [left, right] = [widgets[place.at], widgets[place.at + 1]];
    const whole = line.getBoundingClientRect().width;
    const both = left.share + right.share;
    let share = left.share;
    followDrag(start, { onMove(event) {
      share = Math.min(both - LEAST_SHARE, Math.max(LEAST_SHARE, Math.round(left.share + (event.clientX - start.clientX) / whole * 100)));
      line.style.gridTemplateColumns = widgets
        .map((widget, index) => `minmax(0, ${index === place.at ? share : index === place.at + 1 ? both - share : widget.share}fr)`)
          .join(" ");
    }, onDrop() {
      [left.share, right.share] = [share, both - share];
      save(rows);
    } });
  }

  function dragBottom(line, row, start) {
    start.preventDefault();
    const before = line.getBoundingClientRect().height;
    followDrag(start, { onMove(event) {
      row.height = Math.min(HEIGHT.most, Math.max(HEIGHT.least, Math.round((before
        + event.clientY - start.clientY) / HEIGHT.step) * HEIGHT.step));
      line.style.height = `${row.height}px`;
    }, onDrop: () => save(rows) });
  }

  function drawInside(item, height) {
    // The filter of the dashboard joins the one of the view; a table without such a column shows everything.
    const words = writeView({ ...item, from: "", filters: [...item.filters, ...view.filters], where: [item.where,
      view.where].filter(Boolean)
      .map((text, _, list) => (list.length > 1 ? `(${text})` : text)).join(" and ") });
    const source = item.from || `[[${grid.options.path}#${table.name}]]`;
    return createTable({ kind: "linked", raw: `\`\`\`linked ${source}\n${words}\n\`\`\`\n` }, { ...grid.options, isLinked: true,
      isBare: true, isWidget: true, isInside: false,
      given: item.from ? null : grid.source(), room: height - HEAD_HEIGHT - PADDING,
        key: `${grid.options.key} widget ${view.name} ${item.name}`, onDraw: null,
      canEdit: grid.canEdit, async changeOther(path, name, change) {
        if (item.from) {
          await grid.options.changeOther(path, name, change);
        } else {
          grid.attempt(change);
        }
      }, onChange(next) {
        const [changed] = parseTable(next).views;
        grid.replaceView(item.name, { ...changed, name: item.name, from: item.from, filters: item.filters, where: item.where }, null,
          { isQuiet: true });
      } });
  }

  function drawWidget(widget, place, line, height) {
    const item = viewOf(widget.name);
    const title = item ? button(item.name, () => (isEditing ? viewDialog(grid, item.name) : grid.chooseView(item.name)),
      { class: "widget-title", icon: VIEW_ICONS[item.kind],
      title: isEditing ? "Настроить" : "Открыть вид" }) : make("strong", { class: "widget-title", text: widget.name });
    const body = make("div", { class: "widget-body" }, item ? drawInside(item, height) : make("p", { class: "empty",
      text: "Этого вида больше нет" }));
    const box = make("section", { class: "widget", "aria-label": widget.name, data: { row: place.row, at: place.at, widget: widget.name } },
      make("header", { onpointerdown: event => isEditing && dragWidget(box, place, event) }, isEditing ? make("span",
        { class: "widget-grip" }, icon("move")) : null, title,
        isEditing ? iconButton("more", `Меню виджета ${widget.name}`, event => widgetMenu(event.currentTarget, place, item)) : null), body);
    if (isEditing) {
      body.inert = true;
      if (place.at < rows[place.row].widgets.length - 1) {
        box.append(make("i", { class: "widget-edge", title: "Потяните, чтобы изменить ширину", onpointerdown: event => dragEdge(line, place,
          event) }));
      }
    }
    return box;
  }

  const gap = before => (isEditing ? make("div", { class: "dash-gap", data: { before } }) : null);
  const drawRow = (row, index) => {
    const height = row.height || HEIGHT.middle;
    const line = make("div", { class: "dash-row", data: { line: index } });
    line.append(...row.widgets.map((widget, at) => drawWidget(widget, { row: index, at }, line, height)));
    line.style.gridTemplateColumns = row.widgets.map(widget => `minmax(0, ${widget.share}fr)`).join(" ");
    line.style.height = `${height}px`;
    return [gap(index), line, isEditing ? make("i", { class: "dash-bottom", title: "Потяните, чтобы изменить высоту",
      onpointerdown: event => dragBottom(line, row, event) }) : null];
  };
  const toggle = () => {
    memory.isPanelOpen = !memory.isPanelOpen;
    grid.draw();
  };
  return make("div", { class: `dashboard ${isEditing ? "is-editing" : ""}` },
    canShape ? make("header", { class: "dash-tools" }, isEditing ? button("Добавить виджет", add, { class: "quiet small", icon: "plus" })
      : null,
      isEditing ? make("small", { class: "soft", text: `${countOf(rows)} из ${MOST_WIDGETS}` }) : null,
      button(isEditing ? "Готово" : "Изменить панель", toggle, { class: isEditing ? "primary small" : "quiet small", icon: isEditing
        ? "check" : "edit", data: { role: "panel-edit" } })) : null,
    rows.flatMap(drawRow), gap(rows.length),
    rows.length ? null : make("p", { class: "empty", text: canShape ? "Панель пуста. Нажмите «Изменить панель» и добавьте виджеты"
      : "Панель пока пуста" }));
}
