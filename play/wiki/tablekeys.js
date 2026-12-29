// Ctrl+/ over several rows of a table opens their change (spec WK-05, block B1). The rows are the ticked ones or those of the chosen cells;
// the change itself is the bar of the table (tablerow.js).
const CHOSEN_CELLS = "td.is-in-range";

export function addTableKeys(root) {
  root.addEventListener("keydown", event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.code !== "Slash") {
      return;
    }
    const box = event.target.closest(".table-box");
    const grid = box?.grid;
    if (!grid?.canEdit || event.target.closest("input:not([type=checkbox]), textarea, [contenteditable=true]")) {
      return;
    }
    if (!grid.selected.size) {
      const rows = new Set([...box.querySelectorAll(CHOSEN_CELLS)].map(cell => Number(cell.dataset.row)).filter(Boolean));
      if (!rows.size) {
        return;
      }
      rows.forEach(row => grid.selected.add(row));
      grid.draw();
    }
    event.preventDefault();
    event.stopPropagation();
    box.querySelector(".bulk-bar button")?.click();
  }, true);
}
