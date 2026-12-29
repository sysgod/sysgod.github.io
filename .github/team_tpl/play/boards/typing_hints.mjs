// Lists that open while typing in a plain field: «@» people, «:» emoji. For comments and for the words on an object.
import { findEmoji } from "./shared/emoji.mjs";
import { hintAt } from "./shared/talk_words.mjs";
import { element } from "./dom.mjs";

const SHOWN = 7;

// people() -> [{ id, name }] or a promise of them; onPerson(person) when somebody was chosen. -> { close() }
export function addHints(area, { people, onPerson = () => {} }) {
  let list = null;
  let items = [];
  let index = 0;
  let asked = 0;

  const close = () => {
    list?.remove();
    list = null;
    items = [];
  };

  const take = item => {
    const hint = hintAt(area.value, area.selectionStart);
    if (!hint) {
      close();
      return;
    }
    area.setRangeText(item.words, hint.from, area.selectionStart, "end");
    item.person && !item.person.isMate && onPerson(item.person);   // a helper is called by its name in the words, it is nobody of the team
    close();
    area.dispatchEvent(new Event("input", { bubbles: true }));
    area.focus({ preventScroll: true });
  };

  const place = () => {
    const box = area.getBoundingClientRect();
    const { width, height } = list.getBoundingClientRect();
    const isBelow = box.bottom + height + 8 < (visualViewport?.height || innerHeight) || box.top < height + 8;
    list.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, box.left))}px`;
    list.style.top = `${isBelow ? Math.min(box.bottom + 4, innerHeight - height - 8) : box.top - height - 4}px`;
  };

  const show = () => {
    if (!items.length) {
      close();
      return;
    }
    if (!list) {
      list = element("div", { class: "menu typinghint", role: "listbox", "aria-label": "Подсказки", onpointerdown: event => event.preventDefault() });
      document.body.append(list);
    }
    list.replaceChildren(...items.map((item, order) => element("button", { type: "button", role: "option", "data-hint": item.name,
      class: `menuitem${order === index ? " is-on" : ""}`, "aria-selected": String(order === index), onclick: () => take(item) },
      element("i", { class: "dochintface" }, item.face), element("span", {}, item.label))));
    place();
  };

  const follow = async () => {
    const hint = hintAt(area.value, area.selectionStart);
    asked += 1;
    const turn = asked;
    if (!hint || area.selectionStart !== area.selectionEnd) {
      close();
      return;
    }
    const query = hint.query.toLowerCase();
    const found = hint.sign === ":" ? findEmoji(query).slice(0, SHOWN).map(({ emoji, words }) => ({ name: emoji, face: emoji, label: words,
      words: emoji })) : (await people()).filter(({ name }) => name.toLowerCase().split(/\s+/).concat(name.toLowerCase())
      .some(word => word.startsWith(query))).slice(0, SHOWN).map(person => ({ name: person.id, face: person.name.slice(0, 1).toUpperCase(),
      label: person.name, words: `@${person.name} `, person }));
    if (turn !== asked) {
      return;
    }
    items = found;
    index = 0;
    show();
  };

  const onKey = event => {
    if (!list) {
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      index = (index + step + items.length) % items.length;
      show();
    } else if (event.key === "Enter" || event.key === "Tab") {
      take(items[index]);
    } else if (event.key === "Escape") {
      close();
    } else {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  area.addEventListener("input", follow);
  area.addEventListener("click", follow);
  area.addEventListener("keydown", onKey, true);
  area.addEventListener("blur", () => setTimeout(close, 150));
  return { close };
}
