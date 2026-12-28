// A page that is a row of a table on the page above it shows the values of that row under its title, as in the table itself.
import { make } from "./dom.js";
import { resolveTarget } from "./markdown.js";
import { pageAddress } from "./render.js";
import { folderOf } from "./state.js";
import { readTables } from "./sources.js";
import { titleTarget } from "./table.js";
import { drawFields } from "./tablerow.js";
import { createTable } from "./tableview.js";

// options are those of a linked table. Returns an element at once; it stays empty when the page is no row.
export function drawRowProps(page, options) {
  const box = make("section", { class: "row-props", hidden: true });
  const parent = `${folderOf(page.path)}.md`;
  const leadsHere = row => {
    const target = titleTarget(row.cells[0] || "");
    return target && resolveTarget(target, parent)?.path.toLowerCase() === page.path.toLowerCase();
  };
  const show = table => {
    let fields = null;
    const raw = `\`\`\`linked [[${parent}#${table.name}]]\nview Таблица: table\n\`\`\`\n`;
    createTable({ kind: "linked", raw }, { ...options, isLinked: true, onChange: () => {}, key: `row of ${table.name}`, onDraw(grid) {
      const find = () => grid.table.rows.find(leadsHere);
      if (!find()) {
        return;
      }
      if (fields) {
        fields.fill();
        return;
      }
      fields = drawFields(grid, find);
      box.replaceChildren(fields.element, make("a", { class: "soft", href: pageAddress(parent),
        text: `Строка таблицы «${table.name || "Таблица"}»` }));
      box.hidden = false;
    } });
  };
  // Such a row leads here by its name, so the table's page is among those that link to this one.
  if ((page.backlinks || []).some(link => link.path.toLowerCase() === parent.toLowerCase())) {
    readTables(parent).then(tables => {
      const table = tables.find(entry => entry.rows.some(leadsHere));
      if (table) {
        show(table);
      }
    }).catch(() => {});
  }
  return box;
}
