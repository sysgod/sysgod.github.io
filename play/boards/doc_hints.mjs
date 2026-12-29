// Lists that open while typing: «/» blocks, «@» people and days, «:» emoji. The words behind the sign narrow the list.
import { blocksOf, BLOCK_KINDS } from "./shared/doc_blocks.mjs";
import { dayFromWords, dayInWords } from "./shared/doc_dates.mjs";
import { lettersIn, styleOf, textOfLetters } from "./shared/doc_marks.mjs";
import { findEmoji, QUICK_EMOJI } from "./shared/emoji.mjs";
import { element } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { boardPeople } from "./people.mjs";

const SIGNS = { "/": "blocks", "@": "people", ":": "emoji" };
const LONGEST_QUERY = 30;
const SHOWN = 9;
const DAY_NAMES = ["сегодня", "завтра", "послезавтра", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"];
export const KIND_ICONS = { p: "text", h1: "h1", h2: "h2", h3: "h3", bullet: "bullets", number: "numbers", check: "check", quote: "quote",
  callout: "callout", code: "code", line: "minus" };
const KIND_WORDS = { p: "текст абзац", h1: "заголовок большой", h2: "заголовок средний", h3: "заголовок маленький", bullet: "список точки",
  number: "список номера", check: "дела галочка чек-лист", quote: "цитата", callout: "выноска важно", code: "код",
    line: "черта разделитель" };
export const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export const withDocHints = Base => class extends Base {
  hintAfter(inputType, key, letters, place) {
    const typed = letters[place - 1]?.text;
    const before = letters[place - 2]?.text;
    if (!this.hint && inputType === "insertText" && SIGNS[typed] && (before === undefined || /[\s(«"]/.test(before))
      && this.blockOf(key)?.kind !== "code") {
      this.openHint(SIGNS[typed], key, place - 1);
    }
    this.followHint();
  }

  openHint(kind, key, start) {
    this.closeHint();
    const node = element("div", { class: "menu dochint", role: "listbox",
      "aria-label": { blocks: "Что вставить", people: "Человек или день",
      emoji: "Эмодзи" }[kind], onpointerdown: event => event.preventDefault() });
    this.hint = { kind, key, start, node, index: 0, items: [], query: null };
    document.body.append(node);
  }

  closeHint() {
    this.hint?.node.remove();
    this.hint = null;
  }

  // The words between the sign and the caret; the list closes when the caret leaves them.
  followHint() {
    const { hint, caret } = this;
    if (!hint) {
      return;
    }
    const letters = this.lettersOf(hint.key);
    const isHere = caret && caret.to.key === hint.key && caret.from.place === caret.to.place && caret.to.place > hint.start
      && SIGNS[letters[hint.start]?.text] === hint.kind;
    const query = isHere ? letters.slice(hint.start + 1, caret.to.place).map(letter => letter.text).join("") : null;
    if (query === null || query.length > LONGEST_QUERY || query.includes("\n") || (hint.kind !== "people" && /\s/.test(query))) {
      this.closeHint();
      return;
    }
    if (hint.query !== query) {
      hint.query = query;
      hint.index = 0;
      this.fillHint();
    }
  }

  async fillHint() {
    const { hint } = this;
    const { kind, query } = hint;
    const items = kind === "people" ? await this.peopleItems(query) : kind === "emoji" ? this.emojiItems(query) : this.blockItems(query);
    if (this.hint !== hint || hint.query !== query) {
      return;
    }
    hint.items = items.slice(0, kind === "blocks" ? 20 : SHOWN);
    hint.node.hidden = !hint.items.length && (kind !== "people" || query.length > 1);
    this.showHint();
  }

  showHint() {
    const { node, items, index } = this.hint;
    node.replaceChildren(...items.map((item, place) => element("button",
      { type: "button", class: `menuitem${place === index ? " is-on" : ""}`,
      role: "option", "aria-selected": String(place === index), "data-hint": item.name, onclick: () => this.takeHint(item) },
      item.icon ? icon(item.icon, 18) : element("i", { class: "dochintface" }, item.face || ""), element("span", {}, item.label),
      item.about ? element("span", { class: "muted" }, item.about) : null)),
    ...(items.length ? [] : [element("p", { class: "muted" }, "Имя или день: завтра, пятница, 5 марта")]));
    node.querySelector(".is-on")?.scrollIntoView({ block: "nearest" });
    const range = getSelection().rangeCount ? getSelection().getRangeAt(0).cloneRange() : null;
    const rect = range?.getClientRects()[0] || this.list.nodes.get(this.hint.key).getBoundingClientRect();
    const { width, height } = node.getBoundingClientRect();
    const isBelow = rect.bottom + height + 12 < innerHeight || rect.top < height + 12;
    node.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, rect.left - 12))}px`;
    node.style.top = `${isBelow ? Math.min(rect.bottom + 6, innerHeight - height - 8) : rect.top - height - 6}px`;
  }

  hintKey(event) {
    const { hint } = this;
    if (!hint || hint.node.hidden || event.ctrlKey || event.altKey || event.metaKey) {
      return null;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && hint.items.length) {
      return () => {
        hint.index = (hint.index + step + hint.items.length) % hint.items.length;
        this.showHint();
      };
    }
    if (event.key === "Escape") {
      return () => this.closeHint();
    }
    return (event.key === "Enter" || event.key === "Tab") && hint.items.length ? () => this.takeHint(hint.items[hint.index]) : null;
  }

  // The sign and its words go, the chosen thing comes to their place.
  takeHint(item) {
    const { key, start } = this.hint;
    const end = this.caret?.to.place ?? start + 1;
    this.closeHint();
    const letters = this.lettersOf(key);
    if (item.letters) {
      this.insertLetters(item.letters, { caret: { from: { key, place: start }, to: { key, place: end } } });
      return;
    }
    const rest = [...letters.slice(0, start), ...letters.slice(end)];
    this.apply(this.words(key, textOfLetters(rest)), { caret: { from: { key, place: start } } });
    item.run(key, rest);
  }

  // ---------------------------------------------------------------- what the lists hold

  blockItems(query) {
    const words = query.toLowerCase();
    const kinds = Object.entries(BLOCK_KINDS).filter(([kind]) => kind !== "embed").map(([kind, label]) => ({ name: kind, label,
      icon: KIND_ICONS[kind], words: KIND_WORDS[kind], run: (key, rest) => this.takeKind(kind, key, rest) }));
    const more = [
      { name: "picture", label: "Картинка", icon: "picture", words: "фото изображение", run: () => this.pickPictures() },
      { name: "person", label: "Человек", icon: "people", words: "человек имя упомянуть", about: "@", run: () => this.typeSign("@") },
      { name: "day", label: "Сегодняшний день", icon: "calendar", words: "дата день срок сегодня", about: "@",
        letters: [this.dayLetter(localToday())] },
      { name: "emoji", label: "Эмодзи", icon: "smile", words: "эмодзи смайл", about: ":", run: () => this.typeSign(":") },
    ];
    return [...kinds, ...more].filter(item => !words || `${item.label} ${item.words}`.toLowerCase().includes(words)
      || item.name.startsWith(words));
  }

  takeKind(kind, key, rest) {
    if (kind === "line") {
      if (rest.length) {
        this.putBlocks([{ kind: "line", text: "" }]);
      } else {
        this.makeLine(key);
      }
    } else if (rest.length) {
      this.putBlocks([{ kind, text: "", ...(kind === "callout" ? { icon: "💡" } : {}) }]);
    } else {
      this.setKind(kind, { keys: [key] });
    }
  }

  // Buttons do the same as the keyboard: the sign is typed and its list opens.
  typeSign(sign) {
    if (!this.caret) {
      const last = blocksOf(this.object).at(-1);
      this.putCaret(last.key, this.lettersOf(last.key).length);
    }
    const { key, place } = this.caret.from;
    const before = this.lettersOf(key)[place - 1]?.text;
    const words = before && !/\s/.test(before) ? ` ${sign}` : sign;
    this.insertText(words);
    this.openHint(SIGNS[sign], key, place + words.length - 1);
    this.followHint();
  }

  dayLetter(day) {
    return { text: "", style: styleOf({ day }) };
  }

  async peopleItems(query) {
    const words = query.trim().toLowerCase();
    const today = localToday();
    const day = dayFromWords(words, today);
    // «пят» is enough for the nearest Friday; without words the two nearest days stand under the people.
    const near = (words ? DAY_NAMES.filter(name => words.length > 1 && name.startsWith(words)) : DAY_NAMES.slice(0, 2))
      .map(name => dayFromWords(name, today)).filter(value => value && value !== day);
    const people = await boardPeople(this.screen);
    const space = { text: " ", style: "" };
    const dayItem = value => ({ name: `day_${value}`, label: dayInWords(value, today), about: dayInWords(value), icon: "calendar",
      letters: [this.dayLetter(value), space] });
    const isCalled = ({ id, name }) => name.toLowerCase().split(/\s+/).some(part => part.startsWith(words))
      || id.toLowerCase().startsWith(words)
      || name.toLowerCase().startsWith(words);
    return [...(day ? [dayItem(day)] : []), ...people.filter(isCalled).slice(0,
      6).map(({ id, name }) => ({ name: `person_${id}`, label: name,
      icon: "people", letters: [{ text: `@${name}`, style: styleOf({ person: id }) }, space] })), ...near.map(dayItem)];
  }

  emojiItems(query) {
    const found = query.length < 2 ? QUICK_EMOJI.map(emoji => ({ emoji, words: "" })) : findEmoji(query);
    return found.slice(0, SHOWN).map(({ emoji, words }) => ({ name: emoji, face: emoji, label: words.split(" ").slice(0, 3).join(" ")
      || emoji,
      letters: lettersIn(emoji) }));
  }
};
