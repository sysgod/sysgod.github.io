// Live cards: the title and state of a tracker item or a wiki page are read in this browser, with the rights of the person who looks.
import { call, hasService } from "./api.mjs";

const REFRESH_MS = 60000;
const AT_ONCE = 4;
const PRIORITY_LABEL = { blocker: "Блокер", high: "Высокий", normal: "Обычный", low: "Низкий" };
const STATUS_LABEL = {
  triage: "разобрать", new: "новое", clarify: "ждёт уточнения", planned: "в плане", in_work: "в работе", check: "проверить", done: "готово",
  rejected: "отклонено", duplicate: "дубликат", analyzed: "оценена", prototype: "прототип", production: "в продакшене", parked: "отложена",
};
const CLOSED = ["done", "rejected", "duplicate", "production", "parked"];

// The tracker names people by id; the list of names is read once and forgotten when it did not come.
const names = new Map();

async function nameOf(person) {
  if (person && !names.size) {
    const { people = [], agents = [] } = await call("people", {}, { service: "tracker" }).catch(() => ({}));
    [...people, ...agents].forEach(entry => names.set(entry.id || entry, entry.name || entry));
  }
  return names.get(person) || person || "";
}

async function readCard(code) {
  if (!hasService("tracker")) {
    return { problem: "Трекер не подключён" };
  }
  const { item } = await call("show", { code }, { service: "tracker" });
  const person = await nameOf(item.assignee);
  return {
    title: item.title, status: STATUS_LABEL[item.status] || item.status, closed: CLOSED.includes(item.status), priority: item.priority,
    priorityLabel: PRIORITY_LABEL[item.priority] || "", person,
  };
}

async function readPage(path) {
  if (!hasService("wiki")) {
    return { problem: "Вики не подключена" };
  }
  const { title } = await call("outline", { path }, { service: "wiki" });
  return { title };
}

export class CardFacts {
  constructor(view, store) {
    this.view = view;
    this.store = store;
    this.known = new Map();
    this.onObjects = () => this.refresh();
    store.addEventListener("objects", this.onObjects);
    this.timer = setInterval(() => document.hidden || this.refresh(), REFRESH_MS / 2);
    this.refresh();
  }

  close() {
    clearInterval(this.timer);
    this.store.removeEventListener("objects", this.onObjects);
  }

  async refresh() {
    if (this.isBusy) {
      return;
    }
    const now = Date.now();
    const wanted = [...this.store.objects.values()].filter(object => object.type === "card" || object.type === "wiki")
      .map(object => `${object.type}:${object.code || object.path}`).filter(key => now - (this.known.get(key) || 0) > REFRESH_MS);
    if (!wanted.length) {
      return;
    }
    this.isBusy = true;
    const queue = [...new Set(wanted)];
    const work = async () => {
      while (queue.length) {
        const key = queue.shift();
        const [type] = key.split(":", 1);
        const name = key.slice(type.length + 1);
        this.known.set(key, now);
        try {
          this.view.facts.set(key, await (type === "card" ? readCard(name) : readPage(name)));
        } catch (error) {
          const before = this.view.facts.get(key);
          this.view.facts.set(key, before?.title ? before : { problem: error.status === 404 ? "Не найдено" : error.message });
        }
        this.view.factsVersion += 1;
        this.view.invalidate();
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    this.isBusy = false;
  }
}
