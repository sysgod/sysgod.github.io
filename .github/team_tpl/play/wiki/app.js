// The wiki page: routes, folder tree, reader with ticks and live tables, editing, comments. Service: Tools/Wiki (spec WK-01).
import { call, forgetAll, loadAddress, newRequestKey, readToken, recall, remember } from "./api.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { chooseText, openConflict, openHistory, openMove, openNewPage, openSearch, problemText } from "./dialogs.js";
import { createEditor, createRawEditor } from "./editor.js";
import { inlineTokens, outlineOf, parseBlocks, setTick } from "./markdown.js";
import { pageAddress, renderBlock, renderTokens } from "./render.js";
import { createTable } from "./tableview.js";

const CHUNK_BLOCKS = 300;
const DRAFT_DELAY_MS = 400;
const CHECK_EVERY_MS = 60000;
const VISITED_LIMIT = 12;
const IMAGE_SIDE = 1280;
const IMAGE_QUALITY = 0.86;
const RAW_FROM_BYTES = 300000;
const DRAFT = "wiki_draft:";
const app = document.getElementById("app");
const state = { config: {}, me: null, folders: [], rootPages: [], treeVersion: "", folderPages: new Map(),
  expanded: new Set(readList("wiki_expanded")), favourites: [],
  status: null, page: null, blocks: [], outline: [], editor: null, isRaw: false, offlineSince: 0, showResolved: false, editNext: "",
    routeNumber: 0 };
const parts = {};

function readList(name) {
  try {
    return JSON.parse(localStorage.getItem(name)) || [];
  } catch {
    return [];
  }
}

const folderOf = path => path.split("/").slice(0, -1).join("/");
const folderTitle = path => state.folders.find(folder => folder.path === path)?.name || path || "Корень студии";
const isPhone = () => matchMedia("(max-width: 900px)").matches;
const go = address => {
  location.hash = address;
};
const nextFrame = () => new Promise(resolve => setTimeout(resolve));

async function copyText(text, words) {
  try {
    await navigator.clipboard.writeText(text);
    toast(words);
  } catch {
    const field = make("textarea", { class: "raw small", "aria-label": "Скопируйте" });
    field.value = text;
    openDialog("Скопируйте вручную", make("div", { class: "dialog-body" }, field));
    field.select();
  }
}

// Fresh data when there is a connection, the last seen copy with its time when there is none.
async function load(operation, given = {}, cacheName = "") {
  try {
    const answer = await call(operation, given);
    setOffline(0);
    if (cacheName) {
      remember(cacheName, answer);
    }
    return answer;
  } catch (error) {
    const kept = error.isOffline && cacheName ? recall(cacheName) : null;
    if (!kept) {
      throw error;
    }
    setOffline(kept.time);
    return kept.data;
  }
}

function setOffline(time) {
  state.offlineSince = time;
  if (parts.offline) {
    parts.offline.hidden = !time;
    parts.offline.querySelector("span").textContent = `Нет связи. Показана копия от ${timeText(time)}, править пока нельзя.`;
  }
  document.body.classList.toggle("is-offline", !!time);
}

// ---------------- screens without the wiki ----------------
function showGate(title, text, ...actions) {
  document.title = "Вики студии";
  app.className = "gate";
  app.replaceChildren(make("div", { class: "gate-card" }, make("h1", { text: title }), make("p", { text }),
    make("div", { class: "actions" }, actions)));
}

const loginLink = () => make("a", { class: "primary", href: state.config.tracker || "../tracker/", text: "Войти через трекер" });

function handleAccess(error) {
  if (error.status === 401) {
    forgetAll();
    showGate("Нужно войти", "Вход для вики общий с трекером. Войдите там и вернитесь сюда.", loginLink());
    return true;
  }
  if (error.status === 403 && !state.me) {
    forgetAll();
    showGate("Нет доступа", "Документы студии открыты только команде. Если вы в команде, попросите владельца поправить вашу роль в трекере.", loginLink());
    return true;
  }
  return false;
}

// ---------------- frame ----------------
function drawShell() {
  app.className = "shell";
  parts.favourites = make("div", { class: "favourites" });
  parts.tree = make("nav", { class: "tree", "aria-label": "Папки" });
  parts.status = make("div", { class: "side-status" });
  parts.side = make("aside", { class: "side", id: "side" },
    make("div", { class: "side-head" }, make("a", { href: "#/", class: "brand", text: "Вики студии" }),
      iconButton("close", "Закрыть меню", closeSide, { class: "only-phone" })),
    button("Найти", () => startSearch(), { class: "side-search", icon: "search", data: { role: "search" } }),
    button("Новая страница", () => startNewPage(), { class: "side-new", icon: "plus", data: { role: "new" } }),
    parts.favourites, make("h3", { text: "Папки" }), parts.tree,
    make("nav", { class: "side-links" }, make("a", { href: "#/trash" }, icon("trash"), make("span", { text: "Корзина" })),
      make("a", { href: state.config.tracker || "../tracker/" }, icon("check"), make("span", { text: "Трекер" })),
      state.config.boards ? make("a", { href: state.config.boards }, icon("table"), make("span", { text: "Доски" })) : null), parts.status);
  parts.crumbs = make("nav", { class: "crumbs", "aria-label": "Где эта страница" });
  parts.actions = make("div", { class: "top-actions" });
  parts.offline = make("div", { class: "banner", hidden: true, role: "status" }, make("span"),
    button("Проверить связь", () => openRoute(), { class: "quiet small" }));
  parts.view = make("div", { class: "view" });
  parts.shade = make("div", { class: "shade", onclick: closeSide });
  app.replaceChildren(parts.side, parts.shade, make("main", {}, make("header", { class: "top" },
    iconButton("menu", "Открыть меню", openSide, { class: "only-phone", data: { role: "menu" } }), parts.crumbs,
    iconButton("search", "Найти", () => startSearch(), { class: "only-phone" }), parts.actions), parts.offline, parts.view));
}

function openSide() {
  app.classList.add("is-side-open");
  parts.side.querySelector("button, a").focus();
}

function closeSide() {
  app.classList.remove("is-side-open");
}

function drawCrumbs(folder, last = "") {
  const steps = folder ? folder.split("/").map((_, index, all) => all.slice(0, index + 1).join("/")) : [];
  parts.crumbs.replaceChildren(...steps.flatMap(path => [make("a",
    { href: `#/folder/${encodeURIComponent(path)}`, text: folderTitle(path) }), make("i", { text: "/" })]),
    make("span", { text: last }));
}

// ---------------- side: favourites, tree, status ----------------
async function loadSide() {
  const [tree, favourites, status] = await Promise.all([load("tree", {}, "tree"), load("favourites", {}, "favourites"),
    load("status", {}, "status")]);
  if (tree.version !== state.treeVersion) {
    state.folderPages.clear();
  }
  Object.assign(state, { folders: tree.folders, rootPages: tree.pages, treeVersion: tree.version, favourites: favourites.pages, status });
  drawSide();
  noteTitles([...tree.pages, ...favourites.pages]);
  await openFolders();
}

function noteTitles(pages) {
  const known = new Map((recall("titles")?.data || []).map(page => [page.path, page]));
  pages.forEach(page => known.set(page.path, { path: page.path, title: page.title }));
  remember("titles", [...known.values()].slice(-2000));
}

function pageLinkRow(page, level = 0) {
  const link = make("a", { href: pageAddress(page.path), class: `tree-page ${state.page?.path === page.path ? "is-active" : ""}`,
    title: page.path }, icon("page"), make("span", { text: page.title }));
  link.style.paddingInlineStart = `${8 + level * 14}px`;
  return link;
}

function drawFolder(folder, level) {
  const isOpen = state.expanded.has(folder.path);
  const row = make("button", { type: "button", class: "tree-folder", "aria-expanded": String(isOpen), title: folder.path,
    data: { folder: folder.path }, onclick: () => toggleFolder(folder.path) },
    icon("chevron"), make("span", { text: folder.name }), make("small", { text: folder.total }));
  row.style.paddingInlineStart = `${4 + level * 14}px`;
  if (!isOpen) {
    return [row];
  }
  const pages = state.folderPages.get(folder.path);
  return [row, ...state.folders.filter(entry => folderOf(entry.path) === folder.path).flatMap(entry => drawFolder(entry, level + 1)),
    ...(pages ? pages.map(page => pageLinkRow(page, level + 1)) : [make("p", { class: "soft tree-wait", text: "Загружаю…" })])];
}

function drawSide() {
  const scroll = parts.side.scrollTop;
  parts.favourites.replaceChildren(...(state.favourites.length
    ? [make("h3", { text: "Избранное" }), ...state.favourites.map(page => pageLinkRow(page))] : []));
  parts.tree.replaceChildren(...state.folders.filter(folder => !folder.path.includes("/")).flatMap(folder => drawFolder(folder, 0)),
    ...state.rootPages.map(page => pageLinkRow(page)));
  const { status } = state;
  parts.status.replaceChildren(...(status ? [
    status.conflicts ? make("a", { href: "#/conflicts", class: "is-alert" }, icon("warning"),
      make("span", { text: `Разошлись с файлом: ${status.conflicts}` })) : null,
    make("p", { text: status.sync ? `Сверка с файлами: ${timeText(status.sync.at)}` : "Сверки с файлами ещё не было" }),
    status.pending ? make("p", { text: `Ждут записи на ПК: ${status.pending}` }) : null,
  ].filter(Boolean) : []));
  parts.side.scrollTop = scroll;
}

async function fetchFolder(path) {
  if (!state.folderPages.has(path)) {
    const answer = await load("tree", { folder: path }, `folder:${path}`);
    state.folderPages.set(path, answer.pages);
    noteTitles(answer.pages);
  }
  return state.folderPages.get(path);
}

function rememberExpanded() {
  localStorage.setItem("wiki_expanded", JSON.stringify([...state.expanded]));
}

async function toggleFolder(path) {
  if (state.expanded.has(path)) {
    state.expanded.delete(path);
  } else {
    state.expanded.add(path);
  }
  rememberExpanded();
  drawSide();
  parts.tree.querySelector(`[data-folder="${CSS.escape(path)}"]`)?.focus();
  await openFolders();
}

async function openFolders() {
  try {
    const waiting = [...state.expanded].filter(path => !state.folderPages.has(path) && state.folders.some(folder => folder.path === path));
    if (waiting.length) {
      await Promise.all(waiting.map(fetchFolder));
      drawSide();
    }
  } catch (error) {
    toast(problemText(error));
  }
}

async function revealInTree(path) {
  const steps = folderOf(path).split("/").filter(Boolean);
  steps.forEach((_, index) => state.expanded.add(steps.slice(0, index + 1).join("/")));
  rememberExpanded();
  drawSide();
  await openFolders();
  const row = parts.tree.querySelector(".is-active");
  if (row && !isPhone()) {
    const area = parts.side.getBoundingClientRect();
    const place = row.getBoundingClientRect();
    if (place.top < area.top || place.bottom > area.bottom) {
      parts.side.scrollTop += place.top - area.top - area.height / 2;
    }
  }
}

function startSearch(options = {}) {
  closeSide();
  const folder = state.page ? folderOf(state.page.path) : "";
  openSearch({ folder, folderTitle: folderTitle(folder), recent: readList("wiki_visited"), ...options });
}

function startNewPage(folder = state.page ? folderOf(state.page.path) : state.folder || "StudioDocs") {
  closeSide();
  openNewPage({ folder, folders: state.folders, onDone: page => {
    state.editNext = page.path;
    loadSide().catch(() => {});
    go(pageAddress(page.path));
  } });
}

// ---------------- routes ----------------
function readRoute() {
  const hash = location.hash.replace(/^#\/?/, "");
  const page = hash.match(/^page\/(.*?\.md)(?:\/(.*))?$/i);
  if (page) {
    return { name: "page", path: decodeURIComponent(page[1]), anchor: decodeURIComponent(page[2] || "") };
  }
  const [name, value = ""] = hash.split(/\/(.*)/s);
  return { name: name || "home", value: decodeURIComponent(value) };
}

// isReload is false only for a click on a link: then a heading of the open page is just a scroll.
async function openRoute(isReload = true) {
  const route = readRoute();
  const number = ++state.routeNumber;
  leaveEditor();
  closeSide();
  const isSamePage = route.name === "page" && state.page?.path === route.path;
  if (isSamePage && !isReload) {
    if (route.anchor) {
      scrollToAnchor(route.anchor);
    } else {
      scrollTo(0, 0);
    }
    return;
  }
  if (!isSamePage) {
    state.page = null;
    parts.actions.replaceChildren();
    parts.view.replaceChildren(make("div", { class: "skeleton", "aria-label": "Загружаю" }, make("i"), make("i"), make("i"), make("i")));
  }
  state.folder = route.name === "folder" ? route.value : "";
  const work = { page: () => openPage(route, number), folder: () => openFolder(route.value, number), trash: () => openTrash(number),
    conflicts: () => openConflicts(number) }[route.name] || (() => openHome(number));
  try {
    await work();
  } catch (error) {
    if (number === state.routeNumber && !handleAccess(error)) {
      showProblem(error, route);
    }
  }
}

const isCurrent = number => number === state.routeNumber;

function showProblem(error, route) {
  const isMissing = error.status === 404;
  drawCrumbs("", isMissing ? "Страницы нет" : "Не открылось");
  parts.view.replaceChildren(make("div", { class: "empty-state" },
    make("h1", { text: isMissing ? "Такой страницы нет" : error.isOffline ? "Нет связи" : "Не получилось открыть" }),
    make("p", { text: isMissing ? `Её могли перенести или убрать в корзину: ${route.path || ""}` : problemText(error) }),
    make("div", { class: "actions" }, isMissing ? button("Найти", () => startSearch(), { class: "primary" })
      : button("Повторить", openRoute, { class: "primary" }),
      isMissing ? make("a", { class: "quiet", href: "#/trash", text: "Корзина" }) : null)));
}

const pageCard = page => make("a", { class: "page-card", href: pageAddress(page.path) }, make("b", { text: page.title }),
  make("small", { text: [folderOf(page.path).split("/").filter(Boolean).slice(-2).map(part => part.replace(/_/g, " ")).join(" / "),
    page.author, timeText(page.updated)].filter(Boolean).join(" · ") }));

async function openHome(number) {
  const recent = await load("recent", { limit: 20 }, "recent");
  if (!isCurrent(number)) {
    return;
  }
  document.title = "Вики студии";
  drawCrumbs("", "Начало");
  drawSide();
  const visited = readList("wiki_visited");
  const section = (title, pages) => (pages.length ? make("section", {}, make("h2", { text: title }),
    make("div", { class: "cards" }, pages.map(pageCard))) : null);
  parts.view.replaceChildren(make("div", { class: "home" }, make("h1", { text: "Документы студии" }),
    button("Найти в документах", () => startSearch(), { class: "home-search", icon: "search" }),
    ...[section("Избранное", state.favourites), section("Вы открывали", visited.slice(0, 6)),
      section("Последние изменения", recent.pages)].filter(Boolean)));
}

async function openFolder(path, number) {
  const pages = await fetchFolder(path);
  if (!isCurrent(number)) {
    return;
  }
  document.title = folderTitle(path);
  drawCrumbs(folderOf(path), folderTitle(path));
  parts.actions.replaceChildren(button("Новая страница", () => startNewPage(path), { class: "quiet", icon: "plus" }));
  const folders = state.folders.filter(folder => folderOf(folder.path) === path);
  parts.view.replaceChildren(make("div", { class: "home" }, make("h1", { text: folderTitle(path) }),
    button(path, () => copyText(path, "Путь папки скопирован"), { class: "path-copy", icon: "copy" }),
    folders.length ? make("div", { class: "cards" }, folders.map(folder =>
      make("a", { class: "page-card is-folder", href: `#/folder/${encodeURIComponent(folder.path)}` }, icon("folder"),
      make("b", { text: folder.name }), make("small", { text: `страниц: ${folder.total}` })))) : null,
    pages.length ? make("div", { class: "cards" }, pages.map(pageCard)) : folders.length ? null
      : make("p", { class: "soft", text: "В этой папке пока нет страниц." })));
}

async function openTrash(number) {
  const { pages } = await call("trash_list", { limit: 100 });
  if (!isCurrent(number)) {
    return;
  }
  document.title = "Корзина";
  drawCrumbs("", "Корзина");
  const restore = page => async () => {
    try {
      const answer = await call("restore", { path: page.path });
      toast("Страница вернулась", { label: "Открыть", run: () => go(pageAddress(answer.path)) });
      await loadSide();
      openRoute();
    } catch (error) {
      toast(problemText(error));
    }
  };
  parts.view.replaceChildren(make("div", { class: "home" }, make("h1", { text: "Корзина" }),
    make("p", { class: "soft", text: "Файлы не стираются: на ПК они лежат в папке корзины, отсюда их можно вернуть." }),
    pages.length ? make("div", { class: "rows" }, pages.map(page =>
      make("div", { class: "list-row" }, make("div", {}, make("b", { text: page.title }),
      make("small", { text: `${page.path} · ${page.by || ""} ${timeText(page.trashed)}` })),
        button("Вернуть", restore(page), { class: "quiet", icon: "undo" })))) : make("p", { class: "soft", text: "Корзина пуста." })));
}

async function openConflicts(number) {
  const { conflicts } = await call("conflicts");
  if (!isCurrent(number)) {
    return;
  }
  document.title = "Разошлись с файлом";
  drawCrumbs("", "Разошлись с файлом");
  const done = () => {
    loadSide().catch(() => {});
    openRoute();
  };
  parts.view.replaceChildren(make("div", { class: "home" }, make("h1", { text: "Разошлись с файлом" }),
    make("p", { class: "soft", text: "Страницу правили и на сайте, и на ПК. Оба текста целы, нужно выбрать верный." }),
    conflicts.length ? make("div", { class: "rows" }, conflicts.map(entry =>
      make("div", { class: "list-row" }, make("div", {}, make("b", { text: entry.title }),
        make("small", { text: `${entry.path} · ${timeText(entry.updated)}` })),
      button("Сравнить", () => openConflict(entry.id, done), { class: "primary" }))))
        : make("p", { class: "soft", text: "Всё совпадает." })));
}

// ---------------- a page: reading ----------------
async function openPage(route, number) {
  const page = await load("open", { path: route.path }, `page:${route.path}`);
  if (!isCurrent(number)) {
    return;
  }
  const isFirst = state.page?.path !== page.path;
  const scroll = scrollY;
  state.page = page;
  noteVisit(page);
  await drawPage();
  if (!isCurrent(number)) {
    return;
  }
  if (route.anchor && isFirst) {
    scrollToAnchor(route.anchor);
  } else {
    scrollTo(0, isFirst ? 0 : scroll);
  }
  revealInTree(page.path);
  if (state.editNext === page.path) {
    state.editNext = "";
    startEditing();
  }
}

function noteVisit(page) {
  const visited = readList("wiki_visited").filter(entry => entry.path !== page.path);
  localStorage.setItem("wiki_visited", JSON.stringify([{ path: page.path, title: page.title, updated: page.updated, author: page.author },
    ...visited].slice(0, VISITED_LIMIT)));
}

const canChange = () => state.page.can_edit && !state.offlineSince;

function drawActions() {
  const { page } = state;
  const star = iconButton("star", page.favourite ? "Убрать из избранного" : "В избранное", toggleFavourite,
    { class: page.favourite ? "is-on" : "", data: { role: "star" } });
  const more = iconButton("more", "Ещё", () => openMenu(more, [
    { label: "Содержание", icon: "menu", run: showOutline },
    { label: "Скопировать путь", icon: "copy", run: () => copyText(page.path, "Путь скопирован") },
    { label: "Скопировать ссылку", icon: "link", run: () => copyText(location.href, "Ссылка скопирована") },
    { label: "История", icon: "clock", run: () => openHistory(page, canChange(), () => openRoute()) },
    { label: "Новая страница рядом", icon: "plus", run: () => startNewPage() },
    page.can_edit ? { label: "Переименовать или перенести", icon: "move", run: () => openMove(page, answer => {
      loadSide().catch(() => {});
      go(pageAddress(answer.path));
    }) } : null,
    page.can_edit ? { label: "В корзину", icon: "trash", danger: true, run: trashPage } : null,
  ], { label: "Действия со страницей" }), { data: { role: "more" } });
  parts.actions.replaceChildren(star, page.can_edit ? button("Править", () => startEditing(),
    { class: "primary edit-button", icon: "edit", "aria-label": "Править", disabled: !!state.offlineSince, data: { role: "edit" } })
    : make("span", { class: "locked", title: "Правила студии меняет только владелец", text: "Только чтение" }), more);
}

async function toggleFavourite() {
  const { page } = state;
  page.favourite = !page.favourite;
  drawActions();
  try {
    await call("favourite", { path: page.path, on: page.favourite });
    state.favourites = (await call("favourites")).pages;
    drawSide();
  } catch (error) {
    page.favourite = !page.favourite;
    drawActions();
    toast(problemText(error));
  }
}

async function trashPage() {
  const { path } = state.page;
  try {
    await call("trash", { path });
    toast("Страница в корзине", { label: "Вернуть", run: async () => {
      await call("restore", { path }).catch(error => toast(problemText(error)));
      loadSide().catch(() => {});
      go(pageAddress(path));
    } });
    localStorage.setItem("wiki_visited", JSON.stringify(readList("wiki_visited").filter(entry => entry.path !== path)));
    await loadSide();
    go("#/");
  } catch (error) {
    toast(problemText(error));
  }
}

function drawMeta() {
  const { page } = state;
  return make("div", { class: "meta" },
    button(page.path, () => copyText(page.path, "Путь скопирован"),
      { class: "path-copy", icon: "copy", title: "Скопировать путь для агента", data: { role: "copy-path" } }),
    button(`${page.author}, ${timeText(page.updated)} · версия ${page.rev}`, () => openHistory(page, canChange(), () => openRoute()),
      { class: "path-copy", icon: "clock", data: { role: "history" } }),
    page.pending ? make("span", { class: "chip", title: "Правка с сайта попадёт в файл при следующей синхронизации",
      text: "ждёт записи на ПК" }) : null);
}

function renderContext(isLive) {
  const { page } = state;
  return {
    path: page.path, links: { ...page.links }, images: page.images,
      anchors: new Map(state.outline.map(entry => [entry.line, entry.anchor])),
    onCopy: text => copyText(text, "Код скопирован"),
    onTick: isLive && canChange() ? tickBox : null,
    headingTools: (block, anchor) => {
      const heading = state.outline.find(entry => entry.line === block.line)?.text || "";
      const count = page.comments.filter(comment => !comment.resolved && heading && comment.heading === heading).length;
      return make("span", { class: `heading-tools ${count ? "has-comments" : ""}`, data: { line: block.line } },
        iconButton("link", "Ссылка на раздел", () => copyText(`${location.href.split("#")[0]}${pageAddress(page.path, anchor)}`,
          "Ссылка на раздел скопирована")),
        make("button", { type: "button", class: "icon-button", "aria-label": `Обсудить раздел «${heading}»`,
          onclick: () => writeComment({ heading }) }, icon("comment"), count ? make("small", { text: count }) : null));
    },
    renderTable: null,
  };
}

async function drawPage() {
  const { page } = state;
  document.title = page.title;
  state.blocks = parseBlocks(page.text);
  state.outline = outlineOf(page.text, state.blocks);
  drawCrumbs(folderOf(page.path), page.title);
  drawActions();
  const context = renderContext(true);
  let tableNumber = 0;
  context.renderTable = block => {
    const key = block.name || String(++tableNumber);
    return createTable(block, { path: page.path, key, context, canEdit: block.kind === "database" && canChange(), onChange: next => {
      block.raw = next;
      saveQuietly();
    } });
  };
  const body = make("article", { class: "doc" });
  const banners = make("div", { class: "page-banners" });
  if (page.conflict) {
    banners.append(make("div", { class: "banner is-alert" },
      make("span", { text: "Эту страницу правили и на сайте, и на ПК. Оба текста целы." }),
      button("Сравнить", () => openConflict(page.conflict.id, () => {
        loadSide().catch(() => {});
        openRoute();
      }), { class: "quiet small" })));
  }
  const draft = readDraft(page.path);
  if (draft && draft.text !== page.text) {
    banners.append(make("div", { class: "banner" }, make("span", { text: `Есть несохранённый черновик от ${timeText(draft.time)}` }),
      button("Продолжить", () => startEditing(draft), { class: "quiet small", data: { role: "draft" } }), button("Удалить", () => {
        localStorage.removeItem(DRAFT + page.path);
        drawPage();
      }, { class: "quiet small" })));
  }
  parts.outline = make("nav", { class: "outline", "aria-label": "Содержание" }, drawOutline());
  parts.foot = make("div", { class: "page-foot" });
  parts.view.replaceChildren(make("div", { class: "page" }, make("div", { class: "page-main" }, banners, drawMeta(), body, parts.foot),
    parts.outline));
  const drawn = state.blocks;
  for (let start = 0; start < drawn.length; start += CHUNK_BLOCKS) {
    if (state.blocks !== drawn) {
      return;
    }
    body.append(...drawn.slice(start, start + CHUNK_BLOCKS).map(block => renderBlock(block, context)).filter(Boolean));
    if (start + CHUNK_BLOCKS < drawn.length) {
      await nextFrame();
    }
  }
  if (!body.children.length) {
    body.append(make("p", { class: "soft", text: "Страница пустая." }));
  }
  drawFoot();
  followScroll();
}

function drawOutline(onPick) {
  const top = Math.min(6, ...state.outline.map(entry => entry.level));
  const entries = state.outline.filter(entry => entry.level <= 3 && entry.text);
  return entries.length < 2 && !onPick ? [] : entries.map(entry => {
    const link = make("a", { href: pageAddress(state.page.path, entry.anchor), text: entry.text, data: { anchor: entry.anchor },
      onclick: event => {
      event.preventDefault();
      onPick?.();
      history.replaceState(null, "", pageAddress(state.page.path, entry.anchor));
      scrollToAnchor(entry.anchor);
    } });
    link.style.paddingInlineStart = `${8 + (entry.level - top) * 12}px`;
    return link;
  });
}

function showOutline() {
  const box = make("nav", { class: "dialog-body outline-list" });
  const opened = openDialog("Содержание", box);
  const links = drawOutline(() => opened.close());
  box.append(...(links.length ? links : [make("p", { class: "soft", text: "На странице нет заголовков." })]));
}

function scrollToAnchor(anchor) {
  const target = parts.view.querySelector(`[data-anchor="${CSS.escape(anchor)}"]`);
  if (target) {
    target.scrollIntoView({ block: "start" });
    target.classList.remove("is-found");
    requestAnimationFrame(() => target.classList.add("is-found"));
  } else {
    toast("Такого раздела на странице больше нет");
  }
}

let headingWatch = null;
function followScroll() {
  headingWatch?.disconnect();
  headingWatch = new IntersectionObserver(entries => {
    const seen = entries.filter(entry => entry.isIntersecting)[0];
    if (seen) {
      parts.outline.querySelectorAll("a").forEach(link => link.classList.toggle("is-active",
        link.dataset.anchor === seen.target.dataset.anchor));
    }
  }, { rootMargin: "-60px 0px -75% 0px" });
  parts.view.querySelectorAll("[data-anchor]").forEach(heading => headingWatch.observe(heading));
}

// ---------------- ticks and tables save themselves ----------------
function tickBox(block, box) {
  block.raw = setTick(block.raw, 1, box.checked) ?? block.raw;
  block.checked = box.checked;
  box.closest(".item").classList.toggle("is-done", box.checked);
  saveQuietly();
}

let isSaving = false;
let isSaveWanted = false;
async function saveQuietly() {
  if (isSaving) {
    isSaveWanted = true;
    return;
  }
  isSaving = true;
  const { page, blocks } = state;
  try {
    do {
      isSaveWanted = false;
      const text = blocks.map(block => block.raw).join("");
      const answer = await call("write", { path: page.path, base: page.rev, text });
      Object.assign(page, { rev: answer.rev, text, pending: answer.pending ?? page.pending, author: state.me.name, updated: Date.now() });
      if (answer.merged) {
        isSaving = false;
        await openRoute();
        return;
      }
    } while (isSaveWanted);
    remember(`page:${page.path}`, page);
    if (state.page === page && !state.editor) {
      parts.view.querySelector(".meta")?.replaceWith(drawMeta());
    }
  } catch (error) {
    toast(error.status === 409 ? "Эту строку только что изменил другой человек, показываю свежий текст"
      : `Не сохранилось: ${problemText(error)}`);
    if (state.page === page) {
      await (error.isOffline ? drawPage() : openRoute());
    }
  } finally {
    isSaving = false;
  }
}

// ---------------- editing ----------------
function readDraft(path) {
  try {
    return JSON.parse(localStorage.getItem(DRAFT + path));
  } catch {
    return null;
  }
}

let draftTimer = 0;
function keepDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(writeDraft, DRAFT_DELAY_MS);
}

function writeDraft() {
  clearTimeout(draftTimer);
  const { editor } = state;
  if (!editor) {
    return;
  }
  const text = editor.readText();
  if (text === editor.startText) {
    localStorage.removeItem(DRAFT + editor.path);
    return;
  }
  try {
    localStorage.setItem(DRAFT + editor.path, JSON.stringify({ base: editor.base, text, time: Date.now() }));
  } catch {
    toast("Черновик не помещается в память браузера. Сохраните страницу.");
  }
}

function leaveEditor() {
  if (state.editor) {
    writeDraft();
    if (readDraft(state.editor.path)) {
      toast("Черновик сохранён на этом устройстве");
    }
    state.editor = null;
    document.body.classList.remove("is-editing");
    if (state.page) {
      state.page = { ...state.page, path: "" };
    }
  }
}

const visibleLine = () => {
  const headings = [...parts.view.querySelectorAll("[data-anchor]")].filter(heading =>
    heading.getBoundingClientRect().top < innerHeight / 2);
  return scrollY < 100 ? 0 : state.outline.find(entry => entry.anchor === headings.pop()?.dataset.anchor)?.line || 0;
};

function startEditing(draft = null) {
  const { page } = state;
  const line = visibleLine();
  const text = draft ? draft.text : page.text;
  state.isRaw = text.length > RAW_FROM_BYTES;
  state.editor = { path: page.path, base: draft ? draft.base : page.rev, startText: page.text, saveKey: newRequestKey(),
    readText: () => text };
  document.body.classList.add("is-editing");
  headingWatch?.disconnect();
  drawEditor(text);
  if (line) {
    state.editor.focusLine(line);
  } else {
    scrollTo(0, 0);
  }
}

function drawEditor(text) {
  const { page, editor } = state;
  const context = renderContext(false);
  const options = { text, path: page.path, context, onChange: keepDraft, saveImage: file => saveImage(file, page),
    pickPage: () => new Promise(resolve => {
      let picked = null;
      openSearch({ recent: readList("wiki_visited"), onPick: result => {
        picked = result;
      } });
      document.querySelector("dialog[open]").addEventListener("close", () => resolve(picked));
    }) };
  Object.assign(editor, state.isRaw ? createRawEditor(options) : createEditor(options));
  const mode = button(state.isRaw ? "Блоки" : "Markdown", () => {
    editor.finish();
    const current = editor.readText();
    state.isRaw = !state.isRaw;
    drawEditor(current);
  }, { class: "quiet", data: { role: "raw" } });
  parts.actions.replaceChildren(mode, button("Отмена", cancelEditing, { class: "quiet", data: { role: "cancel" } }),
    button("Сохранить", saveEditor, { class: "primary", data: { role: "save" }, title: "Ctrl+S" }));
  parts.view.replaceChildren(make("div", { class: "page" }, make("div", { class: "page-main" }, editor.element)));
}

async function cancelEditing() {
  const { editor, page } = state;
  editor.finish();
  if (editor.readText() !== editor.startText && !(await confirmDialog("Бросить правки?", "Текст вернётся к последней сохранённой версии.",
    "Бросить", { danger: true }))) {
    return;
  }
  localStorage.removeItem(DRAFT + page.path);
  closeEditor();
  drawPage();
}

function closeEditor() {
  clearTimeout(draftTimer);
  state.editor = null;
  document.body.classList.remove("is-editing");
}

async function saveEditor() {
  const { editor, page } = state;
  if (!editor || editor.isBusy) {
    return;
  }
  editor.finish();
  const text = editor.readText();
  if (text === page.text) {
    localStorage.removeItem(DRAFT + page.path);
    closeEditor();
    drawPage();
    return;
  }
  editor.isBusy = true;
  const save = parts.actions.querySelector("[data-role=save]");
  save.disabled = true;
  writeDraft();
  try {
    let answer = null;
    try {
      answer = await call("write", { path: page.path, base: editor.base, text });
    } catch (error) {
      if (error.status !== 409) {
        throw error;
      }
      answer = await settleClash(page, text);
    }
    if (answer) {
      localStorage.removeItem(DRAFT + page.path);
      closeEditor();
      toast(answer.merged ? "Сохранено вместе с чужими правками" : "Сохранено");
      await openRoute();
      loadSide().catch(() => {});
    }
  } catch (error) {
    toast(error.isOffline ? "Нет связи. Черновик остался на этом устройстве, сохраните позже." : problemText(error));
  } finally {
    editor.isBusy = false;
    save.disabled = false;
  }
}

async function settleClash(page, text) {
  const fresh = await call("open", { path: page.path });
  const chosen = await chooseText("Страницу изменили, пока вы правили",
    `Появилась версия ${fresh.rev} (${fresh.author}), и правки попали в одни и те же строки. Выберите текст или соедините оба.`,
    { mine: { label: "ваш текст", text }, theirs: { label: `версия ${fresh.rev}`, text: fresh.text } },
      { mine: "Сохранить мой", theirs: "Оставить чужой" });
  if (!chosen) {
    return null;
  }
  return chosen.choice === "theirs" ? { merged: false } : call("write", { path: page.path, base: fresh.rev, text: chosen.text });
}

async function saveImage(file, page) {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("Этот файл не похож на картинку");
  });
  const scale = Math.min(1, IMAGE_SIDE / Math.max(picture.width, picture.height));
  const canvas = make("canvas", { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
  const small = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", IMAGE_QUALITY));
  const bytes = new Uint8Array(await small.arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 32768) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 32768));
  }
  const saved = await call("image_add", { path: page.path, type: small.type, data: btoa(binary), name: file.name || "image" });
  page.images[saved.path.toLowerCase()] = saved.id;
  return saved.markdown;
}

// ---------------- comments and links back ----------------
function drawFoot() {
  const { page } = state;
  const threads = page.comments.filter(comment => !comment.reply_to);
  const open = threads.filter(comment => !comment.resolved);
  const closed = threads.filter(comment => comment.resolved);
  const field = make("textarea", { rows: 2, placeholder: "Комментарий к странице", "aria-label": "Комментарий к странице" });
  parts.foot.replaceChildren(...[
    make("section", { class: "comments", id: "comments" }, make("h2",
      { text: open.length ? `Обсуждение: ${open.length}` : "Обсуждение" }), open.map(drawThread),
      make("form", { class: "comment-form", onsubmit: event => {
        event.preventDefault();
        sendComment({ text: field.value });
      } }, field, make("button", { type: "submit", class: "quiet", disabled: !!state.offlineSince, text: "Отправить" })),
      closed.length ? button(state.showResolved ? "Скрыть решённые" : `Решённые: ${closed.length}`, () => {
        state.showResolved = !state.showResolved;
        drawFoot();
      }, { class: "quiet small" }) : null, state.showResolved ? closed.map(drawThread) : []),
    page.backlinks.length ? make("section", { class: "backlinks" }, make("h2", { text: `Сюда ссылаются: ${page.backlinks.length}` }),
      page.backlinks.map(link => make("a", { href: pageAddress(link.path) }, icon("page"), make("span", { text: link.title }),
        make("small", { text: folderTitle(folderOf(link.path)) })))) : null,
  ].filter(Boolean));
}

// The discussion under the page and the numbers beside the headings.
function drawComments() {
  drawFoot();
  const { headingTools } = renderContext(false);
  parts.view.querySelectorAll(".heading-tools").forEach(tools => {
    const line = Number(tools.dataset.line);
    tools.replaceWith(headingTools({ line }, state.outline.find(entry => entry.line === line)?.anchor));
  });
}

function drawThread(comment) {
  const { page } = state;
  const replies = page.comments.filter(entry => entry.reply_to === comment.id);
  const words = entry => make("div", { class: "comment" }, make("header", {}, make("b", { text: entry.author }),
    make("small", { text: timeText(entry.created) })),
    make("p", {}, renderTokens(inlineTokens(entry.text), { path: page.path, links: {}, images: {} })),
    entry.person === state.me.person || state.me.role === "owner" ? button("Удалить", async () => {
      if (await confirmDialog("Удалить комментарий?", "Он пропадёт для всех.", "Удалить", { danger: true })) {
        changeComments("comment_delete", { id: entry.id });
      }
    }, { class: "quiet small" }) : null);
  const heading = state.outline.find(entry => entry.text === comment.heading);
  return make("div", { class: `thread ${comment.resolved ? "is-resolved" : ""}` },
    comment.heading ? button(comment.heading, () => (heading ? scrollToAnchor(heading.anchor)
      : toast("Этот раздел переименовали или убрали")), { class: "thread-place" }) : null,
    words(comment), replies.map(words), make("div", { class: "actions" },
      button("Ответить", () => writeComment({ replyTo: comment.id, title: `Ответ: ${comment.author}` }), { class: "quiet small" }),
      button(comment.resolved ? "Открыть снова" : "Решено", () =>
        changeComments("comment_resolve", { id: comment.id, resolved: !comment.resolved }),
          { class: "quiet small", icon: comment.resolved ? "undo" : "check" })));
}

async function changeComments(operation, given) {
  const { page } = state;
  try {
    await call(operation, given);
    page.comments = (await call("comments", { path: page.path })).comments;
    if (state.page === page && !state.editor) {
      drawComments();
    }
    return true;
  } catch (error) {
    toast(problemText(error));
    return false;
  }
}

async function sendComment({ text, heading, replyTo }) {
  if (!text.trim()) {
    toast("Напишите текст");
    return false;
  }
  return changeComments("comment", { path: state.page.path, text, ...(heading ? { heading } : {}),
    ...(replyTo ? { reply_to: replyTo } : {}) });
}

function writeComment({ heading = "", replyTo = null, title = heading ? `Раздел «${heading}»` : "Комментарий" }) {
  const field = make("textarea", { rows: 4, "aria-label": "Текст комментария" });
  const submit = make("button", { type: "submit", class: "primary", text: "Отправить" });
  const opened = openDialog(title, make("form", { class: "dialog-body", onsubmit: async event => {
    event.preventDefault();
    submit.disabled = true;
    if (await sendComment({ text: field.value, heading, replyTo })) {
      opened.close();
      toast("Комментарий добавлен", { label: "Показать", run: () => document.getElementById("comments").scrollIntoView() });
    }
    submit.disabled = false;
  } }, field, make("div", { class: "actions" }, submit)));
  field.focus();
}

// ---------------- staying fresh ----------------
async function checkFresh() {
  const { page } = state;
  if (document.hidden || !state.me || state.editor || isSaving || document.querySelector("dialog[open], .menu, .cell-input")) {
    return;
  }
  try {
    if (state.offlineSince) {
      await loadSide();
      if (!state.offlineSince) {
        openRoute();
      }
      return;
    }
    if (!page) {
      return;
    }
    const answer = await call("open", { path: page.path, known: page.rev });
    if (state.page !== page || state.editor) {
      return;
    }
    if (!answer.same) {
      await openRoute();
      toast(`${answer.author}: страница обновилась`);
    } else if (JSON.stringify(answer.comments) !== JSON.stringify(page.comments) && !parts.foot.contains(document.activeElement)) {
      page.comments = answer.comments;
      drawComments();
    }
  } catch {
    // the next check or the next click will tell about the lost connection
  }
}

async function start() {
  const address = await loadAddress();
  state.config = await fetch("config.json").then(answer => answer.json()).catch(() => ({}));
  if (!address) {
    showGate("Вики ещё не подключена", "Сервис документов не развёрнут: в config.json рядом со страницей нет его адреса.",
      make("a", { class: "quiet", href: state.config.tracker || "../tracker/", text: "Открыть трекер" }));
    return;
  }
  if (!readToken()) {
    handleAccess({ status: 401 });
    return;
  }
  try {
    state.me = await load("me", {}, "me");
    if (state.me.role === "tester") {
      state.me = null;
      handleAccess({ status: 403 });
      return;
    }
    drawShell();
    setOffline(state.offlineSince);
    await loadSide();
  } catch (error) {
    if (!handleAccess(error)) {
      showGate(error.isOffline ? "Нет связи" : "Вики не отвечает",
        error.isOffline ? "На этом устройстве ещё нет сохранённых страниц. Проверьте интернет." : problemText(error),
        button("Повторить", start, { class: "primary" }));
    }
    return;
  }
  await openRoute();
}

addEventListener("hashchange", () => state.me && openRoute(false));
addEventListener("visibilitychange", checkFresh);
addEventListener("online", checkFresh);
addEventListener("pagehide", writeDraft);
setInterval(checkFresh, CHECK_EVERY_MS);
addEventListener("keydown", event => {
  if (!state.me || document.querySelector("dialog[open]")) {
    return;
  }
  const isCommand = event.ctrlKey || event.metaKey;
  if (isCommand && event.code === "KeyK") {
    event.preventDefault();
    startSearch();
  } else if (isCommand && event.code === "KeyS" && state.editor) {
    event.preventDefault();
    saveEditor();
  } else if (event.key === "Escape" && app.classList.contains("is-side-open")) {
    closeSide();
  }
});
start();
