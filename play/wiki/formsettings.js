// The look and the rules of a form in the window of a view (spec WK-03 «Формы»). The questions stand on the form itself (formbuilder.js).
import { line } from "./asks.js";
import { make } from "./dom.js";
import { check } from "./columnsettings.js";
import { FORM_COLOURS } from "./forms.js";
import { selectOf } from "./tablecolumns.js";

const NEW_COLUMN = "\u0000new";
export const RESPONDENT = "Кто ответил";
const COVERS = [["", "Без обложки"], ...Object.entries(FORM_COLOURS)];

export function formFields(grid, view) {
  const field = (label, value, options = {}) => {
    const input = make(options.rows ? "textarea" : "input", { "aria-label": label, ...options });
    input.value = value || "";
    return input;
  };
  const people = grid.table.columns.filter(column => column.type === "person" && !column.isDeleted).map(column => [column.name,
    column.name]);
  const title = field("Заголовок формы", view.title, { placeholder: view.name });
  const text = field("Слова над формой", view.text, { rows: 2 });
  const cover = selectOf("Обложка", COVERS, view.cover);
  const submit = field("Слово на кнопке", view.button, { placeholder: "Отправить" });
  const color = selectOf("Цвет кнопки", Object.entries(FORM_COLOURS), view.color || "blue");
  const thanks = field("Слова после ответа", view.thanks, { rows: 2, placeholder: "Спасибо, ответ записан" });
  const again = check("Кнопка «Ответить ещё раз»", !!view.again);
  const copy = check("Тот, кто отвечает после входа, может получить копию письмом", !!view.copy);
  const sign = field("Подпись внизу", view.sign, { placeholder: "Без подписи" });
  const respondent = selectOf("Записать, кто ответил", [["", "Не записывать"], ...people, [NEW_COLUMN, `Новая колонка «${RESPONDENT}»`]],
    view.respondent);
  const anonymous = check("Ответы без имени: ни в таблице, ни в истории", !!view.anonymous);
  const own = selectOf("Свои прошлые ответы", [["", "Не показывать"], ["view", "Можно посмотреть"], ["edit", "Можно изменить"]], view.own);
  const isOpen = check("Принимать ответы", view.access !== "closed");
  const ownLine = line("Свои прошлые ответы", own);
  const follow = () => {
    respondent.disabled = anonymous.input.checked;
    ownLine.hidden = anonymous.input.checked || !respondent.value;
  };
  [respondent, anonymous.input].forEach(input => input.addEventListener("change", follow));
  follow();
  return { element: make("div", { class: "form-lines" }, line("Заголовок формы", title), line("Слова над формой", text),
    make("div", { class: "date-pair" }, line("Слово на кнопке", submit), line("Цвет кнопки", color)), line("Слова после ответа", thanks),
      again.element, isOpen.element,
    make("details", { class: "more-settings", open: !!(view.anonymous || view.respondent || view.copy) }, make("summary",
      { text: "Кто отвечает и подпись" }), line("Записать, кто ответил", respondent), anonymous.element, ownLine, copy.element,
      line("Обложка", cover), line("Подпись внизу", sign))),
  read: () => ({ questions: null, newColumn: !anonymous.input.checked && respondent.value === NEW_COLUMN ? RESPONDENT : "",
    view: { title: title.value.trim(), text: text.value.replace(/\s*\n\s*/g, " ").trim(), cover: cover.value, button: submit.value.trim(),
      color: color.value === "blue" ? "" : color.value,
      thanks: thanks.value.replace(/\s*\n\s*/g, " ").trim(), again: again.input.checked, copy: copy.input.checked, sign: sign.value.trim(),
        anonymous: anonymous.input.checked,
      respondent: anonymous.input.checked ? "" : respondent.value === NEW_COLUMN ? RESPONDENT : respondent.value, own: ownLine.hidden ? ""
        : own.value,
      access: isOpen.input.checked ? "" : "closed" } }) };
}
