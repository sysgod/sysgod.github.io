// Files from the computer dropped on a cell, a card or a gallery of a table (spec WK-05, block B1): they go into the column with files,
// behind what already lies there. Uses only what a table shows to others: box.grid, its columns, findRow, saveCell.
import { toast } from "./dom.js";
import { fileLinks, writeFiles } from "./tablefiles.js";

// { grid, row, column, element } under the pointer; { problem } when nothing here can take a file; null outside of tables.
function placeUnder(target) {
  const box = target.closest?.(".table-box");
  if (!box?.grid) {
    return null;
  }
  const { grid } = box;
  const element = target.closest("[data-row]");
  const row = element && grid.table.rows.find(entry => entry.row === Number(element.dataset.row));
  if (!row) {
    return { problem: "Перенесите файл на строку или карточку" };
  }
  const own = grid.table.columns.find(column => column.name === element.dataset.column);
  const fileColumns = grid.table.columns.filter(column => column.type === "files" && !column.isDeleted);
  const column = own?.type === "files" ? own : fileColumns.find(entry => entry.name === grid.view.cover) || fileColumns[0];
  return column
    ? { grid, row, column, element } : { problem: "В этой таблице нет столбца вида «Файлы». Добавьте его и перенесите файл ещё раз" };
}

// options: { canEdit(), uploadAll(files, onEach(saved, index)) -> { problems, notes } }
export function addFileDrop(editor, options) {
  const { root } = editor;
  let shown = null;
  const show = element => {
    shown?.classList.remove("is-file-target");
    element?.classList.add("is-file-target");
    shown = element || null;
  };
  const hasFiles = event => event.dataTransfer?.types.includes("Files") && options.canEdit();
  root.addEventListener("dragover", event => {
    if (hasFiles(event)) {
      event.preventDefault();
      const gallery = event.target.closest?.(".picture-grid, .kind-widget .widget-empty");
      show(placeUnder(event.target)?.element || gallery);
    }
  });
  root.addEventListener("dragleave", event => !root.contains(event.relatedTarget) && show(null));
  root.addEventListener("drop", async event => {
    show(null);
    const place = hasFiles(event) ? placeUnder(event.target) : null;
    if (!place) {
      return;
    }
    event.preventDefault();
    const files = [...event.dataTransfer.files];
    if (place.problem) {
      toast(place.problem);
      return;
    }
    const { grid, row, column } = place;
    toast(files.length > 1 ? `Загружаю файлы: ${files.length}…` : "Загружаю файл…");
    const added = [];
    const { problems, notes } = await options.uploadAll(files, (saved, index) =>
      added.push({ name: files[index].name, target: saved.target }));
    // Somebody may have changed the row while the files were on their way.
    const now = grid.findRow(row);
    const isKept = added.length && now
      && grid.saveCell(now, column, writeFiles([...fileLinks(now.cells[grid.table.columns.indexOf(column)] || ""), ...added]));
    toast([...problems, ...notes, isKept ? `В «${column.name}» добавлено файлов: ${added.length}` : added.length
      ? "Строку изменили: файл не записан, повторите" : ""].filter(Boolean).join(". "));
  });
}
