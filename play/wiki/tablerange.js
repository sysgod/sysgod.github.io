// Several cells at once: chosen with the mouse or Shift and arrows, copied and pasted as a piece of a table, filled down (Ctrl D) and to
// the right (Ctrl R), cleared (spec WK-03 «Ячейки»). grid is the open table (tableview.js).
import { toast } from "./dom.js";
import { followDrag } from "./tablebody.js";
import { fitsType, READ_ONLY_TYPES } from "./tablecells.js";
import { addRows, setRow } from "./table.js";
import { plainValue, viewColumns } from "./tabledata.js";

const MOST_ROWS_PASTED = 1000;
const isFixed = column => READ_ONLY_TYPES.includes(column.type) || ["button", "verification"].includes(column.type);
// A tab and a new line separate cells for every spreadsheet; inside a cell they stand in quotation marks.
const forSheet = text => (/[\t\n"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

export function readSheet(text) {
  const rows = [[""]];
  let isQuoted = false;
  const put = sign => {
    const row = rows[rows.length - 1];
    row[row.length - 1] += sign;
  };
  const source = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  for (let at = 0; at < source.length; at++) {
    const sign = source[at];
    const row = rows[rows.length - 1];
    if (isQuoted) {
      if (sign === '"' && source[at + 1] === '"') {
        put('"');
        at++;
      } else if (sign === '"') {
        isQuoted = false;
      } else {
        put(sign);
      }
    } else if (sign === '"' && !row[row.length - 1]) {
      isQuoted = true;
    } else if (sign === "\t") {
      row.push("");
    } else if (sign === "\n") {
      rows.push([""]);
    } else {
      put(sign);
    }
  }
  return rows;
}

export function createRange(grid) {
  let first = null;      // { row, column } where the choice began
  let last = null;       // and where it ends now

  const lines = () => [...grid.box.querySelectorAll("tbody tr[data-row]")].map(line => Number(line.dataset.row));
  const columns = () => viewColumns(grid.table, grid.view);
  const isWide = () => !!first && !!last && (first.row !== last.row || first.column !== last.column);

  // The rows and the columns inside, as they stand on the screen.
  function inside() {
    if (!first || !last) {
      return null;
    }
    const between = (list, from, to) => {
      const ends = [list.indexOf(from), list.indexOf(to)].sort((one, other) => one - other);
      return ends[0] < 0 ? [] : list.slice(ends[0], ends[1] + 1);
    };
    const names = columns().map(column => column.name);
    const chosen = between(names, first.column, last.column).map(name => grid.table.columns.find(column => column.name === name));
    return { rows: between(lines(), first.row, last.row).map(row => grid.table.rows[row - 1]).filter(Boolean), columns: chosen };
  }

  function drawAgain() {
    grid.box.querySelectorAll("td.is-in-range").forEach(cell => cell.classList.remove("is-in-range"));
    const chosen = isWide() ? inside() : null;
    chosen?.rows.forEach(row => chosen.columns.forEach(column => grid.cellOf(row, column)?.classList.add("is-in-range")));
  }

  function choose(from, to) {
    first = from;
    last = to;
    drawAgain();
  }
  const clear = () => choose(null, null);

  // changes: [{ row, values }]; the ones that do not fit their column are left out and named.
  function save(changes, added = []) {
    const lost = new Set();
    const fit = values => Object.fromEntries(Object.entries(values).filter(([name, value]) => {
      const column = grid.table.columns.find(entry => entry.name === name);
      const isFine = !isFixed(column) && (value === "" || fitsType(value, column));
      if (!isFine) {
        lost.add(name);
      }
      return isFine;
    }));
    const isSaved = grid.attempt(raw => {
      const changed = changes.reduce((text, { row, values }) => setRow(text, row.row, fit(values)), raw);
      return added.length ? addRows(changed, added.map(fit)) : changed;
    });
    if (isSaved && lost.size) {
      toast(`Не подошло к колонкам: ${[...lost].join(", ")}`);
    }
  }

  const cellText = (row, column) => row.cells[grid.table.columns.indexOf(column)] || "";
  const copied = ({ rows, columns: names }) => rows.map(row => names.map(column => forSheet(["formula", "rollup"].includes(column.type)
    ? String(plainValue(grid.read(row, column)) ?? "") : cellText(row, column))).join("\t")).join("\n");

  function paste(text) {
    const chosen = inside();
    const sheet = readSheet(text).slice(0, MOST_ROWS_PASTED);
    const [names, order] = [columns(), lines()];
    const top = order.indexOf(chosen.rows[0].row);
    const left = names.indexOf(chosen.columns[0]);
    // One copied cell fills the whole choice, a larger piece is laid from its corner and may add rows.
    const isOne = sheet.length === 1 && sheet[0].length === 1;
    const height = isOne ? chosen.rows.length : sheet.length;
    const valuesOf = index => Object.fromEntries((isOne ? chosen.columns.map(column => [column.name, sheet[0][0]])
      : sheet[index].map((cell, place) => [names[left + place]?.name, cell])).filter(([name]) => name));
    const places = Array.from({ length: height }, (_, index) => index);
    save(places.filter(index => top + index < order.length).map(index => ({ row: grid.table.rows[order[top + index] - 1],
      values: valuesOf(index) })),
      places.filter(index => top + index >= order.length).map(valuesOf));
  }

  function fill(isDown) {
    const { rows, columns: names } = inside();
    save(isDown ? rows.slice(1).map(row => ({ row, values: Object.fromEntries(names.map(column => [column.name, cellText(rows[0],
      column)])) }))
      : rows.map(row => ({ row, values: Object.fromEntries(names.slice(1).map(column => [column.name, cellText(row, names[0])])) })));
  }

  // Returns true when the key belonged to the choice, so the cell does nothing more with it.
  function onKey(event, row, column) {
    const step = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[event.key];
    const here = { row: row.row, column: column.name };
    if (event.shiftKey && step) {
      event.preventDefault();
      const [order, names] = [lines(), columns().map(entry => entry.name)];
      const from = last || here;
      const move = (list, value, shift) => list[Math.min(list.length - 1, Math.max(0, list.indexOf(value) + shift))];
      choose(first || here, { row: move(order, from.row, step[0]), column: move(names, from.column, step[1]) });
      return true;
    }
    const isCommand = event.ctrlKey || event.metaKey;
    // The place of the key and not its letter: with the Russian layout Ctrl D sends "в".
    if (isCommand && ["KeyD", "KeyR"].includes(event.code) && isWide()) {
      event.preventDefault();
      event.stopPropagation();
      fill(event.code === "KeyD");
      return true;
    }
    if (["Delete", "Backspace"].includes(event.key) && isWide()) {
      event.preventDefault();
      event.stopPropagation();
      const { rows, columns: names } = inside();
      save(rows.map(entry => ({ row: entry, values: Object.fromEntries(names.filter(name => !isFixed(name)).map(name => [name.name,
        ""])) })));
      return true;
    }
    if (event.key === "Escape" && isWide()) {
      event.stopPropagation();
      choose(here, here);
      return true;
    }
    if (!event.shiftKey && !isCommand) {
      clear();
    }
    return isCommand;
  }

  const cellAt = target => target.closest?.("td[data-column][tabindex]");
  const placeOf = cell => ({ row: Number(cell.dataset.row), column: cell.dataset.column });
  grid.box.addEventListener("pointerdown", start => {
    const cell = cellAt(start.target);
    if (!cell || start.pointerType !== "mouse" || start.button || start.target.closest("a, input, textarea, button")) {
      return;
    }
    if (start.shiftKey && first) {
      start.preventDefault();
      choose(first, placeOf(cell));
      return;
    }
    const from = placeOf(cell);
    choose(from, from);
    followDrag(start, { onMove(event) {
      const over = document.elementsFromPoint(event.clientX, event.clientY).map(cellAt).find(Boolean);
      if (over && grid.box.contains(over)) {
        getSelection()?.removeAllRanges();
        choose(from, placeOf(over));
      }
    }, onDrop() {
      grid.box.querySelector(`td[data-row="${from.row}"][data-column="${CSS.escape(from.column)}"]`)?.focus();
    } });
  });
  const isOnCell = event => event.target.matches?.("td[data-column]") && inside()?.rows.length;
  grid.box.addEventListener("focusin", event => {
    const cell = event.target.matches("td[data-column]") ? event.target : null;
    if (cell && !isWide()) {
      choose(placeOf(cell), placeOf(cell));
    }
  });
  grid.box.addEventListener("copy", event => {
    if (isOnCell(event)) {
      event.preventDefault();
      event.stopPropagation();
      event.clipboardData.setData("text/plain", copied(inside()));
      toast(isWide() ? "Ячейки скопированы" : "Ячейка скопирована");
    }
  });
  grid.box.addEventListener("paste", event => {
    const text = event.clipboardData?.getData("text/plain");
    if (isOnCell(event) && text && grid.canEdit) {
      event.preventDefault();
      event.stopPropagation();
      paste(text);
    }
  });
  return { isWide, onKey, drawAgain, clear };
}
