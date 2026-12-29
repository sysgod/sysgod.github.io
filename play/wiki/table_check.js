// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// What is wrong with the lines above the rows of a table. The page and the tables read a broken line as well as they can (nothing vanishes
// from the screen), so without this an agent would write a filter that filters nothing and never learn of it.
import { columnsIn, parseFormula } from "./formula.js";
import { isNumberForm } from "./numbers.js";
import { parseChanges, parseRule, readLetter, readTemplates, splitOutside } from "./actions.js";
import { parseEvery } from "./schedule.js";
import { checkFill } from "./fills.js";
import { ROLLUPS, parseWhere, readRollup } from "./tabledata.js";
import { checkLayout } from "./rowlayout.js";
import { checkQuestion, FORM_COLOURS } from "./forms.js";
import { sprintsOf } from "./worklinks.js";
import { ABOUT_WORDS, CHOICE_TYPES, COLOURS, formatValue, readColumn, readExtra, readPaint, readView, readWords, VIEW_KINDS,
  VIEW_SETTINGS } from "./table.js";

const TEST = /^(.+?)\s+(?:=|!=|>=|<=|>|<|~|!~)(?:\s|$)/;
const ALL_WORDS = [...Object.keys(VIEW_SETTINGS), "sort", "filter", "where", "paint", "row"];
export const ABOUT_CHOICES = { look: ["checkbox", "cell"], day: ["full", "dmy", "mdy", "ymd", "relative"], clock: ["12", "24"],
  notify: ["people", "groups", "off"], visible: ["always", "filled", "never"] };
export function isZone(name) {
  if (!name) {
    return false;
  }
  try {
    return !!new Intl.DateTimeFormat("ru", { timeZone: name });
  } catch {
    return false;
  }
}
// Words with a closed list of values. Everything else is a phrase of the person.
export const VIEW_CHOICES = { open: ["side", "center", "full"], tab: ["both", "name", "icon"], fit: ["cover", "contain"],
  nested: ["tree", "flat", "parents", "children"], weekstart: ["monday", "sunday"], stack: ["on", "side", "share"],
  gridlines: ["none", "x", "y", "both"], palette: ["mix", "blue", "green", "orange", "violet", "pink", "gray"], labels: ["none", "value",
    "name", "percent", "all"], legend: ["on", "off"], access: ["closed"], own: ["view", "edit"], color: Object.keys(FORM_COLOURS),
  chart: ["column", "bar", "line", "donut", "number"], groupsort: ["name", "name desc", "value", "value desc"], load: ["10", "25", "50",
    "100", "200"] };

const columnsOfWhere = tree => (tree.items ? tree.items.flatMap(columnsOfWhere) : tree.item ? columnsOfWhere(tree.item) : [tree.column]);

function needColumns(table, names) {
  const known = table.columns.map(column => column.name.toLowerCase());
  const lost = names.map(name => name.trim()).find(name => name && !known.includes(name.toLowerCase()));
  if (lost !== undefined) {
    throw new Error(`Нет колонки «${lost}». Есть: ${table.columns.map(column => column.name).join(", ")}`);
  }
}

function testColumn(text) {
  const match = text.match(TEST);
  if (!match) {
    throw new Error(`Условие «${text}» пишется так: Колонка = значение`);
  }
  if (/^["(]/.test(match[1])) {
    throw new Error("Условие с кавычками и скобками пишется словом where: where \"Цена\" > \"5\" and (\"Кто\" = \"me\" or \"Кто\" = \"\")");
  }
  // A filter of a view has no row it was started by: only a rule and a button have one.
  if (/\{[^{}]+\}/.test(text.slice(match[0].length))) {
    throw new Error(`В условии «${text}» нельзя {Колонка}: вид не знает, о какой строке речь. Можно today, week, me или готовое значение`);
  }
  return match[1];
}

export const MOST_WIDGETS = 12;
export const MOST_IN_ROW = 4;
export const DASH_HEIGHT = { least: 140, most: 1200 };
function checkWidgets(table, view) {
  const { rows } = view;
  const names = rows.flatMap(row => row.widgets.map(widget => widget.name));
  if (names.length > MOST_WIDGETS) {
    throw new Error(`На панели не больше ${MOST_WIDGETS} виджетов, здесь ${names.length}`);
  }
  if (rows.some(row => row.widgets.length > MOST_IN_ROW)) {
    throw new Error(`В одном ряду панели не больше ${MOST_IN_ROW} виджетов`);
  }
  const known = table.views.filter(entry => entry.kind !== "dashboard" && entry.name !== view.name);
  const lost = names.find(name => !known.some(entry => entry.name.toLowerCase() === name.toLowerCase()));
  if (lost) {
    const names = known.map(entry => entry.name).join(", ") || "видов нет, сначала добавьте их";
    throw new Error(`Нет вида «${lost}» для панели. Есть: ${names}`);
  }
  const height = rows.find(row => row.height && (row.height < DASH_HEIGHT.least || row.height > DASH_HEIGHT.most))?.height;
  if (height) {
    throw new Error(`Высота ряда панели от ${DASH_HEIGHT.least} до ${DASH_HEIGHT.most}, здесь ${height}`);
  }
}

// "calc Цена sum, Срок latest"
function checkTotals(table, value) {
  for (const pair of value.split(",").map(text => text.trim()).filter(Boolean)) {
    const how = pair.split(/\s+/).pop();
    if (!Object.hasOwn(ROLLUPS, how)) {
      throw new Error(`Итог под колонкой пишется так: calc Цена sum. Есть: ${Object.keys(ROLLUPS).join(", ")}`);
    }
    needColumns(table, [pair.slice(0, -how.length)]);
  }
}

function checkView(table, line) {
  const [head, ...parts] = line.replace(/\r?\n$/, "").split(";").map(part => part.trim());
  const kind = head.slice(head.lastIndexOf(":") + 1).trim().toLowerCase();
  if (!Object.hasOwn(VIEW_KINDS, kind)) {
    throw new Error(`Нет вида «${kind}». Есть: ${Object.keys(VIEW_KINDS).join(", ")}`);
  }
  if (kind === "dashboard") {
    checkWidgets(table, readView(line));
  }
  for (const part of parts.filter(Boolean)) {
    const [word] = part.split(/\s/, 1);
    const value = part.slice(word.length).trim();
    if (!ALL_WORDS.includes(word)) {
      throw new Error(`Непонятное слово «${word}». Есть: ${ALL_WORDS.join(", ")}`);
    }
    if (VIEW_CHOICES[word] && !VIEW_CHOICES[word].includes(value)) {
      throw new Error(`«${word}» бывает: ${VIEW_CHOICES[word].join(", ")}`);
    }
    if (word === "size" && kind === "chart" && !Object.hasOwn(ROLLUPS, value)) {
      throw new Error(`График считает так: ${Object.keys(ROLLUPS).join(", ")}`);
    }
    if (word === "calc" && !readView(line).from) {
      checkTotals(table, value);
    }
    if (VIEW_SETTINGS[word] === "column" && !readView(line).from) {
      needColumns(table, [value]);
    } else if (VIEW_SETTINGS[word] === "columns" && !readView(line).from) {
      needColumns(table, value.split(",").map(name => name.trim().replace(/!$/, "")));
    } else if (word === "sort") {
      needColumns(table, [value.replace(/\s+(asc|desc)$/i, "")]);
    } else if (word === "where" && /\{[^{}]*\}/.test(value.replace(/"[^"]*"\s*(?=[=!<>~])/g, ""))) {
      throw new Error("В фильтре вида нет значений правила вроде {имя}: они живут, пока правило работает. "
        + "Напишите само значение, today или me");
    } else if (word === "filter") {
      needColumns(table, [testColumn(value)]);
    } else if (word === "paint") {
      const [colour] = value.replace(/^cell\s+/, "").split(/\s/, 1);
      if (!COLOURS.includes(colour)) {
        throw new Error(`Нет цвета «${colour}». Есть: ${COLOURS.join(", ")}`);
      }
      const paint = readPaint(value);
      needColumns(table, paint?.where ? columnsOfWhere(parseWhere(paint.where)) : [testColumn(value.replace(/^(cell\s+)?\w+\s*/, ""))]);
    } else if (word === "where") {
      needColumns(table, columnsOfWhere(parseWhere(value)));
    }
  }
}

const MOST_WEBHOOKS = 5;
// Formulas inside {= ...} are read once here, so a rule with a broken one is refused at once and not at night.
function checkBraces(text) {
  splitOutside(text, () => 0);
  for (const [, formula] of text.matchAll(/\{=((?:"(?:[^"\\]|\\.)*"|[^{}"])*)\}/g)) {
    parseFormula(formula);
  }
}

// A choice that a rule or a template sets must be one of the column, or it fails later, when nobody looks. {…} is known only then.
function checkChoices(table, changes) {
  for (const { name, sign, text } of changes) {
    const column = table.columns.find(entry => entry.name.toLowerCase() === name.toLowerCase());
    if (CHOICE_TYPES.includes(column?.type) && sign === "=" && text && !text.includes("{")) {
      formatValue(text, column);
    }
  }
}

function checkLetter(action) {
  if (action.kind !== "mail") {
    return;
  }
  const { to, subject, words } = readLetter(action);
  if (!to.length || !subject || !words) {
    throw new Error("Письмо пишется так: do mail {Почта} copy a@b.com reply c@d.com: Тема // Слова письма");
  }
}

function checkRule(table, text) {
  const { triggers, view, values, actions } = parseRule(text);
  needColumns(table, [...triggers.map(trigger => trigger.column || ""), ...actions.filter(action => action.kind === "set")
    .flatMap(action => parseChanges(action.text).map(change => change.name))]);
  checkChoices(table, actions.filter(action => action.kind === "set").flatMap(action => parseChanges(action.text)));
  if (view && !table.views.some(entry => entry.name.toLowerCase() === view.toLowerCase())) {
    throw new Error(`Нет вида «${view}». Есть: ${table.views.map(entry => entry.name).join(", ") || "видов нет"}`);
  }
  if (triggers.some(trigger => trigger.kind === "every") && actions.some(action => ["set", "archive"].includes(action.kind))) {
    throw new Error("У правила по расписанию нет своей строки. Вместо set напишите edit Таблица where …");
  }
  if (triggers.some(trigger => trigger.kind === "every") && actions.some(action => action.kind === "mail")) {
    throw new Error("По расписанию письмо шлёт правило трекера. Здесь письмо уходит от имени того, кто изменил строку или нажал кнопку");
  }
  if (triggers.some(trigger => trigger.kind === "every") && actions.some(action => action.kind === "chat")) {
    throw new Error("По расписанию в чат студии пишет правило трекера. Здесь сообщение уходит от имени того, кто изменил строку или нажал кнопку");
  }
  if (actions.filter(action => action.kind === "webhook").length > MOST_WEBHOOKS) {
    throw new Error(`В одном правиле не больше ${MOST_WEBHOOKS} отправок`);
  }
  values.forEach(entry => needColumns(table, columnsIn(parseFormula(entry.text))));
  actions.forEach(action => {
    checkBraces(`${action.target} ${action.text}`);
    checkLetter(action);
    if (action.where) {
      parseWhere(action.where);
    }
    if (action.kind === "webhook") {
      needColumns(table, action.text.split(","));
    }
    if (["set", "edit"].includes(action.kind) && !parseChanges(action.text).length) {
      throw new Error(`Действию ${action.kind} нужны значения: Статус=Готово`);
    }
  });
}

// Throws in words what is wrong with one line, for a table that already holds it.
export function checkLine(table, line) {
  const column = readColumn(line);
  if (column?.type === "formula") {
    parseFormula(column.detail);
  } else if (column?.type === "rollup") {
    const { relation } = readRollup(column.detail);
    const how = String(column.detail).split(";")[2]?.trim();
    needColumns(table, [relation]);
    if (how && !Object.hasOwn(ROLLUPS, how)) {
      throw new Error(`Нет сводки «${how}». Есть: ${Object.keys(ROLLUPS).join(", ")}`);
    }
  }
  if (column) {
    return;
  }
  if (readView(line)) {
    checkView(table, line);
    return;
  }
  const extra = readExtra(line);
  if (extra?.kind === "about") {
    needColumns(table, [extra.name]);
    const words = readWords(extra.text);
    const strange = Object.keys(words).find(word => !ABOUT_WORDS.includes(word));
    if (strange) {
      throw new Error(`Непонятное слово «${strange}». Есть: ${ABOUT_WORDS.join(", ")}`);
    }
    const column = table.columns.find(entry => entry.name.toLowerCase() === extra.name.toLowerCase());
    if (words.default && !/^(me|я|today|сегодня)/i.test(words.default)) {
      formatValue(words.default, column);
    }
    for (const [word, choices] of Object.entries(ABOUT_CHOICES)) {
      if (words[word] && !choices.includes(String(words[word]))) {
        throw new Error(`«${word}» бывает: ${choices.join(", ")}`);
      }
    }
    checkFill(table, column);
    if (words.zone && !isZone(words.zone)) {
      throw new Error(`Нет часового пояса «${words.zone}». Пишется так: Europe/Lisbon`);
    }
    if (words.format && !isNumberForm(words.format)) {
      throw new Error("format пишется словами: usd digits 2, percent, comma, bar 100 color green");
    }
  } else if (extra?.kind === "lock") {
    return;
  } else if (extra?.kind === "question") {
    checkQuestion(table, extra);
  } else if (extra?.kind === "rule") {
    checkRule(table, extra.text);
  } else if (extra?.kind === "template") {
    const [template] = readTemplates({ extras: [extra] });
    needColumns(table, Object.keys(template.values));
    checkChoices(table, Object.entries(template.values).map(([name, text]) => ({ name, sign: "=", text: String(text) })));
    if (template.every) {
      parseEvery(template.every);
    }
  } else if (extra?.kind === "layout") {
    needColumns(table, checkLayout(table, extra));
  } else if (extra?.kind === "sprints") {
    needColumns(table, [extra.name]);
    if (!sprintsOf(table)) {
      throw new Error("Спринты включает операция sprints_start");
    }
  } else if (extra) {
    needColumns(table, extra.name.split(",").map(name => name.trim()).filter(name => name !== "-"));
  }
}

export function problemsOf(table) {
  const places = [...table.columns, ...table.views, ...table.extras].filter(entry => entry.at !== undefined);
  return places.flatMap(({ name, at }) => {
    try {
      checkLine(table, table.lines[at]);
      return [];
    } catch (error) {
      return [{ name, at, text: error.message }];
    }
  });
}
