// What the rules of a table leave to this person (spec WK-06, core/table_rules.mjs limitsOf): some columns only to read, no new columns and
// views, or only rows of one's own. The service holds the rules, the page does not offer what it would refuse.
import { make, toast } from "./dom.js";

export function limitGrid(grid) {
  const { onlyRows = "", limits = () => null } = grid.options;
  const own = limits()?.find(entry => entry.name.toLowerCase() === (grid.table.name || "").toLowerCase()) || null;
  const closed = Object.keys(own?.columns || {}).filter(name => own.columns[name] === "view");
  const isShaped = !onlyRows && !own?.isLocked && !Object.keys(own?.columns || {}).length;
  grid.canShape = grid.canShape && isShaped;
  grid.isClosedColumn = column => {
    const isClosed = own?.isLocked || closed.includes(column.name);
    if (isClosed) {
      toast(`«${column.name}» вам открыта только для чтения`);
    }
    return isClosed;
  };
  grid.limitWords = own?.isLocked ? "Эта таблица вам открыта только для чтения" : onlyRows === "add"
    ? "Вы добавляете строки и видите только свои"
    : own?.isCut ? "Часть этой таблицы вам закрыта: итоги считаются по тому, что видно" : "";
}
export const limitLine = grid =>
  (grid.limitWords ? make("p", { class: "soft table-limits", data: { role: "table-limits" }, text: grid.limitWords }) : null);
