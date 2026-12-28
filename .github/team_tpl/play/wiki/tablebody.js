// The views of a table that are made of rows and cards: table, list, board, gallery, feed. grid is the open table (tableview.js).
import { button, icon, iconButton, make, openMenu } from "./dom.js";
import { imageAddress } from "./api.js";
import { inlineTokens, resolveTarget } from "./markdown.js";
import { renderTokens } from "./render.js";
import { chip, chipClass, editCell, fileLinks, isTyped, numberText, showValue } from "./tablecells.js";
import { CHOICE_TYPES, readValue, titleTarget } from "./table.js";
import { groupRows, paintOf, plainValue, ROLLUPS, summarise, treeRows, viewColumns } from "./tabledata.js";
import { columnMenu } from "./tablecolumns.js";

const DRAG_START_PX = 6;
const NARROWEST_PX = 60;
const WIDEST_PX = 900;
export const GROUP_TYPES = ["select", "status", "person", "checkbox", "multi", "date", "number", "item", "relation", "text", "creator",
  "editor",
  "created", "edited"];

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

export function groupsOf(grid, rows) {
  const { table, view, read } = grid;
  return view.group ? groupRows(table, rows, view.group, read, view.by) : [];
}

const groupColumn = (table, name) => table.columns.find(column => column.name.toLowerCase() === String(name || "").toLowerCase());
const groupLabel = (group, column) => (column && CHOICE_TYPES.includes(column.type) && group.value && group.key === group.value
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
    const words = renderTokens(inlineTokens(column.name), grid.options.context);
    const head = make("th", { scope: "col", data: { column: column.name } }, canEdit || !table.isPlain
      ? make("button", { type: "button", class: "column", onclick: event => columnMenu(grid, event.currentTarget, column) }, words)
      : words);
    if (canEdit && !table.isPlain) {
      head.append(make("i", { class: "column-edge", "aria-hidden": "true",
        onpointerdown: event => resizeColumn(grid, column, head, event) }));
      head.addEventListener("pointerdown", event => moveColumn(grid, column, head, event));
    }
    if (view.width?.[column.name]) {
      setWidth(head, Number(view.width[column.name]));
    }
    return head;
  }), canEdit ? make("th", { class: "narrow" }, iconButton("plus", "Добавить колонку", () => grid.columnDialog(null))) : null);
}

function drawCell(grid, row, column, { level = 0, toggle = null } = {}) {
  const isTitle = column === grid.table.columns[0];
  const value = showValue(grid, row, column);
  const cell = make("td", { class: `type-${column.type} ${isTitle ? "is-title" : ""}`, data: { column: column.name, row: row.row } },
    toggle, value);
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
      if (!event.target.closest("a, input, textarea, button")) {
        editCell(grid, cell, row, column);
      }
    });
    cell.addEventListener("keydown", event => {
      const step = { ArrowRight: { column: 1 }, ArrowLeft: { column: -1 }, ArrowDown: { row: 1 }, ArrowUp: { row: -1 } }[event.key];
      if (event.target !== cell) {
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
  line.append(...columns.map((column, index) => drawCell(grid, row, column, index ? {} : { level: tree.level, toggle })));
  if (canEdit) {
    line.append(make("td", { class: "narrow" }, iconButton("more", "Открыть строку", () => grid.openRow(row))));
  }
  return line;
}

function linesOf(grid, rows, columns) {
  const lines = [];
  const closed = [];
  for (const entry of treeRows(grid.table, rows)) {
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

const COUNTS = ["count", "values", "empty", "distinct", "percent_filled", "percent_empty", "checked", "percent_checked", "sum", "average",
  "median", "min", "max", "range", "earliest", "latest"];
const FOR_NUMBERS = ["sum", "average", "median", "min", "max", "range"];
const FOR_CHECKS = ["checked", "percent_checked"];
const FOR_DATES = ["earliest", "latest"];

export function calcMenu(grid, anchor, column) {
  const isNumber = ["number", "formula", "rollup"].includes(column.type);
  const allowed = COUNTS.filter(how => (!FOR_NUMBERS.includes(how) || isNumber) && (!FOR_CHECKS.includes(how) || column.type === "checkbox")
    && (!FOR_DATES.includes(how) || ["date", "created", "edited"].includes(column.type)));
  const chosen = grid.view.calc?.[column.name] || "";
  const use = how => {
    const calc = { ...grid.view.calc, [column.name]: how };
    if (!how) {
      delete calc[column.name];
    }
    grid.changeView({ calc });
  };
  openMenu(anchor, [{ label: "Не считать", isActive: !chosen, run: () => use("") },
    ...allowed.map(how => ({ label: ROLLUPS[how], isActive: how === chosen,
    run: () => use(how) }))], { label: "Итог колонки" });
}

function calcText(grid, rows, column, how) {
  const value = plainValue(summarise(rows.map(row => grid.read(row, column)), how));
  if (value === null || value === undefined) {
    return "—";
  }
  const isShare = /^percent/.test(how);
  const isMoney = FOR_NUMBERS.includes(how) && column.type === "number";
  return isShare ? `${value} %` : typeof value === "number" && isMoney ? numberText(value, column.detail.replace(/\b(bar|ring)\s+\S+/, ""))
    : String(value);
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

export function drawTable(grid) {
  const { table, view, rows, canEdit } = grid;
  const columns = table.isPlain ? table.columns : viewColumns(table, view);
  const span = columns.length + (canEdit ? 2 : 0);
  const sections = groupsOf(grid, rows).filter(group => group.rows.length).map(group => {
    const isClosed = grid.isGroupClosed(group.key);
    const head = make("tr", { class: "group-line" }, make("td", { colspan: span }, make("button", { type: "button", class: "group-head",
      "aria-expanded": String(!isClosed), onclick: () => grid.toggleGroup(group.key) }, icon("chevron"),
        groupLabel(group, groupColumn(table, view.group)),
    make("small", { text: group.rows.length })), canEdit ? iconButton("plus", "Добавить в группу",
    () => grid.newRow({ [view.group]: group.value })) : null));
    const inner = view.sub && !isClosed ? groupRows(table, group.rows, view.sub, grid.read).filter(entry => entry.rows.length)
      .flatMap(entry =>
      [make("tr", { class: "group-line is-sub" }, make("td", { colspan: span }, groupLabel(entry, groupColumn(table, view.sub)),
        make("small", { text: ` ${entry.rows.length}` }))), ...linesOf(grid, entry.rows, columns)]) : isClosed ? []
          : linesOf(grid, group.rows, columns);
    return make("tbody", {}, head, inner);
  });
  const bodies = sections.length ? sections : [make("tbody", {}, linesOf(grid, rows.slice(0, grid.shown), columns))];
  return make("div", { class: `table-scroll ${view.wrap || table.isPlain ? "" : "no-wrap"}`, tabindex: "0", role: "region",
    "aria-label": table.name || "Таблица" },
    make("table", {}, make("thead", {}, drawHeader(grid, columns)), bodies, drawTotals(grid, rows, columns)));
}

// ---------------- cards ----------------
const isWorthShowing = (grid, row, column) => {
  if (column.type === "checkbox") {
    return readValue(row.cells[grid.table.columns.indexOf(column)], column);
  }
  return ["formula", "rollup", "button"].includes(column.type) || !!row.cells[grid.table.columns.indexOf(column)];
};

export function drawCard(grid, row, skipped = []) {
  const { table, view } = grid;
  const columns = viewColumns(table, view).filter(column => column !== table.columns[0] && !skipped.includes(column.name)
    && isWorthShowing(grid, row, column));
  const card = make("article", { class: `card ${paintClass(grid, row)}`, tabindex: "0", role: "button", data: { row: row.row } },
    make("strong", {}, rowName(grid, row)), columns.map(column => make("div", { class: "card-line", title: column.name },
      ["checkbox", "formula", "rollup", "number"].includes(column.type) ? make("small", { text: column.name }) : null,
      showValue(grid, row, column))));
  card.addEventListener("click", event => {
    if (!event.target.closest("a, button") && !card.dataset.dragged) {
      grid.openRow(row);
    }
  });
  card.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target === card) {
      grid.openRow(row);
    }
  });
  return card;
}

// A mouse drags a card to another column or place; on a phone the card opens and the value is chosen there, so the page still scrolls
// under a finger.
function makeDraggable(grid, card, row, column) {
  card.addEventListener("pointerdown", start => {
    if (start.pointerType !== "mouse" || start.button || !grid.canEdit) {
      return;
    }
    let target = null;
    followDrag(start, { onMove(event) {
      card.dataset.dragged = "1";
      card.classList.add("is-dragged");
      card.style.transform = `translate(${event.clientX - start.clientX}px, ${event.clientY - start.clientY}px)`;
      const under = document.elementsFromPoint(event.clientX, event.clientY);
      target = { place: under.map(element => element.closest(".board-column")).find(Boolean),
        card: under.map(element => element.closest(".card")).find(entry => entry && entry !== card) };
    }, onDrop() {
      card.style.transform = "";
      card.classList.remove("is-dragged");
      setTimeout(() => delete card.dataset.dragged);
      if (target?.place && grid.box.contains(target.place)) {
        const values = target.place.dataset.value === card.closest(".board-column").dataset.value ? {}
          : { [column.name]: target.place.dataset.value };
        const lane = target.place.closest(".board-lane");
        if (lane && lane !== card.closest(".board-lane")) {
          values[grid.view.sub] = lane.dataset.value;
        }
        grid.dropCard(row, values, target.card ? Number(target.card.dataset.row) : 0);
      }
    } });
  });
}

function boardColumns(grid, rows, extra = {}) {
  const { table, view, canEdit } = grid;
  const column = groupColumn(table, view.group);
  return make("div", { class: "board" }, groupRows(table, rows, view.group, grid.read, view.by).map(group =>
    make("section", { class: `board-column ${CHOICE_TYPES.includes(column.type) && group.value ? `is-tinted ${chipClass(group.value, column)}` : ""}`, data: { value: group.value } },
      make("header", {}, groupLabel(group, column), make("small", { text: group.rows.length }),
        view.count ? make("b", { class: "column-total", text: calcText(grid, group.rows, groupColumn(table, view.count) || column,
          "sum") }) : null),
      group.rows.slice(0, grid.shown).map(row => {
        const card = drawCard(grid, row, [column.name]);
        makeDraggable(grid, card, row, column);
        return card;
      }), canEdit ? button("Добавить", () => grid.newRow({ ...extra, [column.name]: group.value }), { class: "quiet small", icon: "plus" })
        : null)));
}

export function drawBoard(grid) {
  const { table, view, rows } = grid;
  if (!groupColumn(table, view.group)) {
    return make("p", { class: "empty", text: "Доске нужна колонка для групп. Нажмите на название вида и выберите её." });
  }
  const sub = groupColumn(table, view.sub);
  return sub ? make("div", { class: "board-lanes" }, groupRows(table, rows, view.sub, grid.read).filter(group => group.rows.length)
    .map(group =>
    make("section", { class: "board-lane", data: { value: group.value } },
      make("header", {}, groupLabel(group, sub), make("small", { text: group.rows.length })),
      boardColumns(grid, group.rows, { [sub.name]: group.value })))) : boardColumns(grid, rows);
}

function coverOf(grid, row, column) {
  const cell = column ? row.cells[grid.table.columns.indexOf(column)] : "";
  const target = cell ? fileLinks(cell)[0]?.target : "";
  const id = target && grid.options.context.images?.[resolveTarget(target, grid.options.path)?.path.toLowerCase()];
  const cover = make("div", { class: "cover" });
  if (id) {
    imageAddress(id).then(address => cover.append(make("img", { src: address, alt: "" }))).catch(() => cover.append(icon("image")));
  } else {
    cover.append(icon("image"));
  }
  return cover;
}

export function drawGallery(grid) {
  const { table, view, rows } = grid;
  const column = groupColumn(table, view.cover);
  return make("div", { class: `gallery size-${view.size || "medium"}` }, rows.slice(0, grid.shown).map(row => {
    const card = drawCard(grid, row, column ? [column.name] : []);
    if (column) {
      card.prepend(coverOf(grid, row, column));
    }
    return card;
  }));
}

export function drawList(grid) {
  const { table, view, rows } = grid;
  const columns = viewColumns(table, view).filter(column => column !== table.columns[0]);
  const lineOf = row => {
    const line = make("div", { class: `list-line ${paintClass(grid, row)}`, tabindex: "0", role: "button", data: { row: row.row } },
      icon(titleTarget(row.cells[0]) ? "page" : "list"), make("strong", {}, rowName(grid, row)), make("span", { class: "list-values" },
        columns.filter(column => isWorthShowing(grid, row, column))
        .map(column => make("span", { title: column.name }, showValue(grid, row, column)))));
    const open = event => {
      if (!event.target.closest("a, button")) {
        grid.openRow(row);
      }
    };
    line.addEventListener("click", open);
    line.addEventListener("keydown", event => {
      if (event.key === "Enter" && event.target === line) {
        open(event);
      }
    });
    return line;
  };
  const groups = groupsOf(grid, rows).filter(group => group.rows.length);
  return make("div", { class: "list-view" }, groups.length ? groups.map(group => make("section", {}, make("header", {},
    groupLabel(group, groupColumn(table, view.group)), make("small", { text: group.rows.length })), group.rows.map(lineOf)))
    : rows.slice(0, grid.shown).map(lineOf));
}

const FEED_LETTERS = 700;
export function drawFeed(grid) {
  const { table, rows } = grid;
  const stamp = table.columns.find(column => column.type === "created") || table.columns.find(column => column.type === "date");
  const ordered = grid.view.sorts.length ? rows : [...rows].reverse();
  return make("div", { class: "feed" }, ordered.slice(0, 30).map(row => {
    const card = drawCard(grid, row, stamp ? [stamp.name] : []);
    const target = titleTarget(row.cells[0]);
    if (stamp) {
      card.prepend(make("small", { class: "soft" }, showValue(grid, row, stamp)));
    }
    if (target) {
      const text = make("p", { class: "feed-text", text: "…" });
      card.append(text);
      grid.readPage(resolveTarget(target, grid.options.path)?.path).then(page => {
        const words = page.text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^# .*\n+/, "").replace(/[#*_`>|]/g, "").trim();
        text.textContent = words.length > FEED_LETTERS ? `${words.slice(0, FEED_LETTERS)}…` : words;
      }).catch(() => text.remove());
    }
    return card;
  }));
}
