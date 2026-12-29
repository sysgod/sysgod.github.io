// Ways in without a login: a link (#/link/key), a personal invitation (#/invite/key) and the link
// of a team (#/enter/key) for somebody with a login; a board inside of another page: embed_door.mjs. A key stands after #, browsers never send that part to a server.
import { call, newKey, readToken, setGuest } from "./api.mjs";
import { element, field } from "./dom.mjs";
import { BoardScreen } from "./screen.mjs";

const GUEST = "boards_guest";
const passKey = key => `boards_pass_${key.slice(0, 12)}`;

function browserNumber() {
  const browser = localStorage.getItem(GUEST) || newKey().slice(0, 12);
  localStorage.setItem(GUEST, browser);
  return browser;
}

const linkToken = (key, name) => {
  const pass = localStorage.getItem(passKey(key));
  return `link_${key}.${browserNumber()}.${encodeURIComponent(name).replaceAll(".", "%2E")}${pass ? `.${pass}` : ""}`;
};

async function showBoard(page, board) {
  const screen = new BoardScreen(page.root, board, { onLost: page.showProblem, onTitle: title => {
    document.title = title;
  } });
  await page.openScreen(screen);
  return screen;
}

// The browser that has the right password remembers a pass for three days, never the password.
export async function openLinkDoor(page, key) {
  const name = localStorage.getItem("boards_guest_name") || "";
  setGuest(linkToken(key, name));
  try {
    const { needs, asks_name: asksName, board } = await call("link_open", {});
    if (needs === "password") {
      askPassword(page, key);
    } else if (asksName === "no") {
      await showBoard(page, board);
    } else {
      askName(page, key, { isMust: asksName === "must" || needs === "name" });
    }
  } catch (error) {
    refuse(page, error, () => openLinkDoor(page, key));
  }
}

function refuse(page, error, again) {
  setGuest("");
  page.showState("Ссылка не открывается",
    error.status === 401 ? "Её выключили, вышел срок или адрес неполный. Попросите новую у того, кто её прислал."
    : error.message, element("button", { type: "button", class: "primary", "data-action": "retry", onclick: again }, "Повторить"));
}

function askName(page, key, { isMust }) {
  const name = element("input", { name: "guest", maxlength: 40, placeholder: isMust ? "" : "можно не заполнять", autocomplete: "name",
    autofocus: true, required: isMust, value: localStorage.getItem("boards_guest_name") || "" });
  const form = element("form", { class: "stack", onsubmit: async event => {
    event.preventDefault();
    localStorage.setItem("boards_guest_name", name.value.trim());
    setGuest(linkToken(key, name.value.trim()));
    try {
      const { board } = await call("link_open", {});
      await showBoard(page, board);
    } catch (error) {
      refuse(page, error, () => openLinkDoor(page, key));
    }
  } }, field("Как вас зовут", name), element("button", { type: "submit", class: "primary" }, "Открыть доску"));
  page.showState("Доска студии", "Вам прислали ссылку на доску. Вход не нужен.", form);
}

function askPassword(page, key) {
  const password = element("input", { name: "password", type: "password", maxlength: 100, required: true, autofocus: true,
    autocomplete: "off" });
  const problem = element("p", { class: "problem", role: "alert", hidden: true });
  const form = element("form", { class: "stack", onsubmit: async event => {
    event.preventDefault();
    try {
      const { pass } = await call("link_enter", { password: password.value });
      localStorage.setItem(passKey(key), pass);
      await openLinkDoor(page, key);
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
      password.select();
    }
  } }, field("Пароль", password), problem, element("button", { type: "submit", class: "primary" }, "Войти"));
  page.showState("Доска под паролем", "Пароль знает тот, кто прислал вам ссылку. Этот браузер запомнит вход на три дня.", form);
}

// Whoever has a login gets the board into their own list; the others work as a guest of this one board.
export async function openInviteDoor(page, key) {
  const kept = localStorage.getItem(`boards_visit_${key.slice(0, 12)}`);
  const visit = async token => {
    setGuest(`visit_${token}`);
    const { board } = await call("link_open", {});
    await showBoard(page, board);
  };
  if (kept) {
    try {
      await visit(kept);
    } catch (error) {
      refuse(page, error, () => openInviteDoor(page, key));
    }
    return;
  }
  const enter = async name => {
    try {
      const answer = await call("invite_take", { secret: key, name });
      if (answer.isPerson) {
        location.hash = `#/${answer.board}`;
        return;
      }
      localStorage.setItem(`boards_visit_${key.slice(0, 12)}`, answer.visit);
      await visit(answer.visit);
    } catch (error) {
      page.showState("Приглашение не открывается", error.message, page.toList());
    }
  };
  const name = element("input", { name: "guest", maxlength: 40, autocomplete: "name", placeholder: "как написано в приглашении" });
  page.showState("Вас позвали на доску", readToken() ? "Доска появится в вашем списке."
    : "Вход не нужен: приглашение только для вас и для этого устройства.",
    element("form", { class: "stack", onsubmit: event => {
      event.preventDefault();
      enter(name.value.trim());
    } }, readToken() ? null : field("Как вас зовут", name), element("button",
      { type: "submit", class: "primary", "data-action": "take-invite" },
      "Открыть доску")));
}

export async function openTeamDoor(page, key) {
  if (!readToken()) {
    page.showState("Вас позвали в команду", "Войдите в студию и откройте эту ссылку ещё раз.",
      element("a", { class: "primary", href: "../tracker/" },
      "Войти через трекер"));
    return;
  }
  try {
    const { space } = await call("space_enter", { secret: key });
    location.hash = `#/space/${space}`;
  } catch (error) {
    page.showState("Ссылка не открывается", error.message, page.toList());
  }
}
