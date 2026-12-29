// The wiki page: login, frame, routes. The service is Tools/Wiki (specs WK-01, WK-02); every screen lives in its own module.
import { call, dropForeign, forgetAll, isVisitor, loadAddress, readToken } from "./api.js";
import { formDialog, line } from "./asks.js";
import { openAssistantRoute, startAssistant } from "./ai_wiki.js";
import { openDigest, openInbox, startInbox } from "./inbox.js";
import { openBooking } from "./calendar_book.js";
import { startReminders } from "./calendar_remind.js";
import { openNewPage } from "./dialogs.js";
import { button, make, timeText, toast } from "./dom.js";
import { startPhoneBar } from "./phonebar.js";
import { noteOwner, openDevice, startDevice } from "./offline_shelf.js";
import { reportDialog, takeLaunchedLinks, watchErrors } from "./help.js";
import { openPageScreen } from "./page.js";
import { openFormPage } from "./formpage.js";
import { openPublic } from "./publicpage.js";
import { takeShared } from "./clipshare.js";
import { pageAddress } from "./render.js";
import { openConflicts, openFolder } from "./screens.js";
import { openGallery } from "./gallery.js";
import { openHome, startAddress } from "./homepage.js";
import { openFiles, openTrash, openTrashed } from "./shelf.js";
import { openLibrary } from "./library.js";
import "./sideactions.js";
import { loadServices } from "./services.js";
import { addShortcuts } from "./shortcuts.js";
import { noteJourney, startOwnLook } from "./ownlook.js";
import { loadSettings } from "./settings.js";
import { loadOwnEmoji } from "./signview.js";
import { startCards } from "./people.js";
import { noteTab, startTabs } from "./opentabs.js";
import { startTheme } from "./theme.js";
import { openByLink, takeVisitor } from "./visitor.js";
import { addTreeDrag, closeSide, drawCrumbs, drawShell, loadFavourites, loadSide, loadUnread, noteLook, revealInTree,
  startSearch } from "./side.js";
import { actions, copyText, folderOf, go, load, parts, problemText, readList, setOffline, state } from "./state.js";

const CHECK_EVERY_MS = 60000;
// A guest without a login picks a time here (calendar_book.js).
const GUEST_ROUTES = ["book", "booking", "form", "letters-off"];
const app = document.getElementById("app");
watchErrors();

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
  if (/^(connect|clip)\?/.test(hash)) {
    return { name: hash.split("?")[0], value: "" };   // the values stay in the address: programs.js and clippage.js read them there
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
  if (route.name === "form") {
    leaveScreen();
    await openFormPage(route.value, { showLogin: words => showGate("Нужно войти", words, loginLink()) })
      .catch(error => showGate(error.isOffline ? "Нет связи" : "Форма не открылась", problemText(error)));
    return;
  }
  if (route.name === "letters-off") {
    leaveScreen();
    (await import("./letterfield.js")).openLettersOff(route.value, showGate);
    return;
  }
  if (GUEST_ROUTES.includes(route.name)) {
    leaveScreen();
    await openBooking(route.name, route.value);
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
    trash: () => (route.value ? openTrashed(route.value, isCurrent) : openTrash(isCurrent)), files: () => openFiles(isCurrent),
    library: () => openLibrary(route.value, isCurrent),
    row: async () => {
      const found = await call("row_by_number", { number: route.value });
      if (isCurrent()) {
        location.replace(pageAddress(found.path, `row:${found.table}/${found.title}`));
      }
    },
    calendar: async () => (await import("./calendar.js")).openCalendar(route.value, isCurrent),
    inbox: () => openInbox(route.value, isCurrent), digest: () => openDigest(isCurrent),
    spaces: async () => (await import("./spacewindow.js")).openSpaces(route.value, isCurrent),
    settings: async () => {
      await openHome(isCurrent);
      actions.openSettings(route.value);
    },
    assistant: async () => {
      await openHome(isCurrent);
      await openAssistantRoute(route.value);
    },
    admin: async () => (await import("./admin.js")).openAdmin(route.value, isCurrent),
    programs: async () => (await import("./programs.js")).openPrograms(route.value, isCurrent),
    connect: async () => (await import("./programs.js")).openConnect(isCurrent),
    last: () => {
      const [page] = readList("wiki_visited");
      location.replace(page ? pageAddress(page.path) : "#/");
    },
    clip: async () => (await import("./clippage.js")).openClip(isCurrent),
    copy: async () => (await import("./sitesettings.js")).openCopy(route.value, isCurrent),
    people: async () => (await import("./people.js")).openPeople(route.value, isCurrent),
    person: async () => (await import("./people.js")).openPerson(route.value, isCurrent),
    space: async () => (await import("./spacewindow.js")).openSpace(route.value, isCurrent),
    join: async () => (await import("./spacewindow.js")).joinByLink(route.value, isCurrent), templates: () => openGallery(route.value, isCurrent),
    find: () => {
      startSearch({ words: route.value });
      return openHome(isCurrent);
    }, conflicts: () => openConflicts(isCurrent) }[route.name]
      || (() => openHome(isCurrent));
  try {
    await work();
    if (isCurrent()) {
      noteTab();
    }
  } catch (error) {
    if (isCurrent() && !handleAccess(error)) {
      showProblem(error, route);
    }
  }
}

// A page that does not open says which of the reasons it is and what to do about it.
function showProblem(error, route) {
  const { reason, by, at, to, title, ask = [] } = error.details || {};
  const isMissing = error.status === 404;
  const isClosed = error.status === 403;
  if (reason && route.name === "page") {
    const who = by ? ` ${by},` : "";
    const [head, words, ...tools] = { moved: ["Страницу перенесли", `Её перенёс(ла)${who} ${timeText(at)}. Теперь она здесь: ${to}`,
      make("a", { class: "primary", href: to ? pageAddress(to, route.anchor) : "#/", text: `Открыть «${title}»` })],
      trash: ["Страница в корзине", `Её убрал(а)${who} ${timeText(at)}. Там она цела со всей историей`,
        button("Вернуть страницу", () => bringBack(route.path), { class: "primary", icon: "undo", data: { role: "bring-back" } }),
        make("a", { class: "quiet", href: "#/trash", text: "Корзина" })],
      closed: ["Эта страница закрыта", ask.length ? `Доступ к ней даёт: ${ask.join(", ")}` : "Доступ к ней даёт владелец студии",
        button("Попросить доступ", event => askAccess(route.path, event.currentTarget), { class: "primary", icon: "lock", data: { role: "ask-access" } }),
        button("Скопировать просьбу", () => copyText(`Откройте мне, пожалуйста, страницу: ${location.href}`, "Просьба скопирована, отправьте её в чат"),
          { class: "quiet", icon: "copy" })] }[reason];
    drawCrumbs("", head);
    parts.view.replaceChildren(make("div", { class: "empty-state", data: { reason } }, make("h1", { text: head }), make("p", { text: words }),
      make("div", { class: "actions" }, tools, button("Найти другую", () => startSearch(), { class: "quiet" }))));
    return;
  }
  drawCrumbs("", isMissing ? "Страницы нет" : isClosed ? "Закрыто" : "Не открылось");
  parts.view.replaceChildren(make("div", { class: "empty-state" },
    make("h1", { text: isMissing ? "Такой страницы нет" : isClosed ? "Эта страница закрыта" : error.isOffline ? "Нет связи"
      : "Не получилось открыть" }),
    make("p", { text: isMissing ? `Её могли перенести или убрать в корзину: ${route.path || ""}` : problemText(error) }),
    make("div", { class: "actions" }, isMissing || isClosed ? button("Найти", () => startSearch(), { class: "primary" })
      : button("Повторить", () => openRoute(), { class: "primary" }),
      isMissing ? make("a", { class: "quiet", href: "#/trash", text: "Корзина" })
        : button("Сообщить о поломке", () => reportDialog({ problem: problemText(error) }), { class: "quiet", data: { role: "report" } }))));
}

// The keepers get it into their inbox and answer there with one press.
function askAccess(path, place) {
  const words = make("input", { "aria-label": "Зачем", placeholder: "Для чего, по желанию", maxlength: 300 });
  formDialog("Попросить доступ", [line("Зачем", words)], "Попросить", async () => {
    const { again } = await call("access_ask", { path, text: words.value.trim() });
    toast(again ? "Просьба уже лежит у хозяина, слова обновлены" : "Просьба отправлена. Ответ придёт во «Входящие»");
    place.replaceChildren("Просьба отправлена");
    place.disabled = true;
  });
}

async function bringBack(path) {
  try {
    await call("restore", { path });
    loadSide();
    openRoute();
  } catch (error) {
    toast(problemText(error));
  }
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

function newPage(folder = state.page ? folderOf(state.page.path) : state.folder || "StudioDocs", template = "", language = "ru") {
  closeSide();
  openNewPage({ folder, template, language, folders: state.folders, onDone: page => {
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
  dispatchEvent(new Event("wiki-online"));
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

Object.assign(actions, { openDevice, noteLook, openRoute: () => openRoute(), loadSide: () => loadSide().catch(() => {}),
  loadFavourites: () => loadFavourites().catch(() => {}), drawCrumbs, newPage,
  startSearch, backOnline, checkFresh, loadPeople, copyLink: () => copyText(location.href, "Ссылка скопирована") });

async function loadPeople(fresh = false) {
  const answer = await load("people", fresh ? { fresh } : {}, "people").catch(() => ({ people: [] }));
  state.people = answer.people || [];
  state.groups = answer.groups || [];
}

async function start() {
  takeShared();
  const address = await loadAddress();
  const settings = await fetch("config.json").catch(() => null);
  if (!address && !settings?.ok && window.partIsLate) {
    // Right after a release the site does not find even its old files for a minute (boot.js).
    window.partIsLate();
    return;
  }
  state.config = settings?.ok ? await settings.json().catch(() => ({})) : {};
  window.partsAreHere?.();
  if (!address) {
    showGate("Вики ещё не подключена", "Сервис документов не развёрнут: в config.json рядом со страницей нет его адреса.",
      make("a", { class: "quiet", href: state.config.tracker || "../tracker/", text: "Открыть трекер" }));
    return;
  }
  if (["public", ...GUEST_ROUTES].includes(readRoute().name)) {
    await openRoute();
    return;
  }
  const link = takeVisitor(readRoute());
  if (link) {
    await openByLink(link, { showGate, start });
    return;
  }
  if (!readToken() && !isVisitor()) {
    handleAccess({ status: 401 });
    return;
  }
  try {
    dropForeign();
    drawShell();
    loadServices(state.config);
    // Everything the first screen needs is asked at once, the page itself too: over the sea each question in a row costs 0.2 s.
    const route = readRoute();
    if (route.name === "page") {
      early = { path: route.path, answer: load("open", { path: route.path }, `page:${route.path}`) };
      early.answer.catch(() => {});
    }
    [state.me] = await Promise.all([load("me", {}, "me"), loadSide(), loadPeople(), loadSettings().then(actions.applyWidth).then(noteJourney).catch(() => {}), loadOwnEmoji().catch(() => {})]);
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
  noteOwner(state.me);
  startDevice();
  startPhoneBar();
  startAssistant();
  loadUnread();
  startInbox();
  startReminders();
  // Only the bare address of the wiki leads to the screen a person has chosen; "#/" is the first screen itself.
  const kept = startTabs();
  const chosen = location.hash ? "" : kept || startAddress();
  if (chosen) {
    history.replaceState(null, "", chosen);
  }
  await openRoute();
}

addEventListener("hashchange", () => (state.me || ["public", ...GUEST_ROUTES].includes(readRoute().name)) && openRoute(false));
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
takeLaunchedLinks();
startTheme();
startOwnLook();
startCards();
start();
