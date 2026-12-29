// The developer mode (spec WK-07): numbers of the page, its blocks, bases and views for programs, each copied by one press. Off until a
// person turns
// it on, on this device only; nothing on the page changes for anybody else.
import { call } from "./api.js";
import { button, make, openDialog, toast } from "./dom.js";
import { soft } from "./screens.js";
import { copyText, problemText, state } from "./state.js";

const NAME = "wiki_dev";
export const isDev = () => localStorage.getItem(NAME) === "1";
export function devSwitch() {
  const input = make("input", { type: "checkbox", checked: isDev(), data: { role: "dev-mode" }, onchange: () => {
    localStorage.setItem(NAME, input.checked ? "1" : "");
    toast(input.checked ? "В меню страницы появился пункт «Для программ»" : "Режим разработчика выключен");
  } });
  return make("label", { class: "scope" }, input,
    make("span", { text: "Режим разработчика: номера страниц, блоков, таблиц и видов в меню страницы" }));
}

const copyLine = (label, value, role) => make("div", { class: "list-row" },
  make("div", { class: "desk-words" }, make("small", { text: label }), make("code", { text: value, data: { role } })),
  button("Скопировать", () => copyText(value, "Скопировано"), { class: "quiet small", icon: "copy", data: { copy: role } }));

export async function devDialog(page) {
  const box = make("div", { class: "rows" }, soft("Загружаю…"));
  openDialog("Для программ", make("div", { class: "dialog-body" }, box), { wide: true });
  try {
    const { blocks, page_id: id } = await call("blocks", { path: page.path, limit: 200 });
    const tables = page.text.match(/^```table .+$/gm) || [];
    const schemas = await Promise.all(tables.slice(0, 20)
      .map(line => call("table_schema", { path: page.path, name: line.slice(9).trim() }).catch(() => null)));
    box.replaceChildren(copyLine("Путь страницы", page.path, "dev-path"), copyLine("Номер страницы", String(id), "dev-id"),
      copyLine("Версия", String(state.page?.rev || page.rev), "dev-rev"),
      ...schemas.filter(Boolean)
        .flatMap(schema => [copyLine("Таблица", schema.name, "dev-table"),
        ...schema.views.map(view => copyLine(`Вид таблицы «${schema.name}»`, view.name, "dev-view")),
        copyLine(`Колонки таблицы «${schema.name}»`, schema.columns.map(column => column.name).join(", "), "dev-columns")]),
      ...blocks.map(block => copyLine(`Блок: ${(block.words || block.text || block.kind || "").replace(/\s+/g, " ").slice(0, 60)}`,
        block.id, "dev-block")));
  } catch (error) {
    box.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
  }
}
