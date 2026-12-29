// The bar over a document: kind of the paragraph, looks, colours, link, a named person, a talk, proposals.
import { BLOCK_KINDS, SILENT_KINDS } from "./shared/doc_blocks.mjs";
import { element, iconButton, openDialog, openMenu } from "./dom.mjs";
import { collect } from "./blocks.mjs";
import { icon } from "./icons.mjs";
import { DOC_KEYS } from "./doc_keys.mjs";
import { KIND_ICONS } from "./doc_hints.mjs";

const LOOKS = [["bold", "Жирный (Ctrl + B)"], ["italic", "Курсив (Ctrl + I)"], ["underline", "Подчёркнутый (Ctrl + U)"],
  ["strike", "Зачёркнутый (Ctrl + Shift + X)"], ["code", "Код в строке (Ctrl + E)"]];

export function openDocKeys() {
  openDialog("Клавиши документа", element("dl", { class: "dockeys" }, DOC_KEYS.flatMap(([meaning, keys]) => [element("dt", {}, meaning),
    element("dd", {}, element("kbd", {}, keys))])));
}

// more(): entries of the last menu, they depend on where the document is open.
export function docBar(editor, { more = () => [] } = {}) {
  const act = run => event => {
    run(event.currentTarget);
  };
  const button = (name, label, run, attributes = {}) => iconButton(name, label, act(run), { "data-doc": name, ...attributes });
  const kind = element("button", { type: "button", class: "dockind", title: "Вид абзаца", "data-doc": "kind", "aria-haspopup": "menu",
    onclick: () => openMenu(kind, Object.entries(BLOCK_KINDS).filter(([name]) => !SILENT_KINDS.includes(name)).map(([name, label]) => ({
      name: `kind_${name}`, icon: KIND_ICONS[name], label, run: () => editor.setKind(name) }))) });
  const looks = LOOKS.map(([name, label]) => button(name, label, () => editor.toggleLook(name)));
  const suggest = button("suggest", "Предлагать правки, а не менять текст", () => {
    editor.save();
    editor.isSuggesting = !editor.isSuggesting;
    editor.showNote();
    show();
  });
  const writing = [kind, ...looks, button("palette", "Цвет букв и фона", target => editor.openColors(target)),
    button("link", "Ссылка (Ctrl + K)", () => editor.askLink()),
    button("person", "Человек или день (@)", () => editor.typeSign("@")),
    button("plus", "Вставить блок (/)", () => editor.typeSign("/"))];
  const talk = button("comment", "Обсудить выделенное (Ctrl + Alt + M)", () => editor.startTalk());
  const menu = iconButton("more", "Ещё", event => openMenu(event.currentTarget, [
    editor.canEdit && editor.touched.length ? { name: "docblock", icon: "grip", label: "Действия с блоком", hint: "Esc",
      run: () => editor.openBlockMenu(menu) } : null,
    ...more(), { name: "dockeys", icon: "help", label: "Клавиши документа", run: openDocKeys }]), { "data-doc": "more" });
  const bar = element("div", { class: "docbar", role: "toolbar", "aria-label": "Вид текста",
    // A press on the bar must not take the caret out of the text.
    onpointerdown: event => event.preventDefault(), onmousedown: event => event.preventDefault() }, ...writing, ...collect("docParts", editor), talk, suggest, menu);
  function show() {
    const { canEdit } = editor;
    [...writing, suggest].forEach(node => {
      node.hidden = !canEdit;
    });
    const { look } = editor;
    looks.forEach((node, index) => node.setAttribute("aria-pressed", String(!!look[LOOKS[index][0]])));
    suggest.setAttribute("aria-pressed", String(editor.isSuggesting));
    const kinds = new Set(editor.touched.map(block => block.kind));
    kind.replaceChildren(element("span", {}, kinds.size === 1 ? BLOCK_KINDS[[...kinds][0]] : kinds.size ? "Разные" : "Текст"),
      icon("down", 14));
  }
  editor.addEventListener("caret", show);
  editor.addEventListener("changed", show);
  show();
  return bar;
}
