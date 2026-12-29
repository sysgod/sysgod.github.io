// Block "sharing" on the page (spec BD-03 §7): ways in from outside, notices, a request for access, where a board opens, what may be taken.
import { call, isGuest, readToken } from "./api.mjs";
import { element, openDialog } from "./dom.mjs";
import { openEmbedDoor } from "./embed_door.mjs";
import { openInviteDoor, openLinkDoor, openTeamDoor } from "./guest_door.mjs";
import { openAccess } from "./manage.mjs";
import { guarded, sayAsked } from "./page_parts.mjs";
import { BoardScreen } from "./screen.mjs";
import { setTaking } from "./take_guard.mjs";

const SEEN = "boards_seen_places";

// ---------------------------------------------------------------- a board I may not open, or may only look at

function askForm(board, levels, done = () => {}) {
  const text = element("input", { name: "why", maxlength: 200, placeholder: "зачем, можно не писать", "aria-label": "Зачем" });
  return element("div", { class: "askform" }, text, element("div", { class: "actions" }, levels.map(([level, label]) => element("button",
    { type: "button", class: "primary", "data-ask-level": level, onclick: event => guarded(async () => {
      const answer = await call("access_ask", { board, level, text: text.value.trim() });
      sayAsked(answer);
      done();
    })(event.currentTarget) }, label))));
}

const boardInAddress = () => location.hash.match(/^#\/(b_[0-9a-f]{12})/)?.[1];

function problem({ status }, page) {
  const board = boardInAddress();
  if (![403, 404].includes(status) || !board || isGuest() || !readToken()) {
    return false;
  }
  page.showState("Доски нет", "Или она открыта не всем. Можно попросить владельца.", askForm(board, [["view", "Попросить открыть"]]),
    page.toList());
  return true;
}

// ---------------------------------------------------------------- where the board opens for somebody new

function setStart(screen) {
  const { view } = screen;
  const [x, y] = [view.camera.x + view.width / 2 / view.camera.zoom, view.camera.y + view.height / 2 / view.camera.zoom];
  return guarded(async () => {
    ({ start: screen.store.start } = await call("board_start", { board: screen.boardId, x, y, zoom: view.camera.zoom }));
  }, "Новые люди увидят сначала это место")();
}

function goToStart(screen) {
  const { store, view } = screen;
  const seen = JSON.parse(localStorage.getItem(SEEN) || "[]");
  if (!store.start || screen.focus || seen.includes(screen.boardId)) {
    return;
  }
  localStorage.setItem(SEEN, JSON.stringify([screen.boardId, ...seen].slice(0, 300)));
  const frame = store.start.frame && store.objects.get(store.start.frame);
  if (frame) {
    screen.showObject(frame);
  } else if (Number.isFinite(store.start.x)) {
    const { x, y, zoom } = store.start;
    view.flyTo({ zoom, x: x - view.width / 2 / zoom, y: y - view.height / 2 / zoom });
  }
}

export const sharingBlock = {
  name: "sharing",
  icons: { bell: "M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4", flag: "M6 21V4M6 5h12l-3 4 3 4H6" },
  routes: [
    { pattern: /^#\/link\/([0-9a-f]{48})$/, open: ([, key], page) => openLinkDoor(page, key) },
    { pattern: /^#\/invite\/([0-9a-f]{48})$/, open: ([, key], page) => openInviteDoor(page, key) },
    { pattern: /^#\/embed\/([0-9a-f]{48})(?:\?(.*))?$/, open: ([, key, query], page) => openEmbedDoor(page, key, query) },
    { pattern: /^#\/enter\/([0-9a-f]{48})$/, open: ([, key], page) => openTeamDoor(page, key) },
    { pattern: /^#\/(b_[0-9a-f]{12})\/asks$/, open: async ([, board], page) => {
      const screen = new BoardScreen(page.root, board, { onLost: page.showProblem, onTitle: title => {
        document.title = `${title} · Доски`;
      } });
      await page.openScreen(screen);
      screen.store?.board && openAccess(board, () => screen.store.hurry());
    } },
  ],
  problem,
  boardMenu: screen => {
    const { store } = screen;
    const levels = [["comment", "Комментировать"], ["edit", "Менять"]].slice(store.me.level === "comment" ? 1 : 0);
    return [
      !store.mayEdit && !isGuest() ? { name: "ask-more", icon: "edit", label: "Попросить право правки", run: () => {
        const close = openDialog("Попросить право", askForm(screen.boardId, levels, () => close()));
      } } : null,
      store.canEdit && !isGuest() ? { name: "start-here", icon: "flag", label: "Новым людям открывать отсюда",
        run: () => setStart(screen) } : null,
      store.canEdit && !isGuest() && store.start ? { name: "start-off", icon: "flag", label: "Новым людям показывать всю доску",
        run: guarded(async () => {
        await call("board_start", { board: screen.boardId, off: true });
        store.start = null;
      }, "Новые люди увидят всю доску") } : null,
    ];
  },
  start(screen) {
    const { store, boardId } = screen;
    setTaking(store.may, what => call("board_taken", { board: boardId, what }).catch(() => {}));
    queueMicrotask(() => !screen.stop.signal.aborted && goToStart(screen));
    return [{ close: () => setTaking({}, () => {}) }];
  },
};
