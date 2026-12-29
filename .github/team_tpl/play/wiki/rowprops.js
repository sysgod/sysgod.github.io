// A page that is a row of a table on the page above it shows the values of that row under its title, as the table arranges them.
import { button, make, toast } from "./dom.js";
import { readTemplates } from "./actions.js";
import { resolveTarget } from "./markdown.js";
import { pageAddress } from "./render.js";
import { readLayout } from "./rowlayout.js";
import { folderOf, problemText } from "./state.js";
import { readPage, readTables } from "./sources.js";
import { titleTarget } from "./table.js";
import { rowTitle } from "./tabledata.js";
import { layoutDialog } from "./tablelayout.js";
import { drawFields } from "./tablerow.js";
import { templateValues } from "./tabletemplates.js";
import { createTable } from "./tableview.js";

const bodyOf = text => text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^\s*# .*\n*/, "").trim();

// An empty page of a row: which template to take, or none.
function drawChoice(grid, find, { readText, putText }) {
  const templates = readTemplates(grid.table);
  if (!templates.length || !grid.canEdit || bodyOf(readText())) {
    return null;
  }
  const box = make("div", { class: "template-choice" }, make("small", { class: "soft", text: "Страница пустая. С чего начать?" }),
    templates.map(template =>
    button(template.name, async () => {
      try {
        const row = find();
        const values = templateValues(grid, template);
        delete values[grid.table.columns[0].name];
        const empty = Object.fromEntries(Object.entries(values).filter(([name]) => !row.cells[grid.table.columns.findIndex(column =>
          column.name === name)]));
        const text = template.page ? bodyOf((await readPage(grid.resolve(template.page))).text) : "";
        if (Object.keys(empty).length) {
          grid.saveCells(row, empty);
        }
        if (text && !bodyOf(readText())) {
          putText(text.replaceAll("{title}", rowTitle(row)).replaceAll("{date}", new Date(grid.place.now).toISOString().slice(0, 10)));
        }
        box.remove();
      } catch (error) {
        toast(problemText(error));
      }
    }, { class: "quiet small", icon: "page" })), button("Чистая", () => box.remove(), { class: "quiet small" }));
  return box;
}

// options are those of a linked table; editor: { readText(), putText(markdown) }. Returns an element at once; it stays empty when the page
// is no row.
export function drawRowProps(page, options, editor) {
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
      const words = readLayout(grid.table).options;
      const screen = box.closest(".page");
      for (const name of ["wide", "nocomments", "nobacklinks"]) {
        screen?.classList.toggle(`row-${name}`, !!words[name]);
      }
      if (fields) {
        fields.fill();
        return;
      }
      fields = drawFields(grid, find);
      box.replaceChildren(...[fields.element, make("div", { class: "actions is-start" }, make("a", { class: "soft",
        href: pageAddress(parent),
        text: `Строка таблицы «${table.name || "Таблица"}»` }), grid.canEdit ? button("Вид страницы", () => layoutDialog(grid),
          { class: "quiet small", icon: "settings" }) : null),
      drawChoice(grid, find, editor)].filter(Boolean));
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
