// What one person knows about the talks of an open board: read or not, followed, labels, drafts that wait. The state of the others never
// comes here. Every open board has one: `screen.talk`.
import { call, isGuest } from "./api.mjs";
import { boardPeople } from "./people.mjs";

const DRAFTS = "boards_talk_drafts";
const HIDDEN = "boards_talk_hidden";
const MOST_DRAFTS = 60;

const readDrafts = () => {
  try {
    return JSON.parse(localStorage.getItem(DRAFTS) || "{}") || {};
  } catch {
    return {};
  }
};

export class TalkState extends EventTarget {
  constructor(screen, given) {
    super();
    this.screen = screen;
    this.names = new Map();
    this.known = { labels: [], read: {}, read_all: 0, follows: {}, muted: false, ...given };
    this.filter = { kind: "", label: "" };
    this.isHidden = sessionStorage.getItem(HIDDEN) === screen.boardId;
    screen.view.hidesTalk = this.isHidden;
    this.learnNames();
  }

  get store() {
    return this.screen.store;
  }

  tell() {
    this.dispatchEvent(new CustomEvent("change"));
    this.screen.view.invalidate();
  }

  async learnNames() {
    const people = await boardPeople(this.screen).catch(() => []);
    people.forEach(({ id, name }) => this.names.set(id, name));
    this.tell();
  }

  named(ids = []) {
    return ids.map(id => ({ id, name: this.names.get(id) || "" })).filter(person => person.name);
  }

  // ---------------------------------------------------------------- read and unread

  threads() {
    return [...this.store.objects.values()].filter(object => object.type === "comment");
  }

  // All answers of all threads in one walk: the panel and the pins ask for them many times.
  replies() {
    const { objects } = this.store;
    if (this.countedAt !== objects || this.revision !== objects.revision) {
      this.countedAt = objects;
      this.revision = objects.revision;
      this.answers = new Map();
      for (const object of objects.values()) {
        if (object.type === "reply") {
          this.answers.set(object.thread, [...(this.answers.get(object.thread) || []), object]);
        }
      }
      this.answers.forEach(list => list.sort((first, second) => (first.created || Infinity) - (second.created || Infinity)));
    }
    return this.answers;
  }

  repliesOf(thread) {
    return this.replies().get(thread.id) || [];
  }

  isUnread(thread) {
    if (isGuest() || !this.store.me) {
      return false;
    }
    const at = this.known.read[thread.id] ?? this.known.read_all;
    return [thread, ...this.repliesOf(thread)].some(message => message.author !== this.store.me.id
      && Math.max(message.created || 0, message.editedAt || 0) > at);
  }

  async mark(threads, { unread = false } = {}) {
    if (isGuest() || !threads.length) {
      return;
    }
    // Shown at once; the answer of the service then says the same.
    threads.forEach(thread => {
      this.known.read[thread.id] = unread ? 0 : Date.now() + this.store.clockShift;
    });
    this.tell();
    await this.ask("talk_read", { threads: threads.map(thread => thread.id), unread });
  }

  async markAll() {
    this.known.read = {};
    this.known.read_all = Date.now() + this.store.clockShift;
    this.tell();
    await this.ask("talk_read", { all: true });
  }

  async ask(operation, given = {}) {
    const { label, labels, ...rest } = await call(operation, { board: this.screen.boardId, ...given });
    Object.assign(this.known, rest.read ? rest : {}, labels ? { labels } : {});
    this.tell();
    return label;
  }

  // ---------------------------------------------------------------- labels, following

  labelOf(object) {
    const found = this.known.labels.find(label => label.id === object.label);
    // Somebody has just made this label on another page.
    if (object.label && !found && !this.isAsking) {
      this.isAsking = true;
      this.ask("talk_state").catch(() => {}).finally(() => setTimeout(() => {
        this.isAsking = false;
      }, 10000));
    }
    return found;
  }

  follows(thread) {
    const { me } = this.store;
    const messages = [thread, ...this.repliesOf(thread)];
    return this.known.follows[thread.id]
      ?? (this.known.follows.board || messages.some(message => message.author === me.id || message.mentions?.includes(me.person)));
  }

  followsBoard() {
    return this.known.follows.board ?? (this.store.me.level === "manage" && this.store.board.author_name === this.store.me.name);
  }

  // ---------------------------------------------------------------- the choice of threads

  isChosen(thread) {
    const { kind, label } = this.filter;
    const { me } = this.store;
    const messages = [thread, ...this.repliesOf(thread)];
    return (!label || thread.label === label) && (!kind
      || (kind === "mine" && messages.some(message => message.author === me.id))
      || (kind === "called" && messages.some(message => message.mentions?.includes(me.person)))
      || (kind === "unread" && (this.isUnread(thread) || thread.id === this.screen.side.thread)));
  }

  setHidden(isHidden) {
    this.isHidden = isHidden;
    this.screen.view.hidesTalk = isHidden;
    sessionStorage.setItem(HIDDEN, isHidden ? this.screen.boardId : "");
    this.tell();
  }

  // ---------------------------------------------------------------- drafts: what was begun waits where it was begun

  draftOf(place) {
    return readDrafts()[`${this.screen.boardId} ${place}`] || null;
  }

  keepDraft(place, draft) {
    const drafts = readDrafts();
    delete drafts[`${this.screen.boardId} ${place}`];
    const next = draft ? { ...drafts, [`${this.screen.boardId} ${place}`]: draft } : drafts;
    localStorage.setItem(DRAFTS, JSON.stringify(Object.fromEntries(Object.entries(next).slice(-MOST_DRAFTS))));
    this.dispatchEvent(new CustomEvent("draft"));
  }
}
