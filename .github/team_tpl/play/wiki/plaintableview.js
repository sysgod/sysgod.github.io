// A plain table on the page: typing right in the cells, lines and columns with handles, choosing several cells, colours, joining, widths.
// What a change does to the text says plaintable.js, this module only shows and listens.
import { iconButton, button, make, openMenu, toast } from "./dom.js";
import { marksAt, markRuns, readCaret, readRuns, runsLength, setCaret, valueRuns, writeRuns } from "./inline.js";
import { COLOURS } from "./markdown.js";
import { addColumnAt, addRowAt, cellsOf, clearCells, colourOf, divideCells, mayMove, mergeCells, moveColumn, moveRow, ownerOf, paintCells,
  readPlain, removeColumnAt, removeRowAt, setAlign, setCell, setSettings, spansOf, toBase, wholeBox, wordsOf,
  writePlain } from "./plaintable.js";
import { renderWords } from "./render.js";

const TYPE_MS = 500;
const DRAG_START_PX = 5;
const LEAST_WIDTH = 60;
const COLOUR_NAMES = { gray: "Серый", brown: "Коричневый", orange: "Оранжевый", yellow: "Жёлтый", green: "Зелёный", blue: "Синий",
  purple: "Фиолетовый", pink: "Розовый", red: "Красный" };
const MARK_KEYS = { KeyB: "strong", KeyI: "em", KeyU: "underline", KeyE: "code" };
const HEADS = { "": "Первая строка", column: "Первый столбец", both: "Первая строка и первый столбец", none: "Без заголовков" };

// In the file a cell is one line: "<br>" is a new line in it and "\|" a bar.
const fromFile = cell => wordsOf(cell).replace(/&nbsp;/g, "").replace(/<br\s*\/?>/gi, "\\\n").replace(/\\\|/g, "|");
const toFile = words => words.replace(/(?: {2}|\\)?\n/g, "<br>").replace(/\|/g, "\\|").trim();
const colourClass = colour => (colour ? (colour.endsWith("_bg") ? `back-${colour.slice(0, -3)}` : `ink-${colour}`) : "");

// options: { raw, canEdit, context, onChange(raw), toBase(raw) or null, undo(isRedo) }
export function createPlainTable(options) {
  let table = readPlain(options.raw);
  let picked = null;      // { top, bottom, left, right }: chosen cells
  let active = null;      // { row, column }: the cell with the caret or under the pointer
  let typeTimer = 0;
  let isDrawing = false;  // a redraw takes the caret out of its cell: that is not the end of typing
  const { canEdit } = options;
  const scroll = make("div", { class: "table-scroll" });
  const box = make("div", { class: "table-box plain-box", tabindex: "-1" }, scroll);
  const cellAt = (row, column) => box.querySelector(`[data-at="${row}:${column}"]`);
  const placeOf = element => {
    const cell = element?.closest?.("[data-at]");
    const [row, column] = (cell && box.contains(cell) ? cell.dataset.at : "").split(":").map(Number);
    return cell && box.contains(cell) ? { row, column } : null;
  };

  // ---------------- writing ----------------
  function keepWords(cell) {
    clearTimeout(typeTimer);
    const { row, column } = placeOf(cell);
    const words = toFile(writeRuns(readRuns(cell.firstChild)));
    if (words !== toFile(writeRuns(valueRuns(fromFile(table.rows[row][column]))))) {
      table = setCell(table, row, column, words);
      options.onChange(writePlain(table));
    }
  }

  // Letters typed a moment ago are in the table before a tool changes it.
  function flush() {
    const words = document.activeElement;
    if (words?.matches(".cell-words") && box.contains(words)) {
      keepWords(words.parentElement);
    }
  }

  function apply(next, focus = null) {
    if (next === table) {
      return;
    }
    clearTimeout(typeTimer);
    table = next;
    options.onChange(writePlain(table));
    draw();
    if (focus) {
      edit(focus.row, focus.column);
    }
  }

  function edit(row, column, isAtEnd = true) {
    const owner = ownerOf(table, Math.min(row, table.rows.length - 1), Math.min(column, table.align.length - 1));
    const words = cellAt(owner.row, owner.column)?.firstChild;
    if (words && canEdit) {
      pick(null);
      setCaret(words, isAtEnd ? runsLength(readRuns(words)) : 0);
      words.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  // ---------------- drawing ----------------
  function drawCell(cell, row, column, span) {
    const { head = "" } = table.settings;
    const isHead = (row === 0 && ["", "both"].includes(head)) || (column === 0 && ["column", "both"].includes(head));
    const words = make("div", { class: "cell-words" });
    if (canEdit) {
      words.contentEditable = "true";
    }
    words.replaceChildren(...renderWords(fromFile(cell), options.context));
    const align = table.align[column] ? ` at-${table.align[column]}` : "";
    return make(isHead ? "th" : "td", { data: { at: `${row}:${column}` }, rowspan: span.rows > 1
      ? span.rows : null, colspan: span.columns > 1 ? span.columns : null,
      class: `${colourClass(colourOf(cell))}${align}`, scope: isHead ? (row === 0 ? "col" : "row") : null }, words,
    canEdit && row === 0 ? make("i", { class: "col-edge", title: "Ширина столбца", data: { edge: column + span.columns - 1 } }) : null);
  }

  function draw() {
    const spans = spansOf(table);
    const widths = table.settings.widths ? String(table.settings.widths).split(",").map(Number) : null;
    const isWide = Number(table.settings.width) === 100;
    const total = widths?.reduce((sum, width) => sum + width, 0) || 1;
    const columns = make("colgroup", {}, table.align.map((_, index) => {
      const column = make("col");
      if (widths?.[index]) {
        column.style.width = isWide ? `${widths[index] / total * 100}%` : `${widths[index]}px`;
      }
      return column;
    }));
    const body = make("tbody", {}, table.rows.map((cells, row) => make("tr", {}, cells.map((cell, column) => {
      const span = spans.get(`${row}:${column}`);
      return span ? drawCell(cell, row, column, span) : null;
    }))));
    const element = make("table", { class: `${widths ? "has-widths" : ""} ${isWide ? "is-wide" : ""}` }, columns, body);
    if (widths && !isWide) {
      element.style.width = `${total}px`;
    }
    isDrawing = true;
    scroll.replaceChildren(element);
    isDrawing = false;
    showPicked();
    placeHandles();
  }

  // ---------------- chosen cells ----------------
  function showPicked() {
    box.querySelectorAll(".is-picked").forEach(cell => cell.classList.remove("is-picked"));
    if (picked) {
      cellsOf(picked).forEach(({ row, column }) => cellAt(row, column)?.classList.add("is-picked"));
    }
  }
  function pick(next) {
    picked = next && wholeBox(table, { top: Math.min(next.top, next.bottom), bottom: Math.max(next.top, next.bottom),
      left: Math.min(next.left, next.right), right: Math.max(next.left, next.right) });
    showPicked();
    if (picked) {
      getSelection().removeAllRanges();
      box.focus({ preventScroll: true });
    }
  }
  const chosenBox = () => picked
    || (active ? wholeBox(table, { top: active.row, bottom: active.row, left: active.column, right: active.column }) : null);
  const between = (from, to) => ({ top: from.row, bottom: to.row, left: from.column, right: to.column });

  // ---------------- menus ----------------
  const colourMenu = (anchor, cells) => openMenu(anchor, [["", "Обычный"], ...COLOURS.map(name => [name, COLOUR_NAMES[name]]),
    ...COLOURS.map(name => [`${name}_bg`, `${COLOUR_NAMES[name]} фон`])].map(([value, label]) => ({ label, swatch: value,
      run: () => apply(paintCells(table, cells, value)) })), { label: "Цвет", className: "colours" });

  function lineMenu(kind, at, anchor) {
    const isRow = kind === "row";
    const count = isRow ? table.rows.length : table.align.length;
    const cells = cellsOf(isRow ? { top: at, bottom: at, left: 0, right: table.align.length - 1 } : { top: 0, bottom: table.rows.length - 1,
      left: at, right: at });
    const add = place => apply(isRow ? addRowAt(table, place) : addColumnAt(table, place), isRow
      ? { row: place, column: 0 } : { row: 0, column: place });
    openMenu(anchor, [
      { label: isRow ? "Строка выше" : "Столбец слева", icon: "plus", role: "add-before", run: () => add(at) },
      { label: isRow ? "Строка ниже" : "Столбец справа", icon: "plus", role: "add-after", run: () => add(at + 1) },
      at > 0 ? { label: isRow ? "Передвинуть выше" : "Передвинуть влево", icon: isRow
      ? "up" : "move", role: "step-before", run: () => shift(kind, at, at - 1) } : null,
      at < count - 1 ? { label: isRow ? "Передвинуть ниже" : "Передвинуть вправо", icon: isRow
      ? "down" : "move", role: "step-after", run: () => shift(kind, at, at + 1) } : null,
      { label: "Цвет…", icon: "colour", role: "line-colour", run: () => colourMenu(anchor, cells) },
      isRow ? null : { label: "Выровнять…", icon: "text", role: "line-align",
      run: () => openMenu(anchor, Object.entries({ "": "Обычно", left: "Слева", center: "По середине", right: "Справа" })
        .map(([value, label]) => ({ label, isActive: table.align[at] === value, run: () => apply(setAlign(table, at, value)) })),
        { label: "Выровнять" }) },
      { label: "Очистить", icon: "clear", role: "line-clear", run: () => apply(clearCells(table, cells)) },
      count > 1 ? { label: isRow ? "Удалить строку" : "Удалить столбец", icon: "trash", danger: true, role: "line-delete",
        run: () => apply(isRow ? removeRowAt(table, at) : removeColumnAt(table, at)) } : null,
    ], { label: isRow ? "Строка" : "Столбец" });
  }

  function cellMenu(anchor) {
    const area = chosenBox();
    if (!area) {
      return;
    }
    const cells = cellsOf(area);
    const isMany = area.top !== area.bottom || area.left !== area.right;
    const hasJoined = cells.some(({ row, column }) => { const owner = ownerOf(table, row, column);
    return owner.row !== row || owner.column !== column; });
    openMenu(anchor, [
      { label: "Цвет ячеек…", icon: "colour", role: "cells-colour", run: () => colourMenu(anchor, cells) },
      isMany && !(hasJoined && isOneCell(area)) ? { label: "Объединить", icon: "table", role: "cells-join",
      run: () => apply(mergeCells(table, area)) } : null,
      hasJoined ? { label: "Разъединить", icon: "columns", role: "cells-divide", run: () => apply(divideCells(table, area)) } : null,
      { label: "Очистить", icon: "clear", role: "cells-clear", run: () => apply(clearCells(table, cells)) },
    ], { label: "Ячейки" });
  }
  const isOneCell = area => { const span = spansOf(table).get(`${area.top}:${area.left}`);
  return span?.rows === area.bottom - area.top + 1 && span?.columns === area.right - area.left + 1; };

  function tableMenu(anchor) {
    const { head = "", width, widths } = table.settings;
    openMenu(anchor, [
      ...Object.entries(
      HEADS).map(([value, label]) => ({ label: value === "none" ? label : `Заголовок: ${label.toLowerCase()}`, isActive: head === value,
        role: `head-${value || "row"}`, run: () => apply(setSettings(table, { head: value })) })),
      { label: "По ширине страницы", icon: "columns", isActive: Number(width) === 100, role: "table-fit",
      run: () => apply(setSettings(table, { width: Number(width) === 100 ? "" : "100" })) },
      widths ? { label: "Ширина столбцов по словам", icon: "undo", role: "table-even",
      run: () => apply(setSettings(table, { widths: "" })) } : null,
      options.toBase ? { label: "Сделать таблицей с видами", icon: "board", role: "to-base",
      run: () => options.toBase(toBase(table)) } : null,
    ], { label: "Таблица" });
  }

  function shift(kind, from, to) {
    if (!mayMove(table, kind, from, to)) {
      toast("Здесь объединённые ячейки: сначала разъедините их");
      return;
    }
    apply((kind === "row" ? moveRow : moveColumn)(table, from, to));
  }

  // ---------------- handles ----------------
  const rowGrip = iconButton("move", "Строка: меню, перенести", () => {}, { class: "line-grip is-row", data: { role: "row-grip" } });
  const columnGrip = iconButton("move", "Столбец: меню, перенести", () => {},
    { class: "line-grip is-column", data: { role: "column-grip" } });
  const goal = make("div", { class: "line-goal", hidden: true });
  function placeHandles() {
    const cell = active && cellAt(active.row, active.column);
    [rowGrip, columnGrip].forEach(grip => {
      grip.hidden = !cell;
    });
    if (!cell) {
      return;
    }
    const area = box.getBoundingClientRect();
    const place = cell.getBoundingClientRect();
    rowGrip.style.top = `${place.top - area.top + Math.min(place.height, 40) / 2 - 11}px`;
    columnGrip.style.left = `${Math.min(Math.max(place.left, area.left), area.right - 24) - area.left + Math.min(place.width, area.width) / 2 - 11}px`;
  }

  function dragLine(kind, start) {
    const isRow = kind === "row";
    const from = isRow ? active.row : active.column;
    const grip = start.currentTarget;
    let to = null;
    const edges = [...Array(isRow ? table.rows.length : table.align.length).keys()].map(index => {
      const cells = [...box.querySelectorAll("[data-at]")].filter(cell => Number(cell.dataset.at.split(":")[isRow ? 0 : 1]) === index);
      const area = cells.map(cell => cell.getBoundingClientRect()).sort((first, second) => (isRow
        ? first.height - second.height : first.width - second.width))[0];
      return area ? { index, start: isRow ? area.top : area.left, end: isRow ? area.bottom : area.right } : null;
    }).filter(Boolean);
    const move = event => {
      const at = isRow ? event.clientY : event.clientX;
      if (to === null && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < DRAG_START_PX) {
        return;
      }
      const near = edges.reduce((best, edge) => (Math.abs((edge.start + edge.end) / 2 - at) < Math.abs((best.start + best.end) / 2 - at)
        ? edge : best));
      to = near.index;
      const area = box.getBoundingClientRect();
      const line = to > from ? near.end : near.start;
      goal.hidden = to === from;
      goal.className = `line-goal ${isRow ? "is-row" : "is-column"}`;
      goal.style.top = isRow ? `${line - area.top - 1}px` : "0";
      goal.style.left = isRow ? "0" : `${line - area.left - 1}px`;
      document.body.classList.add("is-dragging");
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
      document.body.classList.remove("is-dragging");
      goal.hidden = true;
      if (to === null) {
        lineMenu(kind, from, grip);
      } else if (to !== from) {
        shift(kind, from, to);
      }
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
  }

  function resize(edge, start) {
    const columns = [...scroll.querySelectorAll("col")];
    const cells = spansOf(table);
    // What the browser gave every column now; a column under a joined cell shares its width.
    const sizes = columns.map((_, index) => {
      const own = [...cells].find(([place, span]) => Number(place.split(":")[1]) === index && span.columns === 1)?.[0];
      return own ? box.querySelector(`[data-at="${own}"]`).getBoundingClientRect().width : 120;
    });
    const element = scroll.firstChild;
    let next = null;
    const move = event => {
      next = sizes.map((size, index) => (index === edge ? Math.max(LEAST_WIDTH, size + event.clientX - start.clientX) : size));
      element.classList.add("has-widths");
      element.style.width = `${next.reduce((sum, size) => sum + size, 0)}px`;
      columns.forEach((column, index) => {
        column.style.width = `${next[index]}px`;
      });
      placeHandles();
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      if (next) {
        apply(setSettings(table, { widths: next.map(Math.round).join(",") }));
      }
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
  }

  // ---------------- keys ----------------
  function markWords(words, name) {
    const caret = readCaret(words);
    if (caret && caret.end > caret.start) {
      const runs = readRuns(words);
      const next = markRuns(runs, caret.start, caret.end, name, !marksAt(runs, caret.start, caret.end)[name]);
      words.replaceChildren(...renderWords(writeRuns(next), options.context));
      setCaret(words, caret.start, caret.end);
      keepWords(words.parentElement);
    }
  }

  function onCellKey(event, words) {
    const { row, column } = placeOf(words);
    const caret = readCaret(words);
    const isCommand = event.ctrlKey || event.metaKey;
    const span = spansOf(table).get(`${row}:${column}`);
    if (event.key === "Tab") {
      const all = [...box.querySelectorAll("[data-at]")];
      const next = all[all.indexOf(words.parentElement) + (event.shiftKey ? -1 : 1)];
      keepWords(words.parentElement);
      if (next) {
        const place = placeOf(next);
        edit(place.row, place.column);
      } else if (!event.shiftKey) {
        apply(addRowAt(table, table.rows.length), { row: table.rows.length, column: 0 });
      }
    } else if (event.key === "Enter" && !event.shiftKey && !isCommand) {
      keepWords(words.parentElement);
      if (row + span.rows < table.rows.length) {
        edit(row + span.rows, column);
      } else {
        apply(addRowAt(table, table.rows.length), { row: table.rows.length, column });
      }
    } else if (event.key === "Escape") {
      keepWords(words.parentElement);
      pick(between({ row, column }, { row, column }));
    } else if (isCommand && MARK_KEYS[event.code] && !event.shiftKey) {
      markWords(words, MARK_KEYS[event.code]);
    } else if (event.key === "ArrowDown" && caret && caret.start === runsLength(readRuns(words)) && row + span.rows < table.rows.length) {
      edit(row + span.rows, column);
    } else if (event.key === "ArrowUp" && caret?.end === 0 && row > 0) {
      edit(row - 1, column);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  function onPickedKey(event) {
    const isCommand = event.ctrlKey || event.metaKey;
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key];
    const hold = (value, most) => Math.min(Math.max(value, 0), most);
    if (["Delete", "Backspace"].includes(event.key)) {
      apply(clearCells(table, cellsOf(picked)));
      box.focus({ preventScroll: true });
    } else if (step && event.shiftKey) {
      pick({ ...picked, bottom: hold(picked.bottom + step[0], table.rows.length - 1),
        right: hold(picked.right + step[1], table.align.length - 1) });
    } else if (step) {
      const [row, column] = [hold(picked.top + step[0], table.rows.length - 1), hold(picked.left + step[1], table.align.length - 1)];
      active = { row, column };
      pick(between(active, active));
      placeHandles();
    } else if (event.key === "Enter") {
      edit(picked.top, picked.left);
    } else if (event.key === "Escape") {
      pick(null);
    } else if (isCommand && event.code === "KeyA") {
      pick({ top: 0, left: 0, bottom: table.rows.length - 1, right: table.align.length - 1 });
    } else if (isCommand && event.code === "KeyZ") {
      options.undo(event.shiftKey);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  // Cells from a spreadsheet go into cells, from the chosen one to the right and down; the table grows when it is too small.
  function putGrid(at, text) {
    flush();
    const lines = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map(line => line.split("\t"));
    let next = table;
    while (next.rows.length < at.row + lines.length) {
      next = addRowAt(next, next.rows.length);
    }
    while (next.align.length < at.column + Math.max(...lines.map(line => line.length))) {
      next = addColumnAt(next, next.align.length);
    }
    lines.forEach((line, row) => line.forEach((words, column) => {
      next = setCell(next, at.row + row, at.column + column, toFile(words));
    }));
    apply(next);
    pick({ top: at.row, left: at.column, bottom: at.row + lines.length - 1,
      right: at.column + Math.max(...lines.map(line => line.length)) - 1 });
  }

  // ---------------- events ----------------
  if (canEdit) {
    box.addEventListener("input", event => {
      const cell = event.target.closest(".cell-words")?.parentElement;
      if (cell) {
        clearTimeout(typeTimer);
        typeTimer = setTimeout(() => cell.isConnected && keepWords(cell), TYPE_MS);
      }
    });
    box.addEventListener("pointerdown", event => {
      if (!event.target.closest(".cell-words")?.contains(document.activeElement)) {
        flush();
      }
    }, true);
    box.addEventListener("focusin", event => {
      const place = event.target.matches(".cell-words") ? placeOf(event.target) : null;
      if (place) {
        active = place;
        if (picked) {
          picked = null;
          showPicked();
        }
        placeHandles();
      }
      box.classList.add("is-used");
    });
    box.addEventListener("focusout", event => {
      if (!isDrawing && event.target.matches(".cell-words") && event.target.isConnected) {
        keepWords(event.target.parentElement);
      }
      setTimeout(() => {
        if (!box.contains(document.activeElement) && !document.querySelector(".menu")) {
          box.classList.remove("is-used");
          pick(null);
        }
      }, 150);
    });
    box.addEventListener("keydown", event => {
      if (event.target.matches(".cell-words")) {
        onCellKey(event, event.target);
      } else if (picked && event.target === box) {
        onPickedKey(event);
      }
    });
    scroll.addEventListener("pointerover", event => {
      const place = event.pointerType === "touch" || document.body.classList.contains("is-dragging") ? null : placeOf(event.target);
      if (place) {
        active = place;
        placeHandles();
      }
    });
    scroll.addEventListener("scroll", placeHandles, { passive: true });
    scroll.addEventListener("pointerdown", start => {
      if (start.target.matches(".col-edge")) {
        start.preventDefault();
        resize(Number(start.target.dataset.edge), start);
        return;
      }
      const from = placeOf(start.target);
      if (!from || start.button || start.pointerType === "touch") {
        return;
      }
      if (start.shiftKey && (picked || active)) {
        start.preventDefault();
        pick(between(picked ? { row: picked.top, column: picked.left } : active, from));
        return;
      }
      const move = event => {
        const to = placeOf(document.elementFromPoint(event.clientX, event.clientY));
        if (to && (picked || to.row !== from.row || to.column !== from.column)) {
          event.preventDefault();
          pick(between(from, to));
        }
      };
      const stop = () => {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", stop);
      };
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", stop);
    });
    // The right button would put the caret into a cell, and the chosen cells would be let go before the menu opens.
    scroll.addEventListener("mousedown", event => {
      if (event.button === 2 && placeOf(event.target)) {
        event.preventDefault();
      }
    });
    scroll.addEventListener("contextmenu", event => {
      const place = placeOf(event.target);
      if (!place || event.shiftKey || event.pointerType === "touch") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (!picked || place.row < picked.top || place.row > picked.bottom || place.column < picked.left || place.column > picked.right) {
        active = place;
        pick(between(place, place));
      }
      const point = { left: event.clientX, right: event.clientX, top: event.clientY, bottom: event.clientY, width: 0, height: 0 };
      cellMenu({ getBoundingClientRect: () => point, focus: () => box.focus() });
    });
    box.addEventListener("copy", event => {
      if (!picked) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const lines = table.rows.slice(picked.top, picked.bottom + 1).map(row => row.slice(picked.left, picked.right + 1));
      event.clipboardData.setData("text/plain", lines.map(line => line.map(cell => cellAtWords(cell)).join("\t")).join("\n"));
    });
    box.addEventListener("paste", event => {
      const text = event.clipboardData.getData("text/plain");
      const place = picked ? { row: picked.top, column: picked.left } : placeOf(event.target);
      if (!place) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (picked || text.includes("\t")) {
        putGrid(place, text);
      } else {
        document.execCommand("insertText", false, text.replace(/\s*\n\s*/g, " "));
      }
    });
    rowGrip.addEventListener("pointerdown", event => {
      event.preventDefault();
      dragLine("row", event);
    });
    columnGrip.addEventListener("pointerdown", event => {
      event.preventDefault();
      dragLine("column", event);
    });
    const onTool = run => event => {
      event.preventDefault();
      run(event.currentTarget);
    };
    const keep = event => event.preventDefault();   // the caret stays in its cell while a tool is pressed
    const tool = (label, role, run) => button(label, onTool(run), { class: "quiet small", onpointerdown: keep, data: { role } });
    box.append(rowGrip, columnGrip, goal,
      iconButton("more", "Настройки таблицы", event => tableMenu(event.currentTarget),
      { class: "plain-more", data: { role: "table-menu" } }),
      iconButton("plus", "Добавить столбец", () => apply(addColumnAt(table, table.align.length), { row: 0, column: table.align.length }),
      { class: "plain-add is-column", data: { role: "add-column" } }),
      iconButton("plus", "Добавить строку", () => apply(addRowAt(table, table.rows.length), { row: table.rows.length, column: 0 }),
      { class: "plain-add is-row", data: { role: "add-row" } }),
      make("div", { class: "plain-tools" }, tool("Строка", "tool-row", anchor => active && lineMenu("row", active.row, anchor)),
        tool("Столбец", "tool-column", anchor => active && lineMenu("column", active.column, anchor)),
        tool("Ячейка", "tool-cell", cellMenu), tool("Таблица", "tool-table", tableMenu)));
  }
  const cellAtWords = cell => (["<<", "^^"].includes(cell) ? "" : fromFile(cell).replace(/\\\n/g, " ").replace(/\t/g, " "));
  draw();
  return box;
}
