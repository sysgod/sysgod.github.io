// A row in the archive (spec WK-06): a ticked column with the word "archive" hides it from every view but the ones that show the archive.
// The same column the rules of a table fill (core/automation.mjs), so both see the same archive.
import { toast } from "./dom.js";
import { addColumn, parseTable, readValue, setAbout, setRow } from "./table.js";
import { archiveColumn, rowTitle } from "./tabledata.js";

const NAME = "В архиве";

function change(raw, row, on) {
  const known = archiveColumn(parseTable(raw));
  const ready = known ? raw : setAbout(addColumn(raw, { name: NAME, type: "checkbox", options: [] }), NAME, { archive: true });
  return setRow(ready, row, { [known?.name || NAME]: on ? "[x]" : "[ ]" });
}

export function archiveEntry(grid, row) {
  const column = archiveColumn(grid.table);
  const isArchived = !!column && !!readValue(row.cells[grid.table.columns.indexOf(column)], column);
  const put = on => grid.attempt(raw => change(raw, row.row, on));
  return { label: isArchived ? "Вернуть из архива" : "В архив", icon: "archive", role: "row-archive", run: () => {
    if (put(!isArchived)) {
      toast(isArchived ? `«${rowTitle(row)}» снова в таблице` : `«${rowTitle(row)}» в архиве. Показать архив: настройки вида`, { label: "Вернуть", run: () => put(isArchived) });
    }
  } };
}
