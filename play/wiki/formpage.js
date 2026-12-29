// A form by its link: for anybody or for the studio after the login (spec WK-03 «Формы»). It asks only the public operations of the form;
// all words go in as text. The same page stands in a frame on another site.
import { call, readToken } from "./api.js";
import { button, make, toast } from "./dom.js";
import { createForm, formClosed, formHead, formSign, formThanks } from "./formfill.js";

const app = document.getElementById("app");
const frame = (form, ...children) => {
  app.className = "form-page";
  app.replaceChildren(make("main", { class: "form-view" }, ...formHead(form), ...children.filter(Boolean)));
};

function answerWords(question, value) {
  return question.column.type === "checkbox" ? /x/i.test(value) ? "Да" : "Нет" : value || "Без ответа";
}

export async function openFormPage(id, { showLogin }) {
  let form;
  try {
    form = await call("form_open", { id });
  } catch (error) {
    if (error.details?.reason === "team" && !readToken()) {
      showLogin(error.message);
      return;
    }
    throw error;
  }
  document.title = form.title;
  const namesOf = () => form.people || [];

  async function showMine() {
    const mine = await call("form_mine", { id }).catch(error => ({ answers: [], problem: error.message }));
    const list = mine.answers.map(answer => make("section", { class: "form-answer" }, make("dl", {},
      form.questions.filter(question => answer.answers[question.key]).flatMap(question =>
      [make("dt", { text: question.label }), make("dd", { text: answerWords(question, answer.answers[question.key]) })])),
    mine.can_edit ? button("Изменить", () => change(answer), { class: "quiet", icon: "edit" }) : null));
    frame(form, make("h3", { text: "Мои ответы" }), ...(list.length ? list : [make("p", { class: "soft", text: mine.problem
      || "Вы ещё не отвечали" })]),
      button("К форме", show, { class: "quiet" }));
  }
  function change(answer) {
    // Files of an old answer stay as they are, so they are not asked again.
    const kept = { ...form, questions: form.questions.filter(question => question.column.type !== "files") };
    const answers = Object.fromEntries(kept.questions.map(question => {
      const value = answer.answers[question.key];
      return [question.key, question.column.type === "multi" ? value.split(",").map(part => part.trim()).filter(Boolean)
        : question.column.type === "checkbox" ? /x/i.test(value) : value];
    }));
    const { element } = createForm({ form: kept, namesOf, me: form.me, draft: { answers }, submitLabel: "Сохранить", after: showMine,
      onSend: given => call("form_change", { id, row: answer.row, mark: answer.mark, answers: given }) });
    frame(form, element, button("Не менять", showMine, { class: "quiet" }));
  }
  const mineButton = () => (form.own && form.me ? button("Мои ответы", showMine, { class: "quiet" }) : null);
  function show() {
    if (form.isClosed) {
      frame(form, formClosed(form), mineButton());
      return;
    }
    const copy = make("input", { type: "checkbox", data: { role: "form-copy" } });
    const send = async (answers, files) => {
      const { copy_problem: problem } = await call("form_send", { id, answers, files, ...(copy.checked ? { copy: true } : {}) });
      if (problem) {
        toast(`Ответ записан. Копия не ушла: ${problem}`);
      }
    };
    const { element } = createForm({ form, namesOf, me: form.me, onSend: send,
      after: () => frame(form, formThanks(form, show, mineButton()), formSign(form)) });
    const signed = form.isAnonymous ? "Ответ без имени" : form.isSigned && form.me ? `Ответ запишется от имени: ${form.me}` : "";
    frame(form, element, form.can_copy ? make("label", { class: "choice" }, copy, make("span", { text: "Прислать копию мне на почту" })) : null, signed ? make("small", { class: "soft form-signed", text: signed }) : null, mineButton(), formSign(form));
  }
  show();
}
