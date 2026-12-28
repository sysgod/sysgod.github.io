// Studio Boards page: which screen is open, and what to say when there is no way in. Spec Tools/Boards/Docs/Specs/BD-01.
import { call, hasService, loadConfig, newKey, readToken, setGuest } from "./api.mjs";
import { BoardList } from "./list.mjs";
import { BoardScreen } from "./screen.mjs";
import { closeMenu, element, field } from "./dom.mjs";
import { icon } from "./icons.mjs";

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

// #/link/<key>: a person without a login. The key is in the part of the address that browsers never send to a server.
function askGuestName(key) {
  const name = element("input", { name: "guest", maxlength: 40, placeholder: "можно не заполнять", autocomplete: "name", autofocus: true });
  const form = element("form", { class: "stack", onsubmit: async event => {
    event.preventDefault();
    const browser = localStorage.getItem("boards_guest") || newKey().slice(0, 12);
    localStorage.setItem("boards_guest", browser);
    localStorage.setItem("boards_guest_name", name.value.trim());
    setGuest(`link_${key}.${browser}.${encodeURIComponent(name.value.trim()).replaceAll(".", "%2E")}`);
    try {
      const { board } = await call("link_open", {});
      await openScreen(new BoardScreen(root, board, { onLost: showProblem, onTitle: title => {
        document.title = title;
      } }));
    } catch (error) {
      setGuest("");
      showState("Ссылка не открывается", error.status === 401 ? "Её выключили или адрес неполный. Попросите новую у того, кто её прислал."
        : error.message, again());
    }
  } }, field("Как вас зовут", name), element("button", { type: "submit", class: "primary" }, "Открыть доску"));
  name.value = localStorage.getItem("boards_guest_name") || "";
  showState("Доска студии", "Вам прислали ссылку на доску. Вход не нужен.", form);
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
  const [, linkKey] = location.hash.match(/^#\/link\/([0-9a-f]{48})$/) || [];
  if (linkKey) {
    askGuestName(linkKey);
    return;
  }
  if (!readToken()) {
    showState("Доски студии", "Здесь схемы, мудборды и разборы команды. Вход общий с трекером: войдите там один раз.", toTracker());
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
await show();
