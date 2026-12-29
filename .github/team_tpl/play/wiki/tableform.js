// The form of a table and a plain field for a value of a column. grid is the open table (tableview.js).
import { button, make, toast } from "./dom.js";
import { drawBuilder } from "./formbuilder.js";
import { createForm, formClosed, formHead, formSign, formThanks } from "./formfill.js";
import { formForOutsiders, readForm } from "./forms.js";
import { shareDialog } from "./formshare.js";
import { state } from "./state.js";
import { chipClass } from "./tablecells.js";
import { CHOICE_TYPES, formatValue } from "./table.js";

// A plain field for a value of a column. read() gives the value.
export function fieldFor(grid, column, value = "") {
  if (CHOICE_TYPES.includes(column.type) && column.options.length && column.type !== "multi") {
    const select = make("select", { "aria-label": column.name }, make("option", { value: "", text: "Не выбрано" }),
      column.options.map(option => make("option", { value: option, text: option })));
    select.value = value;
    return { element: select, read: () => select.value };
  }
  if (column.type === "multi" && column.options.length) {
    const chosen = new Set(String(value).split(",").map(part => part.trim()));
    const boxes = column.options.map(option => make("input", { type: "checkbox", value: option, checked: chosen.has(option) }));
    return { element: make("div", { class: "choice-list", role: "group", "aria-label": column.name }, boxes.map((box, index) =>
      make("label", { class: "choice" }, box, make("span", { class: `chip ${chipClass(column.options[index], column)}`,
        text: column.options[index] })))),
    read: () => boxes.filter(box => box.checked).map(box => box.value).join(", ") };
  }
  if (column.type === "checkbox") {
    const box = make("input", { type: "checkbox", "aria-label": column.name, checked: /x|да/i.test(value) });
    return { element: box, read: () => box.checked };
  }
  const isPeople = column.type === "person" || column.type === "relation";
  const input = make(column.type === "text" && grid.table.columns[0] !== column ? "textarea" : "input",
    { "aria-label": column.name, rows: "2",
    type: { date: "date", number: "text", email: "email", phone: "tel" }[column.type],
    inputmode: column.type === "number" ? "decimal" : null,
    list: isPeople ? `known-${column.name}` : null });
  input.value = value;
  const names = isPeople ? grid.knownNames(column) : [];
  return { element: isPeople ? make("span", { class: "with-list" }, input,
    make("datalist", { id: `known-${column.name}` }, names.map(name =>
    make("option", { value: name })))) : input, read: () => input.value.trim() };
}

// What was typed and sent, by the place of the form: the page may be drawn anew around it.
const KEPT = new Map();
// The form on the page of its table.
export function drawForm(grid) {
  const { table, view, canEdit, memory } = grid;
  const form = readForm(table, view);
  const key = `${grid.options.path}#${table.name}/${view.name}`;
  const kept = KEPT.get(key) || KEPT.set(key, { draft: {}, isDone: false }).get(key);
  const isBuilt = grid.canShape && memory.isFormEdited;
  const tools = grid.canShape ? make("div", { class: "dash-tools" }, button(isBuilt ? "Готово" : "Изменить форму", () => {
    memory.isFormEdited = !isBuilt;
    grid.draw();
  }, { class: isBuilt ? "primary" : "quiet", icon: isBuilt ? "check" : "edit", data: { role: "form-edit" } }), button("Поделиться",
    () => shareDialog(grid).catch(problem => toast(problem.message)),
    { class: "quiet", icon: "share", data: { role: "form-share" } })) : null;
  if (isBuilt) {
    return make("div", {}, tools, drawBuilder(grid));
  }
  const again = () => {
    kept.isDone = false;
    grid.draw();
  };
  const body = [];
  if (form.isClosed) {
    body.push(formClosed(form));
  } else if (kept.isDone) {
    body.push(formThanks(form, again, form.isAgain ? null : button("К форме", again, { class: "quiet" })), formSign(form));
  } else {
    // Who may only read the page still answers when the form has a link.
    const shown = !canEdit && form.link ? formForOutsiders(form, { isMember: true }) : form;
    const place = { path: grid.options.path, name: table.name, view: view.name };
    const send = canEdit ? (answers, files) => (grid.isLinkedTable ? addHere(grid, form, answers) : grid.options.change("form_answer",
      { ...place, answers, files }))
      : (answers, files) => grid.options.call("form_send", { id: form.link, answers, files });
    const mayAnswer = canEdit || !!form.link;
    const { element } = createForm({ form: shown, namesOf: question => (question.column.name ? grid.knownNames(question.column)
      : state.people.map(person => person.name)),
      me: state.me?.name || "", draft: kept.draft, onSend: send, after() {
        kept.isDone = true;
        // The answer came back with a new text of the page, so another table may stand here by now.
        const boxes = [...document.querySelectorAll(".table-box")].filter(box => box.grid?.view?.kind === "form"
          && box.grid.table.name === table.name);
        (boxes.length ? boxes.map(box => box.grid) : [grid]).forEach(entry => entry.draw());
      } });
    if (!mayAnswer) {
      element.querySelectorAll("input, select, textarea, button").forEach(field => {
        field.disabled = true;
      });
    }
    body.push(element, mayAnswer ? null : make("small", { class: "soft", text: "Отвечать могут те, кому можно править страницу" }),
      formSign(form));
  }
  return make("div", {}, tools, make("div", { class: "form-view" }, ...formHead(form), ...body.filter(Boolean)));
}

// A view of a table of another page keeps the answer through the open page.
function addHere(grid, form, answers) {
  const values = Object.fromEntries(Object.entries(answers).map(([key, value]) => [key, formatValue(value,
    form.questions.find(question => question.key === key).column)]));
  if (!grid.addQuietly({ ...values, ...(form.respondent && !form.isAnonymous ? { [form.respondent]: state.me?.name || "" } : {}) })) {
    throw new Error("Ответ не записался");
  }
}
