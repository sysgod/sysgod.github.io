// Several open boards in one window: a strip of tabs, the installed app shows it by itself. Every tab remembers its place on the board.
import { isGuest } from "./api.mjs";
import { copyText } from "./manage.mjs";
import { element, iconButton, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { isInstalled } from "./install.mjs";
import { preferences } from "./preferences.mjs";

const KEY = "boards.tabs";
const MOST = 12;
const strip = element("nav", { class: "tabstrip", "aria-label": "Открытые доски", hidden: true });

const readTabs = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
};
const saveTabs = tabs => sessionStorage.setItem(KEY, JSON.stringify(tabs.slice(-MOST)));
export const hasTabs = () => preferences.get("hasTabs") ?? isInstalled();
const shownId = () => location.hash.match(/^#\/(b_[0-9a-f]{12})/)?.[1] || "";
const go = id => {
  location.hash = id ? `#/${id}` : "#/";
};

export function closeTab(id = shownId()) {
  const tabs = readTabs();
  const index = tabs.findIndex(tab => tab.id === id);
  const left = tabs.filter(tab => tab.id !== id);
  saveTabs(left);
  if (id === shownId()) {
    go((left[index] || left[index - 1])?.id);
  }
  showTabs();
}

export const goToTab = number => {
  const tab = readTabs()[number - 1];
  tab && go(tab.id);
};

// The page is drawn anew at the same address; what was not sent yet waits in the browser as always.
const refresh = () => location.reload();

function tabMenu(button, id) {
  openMenu(button, [
    id === shownId() ? { name: "tab-refresh", icon: "undo", label: "Обновить", run: refresh } : null,
    { name: "tab-copy", icon: "link", label: "Скопировать адрес",
      run: () => copyText(`${location.href.split("#")[0]}#/${id}`, "Адрес доски скопирован") },
    { name: "tab-close", icon: "close", label: "Закрыть вкладку", run: () => closeTab(id) },
    readTabs().length > 1 ? { name: "tab-others", icon: "close", label: "Закрыть остальные", run: () => {
      saveTabs(readTabs().filter(tab => tab.id === id));
      go(id);
      showTabs();
    } } : null,
  ]);
}

export function showTabs() {
  const tabs = readTabs();
  const isShown = hasTabs() && !isGuest() && tabs.length > 0;
  if (!strip.isConnected) {
    document.body.append(strip);
  }
  strip.hidden = !isShown;
  document.body.classList.toggle("hastabs", isShown);
  if (!isShown) {
    strip.replaceChildren();
    return;
  }
  const here = shownId();
  strip.replaceChildren(
    element("a", { class: "hometab", href: "#/", "aria-label": "Все доски", title: "Все доски", "aria-current": here ? null : "page" },
      icon("rows", 18)),
    ...tabs.map(({ id, title }) => element("div", { class: "tab", "data-tab": id, "data-here": id === here ? "yes" : null },
      element("a", { href: `#/${id}`, title, "aria-current": id === here ? "page" : null, oncontextmenu: event => {
        event.preventDefault();
        tabMenu(event.currentTarget, id);
      } }, title),
      id === here ? iconButton("more", "Действия с вкладкой", event => tabMenu(event.currentTarget, id),
        { class: "tool small", "data-action": "tab-menu" })
        : null,
      iconButton("close", `Закрыть вкладку «${title}»`, () => closeTab(id), { class: "tool small", "data-action": "tab-close" }))));
}

// Once for every open board.
export function keepTab(screen) {
  const { store, view, boardId, stop } = screen;
  const known = readTabs().find(tab => tab.id === boardId);
  const write = more => {
    const tabs = readTabs();
    const tab = tabs.find(entry => entry.id === boardId);
    if (tab) {
      Object.assign(tab, more);
      saveTabs(tabs);
    }
  };
  if (!known) {
    saveTabs([...readTabs(), { id: boardId, title: store.board.title }]);
  }
  store.addEventListener("board", () => {
    write({ title: store.board.title });
    showTabs();
  }, { signal: stop.signal });
  showTabs();
  return {
    // The page shows the whole board first; the place of the tab comes after it.
    back: () => known?.camera && hasTabs() && !screen.focus && view.moveCamera(known.camera),
    close: () => write({ camera: { ...view.camera } }),
  };
}

export function startTabs() {
  showTabs();
  addEventListener("hashchange", showTabs);
  preferences.addEventListener("change", showTabs);
}

export const TAB_KEYS = [
  { code: "KeyW", alt: true, keys: "Alt + W", meaning: "закрыть вкладку доски", isOn: hasTabs, run: () => closeTab() },
  ...Array.from({ length: 9 }, (_, index) => ({ code: `Digit${index + 1}`, alt: true, isOn: hasTabs, run: () => goToTab(index + 1),
    ...(index ? {} : { keys: "Alt + 1 … 9", meaning: "к вкладке с этим номером" }) })),
];
