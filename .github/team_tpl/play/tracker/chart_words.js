// Words of the charts: kinds, groups, measures, what a chart speaks about, a name of a column in human words, a value with its unit.
import { durationText, shortDate } from "tracker/base";
import { label, personName, projectTitle, state, vocabulary } from "tracker/api";
import { periodName } from "tracker/goal_words";
import { HEALTH_LABEL, PRIORITY_LABEL, SUBTYPE_LABEL, TYPE_PLURAL } from "tracker/views";

export const KIND_LABEL = { bar: "полосы", column: "столбцы", stack: "столбцы из частей", group: "столбцы рядом",
  lollipop: "точки на ножках",
  line: "линия по времени", donut: "кольцо", number: "одно число", burnup: "заведено и закрыто", burndown: "сколько осталось" };
export const ABOUT_LABEL = { items: "записи", stages: "время в каждом состоянии", projects: "проекты", portfolios: "портфели",
  goals: "цели", people: "люди" };
export const GROUP_LABEL = { status: "по статусу", type: "по типу", subtype: "по виду задачи", priority: "по приоритету",
  assignee: "по людям",
  author: "кто завёл", project: "по проектам", section: "по разделам", version: "по версии", found_in: "где нашли",
    fixed_in: "где исправили", tag: "по меткам",
  created_day: "по дню создания", created_week: "по неделе создания", created_month: "по месяцу создания", closed_day: "по дню закрытия",
  closed_week: "по неделе закрытия", closed_month: "по месяцу закрытия", due_date: "по сроку",
  kind: "по своему виду", stage: "по своему состоянию" };
// What projects, portfolios, goals and people are grouped by and what is counted about them (core/chart_things.mjs).
export const THING_GROUPS = {
  projects: { health: "по состоянию", owner: "по ведущему", status: "живой или в архиве", kind: "по виду", due_month: "по месяцу срока",
    portfolio: "по портфелям", team: "по группам людей", project: "каждый проект" },
  portfolios: { portfolio: "каждый портфель", health: "по состоянию", owner: "по ведущему" },
  goals: { goal: "каждая цель", health: "по состоянию", owner: "по ведущему", period: "по периоду", type: "по виду",
    team: "по группам людей",
    state: "открытые и законченные" },
  people: { person: "каждый человек", role: "по роли", team: "по группам людей" },
};
const WORK = { "sum:open": "открытых записей", "sum:closed": "закрытых записей", "sum:late": "опаздывают" };
const HOURS = { "sum:estimate": "часы по оценке", "sum:spent": "потраченные часы" };
export const THING_MEASURES = {
  projects: { count: "сколько проектов", "average:progress": "готовность", ...WORK, ...HOURS, "max:silent_days": "сколько дней молчит" },
  portfolios: { count: "сколько портфелей", "average:progress": "готовность", "sum:projects": "проектов внутри", ...WORK, ...HOURS },
  goals: { count: "сколько целей", "average:progress": "сколько пройдено", "average:score": "оценка в конце" },
  people: { count: "сколько людей", ...WORK, "sum:spent": "часы за 30 дней" },
};
export const STAGE_MEASURES = { average: "дней в среднем", median: "дней, обычная запись", max: "дней, самое долгое" };
export const MEASURE_LABEL = {
  count: "сколько записей", "sum:estimate": "часы по оценке, всего", "average:estimate": "оценка в среднем",
    "median:estimate": "оценка обычной записи",
  "sum:spent": "потраченные часы, всего", "average:spent": "потрачено в среднем", "average:close_days": "дней до закрытия, в среднем",
  "median:close_days": "дней до закрытия, обычная запись", "max:close_days": "дней до закрытия, самое долгое",
    "average:age_days": "сколько дней открыта, в среднем",
  "max:age_days": "сколько дней открыта, самая старая", "sum:reopened": "сколько раз открывали снова",
};
const OLD_MEASURES = { estimate: "sum:estimate", spent: "sum:spent" };
const WAY_LABEL = { sum: "сумма", average: "среднее", median: "обычное", max: "наибольшее", min: "наименьшее" };

export const ownMeasures = name => Object.entries(WAY_LABEL).map(([way, words]) => [`${way}:custom:${name}`, `${name}: ${words}`]);

export function measureName({ about = "items" }, measure = "count") {
  const known = THING_MEASURES[about] || (about === "stages" ? STAGE_MEASURES : MEASURE_LABEL);
  const name = OLD_MEASURES[measure] || measure;
  const [way, what, ...rest] = name.split(":");
  return known[name] || (what === "custom" ? `${rest.join(":")}, ${WAY_LABEL[way]}` : about === "stages" ? STAGE_MEASURES[way]
    || STAGE_MEASURES.average : name);
}

export function groupsOf(about, fields = []) {
  if (THING_GROUPS[about]) {
    return Object.entries(THING_GROUPS[about]);
  }
  return about === "stages" ? [["status", "по состоянию"]]
    : [...Object.entries(GROUP_LABEL), ...fields.map(field => [`custom:${field.name}`, `поле «${field.name}»`])];
}

export function measuresOf(about, fields = []) {
  if (THING_MEASURES[about]) {
    return Object.entries(THING_MEASURES[about]);
  }
  return about === "stages" ? Object.entries(STAGE_MEASURES)
    : [...Object.entries(MEASURE_LABEL), ...fields.filter(field => field.type === "number").flatMap(field => ownMeasures(field.name))];
}

export const TYPE_OF_GOAL = { okr: "OKR", kpi: "KPI", commitment: "обязательство", dream: "мечта" };
const STATUS_OF_PROJECT = { active: "в работе", archived: "в архиве", template: "шаблон" };
const ROLE = { owner: "владелец", member: "участник", tester: "тестировщик" };
const NOTHING = { version: "Без версии", section: "Без раздела", due_date: "Без срока", tag: "Без метки", project: "Без проекта",
  health: "Не писали",
  team: "Без группы", portfolio: "Вне портфелей", period: "Без периода", due_month: "Без срока", owner: "Никто", assignee: "Никому",
    person: "Никто" };
const MONTH = new Intl.DateTimeFormat("ru", { month: "short", year: "numeric" });
const monthName = text => MONTH.format(new Date(`${text.slice(0, 7)}-15T12:00:00`));

export function nameOf({ about = "items", group = "status", labels = {} }, name) {
  const text = String(name ?? "");
  if (labels[text]) {
    return labels[text];
  }
  if (!text) {
    return NOTHING[group] || "Пусто";
  }
  const readers = { type: about === "goals" ? key => TYPE_OF_GOAL[key] : key => TYPE_PLURAL[key], priority: key => PRIORITY_LABEL[key],
    subtype: key => SUBTYPE_LABEL[key],
    status: about === "projects" ? key => STATUS_OF_PROJECT[key] : label, assignee: personName, owner: personName,
      author: key => personName(key.split("@")[0]),
    project: about === "items" ? projectTitle : null, health: key => HEALTH_LABEL[key], role: key => ROLE[key], period: periodName,
      state: key => ({ open: "открытые", closed: "законченные" })[key] };
  if (/_month$/.test(group)) {
    return monthName(text);
  }
  return /_(day|week)$|^due_date$/.test(group) ? shortDate(text) : readers[group]?.(text) || text;
}

const oneDigit = new Intl.NumberFormat("ru", { maximumFractionDigits: 1 });
export function valueText(unit, value) {
  const number = value || 0;
  return { minutes: () => durationText(Math.round(number)) || "0", days: () => `${oneDigit.format(number)} дн.`,
    percent: () => `${Math.round(number)} %` }[unit]?.()
    ?? oneDigit.format(number);
}
export const tickText = (unit, value) => (unit === "minutes" ? oneDigit.format(value / 60) : oneDigit.format(value));
// Hours stand on round hours, not on a hundred minutes.
export const tickUnit = unit => (unit === "minutes" ? 60 : 1);

// The colour follows the thing and not its place: words of the tracker stand in the order of the tracker, the rest by the alphabet.
export function colorsOf({ group, colors = {} }, names) {
  const words = vocabulary();
  const order = { status: [...words.work_statuses, ...words.idea_statuses], type: Object.keys(words.types), priority: words.priorities,
    health: Object.keys(HEALTH_LABEL) }[group] || [];
  const place = name => (order.includes(name) ? order.indexOf(name) : order.length);
  const sorted = [...names].sort((first, second) => place(first) - place(second) || first.localeCompare(second, "ru"));
  return new Map(sorted.map((name, index) => [name, colors[name] || (index % 6) + 1]));
}

export const fieldsOf = project => state.start.projects.filter(entry => !project || entry.key === project)
  .flatMap(entry => entry.custom_fields || [])
  .filter((field, index, all) => field.type !== "formula" && all.findIndex(other => other.name === field.name) === index);
