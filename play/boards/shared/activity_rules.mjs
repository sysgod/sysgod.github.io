// Activities of a meeting (catalogue "engage-*", "estimation-session", "widget-polling", "widget-alignment-scale"): what a question is,
// which answers fit it, what the answers come to. Pure: the service, the page, the phone of a visitor and the gates count the same way.
import { byPlace, cellField, cellsOf, newKey } from "./cells.mjs";

// options: how many lines of its own a kind needs; steps: it goes question by question.
export const ACTIVITY_KINDS = {
  choice: { label: "Выбор ответа", options: [2, 10], ask: "Что берём первым?", hint: "По одному ответу в строке, от 2 до 10",
    sample: ["Первый вариант", "Второй вариант", "Третий вариант"] },
  open: { label: "Свободный ответ", options: [0, 0], ask: "Что мешает работать быстрее?", sample: [] },
  cloud: { label: "Облако слов", options: [0, 0], ask: "Опишите игру одним словом", sample: [] },
  scales: { label: "Шкалы", options: [1, 8], ask: "Насколько вы согласны?", hint: "По одному утверждению в строке, до 8",
    sample: ["Цель понятна", "Сроки честные", "Помощи хватает"] },
  ranking: { label: "Расставить по порядку", options: [2, 8], ask: "Что важнее?", hint: "По одному пункту в строке, от 2 до 8",
    sample: ["Удержание", "Доход", "Скорость"] },
  matrix: { label: "Матрица 2×2", options: [1, 8], ask: "Куда поставить идеи?", hint: "По одной идее в строке, до 8",
    sample: ["Новый режим", "Обучение", "Магазин"] },
  quiz: { label: "Тест", options: [2, 6], steps: [1, 20], ask: "Тест", sample: [] },
  estimate: { label: "Оценка задач", options: [2, 15], steps: [0, 60], ask: "Оценка задач", hint: "Шкала: по одному значению в строке",
    sample: [] },
  align: { label: "Шкала согласия", options: [0, 0], ask: "Готовы выпускать?", sample: [] },
};
export const isStepped = kind => !!ACTIVITY_KINDS[kind]?.steps;
export const ESTIMATE_SCALES = { fibonacci: { label: "Фибоначчи", values: ["0", "1", "2", "3", "5", "8", "13", "21", "?"] },
  sizes: { label: "Размеры футболки", values: ["XS", "S", "M", "L", "XL", "XXL", "?"] },
  hours: { label: "Часы", values: ["1", "2", "4", "8", "16", "24", "40", "?"] } };
export const ANSWER_LIMITS = { texts: 5, text: 300, words: 5, word: 40, name: 40, question: 300, option: 160 };
const SCORE = { right: 500, speed: 500 };
export const ONLY_STEP = "q";

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
// Words of a visitor are plain words: no signs that turn the line around or hide in it.
export const plainWords = (text, most) => String(text ?? "").replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, most);

const listOf = (object, letter) => [...cellsOf(object)].filter(([key, cell]) => key[0] === letter && cell.text !== undefined)
  .map(([key, cell]) => ({ key, ...cell, text: String(cell.text) })).sort(byPlace);

// The question as it is written in the object. ref of a step: the sealed right answers of a quiz, the thing that is being estimated.
export function readActivity(object) {
  const kind = ACTIVITY_KINDS[object.activity] ? object.activity : "choice";
  const options = listOf(object, "o");
  return { kind, question: object.text || "", options, steps: isStepped(kind) ? listOf(object, "q") : [], isMany: !!object.isMany,
    isAnonymous: !!object.isAnonymous && kind !== "quiz", hidesAnswers: !!object.hidesAnswers || isStepped(kind),
    seconds: object.stepSeconds || 0, scaleMost: object.scaleMost || 5, labels: object.sideLabels || [] };
}

const SIZE = { choice: [460, 400], open: [560, 420], cloud: [560, 400], scales: [480, 400], ranking: [460, 400], matrix: [560, 520],
  quiz: [480, 460],
  estimate: [480, 560], align: [560, 320] };
const ROWS_FROM = 170;
const ROW_TALL = 50;

// How big a new activity is: many lines make it taller, or their words would be too small to read.
export function sizeOf(config) {
  const [width, height] = SIZE[config.kind];
  const rows = ["choice", "scales", "ranking"].includes(config.kind) ? config.options.length : 0;
  return { width, height: Math.max(height, ROWS_FROM + rows * ROW_TALL) };
}

export const optionsAt = (config, step) => (config.kind === "quiz" ? config.options.filter(option => option.step === step)
  : config.options);

const cellsFor = entries => Object.fromEntries(entries.flatMap(({ key, ...cell }) => Object.entries(cell)
  .map(([name, value]) => [cellField(key, name), value])));

// The fields of an object out of plain lists. known: the options that are there now; a line with the same words keeps its key and so its
// answers.
export function linesToCells(lines, known, letter, more = {}) {
  const free = [...known];
  const wanted = lines.map(text => plainWords(text, ANSWER_LIMITS.option)).filter(Boolean).map((text, order) => {
    const index = free.findIndex(entry => entry.text === text);
    const [same] = index < 0 ? [] : free.splice(index, 1);
    return { key: same?.key || newKey(letter), text, order, ...more };
  });
  const gone = Object.fromEntries(free.flatMap(({ key, ...cell }) => Object.keys(cell).map(name => [cellField(key, name), null])));
  return { keys: wanted.map(({ key }) => key), set: { ...gone, ...cellsFor(wanted) } };
}

// What a kind needs before it may start. Returns the words of the problem or "".
export function problemOf(config) {
  const { options: [least, most], steps } = ACTIVITY_KINDS[config.kind];
  const isFit = options => options.length >= least && options.length <= most;
  if (config.kind === "quiz") {
    const wrong = config.steps.find(step => !isFit(optionsAt(config, step.key)) || !step.ref);
    return !config.steps.length ? "В тесте нет вопросов" : wrong
      ? `У вопроса «${wrong.text}» нужно от ${least} до ${most} ответов и отмеченный верный` : "";
  }
  if (config.kind === "estimate" && !config.steps.length) {
    return "Сначала выберите, что оценивать";
  }
  return most && !isFit(config.options) ? `Нужно от ${least} до ${most} строк` : "";
}

// ---------------------------------------------------------------- one answer

const refuse = text => {
  throw new Error(text);
};
const isNumber = value => typeof value === "number" && Number.isFinite(value);
const within = (value, least, most) => Math.min(most, Math.max(least, value));

function chosenKeys(value, options, isMany) {
  const known = new Set(options.map(option => option.key));
  const keys = [...new Set([value].flat().map(String))].filter(key => known.has(key));
  return !keys.length ? refuse("Выберите ответ") : keys.length > 1 && !isMany ? refuse("Здесь один ответ") : keys;
}

function eachOption(value, options, clean, message) {
  const given = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const entries = options.filter(({ key }) => Object.hasOwn(given, key)).map(({ key }) => [key, clean(given[key])]);
  return entries.length === options.length ? Object.fromEntries(entries) : refuse(message);
}

const wordsIn = (value, count, letters, message) => {
  const texts = [value].flat().slice(0, count).map(text => plainWords(text, letters)).filter(Boolean);
  return texts.length ? texts : refuse(message);
};

const CLEANERS = {
  choice: (value, config) => chosenKeys(value, config.options, config.isMany),
  quiz: (value, config, step) => chosenKeys(value, optionsAt(config, step), true),
  estimate: (value, config) => {
    const text = plainWords(value, 20);
    return config.options.some(option => option.text === text) ? text : refuse(`Такой оценки в шкале нет. Есть: ${config.options
      .map(option => option.text).join(", ")}`);
  },
  open: value => wordsIn(value, ANSWER_LIMITS.texts, ANSWER_LIMITS.text, "Напишите ответ"),
  cloud: value => wordsIn(value, ANSWER_LIMITS.words, ANSWER_LIMITS.word, "Напишите слово"),
  scales: (value, config) => eachOption(value, config.options, mark => (isNumber(mark) ? within(Math.round(mark), 1, config.scaleMost)
    : refuse("Оценка это число")), "Оцените каждую строку"),
  ranking: (value, config) => {
    const keys = [...new Set(Array.isArray(value) ? value.map(String) : [])];
    return keys.length === config.options.length && config.options.every(({ key }) => keys.includes(key)) ? keys
      : refuse("Расставьте все строки");
  },
  matrix: (value, config) => eachOption(value, config.options, place => (Array.isArray(place) && place.length === 2 && place.every(isNumber)
    ? place.map(share => Math.round(within(share, 0, 1) * 1000) / 1000) : refuse("Место это два числа от 0 до 1")),
  "Поставьте на поле каждую строку"),
  align: value => (isNumber(value) ? within(Math.round(value), 0, 100) : refuse("Поставьте себя на шкалу")),
};

export const cleanAnswer = (config, step, value) => CLEANERS[config.kind](value, config, step);
// Several words of one person without a name are kept apart, so that nobody reads them as one hand.
export const answerRows = (config, value) => (["open", "cloud"].includes(config.kind) ? value.map(text => [text]) : [value]);

// The quicker the right answer, the more it brings: half for being right, half for the time that was left.
export function scoreOf(isRight, spentMs, limitSeconds) {
  const left = limitSeconds ? within(1 - spentMs / (limitSeconds * 1000), 0, 1) : 0;
  return isRight ? Math.round(SCORE.right + SCORE.speed * (limitSeconds ? left : 1)) : 0;
}
export const isSameChoice = (first, second) => first.length === second.length && first.every(key => second.includes(key));

// ---------------------------------------------------------------- all answers together

const average = values => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
const named = answers => answers.filter(answer => answer.name);

const countOptions = (options, answers) => options.map(({ key, text }) => {
  const chosen = answers.filter(answer => answer.value.includes(key));
  return { key, text, count: chosen.length, ...(named(chosen).length ? { names: named(chosen).map(answer => answer.name) } : {}) };
});

const TALLIES = {
  choice: (config, answers) => ({ options: countOptions(config.options, answers) }),
  quiz: (config, answers, step) => ({ options: countOptions(optionsAt(config, step), answers).map(({ names: _, ...option }) => option) }),
  open: (config, answers) => ({ texts: answers.flatMap(({ value, name }) => value.map(text => ({ text, ...(name ? { name } : {}) }))) }),
  cloud: (config, answers) => {
    const words = new Map();
    answers.flatMap(answer => answer.value).forEach(text => {
      const plain = text.toLowerCase();
      words.set(plain, { text: words.get(plain)?.text || text, count: (words.get(plain)?.count || 0) + 1 });
    });
    return { words: [...words.values()].sort((first, second) => second.count - first.count || first.text.localeCompare(second.text)) };
  },
  scales: (config, answers) => ({ options: config.options.map(({ key, text }) => {
    const marks = answers.map(answer => answer.value[key]).filter(isNumber);
    return { key, text, average: round(average(marks)), counts: Array.from({ length: config.scaleMost }, (_, index) =>
      marks.filter(mark => mark === index + 1).length) };
  }) }),
  // First place brings as many points as there are lines, the last one brings one.
  ranking: (config, answers) => ({ options: config.options.map(({ key, text }) => {
    const places = answers.map(answer => answer.value.indexOf(key)).filter(place => place >= 0);
    return { key, text, points: places.reduce((sum, place) => sum + config.options.length - place, 0),
      place: places.length ? round(average(places) + 1) : 0 };
  }).sort((first, second) => second.points - first.points) }),
  matrix: (config, answers) => ({ options: config.options.map(({ key, text }) => {
    const places = answers.map(answer => answer.value[key]).filter(Array.isArray);
    return { key, text, count: places.length, x: round(average(places.map(place => place[0])), 3), y: round(average(places
      .map(place => place[1])), 3) };
  }) }),
  estimate: (config, answers) => {
    const numbers = answers.map(answer => Number(answer.value)).filter(Number.isFinite).sort((first, second) => first - second);
    return { options: config.options.map(({ key, text }) => ({ key, text, count: answers.filter(answer => answer.value === text).length })),
      people: named(answers).map(({ name, value }) => ({ name, value })), ...(numbers.length ? { average: round(average(numbers)),
        middle: numbers[Math.floor((numbers.length - 1) / 2)] } : {}), isAgreed: answers.length > 1
          && new Set(answers.map(answer => answer.value)).size === 1 };
  },
  align: (config, answers) => ({ average: round(average(answers.map(answer => answer.value))),
    marks: answers.map(({ value, name }) => ({ value, ...(name ? { name } : {}) })).sort((first, second) => first.value - second.value) }),
};

// answers: [{ value, name }].
export const tallyAnswers = (config, step, answers) => TALLIES[config.kind](config, answers, step);

// Equal scores share a place. rows: [{ person, name, score }] of all questions so far.
export function leadersOf(rows) {
  const people = new Map();
  rows.forEach(({ person, name, score, right }) => {
    const known = people.get(person) || { person, name, score: 0, right: 0 };
    people.set(person, { person, name: name || known.name, score: known.score + (score || 0), right: known.right + (right ? 1 : 0) });
  });
  const sorted = [...people.values()].sort((first, second) => second.score - first.score || first.name.localeCompare(second.name));
  return sorted.map(leader => ({ ...leader, place: sorted.findIndex(other => other.score === leader.score) + 1 }));
}

// The same in words: for agents, for the export, for whoever listens to the page.
export function tallyLines(config, tally) {
  const { kind } = config;
  if (!tally) {
    return [];
  }
  const lines = {
    choice: () => tally.options.map(({ text, count }) => `${text}: ${count}`),
    quiz: () => tally.options.map(({ key, text, count }) => `${tally.right?.includes(key) ? "✓ " : ""}${text}: ${count}`),
    estimate: () => tally.options.filter(({ count }) => count).map(({ text, count }) => `${text}: ${count}`),
    open: () => tally.texts.map(({ text }) => text),
    cloud: () => tally.words.map(({ text, count }) => `${text}: ${count}`),
    scales: () => tally.options.map(({ text, average: mark }) => `${text}: ${mark} из ${config.scaleMost}`),
    ranking: () => tally.options.map(({ text, points }, index) => `${index + 1}. ${text}: ${points}`),
    matrix: () => tally.options.map(({ text, x, y }) => `${text}: вправо ${Math.round(x * 100)} %, вверх ${Math.round(y * 100)} %`),
    align: () => tally.marks.map(({ value, name }) => `${name || "без имени"}: ${value}`),
  }[kind];
  return lines();
}
