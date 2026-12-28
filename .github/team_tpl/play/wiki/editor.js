// The page as blocks that can be typed in at once. rows (rows.js) are the document, blockview.js draws one row, this file holds the rows,
// the caret, the keys and undo. Menus, dragging and pasting stand in modules of their own and work through the object returned here.
import { make, toast } from "./dom.js";
import { cutRuns, markRuns, marksAt, offsetAt, readCaret, readRuns, restoreSource, runsLength, setCaret, signatureOf, textOfRuns, valueRuns,
  writeRuns } from "./inline.js";
import { mergeTexts } from "./lines.js";
import { parseBlocks } from "./markdown.js";
import { drawBlock, fillBlock, fillWords, hasWords, isGrid } from "./blockview.js";
import { closingAt, indentOf, isNumbered, joinRows, lastOf, makeRow, newRow, nextMarker, parentOf, rawOf, readRows, renumber, rowsOf,
  SHORTCUTS,
  TEXT_KINDS, tidyColumns, writeFields } from "./rows.js";

const HISTORY_LIMIT = 200;
const GROUP_MS = 1200;
const FIRST_BLOCKS = 300;
const COLOUR_MS = 500;
// After these letters the words may mean something else than they look like: **bold**, `code`, [a](b).
const CLOSING = /[*~`)\]>$_ ]$/;
const LINE_BREAK = "\\\n";
const nextFrame = () => new Promise(resolve => setTimeout(resolve));
const isText = row => !!row && TEXT_KINDS.includes(row.kind) && hasWords(row);
const isToggle = row => row?.kind === "open" && row.name === "toggle";
// Typing may change only what was typed: the block must mean the same when it is written back, and a word more must leave the rest as it
// was.
const EXTRA = " x";
const isFaithful = value => {
  const written = writeRuns(valueRuns(value));
  return signatureOf(valueRuns(written)) === signatureOf(valueRuns(value))
    && [value + EXTRA, value.trimEnd() + EXTRA].includes(restoreSource(value, written, written + EXTRA));
};

// options: { text, path, context(), canEdit(), host, headingTools(row), tableOptions(row), copy(text, words), editRaw(row), onChange(),
//   onTyped(row, wordsBefore, caret), onFocus(row), openLink(link, event) }
export function createEditor(options) {
  let rows = readRows(options.text);
  let active = null;
  let isTyped = false;
  let pending = null;
  let colourTimer = 0;
  const undoSteps = [];
  const redoSteps = [];
  let lastStep = { name: "", at: 0 };
  const root = make("div", { class: "doc", tabindex: "-1" });
  const editor = { root, onSelect: () => {}, onDraw: () => {}, keyHandlers: [] };
  const shownRows = () => rows.filter(row => row.kind !== "blank" && row.kind !== "close");
  const canEdit = () => options.canEdit();
  const openKey = row => `wiki_open:${options.path}:${row.value}`;

  const view = {
    host: options.host, canEdit, context: options.context, copy: options.copy, headingTools: options.headingTools,
    tableOptions: row => options.tableOptions(row, next => {
      remember();
      Object.assign(row, { raw: next, value: next.replace(/\n$/, ""), isChanged: false });
      changed();
    }),
    change(row, fields, { isRedrawn = false } = {}) {
      remember();
      setFields(row, fields);
      if (isRedrawn) {
        redraw(row);
      }
      changed();
    },
    tick(row, checked) {
      remember();
      setFields(row, { checked });
      row.element.querySelector(".item").classList.toggle("is-done", checked);
      changed();
    },
    isOpen: row => (row.isOpened ??= sessionStorage.getItem(openKey(row)) === "1"),
    toggle(row) {
      row.isOpened = !view.isOpen(row);
      sessionStorage.setItem(openKey(row), row.isOpened ? "1" : "0");
      const caret = active === row ? readCaret(row.words) : null;
      fillBlock(row, view);
      if (caret) {
        focusRow(row, caret.start, caret.end);
      }
    },
    calloutMenu: (row, anchor) => editor.calloutMenu?.(row, anchor),
    captionDialog: (row, token) => editor.captionDialog?.(row, token),
    copySynced: row => editor.copySynced?.(row),
    resizeColumn: (row, event) => editor.resizeColumn?.(row, event),
  };

  // ---------------- drawing ----------------
  function putInOrder(holder, wanted) {
    const kept = new Set(wanted);
    [...holder.childNodes].filter(node => !kept.has(node)).forEach(node => node.remove());
    let at = holder.firstChild;
    for (const element of wanted) {
      if (at === element) {
        at = at.nextSibling;
      } else {
        holder.insertBefore(element, at);
      }
    }
  }

  function layout(limit = Infinity) {
    const inside = new Map([[null, []]]);
    const stack = [null];
    let count = 0;
    for (const row of rows) {
      if (row.kind === "close") {
        if (stack.length > 1) {
          stack.pop();
        }
      } else if (row.kind !== "blank") {
        if (++count > limit) {
          break;
        }
        inside.get(stack[stack.length - 1]).push(row);
        if (row.kind === "open") {
          inside.set(row, []);
          stack.push(row);
        }
      }
    }
    for (const [parent, list] of inside) {
      putInOrder(parent ? parent.holder || (drawBlock(parent, view), parent.holder) : root,
        list.map(row => row.element || drawBlock(row, view)));
      parent?.element.classList.toggle("has-nothing", !list.length);
    }
    editor.onDraw();
    return count;
  }

  async function drawFirst() {
    const total = shownRows().length;
    for (let limit = FIRST_BLOCKS; ; limit += FIRST_BLOCKS) {
      layout(limit);
      if (limit >= total) {
        return;
      }
      await nextFrame();
    }
  }

  function redraw(row) {
    if (row.element) {
      fillBlock(row, view);
    }
  }

  // Everything after a change of the list: columns without blocks go, numbers follow each other, the elements stand in the new order.
  function arrange() {
    tidyColumns(rows);
    if (!shownRows().length) {
      rows.push(newRow({ kind: "paragraph" }));
    }
    renumber(rows).forEach(row => {
      const mark = row.body?.querySelector(".number");
      if (mark) {
        mark.textContent = row.marker;
      }
    });
    layout();
  }

  function changed() {
    options.onChange();
  }

  // ---------------- undo ----------------
  const placeNow = () => {
    const caret = active?.words && readCaret(active.words);
    return { index: active ? shownRows().indexOf(active) : -1, start: caret?.start || 0, end: caret?.end || 0 };
  };

  // Called before a change. Letters typed one after another in one block are one step.
  function remember(name = "") {
    const now = Date.now();
    const isSame = name && name === lastStep.name && now - lastStep.at < GROUP_MS;
    lastStep = { name, at: now };
    if (!isSame) {
      undoSteps.push({ text: joinRows(rows), place: placeNow() });
      undoSteps.splice(0, undoSteps.length - HISTORY_LIMIT);
    }
    redoSteps.length = 0;
  }

  function travel(from, to) {
    const now = joinRows(rows);
    let step = from.pop();
    while (step && step.text === now) {
      step = from.pop();
    }
    if (!step) {
      toast(from === undoSteps ? "Отменять больше нечего" : "Возвращать больше нечего");
      return;
    }
    to.push({ text: now, place: placeNow() });
    lastStep = { name: "", at: 0 };
    setText(step.text, { isOwn: true });
    const row = shownRows()[step.place.index];
    if (row) {
      focusRow(row, step.place.start, step.place.end);
    }
    changed();
  }

  // ---------------- a text from outside: undo, another person, another tab ----------------
  // Blocks that are the same keep their elements, so the caret and an open film stay. isOwn: the undo steps are not touched.
  function setText(text, { isOwn = false, base = "" } = {}) {
    const caret = active?.words && readCaret(active.words);
    const isFocused = active && root.contains(document.activeElement);
    if (!isOwn) {
      for (const steps of [undoSteps, redoSteps]) {
        const moved = steps.map(step => ({ ...step, text: mergeTexts(base, step.text, text).text })).filter(step => step.text !== null);
        steps.splice(0, steps.length, ...moved);
      }
    }
    const next = readRows(text);
    const old = rows.filter(row => row.kind !== "blank");
    const places = new Map();
    old.forEach((row, index) => {
      const key = rawOf(row).trimEnd();
      places.set(key, [...(places.get(key) || []), index]);
    });
    let last = -1;
    const pairs = new Map();
    next.filter(row => row.kind !== "blank").forEach(row => {
      const at = (places.get(row.raw.replace(/\r\n/g, "\n").trimEnd()) || places.get(row.raw.trimEnd()) || []).find(index => index > last);
      if (at !== undefined) {
        pairs.set(row, old[at]);
        last = at;
      }
    });
    const used = new Set(pairs.values());
    const free = old.filter(row => !used.has(row));
    const changedRows = [];
    const result = next.map(row => {
      const same = pairs.get(row);
      const near = same || (row.kind === "blank" ? null : free.find(entry => entry.kind === row.kind && entry.name === row.name));
      if (!near) {
        return row;
      }
      if (!same) {
        free.splice(0, free.indexOf(near) + 1);
        changedRows.push(near);
      }
      const { id, element, body, holder, words, isOpened } = near;
      return Object.assign(near, row, { id, element, body, holder, words, isOpened, written: same ? near.written : null });
    });
    result.forEach((row, index) => {
      row.next = result[index + 1] || null;
    });
    rows = result;
    if (active && !rows.includes(active)) {
      active = null;
    }
    const before = caret && active ? textOfRuns(readRuns(active.words)) : "";
    changedRows.forEach(redraw);
    layout();
    if (isFocused && active?.words && caret && changedRows.includes(active)) {
      const after = textOfRuns(readRuns(active.words));
      const shift = after.endsWith(before.slice(caret.start)) ? after.length - before.length : 0;
      focusRow(active, Math.max(0, caret.start + shift), Math.max(0, caret.end + shift), { isQuiet: true });
    }
  }

  // ---------------- rows ----------------
  function setFields(row, fields) {
    Object.assign(row, fields, { isChanged: true });
    if (fields.kind) {
      row.isNew = true;
    }
  }

  const rowOf = node => {
    const element = (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest(".block");
    return element && root.contains(element) ? rows.find(row => row.element === element) || null : null;
  };
  const groupOf = row => rows.slice(rows.indexOf(row), lastOf(rows, rows.indexOf(row)) + 1);
  const siblingsOf = row => {
    const holder = row.element.parentElement;
    return [...holder.children].map(rowOf);
  };

  function insertAfter(row, ...added) {
    const at = row ? lastOf(rows, rows.indexOf(row)) + 1 : 0;
    rows.splice(at, 0, ...added);
  }

  function takeOut(row) {
    const at = rows.indexOf(row);
    return rows.splice(at, lastOf(rows, at) - at + 1);
  }

  function markTouched(row) {
    for (let parent = parentOf(rows, rows.indexOf(row)); parent; parent = parentOf(rows, rows.indexOf(parent))) {
      parent.isTouched = true;
    }
  }

  function removeRows(list) {
    const shown = shownRows();
    const first = shown.indexOf(list[0]);
    list.filter(row => rows.includes(row)).forEach(row => {
      markTouched(row);
      takeOut(row);
    });
    if (list.includes(active)) {
      active = null;
    }
    arrange();
    const left = shownRows();
    return left[Math.min(Math.max(first - 1, 0), left.length - 1)];
  }

  // A text block becomes another kind; its words stay.
  function turn(row, fields) {
    const words = row.kind === "code" ? row.value : row.value.trim();
    const isFromToggle = isToggle(row);
    if (isFromToggle && fields.kind === "open") {
      setFields(row, { level: fields.level });
      redraw(row);
      return row;
    }
    if (isFromToggle) {
      rows.splice(closingAt(rows, rows.indexOf(row)), 1);
    }
    const keep = row.kind === "item" && fields.kind === "item" ? { indent: row.indent } : { indent: fields.indent ?? "" };
    const next = newRow({ ...fields, ...(fields.kind === "item" || fields.kind === "paragraph" ? keep : {}) },
      fields.kind === "heading" || fields.kind === "open" ? words.replace(/\\?\n\s*/g, " ") : words);
    next.attributes = fields.kind === "code" ? {} : { ...(row.attributes?.color ? { color: row.attributes.color } : {}) };
    const at = rows.indexOf(row);
    rows.splice(at, 1, ...(fields.kind === "open" ? [next, newRow({ kind: "close" })] : fields.kind === "divider"
      ? [next, newRow({ kind: "paragraph" })] : [next]));
    if (fields.kind === "open") {
      next.isOpened = true;
    }
    if (active === row) {
      active = null;
    }
    arrange();
    return fields.kind === "divider" ? rows[at + 1] : next;
  }

  function shiftIndent(row, direction) {
    const group = groupOf(row);
    if (direction > 0) {
      const siblings = siblingsOf(row);
      const previous = siblings.slice(0, siblings.indexOf(row)).reverse().find(entry => indentOf(entry) <= indentOf(row));
      if (row.kind === "item" && previous?.kind === "item") {
        const step = " ".repeat(row.indent.length > previous.indent.length ? 0 : previous.marker.length + (previous.gap || " ").length);
        group.filter(entry => entry.kind !== "blank").forEach(entry => setFields(entry, { indent: `${step}${entry.indent || ""}` }));
        return !!step;
      }
      const near = siblings[siblings.indexOf(row) - 1];
      if (isToggle(near)) {
        takeOut(row);
        rows.splice(closingAt(rows, rows.indexOf(near)), 0, ...group);
        near.isOpened = true;
        redraw(near);
        return true;
      }
      return false;
    }
    if (row.kind === "item" && row.indent) {
      const depth = row.indent.length;
      const siblings = siblingsOf(row);
      const parent = siblings.slice(0, siblings.indexOf(row)).reverse().find(entry => entry.kind === "item" && entry.indent.length < depth);
      const wanted = parent ? parent.indent.length : 0;
      group.filter(entry => entry.kind !== "blank").forEach(entry =>
        setFields(entry, { indent: (entry.indent || "").slice(depth - wanted) }));
      return true;
    }
    const parent = parentOf(rows, rows.indexOf(row));
    if (isToggle(parent)) {
      const moved = takeOut(row);
      moved.forEach(entry => {
        entry.isNew = true;
      });
      insertAfter(parent, ...moved);
      return true;
    }
    return false;
  }

  function indent(list, direction) {
    remember();
    const place = placeNow();
    const row = active;
    if (list.map(entry => shiftIndent(entry, direction)).some(Boolean)) {
      list.forEach(entry => groupOf(entry).forEach(redraw));
      arrange();
      changed();
    }
    if (row?.words) {
      focusRow(row, place.start, place.end);
    }
  }

  // ---------------- the caret ----------------
  function focusRow(row, start = 0, end = start, { isOutside = false, isQuiet = false } = {}) {
    if (!row.element) {
      layout();
    }
    if (!row.words || !canEdit()) {
      editor.onSelect([row]);
      return;
    }
    editor.onSelect([]);
    setCaret(row.words, Math.min(start, lengthOfRow(row)), Math.min(end, lengthOfRow(row)), { isOutside });
    active = row;
    if (!isQuiet) {
      row.words.scrollIntoView({ block: "nearest" });
    }
  }

  const runsOf = row => (row.kind === "code" ? [{ text: codeText(row), marks: {} }] : readRuns(row.words));
  const codeText = row => row.words.textContent.replace(/\n$/, "");
  const lengthOfRow = row => runsLength(runsOf(row));
  const focusEnd = row => focusRow(row, row.words ? lengthOfRow(row) : 0);

  function neighbour(row, step) {
    const visible = shownRows().filter(entry => entry.element?.offsetParent && !(entry.kind === "open" && !entry.words));
    return visible[visible.indexOf(row) + step];
  }

  function caretBox() {
    const range = getSelection().rangeCount ? getSelection().getRangeAt(0) : null;
    return range?.getClientRects()[0] || active.words.getBoundingClientRect();
  }

  function walk(event, row, step) {
    const box = row.words.getBoundingClientRect();
    const style = getComputedStyle(row.words);
    const line = Number.parseFloat(style.lineHeight) || 24;
    const caret = caretBox();
    const isEdge = step < 0 ? caret.top - box.top < line * 0.9 : box.bottom - caret.bottom < line * 0.9;
    const target = isEdge && neighbour(row, step);
    if (!target) {
      return;
    }
    event.preventDefault();
    if (!target.words) {
      focusRow(target);
      return;
    }
    target.words.scrollIntoView({ block: "nearest" });
    const area = target.words.getBoundingClientRect();
    const place = document.caretPositionFromPoint?.(caret.left, step < 0 ? area.bottom - line / 2 : area.top + line / 2);
    const isInside = place && target.words.contains(place.offsetNode);
    focusRow(target, isInside ? offsetAt(target.words, place.offsetNode, place.offset) : step < 0 ? lengthOfRow(target) : 0);
  }

  // ---------------- words of a block ----------------
  function writeWords(row, runs) {
    if (row.kind === "code") {
      setFields(row, { value: textOfRuns(runs) });
      return;
    }
    const before = row.written ?? writeRuns(valueRuns(row.value));
    const after = writeRuns(runs);
    setFields(row, { value: restoreSource(row.value, before, after) });
    row.written = after;
  }

  function setRuns(row, runs, start, end = start, place = {}) {
    writeWords(row, runs);
    fillWords(row, view);
    focusRow(row, start, end, place);
    changed();
  }

  // Puts Markdown in place of letters start..end: a link, a date, a pasted word.
  function replaceRange(row, start, end, markdown, { isOutside = true } = {}) {
    remember();
    const runs = runsOf(row);
    const added = row.kind === "code" ? [{ text: markdown, marks: {} }] : valueRuns(markdown);
    const marks = marksAt(runs, Math.max(0, start - 1), start);
    const next = [...cutRuns(runs, 0, start), ...added.map(run =>
      ({ ...run, marks: { ...(marks.link || marks.code ? {} : marks), ...run.marks } })),
      ...cutRuns(runs, end)];
    setRuns(row, next, start + runsLength(added), undefined, { isOutside });
  }

  function mark(name, value) {
    const row = active;
    const caret = row?.words && row.kind !== "code" ? readCaret(row.words) : null;
    if (!caret) {
      return;
    }
    if (caret.start === caret.end) {
      const now = { ...marksAt(runsOf(row), Math.max(0, caret.start - 1), caret.start), ...(pending || {}) };
      pending = { ...pending, [name]: value ?? !now[name] };
      return;
    }
    remember();
    setRuns(row, markRuns(runsOf(row), caret.start, caret.end, name, value), caret.start, caret.end);
  }

  // Ctrl+B without a selection: the next letters get the mark.
  function typeMarked(row, text) {
    const caret = readCaret(row.words);
    const runs = runsOf(row);
    const marks = { ...marksAt(runs, Math.max(0, caret.start - 1), caret.start), ...pending };
    pending = null;
    remember();
    const clean = Object.fromEntries(Object.entries(marks).filter(([, value]) => value));
    setRuns(row, [...cutRuns(runs, 0, caret.start), { text, marks: clean }, ...cutRuns(runs, caret.end)], caret.start + text.length,
      undefined,
      { isOutside: !Object.keys(clean).length });
  }

  function onInput(row) {
    remember(`type${row.id}`);
    isTyped = true;
    if (row.kind === "code") {
      setFields(row, { value: codeText(row) });
      clearTimeout(colourTimer);
      colourTimer = setTimeout(() => recolour(row), COLOUR_MS);
      changed();
      return;
    }
    const caret = readCaret(row.words) || { start: 0, end: 0 };
    const runs = readRuns(row.words);
    const before = textOfRuns(cutRuns(runs, 0, caret.start));
    if (tryShortcut(row, runs, before, caret)) {
      return;
    }
    writeWords(row, runs);
    row.words.classList.toggle("is-empty", !row.value.trim());
    if (CLOSING.test(before) && signatureOf(valueRuns(row.value)) !== signatureOf(runs)) {
      const left = runsLength(runs) - caret.start;
      fillWords(row, view);
      focusRow(row, Math.max(0, lengthOfRow(row) - left), undefined, { isOutside: true });
    }
    changed();
    options.onTyped(row, before, caret.start);
  }

  function tryShortcut(row, runs, before, caret) {
    const isPlainItem = row.kind === "item" && row.checked === null;
    if (row.kind !== "paragraph" && !isPlainItem) {
      return false;
    }
    for (const [rule, makeFields] of SHORTCUTS) {
      const match = before.match(rule);
      const fields = match && makeFields(match);
      if (match && (!isPlainItem || (fields.kind === "item" && fields.checked !== null))) {
        // The step back gives the typed letters, not the block before them.
        writeWords(row, runs);
        lastStep = { name: "", at: 0 };
        remember();
        writeWords(row, cutRuns(runs, caret.start));
        const next = turn(row, fields);
        focusRow(next, 0);
        changed();
        return true;
      }
    }
    return false;
  }

  function recolour(row) {
    if (row.kind !== "code" || !row.words?.isConnected) {
      return;
    }
    const caret = active === row && document.activeElement === row.words ? readCaret(row.words) : null;
    fillWords(row, view);
    if (caret) {
      setCaret(row.words, caret.start, caret.end);
    }
  }

  // Leaving a block: what was typed is read as Markdown again, so "1. слово" in the middle of a text becomes a list.
  function settle(row) {
    if (!isTyped || !rows.includes(row)) {
      return;
    }
    isTyped = false;
    if (!isText(row) || !row.value.trim()) {
      return;
    }
    const parsed = parseBlocks(rawOf(row)).filter(block => block.kind !== "blank");
    if (parsed.length === 1 && (parsed[0].kind === row.kind || row.indent)) {
      if (signatureOf(valueRuns(row.value)) !== signatureOf(readRuns(row.words)) || /https?:/.test(row.value)) {
        fillWords(row, view);
      }
      return;
    }
    const added = parsed.map(block => ({ ...makeRow(block), isNew: true }));
    rows.splice(rows.indexOf(row), 1, ...added);
    arrange();
    changed();
  }

  // ---------------- Enter, Backspace, Delete ----------------
  function leaveBlock(row, after) {
    const added = newRow({ kind: "paragraph" }, after);
    insertAfter(row, added);
    arrange();
    focusRow(added, 0);
    changed();
  }

  function breakLine(row, caret, runs) {
    if (row.kind === "heading" || isToggle(row)) {
      return;
    }
    remember();
    setRuns(row, [...cutRuns(runs, 0, caret.start), { lineBreak: LINE_BREAK, marks: {} }, ...cutRuns(runs, caret.end)], caret.start + 1);
  }

  function splitRow(row) {
    const caret = readCaret(row.words);
    const runs = runsOf(row);
    const length = runsLength(runs);
    if (row.kind === "code") {
      remember();
      const text = textOfRuns(runs);
      const lead = text.slice(0, caret.start).split("\n").pop().match(/^\s*/)[0];
      setRuns(row, [{ text: `${text.slice(0, caret.start)}\n${lead}${text.slice(caret.end)}`, marks: {} }], caret.start + 1 + lead.length);
      return;
    }
    const isEnd = caret.end === length;
    if (["quote", "callout"].includes(row.kind)) {
      const last = runs[runs.length - 1];
      if (isEnd && (!length || last?.lineBreak)) {
        remember();
        writeWords(row, runs.slice(0, -1));
        fillWords(row, view);
        leaveBlock(row, "");
        return;
      }
      breakLine(row, caret, runs);
      return;
    }
    if (row.kind === "item" && !length) {
      if (row.indent) {
        indent([row], -1);
      } else {
        remember();
        focusRow(turn(row, { kind: "paragraph" }), 0);
        changed();
      }
      return;
    }
    remember();
    const after = writeRuns(cutRuns(runs, caret.end)).replace(/^[ \t]+/, "");
    const isStart = caret.start === 0 && caret.end === 0 && length > 0;
    const sameKind = row.kind === "item" ? { kind: "item", indent: row.indent, marker: row.marker, gap: row.gap,
      checked: row.checked === null ? null : false } : { kind: "paragraph", indent: row.indent || "" };
    if (isStart && !isToggle(row)) {
      const added = newRow(sameKind);
      rows.splice(rows.indexOf(row), 0, added);
      arrange();
      focusRow(row, 0);
      changed();
      return;
    }
    if (caret.start !== length) {
      writeWords(row, cutRuns(runs, 0, caret.start));
      fillWords(row, view);
    }
    if (isToggle(row) && view.isOpen(row)) {
      const added = newRow({ kind: "paragraph" }, after);
      rows.splice(rows.indexOf(row) + 1, 0, added);
      arrange();
      focusRow(added, 0);
    } else if (isToggle(row)) {
      const added = newRow({ kind: "open", name: "toggle", level: row.level }, after);
      insertAfter(row, added, newRow({ kind: "close" }));
      arrange();
      focusRow(added, 0);
    } else {
      const added = newRow({ ...sameKind, ...(row.kind === "item" ? { marker: nextMarker(row.marker) } : {}) }, after);
      if (row.attributes?.color && row.kind !== "heading") {
        added.attributes = { color: row.attributes.color };
      }
      rows.splice(rows.indexOf(row) + 1, 0, added);
      arrange();
      focusRow(added, 0);
    }
    changed();
  }

  function joinBack(row) {
    if (row.kind === "item" && row.indent) {
      indent([row], -1);
      return;
    }
    if (row.kind !== "paragraph" || row.indent) {
      if (row.kind === "code" && row.value) {
        return;
      }
      remember();
      focusRow(turn(row, { kind: "paragraph" }), 0);
      changed();
      return;
    }
    const siblings = siblingsOf(row);
    const above = siblings[siblings.indexOf(row) - 1];
    const parent = parentOf(rows, rows.indexOf(row));
    const previous = above && neighbour(row, -1);
    if (!above) {
      if (isToggle(parent)) {
        indent([row], -1);
      } else if (!row.value.trim() && siblings.length > 1) {
        remember();
        const next = siblings[1];
        removeRows([row]);
        focusRow(next, 0);
        changed();
      }
      return;
    }
    remember();
    if (isText(previous) || isToggle(previous)) {
      const runs = runsOf(previous);
      const length = runsLength(runs);
      const joined = [...runs, ...runsOf(row)];
      removeRows([row]);
      setRuns(previous, joined, length);
      return;
    }
    if (above.kind === "divider") {
      removeRows([above]);
      focusRow(row, 0);
    } else if (!row.value.trim()) {
      removeRows([row]);
      focusEnd(previous || above);
    } else {
      focusRow(above);
      return;
    }
    changed();
  }

  function joinNext(row) {
    const next = neighbour(row, 1);
    if (!next || next.element.parentElement !== row.element.parentElement || !["paragraph", "heading", "item", "quote"]
      .includes(next.kind)) {
      return;
    }
    remember();
    const runs = runsOf(row);
    const joined = [...runs, ...(next.words ? runsOf(next) : [])];
    if (next.words) {
      removeRows([next]);
      setRuns(row, joined, runsLength(runs));
    }
  }

  // ---------------- events ----------------
  const isGridPlace = target => !!target.closest?.(".table-box, .widget-edit, .picture-tools, input, select, textarea");

  root.addEventListener("focusin", event => {
    const row = rowOf(event.target);
    if (!row || event.target !== row.words) {
      return;
    }
    if (isText(row) && !row.isChecked && !isFaithful(row.value)) {
      // Odd marks that would be written back in another way: the block is changed as text, letter for letter.
      row.words.blur();
      options.editRaw(row);
      return;
    }
    row.isChecked = true;
    active = row;
    pending = null;
    row.element.classList.add("is-active");
    options.onFocus(row);
  });
  root.addEventListener("focusout", event => {
    const row = rowOf(event.target);
    row?.element.classList.remove("is-active");
    if (row && event.target === row.words && document.hasFocus()) {
      setTimeout(() => {
        if (document.activeElement !== row.words) {
          settle(row);
        }
      });
    }
  });
  root.addEventListener("input", event => {
    const row = rowOf(event.target);
    if (row && event.target === row.words && !event.isComposing) {
      onInput(row);
    }
  });
  root.addEventListener("compositionend", event => {
    const row = rowOf(event.target);
    if (row && event.target === row.words) {
      onInput(row);
    }
  });
  const MARK_INPUTS = { formatBold: "strong", formatItalic: "em", formatUnderline: "underline", formatStrikeThrough: "strike" };
  root.addEventListener("beforeinput", event => {
    const row = rowOf(event.target);
    if (!row || event.target !== row.words || event.isComposing) {
      return;
    }
    const type = event.inputType;
    if (type === "historyUndo" || type === "historyRedo") {
      event.preventDefault();
      travel(...(type === "historyUndo" ? [undoSteps, redoSteps] : [redoSteps, undoSteps]));
    } else if (type === "insertParagraph" || (type === "insertLineBreak" && row.kind === "code")) {
      event.preventDefault();
      splitRow(row);
    } else if (type === "insertLineBreak") {
      event.preventDefault();
      breakLine(row, readCaret(row.words), runsOf(row));
    } else if (MARK_INPUTS[type]) {
      event.preventDefault();
      mark(MARK_INPUTS[type]);
    } else if (type === "insertText" && pending && event.data) {
      event.preventDefault();
      typeMarked(row, event.data);
    } else if (/^delete/.test(type)) {
      const caret = readCaret(row.words);
      const isAtEdge = caret && caret.start === caret.end && (/Backward$/.test(type) ? caret.start === 0 : /Forward$/.test(type)
        && caret.start === lengthOfRow(row));
      if (isAtEdge) {
        event.preventDefault();
        (/Backward$/.test(type) ? joinBack : joinNext)(row);
      }
    }
  });

  root.addEventListener("keydown", event => {
    const row = rowOf(event.target);
    if (event.isComposing || event.defaultPrevented || isGridPlace(event.target) || editor.keyHandlers.some(handle => handle(event, row))) {
      return;
    }
    if (!row || event.target !== row.words) {
      return;
    }
    const isCommand = event.ctrlKey || event.metaKey;
    if (event.key === "Tab") {
      event.preventDefault();
      if (row.kind === "code") {
        if (!event.shiftKey) {
          const caret = readCaret(row.words);
          replaceRange(row, caret.start, caret.end, "  ");
        }
      } else {
        indent([row], event.shiftKey ? -1 : 1);
      }
    } else if (event.key === "Enter" && isCommand) {
      event.preventDefault();
      if (row.kind === "item" && row.checked !== null) {
        view.tick(row, !row.checked);
        row.element.querySelector("input").checked = row.checked;
      } else if (isToggle(row)) {
        view.toggle(row);
      } else if (row.kind === "code") {
        remember();
        leaveBlock(row, "");
      }
    } else if (["ArrowUp", "ArrowDown"].includes(event.key) && !event.shiftKey && !event.altKey && !isCommand) {
      walk(event, row, event.key === "ArrowUp" ? -1 : 1);
    } else if (["ArrowLeft", "ArrowRight"].includes(event.key) && !event.shiftKey && !event.altKey && !isCommand) {
      const caret = readCaret(row.words);
      const isLeft = event.key === "ArrowLeft";
      const target = caret && caret.start === caret.end && caret.start === (isLeft ? 0 : lengthOfRow(row))
        && neighbour(row, isLeft ? -1 : 1);
      if (target) {
        event.preventDefault();
        (isLeft ? focusEnd : focusRow)(target);
      }
    }
  });
  root.addEventListener("click", event => {
    const link = event.target.closest("a");
    if (link && root.contains(link)) {
      options.openLink(link, event);
    }
  });

  drawFirst().then(() => options.onReady?.());
  return Object.assign(editor, {
    view, isText, isToggle, rowOf, shownRows, groupOf, siblingsOf, lengthOfRow, runsOf, neighbour, focusRow, focusEnd, redraw, arrange,
      remember,
    changed, turn, indent, insertAfter, removeRows, takeOut, markTouched, replaceRange, setRuns, mark, setText,
    undo: () => travel(undoSteps, redoSteps), redo: () => travel(redoSteps, undoSteps),
    readText: () => joinRows(rows),
    allRows: () => rows,
    activeRow: () => (active && rows.includes(active) ? active : null),
    caret: () => (active?.words ? readCaret(active.words) : null),
    parentOf: row => parentOf(rows, rows.indexOf(row)),
    // Words of the open block that are not read yet (a letter was typed a moment ago) are always in the rows: onInput reads at once.
    settle: () => active && settle(active),
    setRaw(row, text) {
      remember();
      const added = parseBlocks(text.replace(/\r\n/g, "\n")).filter(block => block.kind !== "blank")
        .map(block => ({ ...makeRow(block), isNew: true }));
      rows.splice(rows.indexOf(row), 1, ...added);
      arrange();
      changed();
      return added;
    },
    markdownOf: list => joinRows(list.map(entry => ({ ...entry }))),
    addBelow(row, ...added) {
      remember();
      insertAfter(row, ...(added.length ? added : [newRow({ kind: "paragraph" })]));
      arrange();
      changed();
    },
    addMarkdown(row, markdown) {
      const added = rowsOf(markdown);
      editor.addBelow(row, ...added);
      return added;
    },
    redrawAll() {
      rows.forEach(entry => entry.element && fillBlock(entry, view));
      layout();
    },
    redrawKinds(names) {
      rows.filter(row => row.kind === "widget" && names.includes(row.name) && row.element).forEach(redraw);
    },
    isGridRow: isGrid, writeFields, isNumbered,
  });
}
