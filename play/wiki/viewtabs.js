// The line of views over a table: tabs, their order, the ones that do not fit, the menu of one view, quick filters and own conditions
// (spec WK-03 «Виды»). grid is the open table (tableview.js).
import { button, icon, iconButton, make, openMenu } from "./dom.js";
import { copyText } from "./state.js";
import { chip, openChooser } from "./tablecells.js";
import { VIEW_KINDS } from "./table.js";
import { parseWhere, writeWhere } from "./tabledata.js";
import { followDrag, groupColumn } from "./tablebody.js";
import { DATE_LABELS, filterDialog, signName } from "./tableviews.js";
import { VIEW_ICONS } from "./viewkinds.js";
import { viewDialog } from "./viewsettings.js";

export const TAB_LOOKS = { "": "Значок и слово", name: "Только слово", icon: "Только значок" };
const EMOJI_LIKE = /\p{Extended_Pictographic}/u;

const viewSign = view => (view.icon && EMOJI_LIKE.test(view.icon) ? make("span", { class: "sign", text: view.icon })
  : icon(VIEW_ICONS[view.kind]));

export function viewMenu(grid, anchor, view) {
  const names = grid.table.views.map(entry => entry.name);
  const at = names.indexOf(view.name);
  const move = shift => () => {
    names.splice(at + shift, 0, ...names.splice(at, 1));
    grid.orderViews(names);
  };
  openMenu(anchor, [
    grid.canShape ? { label: "Настройки вида", icon: "settings", run: () => viewDialog(grid, view.name) } : null,
    { label: "Ссылка на вид", icon: "link", run: () => copyText(grid.addressOfView(view), "Ссылка на вид скопирована") },
    grid.canShape ? { label: "Дублировать вид", icon: "copy", run: () => grid.copyView(view) } : null,
    grid.canShape && at > 0 ? { label: "Левее", icon: "up", run: move(-1) } : null,
    grid.canShape && at < names.length - 1 ? { label: "Правее", icon: "down", run: move(1) } : null,
    grid.canShape ? { label: "Удалить вид", icon: "trash", danger: true, run: () => grid.removeView(view.name) } : null,
  ], { label: view.name });
}

export function viewChooser(grid, anchor) {
  openChooser(anchor, { label: "Найти вид", entries: grid.table.views.map(view => ({ value: view.name,
    node: make("span", { class: "view-entry" }, viewSign(view), make("span", { text: view.name })) })), chosen: [grid.view.name],
  onDone: ([name]) => name && grid.chooseView(name) });
}

function dragTab(grid, tab, view, start) {
  if (start.pointerType !== "mouse" || start.button || !grid.canShape) {
    return;
  }
  let target = null;
  followDrag(start, { onMove(event) {
    tab.classList.add("is-dragged");
    tab.dataset.dragged = "1";
    target?.classList.remove("is-target");
    target = document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest(".view-tabs [data-view]"))
      .find(entry => entry && entry !== tab) || null;
    target?.classList.add("is-target");
  }, onDrop() {
    tab.classList.remove("is-dragged");
    target?.classList.remove("is-target");
    setTimeout(() => delete tab.dataset.dragged);
    if (target && grid.box.contains(target)) {
      const names = grid.table.views.map(entry => entry.name);
      const to = names.indexOf(target.dataset.view);
      names.splice(names.indexOf(view.name), 1);
      names.splice(to, 0, view.name);
      grid.orderViews(names);
    }
  } });
}

// Tabs that do not fit into one line go behind «Ещё 3»; the open one always stays.
function hideExtra(line, more) {
  const tabs = [...line.querySelectorAll("[data-view]")];
  tabs.forEach(tab => tab.hidden = false);
  more.hidden = true;
  const isLong = () => line.scrollWidth > line.clientWidth + 1;
  if (!isLong()) {
    return;
  }
  more.hidden = false;
  let count = 0;
  for (const tab of [...tabs].reverse()) {
    if (!isLong()) {
      break;
    }
    if (!tab.classList.contains("is-active")) {
      tab.hidden = true;
      count++;
    }
  }
  more.querySelector("span").textContent = `Ещё ${count}`;
}

const watchers = new WeakMap();
export function drawTabs(grid, views) {
  const { view, options, table } = grid;
  const look = table.views[0]?.tab || "";
  const line = make("div", { class: "view-tabs", role: "tablist" }, views.map(entry => {
    const isChosen = entry.name === view.name;
    const tab = make("button", { type: "button", role: "tab", "aria-selected": String(isChosen), class: isChosen ? "is-active" : "",
      title: entry.name,
      "aria-label": entry.name, data: { view: entry.name }, onclick() {
        if (tab.dataset.dragged) {
          return;
        }
        if (isChosen && grid.canShape) {
          viewDialog(grid);
          return;
        }
        grid.chooseView(entry.name);
      }, oncontextmenu(event) {
        event.preventDefault();
        viewMenu(grid, tab, entry);
      } }, look === "name" ? null : viewSign(entry), look === "icon" ? null : make("span", { text: entry.name }));
    tab.addEventListener("pointerdown", start => dragTab(grid, tab, entry, start));
    return tab;
  }));
  const more = button("Ещё", event => viewChooser(grid, event.currentTarget), { class: "quiet small view-more", icon: "more", hidden: true,
    "aria-label": "Другие виды" });
  line.append(more);
  if (grid.canShape && !options.isWidget) {
    line.append(iconButton("plus", "Добавить вид", event => openMenu(event.currentTarget, Object.entries(VIEW_KINDS).map(([kind, label]) =>
      ({ label, icon: VIEW_ICONS[kind], run: () => grid.addView(kind) })), { label: "Новый вид" })));
  }
  watchers.get(grid)?.disconnect();
  const watcher = new ResizeObserver(() => line.isConnected && hideExtra(line, more));
  watcher.observe(line);
  watchers.set(grid, watcher);
  return line;
}

// ---------------- conditions of the view ----------------
function whereWords(text) {
  try {
    return writeWhere(parseWhere(text)).replace(/"/g, "").replace(/ and /g, " и ").replace(/ or /g, " или ");
  } catch (problem) {
    return `Условие не читается: ${problem.message}`;
  }
}

const valueWords = (column, value) => (value ? DATE_LABELS[value] || (value === "me" ? "я" : value) : "пусто");

// A column that stands in "pin": its filter is changed with one tap, the values come from the table itself.
function pinButton(grid, name) {
  const { view, table } = grid;
  const column = groupColumn(table, name);
  if (!column) {
    return null;
  }
  const own = view.filters.find(filter => filter.column.toLowerCase() === column.name.toLowerCase());
  const put = value => grid.changeView({ filters: [...view.filters.filter(filter => filter !== own),
    ...(value === null ? [] : [{ column: column.name, sign: "=", value }])] });
  const isDate = ["date", "created", "edited"].includes(column.type);
  const values = column.type === "checkbox" ? ["да", "нет"] : isDate ? Object.keys(DATE_LABELS)
    : [...(["person", "creator", "editor"].includes(column.type) ? ["me"] : []), ...(column.options.length ? column.options
      : grid.usedValues(column)
      .map(value => (column.type === "relation" ? value.replace(/^\[\[|\]\]$/g, "") : value)))];
  return button(own ? `${column.name}: ${valueWords(column, own.value)}` : column.name, event => openChooser(event.currentTarget,
    { label: column.name,
    entries: values.map(value => ({ value, node: column.options.length ? chip(value, column) : make("span", { text: valueWords(column,
      value) }) })),
    chosen: own ? [own.value] : [], onDone: ([value]) => put(value === undefined || value === own?.value ? null : value) }),
  { class: `condition pin ${own ? "is-on" : ""}`, icon: "chevron", "aria-label": `Быстрый фильтр: ${column.name}` });
}

export function drawConditions(grid, { sortDialog, settingsMenu, toggleSearch }) {
  const { view } = grid;
  const pins = (view.pin || []).map(name => name.toLowerCase());
  const drop = (word, entry) => () => grid.changeView({ [word]: view[word].filter(other => other !== entry) });
  const typeOf = name => groupColumn(grid.table, name);
  const buttons = [(view.pin || []).map(name => pinButton(grid, name)),
    view.sorts.map(sort => button(`${sort.column}: ${sort.descending ? "по убыванию" : "по возрастанию"}`, drop("sorts", sort),
      { class: "condition", icon: "close", title: "Убрать порядок" })),
    view.filters.filter(filter => !pins.includes(filter.column.toLowerCase())).map(filter =>
      button(`${filter.column} ${signName(typeOf(filter.column), filter.sign)} ${valueWords(typeOf(filter.column), filter.value)}`,
        drop("filters", filter),
        { class: "condition", icon: "close", title: "Убрать фильтр" })),
    view.where ? button(whereWords(view.where), () => grid.changeView({ where: "" }),
      { class: "condition", icon: "close", title: "Убрать фильтр" }) : null].flat(2);
  const mine = grid.hasMine() ? make("span", { class: "mine-line" }, make("small", { text: "Видно только вам" }),
    grid.canShape ? button("Сохранить для всех", () => grid.shareMine(), { class: "quiet small", data: { role: "share-view" } }) : null,
    button("Сбросить", () => grid.dropMine(), { class: "quiet small", data: { role: "drop-mine" } })) : null;
  return make("div", { class: "conditions" }, mine, buttons, view.kind === "form" ? null : button("Фильтр", () => filterDialog(grid),
    { class: "quiet small", icon: "filter" }),
    // A dashboard and a form have no rows of their own to sort or to look through.
    ["dashboard", "form"].includes(view.kind) ? null : iconButton("sort", "Порядок строк", () => sortDialog(grid), { class: "small" }),
    ["dashboard", "form"].includes(view.kind) ? null : iconButton("search", "Найти в таблице", toggleSearch, { class: "small" }),
    iconButton("settings", "Настройки таблицы", event => settingsMenu(grid, event.currentTarget), { class: "small" }));
}
