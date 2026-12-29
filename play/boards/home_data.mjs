// Rows that live on another board. A view here only points at them (`home` = that board), so there is one truth: they are read and written
// there, with the rights this person has there. This module keeps that board open in the background and shows its rows among the objects
// of this one (store.linked). Who may not open it sees «нет доступа» and can ask for it.
import { sayAsked } from "./page_parts.mjs";
import { call } from "./api.mjs";
import { closeMenu, element, formDialog, timeAgo, toast } from "./dom.mjs";
import { homeState } from "./shared/draw_records.mjs";
import { BOARD_RULES } from "./shared/objects.mjs";
import { BoardStore } from "./store.mjs";

const RETRY_MS = 60000;

// The other board, looked at from here: it is asked for news as often as a board where people work together.
class HomeStore extends BoardStore {
  pollDelay() {
    return this.isOffline || document.hidden ? super.pollDelay() : BOARD_RULES.pollTogetherMs;
  }
}

const isWanted = (object, sources) => object.type === "records" ? sources.has(object.id) : object.type === "record"
  ? sources.has(object.source) : object.type === "comment" && object.part === "record";

export class HomeData {
  constructor(screen) {
    this.screen = screen;
    this.store = screen.store;
    this.homes = new Map();
    this.owners = new Map();   // id of a foreign object -> its store
    this.store.linked = this;
    this.store.addEventListener("objects", () => this.look(), { signal: screen.stop.signal });
    this.look();
  }

  get(id) {
    return this.owners.get(id)?.objects.get(id);
  }

  ids() {
    return [...this.owners.keys()];
  }

  // Which boards are pointed at now. One that nobody points at any more is closed.
  look() {
    const wanted = new Map();
    for (const object of this.store.objects.values()) {
      if (object.home && object.home !== this.store.boardId && ["dataview", "task"].includes(object.type)) {
        const sources = wanted.get(object.home) || new Set();
        wanted.set(object.home, sources);
        sources.add(object.source || object.record);
      }
    }
    for (const home of this.homes.keys()) {
      if (!wanted.has(home)) {
        this.homes.get(home).store?.close();
        clearTimeout(this.homes.get(home).timer);
        this.homes.delete(home);
      }
    }
    for (const [home, asked] of wanted) {
      const known = this.homes.get(home);
      const mark = [...asked].sort().join();
      if (!known) {
        this.homes.set(home, { asked, mark, store: null });
        this.openHome(home);
      } else if (known.mark !== mark) {
        Object.assign(known, { asked, mark });
        this.follow(home, null);
      }
    }
  }

  async openHome(home) {
    const entry = this.homes.get(home);
    homeState.set(home, "loading");
    const store = new HomeStore(home);
    store.cursor = null;
    try {
      await store.open();
    } catch (error) {
      store.close();
      homeState.set(home, error.isOffline ? "loading" : "closed");
      this.redraw();
      // The owner may let the person in while the page is open.
      entry.timer = setTimeout(() => this.homes.get(home) === entry && this.openHome(home), RETRY_MS);
      return;
    }
    if (this.homes.get(home) !== entry || this.screen.stop.signal.aborted) {
      store.close();
      return;
    }
    entry.store = store;
    homeState.set(home, "open");
    store.addEventListener("objects", ({ detail }) => this.follow(home, detail.ids));
    store.addEventListener("refused", ({ detail }) => toast(`Не сохранено на доске со строками: ${detail.message}`, { isBad: true }));
    store.addEventListener("lost", () => {
      entry.store = null;
      homeState.set(home, "closed");
      this.forget(store);
      entry.timer = setTimeout(() => this.homes.get(home) === entry && this.openHome(home), RETRY_MS);
    });
    this.follow(home, null);
  }

  // The rows wanted here: of the sets that views show and of the rows that cards show.
  follow(home, ids) {
    const { asked, store } = this.homes.get(home) || {};
    if (!store) {
      return;
    }
    const sources = new Set([...asked].map(id => store.objects.get(id)?.source || id));
    const touched = new Set();
    for (const id of ids || new Set([...store.objects.keys(), ...this.ids()])) {
      const object = store.objects.get(id);
      if (object && isWanted(object, sources)) {
        this.owners.set(id, store);
        touched.add(id);
      } else if (this.owners.get(id) === store) {
        this.owners.delete(id);
        touched.add(id);
      }
    }
    if (touched.size && !this.store.shownVersion) {
      this.store.rebuild(touched);
    }
  }

  forget(store) {
    const gone = [...this.owners].filter(([, owner]) => owner === store).map(([id]) => id);
    gone.forEach(id => this.owners.delete(id));
    this.store.rebuild(new Set(gone));
  }

  // Changes of foreign rows go to their board, the rest stays with this one. A new row or a new word about a row goes where its table is.
  take(changes) {
    const away = new Map();
    const stays = [];
    for (const change of changes) {
      const { id, set } = change;
      const owner = this.owners.get(id) || (set.type === "record" && this.owners.get(set.source)) || (set.type === "comment"
        && set.part === "record" && this.owners.get(set.target)) || (set.type === "reply" && this.owners.get(set.thread))
        || [...this.homes.values()].map(entry => entry.store).find(store => store?.confirmed.has(id)
        && !this.store.confirmed.has(id));
      if (owner) {
        away.set(owner, [...(away.get(owner) || []), change]);
      } else {
        stays.push(change);
      }
    }
    away.forEach((list, owner) => {
      if (!owner.canEdit && !list.every(({ set }) => ["comment", "reply"].includes(set.type) || "resolved" in set)) {
        toast("Строки лежат на доске, где у вас нет правки", { isBad: true });
        return;
      }
      owner.edit(list, { isUndoable: false, isStep: true });
    });
    return stays;
  }

  ownerOf(id) {
    return this.owners.get(id);
  }

  boardOf(id) {
    return this.owners.get(id)?.boardId;
  }

  mayEdit(home) {
    return !!this.homes.get(home)?.store?.canEdit;
  }

  hurry() {
    this.homes.forEach(({ store }) => store?.hurry());
  }

  // Asked for again at once: the owner has just answered.
  again() {
    this.homes.forEach((entry, home) => {
      if (!entry.store) {
        clearTimeout(entry.timer);
        this.openHome(home);
      }
    });
  }

  redraw() {
    this.store.rebuild(new Set([...this.store.objects.values()].filter(object => object.home).map(object => object.id)));
  }

  close() {
    this.homes.forEach(({ store, timer }) => {
      clearTimeout(timer);
      store?.close();
    });
    this.homes.clear();
  }
}

// The board where this object lives: its history and its files are there.
export const boardOfObject = (store, id) => store.linked?.boardOf(id) || store.boardId;
export const mayEditHome = (store, home) => !home || home === store.boardId || !!store.linked?.mayEdit(home);

// «Поставить и на другую доску»: the same rows seen from there too. Only boards where this person may put things are offered.
export async function linkElsewhere(screen, view) {
  const { boardId } = screen;
  let boards = [];
  try {
    ({ boards } = await call("boards", {}));
  } catch (error) {
    toast(error.message, { isBad: true });
    return;
  }
  const open = boards.filter(board => board.id !== boardId && ["edit", "manage"].includes(board.level));
  const list = element("div", { class: "datalist boardpick", role: "radiogroup", "aria-label": "Доска" });
  const show = words => list.replaceChildren(...open.filter(board => board.title.toLowerCase().includes(words)).slice(0, 60).map((board,
    index) =>
    element("label", { class: "check" }, element("input", { type: "radio", name: "to", value: board.id, ...(index ? {}
      : { checked: true }) }),
      element("span", {}, element("b", {}, board.title), element("small", { class: "muted" }, ` ${timeAgo(board.updated)}`)))));
  show("");
  if (!open.length) {
    toast("Нет другой доски, где у вас есть правка. Заведите её в списке досок", { isBad: true });
    return;
  }
  closeMenu();
  formDialog("Поставить и на другую доску", [element("p", { class: "muted" },
    "Строки останутся одни и те же: правка видна на обеих досках. "
    + "Кому эта доска не открыта, тот увидит там «нет доступа» и сможет попросить."),
  element("input", { type: "search", placeholder: "Найти доску", "aria-label": "Найти доску",
    oninput: event => show(event.target.value.trim().toLowerCase()) }), list], "Поставить", async ({ to }) => {
    if (!to) {
      throw new Error("Выберите доску");
    }
    await screen.store.exchange();
    await call("data_link", { board: boardId, table: view.id, to, view: view.view || "table" });
    toast("Таблица стоит и там", { action: "Открыть", onAction: () => {
      location.hash = `#/${to}`;
    } });
  });
}

export async function askForData(screen, view) {
  if (!view.home) {
    toast("Этих данных больше нет: таблицу убрали вместе со строками. Её можно вернуть из корзины доски");
    return;
  }
  try {
    const answer = await call("access_ask", { board: view.home, level: "edit", text: `Таблица «${view.text || "без названия"}»` });
    answer.address ? sayAsked(answer) : toast("Просьба отправлена хозяину доски, где лежат строки");
    screen.homeData?.again();
  } catch (error) {
    toast(error.message, { isBad: true });
  }
}
