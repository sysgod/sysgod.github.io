// Suggested changes in the text itself (spec WK-06): what goes away is struck through, what comes is coloured, at its own place. In the
// mode "I suggest" a press on a block opens a field right there, and everything typed in it becomes a suggestion: the page stays as it is
// until somebody accepts it, so another person's edits and the words of a suggestion can never spoil each other.
import { call } from "./api.js";
import { hasWords } from "./blockview.js";
import { button, make, toast } from "./dom.js";
import { problemText } from "./state.js";

const SAVE_MS = 900;
const MOST_PIECES = 1500;
const piecesOf = text => text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || [];

// [{ kind: "same" | "old" | "new", text }], word by word. Two very long texts are shown whole, one after another.
export function wordChanges(oldText, newText) {
  const [before, after] = [piecesOf(oldText), piecesOf(newText)];
  if (before.length > MOST_PIECES || after.length > MOST_PIECES) {
    return [{ kind: "old", text: oldText }, { kind: "new", text: newText }].filter(part => part.text);
  }
  const width = after.length + 1;
  const lengths = new Uint16Array((before.length + 1) * width);
  for (let row = before.length - 1; row >= 0; row--) {
    for (let column = after.length - 1; column >= 0; column--) {
      lengths[row * width + column] = before[row] === after[column] ? lengths[(row + 1) * width + column + 1] + 1
        : Math.max(lengths[(row + 1) * width + column], lengths[row * width + column + 1]);
    }
  }
  const parts = [];
  const add = (kind, text) => (parts.at(-1)?.kind === kind ? parts.at(-1).text += text : parts.push({ kind, text }));
  let [row, column] = [0, 0];
  while (row < before.length || column < after.length) {
    if (row < before.length && column < after.length && before[row] === after[column]) {
      add("same", before[row]);
      row++;
      column++;
    } else if (column >= after.length
      || (row < before.length && lengths[(row + 1) * width + column] >= lengths[row * width + column + 1])) {
      add("old", before[row]);
      row++;
    } else {
      add("new", after[column]);
      column++;
    }
  }
  return joinShort(parts);
}

// One space between two changed words does not cut the change into crumbs.
function joinShort(parts) {
  const joined = [];
  parts.forEach((part, index) => {
    const isGap = part.kind === "same" && !part.text.trim() && index && index < parts.length - 1;
    (isGap ? [{ kind: "old", text: part.text }, { kind: "new", text: part.text }] : [part]).forEach(piece => joined.push(piece));
  });
  const runs = [];
  let changed = { old: "", new: "" };
  const flush = () => {
    ["old", "new"].filter(kind => changed[kind]).forEach(kind => runs.push({ kind, text: changed[kind] }));
    changed = { old: "", new: "" };
  };
  joined.forEach(part => {
    if (part.kind === "same") {
      flush();
      runs.push(part);
    } else {
      changed[part.kind] += part.text;
    }
  });
  flush();
  return runs.map(run => (run.text.trim() ? run : { ...run, kind: run.kind === "old" ? "" : run.kind })).filter(run => run.kind);
}

const TAGS = { same: "span", old: "del", new: "ins" };
export const drawChange = suggestion => make("div", { class: "suggest-view", role: "button", tabindex: "0", data: { change: suggestion.id },
  title: `${suggestion.author} предлагает` },
  wordChanges(suggestion.old, suggestion.new).map(({ kind, text }) => make(TAGS[kind], { text })));

// screen: as in comments.js. talk: { refresh, open(suggestion), suggestDialog(row) }
export function createSuggesting(screen, talk) {
  let isOn = false;
  let writing = null;          // { old, id, field, box, timer, saved }
  const listeners = new Set();

  // ---------------- the coloured words ----------------
  const rowOf = (old, rows) => rows.find(row => row.raw && old && row.raw.replace(/\r\n/g, "\n").includes(old.split("\n")[0]));
  function mark(rows) {
    screen.editor.root.querySelectorAll(".suggest-view").forEach(entry => entry.remove());
    rows.forEach(row => row.element.classList.remove("has-suggestion"));
    for (const suggestion of (screen.page.suggestions || []).filter(entry => !entry.stale)) {
      const row = rowOf(suggestion.old, rows);
      const isWritten = writing && (writing.id === suggestion.id || writing.old === suggestion.old);
      if (!row || !hasWords(row) || isWritten || row.words === document.activeElement) {
        continue;
      }
      const view = drawChange(suggestion);
      const open = event => {
        event.stopPropagation();
        if (isOn && suggestion.mine) {
          write(row, suggestion);
        } else {
          talk.open(suggestion);
        }
      };
      view.addEventListener("click", open);
      view.addEventListener("keydown", event => event.key === "Enter" && open(event));
      row.words.after(view);
      row.element.classList.add("has-suggestion");
    }
    keepWriting(rows);
  }
  // Whoever goes into the words with the keys gets the words themselves; the colours come back when they leave.
  screen.editor.root.addEventListener("focusin", event => {
    const row = screen.editor.rowOf(event.target);
    if (row?.element?.classList.contains("has-suggestion") && event.target === row.words) {
      row.element.classList.remove("has-suggestion");
      row.element.querySelectorAll(":scope .suggest-view").forEach(entry => entry.remove());
    }
  });

  // ---------------- writing ----------------
  // The block may be drawn anew under the field (somebody else edits the page): the same field goes back to its place with all its words.
  function keepWriting(rows) {
    if (!writing || writing.box.isConnected) {
      return;
    }
    const row = rowOf(writing.old, rows);
    if (!row) {
      const { old, field, id } = writing;
      stop();
      toast("Текст, который вы правили, изменили. Ваши слова в окне");
      talk.suggestAgain({ old, text: field.value, id });
      return;
    }
    place(row);
    writing.field.focus({ preventScroll: true });
  }
  function place(row) {
    row.words.after(writing.box);
    row.element.classList.add("is-suggested-here");
  }

  async function save() {
    if (!writing) {
      return;
    }
    const current = writing;
    clearTimeout(current.timer);
    const text = current.field.value;
    if (text === current.saved) {
      return;
    }
    const before = current.saved;
    current.saved = text;
    current.state.textContent = "Сохраняю…";
    try {
      if (text === current.old && current.id) {
        await call("suggestion_decide", { id: current.id, accept: false });
        current.id = 0;
      } else if (current.id) {
        await call("suggestion_edit", { id: current.id, new: text });
      } else if (text !== current.old) {
        current.id = (await call("suggest", { path: screen.page.path, old: current.old, new: text })).id;
      }
      current.state.textContent = "Предложение сохранено";
      await talk.refresh();
    } catch (error) {
      current.saved = before;
      current.state.textContent = problemText(error);
    }
  }
  function stop() {
    if (writing) {
      clearTimeout(writing.timer);
      writing.box.closest(".is-suggested-here")?.classList.remove("is-suggested-here");
      writing.box.remove();
      writing = null;
    }
  }
  async function finish() {
    const current = writing;
    await save();
    if (writing === current && current && current.field.value === current.saved) {
      stop();
      talk.redraw();
    }
  }

  async function write(row, known = null) {
    if (writing) {
      await finish();
      if (writing) {
        return;           // it did not go: the words stay on the screen
      }
    }
    const old = known?.old || screen.editor.markdownOf(screen.editor.groupOf(row)).replace(/\r\n/g, "\n").trimEnd();
    const field = make("textarea", { class: "suggest-field", "aria-label": "Ваша правка", spellcheck: "true" });
    field.value = known ? known.new : old;
    const fit = () => {
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight + 2}px`;
    };
    const state = make("small", { class: "soft", role: "status" });
    const box = make("div", { class: "suggest-box", onclick: event => event.stopPropagation() }, field,
      make("div", { class: "actions chips" }, state,
      button("Готово", finish, { class: "primary small", data: { role: "suggest-done" } })));
    writing = { old, id: known?.id || 0, field, box, state, timer: 0, saved: known ? known.new : old };
    field.addEventListener("input", () => {
      fit();
      clearTimeout(writing?.timer);
      if (writing) {
        writing.timer = setTimeout(save, SAVE_MS);
      }
    });
    field.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        finish();
      }
    });
    row.element.querySelectorAll(".suggest-view").forEach(entry => entry.remove());
    row.element.classList.remove("has-suggestion");
    place(row);
    fit();
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
  }

  // In the mode a press on a block is for writing, not for choosing it.
  screen.editor.root.addEventListener("click", event => {
    const row = isOn && screen.editor.rowOf(event.target);
    if (!row || event.target.closest("a, button, input, summary, .suggest-box, .suggest-view, .block-comments, .block-marks")) {
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    if (hasWords(row)) {
      write(row);
    } else {
      talk.suggestDialog(row);
    }
  }, true);

  return {
    mark, isOn: () => isOn, onSwitch: work => listeners.add(work), isWriting: () => !!writing,
    async turn(on) {
      if (!on) {
        await finish();
        if (writing) {
          return;
        }
      }
      isOn = on;
      screen.editor.root.classList.toggle("is-suggesting", on);
      listeners.forEach(work => work(on));
    },
  };
}
