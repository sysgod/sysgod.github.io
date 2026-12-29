// "Which folder": the folders of the studio by the words of their names. Resolves with the path ("" is the root) or null.
import { icon, make, openDialog } from "./dom.js";
import { state } from "./state.js";

const SHOWN = 60;

export function chooseFolder(title, { canRoot = false } = {}) {
  return new Promise(resolve => {
    let chosen = null;
    const field = make("input", { type: "search", placeholder: "Название папки", "aria-label": "Название папки", autocomplete: "off" });
    const list = make("div", { class: "results", role: "list" });
    const take = path => () => {
      chosen = path;
      opened.close();
    };
    const show = () => {
      const typed = field.value.trim().toLowerCase();
      const found = state.folders.filter(folder => `${folder.name} ${folder.path}`.toLowerCase().includes(typed)).slice(0, SHOWN);
      list.replaceChildren(
        ...(canRoot && !typed
          ? [make("button", { type: "button", class: "result", onclick: take("") }, icon("home"),
            make("b", { text: "Корень студии" }))] : []),
        ...found.map(folder =>
          make("button", { type: "button", class: "result", data: { folder: folder.path }, onclick: take(folder.path) },
          make("span", { class: "result-title" }, icon("folder"), make("b", { text: folder.name })),
          make("small", { text: folder.path }))));
    };
    field.addEventListener("input", show);
    field.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        list.querySelector("button")?.click();
      }
    });
    const opened = openDialog(title, make("div", { class: "dialog-body search-body" }, field, list), { onclose: () => resolve(chosen) });
    show();
    field.focus();
  });
}
