// «Цели»: what we go to, by which day, and how far we are: a list, a table, a map; tabs of the studio, of groups, mine, own views.
import { changed } from "tracker/hooks";
import { ago, csvLine, html, icon, isoDate, markdown, saveFile, shortDate } from "tracker/base";
import { api, canEdit, isOwner, personName, projectTitle, state } from "tracker/api";
import { avatar, empty, HEALTH_LABEL } from "tracker/views";
import { ask } from "tracker/dialogs";
import { showActions } from "tracker/access_kit";
import { TYPE_OF_GOAL } from "tracker/chart_words";
import { askEnd, askGoal, askSettings, askTemplate, askTemplateName, askUpdate, askWeights } from "tracker/goal_ask";
import { goalMap } from "tracker/goal_map";
import { goalPage } from "tracker/goal_page";
import { amountText, MEASURE_NAME, numberText, OUTCOME_NAME, periodName, teamName, weightShare } from "tracker/goal_words";
import { healthMark, progressBar } from "tracker/health";
import { placeWith, settingSelect } from "tracker/scale_parts";
import { isViewOn, viewTabs } from "tracker/thing_views";

const FILTERS = ["scope", "period", "owner", "team", "health", "type", "text", "sort"];
const SCOPES = [["", "Все"], ["studio", "Студии"], ["teams", "Групп"], ["mine", "Мои"]];
const SHAPES = [["", "Список"], ["table", "Таблица"], ["map", "Карта"]];

export async function loadGoals({ filter }) {
  const wanted = Object.fromEntries(FILTERS.filter(name => filter[name]).map(name => [name, filter[name]]));
  const id = Number(filter.goal) || 0;
  const [everything, chosen, { teams }, { views }, one, asked] = await Promise.all([api("goals", { closed: true }),
    id ? null : api("goals", { ...wanted, ...(filter.closed ? { closed: true } : {}) }), api("teams"),
      api("thing_views", { kind: "goals" }),
    id ? api("goal", { id }) : null, id ? api("thing_requests", { kind: "goal", id }) : null]);
  return { ...everything, all: everything.goals, goals: (chosen || everything).goals, teams, views, one, requests: asked?.requests || [] };
}

// ---------------------------------------------------------------- the line above

function toolbar({ mission, teams, views, periods }, filter) {
  const page = "goals";
  const chip = (changes, title, isOn) => html`<a class="chipbutton ${isOn ? "on"
    : ""}" href="${placeWith(page, filter, changes)}">${title}</a>`;
  const select = (name, title, options) => settingSelect({ page, filter, name, title, options });
  const people = state.start.people.filter(person => person.active && person.role !== "guest").map(person => [person.id, person.name]);
  const ownTabs = viewTabs({ views, page, filter });
  const isOwnView = views.some(view => isViewOn(view, filter));
  const isScope = name => !isOwnView && (filter.scope || "") === name;
  const isChosen = ["owner", "team", "health", "type", "closed", "text"].filter(name => filter[name]).length;
  return html`${mission ? html`<p class="mission">${mission}</p>` : ""}
    <div class="pageparts" role="tablist">${SCOPES.map(([name, title]) =>
      html`<a role="tab" aria-selected="${isScope(name)}" class="${isScope(name) ? "on"
      : ""}" href="${placeWith(page, filter, { scope: name })}">${title}</a>`)}${ownTabs}</div>
    <div class="filters flat goalbar">${canEdit()
      ? html`<button type="button" class="primary" data-act="goal-new">${icon("plus", 16)} Новая цель</button>
        <button type="button" class="ghost" data-act="goal-template">Из шаблона</button>` : ""}
      ${select("period", "Период",
        [["", "Все периоды"], ...periods.map(entry => [entry.period, `${periodName(entry.period)}${entry.is_now ? " · сейчас" : ""}`])])}
      <span class="switch">${SHAPES.map(([name, title]) => chip({ view: name }, title, (filter.view || "") === name))}</span>
      <details class="more"><summary>Фильтры${isChosen ? ` · ${isChosen}` : ""}</summary><div class="moregrid">
        <label>Кто ведёт${select("owner", "Кто ведёт", [["", "Любой"], ["me", "Я"], ...people])}</label>
        <label>Группа${select("team", "Группа", [["", "Любая"], ...teams.map(team => [team.id, team.name])])}</label>
        <label>Состояние${select("health", "Состояние", [["", "Любое"], ["none", "Не писали"], ...Object.entries(HEALTH_LABEL)])}</label>
        <label>Вид${select("type", "Вид", [["", "Любой"], ...Object.entries(TYPE_OF_GOAL)])}</label>
        <label>Порядок${select("sort", "Порядок",
          [["", "По периодам"], ["title", "По названию"], ["progress", "Кто дальше всех"], ["due_date", "По сроку"],
          ["updated", "Свежие сверху"], ["owner", "По людям"], ["health", "По состоянию"]])}</label>
        ${chip({ closed: filter.closed ? "" : "1" }, "С законченными", filter.closed)}
        <button type="button" class="ghost" data-act="thing-view-new" data-kind="goals">Сохранить вид</button></div></details>
      <button type="button" class="ghost" data-act="goals-menu" aria-label="Что ещё" title="Что ещё">⋯</button></div>`;
}

// ---------------------------------------------------------------- the list

const linkText = link => (link.item ? html`<a href="#/item/${link.item}">${link.item}</a>`
  : html`<a href="#/project/${encodeURIComponent(link.project)}/list${link.version
    ? `?version=${encodeURIComponent(link.version)}&status=all` : ""}">${
    projectTitle(link.project)} ${link.version || ""}</a>`);

export const linksLine = goal =>
  (goal.links.length ? html`<p class="muted">Считается по:
  ${goal.links.slice(0, 12).map((link, index) => html`${index ? ", " : ""}${linkText(link)}`)}${
  goal.links.length > 12 ? ` и ещё ${goal.links.length - 12}` : ""}</p>` : "");

const weightMark = (goal, goals) => (goal.parent && goals.some(entry => entry.id === goal.parent && entry.measure === "goals")
  ? goal.weight > 0 ? html`<span class="muted" title="Какую часть цели выше она даёт">доля ${weightShare(goal, goals)} %</span>`
    : html`<span class="mark" title="Вес ноль">не считается</span>` : "");

export function goalLine(goal, goals, teams) {
  return html`<div class="goalline">${progressBar(goal.progress, goal.health)}<span class="muted">${numberText(goal)}</span>
    ${goal.measure === "manual" ? "" : html`<span class="muted">${MEASURE_NAME[goal.measure]}</span>`}${weightMark(goal, goals)}
    ${goal.due_date ? html`<span class="muted">срок ${shortDate(goal.due_date)}</span>` : ""}${goal.team
      ? html`<span class="muted">${teamName(teams, goal.team)}</span>` : ""}
    ${goal.closed && goal.outcome
      ? html`<span class="mark">${OUTCOME_NAME[goal.outcome]}${goal.score === null ? "" : `, ${goal.score}`}</span>` : ""}</div>`;
}

export const goalHead = goal => html`${goal.access === "closed" ? icon("lock", 14) : ""}${goal.type
  ? html`<span class="mark">${TYPE_OF_GOAL[goal.type]}</span>` : ""}${
  goal.period ? html`<span class="mark">${periodName(goal.period)}</span>` : ""}${healthMark(goal.health)}`;

function goalRow(goal, { goals, all, teams }) {
  const children = goals.filter(child => child.parent === goal.id);
  const { id } = goal;
  return html`<section class="panelbox goal ${goal.closed ? "done"
    : ""}"><header><h3><a href="#/goals?goal=${id}">${goal.title}</a></h3>${goalHead(goal)}<span class="grow"></span>
      ${goal.comments ? html`<a class="muted" href="#/goals?goal=${id}">${icon("comment", 14)} ${goal.comments}</a>` : ""}${goal.owner
        ? avatar(goal.owner) : ""}</header>
    ${goalLine(goal, all, teams)}
    ${goal.description ? html`<div class="text">${markdown(goal.description)}</div>` : ""}${linksLine(goal)}
    ${goal.update ? html`<article class="update h-${goal.update.health}"><span class="muted">${goal.update.author},
      ${ago(goal.update.created)}</span><div class="text">${
      markdown(goal.update.text)}</div></article>` : ""}
    ${canEdit() ? html`<div class="actions"><button type="button" class="ghost small" data-act="goal-update" data-id="${id}">Как
      идёт</button>
      <button type="button" class="ghost small" data-act="goal-new" data-parent="${id}">Вложенная</button>
      <button type="button" class="ghost small" data-act="goal-menu" data-id="${id}" aria-label="Что ещё сделать с целью">⋯</button></div>`
        : ""}
    ${children.length ? html`<div class="inner">${children.map(child => goalRow(child, { goals, all, teams }))}</div>` : ""}</section>`;
}

// ---------------------------------------------------------------- the table

const COLUMNS = [["title", "Цель"], ["owner", "Кто ведёт"], ["", "Группа"], ["period", "Период"], ["due_date", "Срок"],
  ["progress", "Пройдено"], ["", "Число"],
  ["health", "Состояние"], ["", "Вид"], ["updated", "Обновили"]];

function goalTable(goals, teams, filter) {
  return html`<div class="tablewrap"><table class="table goaltable"><thead><tr>${COLUMNS.filter(([, title]) => title !== "Группа"
    || teams.length).map(([name, title]) => html`<th>${name ? html`<a class="${filter.sort === name ? "on" : ""}"
    href="${placeWith("goals", filter, { sort: name === "period" ? "" : name })}">${title}</a>`
      : title}</th>`)}</tr></thead><tbody>${goals.map(goal => html`<tr
      class="${goal.closed ? "done" : ""}"><td><a href="#/goals?goal=${goal.id}">${goal.title}</a></td><td>${goal.owner
        ? personName(goal.owner) : "–"}</td>
      ${teams.length ? html`<td>${teamName(teams, goal.team) || "–"}</td>` : ""}<td>${goal.period ? periodName(goal.period)
        : "–"}</td><td>${goal.due_date ? shortDate(goal.due_date) : "–"}</td>
      <td class="progresscell">${progressBar(goal.progress, goal.health)}</td><td>${numberText(goal)
        || MEASURE_NAME[goal.measure]}</td><td>${healthMark(goal.health) || "–"}</td>
      <td>${TYPE_OF_GOAL[goal.type] || "–"}</td><td>${ago(goal.updated || goal.created)}</td></tr>`)}</tbody></table></div>`;
}

export function goalsView(extra, { filter }) {
  if (extra.one) {
    return goalPage(extra);
  }
  const { goals, all, teams } = extra;
  const isTop = goal => !goal.parent || !goals.some(entry => entry.id === goal.parent);
  const nothing = empty("Целей пока нет", "Цель это число, к которому идём: например D1 40 %, или версия, которую надо выпустить.");
  const shapes = { table: () => goalTable(goals, teams, filter), map: () => goalMap(goals) };
  return html`<div class="overview wide goals">${toolbar(extra, filter)}
    ${goals.length ? shapes[filter.view]?.() || goals.filter(isTop).map(goal => goalRow(goal, { goals, all, teams })) : nothing}</div>`;
}

// ---------------------------------------------------------------- what is done with them

const goalOf = (extra, id) => extra.all.find(goal => goal.id === Number(id));

function saveTable({ goals, teams }) {
  const comma = value => String(value ?? "").replace(".", ",");
  const lines = [["Цель", "Внутри цели", "Кто ведёт", "Группа", "Период", "Начало", "Срок", "Пройдено, %", "Число", "Нужно", "Единица",
    "Состояние", "Вид", "Чем кончилось", "Оценка"],
    ...goals.map(goal => [goal.title, goals.find(entry => entry.id === goal.parent)?.title || "", goal.owner ? personName(goal.owner) : "",
      teamName(teams, goal.team), goal.period,
      goal.start_date, goal.due_date, goal.progress, comma(goal.value), comma(goal.target_value),
        amountText(goal, 0).replace(/^\S+\s?/, ""), HEALTH_LABEL[goal.health] || "",
      TYPE_OF_GOAL[goal.type] || "", OUTCOME_NAME[goal.outcome] || "", comma(goal.score)])];
  saveFile(`цели ${isoDate(new Date())}.csv`, `\uFEFF${lines.map(csvLine).join("\r\n")}`, "text/csv");
  return false;
}

async function removeGoal(goal) {
  const values = await ask({ title: `Убрать «${goal.title}» совсем?`,
    text: "Числа, слова и разговор о ней пропадут. Законченную цель лучше закончить с оценкой.", button: "Убрать", danger: true });
  if (!values) {
    return false;
  }
  await api("goal_remove", { id: goal.id });
  location.hash = "#/goals";
  return true;
}

function menuOf(goal, extra) {
  const hasInner = extra.all.some(entry => entry.parent === goal.id);
  return [["Изменить", async () => {
    const values = await askGoal(goal, { ...extra, goals: extra.all });
    return values ? api("goal_save", { id: goal.id, ...values }) : false;
  }], goal.closed ? ["Открыть снова", () => api("goal_save", { id: goal.id, closed: false })] : ["Закончить с оценкой", async () => {
    const values = await askEnd(goal);
    return values ? api("goal_save",
      { id: goal.id, closed: true, outcome: values.outcome, closing: values.closing,
      ...(values.score === "" ? {} : { score: Number(values.score) }) }) : false;
  }], ...(hasInner && goal.measure === "goals" ? [["Веса вложенных целей", async () => {
    const weights = await askWeights(goal, extra.all);
    for (const entry of weights || []) {
      await api("goal_save", entry);
    }
    return !!weights;
  }]] : []), ["Сделать шаблоном", async () => {
    const values = await askTemplateName(goal, extra.teams);
    return values ? api("goal_template_save", { goal: goal.id, ...values }) : false;
  }], ["Убрать совсем", () => removeGoal(goal), true]];
}

export const GOAL_ACTIONS = {
  async "goal-new"({ parent }, { extra }) {
    const values = await askGoal(null, { ...extra, goals: extra.all }, Number(parent) || 0);
    if (values) {
      await api("goal_save", values);
      changed();
    }
  },
  async "goal-update"({ id }, { extra }) {
    const goal = goalOf(extra, id);
    const values = await askUpdate(goal);
    if (values) {
      await api("goal_update", { id: goal.id, health: values.health, text: values.text,
        ...(values.value ? { value: Number(values.value) } : {}) });
      changed();
    }
  },
  "goal-menu"({ id }, { extra }) {
    const goal = goalOf(extra, id);
    showActions(goal.title, "", menuOf(goal, extra));
  },
  async "goal-template"(_, { extra }) {
    const values = await askTemplate(extra);
    if (values) {
      await api("goal_template_use", values);
      changed();
    }
  },
  "goals-menu"(_, { extra }) {
    showActions("Цели", "", [["Сохранить таблицу, CSV", () => saveTable(extra)],
      ["Напечатать или сохранить в PDF", () => window.print() || false],
      ...(canEdit() ? [["Убрать шаблон целей", removeTemplate]] : []), ...(isOwner() ? [["Зачем мы это делаем, начало года", async () => {
        const values = await askSettings(extra);
        return values ? api("goal_settings_set", { mission: values.mission, year_start: Number(values.year_start) }) : false;
      }]] : [])]);
  },
};

async function removeTemplate() {
  const { templates } = await api("goal_templates");
  const mine = templates.filter(entry => entry.person === state.start.me.person || isOwner());
  const values = mine.length
    && await ask({ title: "Какой шаблон убрать", button: "Убрать",
    fields: [{ name: "id", title: "Шаблон", options: mine.map(entry => [entry.id, entry.title]) }] });
  return values ? api("goal_template_remove", { id: Number(values.id) }) : false;
}
