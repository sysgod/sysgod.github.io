// The block editor. A document is a list of blocks; only a block that was really changed is written anew, all other bytes stay as they
// were.
import { button, iconButton, make, openMenu, placeNear, toast } from "./dom.js";
import { bare, parseBlocks, splitLines } from "./markdown.js";
import { quoteText, renderBlock } from "./render.js";
import { createTable } from "./tableview.js";
import { newTable } from "./table.js";

const HISTORY_LIMIT = 60;
const DRAG_START_PX = 6;
const TONES = { note: "Заметка", tip: "Совет", important: "Важно", warning: "Осторожно", caution: "Опасно" };
const RAW_KINDS = ["frontmatter", "comment"];
const GRID_KINDS = ["table", "database"];
const TEXT_KINDS = ["paragraph", "heading", "item", "quote", "callout"];
// What a new block or a change of kind means. words: what may be typed after "/".
const BLOCK_MENU = [
  { id: "text", label: "Текст", words: "текст абзац text paragraph", fields: { kind: "paragraph" } },
  { id: "h1", label: "Заголовок 1", words: "заголовок heading h1", fields: { kind: "heading", level: 1 } },
  { id: "h2", label: "Заголовок 2", words: "заголовок heading h2", fields: { kind: "heading", level: 2 } },
  { id: "h3", label: "Заголовок 3", words: "заголовок heading h3", fields: { kind: "heading", level: 3 } },
  { id: "list", label: "Список", words: "список list bullet", fields: { kind: "item", indent: "", marker: "-", checked: null } },
  { id: "number", label: "Нумерованный список", words: "нумерованный список number",
    fields: { kind: "item", indent: "", marker: "1.", checked: null } },
  { id: "check", label: "Чекбокс", words: "чекбокс задача галочка todo checkbox",
    fields: { kind: "item", indent: "", marker: "-", checked: false } },
  { id: "quote", label: "Цитата", words: "цитата quote", fields: { kind: "quote" } },
  { id: "callout", label: "Выноска", words: "выноска важно заметка callout note", fields: { kind: "callout", tone: "note" } },
  { id: "code", label: "Код", words: "код code", fields: { kind: "code", fence: "```", info: "" } },
  { id: "grid", label: "Простая таблица", words: "таблица table", grid: "| Колонка 1 | Колонка 2 |\n|---|---|\n| | |\n" },
  { id: "base", label: "Таблица с видами", words: "таблица база доска календарь галерея database board", grid: newTable("Таблица") },
  { id: "divider", label: "Разделитель", words: "разделитель линия divider", fields: { kind: "divider" } },
  { id: "page", label: "Ссылка на страницу", words: "ссылка страница link page", insert: "page" },
  { id: "item", label: "Запись трекера", words: "трекер задача баг запись tracker item bug", insert: "item" },
  { id: "image", label: "Картинка", words: "картинка изображение image picture", insert: "image" },
];
const SHORTCUTS = [
  [/^(#{1,6}) $/, match => ({ kind: "heading", level: match[1].length })],
  [/^(?:[-*] )?\[([ xх]?)\] $/i, match => ({ kind: "item", indent: "", marker: "-", checked: /[xх]/i.test(match[1]) })],
  [/^[-*] $/, () => ({ kind: "item", indent: "", marker: "-", checked: null })],
  [/^(\d+[.)]) $/, match => ({ kind: "item", indent: "", marker: match[1], checked: null })],
  [/^> $/, () => ({ kind: "quote" })],
  [/^```$/, () => ({ kind: "code", fence: "```", info: "" })],
];
let rowNumber = 0;

const withoutEnding = raw => raw.replace(/\r?\n$/, "");
const plainEndings = text => text.replace(/\r\n/g, "\n");
const nextMarker = marker => (/^\d/.test(marker) ? `${Number.parseInt(marker, 10) + 1}${marker.replace(/^\d+/, "")}` : marker);

function readFields(block) {
  const raw = plainEndings(block.raw);
  const body = withoutEnding(raw);
  switch (block.kind) {
    case "heading": return { lead: raw.startsWith("\uFEFF") ? "\uFEFF" : "", level: block.level, value: block.text };
    case "item": return { value: body.slice(Math.min(block.prefix.length, body.length)), indent: block.prefix.match(/^\s*/)[0],
      marker: block.marker,
      gap: block.prefix.match(/^\s*\S+(\s*)/)[1] || " ", checked: block.checked };
    case "quote": return { value: quoteText(body) };
    case "callout": return { tone: block.tone, value: quoteText(body).split("\n").slice(1).join("\n") };
    case "code": {
      const lines = body.split("\n");
      if (block.indented) {
        return { isIndented: true, info: "", value: lines.map(line => line.replace(/^( {4}|\t)/, "")).join("\n") };
      }
      const [, fence, info] = lines[0].match(/^(\s*[`~]{3,})(.*)$/);
      return { fence, info: info.trim(), value: lines.slice(1, block.closed ? -1 : undefined).join("\n") };
    }
    default: return { value: body };
  }
}

function writeFields(row) {
  const lines = row.value.split("\n");
  switch (row.kind) {
    case "heading": return `${row.lead || ""}${"#".repeat(row.level)} ${lines.join(" ").trim()}`;
    case "item": return `${row.indent}${row.marker}${row.gap || " "}${row.checked === null ? "" : `[${row.checked ? "x" : " "}] `}${row.value}`;
    case "quote": return lines.map(line => `> ${line}`.trimEnd()).join("\n");
    case "callout": return [`> [!${row.tone.toUpperCase()}]`, ...lines.map(line => `> ${line}`.trimEnd())].join("\n");
    case "code": {
      if (row.isIndented) {
        return lines.map(line => `    ${line}`).join("\n");
      }
      const longest = Math.max(0, ...[...row.value.matchAll(/^\s*(`{3,}|~{3,})/gm)].map(match => match[1].length));
      const mark = row.fence.trim();
      const fence = longest >= mark.length ? row.fence.replace(mark, mark[0].repeat(longest + 1)) : row.fence;
      return `${fence}${row.info}\n${row.value}\n${fence}`;
    }
    case "divider": return "---";
    default: return row.value;
  }
}

function makeRow(block) {
  return { id: ++rowNumber, block, kind: block.kind, raw: block.raw, isChanged: false, isNew: false, next: null,
    ...(block.kind === "blank" ? {} : readFields(block)) };
}

export function readRows(text) {
  const rows = parseBlocks(text).map(makeRow);
  rows.forEach((row, index) => {
    row.next = rows[index + 1] || null;
  });
  return rows;
}

const rawOf = row => (row.isChanged ? `${writeFields(row)}${/\n$/.test(row.raw) || row.isNew ? "\n" : ""}` : row.raw);
const isEmptyNew = row => row.isNew && row.kind === "paragraph" && !row.value.trim();

// Rows that stood side by side in the file are joined as they were. New neighbours get an empty line between them, list items do not need
// one.
export function joinRows(rows) {
  let text = "";
  let before = null;
  for (const row of rows.filter(entry => !isEmptyNew(entry))) {
    const isAsBefore = before && before.next === row && !before.isNew && !row.isNew;
    if (row.kind === "blank" && (!before || before.kind === "blank") && !isAsBefore && text) {
      continue;
    }
    if (before && !isAsBefore) {
      text += text.endsWith("\n") ? "" : "\n";
      const isList = before.kind === "item" && row.kind === "item";
      text += before.kind === "blank" || row.kind === "blank" || isList ? "" : "\n";
    }
    text += rawOf(row);
    before = row;
  }
  return text;
}

// options: { text, path, context, canUndo, onChange(), pickPage() -> {path, title} | null, saveImage(file) -> markdown }
export function createEditor(options) {
  let rows = readRows(options.text);
  let active = null;          // { row, input }
  let current = null;         // the row the toolbar works on
  let slash = null;
  const undoTexts = [];
  const list = make("div", { class: "editor-rows" });
  const context = { ...options.context, onTick: null, onCopy: null, headingTools: null };
  const shownRows = () => rows.filter(row => row.kind !== "blank");
  const changed = () => options.onChange();

  function remember() {
    undoTexts.push({ text: joinRows(rows), at: shownRows().indexOf(current) });
    if (undoTexts.length > HISTORY_LIMIT) {
      undoTexts.shift();
    }
  }

  function undo() {
    const last = undoTexts.pop();
    if (!last) {
      toast("Отменять больше нечего");
      return;
    }
    active = null;
    rows = readRows(last.text);
    current = shownRows()[last.at] || null;
    drawAll();
    changed();
  }

  // ---------------- drawing ----------------
  function drawContent(row) {
    if (GRID_KINDS.includes(row.kind)) {
      return createTable({ raw: row.raw }, { path: options.path, key: `editor${row.id}`, context, canEdit: true, onChange: next => {
        remember();
        row.raw = next;
        row.block = { ...row.block, raw: next };
        changed();
      } });
    }
    const [parsed] = row.isChanged ? parseBlocks(rawOf(row)) : [row.block];
    const block = parsed && (parsed.kind === row.kind || !row.isChanged) ? parsed : { kind: "paragraph", raw: rawOf(row), indent: 0 };
    const isEmpty = TEXT_KINDS.includes(row.kind) && !row.value.trim();
    const content = renderBlock(block, context) || make("p", {});
    if (isEmpty) {
      (content.querySelector(".item-text") || content).append(make("span",
        { class: "soft", text: row.kind === "heading" ? "Заголовок" : "Пустой блок" }));
    }
    return content;
  }

  function drawRow(row) {
    const handle = iconButton("move", "Меню блока, можно тащить", () => openRowMenu(row, handle), { class: "handle", tabindex: "-1" });
    const place = make("div", { class: "row-content" }, drawContent(row));
    const element = make("div", { class: `editor-row kind-${row.kind}`, data: { row: row.id } }, handle, place);
    element.classList.toggle("is-current", row === current);
    makeDraggable(handle, row);
    place.addEventListener("click", event => {
      if (GRID_KINDS.includes(row.kind) || active?.row === row) {
        current = row;
        return;
      }
      event.preventDefault();
      if (row.kind === "item" && event.target.matches("input[type=checkbox]")) {
        remember();
        changeRow(row, { checked: !row.checked });
        drawAgain(row);
        return;
      }
      startEdit(row, row.value === undefined ? 0 : row.value.length);
    });
    place.addEventListener("focusout", event => {
      if (active?.row === row && !place.contains(event.relatedTarget) && place.contains(active.input)) {
        stopEdit();
      }
    });
    row.element = element;
    return element;
  }

  // Only the inside is drawn anew: a press on the handle ends the typing first, and the handle must still be there for its click.
  function drawAgain(row) {
    row.element.className = `editor-row kind-${row.kind}${row === current ? " is-current" : ""}`;
    row.element.querySelector(".row-content").replaceChildren(drawContent(row));
  }

  function drawAll() {
    if (!shownRows().length) {
      rows.push(newRow({ kind: "paragraph" }));
    }
    list.replaceChildren(...shownRows().map(drawRow));
  }

  function setCurrent(row) {
    current?.element?.classList.remove("is-current");
    current = row;
    row?.element?.classList.add("is-current");
  }

  // ---------------- changing rows ----------------
  function newRow(fields, value = "") {
    return { id: ++rowNumber, block: null, raw: "", isChanged: true, isNew: true, next: null, value, ...fields };
  }

  function gridRow(raw) {
    const [block] = parseBlocks(raw);
    return { ...makeRow(block), isNew: true };
  }

  function changeRow(row, fields) {
    Object.assign(row, fields, { isChanged: true });
    if (fields.kind) {
      row.isNew = true;
    }
    changed();
  }

  function insertAfter(row, ...added) {
    const at = row ? rows.indexOf(row) + 1 : rows.length;
    rows.splice(at, 0, ...added);
    const nodes = added.map(drawRow);
    if (row) {
      row.element.after(...nodes);
    } else {
      list.append(...nodes);
    }
    changed();
  }

  function removeRow(row) {
    const shown = shownRows();
    const near = shown[shown.indexOf(row) - 1] || shown[shown.indexOf(row) + 1] || null;
    if (active?.row === row) {
      active = null;
    }
    rows.splice(rows.indexOf(row), 1);
    row.element.remove();
    setCurrent(near);
    if (!near) {
      drawAll();
    }
    changed();
    return near;
  }

  // The rows between two shown rows (empty lines) stay where they are, only the shown row travels.
  function moveRow(row, target, isAfter) {
    if (row === target) {
      return;
    }
    remember();
    rows.splice(rows.indexOf(row), 1);
    rows.splice(rows.indexOf(target) + (isAfter ? 1 : 0), 0, row);
    target.element[isAfter ? "after" : "before"](row.element);
    changed();
  }

  function step(row, direction) {
    const shown = shownRows();
    const target = shown[shown.indexOf(row) + direction];
    if (target) {
      stopEdit();
      moveRow(row, target, direction > 0);
      row.element.scrollIntoView({ block: "nearest" });
    }
  }

  function indentRow(row, direction) {
    if (row?.kind !== "item") {
      return;
    }
    remember();
    changeRow(row, { indent: direction > 0 ? `${row.indent}  ` : row.indent.replace(/( {2}|\t| )$/, "") });
    redrawKeepingFocus(row);
  }

  function redrawKeepingFocus(row) {
    const caret = active?.row === row ? active.input.selectionStart : null;
    active = active?.row === row ? null : active;
    drawAgain(row);
    if (caret !== null) {
      startEdit(row, caret);
    }
  }

  // ---------------- typing in a row ----------------
  function fitHeight(input) {
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }

  function startEdit(row, caret = 0, caretEnd = caret) {
    if (row.kind === "divider") {
      stopEdit();
      setCurrent(row);
      return;
    }
    if (GRID_KINDS.includes(row.kind)) {
      stopEdit();
      setCurrent(row);
      row.element.scrollIntoView({ block: "nearest" });
      return;
    }
    stopEdit();
    setCurrent(row);
    const input = make("textarea", { rows: 1, class: `row-input as-${row.kind} ${row.kind === "heading" ? `level-${row.level}` : ""}`,
      "aria-label": "Текст блока", spellcheck: "true",
      placeholder: row.kind === "paragraph" ? "Пишите или нажмите / для меню" : "" });
    input.value = row.value;
    const parts = [input];
    if (row.kind === "item") {
      const mark = row.checked === null ? make("span", { class: /\d/.test(row.marker) ? "number" : "bullet",
        text: /\d/.test(row.marker) ? row.marker : "" })
        : make("label", { class: "tick" }, make("input", { type: "checkbox", checked: row.checked,
          onchange: event => changeRow(row, { checked: event.target.checked }) }));
      const holder = make("div", { class: "item" }, mark, input);
      holder.style.marginInlineStart = `${Math.min(row.indent.length, 24) * 0.75}em`;
      parts.splice(0, 1, holder);
    } else if (row.kind === "code" && !row.isIndented) {
      parts.unshift(make("input", { class: "language", value: row.info, placeholder: "язык", "aria-label": "Язык кода",
        oninput: event => changeRow(row, { info: event.target.value.trim() }) }));
    } else if (row.kind === "callout") {
      const tone = make("select", { "aria-label": "Вид выноски", onchange: event => changeRow(row, { tone: event.target.value }) },
        Object.entries(TONES).map(([value, label]) => make("option", { value, text: label })));
      tone.value = Object.hasOwn(TONES, row.tone) ? row.tone : "note";
      parts.unshift(tone);
    }
    const place = row.element.querySelector(".row-content");
    place.replaceChildren(...parts);
    active = { row, input, isTyped: false };
    input.addEventListener("input", () => onType(row, input));
    input.addEventListener("keydown", event => onKey(event, row, input));
    input.addEventListener("paste", event => onPaste(event, row, input));
    fitHeight(input);
    input.focus({ preventScroll: true });
    input.setSelectionRange(caret, caretEnd);
    row.element.scrollIntoView({ block: "nearest" });
  }

  // Leaving a block: what was typed is read as Markdown again, so pasted text becomes headings, lists and tables.
  function stopEdit() {
    if (!active) {
      return;
    }
    const { row, isTyped } = active;
    active = null;
    closeSlash();
    if (isTyped && TEXT_KINDS.includes(row.kind)) {
      const parsed = parseBlocks(rawOf(row));
      const visible = parsed.filter(block => block.kind !== "blank");
      const isSame = visible.length <= 1 && (!visible.length || visible[0].kind === row.kind
        || (row.kind === "paragraph" && visible[0].kind === "code" && visible[0].indented));
      if (!isSame) {
        const added = parsed.map(makeRow);
        added.forEach((entry, index) => {
          entry.next = added[index + 1] || null;
        });
        added[0].isNew = true;
        added[added.length - 1].isNew = true;
        rows.splice(rows.indexOf(row), 1, ...added);
        const nodes = added.filter(entry => entry.kind !== "blank").map(drawRow);
        row.element.replaceWith(...nodes);
        setCurrent(added.filter(entry => entry.kind !== "blank").pop());
        changed();
        return;
      }
    }
    drawAgain(row);
  }

  function onType(row, input) {
    if (!active.isTyped) {
      remember();
      active.isTyped = true;
    }
    const caret = input.selectionStart;
    const shortcut = row.kind === "paragraph" && SHORTCUTS.map(([rule, makeFields]) =>
      [input.value.slice(0, caret).match(rule), makeFields]).find(([match]) => match);
    if (shortcut) {
      changeRow(row, { ...shortcut[1](shortcut[0]), value: input.value.slice(caret) });
      redrawWithCaret(row, 0);
      return;
    }
    changeRow(row, { value: input.value });
    fitHeight(input);
    if (TEXT_KINDS.includes(row.kind) && input.value.slice(caret - 2, caret) === "[[") {
      choosePage(row, caret - 2, caret);
      return;
    }
    const typed = TEXT_KINDS.includes(row.kind) && input.value.slice(0, caret).match(/(?:^|\s)\/([\p{L}\d]*)$/u);
    if (typed) {
      openSlash(row, input, caret - typed[1].length - 1, typed[1]);
    } else {
      closeSlash();
    }
  }

  function redrawWithCaret(row, caret) {
    active = null;
    drawAgain(row);
    startEdit(row, caret);
  }

  function splitRow(row, input) {
    const before = input.value.slice(0, input.selectionStart);
    const after = input.value.slice(input.selectionEnd);
    remember();
    if (row.kind === "item" && !input.value.trim()) {
      changeRow(row, { kind: "paragraph", value: "" });
      redrawWithCaret(row, 0);
      return;
    }
    const added = row.kind === "item" ? newRow({ kind: "item", indent: row.indent, marker: nextMarker(row.marker),
      checked: row.checked === null ? null : false }, after)
      : newRow({ kind: "paragraph" }, after);
    if (before !== row.value) {
      changeRow(row, { value: before });
    }
    insertAfter(row, added);
    active.isTyped = false;
    startEdit(added, 0);
  }

  function joinWithPrevious(row, input) {
    if (row.kind !== "paragraph") {
      remember();
      changeRow(row, { kind: "paragraph", value: input.value });
      redrawWithCaret(row, 0);
      return;
    }
    const shown = shownRows();
    const previous = shown[shown.indexOf(row) - 1];
    if (!previous) {
      return;
    }
    if (!TEXT_KINDS.includes(previous.kind)) {
      if (!input.value) {
        remember();
        removeRow(row);
      }
      setCurrent(previous);
      return;
    }
    remember();
    const caret = previous.value.length;
    if (input.value) {
      changeRow(previous, { value: previous.value + input.value });
    }
    removeRow(row);
    redrawWithCaret(previous, caret);
  }

  function onKey(event, row, input) {
    if (event.isComposing) {
      return;
    }
    if (slash && slash.onKey(event)) {
      return;
    }
    const isText = TEXT_KINDS.includes(row.kind);
    const isAtStart = input.selectionStart === 0 && input.selectionEnd === 0;
    if ((event.ctrlKey || event.metaKey) && event.code === "KeyZ" && !event.shiftKey && !active.isTyped) {
      event.preventDefault();
      undo();
    } else if (event.key === "Enter" && !event.shiftKey && ["paragraph", "heading", "item"].includes(row.kind)) {
      event.preventDefault();
      splitRow(row, input);
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      addBelow(row);
    } else if (event.key === "Backspace" && isAtStart && isText) {
      event.preventDefault();
      joinWithPrevious(row, input);
    } else if (event.key === "Tab" && row.kind === "item") {
      event.preventDefault();
      indentRow(row, event.shiftKey ? -1 : 1);
    } else if (event.key === "Tab" && row.kind === "code" && !event.shiftKey) {
      event.preventDefault();
      input.setRangeText("  ", input.selectionStart, input.selectionEnd, "end");
      onType(row, input);
    } else if (event.key === "Escape") {
      event.preventDefault();
      stopEdit();
    } else if (event.altKey && ["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const caret = input.selectionStart;
      step(row, event.key === "ArrowUp" ? -1 : 1);
      startEdit(row, caret);
    } else if (["ArrowUp", "ArrowDown"].includes(event.key) && !event.shiftKey) {
      moveCaret(event, row, input);
    }
  }

  function moveCaret(event, row, input) {
    const isUp = event.key === "ArrowUp";
    const rest = isUp ? input.value.slice(0, input.selectionStart) : input.value.slice(input.selectionEnd);
    const target = shownRows()[shownRows().indexOf(row) + (isUp ? -1 : 1)];
    const isOneLine = input.scrollHeight < Number.parseFloat(getComputedStyle(input).lineHeight) * 1.9;
    if (target && !rest.includes("\n") && (isOneLine || !rest)) {
      event.preventDefault();
      startEdit(target, isUp ? (target.value || "").length : 0);
    }
  }

  function addBelow(row) {
    remember();
    const added = newRow({ kind: "paragraph" });
    stopEdit();
    insertAfter(row && rows.includes(row) ? row : current, added);
    startEdit(added, 0);
  }

  // ---------------- "/" menu ----------------
  function closeSlash() {
    slash?.menu.remove();
    slash = null;
  }

  function openSlash(row, input, start, typed) {
    const words = typed.toLowerCase();
    const entries = BLOCK_MENU.filter(entry => entry.words.split(" ").some(word => word.startsWith(words))
      || entry.label.toLowerCase().startsWith(words));
    closeSlash();
    if (!entries.length) {
      return;
    }
    let chosen = 0;
    const pick = entry => {
      closeSlash();
      const value = input.value.slice(0, start) + input.value.slice(input.selectionStart);
      changeRow(row, { value });
      applyEntry(row, entry, start);
    };
    const menu = make("div", { class: "menu slash", role: "listbox", "aria-label": "Вид блока" },
      entries.map(entry => make("button", { type: "button", role: "option",
      data: { block: entry.id }, onpointerdown: event => event.preventDefault(), onclick: () => pick(entry) },
        make("span", { text: entry.label }))));
    const mark = () => [...menu.children].forEach((item, index) => {
      item.classList.toggle("is-chosen", index === chosen);
      if (index === chosen) {
        item.scrollIntoView({ block: "nearest" });
      }
    });
    document.body.append(menu);
    placeNear(menu, input);
    slash = { menu, onKey: event => {
      const direction = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (direction) {
        chosen = (chosen + direction + entries.length) % entries.length;
        mark();
      } else if (event.key === "Enter" || event.key === "Tab") {
        pick(entries[chosen]);
      } else if (event.key === "Escape") {
        closeSlash();
      } else {
        return false;
      }
      event.preventDefault();
      return true;
    } };
    mark();
  }

  function applyEntry(row, entry, caret) {
    if (entry.insert === "page") {
      choosePage(row, caret, caret);
    } else if (entry.insert === "item") {
      insertText(row, caret, caret, "B-");
      toast("Допишите номер записи, например B-12");
    } else if (entry.insert === "image") {
      chooseImage(row, caret);
    } else if (entry.grid || ["divider", "code"].includes(entry.fields.kind)) {
      const added = entry.grid ? gridRow(entry.grid) : newRow(entry.fields);
      const isEmpty = TEXT_KINDS.includes(row.kind) && !row.value.trim();
      if (active) {
        active.isTyped = false;
      }
      stopEdit();
      insertAfter(row, added);
      if (isEmpty) {
        rows.splice(rows.indexOf(row), 1);
        row.element.remove();
      }
      if (entry.fields?.kind === "divider") {
        const after = newRow({ kind: "paragraph" });
        insertAfter(added, after);
        startEdit(after, 0);
      } else {
        startEdit(added, 0);
      }
    } else {
      changeRow(row, { ...entry.fields, value: row.value });
      redrawWithCaret(row, Math.min(caret, row.value.length));
    }
  }

  // ---------------- links and pictures ----------------
  function insertText(row, start, end, text) {
    const value = row.value.slice(0, start) + text + row.value.slice(end);
    changeRow(row, { value });
    redrawWithCaret(row, start + text.length);
  }

  async function choosePage(row, start, end) {
    if (active) {
      active = null;
    }
    drawAgain(row);
    const page = await options.pickPage();
    if (page) {
      context.links[page.path.toLowerCase()] = { path: page.path, title: page.title };
      insertText(row, start, end, `[[${page.path}|${page.title.replace(/[[\]|]/g, " ")}]]`);
    } else {
      startEdit(row, end);
    }
  }

  async function addImage(row, caret, file) {
    toast("Загружаю картинку…");
    try {
      insertText(row, caret, caret, await options.saveImage(file, context));
    } catch (error) {
      toast(error.message);
    }
  }

  function chooseImage(row, caret) {
    const input = make("input", { type: "file", accept: "image/png,image/jpeg,image/webp", hidden: true });
    input.addEventListener("change", () => {
      input.remove();
      if (input.files[0]) {
        addImage(row, caret, input.files[0]);
      }
    });
    document.body.append(input);
    input.click();
  }

  function onPaste(event, row, input) {
    const file = [...event.clipboardData.files].find(entry => entry.type.startsWith("image/"));
    if (file && TEXT_KINDS.includes(row.kind)) {
      event.preventDefault();
      addImage(row, input.selectionStart, file);
    }
  }

  // ---------------- handle: menu and dragging ----------------
  function openRowMenu(row, anchor) {
    stopEdit();
    setCurrent(row);
    const kinds = TEXT_KINDS.includes(row.kind) ? BLOCK_MENU.filter(entry => entry.fields
      && !["divider", "code"].includes(entry.fields.kind)) : [];
    openMenu(anchor, [
      { label: "Добавить блок ниже", icon: "plus", run: () => addBelow(row) },
      { label: "Выше", icon: "up", run: () => step(row, -1) },
      { label: "Ниже", icon: "down", run: () => step(row, 1) },
      { label: "Копия", icon: "copy", run: () => {
        remember();
        const { element, ...rest } = row;
        insertAfter(row, { ...rest, id: ++rowNumber, isNew: true, next: null });
      } },
      { label: "Удалить", icon: "trash", danger: true, role: "delete-block", run: () => {
        remember();
        removeRow(row);
        toast("Блок удалён", { label: "Вернуть", run: undo });
      } },
      ...kinds.map(entry => ({ label: entry.label, run: () => {
        remember();
        changeRow(row, { ...entry.fields, value: row.value });
        drawAgain(row);
      } })),
    ], { label: "Блок" });
  }

  function makeDraggable(handle, row) {
    handle.addEventListener("pointerdown", start => {
      let target = null;
      let isAfter = false;
      let isMoving = false;
      const clear = () => list.querySelectorAll(".drop-before, .drop-after").forEach(entry =>
        entry.classList.remove("drop-before", "drop-after"));
      const move = event => {
        if (!isMoving && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < DRAG_START_PX) {
          return;
        }
        if (!isMoving) {
          stopEdit();
          isMoving = true;
          row.element.classList.add("is-dragged");
        }
        clear();
        const over = document.elementFromPoint(list.getBoundingClientRect().left + 60, event.clientY)?.closest(".editor-row");
        target = over ? rows.find(entry => String(entry.id) === over.dataset.row) : null;
        if (target) {
          const area = over.getBoundingClientRect();
          isAfter = event.clientY > area.top + area.height / 2;
          over.classList.add(isAfter ? "drop-after" : "drop-before");
        }
      };
      const stop = () => {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", stop);
        document.removeEventListener("pointercancel", stop);
        clear();
        row.element.classList.remove("is-dragged");
        if (isMoving) {
          document.addEventListener("click", event => event.stopPropagation(), { capture: true, once: true });
          setTimeout(() => {
            if (target) {
              moveRow(row, target, isAfter);
            }
          });
        }
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", stop);
      document.addEventListener("pointercancel", stop);
    });
  }

  // ---------------- toolbar ----------------
  const keepFocus = { onpointerdown: event => event.preventDefault() };
  const withRow = work => () => {
    if (current && rows.includes(current)) {
      work(current);
    } else {
      toast("Сначала нажмите на блок");
    }
  };
  const kindButton = button("Вид", withRow(row => openRowMenu(row, kindButton)), { class: "quiet small" });
  const tools = make("div", { class: "editor-tools" },
    button("Блок", () => addBelow(current), { class: "quiet small", icon: "plus", data: { role: "add-block" }, ...keepFocus }), kindButton,
    iconButton("up", "Блок выше", withRow(row => step(row, -1)), keepFocus),
      iconButton("down", "Блок ниже", withRow(row => step(row, 1)), keepFocus),
    iconButton("chevron", "Отступ меньше", withRow(row => indentRow(row, -1)), { class: "is-back", ...keepFocus }),
    iconButton("chevron", "Отступ больше", withRow(row => indentRow(row, 1)), keepFocus),
    iconButton("undo", "Отменить", undo, { ...keepFocus, data: { role: "undo" } }));

  drawAll();
  const element = make("div", { class: "editor" }, tools, list, button("Добавить блок", () => {
    setCurrent(shownRows().pop());
    addBelow(current);
  }, { class: "quiet add-last", icon: "plus" }));
  return {
    element,
    readText: () => joinRows(rows),
    finish: stopEdit,
    focusLine(line) {
      const shown = shownRows();
      const row = shown.filter(entry => entry.block && entry.block.line <= line).pop() || shown[0];
      row.element.scrollIntoView({ block: "center" });
    },
  };
}

// Raw Markdown in one field. An untouched field gives the text back byte for byte.
export function createRawEditor({ text, onChange }) {
  const area = make("textarea", { class: "raw", "aria-label": "Текст Markdown", spellcheck: "false" });
  area.value = text;
  const shown = area.value;
  area.addEventListener("input", onChange);
  return { element: make("div", { class: "editor" }, area), readText: () => (area.value === shown ? text : area.value), finish: () => {},
    focusLine(line) {
    const at = splitLines(shown).slice(0, line - 1).map(bare).join("\n").length;
    area.setSelectionRange(at, at);
  } };
}
