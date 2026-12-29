// Windows of the wiki: search, new page, move, conflicts, both texts of a refused save.
import { ApiError, call, recall } from "./api.js";
import { findPages, folderTitle, state } from "./state.js";
import { button, confirmDialog, icon, make, openDialog, toast } from "./dom.js";
import { diffLines, patchText } from "./lines.js";
import { pageAddress } from "./render.js";
import { signWords } from "./signs.js";

const go = address => {
  location.hash = address;
};
const formLine = (label, input, note) => make("label", { class: "form-line" }, make("span", { text: label }), input, note || null);

export const problemText = error => (error instanceof ApiError ? error.message : "Что-то сломалось на странице. Обновите её.");

export function marked(text, marks) {
  const nodes = [];
  let at = 0;
  for (const [start, end] of marks) {
    nodes.push(document.createTextNode(text.slice(at, start)), make("mark", { text: text.slice(start, end) }));
    at = end;
  }
  return [...nodes, document.createTextNode(text.slice(at))];
}

// Chooses one page: resolves with { path, title } or null.
export function openPagePick(title) {
  return new Promise(resolve => {
    let chosen = null;
    const input = make("input", { type: "search", placeholder: "Название страницы", "aria-label": "Название страницы",
      autocomplete: "off" });
    const list = make("div", { class: "results", role: "list" });
    let number = 0;
    const show = async () => {
      const mine = ++number;
      const pages = await findPages(input.value).catch(() => []);
      if (mine !== number) {
        return;
      }
      list.replaceChildren(...pages.slice(0, 12).map(page => make("button", { type: "button", class: "result", onclick: () => {
        chosen = page;
        opened.close();
      } }, make("span", { class: "result-title" }, icon("page"), make("b", { text: page.title })), make("small", { text: page.folder }))));
    };
    input.addEventListener("input", show);
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        list.querySelector("button")?.click();
      }
    });
    const opened = openDialog(title, make("div", { class: "dialog-body search-body" }, input, list), { onclose: () => resolve(chosen) });
    input.focus();
    show();
  });
}

const fileName = title => title.trim().replace(/[\\/:*?"<>|#%\r\n]+/g, "").replace(/\s+/g, "_").slice(0, 80);

export async function openNewPage({ folder = "StudioDocs", folders = [], template: wanted = "", language, onDone }) {
  const title = make("input", { "aria-label": "Название", placeholder: "Например: Экономика событий", required: true });
  const place = make("input", { "aria-label": "Папка", value: folder, list: "wiki-folders" });
  const options = make("datalist", { id: "wiki-folders" }, folders.map(entry => make("option", { value: entry.path, label: entry.name })));
  const template = make("select", { "aria-label": "Шаблон" }, make("option", { value: "empty", text: "Пустая страница" }));
  const preview = make("small", { class: "path-preview" });
  const problem = make("p", { class: "problem", role: "alert", hidden: true });
  const pathOf = () => `${place.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")}/${fileName(title.value) || "…"}.md`.replace(
    /^\//, "");
  const refresh = () => {
    preview.textContent = `Файл: ${pathOf()}`;
  };
  title.addEventListener("input", refresh);
  place.addEventListener("input", refresh);
  refresh();
  const save = async event => {
    event.preventDefault();
    if (!fileName(title.value)) {
      title.focus();
      return;
    }
    submit.disabled = true;
    try {
      const page = await call("create", { path: pathOf(), title: title.value.trim(), template: template.value,
        ...(template.value === wanted ? { language } : {}) });
      opened.close();
      onDone(page);
    } catch (error) {
      problem.textContent = problemText(error);
      problem.hidden = false;
      submit.disabled = false;
    }
  };
  const submit = make("button", { type: "submit", class: "primary", text: "Создать" });
  const opened = openDialog("Новая страница", make("form", { class: "dialog-body", onsubmit: save }, formLine("Название", title),
    formLine("Шаблон", template),
    formLine("Папка", place, options), preview, problem, make("div", { class: "actions" }, submit)));
  title.focus();
  const known = await call("templates", { folder }).catch(() => null);
  if (known) {
    template.replaceChildren(...known.templates.map(entry => make("option",
      { value: entry.id, text: `${signWords(entry.icon) ? `${signWords(entry.icon)} ` : ""}${entry.title}${
      entry.near ? " (для этой папки)" : entry.folder ? ` (${folderTitle(entry.folder)})` : ""}` })));
    template.value = wanted || "empty";
  }
}

export function openMove(page, onDone) {
  const path = make("input", { value: page.path, "aria-label": "Новый путь" });
  const problem = make("p", { class: "problem", role: "alert", hidden: true });
  const submit = make("button", { type: "submit", class: "primary", text: "Перенести" });
  const save = async event => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const answer = await call("move", { path: page.path, to: path.value.trim() });
      opened.close();
      const fixed = answer.fixed?.length ? `, ссылки поправлены в страницах: ${answer.fixed.length}` : "";
      const skipped = answer.skipped?.length ? `, не поправлены: ${answer.skipped.length}` : "";
      toast(`Страница теперь ${answer.path}${fixed}${skipped}`);
      onDone(answer);
    } catch (error) {
      problem.textContent = problemText(error);
      problem.hidden = false;
      submit.disabled = false;
    }
  };
  const opened = openDialog("Переименовать или перенести", make("form", { class: "dialog-body", onsubmit: save },
    formLine("Путь файла", path), make("p", { class: "soft",
      text: "Ссылки на эту страницу поправятся сами. Файл на диске переедет при следующей синхронизации." }), problem,
    make("div", { class: "actions" }, submit)));
  path.focus();
  const start = page.path.lastIndexOf("/") + 1;
  path.setSelectionRange(start, page.path.length - 3);
}

// ---------------- differences ----------------
export function patchView(patch) {
  const kinds = { "+": "is-new", "-": "is-old", "@": "is-place" };
  return make("div", { class: "patch" }, patch.split("\n").map(line =>
    make("div", { class: kinds[line[0]] || "", text: line[0] === "@" ? line.replace(/@@/g, "").trim() : line || " " })));
}

// ---------------- two texts ----------------
// Resolves with the text to save, or null. sides: { mine: {label, text}, theirs: {label, text} }
export function chooseText(title, explanation, sides, labels) {
  return new Promise(resolve => {
    let answer = null;
    const area = make("textarea", { class: "raw", "aria-label": "Общий текст", hidden: true, spellcheck: "false" });
    const finish = value => {
      answer = value;
      opened.close();
    };
    const patch = patchText(diffLines(sides.theirs.text, sides.mine.text));
    const difference = make("div", {}, make("p", { class: "legend" }, make("span", { class: "is-old", text: `− ${sides.theirs.label}` }),
      make("span", { class: "is-new", text: `+ ${sides.mine.label}` })),
      patchView(patch || " тексты одинаковы"));
    const combine = button("Соединить вручную", () => {
      if (area.hidden) {
        area.value = sides.mine.text;
        area.hidden = false;
        combine.querySelector("span").textContent = "Сохранить общий текст";
        combine.className = "primary";
        area.focus();
      } else {
        finish({ choice: "text", text: area.value });
      }
    }, { class: "quiet" });
    const opened = openDialog(title, make("div", { class: "dialog-body" }, make("p", { text: explanation }), difference, area,
      make("div", { class: "actions" }, button(labels.theirs, () => finish({ choice: "theirs", text: sides.theirs.text }),
        { class: "quiet" }), combine,
        button(labels.mine, () => finish({ choice: "mine", text: sides.mine.text }), { class: "primary" }))),
          { wide: true, onclose: () => resolve(answer) });
  });
}

export async function openConflict(id, onDone) {
  try {
    const conflict = await call("conflict_show", { id });
    const words = { edit: "Файл на ПК изменили, пока правка с сайта ждала записи.",
      trash: "Страницу убрали в корзину на сайте, а файл на ПК изменили.",
      create: "Страница создана на сайте, а на ПК уже есть другой файл с тем же именем." }[conflict.kind] || "";
    const chosen = await chooseText(conflict.path, `${words} Сами мы ничего не затёрли: выберите, какой текст верный.`,
      { mine: { label: `на сайте (${conflict.author})`, text: conflict.site }, theirs: { label: "в файле на ПК", text: conflict.disk } },
        { mine: "Оставить сайт", theirs: "Оставить файл" });
    if (!chosen) {
      return;
    }
    const choice = { mine: "site", theirs: "disk", text: "text" }[chosen.choice];
    await call("conflict_resolve", { id, choice, ...(choice === "text" ? { text: chosen.text } : {}) });
    toast("Конфликт решён");
    onDone();
  } catch (error) {
    toast(problemText(error));
  }
}
