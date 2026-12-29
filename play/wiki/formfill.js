// A form somebody fills: on the page of a table, in the sample of its author, by a link without a login (spec WK-03 «Формы»). It knows
// neither the table nor the wiki. form: readForm() or formForOutsiders() of core/forms.mjs; onSend(answers, files) keeps the answer.
import { button, icon, iconButton, make } from "./dom.js";
import { checkAnswers, MOST_FILES, openQuestions, pagesOfForm } from "./forms.js";
import { chipClass } from "./tablecells.js";
import { studioNow } from "./tabledata.js";

const FILE_BYTES = 1500000;
const INPUT_TYPES = { date: "date", email: "email", phone: "tel", link: "url" };
const HINTS = { link: "https://…", number: "0", item: "B-12", place: "Город или адрес" };
let formNumber = 0;

export const toBase64 = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
  reader.onerror = () => reject(new Error(`Не получилось прочитать «${file.name}»`));
  reader.readAsDataURL(file);
});

// One field: { element, read, focus }. onChange() runs after every change of the answer.
function drawField(question, { value, names, id, onChange, files }) {
  const { column, label, look, most, isLong } = question;
  if (column.type === "files") {
    return drawFiles(question, { files, onChange });
  }
  if (column.type === "checkbox") {
    const box = make("input", { type: "checkbox", "aria-label": label, checked: value === true, onchange: onChange });
    return { element: make("label", { class: "choice" }, box, make("span", { text: "Да" })), read: () => box.checked,
      focus: () => box.focus() };
  }
  if (["select", "status"].includes(column.type) && column.options.length && look === "menu") {
    const select = make("select", { "aria-label": label, onchange: onChange }, make("option", { value: "", text: "Не выбрано" }),
      column.options.map(option => make("option", { value: option, text: option })));
    select.value = value || "";
    return { element: select, read: () => select.value, focus: () => select.focus() };
  }
  if (["select", "status", "multi"].includes(column.type) && column.options.length) {
    const isMany = column.type === "multi";
    const chosen = new Set([value || []].flat());
    const boxes = column.options.map(option => make("input", { type: isMany ? "checkbox" : "radio", name: `${id}-choice`, value: option,
      checked: chosen.has(option) }));
    const read = () => (isMany ? boxes.filter(box => box.checked).map(box => box.value) : boxes.find(box => box.checked)?.value || "");
    const clear = isMany ? null : button("Сбросить", () => {
      boxes.forEach(box => {
        box.checked = false;
      });
      changed();
    }, { class: "quiet small", hidden: true });
    const follow = () => {
      const isFull = most > 0 && read().length >= most;
      boxes.forEach(box => {
        box.disabled = isFull && !box.checked;
      });
      if (clear) {
        clear.hidden = question.isNeeded || !read();
      }
    };
    const changed = () => {
      follow();
      onChange();
    };
    boxes.forEach(box => box.addEventListener("change", changed));
    follow();
    const list = make("div", { class: "form-choices" }, boxes.map((box, index) => make("label", { class: "choice" }, box,
      make("span", { class: `chip ${chipClass(column.options[index], column)}`, text: column.options[index] }))));
    const holder = isMany && look === "menu" ? make("details", { class: "form-menu" }, make("summary", { text: "Выбрать" }), list) : list;
    return { element: make("div", { role: "group", "aria-label": label }, holder, most ? make("small", { class: "soft",
      text: `Можно выбрать до ${most}` }) : null, clear),
      read, focus: () => boxes[0].focus() };
  }
  const isPeople = ["person", "relation"].includes(column.type);
  const input = make(isLong ? "textarea" : "input", { "aria-label": label, rows: isLong ? "4" : null, type: isLong ? null
    : INPUT_TYPES[column.type] || "text",
    inputmode: column.type === "number" ? "decimal" : null, placeholder: HINTS[column.type] || null, list: isPeople ? `${id}-names` : null,
      autocomplete: "on", oninput: onChange });
  input.value = value || "";
  return { element: isPeople ? make("span", { class: "with-list" }, input, make("datalist", { id: `${id}-names` },
    names.map(name => make("option", { value: name })))) : input,
    read: () => input.value.trim(), focus: () => input.focus() };
}

function drawFiles({ label }, { files, onChange }) {
  const list = make("div", { class: "file-list" });
  const problem = make("small", { class: "problem", role: "alert" });
  const chooser = make("input", { type: "file", multiple: true, "aria-label": label });
  const fill = () => list.replaceChildren(...files.map((file, index) => make("div", { class: "file-row" }, icon("file"), make("b",
    { text: file.name }),
    iconButton("close", `Убрать: ${file.name}`, () => {
      files.splice(index, 1);
      fill();
      onChange();
    }))));
  chooser.addEventListener("change", () => {
    const big = [...chooser.files].filter(file => file.size > FILE_BYTES);
    files.push(...[...chooser.files].filter(file => file.size <= FILE_BYTES).slice(0, MOST_FILES - files.length));
    problem.textContent = big.length ? `Больше 1,5 МБ: ${big.map(file => file.name).join(", ")}` : "";
    chooser.value = "";
    fill();
    onChange();
  });
  fill();
  return { element: make("div", { class: "form-files" }, chooser, list, problem), read: () => "", focus: () => chooser.focus() };
}

// draft: { answers, files, page } kept by the caller, so a redrawn page does not lose what was typed.
export function createForm({ form, namesOf = () => [], me = "", draft = {}, submitLabel = "", onSend, after = null }) {
  const id = `form-${++formNumber}`;
  draft.answers ||= {};
  draft.files ||= {};
  draft.page ||= 0;
  const pages = pagesOfForm(form.questions);
  const fields = new Map();
  const place = () => ({ now: studioNow(Date.now()), me });
  const problem = make("p", { class: "problem", role: "alert" });
  const steps = make("small", { class: "soft form-steps" });
  const back = button("Назад", () => turn(-1), { class: "quiet" });
  const send = make("button", { type: "submit", class: `primary form-send color-${form.color}` });

  const openNow = () => new Set(openQuestions(form, draft.answers, place()).map(question => question.key));
  // Pages where every question is closed are passed over.
  const shownPages = open => pages.map((page, index) => index).filter(index => pages[index].some(question => open.has(question.key)));
  function follow() {
    fields.forEach((field, key) => {
      draft.answers[key] = field.read();
    });
    const open = openNow();
    const known = shownPages(open);
    if (!known.includes(draft.page)) {
      draft.page = known.filter(index => index < draft.page).at(-1) ?? known[0] ?? 0;
    }
    form.questions.forEach(question => {
      const field = fields.get(question.key);
      const isHere = open.has(question.key) && pages[draft.page].includes(question);
      field.box.hidden = !isHere;
      // The title of a section goes with its first open question.
      if (field.section) {
        const inside = form.questions.slice(form.questions.indexOf(question));
        const end = inside.findIndex((entry, index) => index && (entry.section || entry.isPage));
        field.section.hidden = !inside.slice(0, end < 0 ? undefined : end).some(entry => open.has(entry.key)
          && pages[draft.page].includes(entry));
      }
    });
    const at = known.indexOf(draft.page);
    back.hidden = at <= 0;
    steps.textContent = known.length > 1 ? `${at + 1} из ${known.length}` : "";
    send.textContent = at < known.length - 1 ? "Дальше" : submitLabel || form.button;
    return { open, known, at };
  }
  function turn(step) {
    const { known, at } = follow();
    draft.page = known[at + step] ?? draft.page;
    showProblem("");
    follow();
    element.scrollIntoView({ block: "nearest" });
  }
  function showProblem(words, key = "") {
    fields.forEach((field, name) => {
      field.note.textContent = name === key ? words : "";
      field.box.classList.toggle("is-wrong", name === key);
    });
    problem.textContent = words && !fields.has(key) ? words : "";
    if (fields.has(key)) {
      const index = pages.findIndex(page => page.some(question => question.key === key));
      if (index !== draft.page) {
        draft.page = index;
        follow();
      }
      fields.get(key).focus();
    }
  }
  // The first wrong answer of the open pages up to this one: { message, key } or null.
  function wrongAnswer(isWhole) {
    const kept = form.questions.filter(question => isWhole || pages.slice(0, draft.page + 1).some(page => page.includes(question)));
    try {
      checkAnswers({ ...form, questions: kept }, draft.answers, place(), { files: draft.files });
      return null;
    } catch (error) {
      return error;
    }
  }

  form.questions.forEach((question, index) => {
    draft.files[question.key] ||= [];
    const field = drawField(question, { value: draft.answers[question.key], names: namesOf(question), id: `${id}-${index}`,
      files: draft.files[question.key],
      onChange: () => {
        showProblem("");
        follow();
      } });
    const note = make("small", { class: "problem", role: "alert" });
    const section = question.section ? make("div", { class: "form-section" }, make("h3", { text: question.section }), question.about
      ? make("p", { class: "soft", text: question.about }) : null) : null;
    const box = make("div", { class: "form-question", data: { question: question.label } }, make("strong", { class: "form-label" },
      question.label,
      question.isNeeded ? make("span", { class: "form-needed", title: "Нужен ответ", text: " *" }) : null), question.help ? make("small",
        { class: "soft", text: question.help }) : null, field.element, note);
    fields.set(question.key, { ...field, box, note, section });
  });

  const element = make("form", { class: "form-fill", novalidate: true, onsubmit: async event => {
    event.preventDefault();
    const { known, at } = follow();
    const isLast = at === known.length - 1;
    const wrong = wrongAnswer(isLast);
    if (wrong) {
      showProblem(wrong.message, wrong.key);
      return;
    }
    if (!isLast) {
      turn(1);
      return;
    }
    send.disabled = true;
    showProblem("");
    try {
      const open = openNow();
      const files = {};
      for (const [key, list] of Object.entries(draft.files).filter(([name, entries]) => entries.length && open.has(name))) {
        files[key] = await Promise.all(list.map(async file => ({ name: file.name, data: await toBase64(file) })));
      }
      await onSend(Object.fromEntries(Object.entries(draft.answers).filter(([key, value]) => open.has(key) && value !== ""
        && !(Array.isArray(value) && !value.length))), files);
      Object.assign(draft, { answers: {}, files: {}, page: 0 });
      after?.();
    } catch (error) {
      showProblem(error.isOffline ? "Нет связи. Ответ не отправлен, он остался здесь" : error.message, error.details?.question
        || error.key);
    }
    send.disabled = false;
  } }, [...fields.values()].flatMap(field => [field.section, field.box]), problem, make("div", { class: "actions form-foot" }, steps, back,
    send));
  follow();
  return { element, follow };
}

export function formHead(form) {
  return [form.cover ? make("div", { class: `form-cover color-${form.cover}` }) : null, make("header", { class: "form-head" }, form.icon
    ? make("span", { class: "page-sign", text: form.icon }) : null,
    form.title ? make("h2", { text: form.title }) : null, form.text ? make("p", { text: form.text }) : null)];
}

export const formThanks = (form, onAgain, extra = null) => make("div", { class: "form-thanks", role: "status" }, icon("check"),
  make("strong", { text: form.thanks || "Спасибо, ответ записан" }),
  form.isAgain ? button("Ответить ещё раз", onAgain, { class: "quiet" }) : null, extra);
export const formSign = form => (form.sign ? make("footer", { class: "form-sign soft", text: form.sign }) : null);
export const formClosed = form => make("div", { class: "form-thanks" }, icon("lock"), make("strong", { text: "Форма закрыта" }),
  make("p", { class: "soft", text: "Новые ответы сейчас не принимают." }), formSign(form));
