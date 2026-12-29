// The library (spec WK-06): all pages in a table with tabs, search, filters, the choice of columns and work with many pages at once. A wiki
// shows
// its own pages with the same table (wikihome.js).
import { call } from "./api.js";
import { button, confirmDialog, icon, iconButton, make, openMenu, timeText, toast } from "./dom.js";
import { chooseFolder } from "./folderpick.js";
import { choice, dayWords, pageLink, peopleList } from "./pagelist.js";
import { setOwn, settings } from "./settings.js";
import { pickSign } from "./signpick.js";
import { drawCrumbs, loadSide } from "./side.js";
import { fileOf, parts, problemText } from "./state.js";

const SHOWN = 60;
const TYPED_MS = 200;
export const LIBRARY_TABS = { all: "Все", spaces: "Пространства", recent: "Недавние", favourites: "Избранное", shared: "Общие со мной",
  private: "Личные",
  meetings: "Встречи", mine: "Мои", verified: "Проверенные", archive: "Архив" };
const SORTS = { updated: "Сначала изменённые", created: "Сначала новые", title: "По названию", owner: "По хозяину" };
const CHECKS = { "": "Проверка: любая", good: "Проверка действует", old: "Нет проверки или срок вышел" };
export const LIBRARY_COLUMNS = { owner: ["Отвечает", page => page.owner], creator: ["Создал", page => page.creator],
  author: ["Менял", page => page.author],
  updated: ["Изменена", page => timeText(page.updated)], created: ["Создана", page => timeText(page.created)],
  verified: ["Проверка",
    page => (page.verified === undefined ? "" : !page.verified ? "вышел срок" : page.until ? `до ${dayWords(page.until)}` : "без срока")],
  lines: ["Строк", page => String(page.lines ?? "")] };
const FIRST_COLUMNS = ["owner", "updated", "verified"];

export const shownColumns = () => (settings.own.library || FIRST_COLUMNS).filter(name => Object.hasOwn(LIBRARY_COLUMNS, name));

// One page after another: what could not be done is told with its reason, the rest is done.
async function forEachPage(paths, work, done) {
  const problems = [];
  for (const path of paths) {
    try {
      await work(path);
    } catch (error) {
      problems.push(`${fileOf(path)}: ${problemText(error)}`);
    }
  }
  toast(problems.length ? `${done(paths.length - problems.length)}. Не вышло: ${problems.length}. ${problems[0]}` : done(paths.length));
  await loadSide().catch(() => {});
}

// given: what the service is always asked with ({ scope } or { wiki }); view: { sort, owner, checked, query } to begin with.
export function createPageTable(given, { view = {}, onView = () => {} } = {}) {
  const asked = { sort: "updated", owner: "", checked: "", query: "", ...view };
  const chosen = new Set();
  let pages = [];
  let total = 0;
  let next = 0;
  let number = 0;
  let timer = 0;
  const body = make("div", { class: "library-rows" });
  const tools = make("div", { class: "library-tools" });
  const chosenBar = make("div", { class: "chosen-bar", hidden: true, role: "toolbar", "aria-label": "С выбранными страницами" });
  const element = make("div", { class: "library" }, tools, chosenBar, body);

  const isArchive = given.scope === "archive";
  const act = async (work, done) => {
    await forEachPage([...chosen], work, done);
    chosen.clear();
    await load();
  };
  const signChosen = () =>
    pickSign(sign => act(path => call("page_set", { path, values: { icon: sign } }), count => `Значок сменён: ${count}`),
      { canClear: true });

  function drawChosen() {
    chosenBar.hidden = !chosen.size;
    const isFavourites = given.scope === "favourites";
    chosenBar.replaceChildren(make("b", { text: `Выбрано: ${chosen.size}` }),
      button("Перенести", async () => {
        const folder = await chooseFolder("Куда перенести");
        if (folder !== null) {
          act(path => call("move", { path, to: `${folder ? `${folder}/` : ""}${fileOf(path)}` }), count => `Перенесено: ${count}`);
        }
      }, { class: "quiet small", icon: "move", data: { bulk: "move" } }),
      button("Значок", signChosen, { class: "quiet small", icon: "smile", data: { bulk: "icon" } }),
      button(isFavourites ? "Из избранного" : "В избранное", () => act(path => call("favourite", { path, on: !isFavourites }),
        count => `${isFavourites ? "Убрано из избранного" : "В избранном"}: ${count}`),
        { class: "quiet small", icon: "star", data: { bulk: "favourite" } }),
      button(isArchive ? "Вернуть из архива" : "В архив", () => act(path => call("archive", { path, on: !isArchive }),
        count => `${isArchive ? "Вернулось" : "В архиве"}: ${count}`),
        { class: "quiet small", icon: "archive", data: { bulk: "archive" } }),
      button("В корзину", async () => {
        if (await confirmDialog("Убрать в корзину?", `Страниц: ${chosen.size}. Их можно вернуть из корзины.`, "В корзину",
          { danger: true })) {
          act(path => call("trash", { path }), count => `В корзине: ${count}`);
        }
      }, { class: "quiet small", icon: "trash", data: { bulk: "trash" } }),
      iconButton("close", "Снять выбор", () => {
        chosen.clear();
        drawRows();
      }));
  }

  function drawRows() {
    const columns = shownColumns();
    const all = make("input",
      { type: "checkbox", "aria-label": "Выбрать все", checked: !!pages.length && pages.every(page => chosen.has(page.path)),
        onchange: () => {
      pages.forEach(page => (all.checked ? chosen.add(page.path) : chosen.delete(page.path)));
      drawRows();
    } });
    const row = page => {
      const box = make("input",
        { type: "checkbox", "aria-label": `Выбрать: ${page.title}`, checked: chosen.has(page.path), onchange: () => {
        chosen[box.checked ? "add" : "delete"](page.path);
        drawChosen();
      } });
      return make("tr", { data: { path: page.path } }, make("td", { class: "library-box" }, make("label", {}, box)),
        make("td", { class: "library-name" }, pageLink(page)),
        columns.map(name => make("td", { data: { column: name, label: LIBRARY_COLUMNS[name][0] }, text: LIBRARY_COLUMNS[name][1](page) })));
    };
    body.replaceChildren(make("p", { class: "soft", role: "status", text: total ? `Страниц: ${total}` : "Таких страниц нет." }),
      pages.length
      ? make("table", { class: "library-table" },
        make("thead", {}, make("tr", {}, make("th", {}, make("label", {}, all)), make("th", { text: "Страница" }),
        columns.map(name => make("th", { text: LIBRARY_COLUMNS[name][0] })))), make("tbody", {}, pages.map(row))) : "",
      next ? button("Показать ещё", () => load(true), { class: "quiet", data: { role: "library-more" } }) : "");
    drawChosen();
  }

  async function load(isMore = false) {
    const mine = ++number;
    const { sort, owner, checked, query } = asked;
    try {
      const answer = await call("library", { ...given, sort, limit: SHOWN, ...(owner ? { owner } : {}), ...(query ? { query } : {}),
        ...(checked ? { verified: checked === "good" } : {}), ...(isMore ? { after: next } : {}) });
      if (mine !== number) {
        return;
      }
      pages = isMore ? [...pages, ...answer.pages] : answer.pages;
      total = answer.total;
      next = answer.next || 0;
      drawRows();
    } catch (error) {
      body.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
    }
  }

  const change = (name, value) => {
    asked[name] = value;
    onView({ ...asked });
    load();
  };
  const field = make("input",
    { type: "search", "aria-label": "Найти в списке", placeholder: "Найти по названию", value: asked.query, oninput: () => {
    clearTimeout(timer);
    timer = setTimeout(() => change("query", field.value.trim()), TYPED_MS);
  } });
  const columnsMenu = event =>
    openMenu(event.currentTarget,
      Object.entries(LIBRARY_COLUMNS).map(([name, [label]]) => ({ label, isActive: shownColumns().includes(name),
    role: `column-${name}`, run: async () => {
      const now = shownColumns();
      await setOwn({ library: now.includes(name) ? now.filter(entry => entry !== name) : Object.keys(LIBRARY_COLUMNS)
        .filter(entry => entry === name || now.includes(entry)) })
        .catch(error => toast(problemText(error)));
      drawRows();
    } })), { label: "Какие сведения видны" });
  tools.append(field, peopleList("Кто отвечает", asked.owner, value => change("owner", value), { any: "Отвечает: любой" }),
    choice("Проверка", asked.checked, CHECKS, value => change("checked", value)),
    choice("Порядок", asked.sort, SORTS, value => change("sort", value)),
    button("Колонки", columnsMenu, { class: "quiet", icon: "settings", data: { role: "library-columns" } }));
  return { element, load: () => load() };
}

export async function openLibrary(value, isCurrent) {
  const scope = Object.hasOwn(LIBRARY_TABS, value) ? value : "all";
  const spaces = scope === "spaces" ? await call("spaces", {}) : null;
  const table = spaces ? null : createPageTable({ scope });
  await table?.load();
  if (!isCurrent()) {
    return;
  }
  document.title = "Библиотека";
  drawCrumbs("", "Библиотека");
  const tabs = make("nav", { class: "screen-tabs", "aria-label": "Вкладки библиотеки" }, Object.entries(LIBRARY_TABS).map(([name, label]) =>
    make("a", { href: `#/library/${name}`, "aria-current": name === scope ? "page" : null, data: { scope: name }, text: label })));
  parts.view.replaceChildren(make("div", { class: "home is-wide" }, make("h1", { text: "Библиотека" }), tabs,
    spaces ? make("div", { class: "cards" },
    spaces.spaces.map(space =>
      make("a", { class: "page-card is-folder", href: `#/folder/${encodeURIComponent(space.folder.replace(/\.md$/i, ""))}` },
        icon("people"),
      make("b", { text: space.name }), make("small", { text: `людей: ${space.size}` })))) : table.element));
}
