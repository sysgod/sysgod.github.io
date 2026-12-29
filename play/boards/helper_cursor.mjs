// Where the assistant and the agents work, for everybody at the board: a cursor with a name and what it does. My own helper is told to the
// others through the live room, an agent is told by the service (core/block_ai.mjs, tellWork).
import { boundsOf, centerOf } from "./shared/geometry.mjs";
import { element } from "./dom.mjs";
import { icon } from "./icons.mjs";

const STAYS_MS = 6000;
const WORDS = { add_notes: "пишет стикеры", doc: "пишет документ", doc_edit: "правит документ", scheme: "рисует схему",
  scheme_set: "правит схему", diagram: "рисует схему",
  table: "делает таблицу", table_edit: "правит таблицу", comment: "пишет в обсуждении", talk_say: "пишет в обсуждении",
    arrange: "наводит порядок", notes_sort: "раскладывает стикеры",
  cluster: "раскладывает стикеры", remove: "убирает", edit: "правит", texts_set: "правит слова", prototype: "собирает экраны",
    screen_put: "собирает экран", mindmap: "рисует карту" };

export class HelperCursor {
  constructor(meeting) {
    this.meeting = meeting;
    this.screen = meeting.screen;
    this.shown = new Map();
    this.own = null;
    this.layer = element("div", { class: "helpercursors" });
    this.screen.page.append(this.layer);
    this.screen.helperCursor = this;
  }

  // My helper: work(words, at) until rest().
  work(given, at) {
    const words = given.replace(/^Мурка /, "");
    const { view } = this.screen;
    const spot = at || view.toWorld(view.width / 2, view.height * 0.4);
    this.own = { words, at: spot.map(Math.round) };
    this.show("own", { name: "Мурка", ...this.own });
  }

  rest() {
    this.own = null;
    this.hide("own");
  }

  said() {
    return { helper: this.own };
  }

  heard(message, person) {
    if (!("helper" in message) || person.isGuest) {
      return;
    }
    const { helper } = message;
    if (Array.isArray(helper?.at) && helper.at.every(Number.isFinite)) {
      this.show(person.connection, { name: `Мурка: ${person.name}`, words: String(helper.words || "").slice(0, 80), at: helper.at });
    } else {
      this.hide(person.connection);
    }
  }

  // A word of the service: an agent has just changed the board.
  told({ helper }) {
    if (!helper) {
      return;
    }
    const known = this.screen.store.objects.get(helper.object);
    const at = Array.isArray(helper.at) ? helper.at : known && known.type !== "connector" ? centerOf(boundsOf(known)) : null;
    if (at?.every(Number.isFinite)) {
      const key = `agent ${helper.name}`;
      this.show(key, { name: String(helper.name || "Агент").slice(0, 40), words: WORDS[helper.operation] || "работает здесь", at });
      clearTimeout(this.shown.get(key).timer);
      this.shown.get(key).timer = setTimeout(() => this.hide(key), STAYS_MS);
    }
  }

  gone(connection) {
    this.hide(connection);
  }

  show(key, { name, words, at }) {
    const known = this.shown.get(key)
      || { node: element("div", { class: "helpercursor", role: "status", "data-helper": key === "own" ? "own" : "other" }) };
    known.at = at;
    known.node.replaceChildren(icon("select", 20), element("span", {}, element("b", {}, name), words ? ` ${words}` : ""));
    this.shown.set(key, known);
    known.node.isConnected || this.layer.append(known.node);
    this.place();
  }

  hide(key) {
    clearTimeout(this.shown.get(key)?.timer);
    this.shown.get(key)?.node.remove();
    this.shown.delete(key);
  }

  // Beyond the edge of the screen it waits at the edge, so it is always seen that somebody works.
  place() {
    const { view } = this.screen;
    this.shown.forEach(({ node, at }) => {
      const [left, top] = view.toScreen(...at);
      const x = Math.max(8, Math.min(view.width - node.offsetWidth - 8, left));
      const y = Math.max(70, Math.min(view.height - 110, top));
      node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    });
  }

  close() {
    this.shown.forEach((_, key) => this.hide(key));
    this.layer.remove();
  }
}
