// An empty page asks what it should be: a file, a template, words of the assistant (a table is offered by newbase.js beside it).
import { call } from "./api.js";
import { chooseFiles } from "./asks.js";
import { button, icon, make, openDialog, toast } from "./dom.js";
import { drawSign } from "./signview.js";
import { folderOf, problemText } from "./state.js";
import { unfold } from "./transfer.js";

const FILES = ".md,.markdown,.txt,.html,.htm,.csv,.tsv,.docx";
const isBlank = row => ["blank", "frontmatter"].includes(row.kind) || (row.kind === "heading" && row.level === 1)
  || (row.kind === "paragraph" && !row.value.trim());

// options: { page, canEdit(), help(row) }
export function addStartPanel(editor, { page, canEdit, help }) {
  const box = make("div", { class: "page-start", hidden: true, role: "group", "aria-label": "Начать страницу", data: { role: "page-start" } });

  // The title somebody has typed stays, the rest of the text comes in.
  function put(text) {
    const title = editor.allRows().find(row => row.kind === "heading" && row.level === 1)?.value.trim();
    editor.remember();
    editor.setText(title && /^# .*$/m.test(text) ? text.replace(/^# .*$/m, () => `# ${title}`) : text);
    editor.changed();
    follow();
  }
  const attempt = async work => {
    try {
      await work();
    } catch (error) {
      toast(problemText(error));
    }
  };
  const fromFile = () => chooseFiles(FILES, false, ([file]) => attempt(async () => {
    const [part] = await unfold(file);
    if (part?.text === undefined) {
      throw new Error("В этом файле нет текста. Подойдут Markdown, HTML, CSV, Word");
    }
    put((await call("file_text", { name: part.name, text: part.text })).text);
  }));

  function fromTemplate() {
    const list = make("div", { class: "result-list" }, make("p", { class: "soft", text: "Загружаю…" }));
    const opened = openDialog("Шаблон для этой страницы", make("div", { class: "dialog-body" }, list));
    attempt(async () => {
      const { templates } = await call("templates", { folder: folderOf(page.path) });
      list.replaceChildren(...templates.filter(entry => entry.id !== "empty").map(entry => make("button", { type: "button", class: "result",
        data: { template: entry.id }, onclick: () => attempt(async () => {
          opened.close();
          put((await call("template_text", { template: entry.id, title: page.title })).text);
        }) }, make("span", { class: "result-title" }, entry.icon ? drawSign(entry.icon, entry.id) : icon("page"), make("b", { text: entry.title })))));
    });
  }
  box.append(make("span", { class: "soft", text: "Начать:" }),
    button("Из файла", fromFile, { class: "quiet small", icon: "file", data: { role: "start-file" } }),
    button("Шаблон", fromTemplate, { class: "quiet small", icon: "star", data: { role: "start-template" } }),
    button("Мурка", () => {
      const row = editor.shownRows().find(entry => editor.isText(entry) && entry.kind === "paragraph") || editor.shownRows().pop();
      if (!editor.isText(row) || row.kind !== "paragraph") {
        editor.addBelow(row);
      }
      help(editor.shownRows().pop());
    }, { class: "quiet small", icon: "murka", data: { role: "start-helper" } }));
  function follow() {
    box.hidden = !canEdit() || !editor.allRows().every(isBlank);
  }
  follow();
  return { element: box, follow };
}
