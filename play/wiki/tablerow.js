// One row in a window with all its values, and the bar that changes several rows at once. grid is the open table (tableview.js).
import { button, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { archiveEntry } from "./rowarchive.js";
import { formDialog, line } from "./asks.js";
import { resolveTarget } from "./markdown.js";
import { copyText, problemText } from "./state.js";
import { moveRowDialog } from "./tablemove.js";
import { READ_ONLY_TYPES } from "./tablecells.js";
import { drawRow, layoutDialog } from "./tablelayout.js";
import { fieldFor } from "./tableform.js";
import { formatValue, titleTarget } from "./table.js";
import { rowTitle } from "./tabledata.js";

// The values of a row one under another, as the table arranges them. find() gives the row as it stands now, afterChange runs after a
// change.
export function drawFields(grid, find, afterChange) {
  const element = make("div", { class: "row-place" });
  const memory = {};
  const fill = () => {
    if (find()) {
      element.replaceChildren(drawRow(grid, find, { memory, changed(isOnlyView) {
        fill();
        if (isOnlyView !== true) {
          afterChange?.();
        }
      } }));
    }
  };
  fill();
  return { element, fill };
}

// The work done in git under the number of the row (spec WK-03 «Номера»).
function drawWorks(grid, row) {
  const id = grid.table.columns.findIndex(column => column.type === "id");
  const number = id >= 0 ? row.cells[id] : "";
  const box = make("div", { class: "row-works", hidden: true });
  if (number) {
    grid.options.call("row_by_number", { number }).then(({ works }) => {
      box.hidden = !works.length;
      box.replaceChildren(make("strong", { text: "Сделано в git" }), ...works.slice(0, 10).map(work => make("div", { class: "log-line" },
        make("span", { text: work.title }), make("small", { text: `${work.kind === "branch" ? "ветка" : work.ref} · ${work.author}` }))));
    }).catch(() => {});
  }
  return box;
}

export function openRowDialog(grid, first) {
  const { canEdit } = grid;
  let row = first;
  const find = () => grid.findRow(row);
  if (!find()) {
    return;
  }
  const body = make("div", { class: "dialog-body" });
  const neighbour = step => {
    const at = grid.rows.findIndex(entry => entry.row === find()?.row);
    return at < 0 ? null : grid.rows[at + step] || null;
  };
  const fill = () => {
    const target = titleTarget(row.cells[0]);
    const path = target && resolveTarget(target, grid.options.path)?.path;
    const fields = drawFields(grid, find, () => {
      opened.dialog.querySelector("h2").textContent = rowTitle(find() || row) || "Строка";
    });
    const goPage = async () => {
      try {
        await grid.openRowPage(find());
        opened.close();
      } catch (error) {
        toast(problemText(error));
      }
    };
    const text = make("div", { class: "row-page-text" });
    body.replaceChildren(...[fields.element, drawWorks(grid, row), path || canEdit ? button(path ? "Открыть страницу строки"
      : "Сделать страницей", goPage,
      { class: "quiet", icon: "page" }) : null, text, canEdit ? make("div", { class: "actions" }, button("Удалить строку", async () => {
      if (await grid.removeRows([find()?.row].filter(Boolean))) {
        opened.close();
      }
    }, { class: "quiet is-danger", icon: "trash" })) : null].filter(Boolean));
    if (path) {
      grid.readPage(path).then(page => {
        const words = page.text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^# .*\n+/, "").trim();
        text.replaceChildren(...(words ? [make("p", { class: "feed-text", text: words.length > 900 ? `${words.slice(0, 900)}…` : words })]
          : []));
      }).catch(() => {});
    }
    const [back, next] = [-1, 1].map(neighbour);
    walk.replaceChildren(iconButton("up", "Прошлая строка (Ctrl Shift K)", () => go(-1), { disabled: !back }), iconButton("down",
      "Следующая строка (Ctrl J)", () => go(1), { disabled: !next }),
      ...(canEdit ? [iconButton("settings", "Вид страницы строки", () => layoutDialog(grid, fill))] : []));
  };
  const go = step => {
    const goal = neighbour(step);
    if (goal) {
      row = goal;
      opened.dialog.querySelector("h2").textContent = rowTitle(row) || "Строка";
      fill();
    }
  };
  const walk = make("div", { class: "row-walk" });
  const opened = openDialog(rowTitle(row) || "Строка", body);
  opened.dialog.classList.add("row-dialog");
  opened.dialog.classList.toggle("is-side", grid.view?.open === "side");
  opened.dialog.classList.toggle("is-full", grid.view?.open === "full");
  opened.dialog.querySelector(".dialog-head h2").after(walk);
  // On the document: after a press on an arrow the arrow is drawn anew and nothing in the window holds the keyboard.
  const onKey = event => {
    if (!opened.dialog.isConnected) {
      document.removeEventListener("keydown", onKey, true);
      return;
    }
    if ([...document.querySelectorAll("dialog[open]")].at(-1) !== opened.dialog) {
      return;
    }
    const step = (event.ctrlKey || event.metaKey) && (event.code === "KeyJ" ? 1 : event.shiftKey && event.code === "KeyK" ? -1 : 0);
    if (step) {
      event.preventDefault();
      event.stopPropagation();
      go(step);
    }
  };
  document.addEventListener("keydown", onKey, true);
  fill();
}

// The talk of the page takes it from here (comments.js).
function pickCell(grid, anchor, row) {
  const box = anchor.closest(".table-box");
  openMenu(anchor, [{ words: "О каком значении?" }, ...grid.table.columns.map(column => ({ label: column.name, run: () =>
    box?.dispatchEvent(new CustomEvent("wiki-cell-comment", { bubbles: true, detail: { table: grid.table.name, row: row.row, column: column.name,
      title: (row.cells[0] || "").slice(0, 80) } })) }))], { label: "Колонка" });
}

export function rowMenu(grid, anchor, row) {
  const { canEdit, table } = grid;
  const isFirst = row.row === 1;
  openMenu(anchor, [
    { label: "Открыть", icon: "eye", run: () => grid.openRow(row) },
    { label: "Открыть страницей", icon: "page", run: () => grid.openRowPage(row).catch(error => toast(problemText(error))) },
    canEdit ? { label: "Строка выше", icon: "up", run: () => grid.insertRow(row, false) } : null,
    canEdit ? { label: "Строка ниже", icon: "down", run: () => grid.insertRow(row, true) } : null,
    canEdit && table.extras.some(extra => extra.kind === "subitems")
    ? { label: "Добавить подзадачу", icon: "flow", run: () => grid.newChild(row) } : null,
    canEdit ? { label: "Дублировать", icon: "copy", run: () => grid.copyRows([row]) } : null,
    !grid.isLinkedTable ? { label: "Комментарий к значению", icon: "comment", role: "cell-comment", run: () => pickCell(grid, anchor, row) } : null,
    { label: "Ссылка на строку", icon: "link", run: () => copyText(grid.addressOf(row), "Ссылка на строку скопирована") },
    canEdit && !grid.isLinkedTable ? { label: "Перенести в другую таблицу", icon: "move", run: () => moveRowDialog(grid, row) } : null,
    canEdit && !isFirst ? { label: "Поднять в начало", icon: "up", run: () => grid.placeRow(row, 1) } : null,
    canEdit ? archiveEntry(grid, row) : null,
    canEdit ? { label: "Удалить", icon: "trash", danger: true, run: () => grid.removeRows([row.row]) } : null,
  ], { label: rowTitle(row) || "Строка" });
}

function bulkDialog(grid) {
  const columns = grid.table.columns.filter((column, index) => index && !READ_ONLY_TYPES.includes(column.type) && column.type !== "button");
  const choice = make("select", { "aria-label": "Колонка" }, columns.map(column =>
    make("option", { value: column.name, text: column.name })));
  const place = make("div", {});
  let field = null;
  const refresh = () => {
    const column = columns.find(entry => entry.name === choice.value);
    field = fieldFor(grid, column);
    place.replaceChildren(line("Новое значение", field.element));
  };
  choice.addEventListener("change", refresh);
  refresh();
  formDialog(`Изменить строк: ${grid.selected.size}`, [line("Колонка", choice), place], "Изменить", () => {
    const column = columns.find(entry => entry.name === choice.value);
    return grid.saveMany([...grid.selected], { [column.name]: formatValue(field.read(), column) });
  });
}

export function drawBulkBar(grid) {
  const rows = [...grid.selected];
  return make("div", { class: "bulk-bar", role: "toolbar", "aria-label": "Выбранные строки" },
    make("strong", { text: `Выбрано: ${rows.length}` }),
    button("Изменить", () => bulkDialog(grid), { class: "quiet small", icon: "edit" }),
    button("Дублировать", () => grid.copyRows(grid.table.rows.filter(row => grid.selected.has(row.row))),
      { class: "quiet small", icon: "copy" }),
    button("Удалить", () => grid.removeRows(rows), { class: "quiet small is-danger", icon: "trash" }),
    iconButton("close", "Снять выбор", () => {
      grid.selected.clear();
      grid.draw();
    }));
}

