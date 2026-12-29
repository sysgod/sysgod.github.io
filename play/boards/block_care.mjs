// Block "care" on the page (spec BD-03): the common talk of a board, why it cannot be changed, checks of the page, a report of an error,
// the
// state of the service, a board for one day, the year of a person, how many things there are.
import { isGuest, readToken } from "./api.mjs";
import { openBugWindow } from "./bug_window.mjs";
import { chatPanel, startChat } from "./chat_panel.mjs";
import { openCounts, warnOfLimit } from "./chosen_counts.mjs";
import { dayOffer, dayStrip, keepOffer, openDay } from "./day_board.mjs";
import { iconButton, toast } from "./dom.mjs";
import { button } from "./page_parts.mjs";
import { openHealth, watchHealth } from "./page_health.mjs";
import { watchPage } from "./page_log.mjs";
import { BoardScreen } from "./screen.mjs";
import { sparing } from "./sparing.mjs";
import { openStatePage, watchWorks } from "./state_page.mjs";
import { whySign } from "./why_window.mjs";
import { openYear, yearStrip } from "./year_window.mjs";

const mayReport = () => !isGuest() && !!readToken();
const health = screen => openHealth(screen, { onReport: mayReport() ? () => openBugWindow(screen) : null });

export const careBlock = {
  name: "care",
  icons: { chat: "M4 5h13v9H9l-5 4zM20 9v11l-4-3h-6",
    bug: "M8 9h8v6a4 4 0 0 1-8 0zM9 9a3 3 0 0 1 6 0M4 8l4 2M20 8l-4 2M3 14h5M16 14h5M5 20l3-3M19 20l-3-3",
    send: "M4 12L20 4l-5 16-4-7z", pulse: "M3 12h4l3-7 4 14 3-7h4" },
  panels: { chat: { title: "Разговор доски", build: chatPanel } },
  routes: [{ pattern: /^#\/state$/, open: openStatePage }, { pattern: /^#\/day$/, open: openDay },
    { pattern: /^#\/(b_[0-9a-f]{12})\/chat$/, open: async ([, board], page) => {
      const screen = new BoardScreen(page.root, board, { onLost: page.showProblem, onTitle: title => {
        document.title = `${title} · Доски`;
      } });
      await page.openScreen(screen);
      screen.store?.board && screen.side.open("chat");
    } }],
  signInWays: () => [dayOffer()],
  startPage: () => {
    watchPage();
    sparing.show();
    watchWorks();
  },
  listTop: list => {
    const strips = [keepOffer(), yearStrip()].filter(Boolean);
    queueMicrotask(() => list.root.querySelector(".listbar")?.after(...strips));
    return [];
  },
  top: screen => [...whySign(screen), iconButton("chat", "Разговор доски", () => screen.side.toggle("chat"),
    { "data-side": "chat", "aria-pressed": String(screen.side?.kind === "chat"), class: "tool wideonly" })],
  boardMenu: screen => [
    { name: "chat", icon: "chat", label: "Разговор доски", run: () => screen.side.open("chat") },
    { name: "counts", icon: "rows", label: "Сколько вещей и сколько поместится", run: () => openCounts(screen) },
    { name: "health", icon: "pulse", label: "Проверка страницы", run: () => health(screen) },
    mayReport() ? { name: "bug", icon: "bug", label: "Сообщить об ошибке", run: () => openBugWindow(screen) } : null,
  ],
  objectMenu: (screen, chosen) => [chosen.length > 1 || chosen[0]?.type === "frame"
    ? { name: "counts", icon: "rows", label: `Выбрано: ${chosen.length}. Сколько чего`, run: () => openCounts(screen) } : null],
  helpEntries: ({ screen, close }) => [button("Проверка страницы", "help-health", () => {
    close();
    health(screen);
  }), mayReport() ? button("Сообщить об ошибке", "help-bug", () => {
    close();
    openBugWindow(screen);
  }) : null, mayReport() ? button("Мой год на досках", "help-year", () => {
    close();
    openYear();
  }) : null, button("Состояние сервиса", "help-state", () => {
    close();
    location.hash = "#/state";
  })].filter(Boolean),
  start(screen) {
    const { signal } = screen.stop;
    sparing.addEventListener("change", () => screen.view.resize(), { signal });
    const strip = dayStrip(screen);
    const watch = watchHealth(screen, ms => toast(`Доска рисуется медленно: ${Math.round(ms)} мс на кадр`,
      { action: "Что сделать", onAction: () => health(screen) }));
    const warn = warnOfLimit(screen);
    screen.store.addEventListener("objects", warn, { signal });
    return [startChat(screen), watch, { close: () => strip?.remove() }];
  },
};
