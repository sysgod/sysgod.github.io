// Block "docs": documents: blocks edited as they look, suggestions, people and dates, talks at a word, Word and PDF (spec BD-03)
import { blocksOf } from "./shared/doc_blocks.mjs";
import { cellField } from "./shared/cells.mjs";
import { layoutDoc } from "./shared/doc_layout.mjs";
import { embedChanges, mayEmbed } from "./shared/doc_make.mjs";
import { widgetChange } from "./shared/widgets.mjs";
import { docFocus, editOnBoard } from "./doc_board.mjs";
import { askDocument, fileEntries, importWordFile, openTemplates } from "./doc_files.mjs";
import { openSharedFormat } from "./format_viewer.mjs";
import { pickFiles, toast } from "./dom.mjs";
import { openFocus } from "./focus.mjs";
import { colorMenu } from "./properties_widgets.mjs";
import { BoardScreen } from "./screen.mjs";

const NARROWEST = 260;
const WORD = ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const spotOf = (object, [x, y]) => layoutDoc(object).spots.find(spot => x >= spot.x && x <= spot.x + spot.width && y >= spot.y
  && y <= spot.y + spot.height);

// A press on the document that lies on the board: a tick, a talk at a word, an address.
function tapDoc(tools, object, world) {
  const spot = spotOf(object, world);
  const { store, screen } = tools;
  if (!spot) {
    return false;
  }
  if (spot.kind === "check" && store.canEdit && !object.locked) {
    const { done } = blocksOf(object).find(block => block.key === spot.key);
    store.edit([{ id: object.id, set: { [cellField(spot.key, "done")]: done ? null : 1 } }]);
  } else if (spot.kind === "talk" && store.objects.has(spot.key)) {
    screen.side.open("comments", { thread: spot.key });
  } else if (spot.kind === "address") {
    toast(spot.key.slice(0, 60), { action: "Открыть", onAction: () => (spot.key.startsWith("#") ? location.assign(spot.key)
      : window.open(spot.key, "_blank", "noopener,noreferrer")) });
  }
  return true;
}

// Things let go over a document go into it, between the blocks nearest to the mouse.
function takeThings(tools, object, things, [, y]) {
  if (!tools.store.canEdit || !things.length || !things.every(mayEmbed)) {
    return false;
  }
  const { rows, embeds, plates, top } = layoutDoc(object);
  const middles = new Map();
  for (const piece of [...rows, ...embeds, ...plates.filter(plate => plate.kind === "line")]) {
    const [first, last] = middles.get(piece.key) || [piece.y, piece.y];
    middles.set(piece.key, [Math.min(first, piece.y), Math.max(last, piece.y + piece.height)]);
  }
  let after = null;
  for (const { key } of blocksOf(object)) {
    const [first, last] = middles.get(key) || [0, 0];
    after = y - top > (first + last) / 2 ? key : after;
  }
  const { changes: [own, ...others] } = embedChanges(object, things, after);
  tools.store.edit([{ id: object.id, set: widgetChange(object, own.set) }, ...others]);
  tools.select([object.id], { isAlone: true });
  toast(things.length === 1 ? "Теперь это лежит в документе" : `В документе: ${things.length}`, { action: "Вернуть",
    onAction: () => tools.store.undo() });
  return true;
}

function sizeDoc(object, set, { isAlone, horizontal, vertical }) {
  const width = Math.max(NARROWEST, Math.round(set.width));
  const { height } = layoutDoc({ ...object, width });
  return { width, height, ...(isAlone ? { x: horizontal === "left" ? Math.round(object.x + object.width - width) : object.x,
    y: vertical === "top" ? Math.round(object.y + object.height - height) : object.y } : {}) };
}

const docHands = {
  starter: () => ({ set: { width: 560 }, typeAt: "whole" }),
  edit: (tools, object) => editOnBoard(tools, object),
  tap: tapDoc,
  type: (tools, object, world) => editOnBoard(tools, object, world),
  cursor: (tools, object, world) => (spotOf(object, world) ? "pointer" : "move"),
  size: sizeDoc,
  take: takeThings,
  buttons: (bar, object) => [
    bar.button("edit", "Писать", () => bar.tools.edit(object.id)),
    colorMenu(bar, object.color, [{ name: "whole", label: "Цвет", run: color => bar.tools.change({ color: color || null }) }]),
  ],
};

export const docsBlock = {
  name: "docs",
  icons: {
    h1: "M4 6v12M12 6v12M4 12h8M16 10l3-2v10", h2: "M4 6v12M12 6v12M4 12h8M15.500 10.500c.5-3 5-3 5 0 0 2.500-5 4-5 7.500h5",
    h3: "M4 6v12M12 6v12M4 12h8M15.500 9.500c1-2.500 5-2 5 .5 0 2-2 2.500-2.500 2.500.5 0 3 .5 3 3 0 3-4.500 3.500-5.500.5",
    quote: "M5 6v12M9 8h11M9 12h11M9 16h7", callout: "M4 5h16v14H4zM8 9v3M8 15v.010M12 9h5M12 13h5",
    palette: "M12 4a8 8 0 100 16c2 0 1.500-2 1-3s.5-2 2-2h2.500A2.500 2.500 0 0020 12.500C20 7.500 16.500 4 12 4zM8 12v.010M10"
      + " 8.500v.010M14 8.500v.010",
    suggest: "M4 20l4-1L18 9l-3-3L5 16zM13 20h7M17 17v6", person: "M12 4a4 4 0 110 8 4 4 0 010-8zM5 20c.7-4 3.500-6 7-6s6.300 2 7 6",
  },
  widgets: { doc: docHands },
  focus: { doc: { build: docFocus } },
  insert: (screen, button) => [["Документы", [
    { name: "doctemplate", label: "Готовый документ", run: () => openTemplates(screen, button) },
    { name: "docword", label: "Из файла Word", run: async () => {
      const [file] = await pickFiles(WORD);
      if (file) {
        importWordFile(screen, file);
      }
    } }]]],
  objectMenu: (screen, chosen) => (chosen.length === 1 && chosen[0].type === "doc" ? fileEntries(screen, chosen[0]) : []),
  takeFile(screen, file, place) {
    if (!/\.docx$/i.test(file.name)) {
      return false;
    }
    askDocument(screen, file, place);
    return true;
  },
  routes: [
    { pattern: /^#\/format\/([0-9a-f]{48})$/, open: ([, key], page) => openSharedFormat(page, key) },
    { pattern: /^#\/(b_[0-9a-f]{12})\/doc\/(o_[0-9a-f]{12})\/([a-z0-9]{1,12})$/, open: async ([, board, id, block], page) => {
      const screen = new BoardScreen(page.root, board, { onLost: page.showProblem, onTitle: title => {
        document.title = `${title} · Доски`;
      } });
      await page.openScreen(screen);
      const focus = screen.store?.objects.has(id) && openFocus(screen, id);
      if (focus) {
        focus.part.show(block);
      } else if (screen.tools) {
        toast("Этого документа больше нет на доске");
      }
    } },
  ],
};
