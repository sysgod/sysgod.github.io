// What can be done on «Таблица»: change a cell, sort, choose columns, save a CSV file. Loading one: imports_page.js.
import { changed, redraw } from "tracker/hooks";
import { isoDate, saveFile } from "tracker/base";
import { api, attempt, loadItems } from "tracker/api";
import { ask } from "tracker/dialogs";
import { chosenColumns, editCell, moveColumn, sortBy, tableCsv } from "tracker/table";

export function openCell(cell, shown) {
  const item = [...shown.items, ...(shown.extra?.children || [])].find(entry => entry.code === cell.closest("tr").dataset.code);
  const options = { project: shown.route.project, sections: shown.extra?.sections || [] };
  editCell(cell, item, options, async (makeChanges, putBack) => {
    const answer = await attempt(async () => {
      const changes = makeChanges();
      return changes.status === "done" ? api("close", { code: item.code }) : api("set", { code: item.code, changes });
    });
    if (!answer) {
      putBack();
    }
    changed();
  });
}

export const TABLE_ACTIONS = {
  sort({ column }) {
    sortBy(column);
    redraw();
  },
  "column-left"({ column }, { route }) {
    const now = chosenColumns(route.project);
    moveColumn(route.project, column, now[now.indexOf(column) - 1]);
    redraw();
  },
  // What is seen is what is saved: the same records, the same order of columns; everything else is a choice.
  async "csv-save"(_, { route, items, extra }) {
    const values = await ask({ title: "Скачать CSV", button: "Скачать", fields: [{ name: "columns", title: "Столбцы", options: [["seen", "как в таблице сейчас"], ["all", "все, какие есть"]] },
      { name: "subtasks", title: "С подзадачами", type: "flag", value: false }] });
    if (!values) {
      return;
    }
    const known = new Set(items.map(item => item.code));
    const below = values.subtasks && items.length ? (await loadItems({ status: "all", sort: "position", where: { all: [{ field: "parent", is: "filled" }, ...(route.project ? [{ field: "project", is: "equal",
      value: route.project }] : [])] } })).items.filter(item => !known.has(item.code) && known.has(item.parent)) : [];
    const rows = items.flatMap(item => [item, ...below.filter(child => child.parent === item.code)]);
    saveFile(`${route.project || "записи"} ${isoDate(new Date())}.csv`, `\uFEFF${tableCsv(rows, { project: route.project, sections: extra?.sections || [],
      only: values.columns === "seen" ? chosenColumns(route.project) : null })}`, "text/csv");
  },
};
