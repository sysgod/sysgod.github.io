// «Портфели»: several projects side by side: a table, a time line, charts, the load of people, news, letters, goals.
import { asked as askedOf, changed, partsOf } from "tracker/hooks";
import { ago, csvLine, html, icon, isoDate, markdown, plural, saveFile } from "tracker/base";
import { api, attempt, canEdit, isGuest, personName, projectTitle, state } from "tracker/api";
import { empty, HEALTH_LABEL } from "tracker/views";
import { ask, askSure } from "tracker/dialogs";
import { LEVEL_TITLE, nameOf, showActions } from "tracker/access_kit";
import { chartsView } from "tracker/charts";
import { activeProjects, healthMark, peoplePairs } from "tracker/health";
import { askDates, planChange, portfolioPlan } from "tracker/portfolio_plan";
import { askColumns, cellText, projectsTable } from "tracker/portfolio_table";
import { askGoalsOf, askLetter, mailView, newsView, portfolioGoals } from "tracker/portfolio_talk";
import { placeWith, settingSelect } from "tracker/scale_parts";
import { slidesButton } from "tracker/slides";
import { requestsBox, viewTabs } from "tracker/thing_views";
import { loadPortfolioLoad, projectLoadView } from "tracker/workload";

const FILTERS = ["health", "owner", "text", "sort", "group"];
const PARTS = [["", "Проекты"], ["charts", "Графики"], ["load", "Загрузка"], ["news", "Ход"], ["mail", "Письма"], ["goals", "Цели"]];

// ---------------------------------------------------------------- the list

export const loadPortfolios = ({ filter }) => api("portfolios", filter.archived ? { archived: true } : {});

export function portfoliosView({ portfolios }, { filter }) {
  const tile = entry => html`<a class="panelbox projecttile" href="#/portfolio?id=${entry.id}"><h3>${entry.access === "closed"
    ? icon("lock", 14) : ""}${entry.title}
      ${entry.archived ? html`<span class="mark">в архиве</span>` : ""}</h3>
    ${entry.parent ? html`<p class="muted">внутри «${portfolios.find(other => other.id === entry.parent)?.title || "другого портфеля"}»</p>`
      : ""}
    ${entry.update ? html`<p>${healthMark(entry.update.health)} <span class="muted">${ago(entry.update.created)}</span></p>` : ""}
    <p class="muted">${plural(entry.projects.length, "проект", "проекта", "проектов")}: ${entry.projects.map(projectTitle)
      .join(", ")}</p></a>`;
  return html`<div class="overview"><div class="actions">${canEdit()
    ? html`<button type="button" class="primary" data-act="portfolio-new">${icon("plus", 16)} Новый портфель</button>` : ""}
      <a class="chipbutton ${filter.archived ? "on" : ""}" href="${filter.archived ? "#/portfolios" : "#/portfolios?archived=1"}">С
        архивом</a></div>
    ${portfolios.length ? html`<div class="projectgrid">${portfolios.map(tile)}</div>`
    : empty("Портфелей пока нет", "Портфель это несколько проектов на одном экране: готовность, сроки, вехи и блокеры рядом.")}</div>`;
}

// ---------------------------------------------------------------- one portfolio

async function loadGoalsPart(id) {
  const [everything, { goals },
    { teams }] = await Promise.all([api("goals", { closed: true }), api("goals", { portfolio: id, closed: true }), api("teams")]);
  return { ...everything, all: everything.goals, goals, teams };
}

const LOADERS = {
  charts: async id => ({ board: await api("sheet", { portfolio: id }) }),
  load: async id => ({ table: await loadPortfolioLoad(id) }),
  news: async id => ({ news: await api("portfolio_news", { id }) }),
  mail: id => api("portfolio_messages", { id }),
  goals: loadGoalsPart,
};

export async function loadPortfolio({ filter }) {
  const id = Number(filter.id) || 0;
  const wanted = Object.fromEntries(FILTERS.filter(name => filter[name]).map(name => [name, filter[name]]));
  const isTable = !LOADERS[filter.part];
  const [portfolio, part, asked,
    { views }, more] = await Promise.all([api("portfolio", { id, ...(isTable ? wanted : {}), ...(isTable && filter.late ? { late: true } : {}) }),
    LOADERS[filter.part]?.(id), isGuest() ? { requests: [] } : api("thing_requests", { kind: "portfolio", id }),
      api("thing_views", { kind: "portfolio", thing: id }), isTable && !isGuest() ? askedOf("portfolioData", id) : {}]);
  return { ...portfolio, ...part, ...more, requests: asked.requests, views };
}

function filtersLine({ portfolio, columns, projects }, filter) {
  const select = (name, title, options) => settingSelect({ page: "portfolio", filter, name, title, options });
  const isChosen = ["health", "owner", "late", "text"].filter(name => filter[name]).length;
  const own = columns.filter(column => column.type.startsWith("own_")).map(column => [column.name, `По полю «${column.title}»`]);
  return html`<div class="filters flat">${canEdit()
    ? html`<button type="button" class="primary" data-act="portfolio-add" data-id="${portfolio.id}">${icon("plus", 16)} Проект</button>
      <button type="button" class="ghost" data-act="portfolio-columns" data-id="${portfolio.id}">Колонки</button>` : ""}
    <details class="more"><summary>Фильтры${isChosen ? ` · ${isChosen}` : ""}</summary><div class="moregrid">
      <label>Состояние${select("health", "Состояние", [["", "Любое"], ["none", "Никто не писал"], ...Object.entries(HEALTH_LABEL)])}</label>
      <label>Ведущий${select("owner", "Ведущий", [["", "Любой"], ["me", "Я"], ...peoplePairs().slice(1)])}</label>
      <label>Собрать${select("group", "Собрать в группы",
        [["", "Без групп"], ["owner", "По ведущему"], ["health", "По состоянию"], ["kind", "По виду"], ...own])}</label>
      <a class="chipbutton ${filter.late ? "on" : ""}" href="${placeWith("portfolio", filter, { late: filter.late ? "" : "1" })}">Только с
        опозданиями</a>
      <button type="button" class="ghost" data-act="thing-view-new" data-kind="portfolio">Сохранить вид</button></div></details>
    <span class="muted">${plural(projects.length, "проект", "проекта", "проектов")}</span></div>`;
}

const tablePart = (extra, filter) => html`${filtersLine(extra, filter)}<section class="panelbox"><h3>Проекты</h3>${projectsTable(extra,
  filter)}</section>
  ${partsOf("inPortfolio").map(entry => entry.view(extra))}<section class="panelbox"><h3>Сроки и вехи</h3>${portfolioPlan(extra)}</section>`;

const VIEWS = {
  charts: ({ board }) => chartsView(board),
  load: ({ table, portfolio }) => projectLoadView({ table, portfolio: portfolio.id }),
  news: newsView,
  mail: mailView,
  goals: portfolioGoals,
};

export function portfolioView(extra, { filter }) {
  const { portfolio, update, views, requests } = extra;
  const { id } = portfolio;
  const part = VIEWS[filter.part] ? filter.part : "";
  const parts = html`<div class="pageparts"
    role="tablist">${PARTS.map(([name, title]) => html`<a role="tab" aria-selected="${part === name}" class="${part === name ? "on" : ""}"
    href="${placeWith("portfolio", { id }, { part: name })}">${title}</a>`)}${viewTabs({ views, page: "portfolio", filter,
      kept: ["id", "part"] })}</div>`;
  return html`<div class="overview wide portfoliopage">${portfolio.description
    ? html`<div class="text">${markdown(portfolio.description)}</div>` : ""}
    <div class="thingline">${portfolio.archived ? html`<span class="mark">в архиве</span>` : ""}${update
      ? html`${healthMark(update.health)} <span class="muted grow lineclamp">${update.text.replace(/[*_`#>]/g, "")}</span>`
      : html`<span class="grow"></span>`}<span class="muted">${portfolio.owner ? `ведёт ${personName(portfolio.owner)}` : ""}</span>
      ${canEdit() ? partsOf("aboutThing").map(entry => entry.view("portfolio", portfolio)) : ""}
      ${canEdit() ? html`<button type="button" class="ghost" data-act="portfolio-edit" data-id="${id}">Изменить</button>`
        : ""}${slidesButton}
      <button type="button" class="ghost" data-act="portfolio-menu" data-id="${id}"
        aria-label="Что ещё сделать с портфелем">⋯</button></div>
    ${parts}${requestsBox(requests)}${part ? VIEWS[part](extra) : tablePart(extra, filter)}</div>`;
}

// ---------------------------------------------------------------- what is done with it

async function askPortfolio(portfolio, chosen) {
  const { portfolios } = await api("portfolios");
  const values = await ask({ title: portfolio ? "Изменить портфель" : "Новый портфель",
    fields: [{ name: "title", title: "Название", required: true, value: portfolio?.title },
    { name: "description", title: "О чём", type: "area", rows: 2, value: portfolio?.description },
    { name: "owner", title: "Кто ведёт", options: peoplePairs(), value: portfolio?.owner ?? state.start.me.person },
    { name: "projects", title: "Проекты", type: "checks", options: activeProjects(), value: chosen },
    { name: "parent", title: "Внутри портфеля", value: portfolio?.parent || 0,
      options: [[0, "Сам по себе"], ...portfolios.filter(entry => entry.id !== portfolio?.id)
      .map(entry => [entry.id, entry.title])] }] });
  return values && { ...values, parent: Number(values.parent) };
}

function saveTable({ portfolio, columns, projects, total }) {
  const plain = (column, value) => (column.type === "minutes" ? value ? String(Math.round(value / 6) / 10).replace(".", ",") : ""
    : typeof value === "number" ? String(Math.round(value * 100) / 100).replace(".", ",") : /date$/.test(column.type) ? value || ""
      : cellText(column.type, value));
  const head = column => (column.type === "minutes" ? `${column.title}, ч` : column.type === "percent" ? `${column.title}, %`
    : column.title);
  const lines = [["Проект", ...columns.map(head)],
    ...projects.map(project => [project.title, ...columns.map(column => plain(column, project.cells[column.name]))]),
    ["Всего", ...columns.map(column => plain(column, total[column.name]))]];
  saveFile(`${portfolio.title} ${isoDate(new Date())}.csv`.replace(/[\\/:*?"<>|]/g, " "), `\uFEFF${lines.map(csvLine).join("\r\n")}`,
    "text/csv");
  return false;
}

async function copyPortfolio(portfolio) {
  const values = await ask({ title: "Скопировать портфель", button: "Скопировать",
    text: "Возьмёт проекты, колонки, свои поля и графики. Доступ не копируется.",
    fields: [{ name: "title", title: "Название копии", required: true, value: `${portfolio.title}, копия` }] });
  if (values) {
    location.hash = `#/portfolio?id=${(await api("portfolio_copy", { id: portfolio.id, title: values.title })).id}`;
  }
  return false;
}

async function removePortfolio(portfolio) {
  if (await askSure(`Убрать портфель «${portfolio.title}»?`, "Проекты и записи останутся. Архив надёжнее: из него портфель можно вернуть.",
    "Убрать")) {
    await api("portfolio_remove", { id: portfolio.id });
    location.hash = "#/portfolios";
  }
  return false;
}

async function askOpening(portfolio) {
  const levels = ["view", "comment", "edit"].map(level => [level, LEVEL_TITLE[level]]);
  const values = await ask({ title: "Открыть и проекты портфеля",
    text: "Кому открыт портфель, тому откроются и его проекты: сейчас и дальше. Только проекты, которыми распоряжаешься ты; ничей доступ "
    + "не станет меньше.",
    fields: [{ name: "level", title: "Что человек сможет", value: portfolio.opens_projects || "",
      options: [["", "не открывать проекты"], ...levels] }] });
  if (!values) {
    return false;
  }
  const { opened, skipped } = await api("portfolio_open_projects", { id: portfolio.id, level: values.level });
  if (values.level) {
    await ask({ title: "Готово", button: "Понятно",
      text: `Открыто проектов: ${opened.length}.${skipped ? ` Не твои, их откроют ведущие: ${skipped}.` : ""}` });
  }
  return true;
}

function menuOf(extra) {
  const { portfolio } = extra;
  return [["Сохранить таблицу, CSV", () => saveTable(extra)], ["Напечатать или сохранить в PDF", () => window.print() || false],
    ...(canEdit() ? [
    ["Написать, как дела", () => {
      location.hash = placeWith("portfolio", { id: portfolio.id, part: "news" });
      return false;
    }], ["Открыть и проекты портфеля", () => askOpening(portfolio)], ["Скопировать", () => copyPortfolio(portfolio)],
    [portfolio.archived ? "Вернуть из архива" : "В архив",
      () => api("portfolio_archive", { id: portfolio.id, archived: !portfolio.archived })],
    ["Убрать совсем", () => removePortfolio(portfolio), true]] : [])];
}

async function addProject({ portfolio, projects }) {
  const held = projects.map(project => project.key);
  const templates = state.start.projects.filter(project => project.status === "template").map(project => [project.key, project.title]);
  const values = await ask({ title: "Положить проект в портфель", button: "Добавить", fields: [
    { name: "key", title: "Готовый проект", options: [["", "не выбран"], ...activeProjects().filter(([key]) => !held.includes(key))] },
    { type: "section", title: "Или новый по шаблону", isOpen: false }, { name: "title", title: "Название" },
    { name: "name", title: "Имя латиницей", hint: "Им проект зовут в командах, позже не меняется" },
    { name: "copy_of", title: "Шаблон", options: [["", "не выбран"], ...templates, ...activeProjects()] },
      { name: "start", title: "Первый день", type: "date" }] });
  if (!values || (!values.key && !values.name)) {
    return false;
  }
  if (values.key) {
    return api("portfolio_project_add", { id: portfolio.id, key: values.key });
  }
  if (!values.copy_of) {
    throw new Error("Выбери шаблон, по которому завести проект");
  }
  const answer = await api("portfolio_project_add",
    { id: portfolio.id, key: values.name, title: values.title || values.name, copy_of: values.copy_of,
    ...(values.start ? { start: values.start } : {}) });
  state.start = await api("start");
  return answer;
}

const thenDrawn = run => async (...given) => {
  if (await run(...given) !== false) {
    changed();
  }
};

export const PORTFOLIO_ACTIONS = {
  async "portfolio-new"() {
    const values = await askPortfolio(null, []);
    if (values) {
      location.hash = `#/portfolio?id=${(await api("portfolio_save", values)).id}`;
    }
  },
  "portfolio-edit": thenDrawn(async ({ id }, { extra }) => {
    // The filter of the table may hide projects: the window takes the whole list.
    const { projects } = await api("portfolio", { id: Number(id) });
    const values = await askPortfolio(extra.portfolio, projects.map(project => project.key));
    return values ? api("portfolio_save", { id: Number(id), ...values }) : false;
  }),
  "portfolio-menu": (_, { extra }) => showActions(extra.portfolio.title, extra.portfolio.owner ? `Ведёт ${nameOf(extra.portfolio.owner)}`
    : "", menuOf(extra)),
  "portfolio-add": thenDrawn((_, { extra }) => addProject(extra)),
  "portfolio-columns": thenDrawn((_, { extra }) => askColumns(extra)),
  "portfolio-dates": thenDrawn(({ id }, { extra }) => (canEdit() ? askDates(extra.projects.find(project => project.key === id)) : false)),
  "portfolio-project"({ project: key }, { extra }) {
    const project = extra.projects.find(entry => entry.key === key);
    showActions(project.title, "", [["Начало и срок", () => askDates(project)], ["Убрать из портфеля", async () => {
      const { projects } = await api("portfolio", { id: extra.portfolio.id });
      return api("portfolio_save", { id: extra.portfolio.id, title: extra.portfolio.title, description: extra.portfolio.description,
        owner: extra.portfolio.owner,
        projects: projects.map(entry => entry.key).filter(name => name !== key) });
    }, true]]);
  },
  "portfolio-letter": thenDrawn(({ id }) => askLetter(Number(id))),
  "portfolio-goals": thenDrawn((_, { extra }) => askGoalsOf(extra.portfolio, extra.goals, extra.all)),
};

export const PORTFOLIO_FORMS = {
  async "portfolio-update"(form, { extra }) {
    await api("portfolio_update", { id: extra.portfolio.id, health: form.elements.health.value, text: form.elements.text.value });
    changed();
  },
};

// A field of the table is saved as soon as it is left.
export function portfolioChange(target, { extra }) {
  const { ownField, project } = target.dataset;
  if (ownField === undefined || !extra?.portfolio) {
    return planChange(target);
  }
  attempt(() => api("portfolio_value_set", { id: extra.portfolio.id, project, field: ownField, value: target.value })).finally(changed);
  return true;
}
