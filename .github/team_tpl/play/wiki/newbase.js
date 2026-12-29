// A new table on a page: ready sets, a wanted view, columns its name hints at; the quick start of an empty page; items of a list that
// become rows when they are dropped on a table (spec WK-03 «Создание»). editor is the open page (editor.js).
import { draftDialog } from "./tableai.js";
import { formDialog, line } from "./asks.js";
import { button, make, toast } from "./dom.js";
import { check } from "./columnsettings.js";
import { rowsOf } from "./rows.js";
import { selectOf } from "./tablecolumns.js";
import { addRows, parseTable, STATUS_GROUPS } from "./table.js";
import { makeTable, nameOfColumn, START_KINDS, suggestColumns, TABLE_SETS } from "./tablesets.js";

const START_BUTTONS = ["table", "board", "list", "calendar", "gallery", "timeline", "form"];
const SHOWN_HINTS = 8;
const TEXT_ROWS = ["item", "paragraph", "heading"];
// The rim of a table still takes a block beside it, its middle takes rows.
const RIM_PX = 14;

// ---------------- the window of a new table ----------------
export function newBaseDialog({ kind = "", onDone }) {
  const name = make("input", { "aria-label": "Название таблицы", placeholder: "Например, Задачи", value: "" });
  const set = selectOf("Готовый набор", [["", "Без набора"], ...Object.entries(TABLE_SETS).map(([key, { label }]) => [key, label])]);
  const view = selectOf("Первый вид", [["", "Таблица"], ...Object.entries(START_KINDS).filter(([key]) => key !== "table").map(([key,
    { label }]) => [key, label])], kind);
  const boxes = make("fieldset", { class: "boxes column-hints" });
  const touched = new Map();
  let checks = [];
  const draw = () => {
    const own = TABLE_SETS[set.value];
    const ready = own ? parseTable(makeTable({ name: "Таблица", set: set.value })).columns.slice(1).map(column => column.name) : null;
    const hints = suggestColumns(`${name.value} ${own?.label || ""}`).slice(0, ready ? undefined : SHOWN_HINTS);
    checks = hints.map((text, index) => {
      const column = nameOfColumn(text);
      const box = check(column, touched.get(column) ?? (ready ? ready.includes(column) : index < 2));
      box.input.addEventListener("change", () => touched.set(column, box.input.checked));
      return { text, box };
    });
    boxes.replaceChildren(make("legend", { text: "Колонки" }), ...checks.map(({ box }) => box.element));
  };
  name.addEventListener("input", draw);
  set.addEventListener("change", () => {
    touched.clear();
    draw();
  });
  draw();
  const words = button("По описанию словами", event => {
    event.currentTarget.closest("dialog").close();
    draftDialog("base", { onTake: draft => onDone(draft.raw) });
  }, { class: "quiet", icon: "bulb", data: { role: "base-words" } });
  formDialog("Новая таблица", [line("Название", name), line("Готовый набор", set), line("Первый вид", view), boxes], "Создать", () =>
    onDone(makeTable({ name: name.value.trim() || TABLE_SETS[set.value]?.label, set: set.value, kind: view.value,
      columns: checks.filter(({ box }) => box.input.checked).map(({ text }) => text) })), { extra: words });
}

// ---------------- an empty page ----------------
const isBlank = row => ["blank", "frontmatter"].includes(row.kind) || (row.kind === "heading" && row.level === 1)
  || (row.kind === "paragraph" && !row.value.trim());

export function addBaseTools(editor, { holder, canEdit }) {
  const put = text => {
    editor.remember();
    const rows = editor.allRows();
    const at = rows.findIndex(row => row.kind === "paragraph");
    rows.splice(at < 0 ? rows.length : at, at < 0 ? 0 : 1, ...rowsOf(text));
    editor.arrange();
    editor.changed();
    follow();
  };
  const start = make("div", { class: "page-start", hidden: true, role: "group", "aria-label": "Начать с таблицы" }, make("span",
    { class: "soft", text: "Начать с таблицы:" }),
    START_BUTTONS.map(kind => button(START_KINDS[kind].label, () => put(makeTable({ name: "Таблица", kind })), { class: "quiet small",
      icon: START_KINDS[kind].icon })),
    button("Готовый набор", () => newBaseDialog({ onDone: put }), { class: "quiet small", icon: "star" }));
  holder.append(start);
  function follow() {
    start.hidden = !canEdit() || !editor.allRows().every(isBlank);
  }
  follow();
  listenForRows(editor, canEdit);
  return { follow };
}

// ---------------- items of a list become rows ----------------
// Texts of chosen blocks: every item of a list is a row, what lies deeper is a row too.
function readItems(rows) {
  return rows.filter(row => TEXT_ROWS.includes(row.kind) && row.value.trim()).map(row => ({ title: row.value.replace(/\s*\n\s*/g,
    " ").trim(), isDone: row.checked === true,
    hasMark: row.checked === true || row.checked === false }));
}

export function rowValues(table, items) {
  const [title, ...others] = table.columns;
  const mark = others.find(column => column.type === "checkbox" && !column.isDeleted);
  const status = mark ? null : others.find(column => column.type === "status" && !column.isDeleted);
  const doneWord = status?.groups?.[STATUS_GROUPS.length - 1]?.[0];
  const firstWord = status?.groups?.find(group => group.length)?.[0];
  return items.map(item => ({ [title.name]: item.title, ...(item.hasMark && mark ? { [mark.name]: item.isDone ? "[x]" : "[ ]" } : {}),
    ...(item.hasMark && doneWord ? { [status.name]: item.isDone ? doneWord : firstWord } : {}) }));
}

function takeRows(editor, grid, rows) {
  const items = readItems(rows.flatMap(row => editor.groupOf(row)));
  if (!items.length) {
    toast("В этих блоках нет текста для строк");
    return;
  }
  editor.remember();
  if (grid.attempt(raw => addRows(raw, rowValues(parseTable(raw), items)))) {
    rows.forEach(row => editor.allRows().includes(row) && editor.takeOut(row));
    editor.arrange();
    editor.changed();
    toast(items.length === 1 ? `«${items[0].title}» теперь строка таблицы` : `Строк добавлено: ${items.length}`);
  }
}

// The editor moves blocks itself (blockselect.js). Over the middle of a table the drag belongs to the table: the editor is told that the
// pointer stands on the dragged block, so it moves nothing.
function listenForRows(editor, canEdit) {
  let grid = null;
  const dragged = () => [...editor.root.querySelectorAll(".block.is-dragged")];
  const tableAt = event => {
    const box = document.elementsFromPoint(event.clientX, event.clientY).find(element => element.classList?.contains("table-box"));
    const area = box?.getBoundingClientRect();
    const isMiddle = area && event.clientY > area.top + RIM_PX && event.clientY < area.bottom - RIM_PX && event.clientX > area.left
      && event.clientX < area.right;
    return isMiddle && editor.root.contains(box) && box.grid?.canEdit && !box.grid.table.isPlain ? box.grid : null;
  };
  const point = next => {
    grid?.box.classList.remove("takes-rows");
    grid = next;
    grid?.box.classList.add("takes-rows");
  };
  const onMove = event => {
    if (!editor.root.isConnected) {
      removeEventListener("pointermove", onMove, true);
      removeEventListener("pointerup", onUp, true);
      return;
    }
    if (!document.body.classList.contains("is-dragging") || !canEdit() || event.isFromTable) {
      return;
    }
    const rows = dragged();
    const next = rows.length && rows.every(element => TEXT_ROWS.includes(editor.rowOf(element)?.kind)) ? tableAt(event) : null;
    if (next) {
      event.stopImmediatePropagation();
      if (next !== grid) {
        const place = rows[0].getBoundingClientRect();
        document.dispatchEvent(Object.assign(new PointerEvent("pointermove", { clientX: place.left + place.width / 2, clientY: place.top
          + place.height / 2 }),
          { isFromTable: true }));
      }
    }
    point(next);
  };
  const onUp = () => {
    if (grid) {
      const [target, rows] = [grid, dragged().map(editor.rowOf)];
      point(null);
      setTimeout(() => takeRows(editor, target, rows));
    }
  };
  addEventListener("pointermove", onMove, true);
  addEventListener("pointerup", onUp, true);
}

