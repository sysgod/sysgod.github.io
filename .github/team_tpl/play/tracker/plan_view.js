// How «Сроки» look: the scale, rows, order, colours, columns on the left. Kept in this browser, for every project apart.
import { html, raw } from "tracker/base";
import { label, personName, projectTitle, state, vocabulary } from "tracker/api";
import { PRIORITY_LABEL } from "tracker/views";
import { option } from "tracker/dialogs";

const SCALE_KEY = "tracker_scale";
const VIEW_KEY = "tracker_plan_";

// Points per day; «Всё» counts its own.
export const SCALES = { hours: ["Часы", 480], days: ["Дни", 28], weeks: ["Недели", 11], months: ["Месяцы", 4], quarters: ["Кварталы", 1.6],
  years: ["Годы", 0.6],
  all: ["Всё", 0] };
export const scaleName = () => SCALES[localStorage.getItem(SCALE_KEY)] ? localStorage.getItem(SCALE_KEY) : "days";
export const setScale = name => localStorage.setItem(SCALE_KEY, name);

const isNarrow = () => innerWidth <= 860;
const START_VIEW = { rows: "", sort: "start", color: "type", subtasks: "nested", fields: ["assignee", "days"], critical: false, ask: false,
  snapshot: 0 };

export function viewOf(project) {
  const saved = JSON.parse(localStorage.getItem(VIEW_KEY + project) || "{}");
  return { ...START_VIEW, list: !isNarrow(), tray: false, ...saved };
}
export const setView = (project, changes) => localStorage.setItem(VIEW_KEY + project,
  JSON.stringify({ ...JSON.parse(localStorage.getItem(VIEW_KEY + project) || "{}"), ...changes }));

const ownFields = project => (state.start?.projects.find(entry => entry.key === project)?.custom_fields || []);
const isChoice = field => ["select", "multi", "person"].includes(field.type);

// What a record may be sorted into rows and coloured by: [name, title].
export const groupFields = project => [["section", "Разделы"], ["assignee", "Люди"], ["status", "Статусы"], ["priority", "Приоритеты"],
  ["type", "Типы"],
  ["subtype", "Виды"], ...(project ? [] : [["project", "Проекты"]]),
    ...ownFields(project).filter(isChoice).map(field => [`custom:${field.name}`, field.name])];

export const listFields = project => [["assignee", "Кому"], ["days", "Дней"], ["start_date", "Начало"], ["due_date", "Срок"],
  ["status", "Статус"],
  ["priority", "Приоритет"], ["slack", "Запас"], ["late", "Опоздание"], ...ownFields(project).map(field => [`custom:${field.name}`,
    field.name])];

export function valueOf(item, name) {
  const value = name.startsWith("custom:") ? item.custom?.[name.slice(7)] : item[name];
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export function valueTitle(name, value, { sections = [], project = "" } = {}) {
  if (value === "") {
    return { section: "Без раздела", assignee: "Никому", subtype: "Обычные", project: "Без проекта" }[name] || "Пусто";
  }
  if (name.startsWith("custom:")) {
    const field = ownFields(project).find(entry => entry.name === name.slice(7));
    return field?.type === "person" ? personName(value) : String(value);
  }
  return { section: () => sections.find(section => section.id === value)?.title || "Без раздела", assignee: () => personName(value),
    status: () => label(value),
    priority: () => PRIORITY_LABEL[value], type: () => vocabulary().types[value], subtype: () => ({ milestone: "Вехи",
      approval: "Согласования",
      art: "Графика" })[value], project: () => projectTitle(value) }[name]?.() || String(value);
}

// The values of a field in the order people expect: sections as in the project, statuses along the way of a record, the empty one last.
export function orderedValues(name, items, { sections = [], project = "" } = {}) {
  const present = [...new Set(items.map(item => valueOf(item, name)))];
  const words = knownWords();
  const known = { section: sections.map(section => section.id), status: words.work_statuses, priority: words.priorities,
    type: Object.keys(words.types || {}) }[name]
    || ownFields(project).find(field => `custom:${field.name}` === name)?.options || [];
  const rank = value => value === "" ? Infinity : known.includes(value) ? known.indexOf(value) : known.length;
  return present.sort((left, right) => rank(left) - rank(right) || valueTitle(name, left, { sections, project })
    .localeCompare(valueTitle(name, right, { sections, project }), "ru"));
}
const knownWords = () => state.start ? vocabulary() : { work_statuses: [], priorities: [], types: {} };

const TONES = 8;
const FIXED_TONES = { type: { bug: "var(--critical)", change: "var(--amber)", task: "var(--accent)", idea: "var(--violet)" },
  priority: { blocker: "var(--critical)", high: "var(--amber)", normal: "var(--accent)", low: "var(--line-strong)" },
  status: { in_work: "var(--accent)", check: "var(--amber)", clarify: "var(--amber)", done: "var(--good)", triage: "var(--violet)" } };

// Colour of every value: the fixed ones as in the rest of the tracker, the others by turn.
export function tonesOf(name, values) {
  return new Map(values.map((value, index) => [value, value === "" ? "var(--line-strong)" : FIXED_TONES[name]?.[value]
    || `var(--tone-${index % TONES})`]));
}

const choice = (name, title, options, chosen) => html`<label>${title}<select
  data-plan-view="${name}">${options.map(([value, text]) => option(value, text, chosen))}</select></label>`;
const flag = (name, title, isOn) => html`<label class="flag"><input type="checkbox" data-plan-view="${name}" ${isOn ? raw("checked") : ""}>
  ${title}</label>`;

export function viewPanel({ project, view, plan, isOpen, canEdit }) {
  return html`<details class="more planview" ${isOpen ? raw("open") : ""}><summary>Вид и план</summary><div class="moregrid">
    ${choice("rows", "Дорожки", [["none", "Без дорожек"], ...groupFields(project)], view.rows)}
    ${choice("sort", "Порядок", [["start", "По началу"], ["due", "По сроку"], ["title", "По названию"], ["priority", "По приоритету"],
      ["position", "Как в списке"]], view.sort)}
    ${choice("color", "Цвет полос", groupFields(project).map(([name, title]) => [name, title]), view.color)}
    ${choice("subtasks", "Подзадачи", [["nested", "Под своей записью"], ["mixed", "Вперемешку"], ["hide", "Не показывать"]], view.subtasks)}
    ${plan?.snapshots.length ? choice("snapshot", "Сравнить со снимком", [["0", "Не сравнивать"],
      ...plan.snapshots.map(row => [String(row.id), row.title])],
      String(view.snapshot)) : ""}
    ${flag("list", "Таблица слева", view.list)}${canEdit ? flag("ask", "Сдвиг сначала показать", view.ask) : ""}
    <fieldset class="planfields"><legend>Столбцы слева</legend>${listFields(project).map(([name, title]) => html`<label class="flag"><input
      type="checkbox"
      data-plan-field="${name}" ${view.fields.includes(name) ? raw("checked") : ""}> ${title}</label>`)}</fieldset>
    ${canEdit && project ? html`<button type="button" class="ghost" data-act="plan-auto">Расставить даты…</button>
      <button type="button" class="ghost" data-act="plan-snapshot">Снимок плана…</button>
      ${view.snapshot && plan?.snapshots.some(row => row.id === view.snapshot) ? html`<button type="button" class="ghost danger"
        data-act="plan-snapshot-remove">Удалить снимок</button>` : ""}
      <a class="ghost" href="#/project/${encodeURIComponent(project)}/overview">Рабочие дни</a>
      <button type="button" class="ghost" data-act="plan-share">Показать наружу…</button>` : ""}</div></details>`;
}
