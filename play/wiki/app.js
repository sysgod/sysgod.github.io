// The wiki page: login, frame, routes. The service is Tools/Wiki (specs WK-01, WK-02); every screen lives in its own module.
import { call, forgetAll, loadAddress, readToken } from "./api.js";
import { openNewPage } from "./dialogs.js";
import { button, make, toast } from "./dom.js";
import { openPageScreen } from "./page.js";
import { openPublic } from "./publicpage.js";
import { pageAddress } from "./render.js";
import { openConflicts, openFolder, openHome, openInbox, openTemplates, openTrash } from "./screens.js";
import { loadServices } from "./services.js";
import { addShortcuts } from "./shortcuts.js";
import { addTreeDrag, closeSide, drawCrumbs, drawShell, loadFavourites, loadSide, loadUnread, noteLook, revealInTree,
  startSearch } from "./side.js";
import { actions, copyText, folderOf, go, load, parts, problemText, setOffline, state } from "./state.js";

const CHECK_EVERY_MS = 60000;
const app = document.getElementById("app");

// ---------------- screens without the wiki ----------------
function showGate(title, text, ...children) {
  document.title = "Вики студии";
  app.className = "gate";
  app.replaceChildren(make("div", { class: "gate-card" }, make("h1", { text: title }), make("p", { text }),
    make("div", { class: "actions" }, children)));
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

function leaveScreen() {
  const { screen } = state;
  state.screen = null;
  // Its last words go out in the background; without a connection they wait on this device.
  screen?.close().catch(() => {});
}

// isReload is false only for a click on a link: then a heading of the open page is just a scroll.
async function openRoute(isReload = true) {
  const route = readRoute();
  const number = ++state.routeNumber;
  const isCurrent = () => number === state.routeNumber;
  closeSide();
  if (route.name === "public") {
    leaveScreen();
    const [id, page] = route.value.split("/");
    await openPublic(id, page).catch(error => showGate(error.isOffline ? "Нет связи" : "Страница закрыта", problemText(error)));
    return;
  }
  const isSamePage = route.name === "page" && state.page?.path === route.path && !!state.screen;
  if (isSamePage && !isReload) {
    if (route.anchor) {
      state.screen.scrollTo(route.anchor);
    } else {
      scrollTo(0, 0);
    }
    return;
  }
  const scroll = isSamePage ? scrollY : 0;
  if (isSamePage) {
    await state.screen.save();
  }
  leaveScreen();
  if (!isSamePage) {
    state.page = null;
    parts.actions.replaceChildren();
    parts.view.replaceChildren(make("div", { class: "skeleton", "aria-label": "Загружаю" }, make("i"), make("i"), make("i"), make("i")));
  }
  state.folder = route.name === "folder" ? route.value : "";
  const work = { page: () => openPage(route, isCurrent, scroll), folder: () => openFolder(route.value, isCurrent),
    trash: () => openTrash(isCurrent),
    inbox: () => openInbox(isCurrent), templates: () => openTemplates(isCurrent), conflicts: () => openConflicts(isCurrent) }[route.name]
      || (() => openHome(isCurrent));
  try {
    await work();
  } catch (error) {
    if (isCurrent() && !handleAccess(error)) {
      showProblem(error, route);
    }
  }
}

function showProblem(error, route) {
  const isMissing = error.status === 404;
  const isClosed = error.status === 403;
  drawCrumbs("", isMissing ? "Страницы нет" : isClosed ? "Закрыто" : "Не открылось");
  parts.view.replaceChildren(make("div", { class: "empty-state" },
    make("h1", { text: isMissing ? "Такой страницы нет" : isClosed ? "Эта страница закрыта" : error.isOffline ? "Нет связи"
      : "Не получилось открыть" }),
    make("p", { text: isMissing ? `Её могли перенести или убрать в корзину: ${route.path || ""}` : problemText(error) }),
    make("div", { class: "actions" }, isMissing || isClosed ? button("Найти", () => startSearch(), { class: "primary" })
      : button("Повторить", () => openRoute(), { class: "primary" }),
      isMissing ? make("a", { class: "quiet", href: "#/trash", text: "Корзина" }) : null)));
}

let editNext = "";
let early = null;
async function openPage(route, isCurrent, scroll) {
  const asked = early?.path === route.path ? early.answer : null;
  early = null;
  const page = await (asked || load("open", { path: route.path }, `page:${route.path}`));
  if (!isCurrent()) {
    return;
  }
  page.links ||= {};
  page.images ||= {};
  page.comments ||= [];
  state.page = page;
  drawCrumbs(folderOf(page.path), page.title);
  const screen = openPageScreen(page, { reload: () => openRoute() });
  state.screen = screen;
  parts.view.replaceChildren(screen.element);
  scrollTo(0, scroll);
  if (route.anchor) {
    screen.scrollTo(route.anchor);
  }
  if (editNext === page.path) {
    editNext = "";
    screen.focusStart();
  }
  revealInTree(page.path);
}

function newPage(folder = state.page ? folderOf(state.page.path) : state.folder || "StudioDocs", template = "") {
  closeSide();
  openNewPage({ folder, template, folders: state.folders, onDone: page => {
    editNext = page.path;
    loadSide().catch(() => {});
    go(pageAddress(page.path));
  } });
}

// ---------------- staying fresh ----------------
async function backOnline() {
  if (!state.offlineSince) {
    return;
  }
  setOffline(0);
  await loadSide();
}

async function checkFresh() {
  if (document.hidden || !state.me) {
    return;
  }
  try {
    if (state.offlineSince) {
      await call("me", {});
      await backOnline();
      if (state.screen) {
        await state.screen.takeNews({});
      } else {
        openRoute();
      }
    }
    loadUnread();
  } catch {
    // the next check or the next click will tell about the lost connection
  }
}

Object.assign(actions, { noteLook, openRoute: () => openRoute(), loadSide: () => loadSide().catch(() => {}),
  loadFavourites: () => loadFavourites().catch(() => {}), drawCrumbs, newPage,
  startSearch, backOnline, checkFresh, copyLink: () => copyText(location.href, "Ссылка скопирована") });

async function loadPeople() {
  const answer = await load("people", {}, "people").catch(() => ({ people: [] }));
  state.people = answer.people || [];
}

async function start() {
  const address = await loadAddress();
  state.config = await fetch("config.json").then(answer => answer.json()).catch(() => ({}));
  if (!address) {
    showGate("Вики ещё не подключена", "Сервис документов не развёрнут: в config.json рядом со страницей нет его адреса.",
      make("a", { class: "quiet", href: state.config.tracker || "../tracker/", text: "Открыть трекер" }));
    return;
  }
  if (readRoute().name === "public") {
    await openRoute();
    return;
  }
  if (!readToken()) {
    handleAccess({ status: 401 });
    return;
  }
  try {
    drawShell();
    loadServices(state.config);
    // Everything the first screen needs is asked at once, the page itself too: over the sea each question in a row costs 0.2 s.
    const route = readRoute();
    if (route.name === "page") {
      early = { path: route.path, answer: load("open", { path: route.path }, `page:${route.path}`) };
      early.answer.catch(() => {});
    }
    [state.me] = await Promise.all([load("me", {}, "me"), loadSide(), loadPeople()]);
    if (state.me.role === "tester") {
      state.me = null;
      handleAccess({ status: 403 });
      return;
    }
    addTreeDrag();
    setOffline(state.offlineSince);
  } catch (error) {
    if (!handleAccess(error)) {
      showGate(error.isOffline ? "Нет связи" : "Вики не отвечает",
        error.isOffline ? "На этом устройстве ещё нет сохранённых страниц. Проверьте интернет." : problemText(error),
        button("Повторить", start, { class: "primary" }));
    }
    return;
  }
  loadUnread();
  await openRoute();
}

addEventListener("hashchange", () => (state.me || readRoute().name === "public") && openRoute(false));
addEventListener("visibilitychange", checkFresh);
addEventListener("online", checkFresh);
addEventListener("unhandledrejection", event => {
  if (event.reason?.status !== undefined) {
    toast(problemText(event.reason));
    event.preventDefault();
  }
});
setInterval(checkFresh, CHECK_EVERY_MS);
addShortcuts();
start();
