// The side panel (on a phone a sheet from below): comments, frames and show, versions and journal, trash, search on the board.
import { isThing, shortText, TYPE_LABEL } from "./shared/objects.mjs";
import { searchFilter } from "./board_commands.mjs";
import { findObjects, replaceWords } from "./shared/contents.mjs";
import { call } from "./api.mjs";
import { blockPanel } from "./blocks.mjs";
import { framesPanel } from "./frames_panel.mjs";
import { historyPanel } from "./history_panel.mjs";
import { commentsPanel, freshenTalks } from "./talk_panel.mjs";
import { confirmDialog, element, iconButton, timeAgo, toast } from "./dom.mjs";

const TITLE = { comments: "Комментарии", frames: "Рамки и показ", history: "История", trash: "Корзина доски", search: "Найти на доске" };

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
    this.body = element("div", { class: "sidebody", onfocusout: () => this.catchUpLater(), onpointerdown: () => {
      this.isHeld = true;
      const release = () => {
        this.isHeld = false;
        removeEventListener("pointerup", release, true);
        removeEventListener("pointercancel", release, true);
      };
      addEventListener("pointerup", release, true);
      addEventListener("pointercancel", release, true);
    } });
    this.node.replaceChildren(element("header", {}, element("h2", {}, TITLE[kind] || blockPanel(kind).title),
      iconButton("close", "Закрыть", () => this.close())),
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

  // Comments and frames follow the board. A field somebody is writing in, a voice being recorded or played is never replaced: the answers of
  // the others then come into the talk around it, the rest waits until the hands are free.
  boardChanged() {
    if (!["comments", "frames"].includes(this.kind) && !blockPanel(this.kind)?.follows) {
      return;
    }
    // Under a pressed finger or an open menu nothing is replaced at all: the button would be gone before its press is over.
    const isTouched = this.isTouched();
    this.isBehind = isTouched || this.isBusy();
    if (!this.isBehind) {
      this.fill();
    } else if (isTouched) {
      this.catchUpLater();
    } else if (this.kind === "comments") {
      freshenTalks(this);
    }
  }

  isTouched() {
    const { anchorElement } = document.querySelector(".menu") || {};
    return !!this.isHeld || (anchorElement instanceof Element && this.body.contains(anchorElement));
  }

  // The hands are free again. Never under a pressed button: its press would be lost with it.
  catchUpLater() {
    clearTimeout(this.waiting);
    this.waiting = setTimeout(() => {
      if (this.isTouched()) {
        this.catchUpLater();
      } else if (this.isBehind && !this.isBusy()) {
        this.boardChanged();
      }
    }, 400);
  }

  isBusy() {
    const { body } = this;
    return (body.contains(document.activeElement) && document.activeElement.matches("textarea, input, select"))
      || !!body.querySelector(".composer .voicebar") || [...body.querySelectorAll("audio")].some(sound => !sound.paused);
  }

  async fill() {
    const { kind, body } = this;
    if (kind === "comments") {
      body.replaceChildren(...commentsPanel(this));
    } else if (kind === "frames") {
      body.replaceChildren(...framesPanel(this));
    } else if (kind === "search") {
      body.replaceChildren(...this.search());
    } else {
      body.replaceChildren(element("p", { class: "muted" }, "Загружаю…"));
      try {
        const nodes = await (blockPanel(kind)?.build(this) || (kind === "history" ? historyPanel(this) : this.trash()));
        if (this.kind === kind) {
          body.replaceChildren(...nodes);
        }
      } catch (error) {
        body.replaceChildren(element("p", { class: "problem" }, error.message),
          element("button", { type: "button", class: "ghost", onclick: () => this.fill() }, "Повторить"));
      }
    }
  }

  // ---------------------------------------------------------------- comments (talk_panel.mjs, talk_nodes.mjs)

  sign(object) {
    const { me } = this.store;
    return { ...object, author: me.id, authorName: me.name, created: Date.now() };
  }

  threadNode(thread) {
    return this.screen.talk.nodes.thread(thread, { isOpen: this.thread === thread.id });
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
      const all = [...this.store.objects.values()];
      const found = (words || !filter.isOn() ? findObjects(all, words) : all.filter(isThing)).filter(filter.holds);
      filter.show(found, !!words);
      const { count } = replaceWords(this.store.objects.values(), words, "");
      change.hidden = !words || !this.store.canEdit;
      button.disabled = !count;
      button.textContent = count ? `Заменить везде: ${count}` : "Заменять нечего";
      results.replaceChildren(...found.slice(0, 60)
        .map(object => element("li", {}, element("button", { type: "button", class: "row", onclick: () => this.screen.showObject(object) },
        element("b", {}, shortText(object, 90)), element("span", { class: "muted" }, TYPE_LABEL[object.type])))));
      if ((words || filter.isOn()) && !found.length) {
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
    const filter = searchFilter(this.screen, () => show(input.value));
    setTimeout(() => input.focus({ preventScroll: true }));
    return [input, filter.node, change, results];
  }
}

export function askRestoreVersion(version, run) {
  confirmDialog("Вернуть эту версию?",
    "Доска станет такой, как в этой версии. Нынешнее состояние сохранится в истории, его тоже можно вернуть.", "Вернуть", run);
}
