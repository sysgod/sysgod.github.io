// Rules told in words, and the lists a rule is built from (the same vocabulary as Tools/Tracker/core/rule_spec.mjs).
import { html, plural } from "tracker/base";
import { aiStepText } from "tracker/ai_step";
import { label, personName, projectTitle, state, vocabulary } from "tracker/api";
import { kindOf, stageTitle } from "tracker/kinds_look";
import { fieldLabel, HEALTH_LABEL, PRIORITY_LABEL, SUBTYPE_LABEL } from "tracker/views";

export const EVENT_LABEL = { added: "запись создана", status: "сменился статус", assigned: "запись назначили", priority: "сменился приоритет", section: "запись попала в раздел",
  due: "сменился срок", field: "изменилось своё поле", comment: "написали комментарий", file: "добавили файл", unblocked: "всё, чего ждала запись, готово", due_soon: "срок завтра",
  overdue: "срок прошёл вчера" };
export const MORE_EVENT_LABEL = { joined: "запись пришла из другого проекта", member: "к записи позвали человека", tag: "поставили метку", kind: "сменился тип или вид", start: "сменилось начало",
  due_in: "до срока осталось…", subtasks_done: "все подзадачи закрыты", approval: "решили согласование", form: "пришёл ответ формы", mail: "пришло письмо по почте", web: "пришёл запрос от другой программы",
  button: "нажали кнопку правила", clock: "по часам", meeting: "вышли итоги встречи" };
export const THING_EVENT_LABEL = { meeting: "вышли итоги встречи", news: "вышла новость «Как дела»", dates: "сменились сроки", owner: "сменился ведущий", state: "сменилось состояние", clock: "по часам", button: "нажали кнопку правила" };
export const EVENT_OF_ALL = { ...EVENT_LABEL, ...MORE_EVENT_LABEL, ...THING_EVENT_LABEL };
export const ABOUT_LABEL = { item: "о записях", project: "о проекте", portfolio: "о портфеле", my: "личное, о моих записях" };
export const COMPARE_LABEL = { eq: "=", ne: "не равно", empty: "пусто", filled: "заполнено", gt: "больше", ge: "не меньше", lt: "меньше", le: "не больше", has: "содержит", hasnt: "не содержит", any: "одно из" };
export const ROLE_LABEL = { "@assignee": "исполнитель", "@author": "кто завёл", "@lead": "ведущий проекта", "@followers": "наблюдатели", "@who": "кто это сделал" };
export const UNIT_LABEL = { minutes: "минут", hours: "часов", days: "дней", workdays: "рабочих дней" };
export const SUBTASK_LABEL = { all: "для всех записей", none: "подзадачи не трогать", only: "только для подзадач" };
export const PLACE_LABEL = { card: "на карточке записи", project: "над списком проекта", both: "и там, и там" };
export const WEEK_DAYS = ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"];
export const VERDICT_LABEL = { approved: "одобрено", rejected: "отклонено", changes: "просят правок" };
export const STEP_LABEL = { set: "поставить поля", comment: "написать комментарий", notify: "послать весть во «Входящие»", subtasks: "добавить подзадачи", tags: "добавить или снять метки",
  followers: "позвать или отпустить наблюдателей", show: "показать и в других проектах", move: "перенести", leave: "убрать из проекта", kind: "сменить тип или вид", shift: "сдвинуть сроки",
  create: "завести запись, строку или проект", message: "отправить письмо студии", news: "выпустить «Как дела»", goal: "изменить число цели", web: "послать запрос другой программе",
  app: "позвать приложение студии", script: "выполнить свой код", my: "положить в мой раздел", chat: "написать в чат студии", mail: "письмо по почте", ai: "Мурка решает, пишет или заполняет" };
// The letters `{title}` in a text of a rule become the words of the record.
export const TEXT_WORDS = [["title", "название"], ["code", "номер"], ["link", "ссылка"], ["assignee", "исполнитель"], ["author", "кто завёл"], ["who", "кто это сделал"], ["project", "проект"], ["section", "раздел"],
  ["status", "статус"], ["priority", "важность"], ["due_date", "срок"], ["today", "сегодня"], ["comment", "последние слова"], ["helper", "слова Мурки"]];

const isRole = value => typeof value === "string" && Object.hasOwn(ROLE_LABEL, value);
export const personWord = value => (value && typeof value === "object" && value.turn ? `по очереди: ${value.turn.map(personName).join(", ") || "никого"}` : isRole(value) ? ROLE_LABEL[value] : personName(value));
const DAY = /^(today|due|start|created)(?:([+-]\d+)(wd)?)?$/;

function dayWord(text) {
  const [, from, shift, isWork] = String(text).match(DAY) || [];
  if (!from) {
    return text;
  }
  const base = { today: "сегодня", due: "срок", start: "начало", created: "день создания" }[from];
  const amount = Number(shift || 0);
  const words = isWork ? plural(Math.abs(amount), "рабочий день", "рабочих дня", "рабочих дней") : plural(Math.abs(amount), "день", "дня", "дней");
  return amount ? `${base} ${amount > 0 ? "плюс" : "минус"} ${words}` : base;
}

const NAMES = { tag: "метка", tags: "метки", text: "есть слово", section: "раздел", who: "кто это сделал", days_left: "дней до срока", parent: "главная запись", kind: "вид", stage: "своё состояние", subtype: "особый вид", owner: "ведущий",
  health: "состояние", followers: "наблюдатели" };
export const nameOf = name => (name.startsWith("custom:") ? name.slice(7) : name.startsWith("web.") ? `в запросе ${name.slice(4)}` : NAMES[name] || fieldLabel(name));

export function valueText(name, value) {
  if (Array.isArray(value)) {
    return value.map(entry => valueText(name, entry)).join(", ");
  }
  const word = { status: label, priority: key => PRIORITY_LABEL[key], type: key => vocabulary().types[key], subtype: key => SUBTYPE_LABEL[key], project: projectTitle, health: key => HEALTH_LABEL[key],
    kind: key => kindOf(key)?.title || key, stage: stageTitle }[name];
  if (["assignee", "author", "followers", "who", "owner"].includes(name)) {
    return personWord(value);
  }
  return ["due_date", "start_date"].includes(name) ? dayWord(value) : word?.(value) || (value === true ? "да" : value === false ? "нет" : String(value ?? ""));
}

// ---------------------------------------------------------------- a rule in words

const quote = (text, most = 60) => `«${String(text).length > most ? `${String(text).slice(0, most)}…` : text}»`;

export function eventText(event) {
  const { on, from, to, field, form, amount, unit, every, days = [], time, each } = event;
  if (on === "due_in") {
    return `до срока осталось ${amount} ${UNIT_LABEL[unit]}`;
  }
  if (on === "clock") {
    const when = every === "day" ? "каждый день" : every === "week" ? `по дням: ${days.map(day => WEEK_DAYS[day - 1]).join(", ")}` : `каждого ${days.map(day => (day === 31 ? "последнего дня" : `${day}-го`)).join(", ")} числа`;
    return `${when} в ${time}${each ? ", для каждой подходящей записи" : ""}`;
  }
  const words = value => ({ assigned: personWord, member: personWord, joined: projectTitle, approval: key => VERDICT_LABEL[key] || key, field: text => text })[on]?.(value) || valueText({ due: "due_date", start: "start_date" }[on] || on, value);
  return `${on === "field" && field ? `изменилось поле «${nameOf(field)}»` : EVENT_OF_ALL[on] || on}${from ? ` с «${words(from)}»` : ""}${to ? `${on === "status" || on === "priority" ? " на" : ":"} «${words(to)}»` : ""}${
    form ? " (выбранной формы)" : ""}`;
}

export function conditionText(tree, isInner = false) {
  if (!tree) {
    return "";
  }
  const joined = (parts, word) => {
    const text = parts.map(part => conditionText(part, true)).filter(Boolean).join(word);
    return isInner && parts.length > 1 ? `(${text})` : text;
  };
  if (tree.all) {
    return joined(tree.all, " и ");
  }
  if (tree.any) {
    return joined(tree.any, " или ");
  }
  if (tree.not) {
    return `не (${conditionText(tree.not)})`;
  }
  const { field, is, value } = tree;
  return is === "empty" || is === "filled" ? `${nameOf(field)} ${COMPARE_LABEL[is]}` : `${nameOf(field)}${is === "has" && ["tag", "text", "tags"].includes(field) ? " =" : ` ${COMPARE_LABEL[is]}`} ${valueText(field, value) || "пусто"}`;
}

const listed = (words, list) => (list?.length ? [`${words} ${list.join(", ")}`] : []);
const STEP_TEXT = {
  set: ({ fields }) => Object.entries(fields).flatMap(([name, value]) => (name === "custom" ? Object.entries(value).map(([own, text]) => `поставить ${own} = ${text}`) : [`поставить ${nameOf(name)} = ${valueText(name, value) || "пусто"}`])).join(", "),
  comment: ({ text }) => `написать ${quote(text)}`,
  notify: ({ people, text }) => `позвать ${people.map(personWord).join(", ")}${text ? `: ${quote(text)}` : ""}`,
  subtasks: ({ titles, assignee }) => `добавить подзадачи: ${titles.join(", ")}${assignee ? `, исполнитель ${personWord(assignee)}` : ""}`,
  tags: ({ add, remove }) => [...listed("добавить метки", add), ...listed("снять метки", remove)].join(", "),
  followers: ({ add, remove }) => [...listed("подписать", (add || []).map(personWord)), ...listed("отписать", (remove || []).map(personWord))].join(", "),
  show: ({ projects }) => `показать и в проектах ${projects.map(projectTitle).join(", ")}`,
  move: ({ project, section }) => `перенести ${[project ? `в проект «${projectTitle(project)}»` : "", section ? `в раздел «${section}»` : ""].filter(Boolean).join(", ")}`,
  leave: ({ project }) => `убрать из проекта «${projectTitle(project)}»`,
  kind: ({ type, subtype, kind }) => `сделать: ${[type ? vocabulary().types[type] : "", subtype !== undefined ? SUBTYPE_LABEL[subtype] : "", kindOf(kind)?.title || kind || ""].filter(Boolean).join(", ")}`,
  shift: ({ days, work, what }) => `сдвинуть ${{ both: "сроки", due: "срок", start: "начало" }[what]} на ${days > 0 ? "+" : ""}${days} ${work ? "рабочих дней" : "дней"}`,
  create: ({ what, title, project, template }) => `завести ${{ item: "запись", row: "строку справочника", project: "проект из шаблона" }[what]} ${quote(title || "{title}")}${project ? ` в «${projectTitle(project)}»` : ""}${
    template && what === "item" ? " по шаблону" : ""}`,
  message: ({ title }) => `отправить письмо ${quote(title)}`,
  news: ({ health, text }) => `выпустить «Как дела»: ${HEALTH_LABEL[health]}, ${quote(text)}`,
  chat: ({ text }) => `написать в чат студии ${quote(text)}`,
  goal: ({ id, add, value }) => (value === undefined ? `прибавить ${add} к цели №${id}` : `поставить цели №${id} число ${value}`),
  app: ({ app, action }) => `позвать приложение №${app}${action ? `: ${quote(action)}` : ""}`,
  web: () => "послать запрос другой программе", script: () => "выполнить свой код", my: ({ place }) => `положить в мой раздел «${place}»`, mail: ({ title }) => `письмо по почте ${quote(title)}`, ai: step => aiStepText(step),
};
export const stepText = step => STEP_TEXT[step.do]?.(step) || STEP_LABEL[step.do] || step.do;

export function branchText(branch, index, all) {
  const steps = branch.do.map(stepText).join(", ");
  if (branch.if) {
    return `${index ? "иначе если" : "и"} ${conditionText(branch.if)}: ${steps}`;
  }
  return all.length > 1 ? `иначе: ${steps}` : `: ${steps}`;
}

export function ruleText({ when, branches }) {
  const [first, ...rest] = branches;
  return `если ${when.map(eventText).join(" или ")}${first.if ? ` ${branchText(first, 0, branches)}` : `: ${first.do.map(stepText).join(", ")}`}${rest.map((branch, index) => `; ${branchText(branch, index + 1, branches)}`).join("")}`;
}

export const placeText = rule => (rule.about === "my" ? "моё" : rule.about === "portfolio" ? "портфель" : rule.projects.length ? rule.projects.map(projectTitle).join(", ") : "все проекты");

export const isPaused = rule => rule.paused_until > Date.now();
export const isWorking = rule => !!rule.enabled && !isPaused(rule);
export const stateMark = rule => (rule.broken ? html`<span class="ru-mark bad">сломано</span>` : isPaused(rule) ? html`<span class="ru-mark">пауза до ${new Date(rule.paused_until).toLocaleDateString("ru")}</span>`
  : rule.enabled ? "" : html`<span class="ru-mark">выключено</span>`);

// Own fields of the projects a rule works in, or of all of them.
export function ownFields(projects = []) {
  const found = new Map();
  for (const project of state.start.projects.filter(entry => !projects.length || projects.includes(entry.key))) {
    for (const field of project.custom_fields || []) {
      found.set(field.name, field);
    }
  }
  return [...found.values()];
}
