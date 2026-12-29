// Files in and out of a table. grid is the open table (tableview.js).
import { formDialog, line } from "./asks.js";
import { tableToCsv } from "./csv.js";
import { make, toast } from "./dom.js";
import { NEW_COLUMN, planRows, putRows, readGiven } from "./rowsfit.js";
import { plainText, readSheets } from "./sheets.js";
import { plainValue, rowTitle, viewColumns } from "./tabledata.js";
import { saveText } from "./transfer.js";
import { createGuard } from "./unpack.js";

// The open view as it is seen: its columns, its rows, its order. isWhole: the whole table, whatever the view hides.
export function exportCsv(grid, isWhole = false) {
  const columns = isWhole ? grid.table.columns.filter(column => !column.isDeleted) : viewColumns(grid.table, grid.view);
  const rows = (isWhole ? grid.table.rows : grid.rows).map(row => columns.map(column => (column === grid.table.columns[0] ? rowTitle(row)
    : String([plainValue(grid.read(row, column)) ?? ""].flat().join(", ")))));
  const name = grid.table.name || "Таблица";
  saveText(tableToCsv(columns.map(column => column.name), rows), `${name}${isWhole ? " (вся)" : ""}.csv`, "text/csv");
}

// Which column of the file goes where is chosen before anything is written (spec WK-07). Ctrl+Z takes all the rows back at once.
export function importCsv(grid) {
  let file = null;
  let chosen = {};
  const chooser = make("input", { type: "file", accept: ".csv,.tsv,.xlsx,.ods", "aria-label": "Файл CSV", required: true });
  const key = make("select", { "aria-label": "Обновлять строку, если совпала колонка" });
  const pairs = make("div", { class: "column-pairs" });
  const note = make("p", { class: "soft", role: "status" });
  const keyLine = line("Обновлять строку, если совпала колонка", key);
  keyLine.hidden = true;
  const plan = () => planRows(grid.source(), file, { columns: chosen, key: key.value, other: NEW_COLUMN });

  async function read() {
    const [given] = chooser.files;
    const bytes = new Uint8Array(await given.arrayBuffer());
    const sheet = /\.(xlsx|ods)$/i.test(given.name) ? readSheets(given.name, bytes, createGuard()).find(entry => !entry.isHidden && entry.rows.length)?.rows
      : plainText(bytes);
    file = sheet ? readGiven(sheet) : null;
    if (!file?.rows.length) {
      throw new Error("В файле нет строк");
    }
    chosen = plan().columns;
  }

  function draw() {
    const { view } = plan();
    const open = view.open;
    pairs.replaceChildren(...file.names.map(name => {
      const pick = make("select", { "aria-label": `Куда идёт «${name}»`, onchange: () => {
        chosen = { ...chosen, [name]: pick.value };
        refresh();
      } }, make("option", { value: "", text: "Не брать" }), ...open.map(column => make("option", { value: column, text: column })),
      table.columns.some(column => column.name.toLowerCase() === name.toLowerCase()) ? null : make("option", { value: NEW_COLUMN, text: "Новая колонка" }));
      pick.value = chosen[name];
      const sample = file.rows.map(row => row[name]).find(value => value !== "" && value !== undefined);
      return make("label", { class: "column-pair" }, make("span", {}, make("b", { text: name }), make("small", { class: "soft",
        text: sample === true ? "да" : sample === false ? "нет" : String(sample ?? "пусто").slice(0, 40) })), pick);
    }));
    key.replaceChildren(make("option", { value: "", text: "Нет, все строки новые" }), ...open.map(column => make("option", { value: column, text: column })));
    keyLine.hidden = false;
    refresh();
  }
  const table = grid.fresh();

  function refresh() {
    try {
      const { view, made } = plan();
      const options = Object.entries(view.new_options).map(([column, values]) => `новое в «${column}»: ${values.join(", ")}`);
      const lost = view.problems.slice(0, 3).map(problem => `«${problem.text}» не подходит колонке «${problem.column}»`);
      note.textContent = [`Новых строк ${view.added}`, view.updated ? `обновится ${view.updated}` : "", made.length ? `новых колонок ${made.length}` : "", ...options,
        view.problem_count ? `не подошло значений ${view.problem_count}: ${lost.join("; ")}, они останутся пустыми` : ""].filter(Boolean).join(" · ");
      note.className = "soft";
    } catch (error) {
      note.textContent = error.message;
      note.className = "problem";
    }
  }
  chooser.addEventListener("change", () => read().then(draw).catch(error => {
    pairs.replaceChildren();
    note.textContent = error.message;
    note.className = "problem";
  }));
  key.addEventListener("change", refresh);
  formDialog("Добавить строки из файла", [line("Файл", chooser, "CSV, TSV, Excel или ODS. Первая строка с названиями колонок"), pairs, keyLine, note], "Добавить",
    async () => {
      if (!file) {
        await read();
      }
      const ready = plan();
      const isSaved = grid.attempt(raw => putRows(raw, ready));
      if (isSaved) {
        toast(`Добавлено строк: ${ready.added.length}${ready.updated.length ? `, обновлено: ${ready.updated.length}` : ""}`);
      }
      return isSaved;
    });
}
