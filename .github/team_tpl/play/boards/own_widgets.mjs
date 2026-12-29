// Widgets somebody wrote, live on the board (catalogue "custom-widgets-safe"). Nothing runs before this person presses «Включить»; when the
// code
// changes, it is asked again. The frame has an origin of nobody and a policy without the internet; the page answers only the port it gave
// to
// its own frame, and only two short messages: "ready" and "save".
import { EXAMPLE, rowsFor, TABLES, WIDGET_LIMITS, WIDGET_RIGHTS, widgetFrame } from "./shared/own_widget.mjs";
import { THEMES } from "./shared/colors.mjs";
import { shortText } from "./shared/objects.mjs";
import { spotAt } from "./shared/widgets.mjs";
import { element, field, formDialog, toast } from "./dom.mjs";

const KEY = "boards_widgets_on";
const MOST_ON = 12;
const TELL_MS = 200;
const SAVE_MS = 500;
const hashOf = async text => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
  .map(byte => byte.toString(16).padStart(2, "0")).join("");

const readKept = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
};

export class OwnWidgets {
  constructor(screen) {
    Object.assign(this, { screen, running: new Map(), active: "" });
    this.layer = element("div", { class: "ownwidgets" });
    screen.canvas.after(this.layer);
    const { store, stop: { signal } } = screen;
    store.addEventListener("objects", () => this.changedSoon(), { signal });
    screen.canvas.addEventListener("pointerdown", () => this.activate(""), { signal });
    window.addEventListener("message", ({ source, data }) => data?.kind === "board-widget-left" && this.left(source), { signal });
    this.startKept();
  }

  close() {
    clearTimeout(this.waiting);
    [...this.running.keys()].forEach(id => this.stop(id, { isKept: true }));
    this.layer.remove();
  }

  isOn(id) {
    return this.running.has(id);
  }

  // What this person has switched on before runs again, but only the very same code.
  async startKept() {
    for (const [id, hash] of Object.entries(readKept()[this.screen.boardId] || {})) {
      const object = this.screen.store.objects.get(id);
      if (object?.type === "ownwidget" && await hashOf(object.body || "") === hash && !this.screen.stop.signal.aborted) {
        this.start(id, { isQuiet: true });
      }
    }
  }

  keep(id, hash) {
    const all = readKept();
    const board = { ...all[this.screen.boardId] };
    delete board[id];
    all[this.screen.boardId] = hash ? { ...board, [id]: hash } : board;
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch { /* a closed storage: the widget is switched on by hand next time */ }
  }

  start(id, { isQuiet = false } = {}) {
    const object = this.screen.store.objects.get(id);
    if (!object || this.running.has(id)) {
      return;
    }
    if (this.running.size >= MOST_ON) {
      toast(`Сразу работают ${MOST_ON} виджетов. Выключите лишний`);
      return;
    }
    const { port1, port2 } = new MessageChannel();
    const frame = element("iframe", { class: "ownwidget", title: object.text || "Виджет", sandbox: WIDGET_RIGHTS,
      referrerpolicy: "no-referrer",
      srcdoc: widgetFrame(object.body || ""), "data-widget": id });
    const entry = { frame, body: object.body, port: port1, told: "" };
    this.running.set(id, entry);
    port1.onmessage = ({ data }) => this.hear(id, entry, data);
    frame.addEventListener("load", () => frame.contentWindow.postMessage({ kind: "board-widget" }, "*", [port2]), { once: true });
    this.layer.append(frame);
    hashOf(object.body || "").then(hash => this.isOn(id) && this.keep(id, hash));
    isQuiet || this.activate(id);
    this.place();
  }

  // The widget tried to go to another address: it is switched off, whatever it wanted there.
  left(source) {
    const [id] = [...this.running].find(([, { frame }]) => frame.contentWindow === source) || [];
    if (id) {
      this.stop(id);
      toast("Виджет хотел уйти на другую страницу, поэтому он выключен", { isBad: true });
    }
  }

  hear(id, entry, data) {
    if (this.running.get(id) !== entry || !data || typeof data !== "object") {
      return;
    }
    if (data.kind === "ready") {
      entry.told = "";
      this.tell(id, entry);
    } else if (data.kind === "save") {
      this.saveSoon(id, entry, data.state);
    }
  }

  saveSoon(id, entry, state) {
    let text = "";
    try {
      text = JSON.stringify(state ?? null);
    } catch {
      return;
    }
    if (!this.screen.store.canEdit || !text || text.length > WIDGET_LIMITS.state) {
      return;
    }
    entry.saved = text;
    entry.saving ||= setTimeout(() => {
      entry.saving = 0;
      const { store } = this.screen;
      if (this.running.get(id) === entry && store.canEdit && store.objects.has(id) && store.objects.get(id).widgetState !== entry.saved) {
        store.edit([{ id, set: { widgetState: entry.saved } }], { isUndoable: false });
      }
    }, SAVE_MS);
  }

  changedSoon() {
    this.waiting ||= setTimeout(() => {
      this.waiting = 0;
      this.changed();
    }, TELL_MS);
  }

  changed() {
    const { objects } = this.screen.store;
    for (const [id, entry] of [...this.running]) {
      const object = objects.get(id);
      if (!object) {
        this.stop(id);
      } else if (object.body !== entry.body) {
        this.stop(id);
        toast(`Код виджета «${object.text}» поменяли. Включите его снова, если доверяете`);
      } else {
        this.tell(id, entry);
      }
    }
  }

  // Everything the widget ever learns about the board.
  tell(id, entry) {
    const { store, view } = this.screen;
    const object = store.objects.get(id);
    let state = null;
    try {
      state = JSON.parse(object.widgetState || "null");
    } catch { /* written by hand and broken: the widget begins anew */ }
    const news = { rows: rowsFor(object, store.objects), table: store.objects.get(object.widgetTable)?.text || "", state,
      canEdit: store.canEdit,
      isDark: view.theme === THEMES.dark };
    const text = JSON.stringify(news);
    if (text !== entry.told) {
      entry.told = text;
      entry.port.postMessage(news);
    }
  }

  stop(id, { isKept = false } = {}) {
    const entry = this.running.get(id);
    if (!entry) {
      return;
    }
    entry.port.close();
    entry.frame.remove();
    clearTimeout(entry.saving);
    this.running.delete(id);
    isKept || this.keep(id, "");
    this.active = this.active === id ? "" : this.active;
  }

  // Only the widget somebody works in takes the pointer; over the others the board is moved as everywhere.
  activate(id) {
    this.active = id;
    this.running.forEach(({ frame }, own) => frame.classList.toggle("is-active", own === id));
  }

  place() {
    const { store, view } = this.screen;
    this.running.forEach(({ frame }, id) => {
      const object = store.objects.get(id);
      if (!object) {
        return;
      }
      const [left, top] = view.toScreen(object.x, object.y);
      const { zoom } = view.camera;
      frame.hidden = left > view.width || top > view.height || left + object.width * zoom < 0 || top + object.height * zoom < 0;
      Object.assign(frame.style, { width: `${object.width}px`, height: `${object.height}px`,
        transform: `translate(${left}px, ${top}px) scale(${zoom})` });
    });
  }
}

// ---------------------------------------------------------------- the window with the code, the hands

export function openWidgetForm(screen, object = null) {
  const { store, tools } = screen;
  const tables = [...store.objects.values()].filter(thing => TABLES.includes(thing.type));
  const chosen = tools.selected.find(thing => TABLES.includes(thing.type));
  const code = element("textarea", { name: "body", rows: 12, class: "codearea", spellcheck: "false", required: true,
    maxlength: WIDGET_LIMITS.body });
  code.value = object?.body || EXAMPLE;
  const joined = object ? object.widgetTable : chosen?.id || tables[0]?.id;
  formDialog(object ? "Код виджета" : "Свой виджет", [
    field("Название", element("input", { name: "name", maxlength: WIDGET_LIMITS.name, value: object?.text || "Таблица столбцами",
      required: true })),
    field("Таблица доски", element("select", { name: "table" }, element("option", { value: "" }, "Без таблицы"), tables.map(table =>
      element("option", { value: table.id, selected: table.id === joined }, shortText(table, 60))))),
    field("Код страницы: HTML, стили и скрипт", code),
    element("p", { class: "muted" },
      "Виджет работает в закрытой рамке: без интернета и без входа в студию. От доски он получает только строки этой таблицы "
      + "и то, что сам сохранил. board.onData(({ rows, state }) => …) приносит их, board.save(state) сохраняет для всех."),
  ], object ? "Сохранить" : "Положить на доску", ({ name, table, body }) => {
    const set = { text: name.trim(), body, widgetTable: table || null };
    if (object) {
      store.edit([{ id: object.id, set: { ...set, ...(body === object.body ? {} : { widgetState: null }) } }]);
      return;
    }
    const made = tools.addWidget("ownwidget", Object.fromEntries(Object.entries(set).filter(([, value]) => value !== null)));
    made && screen.ownWidgets.start(made.id);
  }, { wide: true });
}

export const ownHands = {
  tap(tools, object, world) {
    const { ownWidgets } = tools.screen;
    if (ownWidgets.isOn(object.id)) {
      ownWidgets.activate(object.id);
    } else if (spotAt(object, ...world, tools.store.objects)?.kind === "run") {
      ownWidgets.start(object.id);
    }
    return true;
  },
  type: () => true,
  cursor: (tools, object, world) => (spotAt(object, ...world, tools.store.objects)?.kind === "run" ? "pointer" : "move"),
  size: (object, set) => ({ ...set, width: Math.max(200, Math.round(set.width)), height: Math.max(140, Math.round(set.height)) }),
  buttons(bar, object) {
    const { ownWidgets, view } = bar.screen;
    return [ownWidgets.isOn(object.id) ? bar.button("pause", "Выключить виджет", () => {
      ownWidgets.stop(object.id);
      view.invalidate();
    }, { "data-action": "widget-off" }) : bar.button("play", "Включить виджет", () => ownWidgets.start(object.id),
      { "data-action": "widget-on" }),
    bar.button("code", "Код и таблица", () => openWidgetForm(bar.screen, object), { "data-action": "widget-code" })];
  },
};
