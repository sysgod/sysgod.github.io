// The menus of own blocks: writing one, taking a ready one, a look of the studio's own for a table, putting a block into the library
// (spec WK-05, block B1).
import { isLibraryPage } from "./customblock.js";
import { openCustomEditor, openLibrary, putInLibrary, tablesOnPage } from "./customeditor.js";
import { readCustom, writeCustom } from "./customcode.js";
import { toast } from "./dom.js";
import { resolveTarget } from "./markdown.js";
import { pageAddress } from "./render.js";
import { newRow } from "./rows.js";
import { go, problemText } from "./state.js";
import { parseTable } from "./table.js";

const customRow = value => newRow({ kind: "widget", name: "custom", fence: "```", info: "custom" }, value);

// options: { path, canEdit(), pickPage, settle() -> the text of the page is saved }
export function addCustom(editor, options) {
  const tables = () => tablesOnPage(editor.allRows());
  const openEditor = (value, onSave, start = "") =>
    openCustomEditor({ path: options.path, value, tables: tables(), pickPage: options.pickPage, start, onSave });
  const write = async (row, value) => {
    editor.view.change(row, { value }, { isRedrawn: true });
    await options.settle();
  };
  const edit = row => openEditor(row.value, value => write(row, value));

  function ask(put, start = "", value = "") {
    openEditor(value, async next => {
      put([customRow(next)]);
      await options.settle();
    }, start);
  }

  // The table keeps its views; the block beside it draws the rows of the shown view in its own way.
  function ownView(row) {
    const table = parseTable(row.raw);
    const shown = row.element.querySelector(".view-tabs [aria-selected=true], .view-tabs .is-active")?.textContent.trim() || "";
    const view = table.views.find(entry => entry.name === shown)?.name || table.views[0]?.name || "";
    const putBelow = rows => {
      editor.remember();
      editor.insertAfter(row, ...rows);
      editor.arrange();
      editor.changed();
    };
    ask(putBelow, "view",
      writeCustom({ name: `${table.name || "Таблица"} по-своему`, tables: [{ page: "", title: "", name: table.name, view }] }));
  }

  async function toLibrary(row) {
    try {
      const created = await putInLibrary(row.value);
      toast("Блок лежит в библиотеке студии", { label: "Открыть", run: () => go(pageAddress(created.path)) });
    } catch (error) {
      toast(problemText(error));
    }
  }

  editor.customEntries = row => {
    if (["table", "database"].includes(row.kind) && parseTable(row.raw).name) {
      return [{ label: "Свой вид из кода…", icon: "code", role: "custom-view", run: () => ownView(row) }];
    }
    if (row.kind !== "widget" || row.name !== "custom") {
      return [];
    }
    const { source } = readCustom(row.value);
    return [source ? null : { label: "Код и просмотр…", icon: "code", role: "custom-edit", run: () => edit(row) },
      source || isLibraryPage(options.path) ? null : { label: "Положить в библиотеку", icon: "folder", role: "custom-library",
      run: () => toLibrary(row) },
      { label: row.attributes?.full ? "Показывать среди текста" : "На весь экран страницы", icon: "frame", role: "custom-full",
        run: () => {
          row.element?.closest(".page")?.classList.remove("is-own-page");
          editor.view.change(row, { attributes: { ...row.attributes, full: !row.attributes?.full } }, { isRedrawn: true });
        } }].filter(Boolean);
  };
  // A block of the library is changed on its own page: the change is seen everywhere.
  const open = row => {
    const { source } = readCustom(row.value);
    if (source) {
      go(pageAddress(resolveTarget(source, options.path)?.path || source));
    } else {
      edit(row);
    }
  };
  return { edit, open, ask, askLibrary: put => openLibrary({ path: options.path, tables: tables(), async onPlace(row) {
    put([row]);
    await options.settle();
  } }) };
}
