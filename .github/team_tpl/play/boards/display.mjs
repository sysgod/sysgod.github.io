// The big screen of a meeting room, address #/display (spec BD-03). Nobody signs in on it: it shows a code, a person sends a board to it
// from their own device. Without a touch for some minutes the board leaves the screen by itself. Server: Tools/Boards/core/displays.mjs.
import { qrMatrix, qrPath } from "./shared/qr.mjs";
import { call, readToken, setGuest } from "./api.mjs";
import { element, field, formDialog, iconButton, openDialog, timeAgo, toast } from "./dom.mjs";
import { BoardScreen } from "./screen.mjs";

const KEY = "boards_display";
const CLAIM_KEY = "boards_display_claim";
const ASK_MS = 3000;
const ASK_SLOWLY_MS = 15000;
const FAST_FOR_MS = 600000;
const WARN_S = 60;
const SPACE = "http://www.w3.org/2000/svg";
const pageAddress = hash => `${location.href.split("#")[0]}#/${hash}`;

export function qrNode(text, label) {
  const matrix = qrMatrix(text);
  const picture = document.createElementNS(SPACE, "svg");
  picture.setAttribute("viewBox", `-4 -4 ${matrix.length + 8} ${matrix.length + 8}`);
  picture.setAttribute("class", "qr");
  picture.setAttribute("role", "img");
  picture.setAttribute("aria-label", label);
  picture.dataset.text = text;
  const path = document.createElementNS(SPACE, "path");
  path.setAttribute("d", qrPath(matrix));
  picture.append(path);
  return picture;
}

class Display {
  constructor(page) {
    this.page = page;
    this.state = null;
    this.shownBoard = "";
    this.touchedAt = Date.now();
    this.startedAt = Date.now();
    this.stop = new AbortController();
    for (const name of ["pointerdown", "pointermove", "keydown", "wheel"]) {
      addEventListener(name, () => this.touch(), { signal: this.stop.signal, capture: true, passive: true });
    }
    addEventListener("hashchange", () => this.close(), { signal: this.stop.signal });
    this.ticking = setInterval(() => this.tick(), 1000);
  }

  close() {
    this.stop.abort();
    clearInterval(this.ticking);
    clearTimeout(this.asking);
    document.querySelector(".idlewarning")?.remove();
    document.body.classList.remove("ondisplay");
  }

  touch() {
    this.touchedAt = Date.now();
    this.warning?.remove();
    this.warning = null;
  }

  async start() {
    document.body.classList.add("ondisplay");
    document.title = "Большой экран · Доски";
    const known = localStorage.getItem(KEY);
    if (known) {
      setGuest(`display_${known}`);
    }
    await this.ask({ isFirst: true });
  }

  async ask({ isFirst = false } = {}) {
    clearTimeout(this.asking);
    try {
      if (!localStorage.getItem(KEY)) {
        setGuest("");
        const { secret } = await call("display_start", {});
        localStorage.setItem(KEY, secret);
        setGuest(`display_${secret}`);
      }
      const state = await call("display_state", {});
      if (this.stop.signal.aborted) {
        return;
      }
      await this.take(state);
    } catch (error) {
      if (this.stop.signal.aborted) {
        return;
      }
      // Somebody switched the screen off: it begins again as a new one.
      if (error.status === 401 && localStorage.getItem(KEY)) {
        localStorage.removeItem(KEY);
        this.state = null;
        this.asking = setTimeout(() => this.ask({ isFirst: true }), 500);
        return;
      }
      if (isFirst || !this.shownBoard) {
        this.page.showState("Нет связи с досками", error.message);
      }
    }
    const pause = Date.now() - Math.max(this.startedAt, this.touchedAt) < FAST_FOR_MS && !this.shownBoard ? ASK_MS : ASK_SLOWLY_MS;
    this.asking = setTimeout(() => this.ask(), pause);
  }

  async take(state) {
    const before = this.state;
    this.state = state;
    const wanted = `${state.board}/${state.level}`;
    if (state.board && this.shownBoard !== wanted) {
      this.shownBoard = wanted;
      this.touch();
      await this.showBoard();
    } else if (!state.board && (this.shownBoard || !before || before.code !== state.code || before.isPaired !== state.isPaired
      || !document.querySelector(".displaywait"))) {
      this.shownBoard = "";
      this.showWaiting();
    }
  }

  // ---------------------------------------------------------------- waiting for a board

  showWaiting() {
    const { state, page } = this;
    this.screen?.close();
    this.screen = null;
    document.querySelectorAll(".layer").forEach(layer => layer.remove());
    const code = `${state.code.slice(0, 3)} ${state.code.slice(3)}`;
    page.root.replaceChildren(element("div", { class: "displaywait" },
      element("h1", {}, state.isPaired ? state.name : "Большой экран"),
      element("div", { class: "displaycode" }, qrNode(pageAddress(`connect/${state.code}`), "Адрес этого экрана"),
        element("div", {}, element("p", {}, "Код экрана"), element("output", { "data-code": state.code }, code),
          element("p", { class: "muted" }, "Наведите телефон или откройте доску на компьютере: меню, «Показать на большом экране»."))),
      element("div", { class: "actions" },
        state.isPaired ? element("button", { type: "button", class: "primary", "data-action": "display-new", onclick: () =>
          this.startNew() },
          "Новая доска") : null,
        element("button", { type: "button", class: "ghost", "data-action": "fullscreen",
          onclick: () => document.documentElement.requestFullscreen?.().catch(() => {}) }, "На весь экран"),
        state.isPaired && state.sets_idle ? element("button", { type: "button", class: "ghost", "data-action": "display-idle",
          onclick: () => this.openIdle() }, `Ждать без касаний: ${state.idle} мин`) : null)));
  }

  openIdle() {
    const input = element("input", { name: "idle", type: "number", min: 1, max: 240, value: this.state.idle, required: true });
    formDialog("Сколько ждать без касаний", [field("Минут", input)], "Сохранить", async ({ idle }) => {
      await call("display_idle", { idle: Number(idle) });
      this.state = null;
      await this.ask();
    });
  }

  async startNew() {
    try {
      const { board, claim } = await call("display_new", {});
      sessionStorage.setItem(CLAIM_KEY, JSON.stringify({ board, claim }));
      await this.ask();
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  }

  // ---------------------------------------------------------------- a board on the screen

  get claim() {
    const kept = JSON.parse(sessionStorage.getItem(CLAIM_KEY) || "null");
    return kept?.board === this.state?.board ? kept.claim : "";
  }

  async showBoard() {
    document.querySelector(".displaybar")?.remove();
    this.screen?.close();
    this.screen = new BoardScreen(this.page.root, this.state.board, { onTitle: () => {}, onLost: () => {
      this.shownBoard = "";
      this.ask();
    } });
    this.screen.isBig = true;
    await this.page.openScreen(this.screen);
    this.screen.page?.append(element("div", { class: "displaybar" },
      this.claim ? element("button", { type: "button", class: "primary", "data-action": "display-save", onclick: () => this.openSave() },
        "Забрать себе") : null,
      element("button", { type: "button", class: "ghost", "data-action": "display-end", onclick: () => this.askEnd() }, "Закончить")));
  }

  openSave() {
    const address = pageAddress(`claim/${this.claim}`);
    const letter = `mailto:?subject=${encodeURIComponent("Доска со встречи")}&body=${encodeURIComponent(`Забрать доску себе: ${address}`)}`;
    openDialog("Забрать доску себе", element("div", { class: "savedisplay" },
      element("p", {}, "Наведите телефон, на котором вы вошли в студию. Кто первый, тот и владелец. Код действует сутки."),
      qrNode(address, "Адрес, чтобы забрать доску"), element("a", { class: "ghost", href: letter, "data-action": "display-mail" },
        "Письмом")));
  }

  askEnd() {
    const isLoose = !!this.claim;
    const close = openDialog("Закончить?", [element("p", {}, isLoose
      ? "Доска уйдёт с экрана. Если её никто не заберёт за 14 дней, она окажется в корзине."
        : "Доска уйдёт с этого экрана, сама она останется."),
    element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "display-end-yes",
      onclick: () => {
      close();
      this.end();
    } }, "Закончить"), isLoose ? element("button", { type: "button", class: "ghost", onclick: () => {
      close();
      this.openSave();
    } }, "Сначала забрать") : null)]);
  }

  async end() {
    sessionStorage.removeItem(CLAIM_KEY);
    this.screen?.tools?.commitText();
    await this.screen?.store?.exchange().catch(() => {});
    await call("display_end", {}).catch(error => toast(error.message, { isBad: true }));
    await this.ask();
  }

  tick() {
    if (!this.shownBoard || !this.state) {
      return;
    }
    const left = Math.ceil(this.state.idle * 60 - (Date.now() - this.touchedAt) / 1000);
    if (left > WARN_S) {
      return;
    }
    if (left <= 0) {
      this.touch();
      this.end();
      return;
    }
    if (!this.warning) {
      this.warning = element("div", { class: "idlewarning", role: "alertdialog", "aria-label": "Вы ещё здесь?" },
        element("h2", {}, "Вы ещё здесь?"),
        element("p", {}), element("button", { type: "button", class: "primary" }, "Остаться"));
      document.body.append(this.warning);
    }
    this.warning.querySelector("p").textContent = `Доска закроется через ${left} с. Коснитесь экрана, чтобы остаться.`;
  }
}

export async function openDisplay(page) {
  const display = new Display(page);
  window.boardsDisplay = display;   // for the gates
  await display.start();
}

// ---------------------------------------------------------------- the other side: the person who sends a board

function screenRow(display, boardId, canEdit, refresh, close) {
  const run = async (operation, given, message) => {
    try {
      await call(operation, given);
      toast(message);
      refresh();
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  };
  const set = given => run("display_set", { display: display.id, ...given }, "Сохранено");
  const idle = element("input", { type: "number", min: 1, max: 240, value: display.idle, "aria-label": "Минут без касаний",
    "data-idle": display.id,
    onchange: () => set({ idle: Number(idle.value) }) });
  const allows = element("input", { type: "checkbox", checked: display.sets_idle, "data-setsidle": display.id,
    onchange: () => set({ sets_idle: allows.checked }) });
  return element("li", { "data-display": display.id }, element("div", { class: "displayrow" },
    element("div", {}, element("b", {}, display.name), element("small", { class: "muted" }, display.board
      ? `сейчас: ${display.title || "закрытая доска"}` : `свободен, на связи ${timeAgo(display.seen)}`)),
    element("button", { type: "button", class: "primary", "data-action": "send-here", onclick: async () => {
      await run("display_send", { board: boardId, display: display.id, can_edit: canEdit() }, `Доска на экране «${display.name}»`);
      close();
    } }, "Показать"),
    iconButton("trash", `Отключить «${display.name}»`, () => run("display_set", { display: display.id, off: true }, "Экран отключён"),
      { "data-action": "display-off" })),
  element("div", { class: "displayidle" }, element("label", {}, "Убирать доску без касаний через ", idle, " мин"),
    element("label", { class: "settingrow" }, allows, element("span", {}, "Можно менять на самом экране"))));
}

export function openSend(boardId, mayEdit) {
  const list = element("ul", { class: "displays" });
  const code = element("input", { inputmode: "numeric", autocomplete: "off", maxlength: 7, placeholder: "482 913", name: "code",
    autofocus: true });
  const name = element("input", { maxlength: 40, placeholder: "Переговорка", name: "name" });
  const canEdit = element("input", { type: "checkbox", checked: mayEdit, disabled: !mayEdit, name: "canedit" });
  const problem = element("p", { class: "problem", role: "alert", hidden: true });
  const form = element("form", { class: "stack", onsubmit: async event => {
    event.preventDefault();
    problem.hidden = true;
    try {
      await call("display_send", { board: boardId, screen_code: code.value, can_edit: canEdit.checked, ...(name.value.trim()
        ? { name: name.value.trim() } : {}) });
      toast("Доска на экране");
      close();
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
    }
  } }, element("p", { class: "muted" }, `На большом экране откройте ${pageAddress("display")}, он покажет код.`),
    field("Код с экрана", code),
  field("Название экрана", name), element("label", { class: "settingrow" }, canEdit,
    element("span", {}, "С экрана можно писать на доске")), problem,
  element("div", { class: "actions" }, element("button", { type: "submit", class: "primary" }, "Показать")));
  const refresh = async () => {
    const { displays } = await call("displays", {}).catch(() => ({ displays: [] }));
    list.replaceChildren(...displays.map(display => screenRow(display, boardId, () => canEdit.checked, refresh, () => close())));
  };
  const close = openDialog("Показать на большом экране", [list, form]);
  refresh();
}

const needsLogin = page => {
  if (readToken()) {
    return false;
  }
  page.showState("Нужно войти", "Войдите в трекере на этом устройстве и откройте адрес ещё раз.",
    element("a", { class: "primary", href: "../tracker/" }, "Войти через трекер"));
  return true;
};

// #/connect/<code>: a phone read the code of the screen; which board goes there?
export async function openConnect(page, code) {
  if (needsLogin(page)) {
    return;
  }
  try {
    const { boards } = await call("boards", {});
    const sorted = [...boards].sort((first, second) => second.opened - first.opened || second.updated - first.updated).slice(0, 40);
    const send = async board => {
      try {
        await call("display_send", { board: board.id, screen_code: code, can_edit: ["edit", "manage"].includes(board.level) });
        page.showState("Доска на экране", `«${board.title}»`, page.toList());
      } catch (error) {
        toast(error.message, { isBad: true });
      }
    };
    page.root.replaceChildren(element("div", { class: "connectpage" }, element("h1", {}, "Какую доску показать?"),
      element("ul", { class: "rows" }, sorted.map(board => element("li", {},
        element("button", { type: "button", class: "row", "data-board": board.id,
        onclick: () => send(board) }, element("b", {}, board.title), element("span", { class: "muted" }, board.project || "")))))));
  } catch (error) {
    page.showProblem({ status: error.status, message: error.message });
  }
}

export async function openClaim(page, claim) {
  if (needsLogin(page)) {
    return;
  }
  try {
    const { board } = await call("display_claim", { claim });
    location.replace(`#/${board}`);
  } catch (error) {
    page.showState("Доску не забрать", error.message, page.toList());
  }
}
