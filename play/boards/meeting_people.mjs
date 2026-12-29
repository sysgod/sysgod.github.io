// People in a meeting: raised hands, «сюда» for all or for one, going after somebody to another board, the card of a person.
import { call, isGuest } from "./api.mjs";
import { element, timeAgo, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { announce } from "./speech.mjs";
import { personColor } from "./view.mjs";

const AFTER = "boards.follow";
const AFTER_MS = 20000;
const REST_MS = 450;
const CARD_FRESH_MS = 60000;
const BOARD = /^#\/(b_[0-9a-f]{12})/;
const MAY = { view: "смотрит эту доску", comment: "смотрит и комментирует эту доску", edit: "меняет эту доску",
  manage: "владелец этой доски" };

// ---------------------------------------------------------------- hands

export class Hands {
  constructor(meeting) {
    this.meeting = meeting;
    this.since = 0;
    this.raised = new Map();
  }

  entries() {
    return this.meeting.screen.store.me?.level === "view" ? [] : [["Сказать", [{ name: "hand", sign: "raised",
      label: this.since ? "Опустить руку" : "Поднять руку", isOn: !!this.since, run: () => this.turn(!this.since) }]]];
  }

  said() {
    return { hand: this.since || null };
  }

  turn(isUp) {
    this.since = isUp ? Math.round(this.meeting.now()) : 0;
    this.meeting.show();
    this.mark();
  }

  heard(message, person) {
    if ("hand" in message) {
      const isNew = Number.isFinite(message.hand) && message.hand > 0 && !this.raised.has(person.connection);
      Number(message.hand) > 0 ? this.raised.set(person.connection, { name: person.name, since: Number(message.hand) })
        : this.raised.delete(person.connection);
      isNew && announce(`${person.name}: поднята рука`);
      this.meeting.show();
      this.mark();
    }
    if (message.lower && message.lower === this.meeting.screen.live.room.me() && !person.isGuest && this.since) {
      this.turn(false);
      toast(`${person.name}: ваша рука опущена`);
    }
  }

  gone(connection) {
    this.raised.delete(connection) && this.meeting.show();
  }

  // The first one who asked stands first. Whoever leads takes a hand down when it was that person's turn.
  pills() {
    const { store } = this.meeting.screen;
    const list = [...this.raised].sort((first, second) => first[1].since - second[1].since);
    return [
      this.since ? element("div", { class: "pill hands is-mine" }, icon("raised", 18), element("span", {}, "Ваша рука поднята"),
        element("button", { type: "button", class: "ghost small", "data-action": "hand-down", onclick: () => this.turn(false) },
          "Опустить"))
        : null,
      list.length ? element("div", { class: "pill hands" }, icon("raised", 18), list.slice(0, 4).map(([connection, { name }]) =>
        (store.canEdit ? element("button", { type: "button", class: "ghost small", "data-hand": connection, title: `Опустить руку: ${name}`,
          onclick: () => this.meeting.send({ lower: connection }) }, name) : element("span", { "data-hand": connection }, name))),
      list.length > 4 ? element("span", { class: "muted" }, `и ещё ${list.length - 4}`) : null) : null].filter(Boolean);
  }

  mark() {
    this.meeting.screen.people.querySelectorAll("[data-client]").forEach(node =>
      node.classList.toggle("has-hand", this.raised.has(node.dataset.client)));
  }

  place() {
    this.raised.size && this.mark();
  }
}

// ---------------------------------------------------------------- «сюда» and following

export class Calls {
  constructor(meeting) {
    this.meeting = meeting;
    const { screen } = meeting;
    // The first word of a page that is being left, while the room still hears it.
    screen.stop.signal.addEventListener("abort", () => {
      const [, board = ""] = location.hash.match(BOARD) || [];
      board !== screen.boardId && screen.live?.room.send({ gone: board });
    });
  }

  people({ client, person }) {
    const { live } = this.meeting.screen;
    return this.meeting.may("bring") && live.others.has(client) && person !== this.meeting.me.id ? [{ name: "bring", icon: "select",
      label: "Позвать сюда", run: () => live.callEverybody([client]) }] : [];
  }

  told({ come }) {
    const { screen, me } = this.meeting;
    const own = screen.live.room.me();
    if (!come || come.client === own || (come.to.length && !come.to.includes(own) && !come.to.includes(me.id)) || screen.view.holdCamera
      || (this.meeting.state.show?.by === come.by && !come.object)) {
      return;
    }
    const leader = come.client && this.meeting.inRoom(come.client);
    const object = come.object && screen.store.objects.get(come.object);
    if (object) {
      screen.showObject(object);
    } else if (leader) {
      screen.live.follow(leader.connection);
    } else {
      return;
    }
    toast(`${come.name} зовёт сюда`);
  }

  // Whom I follow has opened another board: I go there too, when it is open to me.
  async heard(message, person) {
    const { live, boardId } = this.meeting.screen;
    if (typeof message.gone !== "string" || live.following !== person.connection || person.isGuest) {
      return;
    }
    const [, board] = `#/${message.gone}`.match(BOARD) || [];
    if (!board || board === boardId || isGuest()) {
      toast(`${person.name}: уже не на этой доске`);
      return;
    }
    try {
      const { title } = await call("board_info", { board });
      sessionStorage.setItem(AFTER, JSON.stringify({ person: person.id, name: person.name, until: Date.now() + AFTER_MS }));
      location.hash = `#/${board}`;
      toast(`Идём за: ${person.name}. Доска «${title}»`);
    } catch {
      toast(`${person.name}: теперь на доске, которая вам не открыта`);
    }
  }

  met(others) {
    const after = JSON.parse(sessionStorage.getItem(AFTER) || "null");
    if (!after) {
      return;
    }
    const [connection] = [...others].find(([, person]) => person.id === after.person) || [];
    if (connection || after.until < Date.now()) {
      sessionStorage.removeItem(AFTER);
      connection && this.meeting.screen.live.follow(connection);
    }
  }
}

// ---------------------------------------------------------------- the card of a person

export class PersonCards {
  constructor(meeting) {
    this.meeting = meeting;
    this.known = new Map();
    const { page, stop } = meeting.screen;
    const more = { signal: stop.signal };
    page.addEventListener("pointerover", event => event.pointerType === "mouse" && this.over(event), more);
    page.addEventListener("focusin", event => event.target.matches?.(":focus-visible") && this.over(event), more);
    page.addEventListener("pointerdown", () => this.hide(), more);
    page.addEventListener("wheel", () => this.hide(), { ...more, passive: true });
  }

  // Which person a name on the page belongs to.
  idOf(node) {
    const { store } = this.meeting.screen;
    const { client, called } = node.dataset;
    const message = node.closest("[data-message]")?.dataset.message;
    return client ? store.people.find(person => person.client === client)?.person : called
      || (message && store.objects.get(message)?.author);
  }

  over({ target }) {
    const node = target.closest?.(".person[data-client], .called[data-called], .message .who b");
    if (node === this.anchor) {
      return;
    }
    this.hide();
    const person = node && !isGuest() && this.idOf(node);
    if (person && !/^(guest_|nameless_|group:)/.test(person)) {
      this.anchor = node;
      this.timer = setTimeout(() => this.open(node, person), REST_MS);
    }
  }

  people({ person, client }) {
    const anchor = this.meeting.screen.people.querySelector(`[data-client="${client}"]`);
    return isGuest() || String(person).startsWith("guest_") ? [] : [{ name: "card", icon: "card", label: "Кто это",
      run: () => anchor && this.open(anchor, person) }];
  }

  async open(node, person) {
    const kept = this.known.get(person);
    let card = kept?.until > Date.now() ? kept.card : null;
    if (!card) {
      card = await call("person_card", { board: this.meeting.screen.boardId, person }).catch(() => null);
      this.known.set(person, { card, until: Date.now() + CARD_FRESH_MS });
    }
    if (!card || !node.isConnected) {
      return;
    }
    this.anchor = node;
    this.card?.remove();
    const seen = card.here ? "сейчас на доске" : card.visited ? `на доске: ${timeAgo(card.visited)}` : "доску ещё не открывали";
    this.card = element("div", { class: "personcard", role: "tooltip", "data-card": person },
      element("div", { class: "personhead" }, element("i", { class: "personface", style: `--person: ${personColor(card.name)}` },
        card.name.slice(0, 1).toUpperCase()), element("div", {}, element("b", {}, card.name), element("span", { class: "muted" },
        [card.role_name, ...card.groups].filter(Boolean).join(", ")))),
      element("p", {}, card.level ? MAY[card.level] : "эта доска не открыта"),
      element("p", { class: "muted" }, `${seen}${card.made ? `, вещей на ней: ${card.made}` : ""}`));
    this.meeting.screen.page.append(this.card);
    const place = node.getBoundingClientRect();
    const { width, height } = this.card.getBoundingClientRect();
    this.card.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, place.left))}px`;
    this.card.style.top = `${place.bottom + height + 14 < innerHeight ? place.bottom + 6 : Math.max(8, place.top - height - 6)}px`;
  }

  hide() {
    clearTimeout(this.timer);
    this.card?.remove();
    this.card = null;
    this.anchor = null;
  }
}
