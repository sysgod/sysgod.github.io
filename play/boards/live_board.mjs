// The live side of an open board (LV-01): cursors, what others have chosen and drag right now,
// follow a person, call everybody here, reactions.
// Nothing here is saved: the board itself travels through the store. Without the room the page works as before, by polling.
import { boundsOf } from "./shared/geometry.mjs";
import { addressOf, readToken } from "./api.mjs";
import { element, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { openRoom } from "./live.mjs";
import { personColor } from "./view.mjs";

const TELL_MS = 60;
// With a hundred people everybody tells rarer: what one says goes to all the others, so the talk of a room grows with the square of it.
const TELL_FOR_EACH_MS = 20;
const NEWS_FOR_EACH_MS = 25;
const FEW_PEOPLE = 8;
const DRAFT_OBJECTS = 60;
const SELECTED_OBJECTS = 40;
const REACTION_MS = 2600;
// Only the shape and the place travel while dragging, never words: the private mode covers those.
const DRAWN_FIELDS = ["x", "y", "width", "height", "angle", "flipX", "flipY", "crop", "points", "fromX", "fromY", "toX", "toY",
  "columnWidths",
  "rowHeights", "start", "end"];
const isDrawn = field => DRAWN_FIELDS.includes(field) || /^cell\.[a-z0-9]+\.(start|end|row)$/.test(field);
export const REACTIONS = ["👍", "❤️", "😂", "👏", "🎉", "😮", "🤔", "👎"];

const isGuest = person => String(person?.id || "").startsWith("guest_");

export class LiveBoard {
  constructor(screen) {
    this.screen = screen;
    this.others = new Map();
    this.said = {};
    this.toldAt = -Infinity;
    this.following = "";
    this.layer = element("div", { class: "reactions", "aria-hidden": "true" });
    this.bar = element("div", { class: "followbar", role: "status", hidden: true });
    screen.page.append(this.layer, this.bar);
    screen.view.overlays.push(() => this.drawChosen());
    this.room = openRoom({ api: addressOf("api"), token: readToken, room: `board:${screen.boardId}`,
      onMessage: (message, from) => this.hear(message, from), onPeople: people => this.meet(people), onState: state => this.turn(state) });
    this.clock = setInterval(() => this.tell(), TELL_MS);
    const stop = { signal: screen.stop.signal, passive: true };
    ["pointerdown", "wheel"].forEach(name => screen.canvas.addEventListener(name, () => this.follow(""), stop));
  }

  close() {
    clearInterval(this.clock);
    this.room.close();
  }

  turn(state) {
    const { store } = this.screen;
    store.isLive = state === "open";
    this.said = {};
    if (!store.isLive) {
      this.follow("");
      store.setRoomPeople(null);
    }
    store.hurry();
  }

  meet(people) {
    const known = this.others;
    this.others = new Map(people.map(person => [person.connection, { ...known.get(person.connection), id: person.id, name: person.name }]));
    if (people.some(person => !known.has(person.connection))) {
      this.said = {};   // somebody new has heard nothing yet
    }
    [...known.keys()].filter(connection => !this.others.has(connection)).forEach(connection => {
      this.screen.store.setRemoteDraft(connection, null);
      this.screen.meeting?.gone(connection);
    });
    this.screen.meeting?.met(this.others);
    if (this.following && !this.others.has(this.following)) {
      this.follow("");
    }
    this.show();
  }

  // Many cursors move at once: the bars and the canvas hear of them once in a frame.
  showSoon() {
    this.shows ||= requestAnimationFrame(() => {
      this.shows = 0;
      this.screen.store.isClosed || this.show();
    });
  }

  show() {
    this.screen.store.setRoomPeople([...this.others].map(([connection, { id, name, cursor }]) => ({
      client: connection, person: id, name, x: cursor?.[0], y: cursor?.[1] })));
  }

  // One change in a full room must not bring everybody to the service in the same moment.
  get newsDelay() {
    return this.others.size <= FEW_PEOPLE ? 0 : (0.5 + Math.random() / 2) * this.others.size * NEWS_FOR_EACH_MS;
  }

  // ---------------------------------------------------------------- what I tell: only what is new since the last time

  tell() {
    const moment = performance.now();
    if (!this.others.size || document.hidden || moment - this.toldAt < this.others.size * TELL_FOR_EACH_MS) {
      return;
    }
    const { store, view, tools } = this.screen;
    const { zoom, x, y } = view.camera;
    const draft = [...(store.isQuietDraft ? [] : store.draft)].slice(0, DRAFT_OBJECTS).map(([id, set]) => [id,
      Object.fromEntries(Object.entries(set).filter(([field]) => isDrawn(field)))]);
    const isNameless = !!store.meeting.private?.isNameless;
    const now = {
      ...this.screen.meeting?.said(),
      cursor: store.cursor ? store.cursor.map(Math.round) : null,
      // Without names nobody is told who holds what: the thing would give the name away.
      chosen: isNameless ? [] : [...tools.selection].slice(0, SELECTED_OBJECTS),
      look: [x, y, view.width / zoom, view.height / zoom].map(Math.round),
      draft: draft.length && !isNameless ? draft : null,
    };
    const news = Object.fromEntries(Object.entries(now).filter(([name, value]) => this.said[name] !== JSON.stringify(value)));
    if (Object.keys(news).length && this.room.send(news)) {
      this.toldAt = moment;
      Object.entries(news).forEach(([name, value]) => {
        this.said[name] = JSON.stringify(value);
      });
    }
  }

  // ---------------------------------------------------------------- what I hear

  hear(message, from) {
    const { store } = this.screen;
    if (!from) {
      message?.meeting && this.screen.meeting?.told(message.meeting);
      message?.app_values && this.screen.apps?.valuesChanged(message.app_values);
      message?.chat ? this.screen.parts.forEach(part => part.hurry?.()) : store.hurry(this.newsDelay);
      return;
    }
    const person = this.others.get(from);
    if (!person || !message || typeof message !== "object") {
      return;
    }
    if (Array.isArray(message.cursor)) {
      person.cursor = message.cursor.map(Number);
      this.showSoon();
    }
    if (REACTIONS.includes(message.reaction)) {
      this.floatUp(message.reaction, message.at, person.name);
    }
    this.screen.meeting?.heard(message, { ...person, connection: from });
    // A guest who came by a link is seen, but does not lead the others.
    if (isGuest(person)) {
      return;
    }
    if (Array.isArray(message.chosen)) {
      person.chosen = message.chosen.map(String);
      this.screen.view.invalidate();
    }
    if (Array.isArray(message.look)) {
      person.look = message.look.map(Number);
      if (this.following === from) {
        this.lookWith(person);
      }
    }
    if ("draft" in message) {
      store.setRemoteDraft(from, Array.isArray(message.draft) ? message.draft : null);
    }
    if (message.app) {
      this.screen.apps?.hear(message, { ...person, connection: from });
    }
  }

  // ---------------------------------------------------------------- looking together

  follow(connection) {
    const person = this.others.get(connection);
    this.following = person ? connection : "";
    this.bar.hidden = !person;
    if (!person) {
      return;
    }
    this.bar.style.setProperty("--person", personColor(person.name));
    this.bar.replaceChildren(element("span", {}, `Вы смотрите вместе с: ${person.name}`),
      element("button", { type: "button", class: "ghost",
      "data-action": "unfollow", onclick: () => this.follow("") }, "Перестать"));
    this.lookWith(person);
  }

  lookWith({ look }) {
    if (!look || look.some(value => !Number.isFinite(value)) || look[2] <= 0) {
      return;
    }
    const [x, y, width, height] = look;
    const { view } = this.screen;
    const zoom = Math.min(view.width / width, view.height / height);
    view.moveCamera({ zoom, x: x + width / 2 - view.width / 2 / zoom, y: y + height / 2 - view.height / 2 / zoom });
  }

  // The service asks whether I may call people at all and passes the word on (meeting_people.mjs hears it).
  async callEverybody(to = []) {
    if (!this.others.size) {
      toast("Сейчас на доске никого, кроме вас");
      return;
    }
    if (await this.screen.meeting.ask("bring", { client: this.room.me(), to })) {
      toast(to.length ? "Человек увидит то же, что вы" : "Все, кто на доске, увидят то же, что вы");
    }
  }

  openPerson(anchor, person) {
    openMenu(anchor, [
      { name: "where", icon: "fit", label: `Показать, где ${person.name}`, run: () => this.screen.goTo(person) },
      this.others.has(person.client) && !isGuest({ id: person.person })
        ? { name: "follow", icon: "people", label: "Смотреть вместе", run: () => this.follow(person.client) } : null,
      ...this.screen.meeting?.personEntries(person) || [],
    ]);
  }

  // ---------------------------------------------------------------- reactions fly over the board and leave nothing

  react(emoji) {
    const { store, view } = this.screen;
    const at = store.cursor || view.toWorld(view.width / 2, view.height / 2);
    this.room.send({ reaction: emoji, at: at.map(Math.round) });
    this.floatUp(emoji, at, "");
  }

  floatUp(emoji, at, name) {
    if (!Array.isArray(at) || at.some(value => !Number.isFinite(Number(value)))) {
      return;
    }
    const { view } = this.screen;
    const [x, y] = view.toScreen(...at.map(Number));
    const node = element("span", { class: "reaction", style: `left:${Math.max(20, Math.min(view.width - 20, x))}px;`
      + `top:${Math.max(120, Math.min(view.height - 60, y))}px` }, emoji, name ? element("small", {}, name) : null);
    this.layer.append(node);
    setTimeout(() => node.remove(), REACTION_MS);
  }

  reactionMenu(anchor) {
    openMenu(anchor, [element("div", { class: "emojirow" }, REACTIONS.map(emoji => element("button", { type: "button", class: "tool",
      "aria-label": `Реакция ${emoji}`, "data-reaction": emoji, onclick: () => this.react(emoji) }, emoji)))]);
  }

  // Coloured outlines of what others have chosen, with their names.
  drawChosen() {
    const { view, store } = this.screen;
    const { context, camera } = view;
    this.others.forEach(({ chosen = [], name }) => {
      const color = personColor(name);
      chosen.map(id => store.objects.get(id)).filter(object => object && object.type !== "connector").forEach((object, index) => {
        const box = boundsOf(object);
        const left = (box.x - camera.x) * camera.zoom - 3;
        const top = (box.y - camera.y) * camera.zoom - 3;
        context.strokeStyle = color;
        context.lineWidth = 2;
        context.strokeRect(left, top, box.width * camera.zoom + 6, box.height * camera.zoom + 6);
        if (index === 0) {
          context.font = "600 11px system-ui, sans-serif";
          context.textAlign = "left";
          const width = context.measureText(name).width + 10;
          context.fillStyle = color;
          context.fillRect(left - 1, top - 17, width, 16);
          context.fillStyle = "#ffffff";
          context.fillText(name, left + 4, top - 5);
        }
      });
    });
  }
}
