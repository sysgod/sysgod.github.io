// What a page has around its text besides the head (spec WK-06): the line of the archive, a wiki with its pages and views, a look through
// other eyes.
import { button, make, toast } from "./dom.js";
import { formDialog, line } from "./asks.js";
import { call } from "./api.js";
import { pageName } from "./pagelist.js";
import { createPageTable } from "./library.js";
import { pageAddress } from "./render.js";
import { setArchived } from "./shelf.js";
import { openTab } from "./opentabs.js";
import { loadSide } from "./side.js";
import { actions, fileOf, folderOf, nestOf, problemText, readList, state } from "./state.js";

const say = error => toast(problemText(error));
const WIKI_TABS = { home: "Главная", all: "Все страницы", mine: "Мои страницы" };

// ---------------- the first screen of a wiki: its sections in the order of the hand ----------------
function drawSections(page, canEdit, reload) {
  const box = make("div", { class: "wiki-sections", data: { role: "wiki-sections" } });
  const children = page.children || [];
  const sections = children.filter(child => folderOf(child.path).toLowerCase() === nestOf(page.path).toLowerCase());
  const inside = section => children.filter(child => folderOf(child.path).toLowerCase() === nestOf(section.path).toLowerCase());
  const saveOrder = async list => {
    try {
      await call("order_set", { folder: nestOf(page.path), names: list.map(section => fileOf(section.path)) });
      page.children = [...list, ...children.filter(child => !list.includes(child))];
      state.folderPages.clear();
      loadSide().catch(() => {});
    } catch (error) {
      say(error);
    }
    draw(list);
  };
  const place = (list, from, to) => {
    const next = [...list];
    next.splice(to, 0, next.splice(from, 1)[0]);
    saveOrder(next);
  };
  const card = (section, index, list) => {
    const pages = inside(section);
    const step = (by, label) =>
      button("", () => place(list, index, index + by),
        { class: "icon-button", icon: by < 0 ? "up" : "down", "aria-label": `${label}: ${section.title}`,
      disabled: !list[index + by] });
    const element = make("section", { class: "wiki-section", draggable: String(canEdit()), data: { section: section.path } },
      make("h3", {}, make("a", { href: pageAddress(section.path) }, pageName(section)),
        canEdit() ? make("span", { class: "wiki-steps" }, step(-1, "Выше"), step(1, "Ниже")) : null),
      pages.length
      ? make("ul", {},
        pages.slice(0, 12).map(child => make("li", {}, make("a", { href: pageAddress(child.path), text: child.title })))) : null,
      canEdit() ? button("Страница сюда", () => actions.newPage(nestOf(section.path)), { class: "quiet small", icon: "plus" }) : null);
    element.addEventListener("dragstart", event => {
      event.dataTransfer.setData("text/plain", section.path);
      event.dataTransfer.effectAllowed = "move";
      box.dataset.moving = String(index);
    });
    element.addEventListener("dragover", event => box.dataset.moving !== undefined && event.preventDefault());
    element.addEventListener("dragenter", () => element.classList.add("is-target"));
    element.addEventListener("dragleave", event => !element.contains(event.relatedTarget) && element.classList.remove("is-target"));
    element.addEventListener("dragend", () => delete box.dataset.moving);
    element.addEventListener("drop", event => {
      if (box.dataset.moving === undefined) {
        return;
      }
      event.preventDefault();
      place(list, Number(box.dataset.moving), index);
    });
    return element;
  };
  const draw = list =>
    box.replaceChildren(
      ...(list.length ? list.map(card) : [make("p", { class: "soft", text: "Разделов пока нет: раздел это страница внутри этой." })]),
    canEdit() ? button("Новый раздел", () => actions.newPage(nestOf(page.path)),
      { class: "quiet", icon: "plus", data: { role: "wiki-section-new" } }) : "");
  draw(sections);
  box.addEventListener("wiki-reload", reload);
  return box;
}

// Tabs of a wiki above its text. The text of the page itself is its first tab. show(isHome) hides or shows it.
export function wikiPanel({ page, canEdit, reload, show }) {
  const tabs = make("nav", { class: "screen-tabs", "aria-label": "Вкладки вики" });
  const body = make("div", { class: "wiki-body" });
  const element = make("div", { class: "wiki-panel", data: { role: "wiki" } }, tabs, body);
  let views = [];
  let shown = "home";
  let changedView = null;
  const saveView = view => {
    const name = make("input", { "aria-label": "Имя вида", value: view?.name || "" });
    formDialog(view ? "Вид страниц" : "Новый вид страниц",
      [line("Имя вида", name, "Вид запомнит порядок и фильтры, которые сейчас выбраны в списке")], "Сохранить", async () => {
      const known = new Set(views.map(entry => entry.id));
      views = (await call("wiki_view_save",
        { path: page.path, ...(view ? { id: view.id } : {}), name: name.value.trim(), setup: changedView || view?.setup || {} })).views;
      open(view?.id || views.find(entry => !known.has(entry.id))?.id || "all");
    });
  };
  function open(name) {
    shown = name;
    changedView = null;
    const view = views.find(entry => entry.id === name);
    const tab = (id, label) =>
      make("button", { type: "button", "aria-pressed": String(shown === id), data: { wikiTab: id }, onclick: () => open(id) }, label);
    tabs.replaceChildren(...Object.entries(WIKI_TABS).map(([id, label]) => tab(id, label)),
      ...views.map(entry => tab(entry.id, entry.name)),
      ...(canEdit() && name !== "home"
        ? [button(view ? "Сохранить вид" : "В свой вид", () => saveView(view),
          { class: "quiet small", icon: "plus", data: { role: "wiki-view-save" } }),
        view ? button("Убрать вид", async () => {
          try {
            views = (await call("wiki_view_remove", { path: page.path, id: view.id })).views;
            open("all");
          } catch (error) {
            say(error);
          }
        }, { class: "quiet small", icon: "trash", data: { role: "wiki-view-remove" } }) : null].filter(Boolean) : []));
    show(name === "home");
    if (name === "home") {
      body.replaceChildren(drawSections(page, canEdit, reload));
      return;
    }
    const table = createPageTable({ wiki: page.path, ...(name === "mine" ? { scope: "mine" } : {}) },
      { view: view?.setup, onView: setup => {
      changedView = { sort: setup.sort, owner: setup.owner, checked: setup.checked, query: setup.query };
    } });
    body.replaceChildren(table.element);
    table.load();
  }
  open("home");
  call("wiki_views", { path: page.path }).then(answer => {
    views = answer.views;
    if (views.length) {
      open(shown);
    }
  }).catch(() => {});
  return element;
}

// ---------------- the menu of a page ----------------
export const extraMenu = ({ page, head, canEdit, reload }) => {
  const isWiki = !!head.props().wiki;
  return [canEdit() ? { label: isWiki ? "Снова обычная страница" : "Сделать вики", icon: "bookmark", role: "wiki", run: () => {
    head.change({ wiki: !isWiki });
    toast(isWiki ? "Снова обычная страница, вложенные на месте" : "Теперь это вики: разделы, все страницы и проверка в одном месте");
    reload();
  } } : null,
  page.can_edit && !page.only_rows
  ? { label: page.archived ? "Вернуть из архива" : "В архив", icon: "archive", role: "archive",
    run: () => setArchived(page, !page.archived).then(reload, say) } : null,
  state.me?.link || state.me?.role === "guest"
  ? null : { label: "Копия себе", icon: "copy", role: "copy-to-me", run: async () => (await import("./otherplace.js")).takeCopy(page) },
  readList("wiki_places").length > 1
  ? { label: "В другую студию", icon: "globe", role: "carry", run: async () => (await import("./otherplace.js")).carryDialog(page) } : null,
  { label: "Открыть в новой вкладке вики", icon: "plus", role: "in-tab", run: () => openTab(location.hash, { title: page.title }) }];
};

