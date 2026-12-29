// The window where an activity is written: the question, the lines, how the answers are collected; for a quiz question after question.
import { ACTIVITY_KINDS, ANSWER_LIMITS, ESTIMATE_SCALES, linesToCells, optionsAt, plainWords, problemOf, readActivity,
  sizeOf } from "./shared/activity_rules.mjs";
import { cellField } from "./shared/cells.mjs";
import { shortText } from "./shared/objects.mjs";
import { call } from "./api.mjs";
import { element, field, formDialog, iconButton } from "./dom.mjs";

const EDGES = { scales: ["Меньше", "Больше"], align: ["Не согласен", "Согласен"], matrix: ["Слева", "Справа", "Снизу", "Сверху"] };
const linesOf = text => text.split("\n").map(line => plainWords(line, ANSWER_LIMITS.option)).filter(Boolean);

const check = (name, label, isOn) => element("label", { class: "settingrow" }, element("input", { type: "checkbox", name, checked: isOn }),
  element("span", {}, label));

// ---------------------------------------------------------------- the questions of a quiz

function quizEditor(config) {
  const list = element("div", { class: "quizlist" });
  const [least, most] = ACTIVITY_KINDS.quiz.options;
  const number = () => [...list.children].forEach((node, index) => {
    node.querySelector("legend").textContent = `Вопрос ${index + 1}`;
  });
  const optionRow = text => element("div", { class: "quizoption" }, element("input", { type: "checkbox", "data-right": "",
    "aria-label": "Верный ответ",
    title: "Верный ответ", onchange: event => {
      event.target.closest("fieldset").dataset.isMarked = "yes";
    } }), element("input", { type: "text", maxlength: ANSWER_LIMITS.option, value: text, "data-option": "", placeholder: "Ответ",
      "aria-label": "Ответ" }));
  const add = (step = null) => {
    const own = step ? optionsAt(config, step.key).map(option => option.text) : ["", "", ""];
    const options = element("div", { class: "stack" }, own.map(optionRow));
    const node = element("fieldset", { class: "quizstep", "data-sealed": step?.ref ? "yes" : "", "data-before": own.join("\n") },
      element("legend", {}),
      element("input", { type: "text", maxlength: ANSWER_LIMITS.option, value: step?.text || "", placeholder: "Что спросить",
        "aria-label": "Вопрос",
        "data-question": "" }),
      element("p", { class: "muted" }, step?.ref ? "Верный ответ уже задан и закрыт. Чтобы сменить его, отметьте заново"
        : "Отметьте верные ответы"), options,
      element("div", { class: "actions" }, element("button", { type: "button", class: "ghost", "data-action": "quiz-option", onclick: () =>
        options.children.length < most && options.append(optionRow("")) }, "Ещё ответ"), iconButton("trash", "Убрать вопрос", () => {
        node.remove();
        number();
      }, { "data-action": "quiz-remove" })));
    list.append(node);
    number();
    return node;
  };
  config.steps.forEach(step => add(step));
  list.children.length || add();
  const read = () => [...list.children].map((node, index) => {
    const rows = [...node.querySelectorAll(".quizoption")].map(row => ({ text: row.querySelector("[data-option]").value.trim(),
      isRight: row.querySelector("[data-right]").checked })).filter(row => row.text);
    const text = node.querySelector("[data-question]").value.trim();
    const isSame = node.dataset.before === rows.map(row => row.text).join("\n");
    const right = rows.flatMap((row, place) => (row.isRight ? [place] : []));
    const name = `Вопрос ${index + 1}`;
    if (!text || rows.length < least) {
      throw new Error(`${name}: нужны слова вопроса и от ${least} до ${most} ответов`);
    }
    if (!right.length && !(node.dataset.sealed && isSame && !node.dataset.isMarked)) {
      throw new Error(`${name}: отметьте верный ответ`);
    }
    return { text, options: rows.map(row => row.text), ...(right.length ? { right } : {}) };
  });
  return { read, node: element("div", { class: "stack" }, list, element("button", { type: "button", class: "ghost",
    "data-action": "quiz-question",
    onclick: () => add().querySelector("[data-question]").focus() }, "Ещё вопрос")) };
}

// ---------------------------------------------------------------- the things of an estimate

const keepSteps = (config, things) => {
  const { set, keys } = linesToCells(things.map(thing => shortText(thing, ANSWER_LIMITS.option)), config.steps, "q");
  return { ...set, ...Object.fromEntries(keys.map((key, index) => [cellField(key, "ref"), things[index].id])) };
};

function scaleFields(config) {
  const lines = element("textarea", { name: "lines", rows: 4 });
  lines.value = (config.options.length ? config.options.map(option => option.text) : ESTIMATE_SCALES.fibonacci.values).join("\n");
  const buttons = Object.entries(ESTIMATE_SCALES).map(([name, { label, values }]) => element("button", { type: "button", class: "chip",
    "data-scale": name,
    onclick: () => {
      lines.value = values.join("\n");
    } }, label));
  return [element("div", { class: "scopes" }, buttons), field("Шкала, по одному значению в строке", lines)];
}

// ---------------------------------------------------------------- the window

export function openActivityForm(screen, kind, object = null, { things = [] } = {}) {
  const { store, tools } = screen;
  const about = ACTIVITY_KINDS[kind];
  const config = object ? readActivity(object) : { options: [], steps: [], labels: [], scaleMost: 5 };
  const targets = things.length ? things : config.steps.map(step => store.objects.get(step.ref)).filter(Boolean);
  const quiz = kind === "quiz" ? quizEditor(config) : null;
  const isEstimate = kind === "estimate";
  const hasLines = about.options[1] > 0 && !quiz && !isEstimate;
  const lines = element("textarea", { name: "lines", rows: 5, required: true });
  lines.value = (object ? config.options.map(option => option.text) : about.sample).join("\n");
  const edges = EDGES[kind];
  const edgeName = (words, index) => (kind === "matrix" ? words : index ? "Правый край" : "Левый край");
  formDialog(object ? `Изменить: ${about.label.toLowerCase()}` : about.label, [
    field(quiz || isEstimate ? "Название" : "Вопрос", element("input", { name: "question", maxlength: ANSWER_LIMITS.question,
      required: true,
      value: object?.text || about.ask, autofocus: true })),
    hasLines ? field(about.hint, lines) : null,
    quiz?.node, ...(isEstimate ? [element("p", { "data-part": "targets" }, targets.length ? `Оцениваем: ${targets.length}`
      : "Выберите на доске стикеры или карточки, потом откройте это окно из меню «Оценить командой»."), ...scaleFields(config)] : []),
    kind === "scales" ? field("До скольки шкала", element("input", { name: "most", type: "number", min: 2, max: 10,
      value: config.scaleMost })) : null,
    edges ? element("div", { class: "edgefields" }, edges.map((words, index) => field(edgeName(words, index), element("input",
      { name: `edge${index}`,
      maxlength: 40, value: config.labels[index] ?? (kind === "matrix" ? "" : words) })))) : null,
    kind === "choice" ? check("isMany", "Можно выбрать несколько", !!object?.isMany) : null,
    quiz ? null : check("isAnonymous", "Без имён: никто не узнает, чей ответ", !!object?.isAnonymous),
    quiz || isEstimate ? null : check("hidesAnswers", "Прятать ответы, пока я их не покажу", !!object?.hidesAnswers),
    isEstimate ? null : field("Секунд на ответ, 0 = без времени", element("input", { name: "seconds", type: "number", min: 0, max: 3600,
      value: object?.stepSeconds ?? (quiz ? 30 : 0) })),
  ].filter(Boolean), object ? "Сохранить" : "Положить на доску", async given => {
    const set = { text: plainWords(given.question, ANSWER_LIMITS.question), isMany: given.isMany ? true : null,
      isAnonymous: given.isAnonymous ? true : null,
      hidesAnswers: given.hidesAnswers ? true : null, stepSeconds: Number(given.seconds) || null, ...(given.most
        ? { scaleMost: Number(given.most) } : {}),
      ...(edges ? { sideLabels: edges.map((_, index) => plainWords(given[`edge${index}`], 40)) } : {}),
      ...(given.lines === undefined ? {} : linesToCells(linesOf(given.lines), config.options, "o").set) };
    if (quiz) {
      Object.assign(set, (await call("activity_seal", { board: screen.boardId, questions: quiz.read(), ...(object ? { object: object.id }
        : {}) })).set);
    }
    if (isEstimate && targets.length) {
      Object.assign(set, keepSteps(config, targets));
    }
    const next = Object.fromEntries(Object.entries({ ...object, activity: kind, ...set }).filter(([, value]) => value !== null));
    const problem = problemOf(readActivity(next));
    if (problem) {
      throw new Error(problem);
    }
    if (object) {
      store.edit([{ id: object.id, set }]);
      return;
    }
    const made = tools.addWidget("activity", { ...Object.fromEntries(Object.entries(set).filter(([, value]) => value !== null)),
      activity: kind,
      ...sizeOf(readActivity(next)) });
    made && screen.activities.open(made.id);
  });
}
