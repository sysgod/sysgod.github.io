// Apps of an open board: which are switched on, the side panel where one of them works, its own actions in the menu of a thing, sessions.
import { call, isGuest } from "./api.mjs";
import { AppBridge } from "./app_bridge.mjs";
import { element, toast } from "./dom.mjs";

const RIGHTS = "allow-scripts allow-forms allow-popups";
const LOAD_MS = 15000;

export class AppHost {
  constructor(screen) {
    Object.assign(this, { screen, bridge: null, wanted: "", session: null });
  }

  get list() {
    return isGuest() ? [] : this.screen.store.apps || [];
  }

  find(id) {
    return this.list.find(app => app.id === id) || null;
  }

  async refresh() {
    const { apps } = await call("open", { board: this.screen.boardId, parts: true });
    this.screen.store.apps = apps || [];
    this.bridge && !this.find(this.bridge.app.id) && this.screen.side.close();
  }

  // The frame goes away with the app: a hidden one would go on working.
  close() {
    this.bridge?.close();
    this.bridge?.frame.remove();
    this.bridge = null;
  }

  // The panel was closed or shows something else: the app stops, nothing of it works behind the back of the person.
  sideChanged(kind) {
    if (kind !== "app") {
      this.session?.isMine && this.endSession(this.bridge.app);
      this.close();
    }
  }

  open(id) {
    if (this.bridge?.app.id === id && this.screen.side.kind === "app") {
      return this.bridge;
    }
    this.close();
    this.wanted = id;
    const app = this.find(id);
    if (!app) {
      toast("Это приложение на доске не включено", { isBad: true });
      return null;
    }
    const frame = element("iframe", { src: app.address, title: app.name, sandbox: RIGHTS, referrerpolicy: "no-referrer", class: "appframe",
      "data-app": id });
    this.bridge = new AppBridge(this, app, frame);
    this.screen.side.open("app");
    return this.bridge;
  }

  // Asked by the side panel (blocks.mjs, `panels`).
  build(side) {
    const { bridge } = this;
    if (!bridge) {
      return [element("p", { class: "muted" }, "Приложение закрыто.")];
    }
    const { app, frame } = bridge;
    side.node.querySelector("header h2").textContent = `${app.icon ? `${app.icon} ` : ""}${app.name}`;
    const slow = element("p", { class: "muted", hidden: true }, "Приложение не отвечает. Возможно, его адрес недоступен.");
    setTimeout(() => {
      slow.hidden = !!bridge.port || bridge.isClosed;
    }, LOAD_MS);
    return [frame, slow];
  }

  act(app, action, chosen) {
    this.open(app.id)?.tell("action", { action: action.id, items: chosen });
  }

  valuesChanged(id) {
    if (this.bridge?.app.id === id && this.bridge.may("storage")) {
      this.bridge.tellSoon("storage", () => ({}));
    }
  }

  // ---------------------------------------------------------------- one session for all: the one who calls leads

  startSession(app, text) {
    if (!this.screen.live.room.send({ app: app.id, session: "start", text })) {
      throw new Error("Сейчас нет живой связи, позвать не вышло");
    }
    this.session = { app: app.id, isMine: true };
    toast("Остальным на доске пришло приглашение");
  }

  endSession(app) {
    this.screen.live.room.send({ app: app.id, session: "end" });
    this.session = null;
  }

  hear({ app: id, session, text, data }, person) {
    const app = this.find(id);
    if (!app || !app.permissions.includes("session")) {
      return;
    }
    const isOpen = this.bridge?.app.id === id;
    if (session === "start") {
      toast(`${person.name} зовёт в «${app.name}»${text ? `: ${String(text).slice(0, 120)}` : ""}`,
        { action: "Присоединиться", onAction: () => {
        this.open(id)?.tell("session", { state: "joined", leader: person.name });
        this.session = { app: id, isMine: false };
        this.screen.live.follow(person.connection);
        this.screen.live.room.send({ app: id, session: "join" });
      } });
    } else if (session === "end" && this.session?.app === id && !this.session.isMine) {
      this.session = null;
      this.screen.live.follow("");
      isOpen && this.bridge.tell("session", { state: "ended", leader: person.name });
    } else if (session === "join" && isOpen) {
      this.bridge.tell("session", { state: "entered", name: person.name });
    } else if (data !== undefined && isOpen) {
      this.bridge.tell("message", { from: person.name, data });
    }
  }
}
