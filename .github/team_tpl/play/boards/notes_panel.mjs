// The notes of a board: a document that has no place on the canvas and stands beside it. Things are dragged in from the board, stay where
// they are and are drawn in the notes as they look now; a paragraph remembers who began it and who changed it last.
import { boundsOf } from "./shared/geometry.mjs";
import { mayEmbed } from "./shared/doc_make.mjs";
import { nameOfWriter, NOTES_TITLE, notesIdOf, notesOf, signedSet, writerOf } from "./shared/notes.mjs";
import { changeFor, createObject } from "./shared/objects.mjs";
import { docBar } from "./doc_bar.mjs";
import { DocEditor } from "./doc_editor.mjs";
import { fileEntries } from "./doc_files.mjs";
import { element, iconButton, toast } from "./dom.mjs";
import { personColor } from "./view.mjs";

const [PINNED, AUTHORS] = ["boards.notes", "boards.notes.authors"];
const WIDE = 900;
const pinnedBoards = () => JSON.parse(localStorage.getItem(PINNED) || "[]");
const isPinned = board => pinnedBoards().includes(board);
const pin = (board, isOn) => localStorage.setItem(PINNED,
  JSON.stringify([...pinnedBoards().filter(other => other !== board), ...(isOn ? [board] : [])].slice(-200)));

class Notes {
  constructor(screen) {
    this.screen = screen;
    this.editor = null;
    const { signal } = screen.stop;
    screen.canvas.addEventListener("pointermove", event => this.showDrop(event), { signal });
    screen.canvas.addEventListener("pointerup", () => this.hideDrop(), { signal });
    signal.addEventListener("abort", () => this.closeEditor());
    if (isPinned(screen.boardId) && innerWidth >= WIDE) {
      setTimeout(() => screen.side.kind || screen.side.open("notes"));
    }
  }

  get object() {
    return notesOf(this.screen.store.objects);
  }

  start() {
    const { store, boardId } = this.screen;
    store.edit([changeFor({ ...createObject("doc", { x: 0, y: 0, text: NOTES_TITLE, isNotes: true }), id: notesIdOf(boardId) })],
      { isUndoable: false });
    this.screen.side.open("notes");
  }

  build() {
    const { screen, object } = this;
    this.closeEditor();
    if (!object) {
      return [element("p", { class: "empty" }, "Текст рядом с доской: решения, план, итог встречи. Вещи с доски можно перетащить сюда."),
        screen.store.canEdit ? element("button", { type: "button", class: "primary", "data-action": "notes-start",
          onclick: () => this.start() }, "Начать заметки") : null].filter(Boolean);
    }
    this.editor = new DocEditor(screen, object.id);
    const bar = docBar(this.editor, { more: () => fileEntries(screen, this.object) });
    const paper = element("div", { class: "notespaper" }, this.editor.node);
    this.paper = paper;
    const turn = (name, sign, label, isOn, run) => {
      const button = iconButton(sign, label, () => button.setAttribute("aria-pressed", String(run())),
        { "data-notes": name, "aria-pressed": String(isOn) });
      return button;
    };
    const showsAuthors = () => localStorage.getItem(AUTHORS) === "1";
    paper.classList.toggle("shows-authors", showsAuthors());
    const head = element("div", { class: "notesbar" },
      turn("pin", "pin", "Держать открытыми", isPinned(screen.boardId), () => {
        pin(screen.boardId, !isPinned(screen.boardId));
        return isPinned(screen.boardId);
      }),
      turn("authors", "people", "Кто что написал", showsAuthors(), () => {
        localStorage.setItem(AUTHORS, showsAuthors() ? "" : "1");
        paper.classList.toggle("shows-authors", showsAuthors());
        return showsAuthors();
      }),
      screen.store.canEdit ? iconButton("plus", "Вставить выбранное на доске", () => this.takeChosen(), { "data-notes": "take" }) : null,
      iconButton("export", "Скачать PDF", () => fileEntries(screen, this.object).find(({ name }) => name === "docpdf").run(),
        { "data-notes": "pdf" }));
    this.editor.addEventListener("changed", () => this.showAuthors());
    this.editor.addEventListener("leave", () => screen.canvas.focus({ preventScroll: true }));
    this.showAuthors();
    if (!this.editor.blocks.length && this.editor.canEdit) {
      setTimeout(() => this.editor?.blocks.length === 0 && this.editor.typeAfter(null));
    }
    return [head, bar, paper];
  }

  showAuthors() {
    for (const { key, made, by } of this.editor?.blocks || []) {
      const node = this.editor.list.nodes.get(key);
      const [maker, last] = [nameOfWriter(made), nameOfWriter(by)];
      if (node && (maker || last)) {
        node.dataset.by = !last || last === maker ? maker || last : `${maker || "?"}, правка: ${last}`;
        node.style.setProperty("--by", personColor(maker || last));
      }
    }
  }

  // ---------------------------------------------------------------- things of the board

  take(ids, after = "end") {
    const { objects } = this.screen.store;
    const known = new Set(this.editor.blocks.map(block => block.ref));
    const things = ids.map(id => objects.get(id)).filter(thing => mayEmbed({ ...thing, locked: false }) && !known.has(thing.id))
      .sort((first, second) => boundsOf(first).y - boundsOf(second).y || boundsOf(first).x - boundsOf(second).x);
    if (!things.length) {
      toast("Это в заметки не кладётся: рамки, линии и документы, или уже лежит там");
      return;
    }
    this.editor.takeThings(things, after);
    toast(things.length === 1 ? "В заметках. На доске вещь осталась" : `В заметках: ${things.length}. На доске они остались`);
  }

  takeChosen() {
    const ids = [...this.screen.tools.selection];
    ids.length ? this.take(ids, this.editor.touched.at(-1)?.key ?? "end") : toast("Сначала выберите вещи на доске");
  }

  isOver(x, y) {
    const box = this.editor?.canEdit && this.screen.side.kind === "notes" && this.screen.side.node.getBoundingClientRect();
    return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  }

  showDrop({ buttons, clientX, clientY }) {
    if (!this.editor || !buttons || !this.screen.tools.selection.size || !this.isOver(clientX, clientY)) {
      this.hideDrop();
      return;
    }
    const { top } = this.editor.gapAt(clientY);
    Object.assign(this.editor.dropLine, { hidden: false });
    this.editor.dropLine.style.top = `${top}px`;
  }

  hideDrop() {
    if (this.editor && !this.editor.isDragging) {
      this.editor.dropLine.hidden = true;
    }
  }

  drop({ x, y }, ids) {
    if (!this.isOver(x, y)) {
      return false;
    }
    this.take(ids, this.editor.gapAt(y).after);
    return true;
  }

  // ---------------------------------------------------------------- the panel comes and goes

  closeEditor() {
    this.editor?.close();
    this.editor = null;
  }

  // Pinned notes come back when another panel is closed; closing the notes themselves takes the pin out.
  sideChanged(kind) {
    const { boardId, side } = this.screen;
    const wasOpen = this.kind === "notes";
    const isBack = !kind && !wasOpen && isPinned(boardId) && innerWidth >= WIDE;
    this.kind = kind;
    kind !== "notes" && this.closeEditor();
    if (!kind && wasOpen) {
      pin(boardId, false);
    }
    if (isBack) {
      setTimeout(() => side.kind || side.open("notes"));
    }
  }
}

// The names go with the words in one step; the service writes the same ones.
export const signNotes = ({ me }, changes, objects) => changes.flatMap(({ id, set }) => {
  const notes = objects.get(id)?.isNotes && set ? objects.get(id) : null;
  const signed = notes ? signedSet(notes, set, writerOf(me)) : {};
  return Object.keys(signed).length ? [{ id, set: signed }] : [];
});

export const startNotes = screen => {
  screen.notes = new Notes(screen);
  return screen.notes;
};
export const notesPanel = side => side.screen.notes.build();
export const dropToNotes = (screen, point, ids) => !!screen.notes?.drop(point, ids);
