// One row in a window with all its values, and the bar that changes several rows at once. grid is the open table (tableview.js).
import { button, confirmDialog, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { formDialog, line } from "./asks.js";
import { resolveTarget } from "./markdown.js";
import { problemText } from "./state.js";
import { editCell, isTyped, READ_ONLY_TYPES, showValue } from "./tablecells.js";
import { fieldFor } from "./tablechart.js";
import { deleteRows, formatValue, titleTarget } from "./table.js";
import { rowTitle } from "./tabledata.js";

// The values of a row one under another. find() gives the row as it stands now, afterChange runs when a value was changed.
export function drawFields(grid, find, afterChange) {
  const fields = make("div", { class: "row-fields" });
  const fill = () => {
    const row = find();
    if (!row) {
      return;
    }
    fields.replaceChildren(...grid.table.columns.map(column => {
      const canEdit = grid.canEdit && !READ_ONLY_TYPES.includes(column.type) && column.type !== "button";
      const place = make("div", { class: "field-value", role: canEdit ? "button" : null, tabindex: canEdit ? "0" : null,
        "aria-label": canEdit ? `${column.name}: изменить` : null }, showValue(grid, row, column));
      if (!place.childNodes.length) {
        place.append(make("span", { class: "soft", text: "Пусто" }));
      }
      const open = event => {
        if (event.target.closest("a, button, input, textarea")) {
          return;
        }
        event.preventDefault();
        editCell(grid, place, find(), column, () => {
          fill();
          afterChange?.();
        });
      };
      if (canEdit) {
        place.addEventListener("click", open);
        place.addEventListener("keydown", event => {
          if (event.target === place && ["Enter", " "].includes(event.key)) {
            open(event);
          }
        });
      }
      return make("div", { class: `field ${isTyped(column) ? "is-typed" : ""}` }, make("span", { class: "field-name", text: column.name }),
        place);
    }));
  };
  fill();
  return { element: fields, fill };
}

export function openRowDialog(grid, row) {
  const { canEdit } = grid;
  const find = () => grid.findRow(row);
  if (!find()) {
    return;
  }
  const body = make("div", { class: "dialog-body" });
  const fields = drawFields(grid, find, () => {
    opened.dialog.querySelector("h2").textContent = rowTitle(find() || row) || "Строка";
  });
  const target = titleTarget(row.cells[0]);
  const path = target && resolveTarget(target, grid.options.path)?.path;
  const goPage = async () => {
    try {
      await grid.openRowPage(find());
      opened.close();
    } catch (error) {
      toast(problemText(error));
    }
  };
  const remove = async () => {
    if (await confirmDialog("Удалить строку?", path ? "Страница строки останется в дереве. Прошлая версия таблицы останется в истории."
      : "Прошлая версия страницы останется в истории.", "Удалить", { danger: true })) {
      const now = find();
      if (now) {
        grid.attempt(raw => deleteRows(raw, [now.row]));
      }
      opened.close();
    }
  };
  const text = make("div", { class: "row-page-text" });
  body.append(...[fields.element, path || canEdit ? button(path ? "Открыть страницу строки" : "Сделать страницей", goPage,
    { class: "quiet", icon: "page" }) : null, text,
    canEdit ? make("div", { class: "actions" }, button("Удалить строку", remove, { class: "quiet is-danger", icon: "trash" })) : null]
      .filter(Boolean));
  const opened = openDialog(rowTitle(row) || "Строка", body);
  if (path) {
    grid.readPage(path).then(page => {
      const words = page.text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^# .*\n+/, "").trim();
      text.replaceChildren(...(words ? [make("p", { class: "feed-text", text: words.length > 900 ? `${words.slice(0, 900)}…` : words })]
        : []));
    }).catch(() => {});
  }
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
    canEdit && !isFirst ? { label: "Поднять в начало", icon: "up", run: () => grid.placeRow(row, 1) } : null,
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

