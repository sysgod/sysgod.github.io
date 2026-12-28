// The tracker page: login, routes, filters, drag and drop, news from the server.
import { debounce, html, icon, isoDate, toast } from "tracker/base";
import { api, attempt, canEdit, countOf, isClosed, label, loadConfig, loadItems, loadStart, projectTitle, showPictures, state, token, vocabulary } from "tracker/api";
import { PRIORITY_LABEL, TYPE_PLURAL, boardView, calendarView, codexView, empty, galleryView, groupOptions, helpView, inboxView, listView, myView, overviewView, reportView, rulesView,
  settingsView, timelineView, trashView, triageView } from "tracker/views";
import { bugFrom, gameLine } from "tracker/games";
import { closeCard, isBusy, openCard, openCode } from "tracker/card";
import { ask, askProject, askRule, openNewItem, option, parseCustomFields, peopleOptions } from "tracker/dialogs";

const app = document.getElementById("app");
const POLL_MS = 20000;
const VIEWS = { list: "Список", board: "Доска", calendar: "Календарь", timeline: "Сроки", gallery: "Картинки", overview: "Обзор" };
const PAGES = { my: "Мои", inbox: "Входящие", triage: "Разобрать", codex: "Графика", report: "Отчёт", trash: "Корзина", rules: "Правила и шаблоны", settings: "Настройки",
  help: "Как пользоваться", search: "Поиск", projects: "Проекты" };
let base = "#/my";
let shown = { items: [], extra: null };
let month = isoDate(new Date()).slice(0, 7);
let loadNumber = 0;
let dragging = null;

// ---------------------------------------------------------------- routes: #/my, #/project/RailEmpire/board?type=bug, #/item/B-12

function parseRoute(hash) {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const filter = Object.fromEntries(new URLSearchParams(query));
  if (parts[0] === "project" || parts[0] === "all") {
    const project = parts[0] === "project" ? parts[1] : "";
    const view = parts[parts[0] === "project" ? 2 : 1];
    return { page: "items", project, view: VIEWS[view] ? view : "list", filter };
  }
  return { page: PAGES[parts[0]] ? parts[0] : "my", project: "", view: "", filter };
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
  for (const name of ["type", "status", "priority", "assignee", "author", "version", "tag", "text", "sort", "subtype", "due_before"]) {
    if (filter[name]) {
      wanted[name] = filter[name];
    }
  }
  if (filter.reference) {
    wanted.reference = filter.reference === "1";
  }
  return wanted;
}

const PAGE_DATA = {
  my: () => api("my"),
  inbox: async () => (await api("inbox", { all: true })).notices,
  triage: async () => (await loadItems({ status: "triage", sort: "created" })).items,
  codex: async () => (await api("codex_queue")).items,
  report: ({ filter }) => api("report", { days: Number(filter.days) || 7, ...(filter.project ? { project: filter.project } : {}) }),
  trash: async () => ({ items: (await loadItems({ trashed: true })).items, projects: (await api("projects", { trashed: true })).projects }),
  rules: async () => ({ rules: (await api("rules")).rules, templates: (await api("templates")).templates }),
  search: async ({ filter }) => (await api("search", { text: filter.text || " ", limit: 200 })).items,
  projects: () => loadProjects(),
  settings: async () => null,
  help: async () => null,
};

// The tools are a help, not the tracker itself: when their snapshots do not come, the rest of the page still opens.
async function loadOverview(key) {
  const noFacts = canEdit() ? api("game", { key }).catch(error => ({ facts: [], problem: error.message })) : { facts: [] };
  const [project, { facts, problem }] = await Promise.all([api("project", { key }), noFacts]);
  return { ...project, facts, facts_problem: problem };
}

async function loadProjects() {
  const [{ projects }, { games }] = await Promise.all([api("projects", { status: "all" }),
    canEdit() ? api("games").catch(() => ({ games: [] })) : { games: [] }]);
  return projects.map(project => ({ ...project, numbers: games.filter(entry => entry.project === project.key) }));
}

async function show(hash, { quiet = false } = {}) {
  base = hash;
  const route = parseRoute(hash);
  loadNumber += 1;
  const number = loadNumber;
  if (!quiet) {
    shown = { items: [], extra: null, route };
    renderShell(html`<p class="loading">Загружаю…</p>`);
  }
  const data = await attempt(async () => {
    if (route.page !== "items") {
      return { items: [], extra: await PAGE_DATA[route.page](route) };
    }
    if (route.view === "overview") {
      return { items: [], extra: await loadOverview(route.project) };
    }
    const [loaded, project] = await Promise.all([loadItems(serverFilter(route)),
      route.project ? api("project", { key: route.project }) : Promise.resolve(null)]);
    return { ...loaded, extra: project };
  });
  if (number !== loadNumber) {
    return;
  }
  if (!data) {
    if (!quiet) {
      renderShell(html`<div class="empty"><h2>Не загрузилось</h2><p>Проверь интернет и попробуй ещё раз.</p><button type="button" class="primary" data-act="retry">Повторить</button></div>`);
    }
    return;
  }
  shown = { ...data, route };
  renderMain();
}

const refresh = debounce(async () => {
  await loadStart().catch(() => {});
  await show(base, { quiet: true });
}, 60);

// ---------------------------------------------------------------- shell

function navigation(route) {
  const link = (hash, name, title, count = 0, hot = false) => html`<a href="${hash}" class="${base.split("?")[0] === hash ? "on" : ""}">${icon(name)}<span>${title}</span>
    ${count ? html`<b class="badge ${hot ? "hot" : ""}">${count}</b>` : ""}</a>`;
  const projects = state.start.projects.filter(project => project.status === "active")
    .map(project => ({ ...project, open: countOf(row => row.project === project.key && row.type !== "idea"), blockers: countOf(row => row.project === project.key, "blockers") }))
    .sort((left, right) => (right.open > 0) - (left.open > 0) || left.title.localeCompare(right.title, "ru"));
  return html`<nav class="side" aria-label="Разделы"><div class="sidehead"><a class="team" href="../">Team</a><b>Трекер</b><span class="grow"></span>
      <button type="button" class="ghost icon onlyphone" data-act="menu" aria-label="Закрыть меню">${icon("close")}</button></div>
    ${link("#/my", "mine", "Мои")}${link("#/inbox", "inbox", "Входящие", state.start.inbox, true)}
    ${link("#/triage", "triage", "Разобрать", countOf(() => true, "triage"))}${link("#/all/list", "all", "Все записи")}
    <a href="#/all/gallery?type=idea" class="${base.startsWith("#/all/gallery") ? "on" : ""}">${icon("idea")}<span>Идеи и референсы</span></a>
    ${link("#/codex", "art", "Графика")}${link("#/report", "report", "Отчёт")}
    <div class="sidetitle"><a href="#/projects">Проекты</a>${canEdit() ? html`<button type="button" class="ghost icon" data-act="project-new" title="Новый проект" aria-label="Новый проект">${icon("plus", 16)}</button>` : ""}</div>
    ${projects.map(project => html`<a class="project ${route.project === project.key ? "on" : ""}" href="#/project/${encodeURIComponent(project.key)}/list">
      <i style="background:${/^#[0-9a-f]{6}$/i.test(project.color) ? project.color : "var(--line-strong)"}"></i><span>${project.title}</span>
      ${project.open ? html`<b class="badge ${project.blockers ? "hot" : ""}">${project.open}</b>` : ""}</a>`)}
    <div class="sidetitle"></div>${link("#/rules", "rules", "Правила и шаблоны")}${link("#/trash", "trash", "Корзина")}${link("#/settings", "settings", "Настройки")}
    ${link("#/help", "help", "Как пользоваться")}
    ${state.config.wiki ? html`<a href="${state.config.wiki}">${icon("overview")}<span>Документы</span></a>` : ""}${state.config.boards ? html`<a href="${state.config.boards}">${icon("board")}<span>Доски</span></a>` : ""}</nav>`;
}

function filterBar({ filter, view, project }) {
  const types = vocabulary().types;
  const chip = (name, value, title) => html`<button type="button" class="chipbutton ${(filter[name] || "") === value ? "on" : ""}" data-filter="${name}" data-value="${value}">${title}</button>`;
  const more = ["priority", "assignee", "version", "tag", "due_before"].filter(name => filter[name]).length;
  return html`<div class="filters">${chip("type", "", "Всё")}${Object.entries(types).map(([type, name]) => chip("type", type, TYPE_PLURAL[type] || name))}
    <select data-filter-select="status" aria-label="Статус">${[option("", "Открытые", filter.status), option("closed", "Закрытые", filter.status), option("all", "Все статусы", filter.status),
      ...vocabulary().work_statuses.map(name => option(name, label(name), filter.status))]}</select>
    ${["list", "board"].includes(view) ? html`<select data-filter-select="group" aria-label="Группировать">${groupOptions(view, filter.group || "status")}</select>` : ""}
    <details class="more"><summary>Фильтры${more ? ` · ${more}` : ""}</summary><div class="moregrid">
      <label>Кому<select data-filter-select="assignee">${[option("", "Всем", filter.assignee), option("me", "Мне", filter.assignee), option("none", "Никому", filter.assignee),
        ...peopleOptions(filter.assignee).slice(1)]}</select></label>
      <label>Приоритет<select data-filter-select="priority">${[option("", "Любой", filter.priority), ...vocabulary().priorities.map(name => option(name, PRIORITY_LABEL[name], filter.priority))]}</select></label>
      <label>Версия<input data-filter-input="version" value="${filter.version || ""}" placeholder="1.0.7"></label>
      <label>Метка<input data-filter-input="tag" value="${filter.tag || ""}" placeholder="релиз"></label>
      <label>Срок до<input type="date" data-filter-input="due_before" value="${filter.due_before || ""}"></label>
      <label>Порядок<select data-filter-select="sort">${[["", "Свежие сверху"], ["priority", "По приоритету"], ["due", "По сроку"], ["created", "Новые сверху"]].map(([key, name]) =>
        option(key, name, filter.sort))}</select></label>
      ${filter.type === "idea" ? html`<label>Референсы<select data-filter-select="reference">${[["", "Все идеи"], ["1", "Только референсы"], ["0", "Без референсов"]].map(([key, name]) => option(key, name, filter.reference))}</select></label>` : ""}
      <button type="button" class="ghost" data-act="filter-clear">Сбросить</button><button type="button" class="ghost" data-act="view-save">Сохранить фильтр</button>
      <span id="savedViews"></span></div></details>
    <span class="muted total">${shown.total > shown.items.length ? `показано ${shown.items.length} из ${shown.total}` : shown.items.length || ""}</span></div>`;
}

function renderShell(content) {
  const route = parseRoute(base);
  const title = route.page === "items" ? route.project ? projectTitle(route.project) : route.filter.type === "idea" ? "Идеи и референсы" : "Все записи" : PAGES[route.page];
  const views = Object.entries(VIEWS).filter(([name]) => name !== "overview" || route.project);
  const oldMain = app.querySelector("main");
  const oldContent = app.querySelector("#content");
  const keep = shown.keepScroll && oldMain ? { top: oldMain.scrollTop, left: oldContent?.scrollLeft || 0, side: app.querySelector(".side")?.scrollTop || 0,
    board: app.querySelector(".board")?.scrollLeft || 0, time: app.querySelector(".timeline")?.scrollLeft ?? null } : null;
  const sideTop = app.querySelector(".side")?.scrollTop || 0;
  const searchText = app.querySelector("#search")?.value ?? route.filter.text ?? "";
  const moreOpen = app.querySelector(".more")?.open;
  app.innerHTML = html`${navigation(route)}<div class="sideshade" data-act="menu"></div><div class="page"><header class="top">
    <button type="button" class="ghost icon onlyphone" data-act="menu" aria-label="Меню">${icon("menu")}</button><h1>${title}</h1><span class="grow"></span>
    <form class="search" data-form="search" role="search">${icon("search", 16)}<input id="search" type="search" placeholder="Найти слова или B-12" aria-label="Поиск" value="${route.page === "search" ? route.filter.text || "" : searchText}"></form>
    <button type="button" class="primary create" data-act="new">${icon("plus", 16)} <span>Создать</span></button></header>
    ${route.page === "items" ? html`<div class="tabs" role="tablist">${views.map(([name, text]) => html`<a role="tab" aria-selected="${name === route.view}" class="${name === route.view ? "on" : ""}"
      href="${routeHash({ ...route, view: name })}">${icon(name, 16)} ${text}</a>`)}</div>${route.view === "overview" ? "" : filterBar(route)}` : ""}
    <main><div id="content">${content}</div></main>
    ${state.selected.size ? bulkBar() : ""}
    <nav class="bottom" aria-label="Главное">${[["#/my", "mine", "Мои"], ["#/projects", "all", "Проекты"], ["new", "plus", "Создать"], ["#/inbox", "inbox", "Входящие"], ["menu", "menu", "Ещё"]].map(([target, name, text]) =>
      target.startsWith("#") ? html`<a href="${target}" class="${base === target ? "on" : ""}">${icon(name, 22)}<span>${text}</span>${name === "inbox" && state.start.inbox ? html`<b class="badge hot">${state.start.inbox}</b>` : ""}</a>`
        : html`<button type="button" data-act="${target}">${icon(name, 22)}<span>${text}</span></button>`)}</nav></div>`.text;
  app.querySelector(".side").scrollTop = sideTop;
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
  showPictures(app);
  document.title = `${state.start.inbox ? `(${state.start.inbox}) ` : ""}${title} · Трекер`;
}

function bulkBar() {
  return html`<div class="bulk"><b>Выбрано: ${state.selected.size}</b>
    <select data-bulk="status" aria-label="Статус">${[option("", "Статус…"), ...vocabulary().work_statuses.filter(name => name !== "duplicate").map(name => option(name, label(name)))]}</select>
    <select data-bulk="assignee" aria-label="Кому">${[option("", "Кому…"), option("-", "Никому"), ...peopleOptions("").slice(1)]}</select>
    <select data-bulk="priority" aria-label="Приоритет">${[option("", "Приоритет…"), ...vocabulary().priorities.map(name => option(name, PRIORITY_LABEL[name]))]}</select>
    <button type="button" class="ghost" data-act="bulk-target">К версии…</button><button type="button" class="ghost danger" data-act="bulk-trash">Удалить</button>
    <button type="button" class="ghost" data-act="bulk-clear">Снять выбор</button></div>`;
}

function projectsPage(projects) {
  return html`<div class="projectgrid">${projects.map(project => html`<a class="panelbox projecttile" href="#/project/${encodeURIComponent(project.key)}/overview">
    <h3>${project.title}${project.status === "archived" ? " (архив)" : ""}</h3><p class="muted">баги ${project.open.bug || 0} · правки ${project.open.change || 0} · задачи ${project.open.task || 0}</p>
    ${gameLine(project.numbers || [])}
    ${project.open.blockers ? html`<p class="late">Блокеры: ${project.open.blockers}</p>` : ""}</a>`)}</div>`;
}

function renderMain() {
  const { route, items, extra } = shown;
  const options = { group: route.filter.group, sections: extra?.sections || [], project: route.project, type: route.filter.type };
  const views = { list: () => listView(items, options), board: () => boardView(items, options), calendar: () => calendarView(items, month), timeline: () => timelineView(items),
    gallery: () => galleryView(items), overview: () => overviewView(extra) };
  const pages = {
    items: () => views[route.view](), my: () => myView(extra), inbox: () => inboxView(extra), triage: () => triageView(extra), codex: () => codexView(extra),
    report: () => reportView(extra, route.filter.project), trash: () => trashView(extra.items, extra.projects), rules: () => rulesView(extra.rules, extra.templates),
    settings: () => settingsView(state.start.me, state.start.people), help: helpView, projects: () => projectsPage(extra),
    search: () => extra.length ? listView(extra, { group: "status", sections: [], project: "" }) : empty("Ничего не нашлось", "Попробуй одно слово или часть слова."),
  };
  shown.keepScroll = true;
  renderShell(pages[route.page]());
}

// ---------------------------------------------------------------- login

function renderLogin(message = "") {
  app.innerHTML = html`<div class="login"><h1>Трекер студии</h1><p>Напиши Мурке в личку <b>/tracker</b> (<a href="https://t.me/axis_claude_ai_bot" target="_blank" rel="noopener">@axis_claude_ai_bot</a>).
    Она пришлёт код на 10 минут.</p><form data-form="login" class="stack"><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="9" required placeholder="Код из 8 цифр" aria-label="Код">
    <button class="primary">Войти</button><p class="bad" role="alert">${message}</p></form><p><a href="../">Назад в Team</a></p></div>`.text;
  app.querySelector("input").focus();
}

async function login(form) {
  try {
    const answer = await api("login", { code: form.elements.code.value });
    token.set(answer.token);
    await begin();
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

async function saveProject(project) {
  const values = await askProject(project);
  if (!values) {
    return;
  }
  const { copy_of: copyOf, custom_fields: customText, ...fields } = values;
  const body = { ...fields, custom_fields: parseCustomFields(customText) };
  if (project) {
    await api("project_set", { key: project.key, ...body });
  } else {
    const answer = await api("project_add", { ...body, ...(copyOf ? { copy_of: copyOf } : {}) });
    location.hash = `#/project/${encodeURIComponent(answer.project.key)}/overview`;
  }
  refresh();
}

const ACTIONS = {
  menu: () => document.body.classList.toggle("menuopen"),
  retry: () => show(base),
  new(dataset) {
    const route = parseRoute(base);
    openNewItem({ ...(route.project ? { project: route.project } : {}), ...(route.filter.type ? { type: route.filter.type } : {}), ...(dataset.due ? { type: "task", due_date: dataset.due } : {}) });
  },
  month({ step }) {
    const date = step === "0" ? new Date() : new Date(`${month}-15T00:00:00`);
    date.setMonth(date.getMonth() + Number(step));
    month = isoDate(date).slice(0, 7);
    renderMain();
  },
  "filter-clear": () => goFilter({ priority: "", assignee: "", version: "", tag: "", due_before: "", sort: "", reference: "", status: "", type: "" }),
  async "view-save"() {
    const values = await ask({ title: "Сохранить фильтр", fields: [{ name: "title", title: "Название", required: true }, { name: "shared", title: "Виден всем", type: "flag" }] });
    if (values) {
      await api("view_save", { title: values.title, shared: values.shared, filter: { hash: base } });
      loadSavedViews();
    }
  },
  async "seen-all"() {
    await api("inbox_seen");
    refresh();
  },
  async "triage-take"({ code }) {
    await change(code, { status: "planned" });
  },
  async "triage-drop"({ code }) {
    await change(code, { status: "rejected" });
  },
  async restore({ code }) {
    await api("restore", { code });
    refresh();
  },
  async purge({ code }) {
    const sure = await ask({ title: `Удалить ${code} навсегда?`, text: "Запись, комментарии и файлы исчезнут. Вернуть будет нельзя.", button: "Удалить навсегда", danger: true });
    if (sure) {
      await api("purge", { code, sure: true });
      refresh();
    }
  },
  "fact-bug": dataset => openNewItem({ type: "bug", project: shown.route.project, steps: "", ...bugFrom(shown.extra.facts, dataset) }),
  "project-new": () => saveProject(null),
  async "project-edit"() {
    const { project } = shown.extra;
    await saveProject(project);
  },
  async "project-restore"({ key }) {
    await api("project_restore", { key });
    refresh();
  },
  async "project-trash"() {
    const { project } = shown.extra;
    const sure = await ask({ title: `Удалить проект «${project.title}»?`, text: "Проект и его записи уйдут в корзину, их можно вернуть. Папка игры на диске не меняется.",
      button: "Удалить в корзину", danger: true });
    if (sure) {
      await api("project_trash", { key: project.key });
      location.hash = "#/projects";
      refresh();
    }
  },
  async "section-remove"({ id }) {
    await api("section_set", { key: shown.route.project, id: Number(id), remove: true });
    refresh();
  },
  async "rule-new"() {
    const rule = await askRule();
    if (rule) {
      await api("rule_save", rule);
      refresh();
    }
  },
  async "rule-toggle"({ id }) {
    const rule = shown.extra.rules.find(entry => entry.id === Number(id));
    await api("rule_save", { id: rule.id, title: rule.title, project: rule.project, event: rule.event, condition: rule.condition, action: rule.action, enabled: !rule.enabled });
    refresh();
  },
  async "rule-remove"({ id }) {
    await api("rule_remove", { id: Number(id) });
    refresh();
  },
  "template-use"({ id }) {
    openNewItem(shown.extra.templates.find(entry => entry.id === Number(id)).content);
  },
  async "template-remove"({ id }) {
    await api("template_remove", { id: Number(id) });
    refresh();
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
  logout() {
    token.clear();
    location.reload();
  },
  async "logout-all"() {
    await api("logout_everywhere");
    token.clear();
    location.reload();
  },
};

const FORMS = {
  login,
  search(form) {
    const text = form.querySelector("input").value.trim();
    if (/^[BDITPbditp]-\d+(\.\d+)?$/.test(text)) {
      location.hash = `#/item/${text.toUpperCase()}`;
    } else if (text) {
      location.hash = `#/search?text=${encodeURIComponent(text)}`;
    }
  },
  async "project-update"(form) {
    await api("project_update", { key: shown.route.project, health: form.elements.health.value, text: form.elements.text.value });
    refresh();
  },
  async version(form) {
    await api("version_set", { project: shown.route.project, name: form.elements.name.value, status: "in_work" });
    refresh();
  },
  async section(form) {
    await api("section_set", { key: shown.route.project, title: form.elements.title.value, ...(form.dataset.id ? { id: Number(form.dataset.id) } : {}) });
    refresh();
  },
  async "agent-key"(form) {
    const { key } = await api("agent_key", { label: form.elements.label.value });
    document.getElementById("agentKey").innerHTML = html`<pre>TRACKER_URL=${state.config.api}\nTRACKER_KEY=${key}</pre><p class="muted">Скопируй эти две строки в Tools/Tracker/.env. Второй раз ключ не покажется.</p>`.text;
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
    attempt(async () => ACTIONS[actor.dataset.act](actor.dataset));
  } else if (notice) {
    api("inbox_seen", { ids: [Number(notice.dataset.notice)] }).then(refresh).catch(() => {});
  } else if (event.target.closest(".side a")) {
    document.body.classList.remove("menuopen");
  }
});

app.addEventListener("toggle", event => {
  if (event.target.matches(".more[open]")) {
    loadSavedViews();
  }
}, true);

app.addEventListener("change", event => {
  const { target } = event;
  const { dataset } = target;
  if (dataset.pick) {
    state.selected[target.checked ? "add" : "delete"](dataset.pick);
    renderMain();
  } else if (dataset.filterSelect || dataset.filterInput) {
    goFilter({ [dataset.filterSelect || dataset.filterInput]: target.value });
  } else if (dataset.bulk && target.value) {
    bulk({ [dataset.bulk]: target.value === "-" ? "" : target.value });
  } else if (dataset.version) {
    attempt(() => api("version_set", { project: shown.route.project, name: dataset.version, status: target.value })).then(refresh);
  } else if (dataset.personRole) {
    attempt(() => api("person_set", { person: dataset.personRole, role: target.value })).then(refresh);
  } else if (dataset.personActive) {
    attempt(() => api("person_set", { person: dataset.personActive, active: target.checked })).then(refresh);
  }
});

app.addEventListener("submit", event => {
  event.preventDefault();
  const form = event.target;
  if (form.dataset.quick !== undefined) {
    quickCreate(form);
  } else {
    attempt(async () => FORMS[form.dataset.form](form));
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
  const extra = field === "type" || !value ? {} : { [field]: field === "section" ? Number(value) : value };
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
  if (!zone) {
    return;
  }
  const field = zone.dataset.dropField;
  const value = zone.dataset.dropValue;
  const item = shown.items.find(entry => entry.code === code);
  if (!item || String(item[field] || "") === value) {
    return;
  }
  item[field] = field === "section" ? Number(value) || null : value;
  renderMain();
  if (field === "status" && isClosed(value)) {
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
    }
  }
});

window.addEventListener("tracker:changed", refresh);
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

function pageIsBusy() {
  return dragging?.started || state.selected.size > 0 || (app.contains(document.activeElement) && document.activeElement.matches("input, textarea, select"))
    || document.querySelector("dialog[open]");
}

let waitingNews = false;

async function poll() {
  if (document.hidden || !state.start) {
    return;
  }
  const news = await api("changes", { since: state.start.seq }).catch(() => null);
  if (!news) {
    return;
  }
  if (news.items.length || news.removed?.length) {
    waitingNews = true;
  }
  state.start.seq = news.seq;
  if (waitingNews && !pageIsBusy()) {
    waitingNews = false;
    await loadStart().catch(() => {});
    await show(base, { quiet: true });
    if (openCode() && !isBusy()) {
      await openCard(openCode(), { quiet: true });
    }
  }
}

async function begin() {
  await loadStart();
  base = location.hash.startsWith("#/item/") || !location.hash ? "#/my" : location.hash;
  shown = { items: [], extra: null };
  await onRoute();
}

window.trackerPoll = poll;
setInterval(poll, POLL_MS);
document.addEventListener("visibilitychange", poll);

(async () => {
  try {
    await loadConfig();
    if (!token.get()) {
      renderLogin();
      return;
    }
    await begin();
  } catch (error) {
    app.innerHTML = html`<div class="login"><h1>Трекер не открылся</h1><p>${error.message}</p><p><button type="button" class="primary" onclick="location.reload()">Повторить</button></p></div>`.text;
  }
})();
