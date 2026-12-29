// The talk between the page and an app in its frame (catalogue "app-panels" … "app-notifications"). The frame has an origin of nobody and
// never gets the key of the person; it asks for things by name, and only for those its manifest was allowed. apps/sdk.js is the other end.
import { call } from "./api.mjs";
import { element, toast } from "./dom.mjs";
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { DEFAULTS } from "./shared/objects.mjs";

const HELLO = "studio-app-hello";
const WELCOME = "studio-app-welcome";
const MOST = { said: 300, sent: 2000, items: 200, shown: 500 };
const CHANGE_MS = 250;

export class AppBridge {
  constructor(host, app, frame) {
    Object.assign(this, { host, app, frame, screen: host.screen, waiting: [], people: new Map(), port: null, isClosed: false });
    this.stop = new AbortController();
    const { signal } = this.stop;
    const { store, tools } = this.screen;
    window.addEventListener("message", event => this.greet(event), { signal });
    if (this.may("board_read")) {
      tools.addEventListener("selection", () => this.tellSoon("selection", () => ({ items: tools.selected })), { signal });
      store.addEventListener("objects", ({ detail }) => this.collect(detail?.ids), { signal });
    }
    if (this.may("people")) {
      this.people = this.peopleNow();
      store.addEventListener("people", () => this.comparePeople(), { signal });
    }
  }

  may(permission) {
    return this.app.permissions.includes(permission);
  }

  // Only the window of our own frame is answered, whatever address stands in it now.
  greet({ source, data }) {
    if (source !== this.frame.contentWindow || data?.kind !== HELLO) {
      return;
    }
    this.port?.close();
    const { port1, port2 } = new MessageChannel();
    this.port = port1;
    port1.onmessage = event => this.answer(event.data);
    this.frame.contentWindow.postMessage({ kind: WELCOME }, "*", [port2]);
    this.waiting.splice(0).forEach(([event, detail]) => this.tell(event, detail));
  }

  close() {
    this.isClosed = true;
    this.stop.abort();
    this.port?.close();
    this.ghost?.remove();
    clearTimeout(this.changeClock);
  }

  tell(event, detail) {
    if (this.port) {
      this.port.postMessage({ event, detail });
    } else {
      this.waiting.push([event, detail]);
    }
  }

  // The same news many times in a frame is told once.
  tellSoon(event, detail) {
    this.soon ||= new Map();
    if (!this.soon.has(event)) {
      requestAnimationFrame(() => {
        this.soon.delete(event);
        this.isClosed || this.tell(event, detail());
      });
    }
    this.soon.set(event, true);
  }

  collect(ids) {
    this.changed ||= new Set();
    ids?.forEach(id => this.changed.add(id));
    this.changeClock ||= setTimeout(() => {
      this.changeClock = 0;
      const { objects } = this.screen.store;
      const all = [...this.changed].slice(0, MOST.shown);
      this.changed.clear();
      this.tell("change", { items: all.map(id => objects.get(id)).filter(Boolean), removed: all.filter(id => !objects.has(id)) });
    }, CHANGE_MS);
  }

  peopleNow() {
    return new Map((this.screen.store.people || []).map(person => [person.client, person.name]));
  }

  comparePeople() {
    const now = this.peopleNow();
    now.forEach((name, client) => this.people.has(client) || this.tell("enter", { name }));
    this.people.forEach((name, client) => now.has(client) || this.tell("leave", { name }));
    this.people = now;
  }

  // ---------------------------------------------------------------- what the app asks for

  async answer({ id, method, given = {} } = {}) {
    const [permission, run] = Object.hasOwn(METHODS, method) ? METHODS[method] : [];
    try {
      if (!run) {
        throw new Error(`Нет такого: ${String(method).slice(0, 60)}`);
      }
      if (permission && !this.may(permission)) {
        throw new Error(`Приложению не дали права ${permission}`);
      }
      this.port?.postMessage({ id, value: await run(this, given ?? {}) ?? null });
    } catch (error) {
      this.port?.postMessage({ id, error: error.message });
    }
  }

  call(operation, given) {
    return call(operation, { board: this.screen.boardId, ...given });
  }

  async write(operation, given) {
    const answer = await this.call(operation, given);
    this.screen.store.hurry();
    return answer;
  }

  // The app tells where the pointer is inside of its frame; the page shows the thing under it and puts it down on the board.
  pointAt({ x, y }) {
    const box = this.frame.getBoundingClientRect();
    return [box.left + Number(x) || 0, box.top + Number(y) || 0];
  }

  dragStart({ item, x, y }) {
    if (!this.screen.store.canEdit) {
      throw new Error("Эту доску можно только смотреть");
    }
    this.dragged = item && typeof item === "object" ? item : { type: "sticky", text: "" };
    this.ghost?.remove();
    this.ghost = element("div", { class: "appghost", "aria-hidden": "true" }, String(this.dragged.text || this.dragged.type || "").slice(0,
      60));
    document.body.append(this.ghost);
    this.dragMove({ x, y });
  }

  dragMove(point) {
    if (this.ghost) {
      const [left, top] = this.pointAt(point);
      this.ghost.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    }
  }

  async dragEnd({ x, y, isCancelled = false }) {
    const { ghost, dragged } = this;
    this.ghost = null;
    ghost?.remove();
    const [left, top] = this.pointAt({ x, y });
    const { view, canvas } = this.screen;
    if (!ghost || isCancelled || document.elementFromPoint(left, top) !== canvas) {
      return { dropped: false };
    }
    const [worldX, worldY] = view.toWorld(left, top);
    const { width = 200, height = 200 } = { ...DEFAULTS[dragged.type || "sticky"], ...dragged };
    const { items } = await this.write("items_add", { items: [{ ...dragged, x: Math.round(worldX - width / 2),
      y: Math.round(worldY - height / 2) }] });
    return { dropped: true, id: items[0].id };
  }
}

const isFound = given => object => (!given.type || given.type.split(",").includes(object.type))
  && (!given.frame || object.frame === given.frame)
  && (!given.app || object.app === given.app);

const CARD = { title: "text", about: "appAbout", state: "appState", fields: "appFields", url: "url", color: "color", x: "x", y: "y",
  width: "width",
  height: "height", frame: "frame" };

// A card is known by the number of the thing in the app: the same number again changes the card that is there.
async function putCards(bridge, { cards }) {
  const { objects } = bridge.screen.store;
  const { id: app } = bridge.app;
  const known = new Map([...objects.values()].filter(object => object.type === "appcard"
    && object.app === app).map(object => [object.appRef, object]));
  const written = cards.slice(0, MOST.items).map(({ ref, ...given }) => ({ appRef: String(ref ?? ""),
    ...Object.fromEntries(Object.entries(given)
    .filter(([name, value]) => Object.hasOwn(CARD, name) && value !== undefined).map(([name, value]) => [CARD[name], name === "fields"
      && value
      ? Object.entries(value).map(([field, words]) => `${field}|${words}`) : value])) }));
  const fresh = written.filter(card => !card.appRef || !known.has(card.appRef));
  const changed = written.filter(card => card.appRef && known.has(card.appRef)).map(({ appRef, ...set }) => ({ id: known.get(appRef).id,
    ...set }));
  changed.length && await bridge.write("items_set", { items: changed });
  const added = fresh.length ? await bridge.write("items_add", { items: fresh.map(card => ({ type: "appcard", app, ...card })) })
    : { items: [] };
  return { added: added.items.map(({ id }) => id), changed: changed.map(({ id }) => id) };
}

// method: [the permission it needs, what is done]
const METHODS = {
  info: ["", bridge => {
    const { store } = bridge.screen;
    return { board: { id: store.boardId, title: store.board.title }, me: { level: store.me.level,
      ...(bridge.may("people") ? { name: store.me.name } : {}) },
      app: { id: bridge.app.id, name: bridge.app.name, permissions: bridge.app.permissions }, may_edit: store.canEdit };
  }],
  "items.list": ["board_read", (bridge, given) => [...bridge.screen.store.objects.values()].filter(isFound(given))],
  "items.selected": ["board_read", bridge => bridge.screen.tools.selected],
  "items.add": ["board_write", (bridge, { items }) => bridge.write("items_add", { items: items.slice(0, MOST.items) })],
  "items.set": ["board_write", (bridge, { items }) => bridge.write("items_set", { items: items.slice(0, MOST.items) })],
  "items.remove": ["board_write", (bridge, { items }) => bridge.write("items_remove", { items: items.slice(0, MOST.items) })],
  "cards.put": ["board_write", putCards],
  "storage.get": ["storage", async (bridge, { name = "" }) => {
    const { values } = await bridge.call("app_values", { app: bridge.app.id, ...(name ? { name } : {}) });
    return name ? values[name] ?? null : values;
  }],
  "storage.set": ["storage", (bridge, { name, value = null }) => bridge.call("app_value_set",
    { app: bridge.app.id, name, value: { value } })],
  people: ["people", bridge => [...bridge.peopleNow().values()].map(name => ({ name }))],
  "view.get": ["view", bridge => {
    const { x, y, width, height } = bridge.screen.view.visibleArea;
    return { x, y, width, height, zoom: bridge.screen.view.camera.zoom };
  }],
  "view.show": ["view", (bridge, { items = [], area = null }) => {
    const { view, store } = bridge.screen;
    const isArea = area && [area.x, area.y, area.width, area.height].every(Number.isFinite) && area.width > 0 && area.height > 0;
    const bounds = isArea ? area : uniteBounds(items.map(id => store.objects.get(id)).filter(Boolean).map(boundsOf));
    if (!bounds) {
      throw new Error("Показать нечего: нужны items или area");
    }
    view.flyTo(view.cameraFor(bounds, { margin: 60 }));
  }],
  "view.select": ["view", (bridge, { items = [] }) => bridge.screen.tools.select(items.filter(id => bridge.screen.store.objects.has(id)),
    { isAlone: true })],
  // The name of the app stands before its words, so nobody takes them for words of the boards themselves.
  notify: ["notify", (bridge, { text, bad = false }) => toast(`${bridge.app.name}: ${String(text ?? "").slice(0, MOST.said)}`,
    { isBad: !!bad })],
  "session.start": ["session", (bridge, { text = "" }) => bridge.host.startSession(bridge.app, String(text).slice(0, 120))],
  "session.end": ["session", bridge => bridge.host.endSession(bridge.app)],
  "session.send": ["session", (bridge, { data = null }) => {
    if (JSON.stringify(data).length > MOST.sent) {
      throw new Error(`За раз до ${MOST.sent} знаков`);
    }
    return { sent: bridge.screen.live.room.send({ app: bridge.app.id, data }) };
  }],
  "drag.start": ["board_write", (bridge, given) => bridge.dragStart(given)],
  "drag.move": ["board_write", (bridge, given) => bridge.dragMove(given)],
  "drag.end": ["board_write", (bridge, given) => bridge.dragEnd(given)],
  close: ["", bridge => bridge.screen.side.close()],
};
