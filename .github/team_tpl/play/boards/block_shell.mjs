// Block "shell": the page as an app, on a phone, on a big screen (spec BD-03).
import { installFiles } from "./shared/install_policy.mjs";
import { call, isGuest } from "./api.mjs";
import { setBoardTheme } from "./board_windows.mjs";
import { coverNode, openBoardInfo } from "./board_info.mjs";
import { openClaim, openConnect, openDisplay, openSend } from "./display.mjs";
import { element, openDialog, saveFile, toast } from "./dom.mjs";
import { install, installHint, isInstalled, notifications, startApp } from "./install.mjs";
import { preferences } from "./preferences.mjs";
import { section, switchRow } from "./settings_window.mjs";
import { hasTabs, keepTab, startTabs, TAB_KEYS } from "./tabs.mjs";

const WORDS = { on: "Включены на этом устройстве", off: "Выключены", blocked: "Запрещены в настройках браузера",
  missing: "Этот браузер их не умеет" };
const TELL_AGAIN_MS = 30 * 60000;
const isPhone = () => matchMedia("(max-width: 700px)").matches;
const page = { isInstallable: false, refresh: null };

function noticeRow(refresh) {
  const input = element("input", { type: "checkbox", role: "switch", disabled: true, "data-setting": "notifications",
    onchange: async () => {
    input.disabled = true;
    try {
      await (input.checked ? notifications.turnOn(call) : notifications.turnOff(call));
    } catch (error) {
      toast(error.message, { isBad: true });
    }
    refresh();
  } });
  const about = element("small", { class: "muted" }, "Смотрю…");
  notifications.state().then(state => {
    input.checked = state === "on";
    input.disabled = state === "blocked" || state === "missing";
    about.textContent = WORDS[state];
  });
  return element("label", { class: "check settingrow" }, input, element("span", {}, "Уведомления", about));
}

function openInstallFiles() {
  const files = installFiles(location.href.split("#")[0]);
  openDialog("Поставить на все компьютеры", element("div", { class: "settings" },
    element("p", {}, "Эти файлы применяет тот, кто следит за компьютерами студии. "
      + "После них Доски сами появятся приложением в Chrome и Edge."),
    element("ul", { class: "installfiles" }, files.map(({ name, system, about, text }) => element("li", {},
      element("div", {}, element("b", {}, `${system}: ${name}`), element("small", { class: "muted" }, about)),
      element("button", { type: "button", class: "ghost", "data-file": name, onclick: () =>
        saveFile(name, new Blob([text], { type: "text/plain" })) },
        "Скачать"))))));
}

function appRows({ refresh, close }) {
  const hint = installHint();
  return [
    noticeRow(refresh),
    isInstalled() ? element("p", { class: "muted" }, "Доски стоят на этом устройстве приложением.")
      : page.isInstallable ? element("div", { class: "actions" },
        element("button", { type: "button", class: "primary", "data-action": "install",
        onclick: async () => {
          await install();
          refresh();
        } }, "Установить приложением"))
        : element("p", { class: "muted" }, hint || "Поставить приложением: меню браузера, «Установить»."),
    isPhone() ? null : element("label", { class: "check settingrow" }, element("input",
      { type: "checkbox", role: "switch", checked: hasTabs(), "data-setting": "hasTabs",
      onchange: event => preferences.set("hasTabs", event.target.checked) }), element("span", {}, "Открытые доски вкладками")),
    isPhone() ? null : element("div", { class: "actions" }, element("button",
      { type: "button", class: "ghost", "data-action": "install-files",
      onclick: () => {
        close();
        openInstallFiles();
      } }, "На все компьютеры студии")),
  ];
}

export const shellBlock = {
  name: "shell",
  icons: {
    about: "M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18zM12 11v5M12 7.500v.5",
    screen: "M3 5h18v11H3zM8 20h8M12 16v4",
  },
  keys: TAB_KEYS,
  settings: ({ screen, refresh, close }) => [
    section("page", "Доска", [switchRow("checksSpelling", "Проверять орфографию", "подчёркивает браузер"),
      isPhone() ? null : switchRow("isBig", "Крупно, для большого экрана", "панель внизу, сразу перо", { run: () => screen?.showBig() })]),
    section("hands", "Телефон и перо", [switchRow("viewsFirst", "На телефоне сначала смотреть", "менять доску после «Править»"),
      switchRow("fingersMove", "Рисует только перо", "пальцы двигают доску, ладонь не мешает")]),
    isGuest() ? null : section("app", "Приложение", appRows({ refresh, close }))],
  boardMenu: screen => [
    { name: "about", icon: "about", label: "О доске", run: () => openBoardInfo(screen.boardId,
      { pictures: [...screen.store.objects.values()].filter(object => object.type === "picture" && object.file), onTheme: setBoardTheme }) },
    isGuest() ? null : { name: "display", icon: "screen", label: "Показать на большом экране",
      run: () => openSend(screen.boardId, screen.store.mayEdit) },
    screen.store.canEdit && isPhone() ? { name: "only-view", icon: "eye", label: "Только смотреть", run: () => screen.setViewing(true) }
      : null,
  ],
  listMenu: (list, board) => [{ name: "about", icon: "about", label: "О доске", run: () => openBoardInfo(board.id, { onChange: () => list.load() }) }],
  listFace: (list, board) => (board.cover ? [coverNode(board.cover)] : []),
  routes: [
    { pattern: /^#\/display$/, open: (_, given) => openDisplay(given) },
    { pattern: /^#\/connect\/(\d{6})$/, open: ([, code], given) => openConnect(given, code) },
    { pattern: /^#\/claim\/([0-9a-f]{48})$/, open: ([, claim], given) => openClaim(given, claim) },
  ],
  start(screen) {
    const { store, tools } = screen;
    const isOnDisplay = !!screen.isBig;
    screen.showBig = () => {
      const isBig = (isOnDisplay || preferences.get("isBig")) && !isPhone();
      screen.page.classList.toggle("big", isBig);
      if (isBig && store.canEdit) {
        tools.setTool("pen");
      }
    };
    store.isViewing = isPhone() && preferences.get("viewsFirst") && store.mayEdit && store.objects.size > 0 && !isOnDisplay;
    tools.addEventListener("firstpen", () => toast("Рисует перо, пальцы двигают доску. Выключить: Профиль и настройки"),
      { signal: screen.stop.signal });
    const tab = isGuest() ? null : keepTab(screen);
    // Tools and the whole board are shown right after the blocks have started.
    queueMicrotask(() => {
      if (!screen.stop.signal.aborted) {
        screen.showBig();
        tab?.back();
      }
    });
    return [{ close: () => tab?.close() }];
  },
  startPage() {
    startApp({
      onInstallable: isPossible => {
        page.isInstallable = isPossible;
      },
      onUpdate: reload => {
        const tell = () => toast("Вышла новая версия досок", { action: "Обновить", onAction: reload });
        tell();
        setInterval(tell, TELL_AGAIN_MS);
      },
    });
    startTabs();
    return [];
  },
};
