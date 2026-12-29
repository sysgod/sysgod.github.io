// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// The form of a table (spec WK-03 «Формы»): which questions it asks, which of them an answer opens, what a good answer is. The page of the
// wiki, the page for outsiders and the service all use this file, so a hidden question is hidden for all three. Shared with the page.
//   view Заявка: form; title Приём заявок; text Ответим за день; ask Имя!, Почта!, Тип, Описание; button Отправить; thanks Спасибо; again
//   question Заявка / Описание: label Что случилось; help Коротко; long; when "Тип" = "Ошибка"; section О проблеме; page
import { CHOICE_TYPES, COMPUTED_TYPES, formatValue, readValue, readWords, STAMP_TYPES } from "./table.js";
import { parseWhere, viewRows, writeWhere } from "./tabledata.js";

const NOT_ASKED = [...COMPUTED_TYPES, ...STAMP_TYPES, "verification"];
// Outside the wiki nobody learns the names of people, of rows of other tables and of tracker records.
export const INNER_TYPES = ["person", "relation", "item"];
export const LONGEST_ANSWER = 5000;
export const MOST_FILES = 5;
export const FORM_COLOURS = { blue: "Синий", green: "Зелёный", orange: "Оранжевый", violet: "Фиолетовый", pink: "Розовый", gray: "Серый" };
// The words of one question. "about" stands under the title of a section.
export const QUESTION_WORDS = ["label", "help", "look", "long", "most", "when", "section", "about", "page"];
const LOOKS = ["list", "menu"];
const SHORT_LIST = 6;

const sameName = (first, second) => String(first || "").trim().toLowerCase() === String(second || "").trim().toLowerCase();
export const isAskable = column => !NOT_ASKED.includes(column.type) && !column.isDeleted;

const questionLines = (table, view) => new Map(table.extras.filter(extra => extra.kind === "question"
  && extra.name.startsWith(`${view.name} / `))
  .map(extra => [extra.name.slice(view.name.length + 3).toLowerCase(), readWords(extra.text)]));

// { name, title, text, icon, cover, button, color, thanks, isAgain, sign, isClosed, isAnonymous, respondent, own, link, questions }
// question: { key, column, label, help, look, isLong, most, when, isNeeded, section, about, isPage }. key names the question in an answer.
export function readForm(table, view) {
  const words = questionLines(table, view);
  const respondent = table.columns.find(column => sameName(column.name, view.respondent) && column.type === "person" && !column.isDeleted);
  const asked = view.ask?.length ? view.ask : table.columns.map(column => column.name);
  const questions = asked.map(entry => ({ isNeeded: entry.endsWith("!"), column: table.columns.find(column => sameName(column.name,
    entry.replace(/!$/, ""))) }))
    .filter(entry => entry.column && isAskable(entry.column) && entry.column !== respondent).map(({ column, isNeeded }) => {
      const own = words.get(column.name.toLowerCase()) || {};
      const isChoice = CHOICE_TYPES.includes(column.type) && column.options.length > 0;
      return { key: column.name, column, label: own.label || column.name, help: own.help || "", isNeeded, isLong: !!own.long,
        look: isChoice ? LOOKS.includes(own.look) ? own.look : column.type === "multi" || column.options.length <= SHORT_LIST ? "list"
          : "menu" : "",
        most: column.type === "multi" ? Math.max(0, Math.floor(Number(own.most)) || 0) : 0, when: typeof own.when === "string" ? own.when
          : "",
        section: typeof own.section === "string" ? own.section : "", about: typeof own.about === "string" ? own.about : "",
          isPage: !!own.page };
    });
  return { name: view.name, title: view.title || "", text: view.text || "", icon: view.icon || "", cover: view.cover || "",
    button: view.button || "Отправить",
    color: Object.hasOwn(FORM_COLOURS, view.color) ? view.color : "blue", thanks: view.thanks || "", isAgain: !!view.again, isCopied: !!view.copy, sign: view.sign
      || "",
    isClosed: view.access === "closed", isAnonymous: !!view.anonymous, respondent: respondent?.name || "", own: view.own || "",
      link: view.link || "", questions };
}

// The condition of a question may name only questions of the same form; a broken one hides nothing.
const treeOf = when => {
  try {
    return when ? parseWhere(when) : null;
  } catch {
    return null;
  }
};
const renamed = (tree, names) => (tree.items ? { ...tree, items: tree.items.map(item => renamed(item, names)) }
  : tree.item ? { ...tree, item: renamed(tree.item, names) } : { ...tree, column: names.get(tree.column.toLowerCase()) || "" });

// What an outsider gets: questions are q1, q2 ..., a column that is not asked is never named.
export function formForOutsiders(form, { isMember = false } = {}) {
  const questions = form.questions.filter(question => isMember ? !["relation", "item"].includes(question.column.type)
    : !INNER_TYPES.includes(question.column.type));
  const names = new Map(questions.map((question, index) => [question.key.toLowerCase(), `q${index + 1}`]));
  const { title, text, icon, cover, button, color, thanks, isAgain, sign, isClosed, isAnonymous, respondent, own } = form;
  return { title: title || form.name, text, icon, cover: Object.hasOwn(FORM_COLOURS, cover) ? cover : "", button, color, thanks, isAgain,
    sign, isClosed, isAnonymous,
    isSigned: !!respondent && !isAnonymous, own: respondent && !isAnonymous ? own : "",
    questions: questions.map(({ key, column, when, ...question }) => {
      const tree = treeOf(when);
      const known = tree && renamed(tree, names);
      return { ...question, key: names.get(key.toLowerCase()), when: known ? writeWhere(known) : "",
        column: { type: column.type, options: column.options, colours: column.colours, ...(column.groups ? { groups: column.groups } : {}),
          about: column.about?.one ? { one: true } : {} } };
    }) };
}

// Answers of an outsider under the names of the columns again.
export function answersInside(form, answers, options) {
  const outside = formForOutsiders(form, options).questions;
  const inner = form.questions.filter(question => options?.isMember ? !["relation", "item"].includes(question.column.type)
    : !INNER_TYPES.includes(question.column.type));
  return Object.fromEntries(inner.map((question, index) => [question.key, answers[outside[index].key]]).filter(([,
    value]) => value !== undefined));
}

const isBlank = value => value === undefined || value === null || value === false || (Array.isArray(value) ? !value.length
  : !String(value).trim());
const cellOf = (question, value) => {
  if (question.column.type === "checkbox") {
    return value === true || /^(\[x\]|true|да)$/i.test(String(value)) ? "[x]" : "[ ]";
  }
  return isBlank(value) ? "" : [value].flat().join(", ");
};

// The questions an answer has opened, in their order. A question asked under a hidden one is hidden too: a hidden answer counts as empty.
export function openQuestions(form, answers, place = {}) {
  const columns = form.questions.map(question => ({ ...question.column, name: question.key, about: question.column.about || {} }));
  const cells = form.questions.map(() => "");
  const table = { name: "", columns, views: [], extras: [], rows: [{ row: 1, at: 1, cells }], lines: [] };
  return form.questions.filter((question, index) => {
    const isOpen = !treeOf(question.when) || viewRows(table, { where: question.when }, (row,
      column) => readValue(row.cells[columns.indexOf(column)], column), place).length > 0;
    cells[index] = isOpen ? cellOf(question, answers[question.key]) : "";
    return isOpen;
  });
}

export class AnswerError extends Error {
  constructor(message, key) {
    super(message);
    this.key = key;
  }
}

// { key: text of the cell }. Throws AnswerError with the words of the question; hidden and unknown answers are dropped.
export function checkAnswers(form, answers, place = {}, { files = {} } = {}) {
  const values = {};
  for (const question of openQuestions(form, answers, place)) {
    const { key, column, label } = question;
    const value = answers[key];
    const refuse = words => {
      throw new AnswerError(`«${label}»: ${words}`, key);
    };
    if (column.type === "files") {
      const count = (files[key] || []).length + (isBlank(value) ? 0 : 1);
      if (question.isNeeded && !count) {
        refuse("приложите файл");
      }
      if ((files[key] || []).length > MOST_FILES) {
        refuse(`не больше ${MOST_FILES} файлов`);
      }
    } else if (question.isNeeded && isBlank(value)) {
      refuse(column.type === "checkbox" ? "поставьте галочку" : "нужен ответ");
    }
    if (isBlank(value) && column.type !== "checkbox") {
      continue;
    }
    const text = cellOf(question, value).trim();
    if (text.length > LONGEST_ANSWER) {
      refuse(`ответ длиннее ${LONGEST_ANSWER} знаков`);
    }
    if (question.most && text.split(",").filter(part => part.trim()).length > question.most) {
      refuse(`можно выбрать не больше ${question.most}`);
    }
    try {
      values[key] = formatValue(text, { ...column, name: label });
    } catch (error) {
      throw new AnswerError(error.message, key);
    }
  }
  return values;
}

// Pages of a form: a question with "page" opens a new one. [[question, ...], ...]
export const pagesOfForm = questions => questions.reduce((pages, question) => {
  if (question.isPage && pages.at(-1).length) {
    pages.push([]);
  }
  pages.at(-1).push(question);
  return pages;
}, [[]]);

// "question Заявка / Имя: ...": throws with the words what is wrong.
export function checkQuestion(table, extra) {
  const [viewName, ...rest] = extra.name.split(" / ");
  const name = rest.join(" / ");
  const view = table.views.find(entry => sameName(entry.name, viewName));
  if (!name) {
    throw new Error("Вопрос пишется так: question Форма / Колонка: label Как вас зовут; help Имя и фамилия");
  }
  const words = readWords(extra.text);
  const unknown = Object.keys(words).find(word => !QUESTION_WORDS.includes(word));
  if (unknown) {
    throw new Error(`У вопроса нет слова «${unknown}». Есть: ${QUESTION_WORDS.join(", ")}`);
  }
  if (!table.columns.some(column => sameName(column.name, name))) {
    throw new Error(`Нет колонки «${name}». Есть: ${table.columns.map(column => column.name).join(", ")}`);
  }
  if (view && view.kind !== "form") {
    throw new Error(`«${view.name}» не форма, вопросы есть только у формы`);
  }
  if (words.look && !LOOKS.includes(words.look)) {
    throw new Error("look бывает: list, menu");
  }
  if (words.most && !/^[1-9]\d*$/.test(words.most)) {
    throw new Error("most: сколько вариантов можно выбрать, целое число от 1");
  }
  if (words.when) {
    const columnsOf = tree => (tree.items ? tree.items.flatMap(columnsOf) : tree.item ? columnsOf(tree.item) : [tree.column]);
    const lost = columnsOf(parseWhere(words.when)).find(column => !table.columns.some(entry => sameName(entry.name, column)));
    if (lost !== undefined) {
      throw new Error(`Нет колонки «${lost}» для условия вопроса`);
    }
  }
}
