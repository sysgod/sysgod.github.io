// The views of a table made of cards and lines: board, gallery, list. The feed: tablefeed.js. grid is the open table (tableview.js).
import { imageAddress } from "./api.js";
import { formDialog, line } from "./asks.js";
import { button, icon, iconButton, make } from "./dom.js";
import { resolveTarget } from "./markdown.js";
import { readProps } from "./props.js";
import { calcText, followDrag, groupColumn, groupLabel, groupMenu, groupsOf, groupValues, hiddenGroups, paintClass,
  rowName } from "./tablebody.js";
import { chipClass, fileLinks, showValue } from "./tablecells.js";
import { changeColumn, CHOICE_TYPES, COLOURS, readValue, titleTarget } from "./table.js";
import { cleanGroup, groupRows, orderGroups, ROLLUPS, rowTitle, viewColumns } from "./tabledata.js";
import { COVERS } from "./viewkinds.js";
import { childrenOf } from "./worklinks.js";

const PREVIEW_LETTERS = 220;

const isWorthShowing = (grid, row, column) => {
  if (column.type === "checkbox") {
    return readValue(row.cells[grid.table.columns.indexOf(column)], column);
  }
  return ["formula", "rollup", "button"].includes(column.type) || !!row.cells[grid.table.columns.indexOf(column)];
};

export const cardFields = (grid, row, skipped = []) => viewColumns(grid.table, grid.view)
  .filter(column => column !== grid.table.columns[0] && !skipped.includes(column.name) && isWorthShowing(grid, row, column));

// The words of the page of a row without its head: "" when the row has no page.
export async function pageOfRow(grid, row) {
  const target = titleTarget(row.cells[0]);
  if (!target) {
    return null;
  }
  const page = await grid.readPage(resolveTarget(target, grid.options.path)?.path);
  const words = page.text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^# .*\n+/, "").replace(/!\[[^\]]*\]\([^)]*\)/g,
    "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>|]/g, "").trim();
  return { page, words };
}

function putPicture(grid, place, target, from, images = grid.options.context.images) {
  const id = target && images?.[resolveTarget(target, from)?.path.toLowerCase()];
  if (!id) {
    place.append(icon("image"));
    return;
  }
  const { view } = grid;
  const picture = make("img", { alt: "", class: view.fit === "contain" ? "is-whole" : "" });
  picture.style.objectPosition = view.shift ? `50% ${Number(view.shift)}%` : "";
  imageAddress(id).then(address => {
    picture.src = address;
    place.append(picture);
  }).catch(() => place.append(icon("image")));
}

function drawCover(grid, row, column) {
  const place = make("div", { class: "cover" });
  if (column) {
    putPicture(grid, place, fileLinks(row.cells[grid.table.columns.indexOf(column)] || "")[0]?.target, grid.options.path);
    return place;
  }
  const isText = grid.view.cover.toLowerCase() === "content";
  pageOfRow(grid, row).then(found => {
    if (isText) {
      place.classList.add("is-text");
      place.textContent = found?.words.slice(0, PREVIEW_LETTERS) || "Страницы ещё нет";
      return;
    }
    const cover = found ? readProps(found.page.text).cover : "";
    if (COLOURS.includes(cover)) {
      place.classList.add(`back-${cover}`);
    } else {
      putPicture(grid, place, cover, found?.page.path || "", found?.page.images);
    }
  }).catch(() => place.append(icon("image")));
  return place;
}

const coverColumn = grid => groupColumn(grid.table, grid.view.cover);
const hasCover = grid => !!coverColumn(grid) || Object.hasOwn(COVERS, String(grid.view.cover).toLowerCase());

export function drawCard(grid, row, skipped = []) {
  const { table, view } = grid;
  const cover = coverColumn(grid);
  const columns = cardFields(grid, row, cover ? [...skipped, cover.name] : skipped);
  const card = make("article", { class: `card ${paintClass(grid, row)}`, tabindex: "0", role: "button", "aria-label": rowTitle(row),
    data: { row: row.row } }, hasCover(grid) ? drawCover(grid, row, cover) : null,
  view.noname ? null : make("strong", {}, rowName(grid, row)), columns.map(column => make("div", { class: "card-line", title: column.name,
    data: { field: column.name } }, ["checkbox", "formula", "rollup", "number"].includes(column.type)
    ? make("small", { text: column.name }) : null, showValue(grid, row, column))));
  const children = view.nested === "flat" ? [] : childrenOf(table, row);
  if (children.length) {
    card.append(make("details", { class: "card-children" }, make("summary", { text: `Подзадач: ${children.length}` }),
      children.map(child => button(rowTitle(child) || "Без названия", () => grid.openRow(child), { class: "result", icon: "flow" }))));
  }
  card.addEventListener("click", event => {
    if (!event.target.closest("a, button, details, input, textarea") && !card.dataset.dragged) {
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

// A mouse drags a card; on a phone the card opens and the value is chosen there, so the page still scrolls under a finger.
// onDrop(card under the mouse, everything under the mouse).
function makeDraggable(grid, card, onDrop) {
  card.addEventListener("pointerdown", start => {
    if (start.pointerType !== "mouse" || start.button || !grid.canEdit || start.target.closest("input, textarea, summary")) {
      return;
    }
    let under = [];
    let target = null;
    followDrag(start, { onMove(event) {
      card.dataset.dragged = "1";
      card.classList.add("is-dragged");
      card.style.transform = `translate(${event.clientX - start.clientX}px, ${event.clientY - start.clientY}px)`;
      under = document.elementsFromPoint(event.clientX, event.clientY);
      target?.classList.remove("is-target");
      target = under.map(element => element.closest(".card")).find(entry => entry && entry !== card && grid.box.contains(entry)) || null;
      target?.classList.add("is-target");
    }, onDrop() {
      card.style.transform = "";
      card.classList.remove("is-dragged");
      target?.classList.remove("is-target");
      setTimeout(() => delete card.dataset.dragged);
      onDrop(target, under);
    } });
  });
}

function dropOnBoard(grid, card, row, target, under) {
  const place = under.map(element => element.closest(".board-column[data-value]")).find(Boolean);
  if (!place || !grid.box.contains(place)) {
    return;
  }
  const values = place.dataset.value === card.closest(".board-column").dataset.value ? {}
    : groupValues(grid, grid.view.group, place.dataset.value);
  const lane = place.closest(".board-lane");
  if (lane && lane !== card.closest(".board-lane")) {
    Object.assign(values, groupValues(grid, grid.view.sub, lane.dataset.value));
  }
  grid.dropCard(row, values, target ? Number(target.dataset.row) : 0);
}

// ---------------- board ----------------
// A column of the board taken by its head stands where it is dropped: "groups Готово, Новый".
function dragColumn(grid, section, groups, group, start) {
  if (start.pointerType !== "mouse" || start.button || !grid.canEdit || start.target.closest("button")) {
    return;
  }
  let target = null;
  followDrag(start, { onMove(event) {
    section.classList.add("is-dragged");
    target?.classList.remove("is-target");
    target = document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest(".board-column[data-group]"))
      .find(entry => entry && entry !== section) || null;
    target?.classList.add("is-target");
  }, onDrop() {
    section.classList.remove("is-dragged");
    target?.classList.remove("is-target");
    if (target && grid.box.contains(target)) {
      const names = groups.map(entry => cleanGroup(entry.label));
      const [from, to] = [names.indexOf(cleanGroup(group.label)), names.indexOf(target.dataset.group)];
      names.splice(to, 0, ...names.splice(from, 1));
      grid.changeView({ groups: names, groupsort: "" });
    }
  } });
}

function columnTotal(grid, rows) {
  const { view, table } = grid;
  const measure = groupColumn(table, view.count);
  const how = measure ? view.calc?.[measure.name] || "sum" : "";
  return how ? make("b", { class: "column-total", title: `${ROLLUPS[how]}: ${measure.name}`, text: calcText(grid, rows, measure, how) })
    : null;
}

function addOption(grid, column) {
  const name = make("input", { "aria-label": "Название колонки", required: true });
  const part = column.type === "status" ? make("select", { "aria-label": "Часть статуса" }, ["Не начато", "Идёт", "Готово"].map((label,
    index) =>
    make("option", { value: index, text: label }))) : null;
  formDialog("Новая колонка доски", [line("Название", name), part ? line("Часть статуса", part) : null].filter(Boolean), "Добавить", () => {
    const option = name.value.replace(/[,;{}|/\r\n]/g, " ").trim();
    if (!option || column.options.includes(option)) {
      return false;
    }
    const groups = column.groups?.map((options, index) => (index === Number(part.value) ? [...options, option] : options));
    return grid.attempt(raw => changeColumn(raw, column.name, { options: [...column.options, option], ...(groups ? { groups } : {}) }));
  });
}

function boardColumns(grid, rows, groups, extra = {}) {
  const { table, view, canEdit } = grid;
  const column = groupColumn(table, view.group);
  const isTinted = group => view.colourcolumns && CHOICE_TYPES.includes(column.type) && group.value;
  const all = groupRows(table, rows, view.group, grid.read, view.by);
  return make("div", { class: `board size-${view.size || "medium"}` },
    groups.map(shape => {
      const group = all.find(entry => entry.key === shape.key) || { ...shape, rows: [] };
      const head = make("header", {}, groupLabel(group, column), make("small", { text: group.rows.length }), columnTotal(grid, group.rows),
        canEdit ? iconButton("more", `Колонка «${group.label}»`, event => groupMenu(grid, event.currentTarget, group, groups),
          { class: "small" }) : null);
      const section = make("section", { class: `board-column ${isTinted(group) ? "is-tinted" : ""}`,
        data: { value: group.value, group: cleanGroup(group.label) } }, head, group.rows.slice(0, grid.shown).map(row => {
        const card = drawCard(grid, row, [column.name]);
        makeDraggable(grid, card, (target, under) => dropOnBoard(grid, card, row, target, under));
        return card;
      }), canEdit ? button("Добавить", () => grid.newRow({ ...extra, ...groupValues(grid, view.group, group.value) }),
        { class: "quiet small", icon: "plus" }) : null);
      if (isTinted(group)) {
        section.style.setProperty("--tint", `var(--${chipClass(group.value, column).replace("colour-", "chip-")})`);
      }
      head.addEventListener("pointerdown", start => dragColumn(grid, section, groups, group, start));
      return section;
    }), canEdit && CHOICE_TYPES.includes(column.type) && view.by !== "group"
      ? iconButton("plus", "Новая колонка доски", () => addOption(grid, column), { class: "board-new" }) : null);
}

export function drawBoard(grid) {
  const { table, view, rows, read } = grid;
  if (!groupColumn(table, view.group)) {
    return make("p", { class: "empty", text: "Доске нужна колонка для групп. Нажмите на название вида и выберите её." });
  }
  const sub = groupColumn(table, view.sub);
  const groups = orderGroups(groupRows(table, rows, view.group, read, view.by), view);
  const lanes = sub ? groupRows(table, rows, view.sub, read, view.subby).filter(group => group.rows.length) : [];
  return make("div", {}, sub ? make("div", { class: "board-lanes" }, lanes.map(lane =>
    make("section", { class: "board-lane", data: { value: lane.value } },
      make("header", {}, groupLabel(lane, sub), make("small", { text: lane.rows.length })),
      boardColumns(grid, lane.rows, groups, groupValues(grid, sub.name, lane.value))))) : boardColumns(grid, rows, groups),
        hiddenGroups(grid));
}

// ---------------- gallery and list ----------------
const dropOnRow = (grid, row) => target => target && grid.placeRow(row, Number(target.dataset.row));

export function drawGallery(grid) {
  const { view, rows } = grid;
  return make("div", { class: `gallery size-${view.size || "medium"}` }, rows.slice(0, grid.shown).map(row => {
    const card = drawCard(grid, row);
    makeDraggable(grid, card, dropOnRow(grid, row));
    return card;
  }));
}

export function drawList(grid) {
  const { table, view, rows } = grid;
  const lineOf = row => {
    const element = make("div", { class: `list-line ${paintClass(grid, row)}`, tabindex: "0", role: "button", data: { row: row.row } },
      view.noicons ? null : icon(titleTarget(row.cells[0]) ? "page" : "list"), make("strong", {}, rowName(grid, row)),
      make("span", { class: "list-values" }, cardFields(grid, row).map(column => make("span", { title: column.name,
        data: { field: column.name } },
        showValue(grid, row, column)))));
    const open = event => {
      if (!event.target.closest("a, button")) {
        grid.openRow(row);
      }
    };
    element.addEventListener("click", open);
    element.addEventListener("keydown", event => {
      if (event.key === "Enter" && event.target === element) {
        open(event);
      }
    });
    return element;
  };
  const groups = groupsOf(grid, rows);
  return make("div", { class: "list-view" }, groups.length ? groups.filter(group => group.rows.length).map(group => make("section", {},
    make("header", {}, groupLabel(group, groupColumn(table, view.group)), make("small", { text: group.rows.length }),
      grid.canEdit ? iconButton("more", `Группа «${group.label}»`, event => groupMenu(grid, event.currentTarget, group, groups),
        { class: "small" }) : null),
    group.rows.map(lineOf))) : rows.slice(0, grid.shown).map(lineOf), hiddenGroups(grid));
}
