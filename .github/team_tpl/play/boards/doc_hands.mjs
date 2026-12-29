// Hands in a document: the handle beside a block (drag, menu), ticks, links, proposals, talks at a word, pictures.
import { BLOCK_KINDS, LIST_KINDS, SILENT_KINDS } from "./shared/doc_blocks.mjs";
import { cellField } from "./shared/cells.mjs";
import { embedChanges, takeOutChanges } from "./shared/doc_make.mjs";
import { markdownOf } from "./shared/doc_markdown.mjs";
import { decided, marksOf, restyled, textOfLetters } from "./shared/doc_marks.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { createObject, PALETTE, topLayer } from "./shared/objects.mjs";
import { uploadPicture } from "./api.mjs";
import { closeMenu, element, field, formDialog, openMenu, pickFiles, toast } from "./dom.mjs";
import { KIND_ICONS } from "./doc_hints.mjs";
import { marksAt } from "./doc_dom.mjs";
import { mayFocus, openFocus } from "./focus.mjs";
import { icon } from "./icons.mjs";
import { colorRow } from "./look_menus.mjs";

const MARK_REACH = 34;
const DRAG_FROM = 5;
const PICTURE_WIDTH = 460;
const CALLOUT_EMOJI = ["💡", "⚠️", "✅", "❗", "🎯", "🔥", "📌", "❓", "🔎", "⭐"];
const nameIn = who => who.split("~")[1] || "Кто-то";
export const fullAddress = words => (/^(https?:\/\/|mailto:|#\/b_)/i.test(words) ? words : /@/.test(words) && !/\//.test(words)
  ? `mailto:${words}` : `https://${words}`);

export const withDocHands = Base => class extends Base {
  startHands(listen) {
    this.handle = element("button", { type: "button", class: "dochandle", title: "Потяните, чтобы переставить. Нажмите: действия с блоком",
      "aria-label": "Действия с блоком", "data-action": "block-menu", hidden: true }, icon("grip", 18));
    this.dropLine = element("i", { class: "docdrop", hidden: true });
    this.node.append(this.handle, this.dropLine);
    listen(this.node, "pointermove", this.showHandle);
    listen(this.node, "pointerleave", () => this.isDragging || (this.handle.hidden = true));
    listen(this.handle, "pointerdown", this.pull);
    listen(this.handle, "keydown", event => event.stopPropagation());
    listen(this.root, "pointerdown", this.press);
    listen(this.root, "click", this.tap);
    listen(this.root, "dblclick", this.openThing);
    listen(this.node, "pointerdown", event => {
      // Below the last block: typing goes on there.
      if (event.target === this.node && this.canEdit) {
        event.preventDefault();
        const last = this.blocks.at(-1);
        if (!last || SILENT_KINDS.includes(last.kind)) {
          this.typeAfter(last?.key ?? null);
        } else {
          this.putCaret(last.key, this.lettersOf(last.key).length);
        }
      }
    });
  }

  // ---------------------------------------------------------------- the handle

  showHandle(event) {
    if (this.isDragging || event.pointerType === "touch" || !this.canEdit) {
      return;
    }
    const node = [...this.list.nodes.values()].find(entry => {
      const { top, bottom } = entry.getBoundingClientRect();
      return event.clientY >= top - 3 && event.clientY <= bottom + 3;
    });
    this.handle.hidden = !node;
    if (node) {
      this.handleKey = node.dataset.key;
      this.handle.style.top = `${node.offsetTop + (node.dataset.kind === "h1" ? 8 : 0)}px`;
    }
  }

  pull(event) {
    event.preventDefault();
    event.stopPropagation();
    const key = this.handleKey;
    const keys = this.chosen.has(key) ? this.blocks.filter(block => this.chosen.has(block.key)).map(block => block.key) : [key];
    const stop = new AbortController();
    const { signal } = stop;
    let place;
    const move = ({ clientY }) => {
      if (!this.isDragging && Math.abs(clientY - event.clientY) < DRAG_FROM) {
        return;
      }
      this.isDragging = true;
      place = this.gapAt(clientY, keys);
      this.dropLine.hidden = false;
      this.dropLine.style.top = `${place.top}px`;
    };
    const end = isDone => {
      stop.abort();
      const wasDragged = this.isDragging;
      this.isDragging = false;
      this.dropLine.hidden = true;
      if (isDone && wasDragged && place) {
        this.save();
        this.moveTo(keys, place.after);
        this.handle.hidden = true;
      } else if (isDone && !wasDragged) {
        this.choose(keys);
        this.openBlockMenu(this.handle, keys);
      }
    };
    addEventListener("pointermove", move, { signal });
    addEventListener("pointerup", () => end(true), { signal });
    addEventListener("pointercancel", () => end(false), { signal });
    addEventListener("keydown", pressed => pressed.key === "Escape" && (pressed.stopPropagation(), end(false)), { signal, capture: true });
  }

  // The gap between two blocks nearest to this height; `after` = the block over it that does not move itself.
  gapAt(clientY, moved = []) {
    const zoom = this.root.getBoundingClientRect().width / this.root.offsetWidth || 1;
    const top = this.node.getBoundingClientRect().top;
    let after = null;
    let line = this.root.offsetTop;
    for (const { key } of this.blocks) {
      const box = this.list.nodes.get(key).getBoundingClientRect();
      if (clientY < (box.top + box.bottom) / 2) {
        break;
      }
      after = moved.includes(key) ? after : key;
      line = (box.bottom - top) / zoom + 1;
    }
    return { after, top: line };
  }

  // ---------------------------------------------------------------- the menu of a block

  openBlockMenu(anchor, keys = this.touched.map(block => block.key)) {
    const blocks = this.blocks.filter(block => keys.includes(block.key));
    const [block] = blocks;
    if (!block) {
      return;
    }
    const isThing = blocks.length === 1 && block.kind === "embed";
    const title = text => element("p", { class: "menutitle" }, text);
    const kinds = Object.entries(BLOCK_KINDS).filter(([kind]) => !SILENT_KINDS.includes(kind)).map(([kind, label]) => element("button",
      { type: "button", class: "tool", title: label, "aria-label": label, "data-kind": kind, "aria-pressed": String(block.kind === kind),
        onclick: () => {
          closeMenu();
          this.setKind(kind, { keys });
        } }, icon(KIND_ICONS[kind])));
    const emoji = block.kind === "callout" ? element("div", { class: "docemoji" }, CALLOUT_EMOJI.map(sign => element("button",
      { type: "button", class: "tool", "data-emoji": sign, "aria-pressed": String((block.icon || "💡") === sign), onclick: () => {
        closeMenu();
        this.apply({ [cellField(block.key, "icon")]: sign });
      } }, sign))) : null;
    openMenu(anchor, [
      ...(SILENT_KINDS.includes(block.kind) ? [] : [title("Вид"), element("div", { class: "dockinds" }, kinds)]),
      emoji && title("Значок"), emoji,
      isThing && this.object.isNotes ? { name: "tothing", icon: "pin", label: "К месту на доске", run: () => this.goToThing(block.ref) } : null,
      isThing && !this.object.isNotes ? { name: "takeout", icon: "export", label: "Вынуть на доску", run: () => this.takeOut(block.key) } : null,
      { name: "blockup", icon: "up", label: "Выше", hint: "Alt + ↑", run: () => this.moveFrom(keys, -1) },
      { name: "blockdown", icon: "down", label: "Ниже", hint: "Alt + ↓", run: () => this.moveFrom(keys, 1) },
      isThing ? null : { name: "blockcopy", icon: "copy", label: "Повторить", hint: "Ctrl + D", run: () => this.repeatTouched(blocks) },
      blocks.length === 1 ? { name: "blocklink", icon: "link", label: "Ссылка на блок", hint: "Ctrl + Alt + L",
        run: () => this.copyBlockAddress(block.key) } : null,
      isThing || blocks.length > 1 ? null : { name: "blocktalk", icon: "comment", label: "Обсудить", hint: "Ctrl + Alt + M",
        run: () => this.startTalk(block.key) },
      { name: "blockremove", icon: "trash", label: isThing && !this.object.isNotes ? "Убрать в корзину" : "Удалить", isBad: true,
        run: () => this.removeChosen(keys) },
    ]);
  }

  moveFrom(keys, step) {
    this.choose(keys);
    this.moveTouched(step);
  }

  // ---------------------------------------------------------------- presses in the text

  // The mark of a block stands before its words and is no letter: a press on it must not move the caret.
  isOnMark(event) {
    const block = event.target.closest?.(".docblock");
    const zoom = this.root.getBoundingClientRect().width / this.root.offsetWidth || 1;
    const indent = block ? parseFloat(getComputedStyle(block).paddingLeft) * zoom : 0;
    const left = block ? event.clientX - block.getBoundingClientRect().left : Infinity;
    return !!block?.dataset.mark && left < indent && left > indent - MARK_REACH * zoom ? block : null;
  }

  press(event) {
    const silent = event.target.closest(".docblock[contenteditable=false]");
    if (silent || this.isOnMark(event)) {
      event.preventDefault();
      if (silent) {
        this.choose([silent.dataset.key]);
      }
    } else if (this.chosen.size) {
      this.choose([]);
    }
  }

  tap(event) {
    const onMark = this.isOnMark(event);
    if (onMark) {
      if (onMark.dataset.kind === "check") {
        this.tick([onMark.dataset.key]);
      } else if (onMark.dataset.kind === "callout" && this.canEdit) {
        this.openBlockMenu({ x: event.clientX, y: event.clientY }, [onMark.dataset.key]);
      }
      return;
    }
    const block = event.target.closest(".docblock");
    const { talk, link, added, removed, day } = marksAt(event.target);
    const span = event.target.closest("[data-style]");
    if (added || removed) {
      this.openProposal(span, block.dataset.key, added || removed);
    } else if (block?.classList.contains("is-plus") && !this.hasWords && this.blockOf(block.dataset.key)?.plus) {
      this.openProposal(block, block.dataset.key, this.blockOf(block.dataset.key).plus);
    } else if (link && (event.ctrlKey || event.metaKey || !this.canEdit)) {
      this.openAddress(link);
    } else if (link && !this.hasWords) {
      openMenu(span, [{ name: "openlink", icon: "link", label: "Открыть", hint: link.replace(/^https?:\/\//, "").slice(0, 32),
        run: () => this.openAddress(link) }, { name: "editlink", icon: "edit", label: "Изменить адрес",
          run: () => this.askLink(span, link) },
      { name: "nolink", icon: "close", label: "Убрать ссылку", run: () => this.restyleSpan(span, { link: "" }) }]);
    } else if (talk && !this.hasWords && this.store.objects.has(talk)) {
      this.openTalk(talk, span);
    } else if (day && this.canEdit) {
      this.changeDay(span, day);
    }
  }

  openAddress(link) {
    if (link.startsWith("#")) {
      location.hash = link;
    } else {
      window.open(link, "_blank", "noopener,noreferrer");
    }
  }

  goToThing(id) {
    const thing = this.store.objects.get(id);
    thing && this.screen.showObject(thing);
  }

  openThing(event) {
    const block = event.target.closest(".k-embed");
    const thing = block && this.store.objects.get(this.blockOf(block.dataset.key)?.ref);
    if (thing && this.object.isNotes) {
      this.goToThing(thing.id);
    } else if (thing && mayFocus(thing)) {
      openFocus(this.screen, thing.id);
    } else if (thing && this.canEdit) {
      toast("Правят эту вещь на доске", { action: "Вынуть на доску", onAction: () => this.takeOut(block.dataset.key) });
    }
  }

  // The letters of a span: [key, from, until].
  rangeOfSpan(span) {
    const { key } = span.closest(".docblock").dataset;
    const start = this.placeOf(span.parentNode, [...span.parentNode.childNodes].indexOf(span)).place;
    const end = this.placeOf(span.parentNode, [...span.parentNode.childNodes].indexOf(span) + 1).place;
    return [key, start, end];
  }

  restyleSpan(span, change) {
    const [key, from, until] = this.rangeOfSpan(span);
    this.apply(this.words(key, textOfLetters(restyled(this.lettersOf(key), from, until, change))),
      { caret: { from: { key, place: until } } });
  }

  changeDay(span, day) {
    const input = element("input", { type: "date", value: day, "aria-label": "День" });
    input.addEventListener("change", () => {
      if (input.value) {
        closeMenu();
        this.restyleSpan(span, { day: input.value });
      }
    });
    openMenu(span, [element("label", { class: "field" }, element("span", {}, "День"), input)]);
    input.focus();
  }

  askLink(span = null, before = this.look.link || "") {
    const { caret } = this;
    if (!this.canEdit || (!span && !caret)) {
      return;
    }
    const hasWords = !!span || this.hasWords;
    formDialog(before ? "Адрес ссылки" : "Ссылка", [
      field("Адрес", element("input", { name: "address", value: before, required: true, placeholder: "example.com или #/b_…" })),
      hasWords ? null : field("Слова", element("input", { name: "words", placeholder: "Как ссылка называется" }))], "Готово",
          ({ address, words }) => {
      const link = fullAddress(address.trim());
      if (!marksOf(`l=${link}`).link) {
        throw new Error("Это не похоже на адрес");
      }
      if (span) {
        this.restyleSpan(span, { link });
        return;
      }
      this.setCaret(caret);
      if (hasWords) {
        this.setLook({ link });
      } else {
        this.insertText(words?.trim() || address.trim(), { link });
        this.save();
      }
    });
  }

  openColors(button) {
    const { look } = this;
    const { caret } = this;
    const { theme } = this.screen.view;
    const pick = name => color => {
      closeMenu();
      if (caret) {
        this.setCaret(caret);
      }
      // Only named colours: they are readable in the light and in the dark.
      this.setLook({ [name]: PALETTE[color] ? color : "" });
    };
    const row = (title, name, isStrong) => [element("p", { class: "menutitle" }, title), colorRow(look[name] || "", { isStrong, theme,
      canBeNone: true, name, run: pick(name) })];
    openMenu(button, [...row("Буквы", "color", true), ...row("Фон", "highlight", false)], { className: "doccolors" });
  }

  // ---------------------------------------------------------------- proposals

  openProposal(node, key, who) {
    const isMine = who.split("~")[0] === this.store.me.id;
    openMenu(node, [element("p", { class: "menutitle" }, isMine ? "Ваша правка" : `${nameIn(who)} предлагает правку`),
      ...(this.canEdit ? [{ name: "accept", icon: "check", label: "Принять", run: () => this.decide(true, key) },
        { name: "reject", icon: "close", label: isMine ? "Забрать обратно" : "Отклонить", run: () => this.decide(false, key) }] : [])]);
  }

  decide(isAccepted, wanted = "") {
    this.save();
    const set = {};
    const gone = [];
    let count = 0;
    for (const { key, plus } of this.blocks.filter(block => !wanted || block.key === wanted)) {
      const before = this.lettersOf(key);
      const after = decided(before, isAccepted);
      const isChanged = textOfLetters(before) !== textOfLetters(after);
      count += plus || isChanged ? 1 : 0;
      if ((plus && !isAccepted) || (isChanged && !after.length)) {
        gone.push(key);
      } else {
        Object.assign(set, isChanged ? this.words(key, textOfLetters(after)) : {}, plus ? { [cellField(key, "plus")]: null } : {});
      }
    }
    if (count) {
      this.apply({ ...set, ...this.gone(gone) });
      this.say(isAccepted ? `Принято правок: ${count}` : `Отклонено правок: ${count}`);
    }
  }

  // ---------------------------------------------------------------- talks

  startTalk(key = "") {
    const { caret, store } = this;
    this.save();
    if (!store.canDiscuss) {
      toast("Здесь можно только смотреть: обсуждать могут те, кому доска открыта для комментариев");
      return;
    }
    const range = key || !this.hasWords ? null : caret;
    const block = this.blockOf(key || range?.from.key || caret?.to.key || this.touched[0]?.key);
    if (!block || SILENT_KINDS.includes(block.kind)) {
      toast("Выделите слова, о которых хотите поговорить");
      return;
    }
    const letters = this.lettersOf(block.key);
    const from = range ? range.from.place : 0;
    const until = range && range.to.key === block.key ? range.to.place : letters.length;
    if (until <= from) {
      toast("Выделите слова, о которых хотите поговорить");
      return;
    }
    const words = letters.slice(from, until).map(letter => letter.text).join("").slice(0, 80);
    formDialog("Обсудить слова", [element("blockquote", { class: "docquote" }, words), field("Вопрос или замечание",
      element("textarea", { name: "text", rows: 3, maxlength: 5000, required: true }))], "Написать", ({ text }) => {
      if (!text.trim()) {
        throw new Error("Напишите, о чём речь");
      }
      const box = boundsOf(this.object);
      const { side } = this.screen;
      const comment = side.sign(createObject("comment", { text: this.canEdit ? text.trim() : `«${words}»: ${text.trim()}`,
        x: Math.round(box.x + box.width - 18), y: Math.round(box.y - 24), target: this.id, z: topLayer(store.objects.values()) + 1 }));
      const { id, ...set } = comment;
      if (this.canEdit) {
        const marked = textOfLetters(restyled(this.lettersOf(block.key), from, until, { talk: id }));
        this.apply(this.words(block.key, marked), { more: [{ id, set }] });
      } else {
        store.add([comment]);
      }
    });
  }

  openTalk(id, anchor) {
    const { side } = this.screen;
    const box = element("div", { class: "doctalk" });
    const fill = () => {
      const comment = this.store.objects.get(id);
      if (!comment) {
        closeMenu();
        return;
      }
      if (!box.contains(document.activeElement) || !document.activeElement.value) {
        side.thread = id;
        box.replaceChildren(side.threadNode(comment, [...this.store.objects.values()]));
        box.querySelector("[data-action=show]")?.remove();
      }
    };
    fill();
    openMenu(anchor, [box], { className: "doctalkmenu" });
    const stop = new AbortController();
    this.store.addEventListener("objects", () => (box.isConnected ? fill() : stop.abort()), { signal: stop.signal });
  }

  // ---------------------------------------------------------------- things

  async pickPictures() {
    this.addPictures(await pickFiles("image/*", true));
  }

  async addPictures(files) {
    const after = this.touched.at(-1)?.key ?? this.blocks.at(-1)?.key ?? null;
    for (const file of files) {
      try {
        const { id, width, height, name } = await uploadPicture(this.screen.boardId, file);
        const wide = Math.min(PICTURE_WIDTH, width);
        const thing = createObject("picture", { file: id, name, x: 0, y: 0, width: Math.round(wide),
          height: Math.round(wide * height / width) });
        this.takeThings([thing], after, true);
      } catch (error) {
        toast(`Картинка не добавлена: ${error.message}`, { isBad: true });
      }
    }
  }

  // things: of the board, or new ones that are not on it yet.
  takeThings(things, afterKey = "end", isNew = false) {
    this.save();
    const { keys, changes: [own, ...others] } = embedChanges(this.object, things, afterKey);
    const more = isNew ? things.map(({ id, ...set }) => ({ id, set: { ...set, inDoc: this.id } })) : others;
    this.apply(own.set, { more });
    return keys;
  }

  takeOut(key) {
    this.save();
    const [own, ...more] = takeOutChanges(this.object, key, this.store.objects);
    this.apply(own.set, { more });
    toast(more.length ? "Вещь стоит на доске справа от документа" : "Этой вещи на доске уже не было");
  }

  markdownOf(blocks, { isInline = false } = {}) {
    const text = markdownOf(blocks, { wordsOfThing: ref => `[${this.store.objects.get(ref)?.text || "вещь с доски"}]` });
    return isInline && !LIST_KINDS.includes(blocks[0].kind) ? text.replace(/^(#{1,3} |> (\[![^\]]*\] )?)/, "") : text;
  }
};
