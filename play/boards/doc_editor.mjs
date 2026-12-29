// The editor of a document: one place for typing on the board and on the whole screen. The browser types letters into a paragraph, the
// words
// are read back; everything that touches more than one paragraph (Enter, joining, pasting, moving) is done here on the blocks themselves.
// What others write arrives between the letters: words are joined (doc_sync.mjs joinTexts), the caret goes with its words.
import { announce } from "./speech.mjs";
import { BlockList, placeIn, pointAt, readLetters, readText } from "./doc_dom.mjs";
import { withDocKeys } from "./doc_keys.mjs";
import { withDocHints } from "./doc_hints.mjs";
import { withDocHands } from "./doc_hands.mjs";
import { cellField } from "./shared/cells.mjs";
import { blocksOf, DOC_LETTERS, DOC_LETTERS_NEAR, insertBlocks, isOldDoc, LIST_KINDS, removeBlocks, SILENT_KINDS, upgraded,
} from "./shared/doc_blocks.mjs";
import { blocksFromMarkdown } from "./shared/doc_markdown.mjs";
import { hasProposals, lettersIn, marksOf, movedPlace, plainOf, plainText, proposed, restyled, styleOf,
  textOfLetters } from "./shared/doc_marks.mjs";
import { appliedTo, goneSet, joinTexts, movedCaret, wordsSet } from "./shared/doc_sync.mjs";
import { mayEmbed } from "./shared/doc_make.mjs";
import { widgetChange } from "./shared/widgets.mjs";
import { element, toast } from "./dom.mjs";

const SAVE_MS = 500;
const SAVE_AT_LATEST_MS = 2500;
export const DOC_CLIP = "application/x-studio-doc";
const ADDRESS = /^(https?:\/\/|mailto:)\S+$/i;

class Core extends EventTarget {
  // isPlain: only reading, whoever looks (an old version, a reader).
  constructor(screen, id) {
    super();
    this.screen = screen;
    this.store = screen.store;
    this.id = id;
    this.known = new Map();
    this.dirty = new Set();
    this.isSuggesting = false;
    this.typingLook = null;
    this.chosen = new Set();
    this.stop = new AbortController();
    this.root = element("div", { class: "doctext", role: "textbox", "aria-multiline": "true", "aria-label": "Текст документа",
      spellcheck: "true" });
    this.note = element("div", { class: "docnote", hidden: true });
    this.node = element("div", { class: "docpaper" }, this.note, this.root);
    this.list = new BlockList(this.root, { theme: () => screen.view.theme, objects: () => this.store.objects,
      picture: image => screen.view.pictureOf(image), isOpenTalk: talk => !this.store.objects.get(talk)?.resolved });
    const { signal } = this.stop;
    const listen = (target, name, run, more = {}) => target.addEventListener(name, run.bind(this), { signal, ...more });
    listen(this.root, "beforeinput", this.beforeInput);
    listen(this.root, "input", this.afterInput);
    listen(this.root, "compositionstart", () => {
      this.isComposing = true;
    });
    listen(this.root, "compositionend", () => {
      this.isComposing = false;
      this.afterInput({ inputType: "insertCompositionText" });
      this.follow();
    });
    listen(this.root, "keydown", this.keyDown);
    listen(this.root, "copy", this.copy);
    listen(this.root, "cut", this.copy);
    listen(this.root, "paste", this.paste);
    listen(this.root, "drop", event => event.preventDefault());
    listen(this.root, "dragstart", event => event.preventDefault());
    listen(document, "selectionchange", this.caretMoved);
    listen(window, "pagehide", this.save);
    listen(this.store, "objects", this.follow);
    this.startHands(listen);
    this.follow();
  }

  emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  get object() {
    return this.store.objects.get(this.id) || this.last;
  }

  get canEdit() {
    return this.store.canEdit && !this.object.locked;
  }

  get blocks() {
    return blocksOf(this.object);
  }

  blockOf(key) {
    return this.blocks.find(block => block.key === key);
  }

  get who() {
    const { id, name } = this.store.me;
    return `${id}~${name.replace(/[~,]/g, " ").slice(0, 40)}`;
  }

  // ---------------------------------------------------------------- the picture of the document

  follow() {
    const found = this.store.objects.get(this.id);
    if (!found) {
      return;
    }
    this.last = found;
    const object = this.inBlocks(found);
    const { caret, mayType } = this;
    this.root.contentEditable = mayType ? "true" : "false";
    this.root.setAttribute("aria-readonly", String(!mayType));
    // The letter being composed right now belongs to the browser: this paragraph is joined when it is finished.
    const composed = this.isComposing && caret?.to.key;
    const { set, moves } = joinTexts(object, this.unsaved(caret, composed));
    const joined = Object.keys(set).length ? appliedTo(object, set) : object;
    this.list.show(joined, { skip: key => key === composed });
    this.dirty = new Set(composed && this.dirty.has(composed) ? [composed] : []);
    let hasReturned = false;
    for (const { key, text } of blocksOf(joined)) {
      const now = object[cellField(key, "text")];
      if (key === composed) {
        continue;
      }
      if (now === undefined && set[cellField(key, "text")] !== undefined) {
        hasReturned = true;   // somebody took this block away while I was writing in it: its words go out at once
        this.dirty.add(key);
      } else {
        this.known.set(key, { text: String(now ?? ""), object });
        if (text !== String(now ?? "")) {
          this.dirty.add(key);
        }
      }
    }
    this.known.forEach((_, key) => this.list.nodes.has(key) || this.known.delete(key));
    if (caret && !this.chosen.size && !this.wantedCaret && moves.length && !composed) {
      const [from, to] = [caret.from, caret.to].map(spot => movedCaret(moves, spot) || spot);
      this.setCaret({ from, to });
    }
    if (hasReturned) {
      this.tellTyping(true);
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.save(), 0);
    } else if (this.dirty.size && !this.saveTimer) {
      this.plan();
    }
    this.showChosen();
    this.showNote();
    this.emit("changed");
  }

  // An old document of one text is read as the blocks its first edit will turn it into.
  inBlocks(object) {
    return isOldDoc(object) ? appliedTo(object, joinTexts(object, upgraded(object)).set) : object;
  }

  // What is typed here and not saved yet, as an edit; and the paragraphs of the caret as they are seen, so that it goes with its words.
  unsaved(caret, composed) {
    const set = {};
    const add = (key, before, after) => key !== composed && Object.assign(set, wordsSet(key, before, after, this.known.get(key).object));
    for (const key of this.dirty) {
      const node = this.list.nodes.get(key);
      node && this.known.has(key) && node.shown !== this.known.get(key).text && add(key, this.known.get(key).text, node.shown);
    }
    for (const { key } of caret && !this.wantedCaret ? [caret.from, caret.to] : []) {
      const shown = this.list.nodes.get(key)?.shown;
      if (typeof shown === "string" && this.known.has(key) && !this.dirty.has(key)) {
        add(key, shown, shown);
      }
    }
    return set;
  }

  get mayType() {
    return this.canEdit;
  }

  // The strip over the text: what is proposed, how much room is left.
  showNote() {
    const { blocks } = this;
    const count = blocks.filter(block => block.plus || (/[+-]=/.test(block.text) && hasProposals(lettersIn(block.text)))).length;
    this.letters = blocks.reduce((sum, block) => sum + (block.text.length > 60 ? plainOf(block.text).length : block.text.length), 0);
    const left = DOC_LETTERS - this.letters;
    const state = `${count} ${this.letters >= DOC_LETTERS_NEAR ? left : ""} ${this.isSuggesting} ${this.canEdit}`;
    if (this.noteState === state) {
      return;
    }
    this.noteState = state;
    const parts = [
      this.isSuggesting ? element("span", { class: "docmode" }, "Вы предлагаете правки: текст изменится, когда их примут") : null,
      count ? element("span", {}, `Предложено правок: ${count}`) : null,
      ...(count && this.canEdit ? [element("button", { type: "button", class: "ghost small", "data-action": "accept-all",
        onclick: () => this.decide(true) }, "Принять все"), element("button", { type: "button", class: "ghost small",
        "data-action": "reject-all", onclick: () => this.decide(false) }, "Отклонить все")] : []),
      this.letters >= DOC_LETTERS_NEAR ? element("span", { class: "docroom" }, left > 0
        ? `Осталось места: ${left.toLocaleString("ru")} знаков. Дальше лучше начать второй документ`
        : "Место кончилось: в документе помещается 80 000 знаков. Начните второй документ") : null,
    ].filter(Boolean);
    this.note.hidden = !parts.length;
    this.note.replaceChildren(...parts);
  }

  // ---------------------------------------------------------------- the caret: { from: { key, place }, to: { key, place } }

  placeOf(node, offset) {
    const start = node === this.root ? node.childNodes[Math.min(offset, node.childNodes.length - 1)] : node;
    const block = (start?.nodeType === Node.ELEMENT_NODE ? start : start?.parentElement)?.closest(".docblock");
    if (!block || !this.root.contains(block)) {
      return null;
    }
    const isSilent = SILENT_KINDS.includes(block.dataset.kind);
    const isPast = node === this.root && offset >= node.childNodes.length;
    return { key: block.dataset.key, place: isSilent || (node === this.root && !isPast) ? 0 : isPast ? readLetters(block).length
      : placeIn(block, node, offset) };
  }

  get caret() {
    const selection = getSelection();
    if (!selection.rangeCount || !this.root.contains(selection.anchorNode)) {
      return null;
    }
    const range = selection.getRangeAt(0);
    const from = this.placeOf(range.startContainer, range.startOffset);
    const to = range.collapsed ? from : this.placeOf(range.endContainer, range.endOffset);
    return from && to ? { from, to } : null;
  }

  setCaret({ from, to = from }) {
    const point = ({ key, place }) => {
      const node = this.list.nodes.get(key);
      return node && pointAt(node, place);
    };
    const [start, end] = [point(from), point(to)];
    if (!start || !end) {
      return;
    }
    this.chosen.clear();
    this.showChosen();
    if (document.activeElement !== this.root) {
      this.root.focus({ preventScroll: true });
    }
    getSelection().setBaseAndExtent(...start, ...end);
    this.showCaret();
  }

  showCaret() {
    const node = this.caret && this.list.nodes.get(this.caret.to.key);
    node?.scrollIntoView({ block: "nearest" });
  }

  putCaret(key, place = 0) {
    this.setCaret({ from: { key, place } });
  }

  caretMoved() {
    const { caret } = this;
    if (caret && !this.isComposing) {
      const spot = `${caret.to.key}:${caret.to.place}`;
      if (this.lookSpot !== spot) {
        this.typingLook = null;
      }
      this.lookSpot = spot;
    }
    this.followHint();
    this.emit("caret");
  }

  // Blocks between the two ends of the selection, or the chosen ones.
  get touched() {
    if (this.chosen.size) {
      return this.blocks.filter(block => this.chosen.has(block.key));
    }
    const { caret, blocks } = this;
    if (!caret) {
      return [];
    }
    const [first, last] = [caret.from, caret.to].map(({ key }) => blocks.findIndex(block => block.key === key));
    return blocks.slice(first, last + 1);
  }

  lettersOf(key) {
    const node = this.list.nodes.get(key);
    return node && !SILENT_KINDS.includes(node.dataset.kind) ? lettersIn(node.shown) : [];
  }

  // ---------------------------------------------------------------- saving

  // The words typed since the last saving, as fields.
  takeWords() {
    const set = {};
    for (const key of this.dirty) {
      const node = this.list.nodes.get(key);
      const before = this.known.get(key);
      if (node && before && node.shown !== before.text) {
        Object.assign(set, wordsSet(key, before.text, node.shown, before.object));
        this.known.set(key, { ...before, text: node.shown });
      }
    }
    this.dirty.clear();
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.waitsSince = 0;
    this.tellTyping(false);
    return set;
  }

  // «Сохранено» stands on the board only when the last words are on their way as well.
  tellTyping(isTyping) {
    if (!!this.store.isTyping !== isTyping) {
      this.store.isTyping = isTyping;
      this.store.emit("status");
    }
  }

  plan() {
    this.tellTyping(true);
    this.waitsSince ||= Date.now();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), Math.max(0, Math.min(SAVE_MS, this.waitsSince + SAVE_AT_LATEST_MS - Date.now())));
  }

  save() {
    if (this.dirty.size) {
      this.apply({});
    }
    this.tellTyping(false);
  }

  // One change of the document, together with the words typed before it: one step for Ctrl+Z.
  apply(set, { caret = null, more = [] } = {}) {
    if (!this.canEdit) {
      return false;
    }
    const words = this.takeWords();
    const { object } = this;
    const whole = { ...upgraded(object), ...words, ...set };
    if (!Object.keys(whole).length && !more.length) {
      return false;
    }
    this.wantedCaret = caret;
    this.store.edit([{ id: this.id, set: widgetChange(object, whole) }, ...more]);
    this.follow();
    this.wantedCaret = null;
    if (caret) {
      this.setCaret(caret);
    }
    return true;
  }

  // New words of one block, against what the service knows of it.
  words(key, text) {
    const before = this.known.get(key) || { text: "", object: this.object };
    this.dirty.delete(key);
    this.known.set(key, { ...before, text });
    return wordsSet(key, before.text, text, before.object);
  }

  // Blocks go away. taker: the block that has their words from now on; without one only what was in them before goes, and what somebody
  // is writing in them stays.
  gone(keys, taker = "") {
    const object = this.inBlocks(this.object);
    keys.forEach(key => this.dirty.delete(key));
    return goneSet(object, removeBlocks(object, keys), keys, { taker,
      seen: key => this.known.get(key)?.text ?? String(object[cellField(key, "text")] ?? "") });
  }

  // ---------------------------------------------------------------- typing

  beforeInput(event) {
    const { inputType } = event;
    if (!this.canEdit || this.chosen.size) {
      event.preventDefault();
      return;
    }
    const own = { insertParagraph: () => this.breakBlock(), insertLineBreak: () => this.insertText("\n"),
      historyUndo: () => this.undo(), historyRedo: () => this.redo(), insertFromDrop: () => {}, insertFromPaste: () => {},
      deleteByCut: () => {}, deleteByDrag: () => {} }[inputType];
    if (own || inputType.startsWith("format")) {
      event.preventDefault();
      own?.();
      return;
    }
    const { caret } = this;
    if (!caret) {
      return;
    }
    const isInsert = inputType.startsWith("insert");
    if (isInsert && this.letters >= DOC_LETTERS && !event.isComposing) {
      event.preventDefault();
      this.sayFull();
      return;
    }
    const isOne = caret.from.key === caret.to.key;
    const isPoint = isOne && caret.from.place === caret.to.place;
    if (!isOne) {
      event.preventDefault();
      this.deleteRange(caret, isInsert ? event.data || "" : "");
    } else if (isPoint && inputType.startsWith("delete") && this.deleteAtEdge(caret.from, /Forward/.test(inputType))) {
      event.preventDefault();
    } else if (isInsert && this.typingLook && event.data && !event.isComposing) {
      event.preventDefault();
      this.insertText(event.data, this.typingLook);
    } else {
      this.beforeKind = inputType;
    }
  }

  afterInput({ inputType = "" }) {
    if (this.isComposing) {
      return;
    }
    const { caret } = this;
    const node = caret && this.list.nodes.get(caret.to.key);
    if (!node || node.shown === undefined) {
      this.follow();
      return;
    }
    const before = node.shown;
    let letters = readLetters(node);
    let { place } = caret.to;
    let isRough = !letters.length || !!node.querySelector(":scope :not([data-style]):not(br)") || node.lastChild?.nodeName !== "BR"
      && letters.at(-1)?.text === "\n";
    if (this.isSuggesting) {
      const offered = proposed(lettersIn(before), letters, this.who);
      place = movedPlace(letters, offered, place);
      while (/Forward/.test(inputType) && offered[place] && marksOf(offered[place].style).removed) {
        place += 1;
      }
      letters = offered;
      isRough = true;
    }
    const text = textOfLetters(letters);
    node.shown = text;
    this.dirty.add(caret.to.key);
    const shortcut = inputType === "insertText" && this.shortcutAt(caret.to.key, letters, place);
    if (shortcut) {
      shortcut();
      return;
    }
    if (isRough) {
      this.refill(caret.to.key, text);
      this.setCaret({ from: { key: caret.to.key, place } });
    }
    this.plan();
    this.hintAfter(inputType, caret.to.key, letters, place);
    this.emit("typed");
  }

  // Draws a paragraph anew from its words.
  refill(key, text) {
    const node = this.list.nodes.get(key);
    node.shown = null;
    const dirty = this.dirty.has(key);
    this.list.show(this.object, { textOf: block => (block.key === key ? text : this.list.nodes.get(block.key).shown),
      skip: other => other !== key });
    if (dirty) {
      this.dirty.add(key);
    }
  }

  sayFull() {
    toast("В документе уже 80 000 знаков, больше не помещается. Начните второй документ", { isBad: true });
  }

  // look: marks the new words get; without it they look like the letter before them.
  insertText(words, look = null) {
    const { caret } = this;
    if (!caret) {
      return;
    }
    if (caret.from.key !== caret.to.key) {
      this.deleteRange(caret, words);
      return;
    }
    const { key } = caret.from;
    const before = this.lettersOf(key);
    const marks = marksOf(before[caret.from.place - 1]?.style || "");
    const style = styleOf(look || { ...marks, person: "", day: "", added: "", removed: "" });
    this.insertLetters([...words].map(text => ({ text, style })), { isTyped: true });
  }

  insertLetters(fresh, { caret = this.caret, isTyped = false } = {}) {
    const { key } = caret.from;
    const before = this.lettersOf(key);
    let after = [...before.slice(0, caret.from.place), ...fresh, ...before.slice(caret.to.key === key ? caret.to.place : before.length)];
    let place = caret.from.place + fresh.length;
    if (this.isSuggesting) {
      const offered = proposed(before, after, this.who);
      place = movedPlace(after, offered, place);
      after = offered;
    }
    const text = textOfLetters(after);
    if (isTyped) {
      this.dirty.add(key);
      this.refill(key, text);
      this.list.nodes.get(key).shown = text;
      this.setCaret({ from: { key, place } });
      this.plan();
      this.emit("typed");
      return;
    }
    this.apply(this.words(key, text), { caret: { from: { key, place } } });
  }

  // Enter: the words behind the caret go to a new block. An empty line of a list becomes plain text.
  breakBlock() {
    const { caret } = this;
    if (!caret) {
      return;
    }
    if (caret.from.key !== caret.to.key) {
      this.deleteRange(caret);
      return;
    }
    const { key, place } = caret.from;
    const block = this.blockOf(key);
    const letters = this.lettersOf(key);
    if (block.kind === "code" || (this.isSuggesting && place < letters.length)) {
      this.insertText("\n", {});
      return;
    }
    if (!letters.length && (LIST_KINDS.includes(block.kind) || ["quote", "callout"].includes(block.kind))) {
      this.setKind(block.level ? block.kind : "p", { keys: [key], level: Math.max(0, block.level - 1) });
      return;
    }
    if (letters.map(letter => letter.text).join("") === "---" && block.kind === "p") {
      this.makeLine(key);
      return;
    }
    const head = letters.slice(0, place);
    const tail = letters.slice(caret.to.place);
    const kind = LIST_KINDS.includes(block.kind) ? block.kind : "p";
    const isBefore = !head.length && tail.length;
    const fresh = isBefore ? { kind, level: block.level, text: "" } : { kind, level: LIST_KINDS.includes(kind) ? block.level : 0,
      text: textOfLetters(tail), ...(this.isSuggesting ? { plus: this.who } : {}) };
    const index = this.blocks.findIndex(entry => entry.key === key);
    const { set, keys } = insertBlocks(this.object, [fresh], isBefore ? this.blocks[index - 1]?.key ?? null : key);
    this.apply({ ...set, ...(isBefore ? {} : this.words(key, textOfLetters(head))) }, { caret: { from: { key: isBefore ? key : keys[0],
      place: 0 } } });
  }

  // Backspace at the start of a block, Delete at its end. Returns false when the browser may delete a letter.
  deleteAtEdge({ key, place }, isForward) {
    const { blocks } = this;
    const index = blocks.findIndex(block => block.key === key);
    const block = blocks[index];
    const { length } = this.lettersOf(key);
    if (isForward ? place < length : place > 0) {
      return false;
    }
    if (!isForward && (block.kind !== "p" || block.level)) {
      this.setKind(block.level ? block.kind : "p", { keys: [key], level: Math.max(0, block.level - 1) });
      return true;
    }
    const other = blocks[index + (isForward ? 1 : -1)];
    if (!other) {
      return true;
    }
    if (SILENT_KINDS.includes(other.kind)) {
      if (length || blocks.length < 2 || isForward) {
        this.choose([other.key]);
      } else {
        this.apply(this.gone([key]));
        this.choose([other.key]);
      }
      return true;
    }
    if (this.isSuggesting) {
      toast("Склеить два абзаца можно в обычной правке: выключите предложения");
      return true;
    }
    const [first, second] = isForward ? [block, other] : [other, block];
    const joined = [...this.lettersOf(first.key), ...this.lettersOf(second.key)];
    const at = this.lettersOf(first.key).length;
    this.apply({ ...this.gone([second.key], first.key), ...this.words(first.key, textOfLetters(joined)) },
      { caret: { from: { key: first.key, place: at } } });
    return true;
  }

  // Takes away everything between the two ends, puts `words` there.
  deleteRange({ from, to }, words = "") {
    const { blocks } = this;
    const inner = blocks.slice(blocks.findIndex(block => block.key === from.key), blocks.findIndex(block => block.key === to.key) + 1);
    if (this.isSuggesting) {
      const set = {};
      inner.filter(block => !SILENT_KINDS.includes(block.kind)).forEach(({ key }) => {
        const letters = this.lettersOf(key);
        const kept = letters.filter((_, index) => (key === from.key && index < from.place) || (key === to.key && index >= to.place));
        Object.assign(set, this.words(key, textOfLetters(proposed(letters, kept, this.who))));
      });
      this.apply(set, { caret: { from } });
      return;
    }
    const isSilent = key => SILENT_KINDS.includes(this.blockOf(key).kind);
    const head = isSilent(from.key) ? [] : this.lettersOf(from.key).slice(0, from.place);
    const tail = isSilent(to.key) ? [] : this.lettersOf(to.key).slice(to.place);
    const style = head.at(-1)?.style || "";
    const text = textOfLetters([...head, ...[...words].map(letter => ({ text: letter, style })), ...tail]);
    const gone = inner.filter(block => block.key !== from.key);
    const things = this.thingsIn(inner);
    const { set, keys: [fresh] } = isSilent(from.key) ? insertBlocks(this.object, [{ kind: "p", text }], from.key) : { set: {}, keys: [] };
    const removed = isSilent(from.key) ? inner : gone;
    this.apply({ ...this.gone(removed.map(block => block.key), fresh || from.key), ...set, ...(fresh ? {} : this.words(from.key, text)) },
      { caret: { from: { key: fresh || from.key, place: head.length + [...words].length } }, more: things });
  }

  // Things of the board go to the trash together with their blocks; Ctrl+Z brings both back.
  thingsIn(blocks) {
    return blocks.filter(block => block.ref && this.store.objects.get(block.ref)?.inDoc === this.id)
      .map(block => ({ id: block.ref, set: { deleted: true } }));
  }

  undo() {
    this.save();
    this.store.undo();
  }

  redo() {
    this.save();
    this.store.redo();
  }

  // ---------------------------------------------------------------- the clipboard

  copy(event) {
    const { caret, touched } = this;
    const isWhole = this.chosen.size > 0;
    if (!event.clipboardData || (!caret && !isWhole)) {
      return;
    }
    event.preventDefault();
    const blocks = touched.map(({ key, kind, level, done, icon, ref, wide, high }) => {
      const letters = this.lettersOf(key);
      const from = !isWhole && key === caret.from.key ? caret.from.place : 0;
      const until = !isWhole && key === caret.to.key ? caret.to.place : letters.length;
      return { kind, level, done, icon, ref, wide, high, text: textOfLetters(letters.slice(from, until)) };
    });
    event.clipboardData.setData(DOC_CLIP, JSON.stringify({ isInline: !isWhole && blocks.length === 1, blocks }));
    event.clipboardData.setData("text/plain", this.markdownOf(blocks, { isInline: blocks.length === 1 && !isWhole }));
    if (event.type === "cut" && this.canEdit) {
      if (isWhole) {
        this.removeChosen();
      } else if (caret.from.key === caret.to.key) {
        this.insertLetters([], { caret });
      } else {
        this.deleteRange(caret);
      }
    }
  }

  paste(event) {
    event.preventDefault();
    const data = event.clipboardData;
    if (!data || !this.canEdit) {
      return;
    }
    const pictures = [...data.files].filter(file => file.type.startsWith("image/"));
    if (pictures.length) {
      this.addPictures(pictures);
      return;
    }
    let clip = null;
    try {
      clip = JSON.parse(data.getData(DOC_CLIP));
    } catch (error) { /* came from another program */ }
    const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
    const code = this.caret && this.blockOf(this.caret.from.key)?.kind === "code";
    if (clip?.isInline && Array.isArray(clip.blocks) && typeof clip.blocks[0]?.text === "string") {
      this.putLetters(lettersIn(clip.blocks[0].text));
    } else if (Array.isArray(clip?.blocks)) {
      this.putBlocks(clip.blocks.filter(block => block && typeof block.text === "string" && block.kind !== "embed"));
    } else if (ADDRESS.test(text.trim()) && this.hasWords) {
      this.setLook({ link: text.trim() });
    } else if (ADDRESS.test(text.trim())) {
      this.putLetters([...text.trim()].map(letter => ({ text: letter, style: styleOf({ link: text.trim() }) })));
    } else if (code || !text.includes("\n")) {
      this.putLetters([...text].map(letter => ({ text: letter, style: "" })));
    } else {
      this.putBlocks(blocksFromMarkdown(text));
    }
  }

  get hasWords() {
    const { caret } = this;
    return !!caret && (caret.from.key !== caret.to.key || caret.from.place !== caret.to.place);
  }

  // How many more letters fit; what is longer is refused whole, so nothing is cut off silently.
  hasRoom(count) {
    if (this.letters + count > DOC_LETTERS) {
      toast(`Не помещается: в документе ${this.letters.toLocaleString("ru")} знаков из 80 000, вставка на ${count.toLocaleString("ru")}`,
        { isBad: true });
      return false;
    }
    return true;
  }

  putLetters(letters) {
    if (!this.hasRoom(letters.length)) {
      return;
    }
    const { caret } = this;
    if (caret && caret.from.key !== caret.to.key) {
      this.deleteRange(caret);
    }
    if (this.caret) {
      this.insertLetters(letters);
    }
  }

  // Blocks come after the one with the caret; an empty one gives its place to them.
  putBlocks(blocks, { more = [], docId = "" } = {}) {
    if (!blocks.length || !this.hasRoom(blocks.reduce((sum, block) => sum + block.text.length, 0)) || docId) {
      return;
    }
    const last = this.touched.at(-1) || this.blocks.at(-1);
    const isEmpty = last && last.kind === "p" && !this.lettersOf(last.key).length;
    const { set, keys } = insertBlocks(this.object, blocks.map(block => ({ ...block, ...(this.isSuggesting ? { plus: this.who } : {}) })),
      last?.key ?? null);
    const end = blocks.at(-1);
    this.apply({ ...(isEmpty ? this.gone([last.key]) : {}), ...set }, { more,
      caret: SILENT_KINDS.includes(end.kind) ? null : { from: { key: keys.at(-1), place: lettersIn(end.text).length } } });
  }

  // ---------------------------------------------------------------- looks and kinds

  // Every touched piece of a paragraph as [key, from, until].
  get pieces() {
    const { caret } = this;
    return this.touched.filter(block => !SILENT_KINDS.includes(block.kind)).map(({ key }) => [key,
      !this.chosen.size && key === caret.from.key ? caret.from.place : 0,
      !this.chosen.size && key === caret.to.key ? caret.to.place : this.lettersOf(key).length]);
  }

  // The marks that every chosen letter has.
  get look() {
    if (this.typingLook) {
      return this.typingLook;
    }
    const { caret } = this;
    if (caret && !this.hasWords && !this.chosen.size) {
      return marksOf(this.lettersOf(caret.from.key)[caret.from.place - 1]?.style || "");
    }
    const all = this.pieces.flatMap(([key, from, until]) => this.lettersOf(key).slice(from, until)).map(letter => marksOf(letter.style));
    const [first = {}, ...rest] = all;
    return Object.fromEntries(Object.entries(first).filter(([name, value]) => rest.every(marks => marks[name] === value)));
  }

  setLook(change) {
    if (!this.canEdit) {
      return;
    }
    const { caret } = this;
    if (caret && !this.hasWords && !this.chosen.size) {
      this.typingLook = { ...this.look, person: "", day: "", talk: "", added: "", removed: "", ...change };
      this.emit("caret");
      return;
    }
    const set = {};
    for (const [key, from, until] of this.pieces) {
      Object.assign(set, this.words(key, textOfLetters(restyled(this.lettersOf(key), from, until, change))));
    }
    this.apply(set, { caret: this.chosen.size ? null : caret });
  }

  toggleLook(name) {
    this.setLook({ [name]: this.look[name] ? "" : true });
  }

  setKind(kind, { keys = this.touched.map(block => block.key), level, icon } = {}) {
    const { caret } = this;
    const set = {};
    for (const key of keys.filter(name => !SILENT_KINDS.includes(this.blockOf(name)?.kind))) {
      set[cellField(key, "kind")] = kind === "p" ? null : kind;
      if (level !== undefined || !LIST_KINDS.includes(kind)) {
        set[cellField(key, "level")] = level || null;
      }
      if (kind === "callout") {
        set[cellField(key, "icon")] = icon || this.blockOf(key).icon || "💡";
      }
      if (kind === "code") {
        Object.assign(set, this.words(key, plainText(this.lettersOf(key).map(letter => letter.text).join(""))));
      }
    }
    this.apply(set, { caret });
  }

  shiftLevel(step) {
    const { caret } = this;
    const set = Object.fromEntries(this.touched.filter(block => !SILENT_KINDS.includes(block.kind))
      .map(({ key, level }) => [cellField(key, "level"), Math.max(0, Math.min(5, level + step)) || null]));
    this.apply(set, { caret });
  }

  // The empty paragraph becomes a line, typing goes on under it.
  makeLine(key) {
    const { set, keys } = insertBlocks(this.object, [{ kind: "line", text: "" }, { kind: "p", text: "" }], key);
    this.apply({ ...this.gone([key]), ...set }, { caret: { from: { key: keys[1], place: 0 } } });
  }

  say(text) {
    announce(text);
  }

  mayTake(thing) {
    return this.canEdit && mayEmbed(thing);
  }

  close() {
    this.save();
    this.closeHint();
    this.stop.abort();
    clearTimeout(this.saveTimer);
    this.node.remove();
  }
}

export class DocEditor extends withDocHands(withDocHints(withDocKeys(Core))) {}
export { readText };
