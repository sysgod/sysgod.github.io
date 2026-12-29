// A row of data, or a card of a task, in a window: every field, the story, the rows inside, the talk, what was changed and by whom.
import { cellsOf } from "./shared/cells.mjs";
import { factsNow } from "./shared/draw_records.mjs";
import { createObject, topLayer } from "./shared/objects.mjs";
import { blockedBy, childrenOf, dataOf, FIELD_KINDS, nameOfRecord, readSet, textOfValue, valueOf } from "./shared/records.mjs";
import { daysOf, mendDays, spanFields } from "./shared/records_query.mjs";
import { taskTarget } from "./shared/task_card.mjs";
import { call, isGuest } from "./api.mjs";
import { cardsOut } from "./data_actions.mjs";
import { formLine, valueNodes } from "./data_dom.mjs";
import { element, fullTime, iconButton, openMenu, timeAgo, toast } from "./dom.mjs";
import { copyAddress } from "./focus.mjs";
import { boardOfObject } from "./home_data.mjs";
import { icon } from "./icons.mjs";
import { tagPanelFor } from "./task_tags.mjs";
import { trackerLines } from "./tracker_watch.mjs";
import { editValue, filesBox, newsBox } from "./value_editors.mjs";

const TYPED = ["text", "number", "link"];
const STORY = 20000;
const SAVE_MS = 700;
let open = null;

export const closeRecord = () => open?.close();
export const openedRecord = () => open?.id || "";

// setField(key): opens the settings of a field, when the window was opened from a table.
export function openRecord(screen, id, { setField = null } = {}) {
  closeRecord();
  const { store } = screen;
  if (!store.objects.get(id)) {
    toast("Этой строки больше нет", { isBad: true });
    return null;
  }
  open = new RecordPanel(screen, id, setField);
  return open;
}

class RecordPanel {
  constructor(screen, id, setField) {
    Object.assign(this, { screen, store: screen.store, id, setField, before: document.activeElement, stop: new AbortController() });
    const { signal } = this.stop;
    this.name = element("textarea", { class: "recordname", rows: 1, maxlength: 5000, placeholder: "Без названия",
      "aria-label": "Название", oninput: () => this.later("text", this.name.value), onkeydown: event => event.key === "Enter"
        && (event.preventDefault(), this.name.blur()) });
    this.fields = element("div", { class: "datalines" });
    this.story = element("textarea", { class: "recordstory", rows: 5, maxlength: STORY, placeholder: "Описание", "aria-label": "Описание",
      oninput: () => {
        this.later("body", this.story.value);
        this.countStory();
      } });
    this.count = element("span", { class: "muted" });
    this.more = element("div", { class: "recordmore" });
    this.talk = element("section", { class: "recordtalk" });
    this.past = element("details", { class: "recordpast", ontoggle: () => this.past.open && this.showPast() },
      element("summary", {}, "Что менялось"), this.pastList = element("ul", { class: "rows journal" }));
    this.box = element("div", { class: "dialog recordpanel", role: "dialog", "aria-modal": "true", "aria-label": "Строка данных" },
      element("header", {}, this.name, iconButton("more", "Ещё", event => openMenu(event.currentTarget, this.menu()),
        { "data-action": "record-menu" }), iconButton("close", "Закрыть", () => this.close(), { "data-action": "record-close" })),
      element("div", { class: "dialogbody" }, this.fields, this.more, element("h3", {}, "Описание"), this.story, this.count, this.talk,
        this.past));
    this.layer = element("div", { class: "layer recordlayer", onpointerdown: event => event.target === this.layer && this.close() },
      this.box);
    document.body.append(this.layer);
    addEventListener("keydown", event => {
      // The small windows of the values lie over this one and take their Escape first.
      if (event.key === "Escape" && !document.querySelector(".menu, .datainput")) {
        event.stopPropagation();
        event.preventDefault();
        this.close();
      }
    }, { signal, capture: true });
    for (const node of [this.name, this.story]) {
      node.addEventListener("blur", () => this.flush(), { signal });
    }
    this.box.addEventListener("pointerdown", () => {
      this.isPressed = true;
    }, { signal });
    for (const name of ["pointerup", "pointercancel"]) {
      addEventListener(name, () => setTimeout(() => {
        this.isPressed = false;
        if (this.isLate && !signal.aborted) {
          this.isLate = false;
          this.fill();
        }
      }), { signal, capture: true });
    }
    this.store.addEventListener("objects", ({ detail }) => (!detail.ids || [...detail.ids].some(entry => this.isAbout(entry)))
      && this.fill(),
      { signal });
    this.fill();
    this.askFollow();
    this.box.querySelector("[data-action=record-close]").focus({ preventScroll: true });
  }

  get target() {
    const object = this.store.objects.get(this.id);
    if (!object) {
      return null;
    }
    if (object.type === "task") {
      const target = taskTarget(object, this.store.objects);
      return target && { ...target, holder: target.record };
    }
    const data = dataOf(object.source, this.store.objects);
    return data.set ? { ...data, record: object, holder: object, shown: readSet(data.set).fields, isRow: true } : null;
  }

  isAbout(id) {
    const { target } = this;
    const object = this.store.objects.get(id);
    return !target || id === this.id || id === target.record.id || id === target.set.id || target.byId.has(id) || !object
      || ["comment", "reply"].includes(object.type);
  }

  get canEdit() {
    const object = this.store.objects.get(this.id);
    const row = object?.type === "task" && object.record ? object.record : this.id;
    const owner = this.store.linked?.ownerOf(row);
    return this.store.canEdit && !object?.locked && (!owner || owner.canEdit);
  }

  // Words are saved while the person writes, after a short rest, and at once when they leave the field.
  later(field, value) {
    this.waiting = { ...this.waiting, [field]: value };
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), SAVE_MS);
  }

  flush() {
    clearTimeout(this.timer);
    const { waiting, target } = this;
    this.waiting = null;
    if (waiting && target) {
      this.store.edit([{ id: target.holder.id, set: Object.fromEntries(Object.entries(waiting).map(([field, value]) => [field,
        field === "body" ? value || null : value])) }]);
    }
  }

  countStory() {
    const { length } = this.story.value;
    this.count.textContent = length > STORY * 0.8 ? `${length} из ${STORY} знаков` : "";
  }

  // Not under a pressed finger: a button drawn anew between the press and the release would never get its click.
  fill() {
    if (this.isPressed) {
      this.isLate = true;
      return;
    }
    const { target } = this;
    if (!target) {
      this.box.querySelector(".dialogbody").replaceChildren(element("p", { class: "empty" }, "Строку убрали. Она лежит в корзине доски."));
      this.name.disabled = true;
      return;
    }
    const { record, set, shown, byId } = target;
    const put = (node, value) => {
      if (document.activeElement !== node && node.value !== value) {
        node.value = value;
      }
      node.readOnly = !this.canEdit;
    };
    put(this.name, record.text || "");
    put(this.story, record.body || "");
    this.countStory();
    if (!this.fields.contains(document.activeElement) || document.activeElement.tagName === "BUTTON") {
      const focused = document.activeElement?.dataset?.field;
      this.fields.replaceChildren(...shown.map(field => this.fieldLine(record, field, set, byId)), ...this.extraLines(target));
      if (focused) {
        this.fields.querySelector(`[data-field="${focused}"]`)?.focus({ preventScroll: true });
      }
    }
    this.fillMore(target);
    this.fillTalk(target);
  }

  fieldLine(record, field, set, byId) {
    const label = field.title || FIELD_KINDS[field.kind];
    if (field.kind === "updates") {
      return formLine(label, newsBox(this.screen, record.id, field, set, () => this.fill()), { class: "dataline is-tall" });
    }
    if (field.kind === "files") {
      return formLine(label, filesBox(this.screen, record.id, field, set, () => this.fill()), { class: "dataline is-tall" });
    }
    const value = valueOf(record, field, set);
    const nodes = field.kind === "check" ? [element("span", { class: `checkface${value ? " is-on" : ""}` }, value ? icon("check", 16)
      : null)]
      : valueNodes(record, field, set, byId);
    const button = element("button", { type: "button", class: `valuebutton${nodes.length ? "" : " is-empty"}`, "data-field": field.key,
      disabled: !this.canEdit, ...(field.kind === "check" ? { role: "checkbox", "aria-checked": String(value) } : {}),
      "aria-label": `${label}: ${textOfValue(value, field, set, byId) || "пусто"}`, onclick: () => this.edit(field, button) },
    nodes.length ? nodes : "пусто");
    const link = field.kind === "link" && value ? element("a", { href: value.url, target: "_blank", rel: "noopener noreferrer",
      class: "tool small", title: "Открыть ссылку", "aria-label": "Открыть ссылку" }, icon("arrow_line", 18)) : null;
    return formLine(label, [button, link]);
  }

  extraLines(target) {
    const object = this.store.objects.get(this.id);
    const lines = trackerLines(this.screen, target.record, target.set, this.canEdit);
    if (object.type === "task") {
      lines.push(formLine("Метки", tagPanelFor(this.screen, object, this.canEdit, () => this.fill())));
    }
    const spans = spanFields({}, target.set);
    const days = spans.start && spans.start !== spans.end ? daysOf(target.record, spans, target.set) : {};
    if (days.problem === "Конец раньше начала") {
      lines.push(element("p", { class: "problem recordproblem" }, `${days.problem}. `, this.canEdit ? element("button", { type: "button",
        class: "ghost small", "data-action": "mend", onclick: () => this.store.edit([{ id: target.record.id, set: mendDays(target.record,
          spans, target.set, factsNow().today) }]) }, "Поменять местами") : null));
    }
    return lines;
  }

  edit(field, button) {
    const box = button.getBoundingClientRect();
    const { record } = this.target;
    editValue({ screen: this.screen, ids: [record.id], field, set: () => this.target?.set, records: () => this.target?.records || [] },
      { x: box.left, y: box.top, width: Math.max(box.width, TYPED.includes(field.kind) ? 260 : 0), height: box.height },
      { setField: this.setField, onDone: () => this.fill() });
  }

  // Who waits for this row, the rows inside, the row above.
  fillMore({ record, set, records, byId, isRow, isLinked }) {
    const link = (entry, words = "") => element("button", { type: "button", class: "link", "data-row": entry.id,
      onclick: () => openRecord(this.screen, entry.id, { setField: this.setField }) }, `${words}${nameOfRecord(entry)}`);
    const waits = isRow || isLinked ? blockedBy(record, { set, records }) : [];
    const inside = childrenOf(record, records);
    const above = byId.get(record.under);
    this.more.replaceChildren(...[
      above ? formLine("Внутри строки", link(above)) : null,
      waits.length ? formLine("Мешает начать", waits.map(entry => link(entry))) : null,
      inside.length ? formLine("Строки внутри", inside.map(entry => link(entry))) : null].filter(Boolean));
  }

  // ---------------------------------------------------------------- the talk

  fillTalk({ record }) {
    const about = record.type === "record" ? record.id : this.id;
    const all = [...this.store.objects.values()];
    const threads = all.filter(object => object.type === "comment" && object.target === about)
      .sort((first, second) => (first.created || Infinity) - (second.created || Infinity));
    const message = object => element("div", { class: "message" }, element("div", { class: "who" }, element("b", {}, object.authorName
      || this.store.me.name), element("span", { class: "muted" }, object.created ? timeAgo(object.created) : "отправляю")),
    element("p", {}, object.text));
    if (!this.threads) {
      this.threads = element("div", { class: "recordtalk" });
      this.talk.replaceChildren(element("h3", {}, "Обсуждение"), this.threads, ...(this.store.canDiscuss ? [this.composer()] : []));
    }
    if (this.sendButton && !this.thread) {
      this.sendButton.textContent = threads.length ? "Новый вопрос" : "Спросить";
    }
    this.threads.replaceChildren(...threads.map(thread => element("div", { class: `thread${thread.resolved
      ? " is-done" : ""}`, "data-thread": thread.id }, message(thread), all.filter(object => object.type === "reply"
        && object.thread === thread.id).sort((first, second) => (first.created || Infinity) - (second.created || Infinity)).map(message),
    this.store.canDiscuss ? element("div", { class: "actions" }, element("button", { type: "button", class: "ghost small",
      "data-action": "talk-reply", onclick: () => this.write(thread.id) }, "Ответить"), element("button", { type: "button",
      class: "ghost small", "data-action": "talk-done", onclick: () => this.store.edit([{ id: thread.id, set: { resolved: thread.resolved
        ? null : true } }]) }, thread.resolved ? "Открыть снова" : "Решено")) : null)));
  }

  // One field as long as the window is open: what others write around it does not take away the words that are being written.
  composer() {
    this.area = element("textarea", { rows: 2, maxlength: 5000, placeholder: "Написать об этой строке", "aria-label": "Комментарий",
      onkeydown: event => (event.ctrlKey || event.metaKey) && event.key === "Enter" && this.send() });
    this.sendButton = element("button", { type: "button", class: "primary", "data-action": "talk-send", onclick: () => this.send() });
    return element("div", { class: "newsadd" }, this.area, this.sendButton);
  }

  write(thread) {
    this.thread = thread;
    this.sendButton.textContent = "Ответить";
    this.area.placeholder = "Ответ";
    this.area.focus();
  }

  send() {
    const text = this.area.value.trim();
    if (!text) {
      this.area.focus();
      return;
    }
    const { me, objects } = this.store;
    const { record } = this.target;
    const sign = object => ({ ...object, author: me.id, authorName: me.name, created: Date.now() });
    const object = objects.get(this.id);
    const isRow = record.type === "record";
    const made = this.thread ? createObject("reply", { text, thread: this.thread }) : createObject("comment", { text, ...(isRow
      ? { target: record.id, part: "record" } : { target: this.id }), x: isRow ? 0 : Math.round(object.x + object.width), y: isRow ? 0
        : Math.round(object.y), z: topLayer(objects.values()) + 1 });
    this.thread = "";
    this.area.value = "";
    this.area.placeholder = "Написать об этой строке";
    this.area.blur();
    this.store.add([sign(made)]);
    this.fill();
  }

  // ---------------------------------------------------------------- history of this row

  async showPast() {
    const { target } = this;
    this.pastList.replaceChildren(element("li", { class: "muted" }, "Читаю"));
    try {
      const { changes } = await call("history", { board: boardOfObject(this.store, target.record.id), object: target.record.id,
        limit: 100 });
      this.pastList.replaceChildren(...changes.map(change => element("li", { class: "pastline" }, element("div", {}, element("b", {},
        change.author_name), element("span", { class: "muted" }, ` ${fullTime(change.created)}`)), element("p", {},
          wordsOfChange(change.set,
        target)))));
      if (!changes.length) {
        this.pastList.replaceChildren(element("li", { class: "muted" }, "Изменений ещё нет"));
      }
    } catch (error) {
      this.pastList.replaceChildren(element("li", { class: "problem" }, error.message));
    }
  }

  menu() {
    const { target, screen } = this;
    const isRow = this.store.objects.get(this.id)?.type === "record";
    const about = { board: boardOfObject(this.store, target?.record.id), row: target?.record.id };
    if (!target) {
      return [];
    }
    return [
      { name: "record_link", icon: "link", label: "Ссылка на строку", run: () => copyAddress(`${location.href.split("#")[0]}#/${
        boardOfObject(this.store, target.record.id)}/row/${target.record.id}`) },
      isGuest() ? null : { name: "record_follow", icon: "bell", label: this.follows ? "Больше не следить" : "Следить за строкой",
        run: () => this.follow(about) },
      isRow && this.store.canEdit ? { name: "record_card", icon: "card", label: "Вынести карточкой на доску", run: () => {
        this.close();
        screen.focused?.close();
        cardsOut(screen, [this.id]);
      } } : null,
      this.canEdit ? { name: "record_remove", icon: "trash", label: isRow ? "Убрать строку" : "Убрать карточку", isBad: true, run: () => {
        this.close();
        this.store.edit([{ id: this.id, set: { deleted: true } }]);
        const step = this.store.undoSteps.at(-1);
        toast(isRow ? "Строка убрана" : "Карточка убрана", { action: "Вернуть", onAction: () => this.store.undoOnly(step) });
      } } : null];
  }

  // Whether this person follows the row is asked once, when the window opens.
  async askFollow() {
    const { target } = this;
    if (!target || isGuest()) {
      return;
    }
    const board = boardOfObject(this.store, target.record.id);
    ({ follows: this.follows } = await call("data_followed", { board, row: target.record.id }).catch(() => ({ follows: false })));
  }

  async follow(about) {
    try {
      ({ follows: this.follows } = await call("data_follow", { ...about, on: !this.follows }));
      toast(this.follows ? "Об изменениях этой строки придёт уведомление" : "Уведомлений об этой строке больше не будет");
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  }

  close() {
    if (this.stop.signal.aborted) {
      return;
    }
    this.flush();
    this.stop.abort();
    this.layer.remove();
    open = null;
    if (this.before?.isConnected) {
      this.before.focus({ preventScroll: true });
    }
  }
}

// A line of the history in words: which field and what it became.
export function wordsOfChange(change, { set, byId }) {
  if (change.type) {
    return "Строка появилась";
  }
  if ("deleted" in change) {
    return change.deleted ? "Убрано в корзину" : "Возвращено из корзины";
  }
  const { byKey, name } = readSet(set);
  const words = new Set();
  const cells = cellsOf(change);
  for (const [key, cell] of cells) {
    const field = byKey.get(key) || byKey.get(cell.f);
    if (!field) {
      words.add(key[0] === "u" ? "новость" : key[0] === "a" ? "файл" : "убранное поле");
    } else if (field.key !== key) {
      words.add(`${field.title}: ${cell.text || cell.name || ""}`);
    } else {
      const said = field.kind === "multi" || field.kind === "depends" ? "изменено" : textOfValue(valueOf(change, field, set), field, set,
        byId);
      words.add(`${field.title}: ${said || "пусто"}`);
    }
  }
  const plain = { text: value => `${name}: ${value || "пусто"}`, body: () => "описание", rowAt: () => "место в таблице",
    under: value => (value ? "теперь внутри другой строки" : "теперь наверху"), color: value => (value ? "цвет" : "без цвета"),
    tags: () => "метки" };
  Object.entries(change).filter(([field]) => plain[field]).forEach(([field, value]) => words.add(plain[field](value)));
  return [...words].join(" · ") || "изменение";
}
