// The table by hand and by keyboard (block W): arrows walk the cells, Enter or a letter begins to write, a range is chosen with Shift or the mouse, copied,
// pasted from a spreadsheet and wiped; columns are pulled wider and to another place.
import { changed, redraw } from "tracker/hooks";
import { plural, toast } from "tracker/base";
import { api, attempt, canEdit, label, state, vocabulary } from "tracker/api";
import { showActions } from "tracker/access_kit";
import { PRIORITY_LABEL } from "tracker/views";
import { changesFor, keepTableLook, moveColumn, SUM_KINDS, tableFields, tableLook } from "tracker/table";
import { openCell } from "tracker/table_page";

const TABLE = ".sheetbox .sheet";
let edge = null;
let isPulling = false;

const lines = () => [...document.querySelectorAll(`${TABLE} tbody tr[data-code]`)];
const placeOf = cell => ({ line: lines().indexOf(cell.closest("tr")), column: cell.cellIndex });
const cellAt = ({ line, column }) => lines()[line]?.cells[column];
const isCell = element => element?.matches?.(`${TABLE} tbody td`);

function rangeCells() {
  if (!edge?.from || !edge.to) {
    return [];
  }
  const [top, bottom] = [edge.from.line, edge.to.line].sort((first, second) => first - second);
  const [left, right] = [edge.from.column, edge.to.column].sort((first, second) => first - second);
  return lines().slice(top, bottom + 1).map(line => [...line.cells].slice(left, right + 1));
}

function showRange() {
  document.querySelectorAll(".wk-range").forEach(cell => cell.classList.remove("wk-range"));
  const cells = rangeCells();
  const flat = cells.flat();
  const place = document.getElementById("wk-chosen");
  if (flat.length < 2) {
    if (place) {
      place.textContent = "";
    }
    return;
  }
  flat.forEach(cell => cell.classList.add("wk-range"));
  const numbers = flat.map(cell => cell.innerText.replace(/[\s\u00a0]/g, "").replace(",", ".")).filter(text => /^-?\d+(\.\d+)?[^\d]*$/.test(text)).map(text => parseFloat(text));
  const sum = Math.round(numbers.reduce((total, number) => total + number, 0) * 100) / 100;
  if (place) {
    place.textContent = `Выделено ${flat.length}${numbers.length > 1 ? `: сумма ${sum}, среднее ${Math.round(sum / numbers.length * 100) / 100}, от ${Math.min(...numbers)} до ${Math.max(...numbers)}` : ""}`;
  }
}

function goTo(place, isRange) {
  const cell = cellAt(place);
  if (!cell || !place.column) {
    return;
  }
  cell.tabIndex = 0;
  cell.focus();
  cell.scrollIntoView({ block: "nearest", inline: "nearest" });
  edge = isRange && edge ? { ...edge, to: place } : { from: place, to: place };
  showRange();
}

// ---------------------------------------------------------------- words of a spreadsheet become values

const dayOf = text => {
  const parts = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  return parts ? `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}` : text;
};
const like = (list, text) => list.find(([key, title]) => [key, title].some(word => String(word).toLowerCase() === text.toLowerCase()))?.[0];

function readWords(column, text, { project, sections }) {
  const people = state.start.people.map(person => [person.id, person.name]);
  const field = column.startsWith("custom:") ? tableFields(project).find(entry => entry.name === column.slice(7)) : null;
  const known = { status: () => like(vocabulary().work_statuses.map(name => [name, label(name)]), text), priority: () => like(vocabulary().priorities.map(name => [name, PRIORITY_LABEL[name]]), text),
    assignee: () => like(people, text), section: () => like(sections.map(section => [String(section.id), section.title]), text) }[column];
  if (!text) {
    return "";
  }
  const value = known ? known() : field?.type === "person" ? like(people, text) : field?.type === "flag" ? String(/^(да|yes|true|1|✓)$/i.test(text)) : ["number", "money", "percent"].includes(field?.type)
    ? text.replace(/[^\d.,-]/g, "").replace(",", ".") : /_date$/.test(column) || field?.type === "date" ? dayOf(text) : text;
  if (value === undefined) {
    throw new Error(`«${text}» не подходит столбцу`);
  }
  return value;
}

async function write(pairs, shown, words) {
  const options = { project: shown.route.project, sections: shown.extra?.sections || [] };
  const all = [...shown.items, ...(shown.extra?.children || [])];
  const byCode = new Map();
  for (const { cell, text } of pairs.filter(pair => pair.cell?.dataset.cell)) {
    const item = all.find(entry => entry.code === cell.closest("tr").dataset.code);
    const kept = byCode.get(item.code) || { item, changes: {} };
    const change = changesFor({ ...item, custom: kept.changes.custom || item.custom }, cell.dataset.cell, readWords(cell.dataset.cell, text.trim(), options), options.project);
    Object.assign(kept.changes, change);
    byCode.set(item.code, kept);
  }
  const before = [...byCode.values()].map(({ item, changes }) => ({ code: item.code, changes: Object.fromEntries(Object.keys(changes).map(name => [name, item[name] ?? (name === "tags" ? [] : name === "custom" ? {} : name === "estimate" ? 0 : "")])) }));
  const failed = [];
  for (const { item, changes } of byCode.values()) {
    await api("set", { code: item.code, changes }).catch(error => failed.push(`${item.code} (${error.message})`));
  }
  changed();
  toast(failed.length ? `Не вышло: ${failed.join("; ")}` : `${words}: ${plural(byCode.size, "запись", "записи", "записей")}`, { bad: failed.length > 0, action: "Отменить", onAction: () => attempt(async () => {
    for (const { code, changes } of before) {
      await api("set", { code, changes });
    }
    changed();
  }) });
}

let shownNow = () => null;
export const watchTable = read => { shownNow = read; };

const isTyping = event => event.target.matches?.("input, textarea, select");
const cellHere = event => (isTyping(event) || document.querySelector("dialog[open]") ? null : event.target.closest?.(`${TABLE} tbody td`));

document.addEventListener("keydown", event => {
  const cell = cellHere(event);
  if (!cell) {
    return;
  }
  const place = placeOf(cell);
  // A range of another moment (the page was drawn anew, a cell was pressed since) does not go on.
  if (!edge?.to || cellAt(edge.to) !== cell) {
    edge = { from: place, to: place };
  }
  const step = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[event.key];
  if (step && !event.altKey) {
    event.preventDefault();
    event.stopPropagation();
    const from = place;
    goTo({ line: Math.min(Math.max(from.line + step[0], 0), lines().length - 1), column: Math.min(Math.max(from.column + step[1], 1), cell.closest("tr").cells.length - 1) }, event.shiftKey);
  } else if (event.key === "Delete" && canEdit()) {
    event.preventDefault();
    const cells = rangeCells().flat();
    attempt(() => write((cells.length ? cells : [cell]).map(entry => ({ cell: entry, text: "" })), shownNow(), "Очищено"));
  } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && cell.dataset.cell && event.key !== " " && event.key !== "?") {
    // A letter begins to write in the cell, as in a spreadsheet; the letters of the tracker wait.
    event.preventDefault();
    event.stopPropagation();
    openCell(cell, shownNow());
    const control = cell.querySelector("input:not([type=date])");
    if (control) {
      control.value = event.key;
    }
  }
}, true);

document.addEventListener("copy", event => {
  if (cellHere(event) && !String(document.getSelection()).trim()) {
    event.preventDefault();
    event.stopImmediatePropagation();
    const cells = rangeCells();
    event.clipboardData.setData("text/plain", (cells.length ? cells : [[event.target.closest("td")]]).map(line => line.map(cell => cell.innerText.trim()).join("\t")).join("\n"));
    toast(`Скопировано ячеек: ${Math.max(cells.flat().length, 1)}`);
  }
}, true);

document.addEventListener("paste", event => {
  const cell = cellHere(event);
  const text = cell && event.clipboardData.getData("text/plain");
  if (!text || !canEdit()) {
    return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
  const given = text.replace(/\r?\n$/, "").split(/\r?\n/).map(line => line.split("\t"));
  if (!edge?.to || cellAt(edge.to) !== cell) {
    edge = { from: placeOf(cell), to: placeOf(cell) };
  }
  const start = edge?.from && edge?.to ? { line: Math.min(edge.from.line, edge.to.line), column: Math.min(edge.from.column, edge.to.column) } : placeOf(cell);
  const chosen = rangeCells();
  // One value goes into every chosen cell.
  const pairs = given.length === 1 && given[0].length === 1 && chosen.flat().length > 1 ? chosen.flat().map(entry => ({ cell: entry, text: given[0][0] }))
    : given.flatMap((line, down) => line.map((words, right) => ({ cell: cellAt({ line: start.line + down, column: start.column + right }), text: words })));
  attempt(() => write(pairs, shownNow(), "Вставлено"));
}, true);

// ---------------------------------------------------------------- the mouse: a range, the width and the place of a column

document.addEventListener("click", event => {
  const cell = event.target.closest?.(`${TABLE} tbody td`);
  if (cell && !isTyping(event)) {
    if (event.shiftKey || isPulling) {
      event.preventDefault();
      event.stopPropagation();
      isPulling = false;
      if (event.shiftKey) {
        goTo(placeOf(cell), true);
      }
    } else {
      edge = { from: placeOf(cell), to: placeOf(cell) };
      showRange();
    }
  }
}, true);

let pulled = null;

document.addEventListener("pointerdown", event => {
  const cell = event.target.closest?.(`${TABLE} tbody td`);
  const grip = event.target.closest?.("[data-resize]");
  const head = event.target.closest?.(`${TABLE} thead th[data-head]`);
  if (grip) {
    event.preventDefault();
    const box = grip.closest("th");
    pulled = { name: grip.dataset.resize, start: event.clientX, width: box.offsetWidth, box };
  } else if (head && event.pointerType === "mouse" && head.dataset.head !== "title") {
    pulled = { head: head.dataset.head, start: event.clientX, box: head };
  } else if (cell && event.pointerType === "mouse" && event.button === 0 && !event.shiftKey && !isTyping(event)) {
    pulled = { from: cell };
  }
});
document.addEventListener("pointermove", event => {
  if (!pulled) {
    return;
  }
  const over = document.elementFromPoint(event.clientX, event.clientY);
  if (pulled.name) {
    pulled.now = Math.min(Math.max(pulled.width + event.clientX - pulled.start, 60), 900);
    Object.assign(pulled.box.style, { width: `${pulled.now}px`, minWidth: `${pulled.now}px`, maxWidth: `${pulled.now}px` });
  } else if (pulled.head && Math.abs(event.clientX - pulled.start) > 8) {
    document.querySelectorAll(".wk-over").forEach(place => place.classList.remove("wk-over"));
    pulled.over = over?.closest(`${TABLE} thead th[data-head]`);
    pulled.over?.classList.add("wk-over");
  } else if (pulled.from && isCell(over?.closest("td")) && over.closest("td") !== pulled.from) {
    isPulling = true;
    edge = { from: placeOf(pulled.from), to: placeOf(over.closest("td")) };
    document.getSelection().removeAllRanges();
    showRange();
  }
});
document.addEventListener("pointerup", () => {
  const { route } = shownNow() || {};
  const done = pulled;
  pulled = null;
  if (done?.name && done.now) {
    keepTableLook(route.project, { widths: { ...tableLook(route.project).widths, [done.name]: Math.round(done.now) } });
    redraw();
  } else if (done?.head && done.over && done.over.dataset.head !== done.head) {
    const swallow = click => click.stopPropagation();
    window.addEventListener("click", swallow, { capture: true });
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 60);
    if (done.over.dataset.head !== "title") {
      moveColumn(route.project, done.head, done.over.dataset.head);
    }
    redraw();
  } else if (isPulling) {
    cellAt(edge.from)?.focus();
    setTimeout(() => { isPulling = false; }, 60);
  }
});

export function sumMenu(column, { route }) {
  showActions("Под столбцом", "", Object.entries(SUM_KINDS).map(([kind, title]) => [title[0].toUpperCase() + title.slice(1), () => {
    keepTableLook(route.project, { sums: { ...tableLook(route.project).sums, [column]: kind } });
    redraw();
    return false;
  }]));
}
