// Studio Boards page: which screen is open, and what to say when there is no way in. Spec Tools/Boards/Docs/Specs/BD-01.
import { hasService, loadConfig, readToken, setGuest } from "./api.mjs";
import { BoardList } from "./list.mjs";
import { BoardScreen } from "./screen.mjs";
import { closeMenu, element } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { collect, isTaken } from "./blocks.mjs";
import "./block_list.mjs";

const root = document.getElementById("app");
let current = null;

function showState(title, text, ...actions) {
  root.replaceChildren(element("div", { class: "state whole" }, icon("board", 44), element("h1", {}, title), element("p", {}, text),
    element("div", { class: "actions" }, actions)));
}

const toTracker = () => element("a", { class: "primary", href: "../tracker/" }, "Войти через трекер");
const again = () => element("button", { type: "button", class: "primary", "data-action": "retry", onclick: async () => {
  await loadConfig().catch(() => {});
  show();
} }, "Повторить");
const toList = () => element("a", { class: "ghost", href: "#/" }, "Все доски");

function showProblem({ status, message }) {
  current?.close();
  current = null;
  document.querySelectorAll(".layer").forEach(layer => layer.remove());
  if (isTaken("problem", { status, message }, page)) {
    return;
  }
  if (status === 401) {
    showState("Нужно войти", "Ключ этого браузера не подошёл. Войдите в трекере ещё раз, доски откроются с тем же входом.", toTracker());
  } else if (status === 403) {
    showState("Нет доступа", `${message}. Доступ даёт владелец студии в трекере.`, toTracker());
  } else if (status === 404) {
    showState("Доски нет", "Возможно, ссылка неполная или доску удалили навсегда.", toList());
  } else if (status === 410) {
    showState("Доска в корзине", "Вернуть её можно в списке досок: кнопка «Корзина».", toList());
  } else if (!status || status >= 500 || status === 429) {
    showState("Нет связи с досками", "Проверьте интернет. То, что вы успели изменить, лежит в этом браузере и отправится само.", again());
  } else {
    showState("Доска не открылась", message, again(), toList());
  }
}

async function openScreen(screen) {
  current = screen;
  try {
    await screen.open();
  } catch (error) {
    if (current !== screen) {
      return;
    }
    if (error.status === undefined) {
      console.error(error);
    }
    showProblem({ status: error.status, message: error.message });
  }
}

// What a block may do with the page of its own address.
const page = { root, showState, showProblem, openScreen, toList, show };

async function show() {
  current?.close();
  current = null;
  closeMenu();
  document.querySelectorAll(".layer").forEach(layer => layer.remove());
  document.title = "Доски студии";
  if (!hasService("api")) {
    showState("Доски ещё не подключены", "В config.json рядом со страницей нет адреса сервиса.", again());
    return;
  }
  setGuest("");
  for (const { pattern, open } of collect("routes")) {
    const match = location.hash.match(pattern);
    if (match) {
      await open(match, page);
      return;
    }
  }
  if (!readToken()) {
    showState("Доски студии", "Здесь схемы, мудборды и разборы команды. Вход общий с трекером: войдите там один раз.", toTracker(),
      ...collect("signInWays"));
    return;
  }
  const [, boardId, focus] = location.hash.match(/^#\/(b_[0-9a-f]{12})(?:\/(o_[0-9a-f]{12}))?$/) || [];
  const screen = boardId ? new BoardScreen(root, boardId, { focus, onLost: showProblem, onTitle: title => {
    document.title = `${title} · Доски`;
  } }) : new BoardList(root, { onLost: showProblem });
  await openScreen(screen);
}

window.addEventListener("hashchange", show);
window.addEventListener("storage", event => {
  if (event.key === "studio_token") {
    show();
  }
});

try {
  await loadConfig();
} catch (error) {
  // Without config.json there is no address; show() says so and offers to try again.
}
collect("startPage", page);
await show();
