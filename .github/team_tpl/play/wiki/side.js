// The side panel: search, new page, inbox, favourites, the tree of folders and pages (a page may hold pages), what the file sync says.
import { button, icon, iconButton, make, openMenu, timeText, toast } from "./dom.js";
import { openMove, openSearch } from "./dialogs.js";
import { pageAddress } from "./render.js";
import { call } from "./api.js";
import { actions, copyText, fileOf, folderOf, folderTitle, go, isPhone, load, nestOf, noteTitles, parts, problemText, readList,
  state } from "./state.js";
import { shareDialog } from "./share.js";

const app = document.getElementById("app");
const INDENT = 14;
const SIDE_CLOSED = "wiki_side_closed";

export function openSide() {
  app.classList.add("is-side-open");
  parts.side.querySelector("button, a").focus();
}
export const closeSide = () => app.classList.remove("is-side-open");
export function toggleSide() {
  if (isPhone()) {
    app.classList.toggle("is-side-open");
    return;
  }
  const isClosed = app.classList.toggle("is-side-closed");
  localStorage.setItem(SIDE_CLOSED, isClosed ? "1" : "");
}

export function drawShell() {
  app.className = `shell ${localStorage.getItem(SIDE_CLOSED) ? "is-side-closed" : ""}`;
  parts.favourites = make("div", { class: "favourites" });
  parts.tree = make("nav", { class: "tree", "aria-label": "Папки" });
  parts.status = make("div", { class: "side-status" });
  parts.unread = make("b", { class: "unread", hidden: true });
  const { tracker = "../tracker/", boards } = state.config;
  parts.side = make("aside", { class: "side", id: "side" },
    make("div", { class: "side-head" }, make("a", { href: "#/", class: "brand", text: "Вики студии" }),
      iconButton("sidebar", "Спрятать боковую панель", toggleSide, { class: "only-desktop" }),
      iconButton("close", "Закрыть меню", closeSide, { class: "only-phone" })),
    button("Найти", () => startSearch(), { class: "side-search", icon: "search", data: { role: "search" } }),
    button("Новая страница", () => actions.newPage(), { class: "side-new", icon: "plus", data: { role: "new" } }),
    make("nav", { class: "side-links" }, make("a", { href: "#/", data: { role: "home" } }, icon("home"), make("span", { text: "Начало" })),
      make("a", { href: "#/inbox", data: { role: "inbox" } }, icon("bell"), make("span", { text: "Входящие" }), parts.unread)),
    parts.favourites, make("h3", { text: "Папки" }), parts.tree,
    make("nav", { class: "side-links" }, make("a", { href: "#/templates" }, icon("star"), make("span", { text: "Шаблоны" })),
      make("a", { href: "#/trash" }, icon("trash"), make("span", { text: "Корзина" })),
      make("a", { href: tracker }, icon("check"), make("span", { text: "Трекер" })),
      boards ? make("a", { href: boards }, icon("board"), make("span", { text: "Доски" })) : null), parts.status);
  parts.crumbs = make("nav", { class: "crumbs", "aria-label": "Где эта страница" });
  parts.actions = make("div", { class: "top-actions" });
  parts.offline = make("div", { class: "banner", hidden: true, role: "status" }, make("span"),
    button("Проверить связь", () => actions.checkFresh(), { class: "quiet small" }));
  parts.view = make("div", { class: "view" });
  parts.shade = make("div", { class: "shade", onclick: closeSide });
  app.replaceChildren(parts.side, parts.shade, make("main", {}, make("header", { class: "top" },
    iconButton("menu", "Открыть меню", isPhoneMenu, { class: "side-open", data: { role: "menu" } }), parts.crumbs,
    iconButton("search", "Найти", () => startSearch(), { class: "only-phone" }), parts.actions), parts.offline, parts.view));
}
const isPhoneMenu = () => (isPhone() ? openSide() : toggleSide());

export function drawCrumbs(folder, last = "") {
  const steps = folder ? folder.split("/").map((_, index, all) => all.slice(0, index + 1).join("/")) : [];
  parts.crumbs.replaceChildren(...steps.flatMap(path => {
    const parent = pageOfFolder(path);
    return [make("a", { href: parent ? pageAddress(parent.path) : `#/folder/${encodeURIComponent(path)}`,
      text: parent ? parent.title : folderTitle(path) }),
      make("i", { text: "/" })];
  }), make("span", { text: last }));
}

export function startSearch(options = {}) {
  closeSide();
  const folder = state.page ? folderOf(state.page.path) : "";
  openSearch({ folder, folderTitle: folderTitle(folder), recent: readList("wiki_visited"), ...options });
}

// ---------------- what the tree knows ----------------
const pagesOf = path => (path ? state.folderPages.get(path) : state.rootPages);
// The page "Экономика.md" is the parent of the pages in the folder "Экономика": one line in the tree instead of two.
const pageOfFolder = path => (pagesOf(folderOf(path)) || []).find(page => nestOf(page.path).toLowerCase() === path.toLowerCase());
const folderOfPage = page => state.folders.find(folder => folder.path.toLowerCase() === nestOf(page.path).toLowerCase());

export async function loadSide() {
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

// The open page got another name or icon: its lines on the side follow at once.
export function noteLook({ path, title, icon: sign = "" }) {
  const stale = [state.rootPages, state.favourites, ...state.folderPages.values()].flat().filter(page => page?.path === path
    && (page.title !== title || (page.icon || "") !== sign));
  stale.forEach(page => Object.assign(page, { title, icon: sign }));
  if (stale.length) {
    drawSide();
  }
}

export async function loadFavourites() {
  state.favourites = (await load("favourites", {}, "favourites")).pages;
  drawSide();
}

export async function loadUnread() {
  const { unread } = await call("inbox", { count: true }).catch(() => ({ unread: state.unread }));
  state.unread = unread;
  parts.unread.textContent = unread || "";
  parts.unread.hidden = !unread;
}

function indent(row, level) {
  row.style.paddingInlineStart = `${4 + level * INDENT}px`;
  return row;
}

const signOf = page => (page.icon ? make("i", { class: "sign", text: page.icon }) : icon("page"));

function pageRows(page, level = 0) {
  const folder = folderOfPage(page);
  const isOpen = !!folder && state.expanded.has(folder.path);
  const link = make("a", { href: pageAddress(page.path), class: "tree-page", title: page.path, draggable: "false" }, signOf(page),
    make("span", { text: page.title }));
  const arrow = folder ? make("button", { type: "button", class: "tree-arrow", "aria-expanded": String(isOpen),
    "aria-label": `Вложенные страницы: ${page.title}`,
    data: { folder: folder.path }, onclick: () => toggleFolder(folder.path) }, icon("chevron"))
      : make("i", { class: "tree-arrow is-empty" });
  const row = indent(make("div", { class: `tree-row ${state.page?.path === page.path ? "is-active" : ""}`, data: { page: page.path } },
    arrow, link,
    iconButton("more", `Действия: ${page.title}`, event => openPageMenu(event.currentTarget, page), { class: "tree-more" }),
    iconButton("plus", `Страница внутри: ${page.title}`, () => actions.newPage(nestOf(page.path)), { class: "tree-more" })), level);
  return [row, ...(isOpen ? inside(folder, level + 1) : [])];
}

function inside(folder, level) {
  const pages = state.folderPages.get(folder.path);
  const owned = pages ? pages.map(folderOfPage).filter(Boolean) : [];
  return [...state.folders.filter(entry => folderOf(entry.path) === folder.path && !owned.includes(entry))
    .flatMap(entry => drawFolder(entry, level)),
    ...(pages ? pages.flatMap(page => pageRows(page, level)) : [make("p", { class: "soft tree-wait", text: "Загружаю…" })])];
}

function drawFolder(folder, level) {
  const isOpen = state.expanded.has(folder.path);
  const row = make("div", { class: "tree-row", data: { place: folder.path } },
    indent(make("button", { type: "button", class: "tree-folder", "aria-expanded": String(isOpen),
    title: folder.path, data: { folder: folder.path }, onclick: () => toggleFolder(folder.path) },
  icon("chevron"), make("span", { text: folder.name }), make("small", { text: folder.total })), level),
  iconButton("more", `Действия: ${folder.name}`, event => openFolderMenu(event.currentTarget, folder), { class: "tree-more" }));
  return [row, ...(isOpen ? inside(folder, level + 1) : [])];
}

export function drawSide() {
  const scroll = parts.side.scrollTop;
  parts.favourites.replaceChildren(...(state.favourites.length ? [make("h3", { text: "Избранное" }), ...state.favourites.map(page =>
    make("div", { class: `tree-row ${state.page?.path === page.path ? "is-active" : ""}` },
      make("a", { href: pageAddress(page.path), class: "tree-page", title: page.path },
      signOf(page), make("span", { text: page.title }))))] : []));
  const ownedRoots = state.rootPages.map(folderOfPage).filter(Boolean);
  parts.tree.replaceChildren(...state.folders.filter(folder => !folder.path.includes("/") && !ownedRoots.includes(folder))
    .flatMap(folder => drawFolder(folder, 0)),
    ...state.rootPages.flatMap(page => pageRows(page, 0)));
  const { status } = state;
  parts.status.replaceChildren(...(status ? [
    status.conflicts ? make("a", { href: "#/conflicts", class: "is-alert" }, icon("warning"),
      make("span", { text: `Разошлись с файлом: ${status.conflicts}` })) : null,
    make("p", { text: status.sync ? `Сверка с файлами: ${timeText(status.sync.at)}` : "Сверки с файлами ещё не было" }),
    status.pending ? make("p", { text: `Ждут записи на ПК: ${status.pending}` }) : null,
  ].filter(Boolean) : []));
  parts.side.scrollTop = scroll;
}

// ---------------- menus of the tree ----------------
function openPageMenu(anchor, page) {
  openMenu(anchor, [
    { label: "Страница внутри", icon: "plus", run: () => actions.newPage(nestOf(page.path)) },
    { label: "Открыть в новой вкладке", icon: "share", run: () =>
      open(`${location.href.split("#")[0]}${pageAddress(page.path)}`, "_blank", "noopener") },
    { label: "Скопировать ссылку", icon: "link", run: () => copyText(`${location.href.split("#")[0]}${pageAddress(page.path)}`,
      "Ссылка скопирована") },
    { label: "Копия", icon: "copy", run: () => change(async () => go(pageAddress((await call("duplicate", { path: page.path })).path))) },
    { label: "Переименовать или перенести", icon: "move", run: () => openMove(page, answer => afterMove(page.path, answer.path)) },
    { label: "В корзину", icon: "trash", danger: true, run: () => change(async () => {
      await call("trash", { path: page.path });
      toast("Страница в корзине", { label: "Вернуть", run: () => change(() => call("restore", { path: page.path })) });
      if (state.page?.path === page.path) {
        go("#/");
      }
    }) },
  ], { label: page.title });
}

function openFolderMenu(anchor, folder) {
  openMenu(anchor, [
    { label: "Открыть папку", icon: "folder", run: () => go(`#/folder/${encodeURIComponent(folder.path)}`) },
    { label: "Новая страница здесь", icon: "plus", run: () => actions.newPage(folder.path) },
    { label: "Кто видит папку", icon: "lock", run: () => shareDialog({ path: folder.path, title: folder.name, is_folder: true },
      () => loadSide().catch(() => {})) },
    { label: "Скопировать путь", icon: "copy", run: () => copyText(folder.path, "Путь папки скопирован") },
  ], { label: folder.name });
}

async function change(work) {
  try {
    await work();
    await loadSide();
  } catch (error) {
    toast(problemText(error));
  }
}

async function afterMove(from, to) {
  state.folderPages.clear();
  await loadSide();
  if (state.page?.path === from) {
    go(pageAddress(to));
  }
}

// ---------------- a page is dragged to another folder or into a page ----------------
export function addTreeDrag() {
  let drag = null;
  const targetAt = event => document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest?.(".tree-row"))
    .find(Boolean);
  const clear = () => parts.tree.querySelectorAll(".is-target").forEach(row => row.classList.remove("is-target"));
  parts.tree.addEventListener("pointerdown", event => {
    const row = event.target.closest(".tree-row[data-page]");
    if (row && event.button === 0 && event.pointerType === "mouse" && !event.target.closest("button")) {
      drag = { path: row.dataset.page, x: event.clientX, y: event.clientY, isMoving: false };
    }
  });
  document.addEventListener("pointermove", event => {
    if (!drag) {
      return;
    }
    drag.isMoving ||= Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 6;
    if (drag.isMoving) {
      event.preventDefault();
      document.body.classList.add("is-dragging");
      clear();
      const row = targetAt(event);
      if (row && row.dataset.page !== drag.path) {
        row.classList.add("is-target");
      }
    }
  });
  document.addEventListener("pointerup", event => {
    const { path, isMoving } = drag || {};
    drag = null;
    document.body.classList.remove("is-dragging");
    clear();
    if (!isMoving) {
      return;
    }
    // The click after a drag must not open the page.
    addEventListener("click", click => {
      click.preventDefault();
      click.stopPropagation();
    }, { capture: true, once: true });
    const row = targetAt(event);
    const place = row && (row.dataset.place ?? nestOf(row.dataset.page || ""));
    if (!row || row.dataset.page === path || place === folderOf(path) || `${place}/`.startsWith(`${nestOf(path)}/`)) {
      return;
    }
    const to = `${place ? `${place}/` : ""}${fileOf(path)}`;
    change(async () => {
      const answer = await call("move", { path, to });
      state.expanded.add(place);
      toast(`Страница теперь в «${row.querySelector("span").textContent}»`, { label: "Отменить", run: () => change(async () => {
        await call("move", { path: answer.path, to: path });
        await afterMove(answer.path, path);
      }) });
      await afterMove(path, answer.path);
    });
  });
}

// ---------------- opening folders ----------------
export async function fetchFolder(path) {
  if (!state.folderPages.has(path)) {
    const answer = await load("tree", { folder: path }, `folder:${path}`);
    state.folderPages.set(path, answer.pages);
    noteTitles(answer.pages);
  }
  return state.folderPages.get(path);
}

const rememberExpanded = () => localStorage.setItem("wiki_expanded", JSON.stringify([...state.expanded]));

async function toggleFolder(path) {
  if (!state.expanded.delete(path)) {
    state.expanded.add(path);
  }
  rememberExpanded();
  drawSide();
  parts.tree.querySelector(`button[data-folder="${CSS.escape(path)}"]`)?.focus();
  await openFolders();
}

export async function openFolders() {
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

export async function revealInTree(path) {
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
