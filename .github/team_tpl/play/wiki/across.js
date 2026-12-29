// Words chosen through several blocks. Every block is typed in apart, so the browser cannot keep such a choice: it is kept here as two
// places and drawn as a highlight. Copy, cut, delete, typing and the marks of words work on it as on a usual one.
import { cutRuns, markRuns, offsetAt, placeAt, valueRuns, writeRuns } from "./inline.js";
import { toast } from "./dom.js";

const NAME = "wiki-across";
const MARK_KEYS = { KeyB: "strong", KeyI: "em", KeyU: "underline", KeyE: "code" };

function placeUnder(row, event) {
  const spot = document.caretPositionFromPoint?.(event.clientX, event.clientY);
  const range = spot ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY);
  const node = spot?.offsetNode || range?.startContainer;
  if (!node || !row.words.contains(node)) {
    const box = row.words.getBoundingClientRect();
    return event.clientY > box.bottom || event.clientX > box.right ? Infinity : 0;
  }
  return offsetAt(row.words, node, spot?.offset ?? range.startOffset);
}

// options: { canEdit(), clearBlocks() }
export function addAcross(editor, options) {
  const { root } = editor;
  let chosen = null;   // { from: { row, at }, to: { row, at } } in the order of the page

  const canHold = row => !!row?.words && row.kind !== "code" && window.Highlight && CSS.highlights;

  function clear() {
    if (chosen) {
      chosen = null;
      CSS.highlights.delete(NAME);
      root.querySelectorAll(".is-across").forEach(element => element.classList.remove("is-across"));
      root.classList.remove("has-across");
    }
  }

  // [{ row, start, end }]; a block without words between the two is chosen whole.
  function parts() {
    const shown = editor.shownRows();
    const [first, last] = [shown.indexOf(chosen.from.row), shown.indexOf(chosen.to.row)];
    return shown.slice(first, last + 1).map(row => {
      const length = row.words ? editor.lengthOfRow(row) : 0;
      return { row, start: row === chosen.from.row ? Math.min(chosen.from.at, length) : 0,
        end: row === chosen.to.row ? Math.min(chosen.to.at, length) : length };
    });
  }

  function show() {
    root.querySelectorAll(".is-across").forEach(element => element.classList.remove("is-across"));
    const ranges = parts().flatMap(({ row, start, end }) => {
      if (!row.words) {
        row.element.classList.toggle("is-across", !["columns", "column"].includes(row.name));
        return [];
      }
      const range = document.createRange();
      const [from, to] = [placeAt(row.words, start), placeAt(row.words, end)];
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
      return [range];
    });
    CSS.highlights.set(NAME, new Highlight(...ranges));
    root.classList.add("has-across");
  }

  // The mouse went from the words of one block into the words of another. false = whole blocks are chosen instead.
  function follow(anchor, start, over, event) {
    if (!canHold(anchor) || !canHold(over) || !anchor.words.contains(start.target)) {
      return false;
    }
    options.clearBlocks();
    const shown = editor.shownRows();
    const begin = { row: anchor, at: placeUnder(anchor, start) };
    const end = { row: over, at: placeUnder(over, event) };
    chosen = shown.indexOf(anchor) < shown.indexOf(over) ? { from: begin, to: end } : { from: end, to: begin };
    getSelection().removeAllRanges();
    root.focus({ preventScroll: true });
    show();
    return true;
  }

  function markdown() {
    const list = parts().map(({ row, start, end }) => (row.words && (start > 0 || end < editor.lengthOfRow(row))
      ? { ...row, value: writeRuns(cutRuns(editor.runsOf(row), start, end)), isChanged: true } : row));
    const opened = list.filter(row => row.kind === "open");
    const whole = opened.flatMap(row => editor.groupOf(row).filter(entry => entry.kind === "close"));
    return editor.markdownOf([...list, ...whole]).trimEnd();
  }

  // Takes the words out; what is left of the last block joins the first one. Returns the place of the caret or null.
  function remove() {
    const all = parts();
    if (all.some(({ row }) => editor.isLocked(row))) {
      toast("Здесь есть блок, закрытый от правок");
      return null;
    }
    const [first] = all;
    const last = all[all.length - 1];
    editor.remember();
    const kept = [...cutRuns(editor.runsOf(first.row), 0, first.start), ...cutRuns(editor.runsOf(last.row), last.end)];
    clear();
    const inside = all.slice(1).map(entry => entry.row);
    // A folding block goes only with everything in it; else its words go and the block stays.
    const isTaken = row => row.kind !== "open" || editor.groupOf(row).filter(entry => entry.kind !== "close").every(entry => inside.includes(entry));
    const gone = inside.filter(isTaken);
    inside.filter(row => !isTaken(row) && row.words).forEach(row => {
      Object.assign(row, { value: "", isChanged: true });
      editor.redraw(row);
    });
    editor.removeRows(gone.filter(row => !gone.some(other => other !== row && editor.groupOf(other).includes(row))));
    editor.setRuns(first.row, kept, first.start);
    return { row: first.row, start: first.start, end: first.start };
  }

  function mark(name, value = true) {
    editor.remember();
    parts().filter(({ row }) => row.words && !editor.isLocked(row)).forEach(({ row, start, end }) => {
      if (end > start) {
        Object.assign(row, { value: writeRuns(markRuns(valueRuns(row.value), start, end, name, value)), isChanged: true });
        editor.redraw(row);
      }
    });
    editor.changed();
    show();
  }

  editor.keyHandlers.unshift(event => {
    if (!chosen || ["Control", "Shift", "Alt", "Meta"].includes(event.key)) {
      return false;
    }
    const isCommand = event.ctrlKey || event.metaKey;
    if (isCommand && ["KeyC", "KeyX", "KeyV"].includes(event.code)) {
      return false;   // the copy and paste events come next
    }
    if (!options.canEdit() || event.key === "Escape" || /^Arrow|^Home|^End|^Page/.test(event.key)) {
      const { row, at } = event.key === "ArrowLeft" || event.key === "ArrowUp" ? chosen.from : chosen.to;
      clear();
      if (options.canEdit()) {
        editor.focusRow(row, Math.min(at, editor.lengthOfRow(row)));
      }
    } else if (isCommand && MARK_KEYS[event.code]) {
      const name = MARK_KEYS[event.code];
      const isOn = parts().filter(part => part.end > part.start).every(({ row, start, end }) =>
        cutRuns(editor.runsOf(row), start, end).every(run => run.lineBreak || run.marks[name]));
      mark(name, !isOn);
    } else if (["Backspace", "Delete", "Enter"].includes(event.key)) {
      remove();
    } else if (event.key.length === 1 && !isCommand) {
      const caret = remove();
      if (caret) {
        editor.replaceRange(caret.row, caret.start, caret.end, event.key.replace(/([\\*_`[\]<>~])/, "\\$1"));
      }
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  });
  root.addEventListener("pointerdown", clear, true);

  return { follow, clear, markdown, remove, mark, isOn: () => !!chosen };
}
