// Parts of the screens «Управление» and «Программы и ключи» (spec WK-07): tabs, tables, numbers, a secret that is shown once, a choice of
// places.
import { call } from "./api.js";
import { line } from "./asks.js";
import { openPagePick } from "./dialogs.js";
import { button, iconButton, make, openDialog, timeText, toast } from "./dom.js";
import { chooseFolder } from "./folderpick.js";
import { soft } from "./screens.js";
import { drawCrumbs } from "./side.js";
import { copyText, parts, problemText } from "./state.js";
import { saveText } from "./transfer.js";

export const say = error => toast(problemText(error));
export const LEVEL_WORDS = { view: "только читает", comment: "читает и комментирует", edit: "читает и пишет" };
export const dayOf = time => (time ? timeText(time).split(",")[0] : "");

// tabs: { name: { label, draw(box, redraw) } }. Every tab has an address of its own.
export async function openDesk({ address, title, note, tabs, value, isCurrent }) {
  document.title = title;
  drawCrumbs("", title);
  const name = Object.hasOwn(tabs, value) ? value : "";
  const box = make("div", { class: "desk-body" });
  const list = Object.entries(tabs).map(([key, tab]) => make("a", { href: `#/${address}${key && `/${key}`}`, text: tab.label,
    "aria-current": key === name ? "page" : null, data: { desk: key || "first" } }));
  parts.view.replaceChildren(make("div", { class: "home is-wide desk" }, make("h1", { text: title }), note ? soft(note) : null,
    make("nav", { class: "screen-tabs", "aria-label": `Разделы: ${title}` }, list), box));
  // On a phone the row of tabs is wider than the screen: the open one is always seen.
  list.find(link => link.ariaCurrent)?.scrollIntoView({ block: "nearest", inline: "center" });
  const draw = async () => {
    try {
      const fresh = make("div", { class: "desk-body" });
      await tabs[name].draw(fresh, draw);
      if (isCurrent()) {
        box.replaceChildren(...fresh.childNodes);
      }
    } catch (error) {
      box.replaceChildren(make("p", { class: "problem", role: "alert", text: problemText(error) }));
    }
  };
  await draw();
}

export const part = (title, note, ...children) => make("section", { class: "desk-part" }, make("h2", { text: title }),
  note ? soft(note) : null, ...children);
export const tile = (label, value, note = "") => make("div", { class: "desk-tile" }, make("small", { text: label }),
  make("b", { text: String(value) }),
  note ? make("small", { text: note }) : null);

// columns: [[title, isNumber]]; cells are text or elements.
export function drawTable(columns, rows, nothing) {
  if (!rows.length) {
    return soft(nothing);
  }
  const head = make("tr", {},
    columns.map(([title, isNumber]) => make("th", { class: isNumber ? "is-number" : null, scope: "col", text: title })));
  const body = rows.map(cells => make("tr", {},
    cells.map((cell, index) => make("td", { class: columns[index][1] ? "is-number" : null, data: { label: columns[index][0] } },
    cell instanceof Node ? cell : String(cell ?? "")))));
  return make("div", { class: "table-scroll desk-table" }, make("table", {}, make("thead", {}, head), make("tbody", {}, body)));
}

export const csvButton = (operation, given, name) => button("Файлом", async () => {
  try {
    const { csv } = await call(operation, { ...given(), format: "csv" });
    saveText(`\ufeff${csv}`, `${name}.csv`, "text/csv");
  } catch (error) {
    say(error);
  }
}, { class: "quiet small", icon: "download", data: { role: `csv-${operation}` } });

export const pick = (label, options, value, onPick) => {
  const select = make("select", { "aria-label": label, onchange: () => onPick?.(select.value) },
    Object.entries(options).map(([key, text]) => make("option", { value: key, text })));
  select.value = String(value);
  return select;
};
export const tick = (label, isOn, onchange, role = "") => {
  const input = make("input",
    { type: "checkbox", checked: isOn, onchange: () => onchange?.(input.checked, input), data: role ? { role } : {} });
  return Object.assign(make("label", { class: "scope" }, input, make("span", { text: label })), { input });
};

// A secret leaves the service once: the window does not close by a press beside it, only by its button.
export function showSecret(title, secret, note, more = []) {
  const field = make("input", { readonly: true, value: secret, "aria-label": title, class: "secret-field", data: { role: "secret" },
    onfocus: () => field.select() });
  const opened = openDialog(title, make("div", { class: "dialog-body" }, make("p", { text: note }), field, ...more,
    make("div", { class: "actions" },
      button("Скопировать", () => copyText(secret, "Скопировано"), { class: "primary", icon: "copy", data: { role: "copy-secret" } }),
      button("Я сохранил, закрыть", () => opened.close(), { class: "quiet", data: { role: "secret-done" } }))));
  return opened;
}

// Pages and folders a key or a program may enter. Nothing chosen: everywhere the person may.
export function choosePlaces(start = [], words = "Везде, где можно мне") {
  const chosen = start.map(place => place.path).filter(Boolean);
  const list = make("div", { class: "chosen-places" });
  const add = path => {
    if (path && !chosen.includes(path)) {
      chosen.push(path);
      draw();
    }
  };
  const draw = () => list.replaceChildren(...(chosen.length ? chosen.map(path => make("span", { class: "place-chip", title: path },
    make("span", { text: path.split("/").pop().replace(/\.md$/i, "").replaceAll("_", " ") }), iconButton("close", `Убрать ${path}`, () => {
      chosen.splice(chosen.indexOf(path), 1);
      draw();
    }))) : [soft(words)]));
  draw();
  const element = make("div", { class: "form-line" }, make("span", { text: "Где работает" }), list, make("div", { class: "actions chips" },
    button("Страница", async () => add((await openPagePick("Какая страница?"))?.path),
      { class: "quiet small", icon: "page", data: { role: "place-page" } }),
    button("Папка", async () => add(await chooseFolder("Какая папка?")),
      { class: "quiet small", icon: "folder", data: { role: "place-folder" } })));
  return { element, value: () => [...chosen] };
}
export const daysField = (value, most) => {
  const input = make("input", { type: "number", min: 1, max: most, value, "aria-label": "Сколько дней работает" });
  return { input, element: line("Сколько дней работает", input, `Не дольше ${most}. За неделю до конца придёт напоминание.`) };
};
