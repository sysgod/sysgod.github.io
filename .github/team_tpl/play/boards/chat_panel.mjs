// The common talk of a board in the side panel (server: Boards/core/board_chat.mjs). The live room only says that something came; the words
// are read from the service. Without the room the open panel asks by itself.
import { piecesOf, stillNamed } from "./shared/talk_words.mjs";
import { shortText } from "./shared/objects.mjs";
import { call } from "./api.mjs";
import { element, fullTime, iconButton, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { boardPeople } from "./people.mjs";
import { addHints } from "./typing_hints.mjs";

const POLL_MS = 10000;
const NEAR_END = 60;
const DRAFT = board => `boards.chat.${board}`;
const day = moment => new Date(moment).toLocaleDateString("ru", { day: "numeric", month: "long" });
const clock = moment => new Date(moment).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });

class Chat {
  constructor(screen) {
    this.screen = screen;
    this.messages = [];
    this.unread = screen.store.care.unread || 0;
    this.names = new Map();
    this.about = "";
    this.timer = setInterval(() => (this.isOpen || !screen.store.isLive) && !document.hidden && this.hurry(), POLL_MS);
  }

  get isOpen() {
    return this.screen.side.kind === "chat";
  }

  close() {
    clearInterval(this.timer);
  }

  sideChanged(kind) {
    this.mark();
    if (kind !== "chat") {
      this.list = null;
    }
  }

  // The number on the button: what came while the panel was closed.
  mark() {
    const button = this.screen.top.querySelector("[data-side=chat]");
    if (button) {
      button.dataset.count = this.unread ? String(Math.min(99, this.unread)) : "";
      button.classList.toggle("has-count", this.unread > 0);
      button.setAttribute("aria-label", this.unread ? `Разговор доски, новых: ${this.unread}` : "Разговор доски");
    }
  }

  async hurry() {
    if (this.isAsking) {
      this.isBehind = true;
      return;
    }
    this.isAsking = true;
    try {
      // Everything on the screen is read again: a message that was removed has to leave here too.
      const answer = await call("chat", { board: this.screen.boardId, ...(this.isOpen ? { seen: true } : {}) });
      this.me = answer.me;
      const first = answer.messages[0]?.created || 0;
      const older = this.messages.filter(message => message.created < first);
      const last = this.messages[this.messages.length - 1]?.created || 0;
      this.messages = [...older, ...answer.messages];
      this.hasOlder = older.length ? this.hasOlder : answer.has_older;
      this.unread = this.isOpen ? 0 : answer.messages.filter(message => message.created > answer.seen && message.person !== answer.me
        && !message.removed).length;
      this.mark();
      this.show({ isNew: (answer.messages[answer.messages.length - 1]?.created || 0) > last });
    } catch (error) {
      if (this.list && !this.messages.length) {
        this.list.replaceChildren(element("p", { class: "problem" }, error.message));
      }
    }
    this.isAsking = false;
    if (this.isBehind) {
      this.isBehind = false;
      this.hurry();
    }
  }

  async readOlder() {
    const { list } = this;
    const height = list.scrollHeight;
    const answer = await call("chat", { board: this.screen.boardId, before: this.messages[0].created });
    this.messages = [...answer.messages, ...this.messages];
    this.hasOlder = answer.has_older;
    this.show({});
    list.scrollTop += list.scrollHeight - height;
  }

  build() {
    const { screen } = this;
    this.list = element("div", { class: "chatlist", role: "log", "aria-live": "polite", tabindex: "0", "aria-label": "Сообщения" });
    boardPeople(screen).then(people => {
      people.forEach(person => this.names.set(person.id, person.name));
      this.show({});
    });
    this.messages.length && this.show({ isNew: true });
    this.hurry();
    return [this.list, screen.store.canDiscuss ? this.writer() : element("p", { class: "muted" },
      "Писать может тот, кому можно комментировать.")];
  }

  writer() {
    const { screen } = this;
    let people = [];
    const area = element("textarea", { rows: 2, maxlength: 2000, placeholder: "Сообщение, @ позвать человека", "aria-label": "Сообщение",
      "data-chat": "text" });
    area.value = localStorage.getItem(DRAFT(screen.boardId)) || "";
    const hints = addHints(area, { people: () => boardPeople(screen), onPerson: person => {
      people = [...people.filter(other => other.id !== person.id), person];
      this.names.set(person.id, person.name);
    } });
    const about = element("div", { class: "chatabout", hidden: true });
    const showAbout = () => {
      const object = this.about && screen.store.objects.get(this.about);
      about.hidden = !object;
      about.replaceChildren(...(object ? [icon("link", 16), element("span", { class: "grow" }, shortText(object, 40)),
        iconButton("close", "Без ссылки на вещь", () => {
          this.about = "";
          showAbout();
        }, { class: "tool small", "data-chat": "about-off" })] : []));
    };
    const send = async () => {
      const text = area.value.trim();
      if (!text || area.readOnly) {
        return;
      }
      area.readOnly = true;
      try {
        await call("chat_say", { board: screen.boardId, text, mentions: stillNamed(text, people),
          ...(this.about ? { object: this.about } : {}) });
        area.value = "";
        this.about = "";
        people = [];
        localStorage.removeItem(DRAFT(screen.boardId));
        showAbout();
        await this.hurry();
        this.list && (this.list.scrollTop = this.list.scrollHeight);
      } catch (error) {
        toast(`Не отправлено: ${error.message}`, { isBad: true });
      }
      area.readOnly = false;
      area.focus({ preventScroll: true });
    };
    area.addEventListener("input", () => localStorage.setItem(DRAFT(screen.boardId), area.value));
    area.addEventListener("keydown", event => {
      event.stopPropagation();
      // The list of people takes Enter first: then the event is already taken.
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !event.defaultPrevented) {
        event.preventDefault();
        send();
      }
    });
    screen.stop.signal.addEventListener("abort", () => hints.close(), { once: true });
    return element("form", { class: "chatform", onsubmit: event => {
      event.preventDefault();
      send();
    } }, about, element("div", { class: "chatrow" },
      iconButton("link", "Приложить выбранную на доске вещь", () => {
        const [id] = screen.tools.selection;
        if (id) {
          this.about = id;
          showAbout();
        } else {
          toast("Сначала выберите вещь на доске");
        }
      }, { "data-chat": "about" }), area,
      element("button", { type: "submit", class: "primary", "data-chat": "send", "aria-label": "Отправить" }, icon("send", 18))));
  }

  show({ isNew = false }) {
    const { list } = this;
    if (!list) {
      return;
    }
    const wasAtEnd = list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_END;
    const nodes = [];
    let shownDay = "";
    let before = null;
    for (const message of this.messages) {
      if (day(message.created) !== shownDay) {
        shownDay = day(message.created);
        before = null;
        nodes.push(element("p", { class: "chatday" }, shownDay));
      }
      const isNext = before && before.person === message.person && message.created - before.created < 300000;
      nodes.push(this.node(message, isNext));
      before = message;
    }
    list.replaceChildren(...(this.messages.length ? [this.hasOlder
      ? element("button", { type: "button", class: "ghost", "data-chat": "older",
      onclick: () => this.readOlder().catch(error => toast(error.message, { isBad: true })) }, "Раньше") : null, ...nodes].filter(Boolean)
      : [element("p", { class: "empty" }, "Здесь говорят обо всей доске. Об одной вещи удобнее комментарием на ней.")]));
    if (isNew && wasAtEnd) {
      list.scrollTop = list.scrollHeight;
    }
  }

  node({ id, person, name, text, object, people, created, removed }, isNext) {
    const { store, tools } = this.screen;
    const isMine = person === this.me;
    const thing = object && store.objects.get(object);
    const called = people.map(entry => ({ id: entry, name: this.names.get(entry) })).filter(entry => entry.name);
    return element("article", { class: `chatline${isMine ? " is-mine" : ""}${isNext ? " is-next" : ""}`, "data-message": id },
      isNext ? null : element("header", {}, element("b", {}, isMine ? "Вы" : name),
        element("time", { title: fullTime(created) }, clock(created))),
      removed ? element("p", { class: "muted" }, "Сообщение убрано") : element("p", {},
        piecesOf(text, called).map(({ text: words, href, person: who }) => (href
        ? element("a", { href, target: "_blank", rel: "noopener noreferrer nofollow" }, words) : who
          ? element("b", { class: "called" }, words) : words))),
      !removed && object ? element("button", { type: "button", class: "chatthing", "data-chat-thing": object, disabled: !thing,
        onclick: () => {
        this.screen.showObject(thing);
        tools.select([object]);
      } }, icon("link", 14), thing ? shortText(thing, 40) : "вещь убрана с доски") : null,
      !removed && (isMine || store.me.level === "manage") ? iconButton("close", "Убрать сообщение", async () => {
        await call("chat_remove", { board: this.screen.boardId, message: id }).catch(error => toast(error.message, { isBad: true }));
        this.hurry();
      }, { class: "tool small chatremove", "data-chat": "remove" }) : null);
  }
}

const chats = new WeakMap();
export function startChat(screen) {
  const chat = new Chat(screen);
  chats.set(screen, chat);
  chat.mark();
  return chat;
}
export const chatOf = screen => chats.get(screen);
export const chatPanel = side => chatOf(side.screen).build();
