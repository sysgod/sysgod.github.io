// The author's side of a form: questions, their order, conditions and sections (spec WK-03 «Формы»). grid is the open table (tableview.js).
import { draftInto } from "./tableai.js";
import { formDialog, line } from "./asks.js";
import { button, icon, iconButton, make, openDialog, openMenu, toast } from "./dom.js";
import { createForm, formHead, formSign, formThanks } from "./formfill.js";
import { isAskable, readForm } from "./forms.js";
import { check } from "./columnsettings.js";
import { followDrag } from "./tablebody.js";
import { selectOf } from "./tablecolumns.js";
import { viewDialog } from "./viewsettings.js";
import { parseWhere, writeWhere } from "./tabledata.js";
import { addColumn, CHOICE_TYPES, changeColumn, COLUMN_TYPES, writeWords } from "./table.js";

const NEW_QUESTIONS = [["Короткий ответ", { type: "text" }, "text"], ["Длинный ответ", { type: "text" }, "text", { long: true }],
  ["Выбор одного", { type: "select", options: ["Первый", "Второй"] }, "check"], ["Выбор нескольких", { type: "multi", options: ["Первый",
    "Второй"] }, "list"],
  ["Да или нет", { type: "checkbox" }, "check"], ["Число", { type: "number" }, "table"], ["Дата", { type: "date" }, "calendar"], ["Почта",
    { type: "email" }, "link"],
  ["Телефон", { type: "phone" }, "link"], ["Ссылка", { type: "link" }, "link"], ["Файл", { type: "files" }, "file"]];
const SIGNS = [["=", "равен"], ["!=", "не равен"], ["~", "содержит"], ["filled", "есть ответ"], ["empty", "нет ответа"]];

const wordsOf = question => ({ label: question.label === question.key ? "" : question.label, help: question.help, look: question.look
  && question.isLookSet ? question.look : "",
  long: question.isLong, most: question.most || "", when: question.when, section: question.section, about: question.about,
    page: question.isPage });

// The whole list goes into the view at once: order, needed answers and the words of every changed question.
function saveQuestions(grid, questions, changed = {}) {
  const view = grid.shared;
  return grid.replaceView(view.name, { ...view, ask: questions.map(question => question.key + (question.isNeeded ? "!" : "")) }, changed);
}

function freeColumn(table, wanted) {
  const names = table.columns.map(column => column.name.toLowerCase());
  let name = wanted;
  for (let number = 2; names.includes(name.toLowerCase()); number++) {
    name = `${wanted} ${number}`;
  }
  return name;
}

export function sampleDialog(grid) {
  const form = readForm(grid.table, grid.shared);
  const body = make("div", { class: "dialog-body form-sample" });
  const show = () => body.replaceChildren(...[make("p", { class: "note-line", text: "Так форму увидят. Ответ отсюда не записывается." }),
    ...formHead(form),
    createForm({ form, namesOf: question => grid.knownNames(question.column), onSend: async () => {},
      after: () => body.replaceChildren(formThanks(form, show)) }).element, formSign(form)]
    .filter(Boolean));
  show();
  openDialog("Проба формы", body, { wide: true });
}

// ---------------- the window of one question ----------------
function conditionFields(form, question) {
  const others = form.questions.slice(0, form.questions.findIndex(entry => entry.key === question.key)).filter(entry =>
    entry.column.type !== "files");
  let tree = null;
  try {
    tree = question.when ? parseWhere(question.when) : null;
  } catch {
    tree = { kind: "broken" };
  }
  const known = tree?.kind === "test" ? others.find(entry => entry.key.toLowerCase() === tree.column.toLowerCase()) : null;
  if (tree && !known) {
    // Several conditions at once are written in words, the window must not lose them.
    const text = make("input", { "aria-label": "Показывать, если", value: question.when });
    return { element: line("Показывать, если", text), read: () => text.value.trim() };
  }
  const which = selectOf("Показывать", [["", "Всегда"], ...others.map(entry => [entry.key, `Если «${entry.label}»`])], known?.key || "");
  const sign = selectOf("Условие", SIGNS, !known ? "=" : tree.value === "" ? tree.sign === "=" ? "empty" : "filled" : tree.sign);
  const place = make("span", { class: "test-value" });
  let value = make("input");
  const draw = (current = "") => {
    const source = others.find(entry => entry.key === which.value);
    const options = source?.column.type === "checkbox" ? ["да", "нет"] : source?.column.options || [];
    value = options.length ? selectOf("Ответ", options.map(option => [option, option]), current) : make("input", { "aria-label": "Ответ",
      value: current });
    sign.hidden = !which.value;
    place.hidden = !which.value || ["filled", "empty"].includes(sign.value);
    place.replaceChildren(value);
  };
  which.addEventListener("change", () => draw());
  sign.addEventListener("change", () => draw(value.value));
  draw(known ? tree.value : "");
  return { element: make("div", { class: "form-line", role: "group", "aria-label": "Когда показывать" }, make("span",
    { text: "Показывать" }), make("div", { class: "test-line" }, which, sign, place)),
    read: () => (!which.value ? "" : writeWhere({ kind: "test", column: which.value, sign: { filled: "!=", empty: "=" }[sign.value]
      || sign.value,
      value: ["filled", "empty"].includes(sign.value) ? "" : value.value.trim() })) };
}

export function questionDialog(grid, key, isNew = false) {
  const form = readForm(grid.table, grid.shared);
  const question = form.questions.find(entry => entry.key === key);
  const { column } = question;
  const isChoice = CHOICE_TYPES.includes(column.type);
  const label = make("input", { "aria-label": "Вопрос", value: question.label, required: true });
  const help = make("textarea", { rows: 2, "aria-label": "Пояснение" });
  help.value = question.help;
  const needed = check("Без ответа не отправить", question.isNeeded);
  const long = column.type === "text" ? check("Ответ в несколько строк", question.isLong) : null;
  const options = ["select", "multi"].includes(column.type) ? make("textarea", { rows: Math.min(8, column.options.length + 1),
    "aria-label": "Варианты, каждый с новой строки" }) : null;
  if (options) {
    options.value = column.options.join("\n");
  }
  const look = isChoice ? selectOf("Показать варианты", [["", "Само"], ["list", "Списком"], ["menu", "Выпадающим меню"]], lookOf(grid, key))
    : null;
  const most = column.type === "multi" ? make("input", { type: "number", min: "0", "aria-label": "Сколько можно выбрать",
    value: question.most || "", placeholder: "Сколько угодно" }) : null;
  const condition = conditionFields(form, question);
  const section = make("input", { "aria-label": "Раздел перед вопросом", value: question.section, placeholder: "Без раздела" });
  const about = make("input", { "aria-label": "Слова раздела", value: question.about });
  const page = check("С новой страницы", question.isPage);
  const hasMore = question.section || question.isPage;
  formDialog(isNew ? "Новый вопрос" : "Вопрос", [line("Вопрос", label), line("Пояснение", help), needed.element, long?.element, options
    ? line("Варианты, каждый с новой строки", options) : null,
    look ? line("Показать варианты", look) : null, most ? line("Сколько можно выбрать", most) : null, condition.element,
    make("details", { class: "more-settings", open: !!hasMore }, make("summary", { text: "Раздел и страница" }),
      line("Раздел перед вопросом", section), line("Слова раздела", about), page.element),
    make("small", { class: "soft", text: `Ответ ляжет в колонку «${key}» (${COLUMN_TYPES[column.type].toLowerCase()})` })].filter(Boolean),
      "Сохранить", () => {
    const next = { ...question, label: label.value.trim() || key, help: help.value.replace(/\s*\n\s*/g, " ").trim(),
      isNeeded: needed.input.checked, isLong: !!long?.input.checked,
      look: look?.value || "", isLookSet: true, most: most ? Number(most.value) || 0 : 0, when: condition.read(),
        section: section.value.trim(), about: about.value.trim(), isPage: page.input.checked };
    if (next.when) {
      parseWhere(next.when);
    }
    const lines = options ? [...new Set(options.value.split("\n").map(option => option.replace(/[,|;]/g, " ").trim()).filter(Boolean))]
      : null;
    if (lines && lines.join() !== column.options.join() && !grid.attempt(raw => changeColumn(raw, key, { options: lines }))) {
      return false;
    }
    return saveQuestions(grid, form.questions.map(entry => (entry.key === key ? next : entry)), { [key]: writeWords(wordsOf(next)) });
  });
}
const lookOf = (grid, key) => grid.table.extras.find(extra => extra.kind === "question"
  && extra.name.toLowerCase() === `${grid.shared.name} / ${key}`.toLowerCase())
  ?.text.match(/(?:^|;\s*)look (list|menu)/)?.[1] || "";

// ---------------- the list ----------------
function addQuestion(grid, form, anchor) {
  const asked = new Set(form.questions.map(question => question.key));
  const free = grid.table.columns.filter(column => isAskable(column) && !asked.has(column.name) && column.name !== form.respondent);
  const put = (key, words = null) => {
    if (saveQuestions(grid, [...form.questions, { key, isNeeded: false }], words ? { [key]: writeWords(words) } : {})) {
      questionDialog(grid, key, true);
    }
  };
  openMenu(anchor, [...NEW_QUESTIONS.map(([label, column, sign, words]) => ({ label, icon: sign, run() {
    const name = freeColumn(grid.table, "Вопрос");
    if (grid.attempt(raw => addColumn(raw, { colours: {}, detail: "", options: [], ...column, name }))) {
      put(name, words);
    }
  } })), ...free.map(column => ({ label: `Колонка «${column.name}»`, icon: "table", run: () => put(column.name) }))],
    { label: "Добавить вопрос", find: free.length > 6 ? "Найти" : "" });
}

function copyQuestion(grid, form, question) {
  const name = freeColumn(grid.table, question.key.replace(/ \d+$/, ""));
  if (!grid.attempt(raw => addColumn(raw, { ...question.column, name, at: undefined }))) {
    return;
  }
  const at = form.questions.indexOf(question) + 1;
  const copy = { ...question, key: name, label: `${question.label} (копия)`, section: "", about: "", isPage: false, look: lookOf(grid,
    question.key), isLookSet: true };
  saveQuestions(grid, [...form.questions.slice(0, at), copy, ...form.questions.slice(at)], { [name]: writeWords(wordsOf(copy)) });
}

function removeQuestion(grid, form, question) {
  const old = grid.table.extras.find(extra => extra.kind === "question"
    && extra.name.toLowerCase() === `${grid.shared.name} / ${question.key}`.toLowerCase());
  if (form.questions.length === 1) {
    toast("В форме останется хотя бы один вопрос");
    return;
  }
  if (saveQuestions(grid, form.questions.filter(entry => entry !== question), { [question.key]: null })) {
    toast(`Вопрос «${question.label}» убран, колонка с ответами осталась`, { label: "Вернуть", run: () => saveQuestions(grid,
      form.questions, { [question.key]: old?.text || null }) });
  }
}

export function drawBuilder(grid) {
  const form = readForm(grid.table, grid.shared);
  const { questions } = form;
  const move = (question, at) => {
    const rest = questions.filter(entry => entry !== question);
    rest.splice(at, 0, question);
    saveQuestions(grid, rest);
  };
  const list = make("div", { class: "form-questions" });
  const cards = questions.map((question, index) => {
    const grip = make("button", { type: "button", class: "icon-button form-grip", "aria-label": `Перенести вопрос ${question.label}` },
      icon("move"));
    const needed = make("input", { type: "checkbox", checked: question.isNeeded, "aria-label": `Обязательный: ${question.label}`,
      onchange: () =>
      saveQuestions(grid, questions.map(entry => (entry === question ? { ...entry, isNeeded: needed.checked } : entry))) });
    const note = [COLUMN_TYPES[question.column.type], question.isPage ? "с новой страницы" : "", question.section
      ? `раздел «${question.section}»` : "", question.when ? "по условию" : ""].filter(Boolean).join(", ");
    const card = make("div", { class: "form-card", data: { question: question.key } }, grip, make("button", { type: "button",
      class: "form-card-name", onclick: () => questionDialog(grid, question.key) },
      make("b", { text: question.label }), make("small", { class: "soft", text: note })), make("label", { class: "choice" }, needed,
        make("span", { text: "Нужен" })),
    iconButton("more", `Меню вопроса ${question.label}`, event => openMenu(event.currentTarget, [{ label: "Настроить", icon: "settings",
      run: () => questionDialog(grid, question.key) },
      { label: "Копия", icon: "copy", run: () => copyQuestion(grid, form, question) }, index ? { label: "Выше", icon: "up",
        run: () => move(question, index - 1) } : null,
      index < questions.length - 1 ? { label: "Ниже", icon: "down", run: () => move(question, index + 1) } : null,
      { label: "Убрать из формы", icon: "trash", run: () => removeQuestion(grid, form, question) }].filter(Boolean))));
    grip.addEventListener("pointerdown", start => {
      start.preventDefault();
      let goal = null;
      const clear = () => cards.forEach(entry => entry.classList.remove("is-target", "is-after", "is-dragged"));
      followDrag(start, { onMove(event) {
        clear();
        card.classList.add("is-dragged");
        const over = cards.find(entry => event.clientY < entry.getBoundingClientRect().bottom) || cards.at(-1);
        const area = over.getBoundingClientRect();
        const isAfter = event.clientY > area.top + area.height / 2;
        over.classList.add("is-target");
        over.classList.toggle("is-after", isAfter);
        goal = cards.indexOf(over) + (isAfter ? 1 : 0);
      }, onDrop() {
        clear();
        if (goal !== null && goal !== index && goal !== index + 1) {
          move(question, goal > index ? goal - 1 : goal);
        }
      } });
    });
    return card;
  });
  list.append(...cards);
  const add = button("Добавить вопрос", () => addQuestion(grid, form, add), { class: "quiet", icon: "plus" });
  return make("div", { class: "form-builder" }, ...formHead(form), list, make("div", { class: "actions" }, add, button("Вид и слова",
    () => viewDialog(grid), { class: "quiet", icon: "settings" }),
    button("По описанию", () => draftInto(grid, "form"), { class: "quiet", icon: "bulb", data: { role: "form-words" } }),
      button("Посмотреть", () => sampleDialog(grid), { class: "quiet", icon: "eye" })));
}
