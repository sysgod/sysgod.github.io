// The tracker page: login, routes, filters, drag and drop, news from the server. Pages, tabs, menu lines and buttons of the blocks come from blocks.js.
import "tracker/blocks";
import { asked, gathered, partsOf, told } from "tracker/hooks";
import { debounce, html, icon, raw, toast } from "tracker/base";
import {
  api, attempt, canEdit, countOf, isClosed, isGuest, label, loadConfig, loadItems, loadStart, projectTitle, showPictures, state, token,
  vocabulary,
} from "tracker/api";
import { galleryView, helpView, PRIORITY_LABEL, row, TYPE_PLURAL } from "tracker/views";
import { boardView, groupOptions, listView, loadChildren } from "tracker/list_view";
import { quickLine } from "tracker/list_tools";
import { markHere, pickChange, watchKeys } from "tracker/list_keys";
import { watchTable } from "tracker/table_keys";
import { projectHash, signOf, tabLine, takeColumns } from "tracker/project_tabs";
import { dropPlace, markPlace } from "tracker/list_drag";
import { ask, openNewItem, option, peopleOptions } from "tracker/dialogs";
import { dividedMenu, orderedMenu } from "tracker/look";
import { closeCard, isBusy, openCard, openCode } from "tracker/card";
import { bindWays, loginWithCode, moreWays, openWayIn } from "tracker/account";

const app = document.getElementById("app");

const POLL_MS = 20000;
const OWN_TABS = {
  list: { title: "Список", order: 10, view: (items, options, extra) => listView(items, options, extra), more: route => loadChildren(route) },
  board: { title: "Доска", order: 20, view: (items, options, extra) => boardView(items, options, extra) },
  gallery: { title: "Картинки", order: 70, view: items => galleryView(items) },
};
const OWN_PAGES = {
  settings: { title: "Настройки", load: () => asked("settingsData"), view: extra => html`<div class="overview">${partsOf("settings").map(part => part.view(extra))}</div>` },
  help: { title: "Как пользоваться", load: async () => null, view: () => helpView() },
};
const OWN_MENU = [
  { order: 50, hash: "#/all/list", icon: "all", title: "Все записи", forGuests: true },
  { order: 60, hash: "#/all/gallery?type=idea", icon: "idea", title: "Идеи и референсы", isOn: base => base.startsWith("#/all/gallery") },
  { group: "last", order: 40, hash: "#/settings", icon: "settings", title: "Настройки" },
  { group: "last", order: 50, hash: "#/help", icon: "help", title: "Как пользоваться" },
];
const menuOf = group => orderedMenu(partsOf("menu", OWN_MENU).filter(entry => (entry.group || "") === group), base);
const PAGES = { ...OWN_PAGES, ...gathered("pages") };
const TABS = Object.fromEntries(Object.entries({ ...OWN_TABS, ...gathered("tabs") }).sort(([, first], [, second]) => first.order - second.order));
const FILTER_NAMES = ["type", "status", "priority", "assignee", "author", "version", "tag", "text", "sort", "subtype", "due_before", "due_after", "follower", "created_after", "closed_after",
  "section", ...partsOf("filterNames")];

let base = "#/my";

let shown = { items: [], extra: null };

let loadNumber = 0;

let dragging = null;

// ---------------------------------------------------------------- routes: #/my, #/project/RailEmpire/board?type=bug, #/item/B-12
function parseRoute(hash) {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const filter = Object.fromEntries(new URLSearchParams(query));
  if (parts[0] === "project" || parts[0] === "all") {
    const project = parts[0] === "project" ? parts[1] : "";
    // A project without a named view opens the way it was set for everybody.
    if (parts[0] === "project" && !parts[2] && state.start) {
      return parseRoute(projectHash(parts[1]));
    }
    const view = parts[parts[0] === "project" ? 2 : 1];
    return { page: "items", project, view: TABS[view] ? view : "list", filter };
  }
  const page = PAGES[parts[0]] ? parts[0] : "my";
  return { page: state.start && isGuest() && !PAGES[page].forGuests ? "account" : page, project: "", view: "", filter, id: parts[1] || "" };
}

function routeHash({ project, view, filter }) {
  const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value)).toString();
  return `#/${project ? `project/${encodeURIComponent(project)}` : "all"}/${view}${query ? `?${query}` : ""}`;
}

function goFilter(changes) {
  const route = parseRoute(base);
  location.hash = routeHash({ ...route, filter: { ...route.filter, ...changes } });
}

async function onRoute() {
  if (!state.start) {
    return;
  }
  const item = location.hash.match(/^#\/item\/([A-Za-z]-[\d.]+)/);
  document.body.classList.remove("menuopen");
  if (item) {
    if (!shown.route) {
      await show(base);
    }
    await openCard(item[1].toUpperCase());
    return;
  }
  closeCard();
  const hash = location.hash || "#/my";
  if (shown.route && hash === base) {
    return;
  }
  state.selected.clear();
  await show(hash);
}

function serverFilter({ project, filter }) {
  const wanted = {};
  if (project) {
    wanted.project = project;
  }
  for (const name of FILTER_NAMES) {
    if (filter[name]) {
      wanted[name] = filter[name];
    }
  }
  if (filter.reference) {
    wanted.reference = filter.reference === "1";
  }
  if (filter.recent_days) {
    Object.assign(wanted, { recent_days: Number(filter.recent_days), status: "all" });
  }
  if (filter.where) {
    try {
      wanted.where = JSON.parse(filter.where);
    } catch {
      toast("Условия в ссылке испорчены, показываю без них", { bad: true });
    }
  }
  for (const name of ["no_due", "waiting"].filter(name => filter[name])) {
    wanted[name] = true;
  }
  const own = Object.entries(filter).filter(([name, value]) => name.startsWith("own.") && value).map(([name, value]) => [name.slice(4), value]);
  if (own.length) {
    wanted.custom = Object.fromEntries(own);
  }
  return wanted;
}

async function show(hash, { quiet = false, isNews = false } = {}) {
  base = hash;
  const route = parseRoute(hash);
  loadNumber += 1;
  const number = loadNumber;
  if (!quiet) {
    shown = { items: [], extra: null, route };
    renderShell(html`<p class="loading">Загружаю…</p>`);
  }
  let problem = null;
  const data = await attempt(async () => {
    if (route.page !== "items") {
      const extra = await PAGES[route.page].load(route);
      return { items: PAGES[route.page].items?.(extra) || [], extra };
    }
    if (TABS[route.view].load) {
      return { items: [], extra: await TABS[route.view].load(route) };
    }
    const [loaded, project, more] = await Promise.all([loadItems(serverFilter(route)),
      route.project ? api("project", { key: route.project }) : Promise.resolve(null), TABS[route.view].more?.(route)]);
    return { ...loaded, extra: more ? { ...project, ...more } : project };
  }, error => {
    problem = error;
  });
  if (number !== loadNumber) {
    return;
  }
  if (!data) {
    if (!quiet) {
      const more = problem?.status ? partsOf("failed").map(part => part.view(route, problem)).filter(Boolean) : [];
      renderShell(html`<div class="empty"><h2>${problem?.status ? "Не открылось" : "Не загрузилось"}</h2>${more.length ? more : html`<p>${problem?.status ? problem.message
        : "Проверь интернет и попробуй ещё раз."}</p>`}<button type="button" class="primary" data-act="retry">Повторить</button></div>`);
    }
    return;
  }
  // Somebody may have begun to write or opened a menu while the news were loading: then they wait.
  if (isNews && pageIsBusy()) {
    waitingNews = true;
    return;
  }
  if (quiet) {
    await handIsUp();
    if (number !== loadNumber) {
      return;
    }
  }
  shown = { ...data, route };
  renderMain();
}

const refresh = debounce(async () => {
  await loadStart().catch(() => {});
  await show(base, { quiet: true });
}, 60);

function navigation(route) {
  const isOn = entry => entry.isOn ? entry.isOn(base) : base.split("?")[0] === entry.hash;
  const link = entry => html`<a href="${entry.hash}" class="${isOn(entry) ? "on" : ""}">${icon(entry.icon)}<span>${entry.title}</span>
    ${entry.count?.() ? html`<b class="badge ${entry.isHot ? "hot" : ""}">${entry.count()}</b>` : ""}</a>`;
  const projects = state.start.projects.filter(project => project.status === "active")
    .map(project => ({ ...project, open: countOf(row => row.project === project.key && row.type !== "idea"), blockers: countOf(row => row.project === project.key, "blockers") }))
    .sort((left, right) => (right.open > 0) - (left.open > 0) || left.title.localeCompare(right.title, "ru"));
  if (isGuest()) {
    const open = group => partsOf("menu", OWN_MENU).filter(entry => entry.forGuests && (entry.group || "") === group).map(link);
    return html`<nav class="side" aria-label="Разделы"><div class="sidehead"><b>Трекер</b><span class="grow"></span></div>${open("")}
      <div class="sidetitle"><a href="#/projects">Проекты</a></div>${projects.map(project => link({ hash: `#/project/${encodeURIComponent(project.key)}/list`,
        icon: "overview", title: project.title, count: () => project.open }))}${open("guest")}</nav>`;
  }
  const menu = dividedMenu(menuOf, isOn);
  const waiting = menu.more.flatMap(part => part.entries).reduce((sum, entry) => sum + (Number(entry.isHot && entry.count?.()) || 0), 0);
  return html`<nav class="side" aria-label="Разделы"><div class="sidehead"><a class="team" href="../">Team</a><b>Трекер</b><span class="grow"></span>${partsOf("sideHead").map(part => part.view())}
      <button type="button" class="ghost icon onlyphone" data-act="menu" aria-label="Закрыть меню">${icon("close")}</button></div>
    ${partsOf("sideTop").map(part => part.view(link))}${menu.top.map(link)}
    <div class="sidetitle"><a href="#/projects">Проекты</a>${canEdit() ? html`<button type="button" class="ghost icon" data-act="project-new" title="Новый проект" aria-label="Новый проект">${icon("plus", 16)}</button>` : ""}</div>
    ${projects.map(project => html`<a class="project ${route.project === project.key ? "on" : ""}" href="${projectHash(project.key)}">
      ${signOf(project.key) ? html`<span class="wk-sign-of" aria-hidden="true">${signOf(project.key)}</span>` : ""}<i style="background:${/^#[0-9a-f]{6}$/i.test(project.color) ? project.color : "var(--line-strong)"}"></i><span>${project.title}</span>${project.access === "closed" ? icon("lock", 14) : ""}
      ${project.open ? html`<b class="badge ${project.blockers ? "hot" : ""}">${project.open}</b>` : ""}</a>`)}
    ${menu.more.length ? html`<details class="sidemore" ${menu.isOpen ? raw("open") : ""}><summary>Ещё разделы${waiting ? html`<b class="badge">${waiting}</b>` : ""}</summary>
      ${menu.more.map(part => html`${part.title ? html`<div class="sidetitle"><span class="muted">${part.title}</span></div>` : ""}${part.entries.map(link)}`)}</details>` : ""}
    <div class="sidetitle"></div>${menu.last.map(link)}
    ${state.config.wiki ? html`<a href="${state.config.wiki}">${icon("overview")}<span>Документы</span></a>` : ""}${state.config.boards ? html`<a href="${state.config.boards}">${icon("board")}<span>Доски</span></a>` : ""}</nav>`;
}

function filterBar({ filter, view, project }) {
  const types = vocabulary().types;
  const chip = (name, value, title) => html`<button type="button" class="chipbutton ${(filter[name] || "") === value ? "on" : ""}" data-filter="${name}" data-value="${value}">${title}</button>`;
  const more = Object.keys(filter).filter(name => filter[name] && !["type", "status", "group", "tab"].includes(name)).length;
  const own = (state.start.projects.find(entry => entry.key === project)?.custom_fields || []).filter(field => !["formula", "lookup", "id", "timer", "reference", "multi"].includes(field.type));
  return html`<div class="filters">${chip("type", "", "Всё")}${Object.entries(types).map(([type, name]) => chip("type", type, TYPE_PLURAL[type] || name))}
    <select data-filter-select="status" aria-label="Статус">${[option("", "Открытые", filter.status), option("closed", "Закрытые", filter.status), option("all", "Все статусы", filter.status),
      ...vocabulary().work_statuses.map(name => option(name, label(name), filter.status))]}</select>
    ${["list", "board"].includes(view) ? html`<select data-filter-select="group" aria-label="Группировать">${groupOptions(view, filter.group || "status", project)}</select>` : ""}
    <details class="more"><summary>Фильтры${more ? ` · ${more}` : ""}</summary><div class="moregrid">${quickLine(filter)}
      <label>Кому<select data-filter-select="assignee">${[option("", "Всем", filter.assignee), option("me", "Мне", filter.assignee), option("none", "Никому", filter.assignee),
        ...peopleOptions(filter.assignee).slice(1)]}</select></label>
      <label>Приоритет<select data-filter-select="priority">${[option("", "Любой", filter.priority), ...vocabulary().priorities.map(name => option(name, PRIORITY_LABEL[name], filter.priority))]}</select></label>
      <label>Версия<input data-filter-input="version" value="${filter.version || ""}" placeholder="1.0.7"></label>
      <label>Метка<input data-filter-input="tag" value="${filter.tag || ""}" placeholder="релиз"></label>
      <label>Срок до<input type="date" data-filter-input="due_before" value="${filter.due_before || ""}"></label>
      <label>Срок с<input type="date" data-filter-input="due_after" value="${filter.due_after || ""}"></label>
      <label>Заведены с<input type="date" data-filter-input="created_after" value="${filter.created_after || ""}"></label>
      <label>Закрыты с<input type="date" data-filter-input="closed_after" value="${filter.closed_after || ""}"></label>
      <label>Кто завёл<select data-filter-select="author">${[option("", "Любой", filter.author), ...peopleOptions(filter.author).slice(1)]}</select></label>
      <label>Кто следит<select data-filter-select="follower">${[option("", "Любой", filter.follower), option("me", "Я", filter.follower), ...peopleOptions(filter.follower).slice(1)]}</select></label>
      <label>Особые<select data-filter-select="special">${[["", "Все"], ["no_due", "Без срока"], ["waiting", "Ждут других"]].map(([key, name]) => option(key, name, filter.no_due ? "no_due" : filter.waiting ? "waiting" : ""))}</select></label>
      ${own.map(field => html`<label>${field.name}${field.options.length ? html`<select data-filter-select="own.${field.name}">${[option("", "Любое", filter[`own.${field.name}`]), ...field.options.map(name => option(name, name, filter[`own.${field.name}`]))]}</select>`
        : html`<input data-filter-input="own.${field.name}" value="${filter[`own.${field.name}`] || ""}">`}</label>`)}
      <label>Порядок<select data-filter-select="sort">${[["", "Свежие сверху"], ["priority", "По приоритету"], ["due", "По сроку"], ["created", "Новые сверху"]].map(([key, name]) =>
        option(key, name, filter.sort))}</select></label>
      ${filter.type === "idea" ? html`<label>Референсы<select data-filter-select="reference">${[["", "Все идеи"], ["1", "Только референсы"], ["0", "Без референсов"]].map(([key, name]) => option(key, name, filter.reference))}</select></label>` : ""}
      ${partsOf("filters").map(part => part.view(filter, { view, project }))}
      <button type="button" class="ghost" data-act="filter-clear">Сбросить</button><button type="button" class="ghost" data-act="view-save">Сохранить фильтр</button>
      <span id="savedViews"></span></div></details>
    <span class="muted total">${shown.total > shown.items.length ? `показано ${shown.items.length} из ${shown.total}` : shown.items.length || ""}</span></div>`;
}

// The page draws itself anew when news come: what is being typed in it must stay, with the cursor in its place.
const TYPED = "#content form:not([data-sent]) textarea, #content form:not([data-sent]) input:not([type=checkbox]):not([type=radio]):not([type=file])";

const fieldKey = field => JSON.stringify([field.form.dataset.form, field.form.dataset.id, field.form.dataset.field, field.form.dataset.value, field.name]);

function keepTyped() {
  const active = document.activeElement;
  return [...app.querySelectorAll(TYPED)].filter(field => field.value !== field.defaultValue || field === active).map(field => ({ key: fieldKey(field), value: field.value,
    cursor: field === active ? [field.selectionStart, field.selectionEnd] : null }));
}

function putTyped(typed) {
  const fields = typed.length ? [...app.querySelectorAll(TYPED)] : [];
  for (const { key, value, cursor } of typed) {
    const field = fields.find(candidate => fieldKey(candidate) === key);
    if (field) {
      field.value = value;
      if (cursor) {
        field.focus({ preventScroll: true });
        if (cursor[0] !== null) {
          field.setSelectionRange(...cursor);
        }
      }
    }
  }
}

// A menu or a folded part that a person opened stays open when the page is drawn anew under them. Its counters may have changed.
const partKey = (part, index, all) => {
  const words = entry => (entry.querySelector("summary")?.textContent || "").replace(/[\d\s·]+/g, " ").trim();
  return `${words(part)}#${all.slice(0, index).filter(entry => words(entry) === words(part)).length}`;
};
const openParts = () => [...app.querySelectorAll("main details")].map((part, index, all) => part.open ? { key: partKey(part, index, all), top: part.children[1]?.scrollTop || 0 } : null).filter(Boolean);
function putParts(kept) {
  [...app.querySelectorAll("main details")].forEach((part, index, all) => {
    const same = kept.length && kept.find(entry => entry.key === partKey(part, index, all));
    if (same) {
      part.open = true;
      part.children[1]?.scrollTo(0, same.top);
    }
  });
}

function renderShell(content) {
  const route = parseRoute(base);
  const title = route.page === "items" ? route.project ? projectTitle(route.project) : route.filter.type === "idea" ? "Идеи и референсы" : "Все записи" : PAGES[route.page].name?.(shown.extra) || PAGES[route.page].title;
  const views = Object.entries(TABS).filter(([name, tab]) => !tab.isHidden && (!tab.onlyProject || route.project) && !(tab.notForGuests && isGuest()) && !told("hidesTab", name, route));
  const oldMain = app.querySelector("main");
  const oldContent = app.querySelector("#content");
  const keep = shown.keepScroll && oldMain ? { top: oldMain.scrollTop, left: oldContent?.scrollLeft || 0, side: app.querySelector(".side")?.scrollTop || 0,
    board: app.querySelector(".board")?.scrollLeft || 0, time: app.querySelector(".timeline")?.scrollLeft ?? null } : null;
  const typed = shown.keepScroll ? keepTyped() : [];
  const opened = shown.keepScroll ? openParts() : [];
  const sideTop = app.querySelector(".side")?.scrollTop || 0;
  const searchText = app.querySelector("#search")?.value ?? route.filter.text ?? "";
  const moreOpen = app.querySelector(".more")?.open;
  app.innerHTML = html`<button type="button" class="wk-skip" data-act="skip">К содержанию</button>${navigation(route)}<div class="sideshade" data-act="menu"></div><div class="page"><header class="top">
    <button type="button" class="ghost icon onlyphone" data-act="menu" aria-label="Меню">${icon("menu")}</button><h1>${title}</h1><span class="grow"></span>
    ${partsOf("topbar").map(part => part.view(shown))}
    <form class="search" data-form="search" role="search">${icon("search", 16)}<input id="search" type="search" placeholder="Найти слова или B-12" aria-label="Поиск" value="${route.page === "search" ? route.filter.text || "" : searchText}"></form>
    ${(route.page === "items" || PAGES[route.page].printed) ? html`<button type="button" class="ghost icon notphone" data-act="print" title="Напечатать или сохранить в PDF" aria-label="Печать">${icon("print")}</button>` : ""}
    ${isGuest() ? "" : html`<button type="button" class="primary create" data-act="new">${icon("plus", 16)} <span>Создать</span></button>`}</header>
    ${route.page === "items" ? html`<div class="tabs" role="tablist">${tabLine(views, route, shown.extra, name => routeHash({ ...route, view: name, filter: { ...route.filter, tab: "" } }))}</div>${TABS[route.view].isWhole ? "" : filterBar(route)}` : ""}
    <main>${partsOf("above").map(part => part.view(route))}<div id="content">${content}</div></main>
    ${state.selected.size ? bulkBar() : ""}
    <nav class="bottom" aria-label="Главное">${[["#/my", "mine", "Мои"], ["#/projects", "all", "Проекты"], ["new", "plus", "Создать"], ["#/inbox", "inbox", "Входящие"], ["menu", "menu", "Ещё"]].filter(([target]) => target !== "new" || !isGuest()).map(([target, name, text]) =>
      target.startsWith("#") ? html`<a href="${target}" class="${base === target ? "on" : ""}">${icon(name, 22)}<span>${text}</span>${name === "inbox" && state.start.inbox ? html`<b class="badge hot">${state.start.inbox}</b>` : ""}</a>`
        : html`<button type="button" data-act="${target}">${icon(name, 22)}<span>${text}</span></button>`)}</nav></div>`.text;
  app.querySelector(".side").scrollTop = sideTop;
  putTyped(typed);
  putParts(opened);
  if (moreOpen) {
    app.querySelector(".more")?.setAttribute("open", "");
    loadSavedViews();
  }
  if (keep) {
    app.querySelector("main").scrollTop = keep.top;
    app.querySelector(".board")?.scrollTo(keep.board, 0);
  }
  const timeline = app.querySelector(".timeline");
  if (timeline) {
    timeline.scrollLeft = keep && keep.time !== null ? keep.time : Math.max(0, Number(timeline.dataset.today) - 160);
  }
  markHere();
  told("drawn", app, !keep);
  showPictures(app);
  document.title = `${state.start.inbox ? `(${state.start.inbox}) ` : ""}${title} · Трекер`;
}

function renderMain() {
  const { route, items, extra } = shown;
  shown.keepScroll = true;
  shown.usual = Object.entries(TABS).filter(([, tab]) => !tab.isHidden);
  takeColumns(route, extra);
  if (route.page === "items") {
    renderShell(TABS[route.view].view(items, { group: route.filter.group, sections: extra?.sections || [], project: route.project, type: route.filter.type, filter: route.filter }, extra));
    return;
  }
  renderShell(PAGES[route.page].view(extra, route));
  PAGES[route.page].ready?.(extra, app);
}

// Without signing in only what a page shows to outsiders is open, and nothing else of the tracker.
async function showOutside(route) {
  const page = PAGES[route.page];
  shown = { items: [], extra: await page.load(route), route };
  app.innerHTML = html`<main class="outside">${page.outside(shown.extra)}</main>`.text;
  page.ready?.(shown.extra, app);
}

function bulkBar() {
  return html`<div class="bulk"><b>Выбрано: ${state.selected.size}</b>
    <select data-bulk="status" aria-label="Статус">${[option("", "Статус…"), ...vocabulary().work_statuses.filter(name => name !== "duplicate").map(name => option(name, label(name)))]}</select>
    <select data-bulk="assignee" aria-label="Кому">${[option("", "Кому…"), option("-", "Никому"), ...peopleOptions("").slice(1)]}</select>
    <select data-bulk="priority" aria-label="Приоритет">${[option("", "Приоритет…"), ...vocabulary().priorities.map(name => option(name, PRIORITY_LABEL[name]))]}</select>
    ${partsOf("bulk").map(part => part.view())}
    ${state.start.has_work ? html`<button type="button" class="ghost" data-act="bulk-more">Ещё…</button>` : ""}<button type="button" class="ghost" data-act="bulk-target">К версии…</button><button type="button" class="ghost danger" data-act="bulk-trash">Удалить</button>
    <button type="button" class="ghost" data-act="bulk-clear">Снять выбор</button></div>`;
}

// ---------------------------------------------------------------- login
function renderLogin(message = "") {
  app.innerHTML = html`<div class="login"><h1>Трекер студии</h1><p>Напиши Мурке в личку <b>/tracker</b> (<a href="https://t.me/axis_claude_ai_bot" target="_blank" rel="noopener">@axis_claude_ai_bot</a>).
    Она пришлёт код на 10 минут.</p><form data-form="login" class="stack"><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="9" required placeholder="Код из 8 цифр" aria-label="Код">
    <button class="primary">Войти</button><p class="bad" role="alert">${message}</p></form>${moreWays()}<p><a href="../">Назад в Team</a></p></div>`.text;
  app.querySelector("input").focus();
  bindWays();
}

async function login(form) {
  try {
    await loginWithCode(form.elements.code.value);
  } catch (error) {
    renderLogin(error.message);
  }
}

// ---------------------------------------------------------------- actions
async function change(code, changes) {
  await attempt(() => api("set", { code, changes }));
  refresh();
}

async function bulk(changes) {
  const answer = await attempt(() => api("bulk", { codes: [...state.selected].slice(0, 100), changes }));
  if (answer) {
    state.selected.clear();
    toast(answer.failed.length ? `Изменено ${answer.changed.length}. Не вышло: ${answer.failed.map(entry => `${entry.code} (${entry.error})`).join("; ")}`
      : `Изменено: ${answer.changed.length}`, { bad: answer.failed.length > 0 });
    refresh();
  }
}

const ACTIONS = {
  // Whoever goes by the keyboard does not walk the whole menu on every page.
  skip: () => (app.querySelector(".tabs a.on") || app.querySelector("#content :is(a[href], button, input, select, textarea)"))?.focus(),
  ...gathered("actions"),
  menu: () => document.body.classList.toggle("menuopen"),
  retry: () => show(base),
  new(dataset) {
    const route = parseRoute(base);
    openNewItem({ ...(route.project ? { project: route.project } : {}), ...(route.filter.type ? { type: route.filter.type } : {}), ...(dataset.due ? { type: "task", due_date: dataset.due } : {}) });
  },
  "filter-clear": () => goFilter(Object.fromEntries(Object.keys(parseRoute(base).filter).map(name => [name, ""]))),
  async "view-save"() {
    const values = await ask({ title: "Сохранить фильтр", fields: [{ name: "title", title: "Название", required: true }, { name: "shared", title: "Виден всем", type: "flag" }] });
    if (values) {
      await api("view_save", { title: values.title, shared: values.shared, filter: { hash: base } });
      loadSavedViews();
    }
  },
  "bulk-clear"() {
    state.selected.clear();
    renderMain();
  },
  async "bulk-target"() {
    const values = await ask({ title: "Сделать к версии", fields: [{ name: "target", title: "Версия", required: true }] });
    if (values) {
      await bulk({ target: values.target });
    }
  },
  async "bulk-trash"() {
    for (const code of state.selected) {
      await attempt(() => api("trash", { code }));
    }
    toast(`В корзине: ${state.selected.size}`);
    state.selected.clear();
    refresh();
  },
  print: () => window.print(),
};

const FORMS = {
  ...gathered("forms"),
  login,
  search(form) {
    const text = form.querySelector("input").value.trim();
    if (/^[BDITPbditp]-\d+(\.\d+)?$/.test(text)) {
      location.hash = `#/item/${text.toUpperCase()}`;
    } else if (text) {
      location.hash = `#/search?text=${encodeURIComponent(text)}`;
    }
  },
};

async function loadSavedViews() {
  const place = document.getElementById("savedViews");
  const answer = await api("views").catch(() => null);
  if (place && answer) {
    place.innerHTML = answer.views.map(view => html`<a class="chipbutton" href="${view.filter.hash?.startsWith("#/") ? view.filter.hash : "#/my"}">${view.title}</a>`.text).join("");
  }
}

app.addEventListener("click", event => {
  const chip = event.target.closest("[data-filter]");
  const actor = event.target.closest("[data-act]");
  const notice = event.target.closest("[data-notice]");
  if (chip) {
    goFilter({ [chip.dataset.filter]: chip.dataset.value });
  } else if (actor) {
    attempt(async () => ACTIONS[actor.dataset.act](actor.dataset, shown));
  } else if (notice) {
    api("inbox_seen", { ids: [Number(notice.dataset.notice)] }).then(refresh).catch(() => {});
  } else if (event.target.closest(".side a")) {
    document.body.classList.remove("menuopen");
  } else {
    told("click", event, shown);
  }
});

app.addEventListener("keydown", event => told("keydown", event, shown));

app.addEventListener("input", event => told("input", event, shown));

app.addEventListener("toggle", event => {
  if (event.target.matches(".more[open]")) {
    loadSavedViews();
  }
}, true);

app.addEventListener("change", event => {
  const { target } = event;
  const { dataset } = target;
  if (pickChange(target)) {
    return;
  }
  if (dataset.goto) {
    location.hash = `${dataset.goto}${encodeURIComponent(target.value)}`;
  } else if (dataset.filterSelect === "special") {
    goFilter({ no_due: target.value === "no_due" ? "1" : "", waiting: target.value === "waiting" ? "1" : "" });
  } else if (dataset.filterSelect || dataset.filterInput) {
    goFilter({ [dataset.filterSelect || dataset.filterInput]: target.value });
  } else if (dataset.bulk && target.value) {
    bulk({ [dataset.bulk]: target.value === "-" ? "" : target.value });
  } else {
    told("change", target, shown);
  }
});

app.addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target;
  if (form.dataset.quick !== undefined) {
    quickCreate(form);
  } else {
    attempt(async () => {
      form.dataset.sent = "";
      try {
        await FORMS[form.dataset.form](form, shown);
      } catch (error) {
        delete form.dataset.sent;
        throw error;
      }
    });
  }
});

async function quickCreate(form) {
  const title = form.elements.title.value.trim();
  if (!title) {
    return;
  }
  const route = parseRoute(base);
  const { field, value } = form.dataset;
  const type = field === "type" ? value : route.filter.type || "task";
  if (!route.project && type !== "idea") {
    openNewItem({ type, title });
    return;
  }
  const extra = ["type", "none"].includes(field) || !value ? {} : field.startsWith("own.") ? { custom: { [field.slice(4)]: value === "true" || value } } : { [field]: field === "section" ? Number(value) : value };
  const answer = await attempt(() => api("add", { type, title, ...(route.project ? { project: route.project } : {}), ...extra }));
  if (answer) {
    form.elements.title.value = "";
    if (answer.similar.length) {
      toast(`${answer.item.code} создана. Похоже на ${answer.similar[0].code}: ${answer.similar[0].title}`, { action: "Сравнить", onAction: () => {
        location.hash = `#/item/${answer.item.code}`;
      } });
    }
    const selector = `[data-quick][data-field="${CSS.escape(field)}"][data-value="${CSS.escape(value)}"] input`;
    await loadStart();
    await show(base, { quiet: true });
    app.querySelector(selector)?.focus();
  }
}

// ---------------------------------------------------------------- drag: a mouse drags at once, a finger after a short hold, so scrolling stays free
const HOLD_MS = 350;

app.addEventListener("pointerdown", event => {
  const source = event.target.closest("[data-drag]");
  if (!source || event.button !== 0 || !canEdit() || event.target.closest("input, select, button")) {
    return;
  }
  const current = { source, code: source.dataset.drag, x: event.clientX, y: event.clientY, started: false, ready: event.pointerType === "mouse", ghost: null, zone: null, pointer: event.pointerId };
  dragging = current;
  if (!current.ready) {
    current.timer = setTimeout(() => {
      current.ready = true;
      source.classList.add("held");
      navigator.vibrate?.(15);
    }, HOLD_MS);
  }
});

function startDrag(event) {
  dragging.started = true;
  const ghost = dragging.source.cloneNode(true);
  ghost.classList.add("ghostcopy");
  ghost.style.width = `${dragging.source.offsetWidth}px`;
  document.body.append(ghost);
  dragging.ghost = ghost;
  dragging.source.classList.add("moving");
  document.body.classList.add("dragging");
  event.preventDefault();
}

window.addEventListener("pointermove", event => {
  if (!dragging || event.pointerId !== dragging.pointer) {
    return;
  }
  const distance = Math.hypot(event.clientX - dragging.x, event.clientY - dragging.y);
  if (!dragging.ready && distance > 8) {
    endDrag();
    return;
  }
  if (!dragging.started && dragging.ready && distance > 6) {
    startDrag(event);
  }
  if (dragging?.started) {
    dragging.ghost.style.transform = `translate(${event.clientX - 20}px, ${event.clientY - 16}px)`;
    dragging.zone?.classList.remove("over");
    dragging.zone = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-drop-field]") || null;
    dragging.zone?.classList.add("over");
    markPlace(event, dragging);
    const board = app.querySelector(".board");
    if (board) {
      const edge = 60;
      board.scrollLeft += event.clientX > innerWidth - edge ? 14 : event.clientX < edge ? -14 : 0;
    }
  }
}, { passive: false });

window.addEventListener("touchmove", event => {
  if (dragging?.ready && dragging.source && event.cancelable) {
    event.preventDefault();
  }
}, { passive: false });

function endDrag() {
  if (!dragging) {
    return null;
  }
  const finished = dragging;
  dragging = null;
  clearTimeout(finished.timer);
  finished.ghost?.remove();
  finished.source.classList.remove("moving", "held");
  finished.zone?.classList.remove("over");
  document.body.classList.remove("dragging");
  return finished;
}

window.addEventListener("pointercancel", endDrag);

window.addEventListener("pointerup", event => {
  const finished = endDrag();
  if (!finished?.started) {
    return;
  }
  // The click that may follow the drop must not open the card; a later click must.
  const swallow = click => {
    click.preventDefault();
    click.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 50);
  const { zone, code } = finished;
  if (dropPlace(finished, shown, refresh)) {
    return;
  }
  if (!zone) {
    return;
  }
  const field = zone.dataset.dropField;
  const value = zone.dataset.dropValue;
  const item = shown.items.find(entry => entry.code === code);
  if (item && field?.startsWith("own.")) {
    change(code, { custom: { ...(item.custom || {}), [field.slice(4)]: value === "true" || value } });
    return;
  }
  if (!item || String(item[field] || "") === value) {
    return;
  }
  item[field] = field === "section" ? Number(value) || null : value;
  renderMain();
  if (field === "my_place") {
    const { of: person } = shown.route.filter;
    attempt(() => person ? api("my_place_for", { person, code, place: value }) : api("my_place", { code, place: value })).then(refresh);
  } else if (field === "status" && isClosed(value)) {
    attempt(() => api("close", { code, status: value })).then(refresh);
  } else {
    change(code, { [field]: field === "section" ? Number(value) || null : value });
  }
  event.preventDefault();
});

app.addEventListener("dragstart", event => event.preventDefault());

app.addEventListener("contextmenu", event => {
  if (dragging && event.pointerType !== "mouse") {
    event.preventDefault();
  }
});

// ---------------------------------------------------------------- keys, news, start

const KEYS = gathered("keys");
document.addEventListener("keydown", event => {
  const typing = event.target.matches("input, textarea, select, [contenteditable]");
  if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
    if (typing) {
      event.target.blur();
    } else if (openCode()) {
      window.dispatchEvent(new CustomEvent("tracker:close-card"));
    }
  } else if (!typing && !event.ctrlKey && !event.metaKey && !event.altKey && state.start && !document.querySelector("dialog[open]")) {
    if (event.code === "KeyN") {
      event.preventDefault();
      ACTIONS.new({});
    } else if (event.code === "Slash") {
      event.preventDefault();
      app.querySelector("#search").focus();
    } else if (KEYS[event.code]) {
      event.preventDefault();
      attempt(async () => KEYS[event.code](shown));
    }
  }
});

window.addEventListener("tracker:changed", refresh);

window.addEventListener("tracker:render", renderMain);

window.addEventListener("tracker:refresh", () => {
  refresh();
  if (openCode()) {
    openCard(openCode(), { quiet: true });
  }
});

window.addEventListener("tracker:close-card", () => {
  closeCard();
  history.replaceState(null, "", base);
});

window.addEventListener("hashchange", onRoute);

// A button that is drawn anew between the press and the release never hears the click: news wait for the hand.
let isPressing = false;
window.addEventListener("pointerdown", () => { isPressing = true; }, true);
["pointerup", "pointercancel"].forEach(name => window.addEventListener(name, () => setTimeout(() => { isPressing = false; }, 60), true));

async function handIsUp() {
  const end = Date.now() + 2000;
  while (isPressing && Date.now() < end) {
    await new Promise(resolve => setTimeout(resolve, 30));
  }
}

function pageIsBusy() {
  return isPressing || dragging?.started || told("isBusy") || state.selected.size > 0 || (app.contains(document.activeElement) && document.activeElement.matches("input, textarea, select"))
    || document.querySelector("dialog[open]");
}

let waitingNews = false;

// `fromRoom`: the live room said that something changed; without the room the page asks every 20 seconds.
async function poll(fromRoom = false) {
  if (document.hidden || !state.start) {
    return;
  }
  const news = await api("changes", { since: state.start.seq }).catch(() => null);
  if (!news) {
    return;
  }
  const { page, view } = parseRoute(base);
  const isWhole = page !== "items" || TABS[view].isWhole;
  if (news.items.length || news.removed?.length || news.inbox !== state.start.inbox || (fromRoom === true && isWhole)) {
    waitingNews = true;
  }
  state.start.seq = news.seq;
  if (waitingNews && !pageIsBusy()) {
    waitingNews = false;
    await loadStart().catch(() => {});
    await show(base, { quiet: true, isNews: true });
    if (openCode() && !isBusy()) {
      await openCard(openCode(), { quiet: true });
    }
  }
}

async function begin() {
  await loadStart();
  state.ownMenu = OWN_MENU;
  document.body.classList.toggle("guest", isGuest());
  base = location.hash.startsWith("#/item/") || !location.hash ? "#/my" : location.hash;
  shown = { items: [], extra: null };
  await onRoute();
  told("begin", () => poll(true));
}

watchKeys(() => shown);
watchTable(() => shown);
window.trackerPoll = poll;
window.trackerForm = form => FORMS[form.dataset.form](form, shown);

setInterval(() => poll(), POLL_MS);

document.addEventListener("visibilitychange", () => poll(true));

(async () => {
  try {
    await loadConfig();
    if (await openWayIn(app, { entered: begin, showLogin: renderLogin })) {
      return;
    }
    if (!token.get()) {
      const route = parseRoute(location.hash);
      const problem = PAGES[route.page]?.outside ? await showOutside(route).then(() => null, error => error.message) : "";
      if (problem !== null) {
        renderLogin(problem);
      }
      return;
    }
    await begin();
  } catch (error) {
    app.innerHTML = html`<div class="login"><h1>Трекер не открылся</h1><p>${error.message}</p><p><button type="button" class="primary" onclick="location.reload()">Повторить</button>
      ${error.status === 403 ? html`<button type="button" class="ghost" data-act="logout">Войти иначе</button>` : ""}</p></div>`.text;
  }
})();
