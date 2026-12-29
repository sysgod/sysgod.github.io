// Whole blocks: choosing them, the handle beside a block, its menu, dragging (also several, also into columns and folding blocks).
import { iconButton, make, openMenu, toast } from "./dom.js";
import { COLOURS } from "./markdown.js";
import { BLOCK_KINDS, closingAt, indentOf, kindOf, lastOf, newRow, parentOf, rowsOf } from "./rows.js";

const DRAG_START_PX = 6;
const EDGE_PX = 70;
const SIDE_PART = 0.88;
export const COLOUR_NAMES = { gray: "Серый", brown: "Коричневый", orange: "Оранжевый", yellow: "Жёлтый", green: "Зелёный", blue: "Синий",
  purple: "Фиолетовый", pink: "Розовый", red: "Красный" };
const TURN_FROM = ["paragraph", "heading", "item", "quote", "callout", "code"];
const NO_COLUMNS = ["column", "columns"];
const BOXES = ["callout", "synced", "tab"];

// options: { holder, canEdit(), copyBlockLink(row), comment(row), moveToPage(rows), editRaw(row), askBelow(row) }
export function addBlockSelection(editor, options) {
  const { root } = editor;
  let selected = [];
  let hovered = null;
  let head = null;
  let onTouched = null;   // blocks are being chosen by touches: who hears about every change
  // A locked block stays as it is and where it is.
  const areOpen = list => {
    const isFree = !list.some(row => editor.groupOf(row).some(editor.isLocked));
    if (!isFree) {
      toast("Блок закрыт от правок. Открыть его можно в меню блока");
    }
    return isFree;
  };

  // ---------------- choosing ----------------
  function select(list) {
    const next = list.filter(Boolean);
    selected.filter(row => !next.includes(row)).forEach(row => row.element?.classList.remove("is-selected"));
    next.forEach(row => row.element.classList.add("is-selected"));
    selected = next;
    onTouched?.();
    if (next.length && !onTouched) {
      getSelection().removeAllRanges();
      root.focus({ preventScroll: true });
    }
  }
  editor.onSelect = list => {
    head = list[0] || null;
    select(list);
    list[0]?.element.scrollIntoView({ block: "nearest" });
  };

  const chainOf = row => {
    const chain = [];
    for (let element = row.element; element && element !== root; element = element.parentElement.closest(".block")) {
      chain.push(element);
    }
    return chain;
  };
  // The blocks between two blocks, at the level where both have the same parent.
  function between(first, second) {
    const others = chainOf(second);
    for (const element of chainOf(first)) {
      const mate = others.find(entry => entry.parentElement === element.parentElement);
      if (mate) {
        const all = [...element.parentElement.children];
        const [from, to] = [all.indexOf(element), all.indexOf(mate)].sort((left, right) => left - right);
        return all.slice(from, to + 1).map(editor.rowOf);
      }
    }
    return [first];
  }

  // Alt+Shift and a press: one more block is chosen or let go. A block inside a chosen one belongs to it already.
  function addOne(row) {
    const known = selected.length || onTouched ? selected : [editor.activeRow()].filter(Boolean);
    const next = known.includes(row) ? known.filter(entry => entry !== row) : [...known, row];
    const shown = editor.shownRows();
    head = row;
    select(next.filter(entry => !next.some(other => other !== entry && other.element.contains(entry.element)))
      .sort((first, second) => shown.indexOf(first) - shown.indexOf(second)));
  }

  const topRows = () => [...root.children].map(editor.rowOf);

  // While blocks are chosen by touches nothing inside them answers: no caret, no keyboard, no link.
  for (const kind of ["pointerdown", "mousedown", "click"]) {
    root.addEventListener(kind, event => {
      if (!onTouched) {
        return;
      }
      event.stopPropagation();
      if (kind !== "pointerdown") {
        event.preventDefault();
      }
      const row = kind === "click" && editor.rowOf(event.target);
      if (row) {
        addOne(row);
      }
    }, { capture: true });
  }
  function chooseByTouch(heard) {
    onTouched = heard;
    root.classList.toggle("is-choosing", !!heard);
    if (heard) {
      document.activeElement?.blur?.();
    }
    select([]);
  }

  root.addEventListener("pointerdown", start => {
    const row = editor.rowOf(start.target);
    if (start.shiftKey && start.altKey && row) {
      start.preventDefault();
      addOne(row);
      return;
    }
    if (start.shiftKey && row && (editor.activeRow() || head)) {
      const anchor = selected.length ? head : editor.activeRow();
      if (anchor && anchor !== row) {
        start.preventDefault();
        head = anchor;
        select(between(anchor, row));
        return;
      }
    }
    if (selected.length && !start.target.closest("button")) {
      select([]);
    }
    if (start.pointerType === "mouse" && !start.button && row && !start.target.closest(
      ".table-box, .widget-edit, button, input, select, textarea, video, audio")) {
      watchDrag(start, row);
    }
  });

  // The mouse goes out of the block where the press began: from here on whole blocks are chosen.
  function watchDrag(start, anchor) {
    let isBlocks = false;
    let isWords = false;
    const move = event => {
      const over = editor.rowOf(document.elementFromPoint(event.clientX, event.clientY));
      if (over && over !== anchor && !isBlocks && editor.across?.follow(anchor, start, over, event)) {
        isWords = true;
        event.preventDefault();
        return;
      }
      if (over === anchor && isWords && !isBlocks) {
        editor.across.clear();   // back in the first block: the browser chooses the words itself again
        isWords = false;
        return;
      }
      if (over && (over !== anchor || isBlocks)) {
        editor.across?.clear();
        isBlocks = true;
        head = anchor;
        event.preventDefault();
        select(between(anchor, over));
      }
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
  }

  // A press beside the blocks and a pull chooses the blocks the frame touches.
  function onMargin(start) {
    const { holder } = options;
    const isBeside = start.target === holder || start.target === root || (start.target instanceof Element && start.target.contains(holder));
    const isScrollbar = start.clientX >= document.documentElement.clientWidth || (start.target instanceof HTMLElement
      && start.offsetX >= start.target.clientWidth);
    if (!isBeside || isScrollbar || start.pointerType !== "mouse" || start.button || document.querySelector("dialog[open]")) {
      return;
    }
    start.preventDefault();
    select([]);
    const move = event => {
      const [top, bottom] = [start.clientY, event.clientY].sort((first, second) => first - second);
      const touched = topRows().filter(row => {
        const area = row.element.getBoundingClientRect();
        return area.bottom > top && area.top < bottom;
      });
      if (Math.abs(event.clientY - start.clientY) > DRAG_START_PX) {
        head = touched[0] || null;
        select(touched);
      }
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
  }
  document.addEventListener("pointerdown", onMargin);
  const close = () => document.removeEventListener("pointerdown", onMargin);

  // ---------------- work on the chosen blocks ----------------
  // New blocks behind the old ones, the same as they are. A copy of a locked block is open.
  function copiesOf(list) {
    const added = rowsOf(editor.markdownOf(list.flatMap(editor.groupOf)));
    added.filter(row => row.attributes?.locked).forEach(row => {
      const { locked, ...rest } = row.attributes;
      Object.assign(row, { attributes: rest, isChanged: true });
    });
    editor.insertAfter(list[list.length - 1], ...added);
    editor.arrange();
    return added.filter((row, index) => !parentOf(added, index) && row.kind !== "close");
  }

  function duplicate(list) {
    editor.remember();
    const tops = copiesOf(list);
    editor.changed();
    select(tops.slice(0, list.length));
  }

  function remove(list) {
    if (!areOpen(list)) {
      return;
    }
    editor.remember();
    const near = editor.removeRows(list);
    editor.changed();
    selected = [];
    if (onTouched) {
      onTouched();   // no caret and no keyboard: the choosing goes on
    } else if (options.canEdit() && near) {
      editor.focusEnd(near);
    }
  }

  function step(list, direction) {
    const siblings = editor.siblingsOf(list[0]);
    const target = siblings[siblings.indexOf(direction < 0 ? list[0] : list[list.length - 1]) + direction];
    const caret = selected.length ? null : editor.caret();
    if (!target || !areOpen(list)) {
      return;
    }
    editor.remember();
    moveTo(list, target, direction < 0 ? "before" : "after");
    if (caret) {
      editor.focusRow(list[0], caret.start, caret.end);
    } else {
      select(list);
      list[0].element.scrollIntoView({ block: "nearest" });
    }
  }

  function paint(list, colour) {
    if (!areOpen(list)) {
      return;
    }
    editor.remember();
    list.forEach(row => {
      const { color, ...rest } = row.attributes || {};
      Object.assign(row, { attributes: colour ? { ...rest, color: colour } : rest, isChanged: true });
      editor.redraw(row);
    });
    editor.changed();
  }

  const canPaint = row => ["paragraph", "heading", "item", "quote", "callout"].includes(row.kind) || editor.isToggle(row)
    || (row.kind === "open" && ["callout", "tabs"].includes(row.name)) || (row.kind === "widget" && row.name === "toc");

  function turnAll(list, fields) {
    if (!areOpen(list)) {
      return;
    }
    editor.remember();
    const next = list.map(row => (TURN_FROM.includes(row.kind) || editor.isToggle(row) ? editor.turn(row, { ...fields }) : row));
    editor.changed();
    if (list.length === 1) {
      editor.focusEnd(next[0]);
    } else {
      select(next);
    }
  }

  function colourMenu(anchor, pick, current = "") {
    const entry = (value, label) => ({ label, isActive: current === value, swatch: value, run: () => pick(value) });
    openMenu(anchor, [entry("", "Обычный"), ...COLOURS.map(name => entry(name, COLOUR_NAMES[name])),
      ...COLOURS.map(name => entry(`${name}_bg`, `${COLOUR_NAMES[name]} фон`))], { label: "Цвет", className: "colours" });
  }

  function turnMenu(anchor, list) {
    const now = list.length === 1 ? kindOf(list[0]) : null;
    openMenu(anchor, BLOCK_KINDS.filter(entry => entry.turn).map(entry => ({ label: entry.label, icon: entry.icon, isActive: entry === now,
      role: `turn-${entry.id}`, run: () => turnAll(list, entry.turn) })), { label: "Превратить в" });
  }

  function blockMenu(row, anchor) {
    const list = selected.includes(row) ? selected : [row];
    if (!selected.includes(row)) {
      head = row;
      select([row]);
    }
    const canTurn = list.some(entry => TURN_FROM.includes(entry.kind) || editor.isToggle(entry));
    const more = options.extras?.entries(row, list, anchor) || { list: [] };
    const looking = [{ label: "Копия", icon: "copy", note: "Ctrl+D", role: "duplicate-block", run: () => duplicate(list) },
      { label: "Обсудить", icon: "comment", role: "comment-block", run: () => options.comment(row) },
      { label: "Ссылка на блок", icon: "link", role: "link-block", run: () => options.copyBlockLink(row) }];
    openMenu(anchor, [...(more.only ? [...more.list, ...looking] : [
      canTurn ? { label: "Превратить в…", icon: "sync", role: "turn-into", run: () => turnMenu(anchor, list) } : null,
      list.some(canPaint) ? { label: "Цвет…", icon: "colour", role: "block-colour",
        run: () => colourMenu(anchor, colour => paint(list.filter(canPaint), colour), row.attributes?.color) } : null,
      looking[0],
      { label: "Добавить ниже", icon: "plus", role: "add-below", run: () => options.askBelow(list[list.length - 1]) },
      { label: "Выше", icon: "up", run: () => step(list, -1) },
      { label: "Ниже", icon: "down", run: () => step(list, 1) },
      { label: "На другую страницу…", icon: "move", role: "move-block", run: () => options.moveToPage(list) },
      ...(list.length === 1 ? looking.slice(1) : []),
      ...more.list,
      list.length === 1 ? { label: "Изменить как текст", icon: "code", role: "raw-block", run: () => options.editRaw(row) } : null,
      { label: "Удалить", icon: "trash", danger: true, note: "Del", role: "delete-block", run: () => remove(list) }]),
    list.length === 1 && options.extras ? { words: "Кто менял: смотрю…", role: "block-author" } : null,
    ], { label: "Блок" });
    const note = document.querySelector(".menu [data-role=block-author]");
    if (note) {
      options.extras.whoChanged(row, note);
    }
  }

  // The right button of the mouse gives the same menu at the pointer. With Shift the browser shows its own (words for a misspelt one).
  root.addEventListener("contextmenu", event => {
    const row = editor.rowOf(event.target);
    if (!row || event.shiftKey || event.pointerType === "touch" || !options.canEdit()
      || event.target.closest(".table-box, .widget-edit, input, textarea, select, video, audio")) {
      return;
    }
    event.preventDefault();
    const point = { left: event.clientX, right: event.clientX, top: event.clientY, bottom: event.clientY, width: 0, height: 0 };
    blockMenu(row, { getBoundingClientRect: () => point, focus: () => row.element.focus?.() });
  });

  // ---------------- the handle beside a block ----------------
  const plus = iconButton("plus", "Добавить блок ниже (с Alt выше)", event => options.askBelow(hovered, event.altKey),
    { class: "gutter-plus", tabindex: "-1", data: { role: "add-block" } });
  const handle = iconButton("move", "Меню блока. Потяните, чтобы перенести", () => hovered && blockMenu(hovered, handle),
    { class: "handle", tabindex: "-1" });
  const gutter = make("div", { class: "gutter", hidden: true }, plus, handle);
  const line = make("div", { class: "drop-line", hidden: true });
  options.holder.append(gutter, line);

  function placeGutter(row) {
    hovered = row;
    gutter.hidden = !row || !options.canEdit();
    if (gutter.hidden) {
      return;
    }
    const area = options.holder.getBoundingClientRect();
    const target = (row.words || row.body).getBoundingClientRect();
    const box = row.body.getBoundingClientRect();
    const lineHeight = row.words ? Math.min(target.height, Number.parseFloat(getComputedStyle(row.words).lineHeight) || 24) : 28;
    gutter.style.top = `${target.top - area.top + lineHeight / 2 - 14}px`;
    gutter.style.left = `${box.left - area.left - 56}px`;
  }

  options.holder.addEventListener("pointermove", event => {
    if (event.pointerType !== "mouse" || event.buttons || gutter.contains(event.target)) {
      return;
    }
    let row = editor.rowOf(event.target);
    if (!row) {
      const area = root.getBoundingClientRect();
      row = editor.rowOf(document.elementFromPoint(Math.min(Math.max(event.clientX, area.left + 8), area.right - 8), event.clientY));
    }
    if (row && NO_COLUMNS.includes(row.name)) {
      row = row.name === "columns" ? row : null;
    }
    if (row && row !== hovered) {
      placeGutter(row);
    }
  });
  options.holder.addEventListener("pointerleave", () => {
    gutter.hidden = true;
    hovered = null;
  });
  editor.onDraw = () => {
    gutter.hidden = true;
    hovered = null;
  };

  // ---------------- dragging ----------------
  // Between two blocks and under the last one the pointer is over no block: the nearest one takes the drop.
  function nearestRow(y) {
    const away = row => {
      const box = row.element.getBoundingClientRect();
      return Math.max(box.top - y, y - box.bottom, 0);
    };
    return topRows().reduce((best, row) => (!best || away(row) < away(best) ? row : best), null);
  }

  function dropPlace(event, list) {
    const area = root.getBoundingClientRect();
    const x = Math.min(Math.max(event.clientX, area.left + 4), area.right - 4);
    const row = editor.rowOf(document.elementsFromPoint(x, event.clientY).find(element => root.contains(element) && element !== root))
      || nearestRow(event.clientY);
    if (!row || list.some(entry => entry === row || entry.element.contains(row.element))) {
      return null;
    }
    const box = row.element.getBoundingClientRect();
    if (NO_COLUMNS.includes(row.name)) {
      return row.name === "column" ? { row, place: "inside", box } : null;
    }
    if (row.kind === "open" && BOXES.includes(row.name)) {
      return { row, place: "inside", box };
    }
    const hasColumns = matchMedia("(min-width: 768px)").matches && !["frontmatter"].includes(row.kind);
    if (hasColumns && event.clientX > box.left + box.width * SIDE_PART) {
      return { row, place: "right", box };
    }
    if (hasColumns && event.clientX < box.left - 24 && event.clientX > box.left - 60 && box.width < area.width * 0.7) {
      return { row, place: "left", box };
    }
    const part = Math.min(Math.max((event.clientY - box.top) / box.height, 0), 1);
    if (editor.isToggle(row) && part > 0.35 && (part < 0.9 || editor.view.isOpen(row))) {
      return { row, place: "inside", box };
    }
    const isAfter = part > 0.5;
    const isNested = isAfter && row.kind === "item" && list[0].kind === "item"
      && event.clientX > (row.words || row.element).getBoundingClientRect().left + 28;
    return { row, place: isNested ? "nested" : isAfter ? "after" : "before", box };
  }

  function showLine(found) {
    line.hidden = !found;
    if (!found) {
      return;
    }
    const area = options.holder.getBoundingClientRect();
    const { box, place } = found;
    const isSide = place === "right" || place === "left";
    const shift = place === "nested" ? 28 : 0;
    line.className = `drop-line ${isSide ? "is-side" : ""} ${place === "inside" ? "is-inside" : ""}`;
    line.style.left = `${(place === "right" ? box.right + 4 : isSide ? box.left - 6 : box.left + shift) - area.left}px`;
    line.style.top = `${(place === "before" || isSide || place === "inside" ? box.top : box.bottom) - area.top}px`;
    line.style.width = isSide ? "" : `${box.width - shift}px`;
    line.style.height = isSide || place === "inside" ? `${box.height}px` : "";
  }

  // list: chosen rows of one level. The content of folding blocks and the deeper list items travel with them.
  function moveTo(list, target, place) {
    const rows = editor.allRows();
    if (list.some(row => editor.groupOf(row).includes(target))) {
      return;
    }
    list.forEach(editor.markTouched);
    const taken = list.flatMap(row => editor.takeOut(row)).filter((row, index, all) => row.kind !== "blank" || index < all.length - 1);
    const base = Math.min(...taken.filter(row => row.kind === "item").map(row => row.indent.length), 99);
    const next = rows[rows.indexOf(target) + 1];
    const near = place === "after" && next?.kind === "item" && target.kind === "item" && indentOf(next) > indentOf(target) ? next : target;
    const wanted = target.kind !== "item" || !["before", "after", "nested"].includes(place) ? ""
      : place === "nested" ? `${target.indent}${" ".repeat(target.marker.length + (target.gap || " ").length)}` : near.indent;
    taken.filter(row => row.kind === "item").forEach(row => {
      const indent = wanted + row.indent.slice(base);
      if (indent !== row.indent) {
        Object.assign(row, { indent, isChanged: true });
        editor.redraw(row);
      }
    });
    const at = rows.indexOf(target);
    if (place === "before") {
      rows.splice(at, 0, ...taken);
    } else if (place === "inside") {
      rows.splice(closingAt(rows, at), 0, ...taken);
      if (editor.isToggle(target)) {
        target.isOpened = true;
        editor.redraw(target);
      }
    } else if (place === "left" || place === "right") {
      besides(rows, target, taken, place);
    } else {
      rows.splice(target.kind === "item" ? at + 1 : lastOf(rows, at) + 1, 0, ...taken);
    }
    editor.arrange();
    editor.changed();
  }

  const column = inside => [newRow({ kind: "open", name: "column", level: 0 }), ...inside, newRow({ kind: "close" })];
  function besides(rows, target, taken, place) {
    const at = rows.indexOf(target);
    const parent = parentOf(rows, at);
    if (parent?.name === "column") {
      const start = rows.indexOf(parent);
      rows.splice(place === "left" ? start : closingAt(rows, start) + 1, 0, ...column(taken));
      // Widths set by hand no longer add up: all columns are even again.
      rows.filter(row => row.name === "column" && row.kind === "open"
        && parentOf(rows, rows.indexOf(row)) === parentOf(rows, rows.indexOf(parent)))
        .forEach(row => row.value && Object.assign(row, { value: "", isChanged: true }) && editor.redraw(row));
      return;
    }
    const own = rows.splice(at, lastOf(rows, at) - at + 1);
    const sides = place === "left" ? [taken, own] : [own, taken];
    rows.splice(at, 0, newRow({ kind: "open", name: "columns", level: 0 }), ...sides.flatMap(column), newRow({ kind: "close" }));
  }

  handle.addEventListener("pointerdown", start => {
    const row = hovered;
    if (!row || start.button) {
      return;
    }
    start.preventDefault();
    let list = null;
    let found = null;
    let isCopy = false;
    const move = event => {
      isCopy = event.altKey;
      if (!list && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < DRAG_START_PX) {
        return;
      }
      if (!list) {
        list = selected.includes(row) ? selected : [row];
        list.forEach(entry => entry.element.classList.add("is-dragged"));
        document.body.classList.add("is-dragging");
      }
      if (event.clientY < EDGE_PX || event.clientY > innerHeight - EDGE_PX) {
        scrollBy(0, event.clientY < EDGE_PX ? -14 : 14);
      }
      found = dropPlace(event, list);
      showLine(found);
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
      line.hidden = true;
      if (!list) {
        return;
      }
      list.forEach(entry => entry.element.classList.remove("is-dragged"));
      document.body.classList.remove("is-dragging");
      document.addEventListener("click", event => event.stopPropagation(), { capture: true, once: true });
      setTimeout(() => {
        if (!found || (!isCopy && !areOpen(list))) {
          return;
        }
        editor.remember();
        moveTo(isCopy ? copiesOf(list) : list, found.row, found.place);
        if (isCopy) {
          toast("Поставлена копия");
        }
      });
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
  });

  // ---------------- widths of columns ----------------
  editor.resizeColumn = (row, start) => {
    start.preventDefault();
    const elements = [...row.element.parentElement.children];
    // The grip stands before its column: it moves the border with the column on the left.
    const index = elements.indexOf(row.element) - 1;
    const pair = [elements[index], row.element];
    if (!pair[0]) {
      return;
    }
    const all = elements.map(editor.rowOf);
    const sizes = elements.map(element => element.getBoundingClientRect().width);
    const move = event => {
      const shift = Math.min(Math.max(event.clientX - start.clientX, 60 - sizes[index]), sizes[index + 1] - 60);
      pair[0].style.flexGrow = String(sizes[index] + shift);
      pair[1].style.flexGrow = String(sizes[index + 1] - shift);
      elements.forEach((element, at) => !pair.includes(element) && (element.style.flexGrow = String(sizes[at])));
    };
    const stop = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", stop);
      const now = elements.map(element => element.getBoundingClientRect().width);
      const total = now.reduce((sum, width) => sum + width, 0);
      editor.remember();
      all.forEach((entry, at) => {
        Object.assign(entry, { value: String(Math.round(now[at] / total * 100)), isChanged: true });
        editor.redraw(entry);
      });
      editor.changed();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", stop);
  };

  // ---------------- keys ----------------
  function onSelectedKey(event) {
    const isCommand = event.ctrlKey || event.metaKey;
    const isStep = (event.altKey || (isCommand && event.shiftKey)) && ["ArrowUp", "ArrowDown"].includes(event.key);
    const direction = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (isStep && options.canEdit()) {
      step(selected, direction);
    } else if (direction && event.shiftKey) {
      const edge = selected[0] === head ? selected[selected.length - 1] : selected[0];
      const siblings = editor.siblingsOf(edge);
      const next = siblings[siblings.indexOf(edge) + direction];
      if (next) {
        select(between(head, next));
        next.element.scrollIntoView({ block: "nearest" });
      }
    } else if (direction) {
      const next = editor.neighbour(direction < 0 ? selected[0] : selected[selected.length - 1], direction);
      if (next) {
        editor.onSelect([next]);
      }
    } else if (event.key === "Escape") {
      select([]);
    } else if (isCommand && event.code === "KeyA") {
      select(topRows());
    } else if (!options.canEdit()) {
      return false;
    } else if (event.key === "Enter") {
      openSelected(selected[0]);
    } else if (["Backspace", "Delete"].includes(event.key)) {
      remove(selected);
    } else if (event.key === "Tab") {
      const list = selected;
      editor.indent(list, event.shiftKey ? -1 : 1);
      select(list);
    } else if (isCommand && event.code === "KeyD") {
      duplicate(selected);
    } else if (isCommand && event.code === "Slash") {
      blockMenu(selected[0], selected[0].element);
    } else if (event.key === " " && !editor.isToggle(selected[0]) && selected[0].element.querySelector(
      ".picture-frame img, .picture-grid img")) {
      selected[0].element.querySelector(".picture-frame img, .picture-grid img").click();
    } else if (event.key === " " && editor.isToggle(selected[0])) {
      editor.view.toggle(selected[0]);
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  }

  function openSelected(row) {
    if (row.words) {
      editor.focusEnd(row);
    } else if (row.kind === "widget") {
      options.editWidget(row);
    } else if (["frontmatter", "comment"].includes(row.kind)) {
      options.editRaw(row);
    }
  }

  editor.keyHandlers.push((event, row) => {
    if (selected.length) {
      return onSelectedKey(event);
    }
    const isCommand = event.ctrlKey || event.metaKey;
    if (!row || event.target !== row.words) {
      return false;
    }
    if ((event.altKey || (isCommand && event.shiftKey)) && ["ArrowUp", "ArrowDown"].includes(event.key)) {
      step([row], event.key === "ArrowUp" ? -1 : 1);
    } else if (event.key === "Escape") {
      head = row;
      select([row]);
    } else if (isCommand && event.code === "KeyA" && !event.shiftKey && !event.altKey) {
      if (isAllChosen(row)) {
        head = topRows()[0];
        select(topRows());
      } else {
        editor.focusRow(row, 0, editor.lengthOfRow(row));
      }
    } else if (isCommand && event.code === "KeyD") {
      duplicate([row]);
    } else if (isCommand && event.code === "Slash") {
      blockMenu(row, row.element);
    } else if (event.shiftKey && ["ArrowUp", "ArrowDown"].includes(event.key) && isAtEdge(row, event.key)) {
      head = row;
      select(between(row, editor.neighbour(row, event.key === "ArrowUp" ? -1 : 1) || row));
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  });

  const isAllChosen = row => {
    const caret = editor.caret();
    return !!caret && caret.start === 0 && caret.end >= editor.lengthOfRow(row);
  };
  const isAtEdge = (row, key) => {
    const caret = editor.caret();
    return !!caret && (key === "ArrowUp" ? caret.start === 0 : caret.end >= editor.lengthOfRow(row));
  };

  return { close, select, chooseByTouch, selected: () => selected, duplicate, remove, step, blockMenu, colourMenu, turnMenu, turnAll, moveTo, paint };
}
