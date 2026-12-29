// A document where it is typed in: on the board, over its own place and in the size of the board, or on the whole screen.
import { DocEditor } from "./doc_editor.mjs";
import { docBar } from "./doc_bar.mjs";
import { fileEntries } from "./doc_files.mjs";
import { element } from "./dom.mjs";
import { openFocus } from "./focus.mjs";

const SMALLEST_ZOOM = 0.6;
const BAR_ROOM = 54;
export const isSmallScreen = () => matchMedia("(pointer: coarse)").matches || innerWidth < 760;

// Lives in tools.editing.part while somebody types on the board.
class BoardDoc {
  constructor(tools, object, world) {
    this.tools = tools;
    this.id = object.id;
    this.editor = new DocEditor(tools.screen, object.id);
    this.bar = docBar(this.editor, { more: () => [{ name: "docfocus", icon: "fit", label: "На весь экран",
      run: () => openFocus(tools.screen, object.id) }, ...fileEntries(tools.screen, this.editor.object)] });
    this.node = element("div", { class: "docboard" }, this.editor.node);
    tools.stage.append(this.node, this.bar);
    this.editor.addEventListener("leave", () => tools.commitText());
    this.node.addEventListener("wheel", event => tools.wheel(event), { passive: false });
    this.node.addEventListener("contextmenu", event => event.stopPropagation());
    this.place();
    const [first] = this.editor.blocks;
    if (!first) {
      this.editor.typeAfter(null);
    } else {
      this.putCaretAt(world);
    }
  }

  // The caret goes where the press was, otherwise to the end of the text.
  putCaretAt(world) {
    const { editor } = this;
    const [x, y] = world ? this.tools.view.toScreen(...world) : [0, 0];
    const range = world && document.caretRangeFromPoint?.(x, y);
    const place = range && editor.root.contains(range.startContainer) && editor.placeOf(range.startContainer, range.startOffset);
    const last = editor.blocks.at(-1);
    editor.setCaret({ from: place || { key: last.key, place: editor.lettersOf(last.key).length } });
  }

  place() {
    const { view, stage } = this.tools;
    const { object } = this.editor;
    const { zoom } = view.camera;
    const [left, top] = view.toScreen(object.x, object.y);
    const box = stage.getBoundingClientRect();
    Object.assign(this.node.style, { left: `${left - box.left}px`, top: `${top - box.top}px`, width: `${object.width}px`,
      transform: `scale(${zoom})`, minHeight: `${object.height}px` });
    const width = Math.min(this.bar.offsetWidth, view.width - 16);
    this.bar.style.left = `${Math.max(8, Math.min(view.width - width - 8, left - box.left))}px`;
    this.bar.style.top = `${Math.max(BAR_ROOM + 10, top - box.top - BAR_ROOM)}px`;
  }

  close() {
    this.editor.close();
    this.node.remove();
    this.bar.remove();
  }
}

export function editOnBoard(tools, object, world = null) {
  const { view, screen } = tools;
  if (!tools.store.canEdit || object.locked) {
    return false;
  }
  if (isSmallScreen()) {
    openFocus(screen, object.id);
    return true;
  }
  tools.commitText();
  if (view.camera.zoom < SMALLEST_ZOOM) {
    view.camera = view.cameraFor(object, { margin: 60, smallest: SMALLEST_ZOOM, largest: 1 });
    view.camera.zoom = Math.max(view.camera.zoom, SMALLEST_ZOOM);
    view.camera.y = Math.min(view.camera.y, object.y - 90 / view.camera.zoom);
    view.invalidate();
  }
  view.hiddenId = object.id;
  tools.editing = { id: object.id, spot: null, area: element("i"), part: new BoardDoc(tools, object, world) };
  tools.emit("selection");
  view.invalidate();
  return true;
}

// The document on the whole screen (focus.mjs).
export function docFocus(host) {
  const editor = new DocEditor(host.screen, host.id);
  const bar = docBar(editor, { more: () => fileEntries(host.screen, host.object) });
  const sheet = element("div", { class: "docsheet" }, editor.node);
  host.box.append(bar, sheet);
  host.box.classList.add("docfocus");
  if (!editor.blocks.length && editor.canEdit) {
    editor.typeAfter(null);
  }
  editor.addEventListener("leave", () => host.isOnly || host.close());
  return {
    editor,
    close: () => {
      editor.close();
      host.box.classList.remove("docfocus");
    },
    menu: () => fileEntries(host.screen, host.object),
    // The address of one block: it is shown and lit up.
    show: key => {
      if (editor.list.nodes.has(key)) {
        editor.choose([key]);
        editor.list.nodes.get(key).scrollIntoView({ block: "center" });
      }
    },
  };
}
