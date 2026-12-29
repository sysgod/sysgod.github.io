// The side panel: search, new page, inbox, favourites, the tree of folders and pages (a page may hold pages), what the file sync says.
import { noteUnread } from "./inbox.js";
import { button, icon, iconButton, make, openMenu, timeText, toast } from "./dom.js";
import { openMove } from "./dialogs.js";
import { openSearch } from "./finder.js";
import { addSiblings, drawPath } from "./crumbs.js";
import { pageAddress } from "./render.js";
import { call } from "./api.js";
import { openHelp } from "./help.js";
import { checkMark } from "./pagelist.js";
import { drawBrand, openPlaces } from "./places_menu.js";
import { drawSections, loadSections, pageRow, panelDialog, shownFavourites } from "./sidebar.js";
import { addFrame } from "./sideframe.js";
import { actions, copyText, fileOf, folderOf, folderTitle, go, isPhone, load, nestOf, noteTitles, parts, problemText, readList,
  state } from "./state.js";
import { shareDialog } from "./share.js";
import { pageSign as signOf } from "./signview.js";
import { VIEW_ICONS } from "./viewkinds.js";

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
  app.classList.remove("is-side-peek");
  localStorage.setItem(SIDE_CLOSED, isClosed ? "1" : "");
}

export function drawShell() {
  app.className = `shell ${localStorage.getItem(SIDE_CLOSED) ? "is-side-closed" : ""}`;
  parts.favourites = make("div", { class: "favourites" });
  parts.tree = make("nav", { class: "tree", "aria-label": "Папки" });
  parts.status = make("div", { class: "side-status" });
  parts.unread = make("b", { class: "unread", hidden: true });
  parts.sideTabs = make("div", { class: "side-tabs", role: "toolbar", "aria-label": "Вкладки панели", hidden: true });
  parts.sections = make("div", { class: "side-sections" });
  parts.side = make("aside", { class: "side", id: "side" },
    make("div", { class: "side-head" }, parts.brand = make("button", { type: "button", class: "brand", data: { role: "place" }, onclick: event => openPlaces(event.currentTarget) }),
      iconButton("settings", "Настроить панель", panelDialog, { class: "side-setup", data: { role: "side-setup" } }),
      iconButton("sidebar", "Спрятать боковую панель", toggleSide, { class: "only-desktop" }),
      iconButton("close", "Закрыть меню", closeSide, { class: "only-phone" })),
    button("Найти", () => startSearch(), { class: "side-search", icon: "search", data: { role: "search" } }),
    button("Новая страница", () => actions.newPage(), { class: "side-new", icon: "plus", data: { role: "new" } }), parts.sideTabs, parts.sections, parts.status);
  parts.crumbs = make("nav", { class: "crumbs", "aria-label": "Где эта страница" });
  parts.actions = make("div", { class: "top-actions" });
  parts.offline = make("div", { class: "banner", hidden: true, role: "status" }, make("span"),
    button("Проверить связь", () => actions.checkFresh(), { class: "quiet small" }));
  parts.view = make("div", { class: "view" });
  parts.shade = make("div", { class: "shade", onclick: closeSide });
  app.replaceChildren(parts.side, parts.shade, make("main", {}, make("header", { class: "top" },
    iconButton("menu", "Открыть меню", isPhoneMenu, { class: "side-open", data: { role: "menu" } }), backButton, forwardButton, parts.crumbs,
    iconButton("search", "Найти", () => startSearch(), { class: "only-phone" }), parts.actions), parts.offline, parts.view));
  addSiblings(fetchFolder);
  drawBrand();
  addFrame(app);
}
const isPhoneMenu = () => (isPhone() ? openSide() : toggleSide());

// Back and forward through the pages of this tab, as the buttons of a browser: the wiki may stand in a window without them.
const backButton = iconButton("back", "Назад (Ctrl [)", () => history.back(), { class: "only-desktop", data: { role: "back" } });
const forwardButton = iconButton("forward", "Вперёд (Ctrl ])", () => history.forward(), { class: "only-desktop", data: { role: "forward" } });
function drawSteps() {
  const { navigation } = globalThis;
  backButton.disabled = !!navigation && !navigation.canGoBack;
  forwardButton.disabled = !!navigation && !navigation.canGoForward;
}

export function drawCrumbs(folder, last = "") {
  const steps = folder ? folder.split("/").map((_, index, all) => all.slice(0, index + 1).join("/")) : [];
  drawPath(steps.map(path => {
    const parent = pageOfFolder(path);
    return { path, title: parent ? parent.title : folderTitle(path), address: parent ? pageAddress(parent.path) : `#/folder/${encodeURIComponent(path)}` };
  }), last, state.page?.path || state.folder || "");
  drawSteps();
}

// The page or the folder the open one lies in.
export function goUp() {
  const folder = state.page ? folderOf(state.page.path) : folderOf(state.folder || "");
  const parent = pageOfFolder(folder);
  go(!folder ? "#/" : parent ? pageAddress(parent.path) : `#/folder/${encodeURIComponent(folder)}`);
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
  const [tree, status] = await Promise.all([load("tree", {}, "tree"), load("status", {}, "status"), loadSections()]);
  if (tree.version !== state.treeVersion) {
    state.folderPages.clear();
  }
  Object.assign(state, { folders: tree.folders, rootPages: tree.pages, treeVersion: tree.version, status });
  drawSide();
  noteTitles([...tree.pages, ...state.favourites]);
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
  await loadSections();
  drawSide();
}

export async function loadUnread() {
  const { unread } = await call("inbox", { count: true }).catch(() => ({ unread: state.unread }));
  state.unread = unread;
  parts.unread.textContent = unread || "";
  parts.unread.hidden = !unread;
  // The number stands at the sign of the installed app too.
  noteUnread(unread);
  (unread ? navigator.setAppBadge?.(unread) : navigator.clearAppBadge?.())?.catch?.(() => {});
}

function indent(row, level) {
  row.style.paddingInlineStart = `${4 + level * INDENT}px`;
  return row;
}

// The tables of the open page tell their views: they stand under the page in the tree.
const viewsOf = new Map();
const MOST_VIEWS = 12;
export function noteViews(path, table, views) {
  const words = JSON.stringify(views.map(view => [view.name, view.kind]));
  const known = viewsOf.get(path) || viewsOf.set(path, new Map()).get(path);
  if (parts.tree && known.get(table) !== words) {
    known.set(table, words);
    drawSide();
  }
}

function viewRows(page, level) {
  const tables = state.page?.path === page.path ? [...(viewsOf.get(page.path) || [])] : [];
  const isMany = tables.length > 1 || tables.some(([, words]) => JSON.parse(words).length > 1);
  return (isMany ? tables : []).flatMap(([table, words]) => JSON.parse(words).map(([name, kind]) => indent(make("a", { class: "tree-view", title: `${table}: ${name}`,
    href: pageAddress(page.path, `view:${table}/${name}`), data: { view: name }, oncontextmenu: event => {
      event.preventDefault();
      openMenu(event.currentTarget, [{ label: "Закрепить вид в панели", icon: "pin", role: "pin-view", run: () => pin({ ...page, view: `${table}/${name}` }, true) }], { label: name });
    } }, icon(VIEW_ICONS[kind] || "table"), make("span", { text: name })), level + 2)))
    .slice(0, MOST_VIEWS);
}

// Links that stand on a line of their own are shown under the open page, as pages inside it are.
let ownLinks = { path: "", pages: [] };
export function noteLinks(path, pages) {
  if (parts.tree && (ownLinks.path !== path || JSON.stringify(ownLinks.pages) !== JSON.stringify(pages))) {
    ownLinks = { path, pages };
    drawSide();
  }
}

const linkRows = (page, level) => (state.page?.path === page.path && ownLinks.path === page.path ? ownLinks.pages : []).slice(0, MOST_VIEWS)
  .map(link => indent(make("a", { class: "tree-view is-link", title: `Ссылка: ${link.path}`, href: pageAddress(link.path), data: { link: link.path } },
    icon("link"), make("span", { text: link.title })), level + 2));

function pageRows(page, level = 0) {
  const folder = folderOfPage(page);
  const isOpen = !!folder && state.expanded.has(folder.path);
  const link = make("a", { href: pageAddress(page.path), class: "tree-page", title: page.path, draggable: "false" }, signOf(page),
    make("span", { text: page.title }), checkMark(page));
  const arrow = folder ? make("button", { type: "button", class: "tree-arrow", "aria-expanded": String(isOpen),
    "aria-label": `Вложенные страницы: ${page.title}`,
    data: { folder: folder.path }, onclick: () => toggleFolder(folder.path) }, icon("chevron"))
      : make("i", { class: "tree-arrow is-empty" });
  const row = indent(make("div", { class: `tree-row ${state.page?.path === page.path ? "is-active" : ""}`, data: { page: page.path } },
    arrow, link,
    iconButton("more", `Действия: ${page.title}`, event => openPageMenu(event.currentTarget, page), { class: "tree-more" }),
    iconButton("plus", `Страница внутри: ${page.title}`, () => actions.newPage(nestOf(page.path)), { class: "tree-more" })), level);
  return [row, ...viewRows(page, level), ...linkRows(page, level), ...(isOpen ? inside(folder, level + 1) : [])];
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
  parts.favourites.replaceChildren(...shownFavourites().map(page => pageRow(page, { menu: openPageMenu, isMoving: true, data: { favourite: page.path } })));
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
  drawSections();
  parts.side.scrollTop = scroll;
}

// ---------------- menus of the tree ----------------
export async function pin(page, on) {
  try {
    await call("pin", { path: page.path, ...(page.view ? { view: page.view } : {}), on });
    await loadFavourites();
    toast(on ? "Закреплено в панели" : "Убрано из панели");
  } catch (error) {
    toast(problemText(error));
  }
}
const isFavourite = page => state.favourites.some(entry => entry.path === page.path);

function openPageMenu(anchor, page) {
  const isPinned = state.side.pins.some(entry => entry.path === page.path && !entry.view);
  openMenu(anchor, [
    { label: isFavourite(page) ? "Убрать из избранного" : "В избранное", icon: "star", role: "tree-favourite", run: () => change(async () => {
      await call("favourite", { path: page.path, on: !isFavourite(page) });
    }) },
    { label: isPinned ? "Открепить" : "Закрепить в панели", icon: "pin", role: "tree-pin", run: () => pin({ path: page.path }, !isPinned) },
    { label: "Страница внутри", icon: "plus", run: () => actions.newPage(nestOf(page.path)) },
    { label: "Открыть в новой вкладке", icon: "share", run: () =>
      open(`${location.href.split("#")[0]}${pageAddress(page.path)}`, "_blank", "noopener") },
    { label: "Скопировать ссылку", icon: "link", run: () => copyText(`${location.href.split("#")[0]}${pageAddress(page.path)}`,
      "Ссылка скопирована") },
    { label: "Копия", icon: "copy", run: () => change(async () => go(pageAddress((await call("duplicate", { path: page.path })).path))) },
    { label: "Переименовать или перенести", icon: "move", run: () => openMove(page, answer => afterMove(page.path, answer.path)) },
    { label: "В архив", icon: "archive", role: "tree-archive", run: () => change(() => actions.setArchived(page, true)) },
    { label: "В корзину", icon: "trash", danger: true, role: "tree-trash", run: () => trashPage(page.path) },
  ], { label: page.title });
}

const trashPage = path => change(async () => {
  await call("trash", { path });
  toast("Страница в корзине", { label: "Вернуть", run: () => change(() => call("restore", { path })) });
  if (state.page?.path === path) {
    go("#/");
  }
});

// The whole tree is one line per folder of the studio again.
function foldTree() {
  state.expanded.clear();
  rememberExpanded();
  drawSide();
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
  const clear = () => parts.side.querySelectorAll(".is-target, .is-above, .is-below").forEach(row => row.classList.remove("is-target", "is-above", "is-below"));
  // The upper and the lower quarter of a page mean a place beside it, its middle means "into it".
  const sideOf = (row, event) => {
    const { top, height } = row.getBoundingClientRect();
    const part = (event.clientY - top) / height;
    const isRow = row.dataset.page || row.dataset.favourite;
    return !isRow ? "" : row.dataset.favourite ? (part < 0.5 ? "above" : "below") : part < 0.25 ? "above" : part > 0.75 ? "below" : "";
  };
  const trashAt = event => document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest?.(".side [data-role=trash]")).find(Boolean);
  parts.side.addEventListener("contextmenu", event => {
    const row = event.target.closest(".tree-row[data-page], .tree-row[data-favourite], .tree-row[data-place]");
    const more = row?.querySelector(".tree-more");
    if (more && !event.defaultPrevented) {
      event.preventDefault();
      more.click();
    }
  });
  parts.side.addEventListener("pointerdown", event => {
    const row = event.target.closest(".tree-row[data-page], .tree-row[data-favourite]");
    if (row && event.button === 0 && event.pointerType === "mouse" && !event.target.closest("button")) {
      drag = { path: row.dataset.page || row.dataset.favourite, isFavourite: !!row.dataset.favourite, x: event.clientX, y: event.clientY, isMoving: false };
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
      const trash = trashAt(event);
      if (trash) {
        trash.classList.add("is-target");
      } else if (row && (row.dataset.page || row.dataset.favourite) !== drag.path && drag.isFavourite === !!row.dataset.favourite) {
        row.classList.add(sideOf(row, event) ? `is-${sideOf(row, event)}` : "is-target");
      }
    }
  });
  document.addEventListener("pointerup", event => {
    const { path, isMoving, isFavourite: isMovingFavourite } = drag || {};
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
    if (trashAt(event)) {
      trashPage(path);
      return;
    }
    const row = targetAt(event);
    if (isMovingFavourite) {
      orderFavourites(path, row?.dataset.favourite, row && sideOf(row, event));
      return;
    }
    if (row?.dataset.page && row.dataset.page !== path && sideOf(row, event)) {
      putBeside(path, row.dataset.page, sideOf(row, event));
      return;
    }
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

function orderFavourites(path, target, side) {
  const paths = state.favourites.map(page => page.path).filter(entry => entry !== path);
  const at = paths.indexOf(target);
  if (at < 0) {
    return;
  }
  paths.splice(side === "above" ? at : at + 1, 0, path);
  change(() => call("favourites_order", { paths }));
}

// A page is put before or after another one; from another folder it moves there first.
const putBeside = (path, target, side) => change(async () => {
  const folder = folderOf(target);
  let own = path;
  if (folderOf(path) !== folder) {
    if (`${folder}/`.startsWith(`${nestOf(path)}/`)) {
      return;
    }
    own = (await call("move", { path, to: `${folder ? `${folder}/` : ""}${fileOf(path)}` })).path;
  }
  const names = (await call("tree", { folder })).pages.map(page => fileOf(page.path)).filter(name => name !== fileOf(own));
  const at = names.indexOf(fileOf(target));
  names.splice(side === "above" ? at : at + 1, 0, fileOf(own));
  await call("order_set", { folder, names });
  toast("Порядок сохранён для всех", { label: "По имени", run: () => change(() => call("order_set", { folder, names: [] })) });
  state.folderPages.clear();
  if (own !== path) {
    await afterMove(path, own);
  }
});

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

Object.assign(actions, { drawSide, foldTree, pageMenu: openPageMenu, pin, openHelp });
