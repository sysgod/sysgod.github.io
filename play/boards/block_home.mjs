// Block "home" on the page (spec BD-03 §8b): state and icon on the cards, filters, many boards at once, search from anywhere, help.
import { call, isGuest, readToken } from "./api.mjs";
import { openCopy, openMove, setBoardTheme, stateName, STATES } from "./board_windows.mjs";
import { element, field, iconButton, toast } from "./dom.mjs";
import { openHelpCorner } from "./help_corner.mjs";
import { Selection } from "./list_select.mjs";
import { button, choose, guarded, iconFace, tick } from "./page_parts.mjs";
import { openSearch } from "./search_window.mjs";
import { section } from "./settings_window.mjs";

const selections = new WeakMap();
function selectionOf(list) {
  selections.has(list) || selections.set(list, new Selection(list));
  return selections.get(list);
}

function listTools(list) {
  const state = choose([["", "Любое состояние"], ...STATES.slice(1)], list.where.status || "", status => {
    list.where = { ...list.where, status };
    status || delete list.where.status;
    list.load();
  }, { "data-look": "status", "aria-label": "Состояние" });
  const select = iconButton("check", "Выбрать несколько", () => {
    const selection = selectionOf(list);
    selection.turn(!selection.isOn);
  }, { "data-action": "select" });
  return [state, select, iconButton("search", "Искать внутри досок (Ctrl + Shift + F)", () => openSearch({ query: list.filter.query }),
    { "data-action": "search-all" })];
}

// The browser sends the words of its own search field here: /boards/?q=...  (opensearch.xml)
function takeAddress(list) {
  const query = new URLSearchParams(location.search).get("q");
  if (query) {
    list.filter.query = query;
    list.searchInput.value = query;
    history.replaceState(null, "", location.pathname + location.hash);
  }
  return [];
}

// ---------------------------------------------------------------- the digest of my boards

const HOURS = Array.from({ length: 24 }, (_, hour) => [String(hour), `${String(hour).padStart(2, "0")}:00`]);
const DAYS = [["daily", "каждый день"], ["work", "по будням"], ["weekly", "по понедельникам"]];

function digestRows() {
  const box = element("div", { class: "stack", "data-part": "digest" });
  const zones = Intl.supportedValuesOf?.("timeZone") || [];
  const show = digest => {
    const save = changes => guarded(async () => show(await call("digest_set",
      { on: digest.on, hour: digest.hour < 0 ? 10 : digest.hour, zone: digest.zone, days: digest.days, news: digest.news, ...changes })))();
    box.replaceChildren(...[tick("Сводка изменений моих досок", digest.on, on => save({ on,
      ...(on ? { zone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}) }), { "data-digest": "on" }),
      digest.on ? element("div", { class: "searchfilters" }, choose(HOURS, digest.hour, hour => save({ hour: Number(hour) }),
        { "data-digest": "hour", "aria-label": "Час" }),
        choose(DAYS, digest.days, days => save({ days }), { "data-digest": "days", "aria-label": "По каким дням" })) : null,
      digest.on ? field("Часовой пояс", choose([...new Set([digest.zone, ...zones])].map(zone => [zone, zone.replaceAll("_", " ")]),
        digest.zone, zone => save({ zone }), { "data-digest": "zone" })) : null,
      tick("Новости сервиса", digest.news, news => save({ news }), { "data-digest": "news" })].filter(Boolean));
  };
  call("digest", {}).then(show).catch(() => box.remove());
  return box;
}

export const homeBlock = {
  name: "home",
  keys: [{ code: "KeyF", ctrl: true, shift: true, keys: "Ctrl + Shift + F", meaning: "искать на всех досках", run: () => openSearch(),
    isOn: () => !isGuest() }],
  listTop: takeAddress,
  listTools,
  listMarks: (list, board) => [board.status || board.label_name || board.lent ? element("span", { class: "signs" }, [
    board.status ? element("i", { class: "sign", "data-state": board.status }, stateName(board.status)) : null,
    board.label_name ? element("i", { class: "sign", "data-label": board.label,
      style: `--sign: ${/^#[0-9a-f]{6}$/i.test(board.label_color) ? board.label_color : "currentColor"}` }, board.label_name) : null,
    board.lent && list.look.shown === "lent" ? element("i", { class: "sign" }, "вам открыли") : null]) : null],
  listCard: (list, board, card) => {
    board.icon && card.querySelector("b").prepend(iconFace(board.icon));
    selectionOf(list).dress(board, card);
  },
  listMenu: (list, board) => (["edit", "manage"].includes(board.level) ? [{ name: "move", icon: "folder", label: "Перенести…",
    run: guarded(() => openMove([board], async (action, given) => {
    const { failed: [problem] } = await call("boards_bulk", { boards: [board.id], action, given });
    if (problem) {
      throw new Error(problem.reason);
    }
    toast("Доска перенесена");
    await list.load();
  })) }] : []),
  boardMenu: screen => (isGuest() ? [] : [
    screen.store.may.copy !== false ? { name: "board-copy", icon: "copy", label: "Сделать копию",
      run: guarded(() => openCopy({ ...screen.store.board, space: screen.store.about.space, level: screen.store.me.level },
      ({ id }) => {
        location.hash = `#/${id}`;
      })) } : null,
    { name: "help-corner", icon: "smart", label: "Помощь: подсказки и что нового", run: () => openHelpCorner({ screen }) }]),
  settings: ({ screen, close }) => (isGuest() || !readToken() ? [] : [section("digest", "Сводка", [digestRows()]),
    section("helpcorner", "Помощь", [element("div", { class: "actions" },
    button("Подсказки и что нового", "help-corner", () => {
      close();
      openHelpCorner({ screen });
    }), element("a", { class: "ghost", href: "../tracker/#/account" }, "Имя, почта, вход"))])]),
  start: screen => {
    setBoardTheme(screen.store.about.theme || "");
    return [{ close: () => setBoardTheme("") }];
  },
  startPage: () => addEventListener("keydown", event => {
    if (event.code === "KeyF" && (event.ctrlKey || event.metaKey) && event.shiftKey && !document.querySelector(".boardpage")
      && readToken()) {
      event.preventDefault();
      openSearch();
    }
  }),
};
