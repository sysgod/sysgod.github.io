// Windows about goals: a goal, how it goes, how it ended, inner weights, patterns, the settings above all goals.
import { api, state } from "tracker/api";
import { ask } from "tracker/dialogs";
import { fieldsOf, TYPE_OF_GOAL } from "tracker/chart_words";
import { healthOptions, peoplePairs } from "tracker/health";
import { MEASURE_NAME, OUTCOME_NAME, periodName, REMIND, UNIT_KIND } from "tracker/goal_words";

const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const linkLine = link => link.item || [link.project, link.version].filter(Boolean).join(" ");
const periodPairs = (periods, own) => [["", "без периода"],
  ...periods.map(entry => [entry.period, `${periodName(entry.period)}${entry.is_now ? " · сейчас" : ""}`]),
  ...(own && !periods.some(entry => entry.period === own) ? [[own, own]] : [])];

function readLinks(text) {
  return text.split("\n").map(line => line.trim()).filter(Boolean).map(line => {
    const [first, ...others] = line.split(/\s+/);
    return /^[BDITP]-\d+/i.test(first) ? { item: first.toUpperCase() }
      : { project: first, ...(others.length ? { version: others.join(" ") } : {}) };
  });
}

// A goal that counts by records asks for them at once.
function openLinks(form) {
  if (["items", "milestones", "projects", "field"].includes(form.elements.measure.value)) {
    form.elements.links.closest("details").open = true;
  }
}

export async function askGoal(goal, { goals, periods, teams }, parent = 0) {
  const [{ portfolios }] = await Promise.all([api("portfolios")]);
  const numbers = fieldsOf("").filter(field => field.type === "number").map(field => [field.name, field.name]);
  const values = await ask({ title: goal ? "Изменить цель" : "Новая цель", redone: openLinks, fields: [
    { name: "title", title: "Чего хотим", required: true, value: goal?.title },
      { name: "description", title: "Зачем", type: "area", value: goal?.description, rows: 2 },
    { name: "owner", title: "Кто ведёт", options: [...peoplePairs()], value: goal?.owner ?? state.start.me.person },
    { name: "period", title: "Период", value: goal?.period || "", options: periodPairs(periods, goal?.period) },
    { name: "measure", title: "Как считать", value: goal?.measure || "manual", options: Object.entries(MEASURE_NAME) },
    { name: "start_value", title: "Было", type: "number", value: goal?.start_value ?? 0 },
      { name: "value", title: "Сейчас", type: "number", value: goal?.value ?? 0 },
    { name: "target_value", title: "Нужно", type: "number", value: goal?.target_value ?? 100 },
    { name: "unit_kind", title: "Чем меряем", value: goal?.unit_kind || "number", options: Object.entries(UNIT_KIND) },
    { name: "unit", title: "Единица", value: goal?.unit, hint: "игроков, $" },
    { type: "section", title: "По каким записям считать", isOpen: !!goal?.links.length },
    { name: "links", title: "Проекты, версии, записи", type: "area", rows: 3, value: (goal?.links || []).map(linkLine).join("\n"),
      hint: "По одному на строке, до 100: RailEmpire, RailEmpire 1.0.7 или T-12" },
    { name: "field", title: "Числовое поле (для суммы)", value: goal?.field || "", options: [["", "не нужно"], ...numbers] },
    { type: "section", title: "Место, группа, вид, даты", isOpen: !!parent },
    { name: "parent", title: "Входит в цель", value: goal?.parent || parent || "",
      options: [["", "сама по себе"], ...goals.filter(entry => entry.id !== goal?.id).map(entry => [entry.id, entry.title])] },
    { name: "weight", title: "Вес в той цели", type: "number", value: goal?.weight ?? 1, hint: "0: видна, но не считается" },
    { name: "team", title: "Какая группа отвечает", value: goal?.team || "",
      options: [["", "вся студия"], ...teams.map(team => [team.id, team.name])] },
    { name: "type", title: "Вид", value: goal?.type || "", options: [["", "без вида"], ...Object.entries(TYPE_OF_GOAL)] },
    { name: "start_date", title: "Своё начало", type: "date", value: goal?.start_date },
      { name: "due_date", title: "Свой срок", type: "date", value: goal?.due_date },
    { name: "remind_days", title: "Напоминать обновить число", value: goal?.remind_days || 0, options: REMIND },
    ...(portfolios.length ? [{ name: "portfolios", title: "Какие портфели держат цель", type: "checks",
      options: portfolios.map(entry => [entry.id, entry.title]),
      value: (goal?.portfolios || []).map(entry => String(entry.id ?? entry)) }] : [])] });
  if (!values) {
    return null;
  }
  const numbersOf = ["start_value", "value", "target_value", "weight", "remind_days"];
  // Dates that came from the old period go away with it.
  const isNewPeriod = goal && values.period !== goal.period;
  const dates = Object.fromEntries(["start_date", "due_date"]
    .map(name => [name, isNewPeriod && values[name] === (goal[name] || "") ? "" : values[name]]));
  return { ...values, ...dates, ...Object.fromEntries(numbersOf.map(name => [name, Number(values[name]) || 0])),
    parent: Number(values.parent) || 0, links: readLinks(values.links),
    ...(values.portfolios ? { portfolios: values.portfolios.map(Number) } : {}), title: values.title };
}

export const askUpdate = goal =>
  ask({ title: goal.title, button: "Написать",
  fields: [{ name: "health", title: "Состояние", options: healthOptions(), value: goal.health || "good" },
  ...(goal.measure !== "manual" ? [] : goal.unit_kind === "yes"
    ? [{ name: "value", title: "Сделано?", value: goal.value ? 1 : 0, options: [[0, "ещё нет"], [1, "да"]] }]
    : [{ name: "value", title: `Сейчас, ${goal.unit || "число"}`, type: "number", value: goal.value }]),
      { name: "text", title: "Что изменилось", type: "area", required: true }] });

export const askEnd = goal => ask({ title: `Закончить «${goal.title}»`, button: "Закончить", fields: [
  { name: "outcome", title: "Чем кончилось", options: Object.entries(OUTCOME_NAME), value: goal.progress >= 100 ? "achieved"
    : goal.progress >= 50 ? "partial" : "missed" },
  { name: "score", title: "Оценка, 0–100", type: "number", value: goal.progress },
    { name: "closing", title: "Что вышло и чему научились", type: "area", rows: 4 }] });

// Weights of the goals inside one goal, in one window: shares of the whole are counted from them.
export async function askWeights(goal, goals) {
  const inside = goals.filter(entry => entry.parent === goal.id);
  const values = await ask({ title: `Веса внутри «${goal.title}»`,
    text: "Доли считаются сами и вместе дают 100 %. Ноль: цель видна, но не считается.",
    fields: inside.map(entry => ({ name: `weight ${entry.id}`, title: entry.title, type: "number", value: entry.weight })) });
  return values && inside.map(entry => ({ id: entry.id, weight: Number(values[`weight ${entry.id}`]) || 0 }))
    .filter(({ id, weight }) => inside.find(entry => entry.id === id).weight !== weight);
}

export const askSettings = ({ mission, year_start: yearStart }) => ask({ title: "Цели студии", fields: [
  { name: "mission", title: "Зачем мы это делаем", type: "area", rows: 2, value: mission, hint: "Одна строка над всеми целями" },
  { name: "year_start", title: "Год студии начинается", value: yearStart, options: MONTHS.map((name, index) => [index + 1, name]) }] });

export async function askTemplate({ periods, teams, goals }) {
  const { templates } = await api("goal_templates");
  if (!templates.length) {
    await ask({ title: "Шаблонов целей пока нет", text: "Шаблон делается из цели: открой её, «⋯», «Сделать шаблоном».",
      button: "Понятно" });
    return null;
  }
  const values = await ask({ title: "Цели из шаблона", button: "Завести",
    fields: [{ name: "id", title: "Шаблон", options: templates.map(entry => [entry.id,
    `${entry.title} (${entry.goals.length})`]) },
      { name: "period", title: "Период", options: periodPairs(periods),
      value: periods.find(entry => entry.is_now && entry.period.includes("Q"))?.period },
  { name: "owner", title: "Кто ведёт", options: peoplePairs(), value: state.start.me.person },
    { name: "team", title: "Группа", options: [["", "вся студия"], ...teams.map(team => [team.id, team.name])] },
  { name: "parent", title: "Внутри цели", options: [["", "сама по себе"], ...goals.map(goal => [goal.id, goal.title])] }] });
  return values && { ...values, id: Number(values.id), ...(values.parent ? { parent: Number(values.parent) } : { parent: undefined }) };
}

export const askTemplateName = (goal, teams) =>
  ask({ title: "Сделать шаблоном", button: "Сделать", text: "Возьмёт цель со всеми вложенными: без чисел, людей и связей.", fields: [
  { name: "title", title: "Название шаблона", required: true, value: goal.title },
    { name: "team", title: "Для кого", options: [["", "вся студия"], ...teams.map(team => [team.id, team.name])] }] });
