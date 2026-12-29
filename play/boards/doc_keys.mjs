// Keys of a document: kinds of paragraphs, looks, whole blocks. Signs at the start of a line become a heading, a list, a quote.
import { moveBlocks, insertBlocks, SILENT_KINDS } from "./shared/doc_blocks.mjs";
import { cellField } from "./shared/cells.mjs";
import { marksOf, restyled, textOfLetters } from "./shared/doc_marks.mjs";
import { toast } from "./dom.mjs";

const STARTS = [[/^#$/, { kind: "h1" }], [/^##$/, { kind: "h2" }], [/^###$/, { kind: "h3" }], [/^[-*•]$/, { kind: "bullet" }],
  [/^\d{1,3}[.)]$/, { kind: "number" }], [/^\[[ xх]?\]$/i, { kind: "check" }], [/^>$/, { kind: "quote" }], [/^!$/, { kind: "callout" }],
  [/^```$/, { kind: "code" }]];
// Signs around words. A sign must have a word right behind it, so "2 * 3 * 4" stays as it is.
const AROUND = [[/\*\*([^\s*][^*]*)\*\*$/, "bold", 2], [/(?<!\*)\*([^\s*][^*]*)\*$/, "italic", 1], [/~~([^\s~][^~]*)~~$/, "strike", 2],
  [/`([^`]+)`$/, "code", 1]];

// [what, keys, label]: the list in the menu of the document and in the help.
export const DOC_KEYS = [
  ["Обычный текст, заголовки 1, 2, 3", "Ctrl + Alt + 0 … 3"], ["Список, с номерами, дела", "Ctrl + Shift + 8, 7, 9"],
  ["Жирный, курсив, подчёркнутый", "Ctrl + B, I, U"], ["Зачёркнутый, код", "Ctrl + Shift + X, Ctrl + E"], ["Ссылка на словах", "Ctrl + K"],
  ["Вставить блок, человека, эмодзи", "/  @  :"], ["Выбрать блок целиком", "Esc, дальше ↑ ↓, Shift добавляет"],
  ["Переставить блок", "Alt + ↑ ↓"], ["Повторить блок", "Ctrl + D"], ["Глубже, выше в списке", "Tab, Shift + Tab"],
  ["Поставить галочку", "Ctrl + Enter"], ["Ссылка на этот блок", "Ctrl + Alt + L"], ["Обсудить слова", "Ctrl + Alt + M"],
  ["Новая строка в том же блоке", "Shift + Enter"]];

export const withDocKeys = Base => class extends Base {
  keyDown(event) {
    event.stopPropagation();
    if (event.isComposing) {
      return;
    }
    const run = this.hintKey(event) || this.keyRun(event);
    if (run) {
      event.preventDefault();
      run();
    }
  }

  keyRun(event) {
    const { code, key, shiftKey: isShift, altKey: isAlt } = event;
    const isControl = event.ctrlKey || event.metaKey;
    const { caret } = this;
    if (key === "Escape") {
      return () => (this.chosen.size || !caret ? this.emit("leave") : this.choose(this.touched.map(block => block.key)));
    }
    if (isControl && isAlt && code === "KeyL") {
      return () => this.copyBlockAddress();
    }
    if (isControl && !isAlt && code === "KeyZ") {
      return () => (isShift ? this.redo() : this.undo());
    }
    if (isControl && !isAlt && code === "KeyY") {
      return () => this.redo();
    }
    if (isControl && code === "KeyS") {
      return () => this.save();
    }
    if (this.chosen.size) {
      return this.blockKey(event, isControl);
    }
    if (!this.canEdit) {
      return null;
    }
    const kindOf = (isControl && isAlt && { Digit0: "p", Digit1: "h1", Digit2: "h2", Digit3: "h3" }[code])
      || (isControl && isShift && { Digit7: "number", Digit8: "bullet", Digit9: "check" }[code]);
    if (kindOf) {
      return () => this.turnKind(kindOf);
    }
    const look = isControl && !isAlt && (isShift ? { KeyX: "strike" }
      : { KeyB: "bold", KeyI: "italic", KeyU: "underline", KeyE: "code" })[code];
    if (look) {
      return () => this.toggleLook(look);
    }
    if (isControl && !isAlt && !isShift && code === "KeyK") {
      return () => this.askLink();
    }
    if (isControl && isAlt && code === "KeyM") {
      return () => this.startTalk();
    }
    if (isAlt && !isControl && (code === "ArrowUp" || code === "ArrowDown")) {
      return () => this.moveTouched(code === "ArrowUp" ? -1 : 1);
    }
    if (isControl && !isAlt && !isShift && code === "KeyD") {
      return () => this.repeatTouched();
    }
    if (key === "Enter" && isControl) {
      return () => this.tick(this.touched.map(block => block.key));
    }
    if (key === "Tab") {
      const isCode = this.blockOf(caret?.to.key)?.kind === "code";
      return () => (isCode && !isShift ? this.insertText("  ", {}) : this.shiftLevel(isShift ? -1 : 1));
    }
    return null;
  }

  // A kind pressed twice gives plain text back.
  turnKind(kind) {
    const isSame = this.touched.every(block => block.kind === kind);
    this.setKind(isSame ? "p" : kind);
  }

  // ---------------------------------------------------------------- whole blocks

  choose(keys) {
    this.chosen = new Set(keys);
    this.chosenEnd = keys.at(-1) || "";
    if (keys.length) {
      this.save();
      getSelection().removeAllRanges();
      this.root.focus({ preventScroll: true });
      this.list.nodes.get(this.chosenEnd)?.scrollIntoView({ block: "nearest" });
    }
    this.showChosen();
    this.emit("caret");
  }

  showChosen() {
    this.chosen.forEach(key => this.list.nodes.has(key) || this.chosen.delete(key));
    this.root.classList.toggle("has-chosen", this.chosen.size > 0);
    this.list.nodes.forEach((node, key) => node.classList.toggle("is-chosen", this.chosen.has(key)));
  }

  blockKey(event, isControl) {
    const { key, code, altKey: isAlt, shiftKey: isShift } = event;
    const step = { ArrowUp: -1, ArrowDown: 1 }[key];
    if (step && isAlt) {
      return () => this.moveTouched(step);
    }
    if (step) {
      return () => this.walkBlocks(step, isShift);
    }
    if (isControl && code === "KeyA") {
      return () => this.choose(this.blocks.map(block => block.key));
    }
    if (isControl && code === "KeyD") {
      return () => this.repeatTouched();
    }
    if (key === "Enter") {
      const block = this.blockOf(this.chosenEnd);
      return () => (SILENT_KINDS.includes(block?.kind) ? this.typeAfter(block.key)
        : this.putCaret(block.key, this.lettersOf(block.key).length));
    }
    if (key === "Delete" || key === "Backspace") {
      return () => this.removeChosen();
    }
    if (key === "Tab" && this.canEdit) {
      return () => this.shiftLevel(isShift ? -1 : 1);
    }
    // Letters do nothing here: a block that is chosen is not replaced by accident. Ctrl + C and Ctrl + X belong to the browser.
    return isControl ? null : () => {};
  }

  walkBlocks(step, isAdding) {
    const { blocks } = this;
    const at = blocks.findIndex(block => block.key === this.chosenEnd);
    const next = blocks[Math.max(0, Math.min(blocks.length - 1, at + step))];
    if (!isAdding) {
      this.choose([next.key]);
      return;
    }
    const kept = [...this.chosen].filter(key => key !== next.key);
    this.choose(this.chosen.has(next.key) ? [...kept.filter(key => key !== this.chosenEnd), next.key] : [...kept, next.key]);
  }

  typeAfter(key) {
    const { set, keys } = insertBlocks(this.object, [{ kind: "p", text: "" }], key);
    if (this.apply(set, { caret: { from: { key: keys[0], place: 0 } } })) {
      this.choose([]);
      this.putCaret(keys[0]);
    }
  }

  removeChosen(keys = [...this.chosen]) {
    const gone = this.blocks.filter(block => keys.includes(block.key));
    const index = this.blocks.findIndex(block => block.key === gone[0]?.key);
    if (!gone.length || !this.canEdit) {
      return;
    }
    this.apply(this.gone(keys), { more: this.thingsIn(gone) });
    const next = this.blocks[Math.min(index, this.blocks.length - 1)];
    if (next) {
      this.choose([next.key]);
    } else {
      this.typeAfter(null);
    }
  }

  moveTouched(step) {
    const { blocks, caret } = this;
    const keys = this.touched.map(block => block.key);
    const first = blocks.findIndex(block => block.key === keys[0]);
    const other = blocks[step < 0 ? first - 1 : first + keys.length];
    if (!keys.length || !other || !this.canEdit) {
      return;
    }
    this.moveTo(keys, step < 0 ? blocks[first - 2]?.key ?? null : other.key, caret);
  }

  moveTo(keys, afterKey, caret = null) {
    this.apply(moveBlocks(this.object, keys, afterKey), { caret: this.chosen.size ? null : caret });
    this.list.nodes.get(keys[0])?.scrollIntoView({ block: "nearest" });
  }

  repeatTouched(given = this.touched) {
    const blocks = given.filter(block => block.kind !== "embed");
    if (!blocks.length || !this.hasRoom(blocks.reduce((sum, block) => sum + block.text.length, 0))) {
      return;
    }
    const { set, keys } = insertBlocks(this.object, blocks.map(({ kind, level, done, icon, key }) => ({ kind, level, done, icon,
      text: textOfLetters(this.lettersOf(key)) })), given.at(-1).key);
    this.apply(set);
    this.choose(keys);
  }

  tick(keys) {
    const checks = this.blocks.filter(block => keys.includes(block.key) && block.kind === "check");
    if (!checks.length || !this.canEdit) {
      return;
    }
    const isDone = checks.every(block => block.done);
    this.apply(Object.fromEntries(checks.map(({ key }) => [cellField(key, "done"), isDone ? null : 1])),
      { caret: this.chosen.size ? null : this.caret });
  }

  // ---------------------------------------------------------------- signs that become a look

  // Returns the change these signs mean right after the last letter was typed, or null.
  shortcutAt(key, letters, place) {
    const block = this.blockOf(key);
    if (!block || block.kind === "code" || this.isSuggesting) {
      return null;
    }
    const before = letters.slice(0, place).map(letter => letter.text).join("");
    const typed = letters[place - 1]?.text;
    if (typed === " " && letters.slice(0, place).every(letter => !letter.style)) {
      const kind = STARTS.find(([signs]) => signs.test(before.slice(0, -1)))?.[1];
      const isFree = kind && (block.kind === "p" || (kind.kind === "check" && block.kind === "bullet"));
      if (isFree) {
        return () => {
          const text = textOfLetters(letters.slice(place));
          const isDone = /[xх]/i.test(before) && kind.kind === "check";
          this.apply({ ...this.words(key, text), [cellField(key, "kind")]: kind.kind, ...(isDone ? { [cellField(key, "done")]: 1 } : {}),
            ...(kind.kind === "callout" ? { [cellField(key, "icon")]: "💡" } : {}) }, { caret: { from: { key, place: 0 } } });
        };
      }
    }
    for (const [signs, look, wide] of AROUND) {
      const found = typed === "*" || typed === "~" || typed === "`" ? before.match(signs) : null;
      // Letters of two code units would shift the count, so the length is taken from the letters themselves.
      const count = found ? [...found[0]].length : 0;
      const from = place - count;
      if (found && !letters.slice(from, place).some(letter => marksOf(letter.style).code)) {
        return () => {
          const inside = restyled(letters.slice(from + wide, place - wide), 0, count, { [look]: true });
          const after = [...letters.slice(0, from), ...inside, ...letters.slice(place)];
          this.apply(this.words(key, textOfLetters(after)), { caret: { from: { key, place: from + inside.length } } });
          this.typingLook = {};
        };
      }
    }
    return null;
  }

  async copyBlockAddress(key = this.touched.at(-1)?.key) {
    if (!key) {
      return;
    }
    this.save();
    const address = `${location.href.split("#")[0]}#/${this.screen.boardId}/doc/${this.id}/${key}`;
    try {
      await navigator.clipboard.writeText(address);
      toast("Ссылка на этот блок скопирована");
    } catch (error) {
      toast(address);
    }
  }
};
