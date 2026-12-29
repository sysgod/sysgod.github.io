// A row goes to another table of the studio with its values: columns with the same names keep them. grid is the open table (tableview.js).
import { formDialog, line } from "./asks.js";
import { button, make, toast } from "./dom.js";
import { addRow, deleteRows, relationNames, titleTarget } from "./table.js";
import { resolveTarget } from "./markdown.js";
import { relativePath } from "./state.js";
import { rowTitle } from "./tabledata.js";
import { pick } from "./tablesteps.js";

const CLOSED = ["formula", "rollup", "button", "created", "edited", "creator", "editor", "id"];

// Values for the other table and the names of the columns that found no place there.
export function valuesFor(from, to, row, moveLink = cell => cell) {
  const values = { [to.columns[0].name]: moveLink(row.cells[0]) };
  const lost = [];
  from.columns.slice(1).forEach((column, index) => {
    const cell = row.cells[index + 1];
    const goal = to.columns.slice(1).find(entry => entry.name.toLowerCase() === column.name.toLowerCase() && !CLOSED.includes(entry.type));
    if (cell && goal && !CLOSED.includes(column.type)) {
      values[goal.name] = goal.type === "relation" ? relationNames(cell) : cell;
    } else if (cell && !CLOSED.includes(column.type)) {
      lost.push(column.name);
    }
  });
  return { values, lost };
}

export function moveRowDialog(grid, row) {
  let path = grid.options.path;
  let tables = grid.ownTables().filter(table => table.name !== grid.table.name);
  const choice = make("div");
  const note = make("p", { class: "soft" });
  let name = "";
  const link = cell => {
    const target = titleTarget(cell);
    const full = target && resolveTarget(target, grid.options.path)?.path;
    return full && path !== grid.options.path ? cell.replace(/\([^)]*\)$/,
      `(${encodeURI(relativePath(path, full)).replace(/[()]/g, escape)})`) : cell;
  };
  const refresh = () => {
    name = tables.some(table => table.name === name) ? name : tables[0]?.name || "";
    choice.replaceChildren(tables.length ? pick("Таблица", tables.map(table => [table.name, table.name || "Таблица"]), name, value => {
      name = value;
      refresh();
    }) : make("small", { class: "soft", text: "На этой странице других таблиц нет" }));
    const goal = tables.find(table => table.name === name);
    const { lost } = goal ? valuesFor(grid.table, goal, row, link) : { lost: [] };
    note.textContent = lost.length ? `Там нет колонок: ${lost.join(", ")}. Эти значения не перейдут.` : "";
  };
  refresh();
  formDialog(`Перенести «${rowTitle(row) || "строку"}»`, [line("Таблица", choice), button("Таблица другой страницы", async () => {
    const page = await grid.options.pickPage("На какой странице таблица?");
    if (page) {
      path = page.path;
      tables = (await grid.options.tablesOf(path)).filter(table => path !== grid.options.path || table.name !== grid.table.name);
      refresh();
    }
  }, { class: "quiet", icon: "page" }), note], "Перенести", async () => {
    const goal = tables.find(table => table.name === name);
    const now = grid.findRow(row);
    if (!goal || !now) {
      throw new Error("Выберите таблицу");
    }
    await grid.changeOther(path, goal.name, (raw, table) => addRow(raw, valuesFor(grid.table, table, now, link).values));
    grid.attempt(raw => deleteRows(raw, [grid.findRow(row).row]));
    toast(`Строка теперь в таблице «${goal.name}»`);
  });
}
