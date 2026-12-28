// The side panel (on a phone a sheet from below): comments, frames and show, versions and journal, trash, search on the board.
import { createObject, shortText, topLayer, TYPE_LABEL } from "./shared/objects.mjs";
import { findObjects, replaceWords } from "./shared/contents.mjs";
import { call } from "./api.mjs";
import { framesPanel } from "./frames_panel.mjs";
import { confirmDialog, element, fullTime, iconButton, timeAgo, toast } from "./dom.mjs";

const TITLE = { comments: "Комментарии", frames: "Рамки и показ", history: "История", trash: "Корзина доски", search: "Найти на доске" };
const FIELD_LABEL = {
  text: "текст", x: "место", y: "место", width: "размер", height: "размер", color: "цвет", frame: "рамка", z: "слой", shape: "форма",
    resolved: "вопрос", item: "запись трекера",
  fromId: "связь", toId: "связь", locked: "замок", group: "группа", order: "порядок", textSize: "вид текста", bold: "вид текста",
    align: "вид текста", style: "вид линии", italic: "вид текста", underline: "вид текста", strike: "вид текста", highlight: "вид текста",
  textColor: "вид текста", bullets: "вид текста", valign: "вид текста", font: "вид текста", strokeColor: "обводка", stroke: "обводка",
  lineWidth: "толщина", opacity: "прозрачность", angle: "поворот", flipX: "отражение", flipY: "отражение", crop: "обрезка",
    hidden: "видимость",
  tags: "метки", notes: "заметки", body: "текст", bends: "линия", rows: "строки", columns: "колонки", lockedBy: "замок", file: "файл",
};

export class SidePanel {
  constructor(node, screen) {
    this.node = node;
    this.screen = screen;
    this.kind = "";
    this.draft = null;
  }

  get store() {
    return this.screen.store;
  }

  toggle(kind) {
    if (this.kind === kind) {
      this.close();
    } else {
      this.open(kind);
    }
  }

  open(kind, more = {}) {
    this.kind = kind;
    this.draft = more.draft || null;
    this.thread = more.thread || "";
    this.showsResolved = this.showsResolved || false;
    this.node.hidden = false;
    this.body = element("div", { class: "sidebody" });
    this.node.replaceChildren(element("header", {}, element("h2", {}, TITLE[kind]), iconButton("close", "Закрыть", () => this.close())),
      this.body);
    this.node.dataset.kind = kind;
    this.fill();
    this.screen.sideChanged();
  }

  close() {
    this.kind = "";
    this.draft = null;
    this.node.hidden = true;
    this.screen.view.showsResolved = false;
    this.screen.sideChanged();
  }

  // Comments and frames follow the board; a field somebody is writing in is never replaced.
  boardChanged() {
    if (["comments", "frames"].includes(this.kind) && !this.body.contains(document.activeElement)) {
      this.fill();
    }
  }

  async fill() {
    const { kind, body } = this;
    if (kind === "comments") {
      body.replaceChildren(...this.comments());
    } else if (kind === "frames") {
      body.replaceChildren(...framesPanel(this));
    } else if (kind === "search") {
      body.replaceChildren(...this.search());
    } else {
      body.replaceChildren(element("p", { class: "muted" }, "Загружаю…"));
      try {
        const nodes = await (kind === "history" ? this.history() : this.trash());
        if (this.kind === kind) {
          body.replaceChildren(...nodes);
        }
      } catch (error) {
        body.replaceChildren(element("p", { class: "problem" }, error.message),
          element("button", { type: "button", class: "ghost", onclick: () => this.fill() }, "Повторить"));
      }
    }
  }

  // ---------------------------------------------------------------- comments

  comments() {
    const { store } = this;
    const all = [...store.objects.values()];
    const threads = all.filter(object => object.type === "comment")
      .sort((first, second) => (second.created || Infinity) - (first.created || Infinity));
    const open = threads.filter(thread => !thread.resolved);
    const resolved = threads.filter(thread => thread.resolved);
    const list = [];
    if (this.draft) {
      const target = store.objects.get(this.draft.target);
      list.push(element("div", { class: "thread fresh" },
        element("p", { class: "muted" }, target ? `К объекту: ${shortText(target, 40)}` : "Новый вопрос на этом месте"),
        this.composer("Написать", text => {
          const { x, y, target: about } = this.draft;
          const comment = this.sign(createObject("comment", { x, y, text, z: topLayer(all) + 1, ...(about ? { target: about } : {}) }));
          this.draft = null;
          store.add([comment]);
          this.thread = comment.id;
          this.fill();
        }, true)));
    }
    open.forEach(thread => list.push(this.threadNode(thread, all)));
    if (!open.length && !this.draft) {
      list.push(element("p", { class: "empty" },
        "Открытых вопросов нет. Чтобы спросить, выберите «Комментарий» и нажмите на место доски."));
    }
    if (resolved.length) {
      list.push(element("button", { type: "button", class: "ghost", "data-action": "resolved", onclick: () => {
        this.showsResolved = !this.showsResolved;
        this.fill();
      } }, this.showsResolved ? "Скрыть решённые" : `Решённые: ${resolved.length}`));
      if (this.showsResolved) {
        resolved.forEach(thread => list.push(this.threadNode(thread, all)));
      }
    }
    this.screen.view.showsResolved = this.showsResolved;
    this.screen.view.invalidate();
    return list;
  }

  sign(object) {
    const { me } = this.store;
    return { ...object, author: me.id, authorName: me.name, created: Date.now() };
  }

  threadNode(thread, all) {
    const { store, screen } = this;
    const replies = all.filter(object => object.type === "reply" && object.thread === thread.id)
      .sort((first, second) => (first.created || Infinity) - (second.created || Infinity));
    const isOpen = this.thread === thread.id;
    const message = object => element("div", { class: "message" },
      element("div", { class: "who" }, element("b", {}, object.authorName || store.me.name),
      element("span", { class: "muted" }, object.created ? timeAgo(object.created) : "отправляю"),
      object.author === store.me.id ? iconButton("trash", "Удалить", () => {
        const gone = object.type === "comment" ? [object, ...replies.filter(reply => reply.author === store.me.id)] : [object];
        store.edit(gone.map(entry => ({ id: entry.id, set: { deleted: true } })));
        this.fill();
      }, { class: "tool small" }) : null), element("p", {}, object.text));
    const node = element("div", { class: `thread${isOpen ? " open" : ""}`, "data-thread": thread.id }, message(thread),
      replies.map(message),
      element("div", { class: "actions" },
        element("button", { type: "button", class: "ghost small", "data-action": "show", onclick: () => screen.showObject(thread) },
          "Показать"),
        isOpen ? null : element("button", { type: "button", class: "ghost small", "data-action": "reply", onclick: () => {
          this.thread = thread.id;
          this.fill();
          this.body.querySelector(".thread.open textarea")?.focus();
        } }, "Ответить"),
        element("button", { type: "button", class: "ghost small", "data-action": "resolve", onclick: () => {
          store.edit([{ id: thread.id, set: { resolved: thread.resolved ? null : true } }]);
          this.fill();
        } }, thread.resolved ? "Открыть снова" : "Решено")),
      isOpen ? this.composer("Ответить", text => {
        store.add([this.sign(createObject("reply", { text, thread: thread.id }))]);
        this.fill();
      }) : null);
    return node;
  }

  composer(action, send, isFocused = false) {
    const area = element("textarea", { rows: 3, maxlength: 5000, placeholder: "Текст", autofocus: isFocused, onkeydown: event => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        form.requestSubmit();
      }
    } });
    const form = element("form", { class: "composer", onsubmit: event => {
      event.preventDefault();
      const text = area.value.trim();
      if (text) {
        area.blur();
        send(text);
      }
    } }, area, element("button", { type: "submit", class: "primary" }, action));
    if (isFocused) {
      setTimeout(() => area.focus({ preventScroll: true }));
    }
    return form;
  }

  // ---------------------------------------------------------------- history

  async history() {
    const { store, screen } = this;
    const board = store.boardId;
    const [{ versions }, { changes }] = await Promise.all([call("versions", { board }), call("history", { board, limit: 100 })]);
    const nodes = [];
    if (store.canEdit) {
      const input = element("input", { name: "title", maxlength: 100, placeholder: "Например: до переделки меню",
        "aria-label": "Название версии", required: true });
      const button = element("button", { type: "submit", class: "primary" }, "Сохранить версию");
      nodes.push(element("form", { class: "composer", onsubmit: async event => {
        event.preventDefault();
        button.disabled = true;
        try {
          await call("version_save", { board, title: input.value.trim() });
          toast("Версия сохранена");
          this.fill();
        } catch (error) {
          toast(error.message, { isBad: true });
          button.disabled = false;
        }
      } }, input, button));
    }
    nodes.push(element("h3", {}, "Версии"));
    nodes.push(versions.length ? element("ul", { class: "rows" }, versions.map(version => element("li", {}, element("button", {
      type: "button", class: "row", "data-version": version.id, onclick: () => screen.viewVersion(version),
    }, element("b", {}, version.title || "Автоматическая"),
      element("span", { class: "muted" }, `${fullTime(version.created)} · ${version.author_name} · ${version.objects} об.`)))))
      : element("p", { class: "empty" }, "Версий пока нет. Автоматическая сохраняется сама, когда на доске работают."));
    nodes.push(element("h3", {}, "Последние изменения"));
    nodes.push(element("ul", { class: "rows journal" }, this.journal(changes)));
    return nodes;
  }

  // Changes of one person that came together read as one line.
  journal(changes) {
    const groups = [];
    for (const change of changes) {
      const last = groups[groups.length - 1];
      if (last && last.author === change.author_name && last.created - change.created < 60000) {
        last.changes.push(change);
      } else {
        groups.push({ author: change.author_name, created: change.created, via: change.via, changes: [change] });
      }
    }
    return groups.map(group => {
      const what = new Set(group.changes.flatMap(({ set }) => {
        if (set.type) {
          return [`новое: ${TYPE_LABEL[set.type]}`];
        }
        if ("deleted" in set) {
          return [set.deleted ? "удаление" : "возврат из корзины"];
        }
        return Object.keys(set).map(name => (name.startsWith("votes.") ? "голос" : FIELD_LABEL[name])).filter(Boolean);
      }));
      const target = this.store.objects.get(group.changes[0].object);
      return element("li", {}, element("button", { type: "button", class: "row", onclick: () => target && this.screen.showObject(target) },
        element("b", {}, group.author), element("span", {}, [...what].slice(0, 5).join(", ") || "изменение"),
          element("span", { class: "muted" }, fullTime(group.created))));
    });
  }

  // ---------------------------------------------------------------- trash

  async trash() {
    const { store } = this;
    const { objects } = await call("trash", { board: store.boardId });
    if (!objects.length) {
      return [element("p", { class: "empty" }, "Корзина пуста. Удалённое с доски лежит здесь, пока доска существует.")];
    }
    return [element("ul", { class: "rows" }, objects.map(object => {
      const row = element("li", {}, element("div", { class: "row" }, element("b", {}, shortText(object, 80)),
        element("span", { class: "muted" }, `${TYPE_LABEL[object.type]} · ${object.deleted_by} · ${timeAgo(object.deleted_at)}`)),
      store.canEdit ? element("button", { type: "button", class: "ghost small", "data-restore": object.id, onclick: async () => {
        try {
          await call("restore", { board: store.boardId, objects: [object.id] });
          row.remove();
          store.hurry();
          toast("Возвращено на прежнее место");
        } catch (error) {
          toast(error.message, { isBad: true });
        }
      } }, "Вернуть") : null);
      return row;
    }))];
  }

  // ---------------------------------------------------------------- search

  search() {
    const results = element("ul", { class: "rows" });
    const show = text => {
      const words = text.trim().toLowerCase();
      const found = findObjects(this.store.objects.values(), words);
      const { count } = replaceWords(this.store.objects.values(), words, "");
      change.hidden = !words || !this.store.canEdit;
      button.disabled = !count;
      button.textContent = count ? `Заменить везде: ${count}` : "Заменять нечего";
      results.replaceChildren(...found.slice(0, 60)
        .map(object => element("li", {}, element("button", { type: "button", class: "row", onclick: () => this.screen.showObject(object) },
        element("b", {}, shortText(object, 90)), element("span", { class: "muted" }, TYPE_LABEL[object.type])))));
      if (words && !found.length) {
        results.append(element("li", { class: "empty" }, "На этой доске такого нет"));
      }
    };
    const replacement = element("input", { type: "text", placeholder: "Заменить на…", "aria-label": "Заменить на",
      "data-replacement": "" });
    const button = element("button", { type: "submit", class: "primary", "data-action": "replace" });
    const change = element("form", { class: "stack replace", hidden: true, onsubmit: event => {
      event.preventDefault();
      const { changes, count } = replaceWords(this.store.objects.values(), input.value.trim(), replacement.value);
      this.store.edit(changes);
      const step = this.store.undoSteps.at(-1);
      toast(`Заменено мест: ${count}`, { action: "Вернуть", onAction: () => this.store.undoOnly(step) });
      show(input.value);
    } }, replacement, button);
    const input = element("input", { type: "search", placeholder: "Слово с доски", "aria-label": "Найти на доске",
      oninput: () => show(input.value) });
    setTimeout(() => input.focus({ preventScroll: true }));
    return [input, change, results];
  }
}

export function askRestoreVersion(version, run) {
  confirmDialog("Вернуть эту версию?",
    "Доска станет такой, как в этой версии. Нынешнее состояние сохранится в истории, его тоже можно вернуть.", "Вернуть", run);
}
