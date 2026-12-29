// The table itself: head, cells, groups, totals; and what the other views share with it. Cards: tablecards.js. grid is the open table.
import { button, icon, iconButton, make, openMenu } from "./dom.js";
import { inlineTokens } from "./markdown.js";
import { renderTokens } from "./render.js";
import { numberText } from "./numbers.js";
import { chip, chipClass, editCell, isTyped, showValue } from "./tablecells.js";
import { dateWordsOf } from "./tabledates.js";
import { CHOICE_TYPES, titleTarget } from "./table.js";
import { cleanGroup, isPercent, paintOf, plainValue, ROLLUPS, rollupsFor, summarise, treeRows, viewColumns,
  viewGroups } from "./tabledata.js";
import { columnMenu } from "./tablecolumns.js";

const DRAG_START_PX = 6;
const NARROWEST_PX = 60;
const WIDEST_PX = 900;

export const paintClass = (grid, row) => {
  const colour = paintOf(grid.table, grid.view, row, grid.read, grid.place);
  return colour ? `back-${colour}` : "";
};

// Follows a mouse from the press to the release. onMove(event, start) runs after a real move, onDrop(event) once; a click stays a click.
export function followDrag(start, { onMove, onDrop }) {
  let isMoved = false;
  const move = event => {
    if (isMoved || Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > DRAG_START_PX) {
      isMoved = true;
      onMove(event);
    }
  };
  const stop = event => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", stop);
    document.removeEventListener("pointercancel", stop);
    if (isMoved) {
      onDrop(event);
    }
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", stop);
  document.addEventListener("pointercancel", stop);
}

export const rowName = (grid, row) => (row.cells[0] ? renderTokens(inlineTokens(row.cells[0]), grid.options.context) : ["Без названия"]);

export const groupsOf = (grid, rows) => viewGroups(grid.table, rows, grid.view, grid.read);

// What a new row of a group gets; a value that is counted cannot be given.
export function groupValues(grid, name, value) {
  const column = groupColumn(grid.table, name);
  return !column || ["formula", "rollup", "creator", "editor", "created", "edited", "verification"].includes(column.type) ? {}
    : { [column.name]: column.type === "relation" ? [value].filter(Boolean) : value };
}

// The groups of the view as they stand now, with "hide", "earlier" and "later" for one of them.
export function groupMenu(grid, anchor, group, groups) {
  const names = groups.map(entry => cleanGroup(entry.label));
  const at = names.indexOf(cleanGroup(group.label));
  const move = shift => () => {
    names.splice(at + shift, 0, ...names.splice(at, 1));
    grid.changeView({ groups: names, groupsort: "" });
  };
  openMenu(anchor, [{ label: "Скрыть группу", icon: "eye", run: () => hideGroup(grid, group) },
    at > 0 ? { label: "Раньше", icon: "up", run: move(-1) } : null, at < names.length - 1 ? { label: "Позже", icon: "down", run: move(1) }
      : null],
  { label: group.label });
}
export const hideGroup = (grid, group) => grid.changeView({ hidegroups: [...(grid.view.hidegroups || []), cleanGroup(group.label)] });

// A small button that says how many groups are hidden and gives them back.
export function hiddenGroups(grid) {
  const hidden = grid.view.hidegroups || [];
  return hidden.length ? button(`Скрыто групп: ${hidden.length}`, event => openMenu(event.currentTarget,
    hidden.map(name => ({ label: `Показать «${name}»`, icon: "eye",
    run: () => grid.changeView({ hidegroups: hidden.filter(entry => entry !== name) }) })), { label: "Скрытые группы" }),
      { class: "quiet small hidden-groups", icon: "eye" }) : null;
}

export const groupColumn = (table, name) => table.columns.find(column => column.name.toLowerCase() === String(name || "").toLowerCase());
export const groupLabel = (group, column) => (column && CHOICE_TYPES.includes(column.type) && group.value && group.key === group.value
  ? chip(group.label, column) : make("span", { text: group.label }));

// ---------------- the table ----------------
function resizeColumn(grid, column, head, start) {
  start.preventDefault();
  start.stopPropagation();
  const from = head.getBoundingClientRect().width;
  let width = from;
  followDrag(start, { onMove(event) {
    width = Math.round(Math.min(WIDEST_PX, Math.max(NARROWEST_PX, from + event.clientX - start.clientX)));
    setWidth(head, width);
  }, onDrop: () => grid.changeView({ width: { ...grid.view.width, [column.name]: width } }) });
}

// The width at which the longest value of the column on the screen stands in one line.
export function fitColumn(grid, column) {
  const cells = [...grid.box.querySelectorAll(`[data-column="${CSS.escape(column.name)}"]`)].filter(cell => ["TD",
    "TH"].includes(cell.tagName));
  const probe = make("div", { class: "fit-probe" });
  grid.box.append(probe);
  const widths = cells.map(cell => {
    const copy = make("div", { class: cell.className });
    copy.append(...[...cell.childNodes].filter(node => !node.classList?.contains("row-open")).map(node => node.cloneNode(true)));
    probe.replaceChildren(copy);
    return copy.getBoundingClientRect().width;
  });
  probe.remove();
  grid.changeView({ width: { ...grid.view.width, [column.name]: Math.round(Math.min(WIDEST_PX, Math.max(NARROWEST_PX, ...widths)
    + 24)) } });
}

function setWidth(element, width) {
  element.style.width = `${width}px`;
  element.style.minWidth = `${width}px`;
  element.style.maxWidth = `${width}px`;
}

function moveColumn(grid, column, head, start) {
  if (start.pointerType !== "mouse" || start.button || start.target.closest(".column-edge")) {
    return;
  }
  let target = null;
  followDrag(start, { onMove(event) {
    head.classList.add("is-dragged");
    target?.classList.remove("is-target");
    target = document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest("th[data-column]")).find(Boolean)
      || null;
    target?.classList.add("is-target");
  }, onDrop() {
    head.classList.remove("is-dragged");
    target?.classList.remove("is-target");
    if (target && target !== head && grid.box.contains(target)) {
      const names = viewColumns(grid.table, grid.view).map(entry => entry.name).filter(name => name !== column.name);
      const at = names.indexOf(target.dataset.column);
      const isAfter = target.getBoundingClientRect().left > head.getBoundingClientRect().left;
      names.splice(at + (isAfter ? 1 : 0), 0, column.name);
      grid.changeView({ show: names });
    }
  } });
}

function drawHeader(grid, columns) {
  const { table, view, canEdit } = grid;
  return make("tr", {}, canEdit && !table.isPlain ? make("th", { class: "narrow row-tools" },
    make("input", { type: "checkbox", "aria-label": "Выбрать все строки",
    checked: grid.selected.size > 0 && grid.rows.every(row => grid.selected.has(row.row)), onchange: event => {
      grid.selected = new Set(event.target.checked ? grid.rows.map(row => row.row) : []);
      grid.draw();
    } })) : null, columns.map(column => {
    const words = [column.about?.icon ? `${column.about.icon} ` : null, renderTokens(inlineTokens(column.name), grid.options.context),
      column.about?.synced ? make("i", { class: "is-synced", title: "Приходит из другого места", "aria-label": "Приходит из другого места" }, icon("sync")) : null,
      column.about?.note ? make("i", { class: "has-note", "aria-hidden": "true" }) : null].flat().filter(Boolean);
    const head = make("th", { scope: "col", data: { column: column.name }, title: column.about?.note || null }, canEdit || !table.isPlain
      ? make("button", { type: "button", class: "column", onclick: event => columnMenu(grid, event.currentTarget, column) }, words)
      : words);
    if (canEdit && !table.isPlain) {
      head.append(make("i", { class: "column-edge", "aria-hidden": "true", title: "Двойное нажатие: по содержимому",
        ondblclick: event => {
          event.stopPropagation();
          fitColumn(grid, column);
        }, onpointerdown: event => resizeColumn(grid, column, head, event) }));
      head.addEventListener("pointerdown", event => moveColumn(grid, column, head, event));
    }
    if (view.width?.[column.name]) {
      setWidth(head, Number(view.width[column.name]));
    }
    return head;
  }), canEdit ? make("th", { class: "narrow" }, table.isPlain || grid.canShape
    ? iconButton("plus", "Добавить колонку", () => grid.columnDialog(null)) : null) : null);
}

function drawCell(grid, row, column, { level = 0, toggle = null } = {}) {
  const isTitle = column === grid.table.columns[0];
  const value = showValue(grid, row, column);
  const paint = grid.view.paints?.length ? paintOf(grid.table, grid.view, row, grid.read, grid.place, column) : "";
  const text = row.cells[grid.table.columns.indexOf(column)] || "";
  const isFilled = column.about?.look === "cell" && CHOICE_TYPES.includes(column.type) && text;
  const tint = paint ? `back-${paint}` : isFilled ? `is-filled ${chipClass(text.split(",")[0].trim(), column)}` : "";
  const cell = make("td", { class: `type-${column.type} ${isTitle ? "is-title" : ""} ${column.about?.wrap ? "is-wrapped" : ""} ${tint}`,
    data: { column: column.name, row: row.row } }, toggle, isTitle && !grid.table.isPlain && !grid.view.noicons && titleTarget(row.cells[0])
    ? make("i", { class: "row-icon" }, icon("page")) : null, value);
  if (isTitle && !grid.table.isPlain) {
    cell.style.paddingInlineStart = level ? `${10 + level * 22}px` : "";
    const target = titleTarget(row.cells[0]);
    if (grid.canEdit || target) {
      cell.append(button(target ? "Страница" : "Открыть", event => {
        event.stopPropagation();
        grid.openRow(row);
      }, { class: "row-open quiet small", tabindex: "-1" }));
    }
  }
  if (grid.canEdit) {
    cell.tabIndex = 0;
    cell.addEventListener("click", event => {
      if (!event.target.closest("a, input, textarea, button") && !event.shiftKey && !grid.range?.isWide()) {
        editCell(grid, cell, row, column);
      }
    });
    cell.addEventListener("keydown", event => {
      const step = { ArrowRight: { column: 1 }, ArrowLeft: { column: -1 }, ArrowDown: { row: 1 }, ArrowUp: { row: -1 } }[event.key];
      if (event.target !== cell || grid.range?.onKey(event, row, column)) {
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        editCell(grid, cell, row, column);
      } else if (step) {
        event.preventDefault();
        grid.focusCell(row, column, step);
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        event.stopPropagation();
        grid.saveCell(row, column, "");
      } else if (isTyped(column) && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        editCell(grid, cell, row, column);
        cell.querySelector("input, textarea")?.select();
      }
    });
  }
  return cell;
}

function moveRowByHand(grid, row, line, start) {
  let target = null;
  followDrag(start, { onMove(event) {
    line.classList.add("is-dragged");
    target?.classList.remove("is-target");
    target = document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest("tr[data-row]")).find(Boolean) || null;
    target?.classList.add("is-target");
  }, onDrop() {
    line.classList.remove("is-dragged");
    if (target && target !== line && grid.box.contains(target)) {
      grid.placeRow(row, Number(target.dataset.row));
    }
    target?.classList.remove("is-target");
  } });
}

function drawLine(grid, row, columns, tree) {
  const { table, canEdit } = grid;
  const line = make("tr", { class: `${paintClass(grid, row)} ${grid.selected.has(row.row) ? "is-chosen" : ""}`, data: { row: row.row } });
  if (canEdit && !table.isPlain) {
    const handle = iconButton("move", "Строка: перетащить или открыть меню", event => grid.rowMenu(event.currentTarget, row),
      { class: "row-handle",
      onpointerdown: event => event.pointerType === "mouse" && moveRowByHand(grid, row, line, event) });
    line.append(make("td", { class: "narrow row-tools" }, handle, make("input", { type: "checkbox", "aria-label": "Выбрать строку",
      checked: grid.selected.has(row.row), onchange: event => {
        if (event.target.checked) {
          grid.selected.add(row.row);
        } else {
          grid.selected.delete(row.row);
        }
        grid.draw();
      } })));
  }
  const toggle = tree.count ? iconButton("chevron", tree.isOpen ? "Свернуть подзадачи" : "Показать подзадачи", event => {
    event.stopPropagation();
    grid.toggleTree(row);
  }, { class: "sub-arrow", "aria-expanded": String(tree.isOpen) }) : null;
  toggle?.append(make("small", { class: "sub-count", text: tree.count, title: `Подзадач: ${tree.count}` }));
  line.append(...columns.map((column, index) => drawCell(grid, row, column, index ? {} : { level: tree.level, toggle })));
  if (canEdit) {
    line.append(make("td", { class: "narrow" }, iconButton("more", "Открыть строку", () => grid.openRow(row))));
  }
  return line;
}

function linesOf(grid, rows, columns) {
  const lines = [];
  const closed = [];
  for (const entry of treeRows(grid.table, rows, grid.view?.nested)) {
    while (closed.length && entry.level <= closed[closed.length - 1]) {
      closed.pop();
    }
    if (closed.length) {
      continue;
    }
    const isOpen = !grid.isTreeClosed(entry.row);
    lines.push(drawLine(grid, entry.row, columns, { level: entry.level, count: entry.count, isOpen }));
    if (entry.count && !isOpen) {
      closed.push(entry.level);
    }
  }
  return lines;
}

const NOT_TOTALS = ["show", "unique"];
export const totalsFor = column => rollupsFor(column).filter(([how]) => !NOT_TOTALS.includes(how));

export function calcMenu(grid, anchor, column) {
  const chosen = grid.view.calc?.[column.name] || "";
  const use = how => {
    const calc = { ...grid.view.calc, [column.name]: how };
    if (!how) {
      delete calc[column.name];
    }
    grid.changeView({ calc });
  };
  openMenu(anchor, [{ label: "Не считать", isActive: !chosen, run: () => use("") },
    ...totalsFor(column).map(([how, label]) => ({ label, isActive: how === chosen, run: () => use(how) }))], { label: "Итог колонки" });
}

const LIKE_VALUES = ["sum", "average", "median", "min", "max", "range"];
export function calcText(grid, rows, column, how) {
  const value = plainValue(summarise(rows.map(row => grid.read(row, column)), how, column));
  if (value === null || value === undefined) {
    return "—";
  }
  if (typeof value !== "number") {
    return ["earliest", "latest", "period"].includes(how) ? dateWordsOf(String(value), column) : String(value);
  }
  return isPercent(how) ? `${numberText(value)} %` : LIKE_VALUES.includes(how) && column.type === "number" ? numberText(value, column.detail
    || "comma")
    : numberText(value, "comma");
}

// The totals of one group, under its rows.
function groupTotals(grid, rows, columns) {
  const { view, canEdit } = grid;
  return columns.some(column => view.calc?.[column.name]) ? make("tr", { class: "group-totals" }, canEdit ? make("td", { class: "narrow" })
    : null,
    columns.map(column => (view.calc?.[column.name] ? make("td", { class: "has-total" }, make("small",
      { text: ROLLUPS[view.calc[column.name]] }),
      make("b", { text: calcText(grid, rows, column, view.calc[column.name]) })) : make("td"))), canEdit ? make("td", { class: "narrow" })
        : null) : null;
}

function drawTotals(grid, rows, columns) {
  const { view, table, canEdit } = grid;
  const hasAny = columns.some(column => view.calc?.[column.name]);
  if (table.isPlain || (!canEdit && !hasAny)) {
    return null;
  }
  return make("tfoot", { class: hasAny ? "" : "is-quiet" }, make("tr", {}, canEdit ? make("td", { class: "narrow" }) : null,
    columns.map(column => {
    const how = view.calc?.[column.name];
    const words = how ? [make("small", { text: ROLLUPS[how] || how }), make("b", { text: calcText(grid, rows, column, how) })]
      : [make("small", { text: "Посчитать" })];
    return make("td", { class: how ? "has-total" : "" }, canEdit ? make("button", { type: "button", class: "total",
      "aria-label": `Итог колонки ${column.name}`, onclick: event => calcMenu(grid, event.currentTarget, column) }, words) : how ? words
        : null);
  }), canEdit ? make("td", { class: "narrow" }) : null));
}

// Columns up to the frozen one stay at the left while the others pass under them.
function freezeColumns(grid, scroller, columns) {
  const last = columns.findIndex(column => column.name.toLowerCase() === String(grid.view.freeze || "").toLowerCase());
  if (last < 0) {
    return;
  }
  const put = () => {
    const heads = [...scroller.querySelectorAll("thead th")].slice(0, last + 1 + (grid.canEdit ? 1 : 0));
    const lefts = heads.map(head => head.offsetLeft);
    const width = lefts[lefts.length - 1] + heads[heads.length - 1].offsetWidth;
    // On a narrow screen frozen columns would leave no room for the others.
    if (width > scroller.clientWidth * 0.75) {
      return;
    }
    for (const line of scroller.querySelectorAll("tr:not(.group-line)")) {
      lefts.forEach((left, index) => {
        const cell = line.children[index];
        if (cell) {
          cell.classList.add("is-frozen");
          cell.classList.toggle("is-last-frozen", index === lefts.length - 1);
          cell.style.insetInlineStart = `${left}px`;
        }
      });
    }
  };
  requestAnimationFrame(() => scroller.isConnected && put());
}

export function drawTable(grid) {
  const { table, view, rows, canEdit } = grid;
  const columns = table.isPlain ? table.columns : viewColumns(table, view);
  const span = columns.length + (canEdit ? 2 : 0);
  const all = groupsOf(grid, rows);
  const column = groupColumn(table, view.group);
  const sections = all.map(group => {
    const isClosed = grid.isGroupClosed(group.key);
    const head = make("tr", { class: "group-line", data: { group: group.label } }, make("td", { colspan: span }, make("div",
      { class: "group-tools" },
      make("button", { type: "button", class: "group-head", "aria-expanded": String(!isClosed),
        onclick: () => grid.toggleGroup(group.key) },
        icon("chevron"), groupLabel(group, column), make("small", { text: group.rows.length })),
      iconButton("more", `Группа «${group.label}»`, event => groupMenu(grid, event.currentTarget, group, all)),
      canEdit ? iconButton("plus", "Добавить в группу", () => grid.newRow(groupValues(grid, view.group, group.value))) : null)));
    const inner = isClosed ? [] : view.sub ? viewGroups(table, group.rows, view, grid.read,
      "sub").filter(entry => entry.rows.length).flatMap(entry =>
      [make("tr", { class: "group-line is-sub" }, make("td", { colspan: span }, groupLabel(entry, groupColumn(table, view.sub)),
        make("small", { text: ` ${entry.rows.length}` }))), ...linesOf(grid, entry.rows, columns)]) : linesOf(grid, group.rows.slice(0,
          grid.shown), columns);
    return make("tbody", {}, head, inner, isClosed ? null : groupTotals(grid, group.rows, columns));
  });
  const bodies = view.group && column ? sections : [make("tbody", {}, linesOf(grid, rows.slice(0, grid.shown), columns))];
  const look = [view.wrap || table.isPlain ? "" : "no-wrap", view.nolines ? "no-lines" : "", view.height ? `height-${view.height}`
    : ""].join(" ");
  const scroller = make("div", { class: `table-scroll ${look}`, tabindex: "0", role: "region", "aria-label": table.name || "Таблица" },
    make("table", {}, make("thead", {}, drawHeader(grid, columns)), bodies, drawTotals(grid, rows, columns)));
  if (view.freeze) {
    freezeColumns(grid, scroller, columns);
  }
  return view.hidegroups?.length ? make("div", {}, scroller, hiddenGroups(grid)) : scroller;
}
