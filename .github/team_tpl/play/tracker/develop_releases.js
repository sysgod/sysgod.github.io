// Releases, cycles and the forecast. The server's part: Tools/Tracker/core/develop_releases.mjs.
import { changed } from "tracker/hooks";
import { html, icon, toast } from "tracker/base";
import { api, canEdit, isClosed, projectTitle, state } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { empty, row } from "tracker/views";
import { act, cardNow, line } from "tracker/card";
import { actOn, day, place, press, records } from "tracker/develop_kit";

const VERDICT = { ok: ["успеваем", "ok"], tight: ["впритык", "tight"], late: ["не успеваем", "late"] };
const STATE = { known: "готовится", in_work: "в работе", released: "вышел", cancelled: "отменён" };
const verdictMark = verdict => (verdict ? html`<b class="dev-verdict v-${VERDICT[verdict][1]}">${VERDICT[verdict][0]}</b>` : "");
const spread = dates => (dates.best === dates.careful ? day(dates.best) : html`${day(dates.best)} – ${day(dates.careful)}`);

// ---------------------------------------------------------------- where a release ends in the queue

export const releaseLine = release => html`<div class="dev-end" data-release="${release.name}">${icon("flag",
  14)} <span>Здесь кончается <b>${release.name}</b>${release.due_date ? html`, срок ${day(release.due_date)}` : ""}${
  release.forecast ? html`, прогноз ${spread(release.forecast)}` : ""}</span> ${verdictMark(release.verdict)}</div>`;

// ---------------------------------------------------------------- the list of releases

export const loadReleases = scope => api("releases", scope);
const releaseKey = release => ({ project: release.project, name: release.name });

function releaseCard(release) {
  const share = release.total ? Math.round(release.done / release.total * 100) : 0;
  return html`<section class="panelbox dev-release"><div class="thingline"><h3 class="grow"><a href="#/project/${encodeURIComponent(release.project)}/list?release=${encodeURIComponent(release.name)}">${release.name}</a>
      <span class="muted">${projectTitle(release.project)}</span></h3>${verdictMark(release.verdict)}${release.late_now ?
        html`<span class="mark late">срок прошёл</span>` : ""}</div>
    ${release.note ? html`<p>${release.note}</p>` : ""}<div class="dev-bar" role="img" aria-label="Готово ${share}%"><i style="width:${share}%"></i></div>
    <p class="muted">Готово ${release.done} из ${release.total} · ${STATE[release.status]}${release.due_date ?
      html` · срок ${day(release.due_date)}` : " · без срока"}${
      release.forecast ? html` · прогноз ${spread(release.forecast)}` : ""}</p>
    ${canEdit() ? html`<div class="actions">${release.left ? press("dev-forecast", "Почему так", releaseKey(release),
      "ghost small") : ""}${press("dev-release", "Изменить", releaseKey(release), "ghost small")}${
      press("dev-release-place", "В портфель", releaseKey(release), "ghost small")}</div>` : ""}</section>`;
}

export function releasesView({ releases }) {
  const [open, past] = [releases.filter(release => release.status !== "released"),
    releases.filter(release => release.status === "released")];
  return html`${canEdit() ? html`<div class="actions">${press("dev-release", html`${icon("plus", 16)} Выпуск`, {}, "primary")}</div>` : ""}
    ${releases.length ? html`<div class="projectgrid dev-grid">${open.map(releaseCard)}</div>${past.length ?
      html`<details class="panelbox"><summary>Вышли: ${past.length}</summary><div class="projectgrid dev-grid">${
      past.map(releaseCard)}</div></details>` : ""}` : empty("Выпусков пока нет",
        "Выпуск это набор записей со сроком. В очереди видно, где он кончается и успеваем ли.")}`;
}

// ---------------------------------------------------------------- in a portfolio

export const portfolioReleases = async id => (state.start.tag_looks ?
  { releases: (await api("releases", { portfolio: Number(id) })).releases } : {});
export const inPortfolio = ({ releases = [], portfolio }) => (releases.length ?
  html`<section class="panelbox"><h3>Выпуски</h3>${releases.map(release => html`<div class="fld-row" data-release="${release.name}">
  <span class="fld-name">${release.name}</span><span class="grow">${projectTitle(release.project)} · готово ${release.done} из ${release.total}${release.due_date ? html` · срок ${day(release.due_date)}` : ""}</span>
  ${verdictMark(release.verdict)}${canEdit() ? press("dev-release-off", "Убрать", { ...releaseKey(release), portfolio: portfolio.id },
    "ghost small") : ""}</div>`)}</section>` : "");

// ---------------------------------------------------------------- cycles

export async function loadCycles(scope, filter) {
  const { cycles } = await api("cycles", scope);
  const chosen = cycles.find(cycle => String(cycle.id) === filter.cycle) || cycles.find(cycle => cycle.state === "now") || cycles.at(-1);
  return { cycles, chosen, items: chosen ? (await api("list", { cycle: chosen.id, status: "", limit: 200, sort: "rank" })).items : [] };
}

const WHEN = { now: "идёт", next: "впереди", past: "прошёл" };

export function cyclesView({ cycles, chosen, items }, { id }) {
  const mayFill = canEdit() && chosen && chosen.state !== "past";
  return html`<div class="actions">${canEdit() ? press("dev-cycles", html`${icon("plus", 16)} Отрезки`, {}, "primary") : ""}</div>
    ${cycles.length ? html`<div class="dev-chips">${[...cycles].reverse().map(cycle => html`<a class="chipbutton ${cycle.id === chosen.id ?
      "on" : ""}" href="${place(id, { part: "cycles", cycle: cycle.id })}">${cycle.title}
      · ${day(cycle.first)} – ${day(cycle.last)}</a>`)}</div>
    <section class="panelbox"><div class="thingline"><h3 class="grow">${chosen.title} <span class="muted">${WHEN[chosen.state]} · готово ${chosen.done} из ${chosen.total}</span></h3>
      ${mayFill ? press("dev-fill", "Наполнить по очереди", { id: chosen.id }) : ""}${canEdit() ? press("dev-cycle", "Изменить",
        { id: chosen.id }) : ""}</div>
      ${items.length ? html`<div class="list">${[...items].sort((left, right) => isClosed(left.status) -
        isClosed(right.status)).map(item => row(item, { pick: false }))}</div>` : html`<p class="muted">Пока пусто. «Наполнить по очереди» возьмёт верх очереди: столько, сколько команда обычно успевает.</p>`}</section>`
      : empty("Отрезков пока нет", "Отрезок это одна или две недели работы. Он наполняется с верха очереди по скорости команды.")}`;
}

// ---------------------------------------------------------------- the card

export function cardReleases(item) {
  if (!item.more_releases) {
    return "";
  }
  return html`${line("Ещё выпуски", html`<span class="fld-links">${item.more_releases.map(name =>
    html`<span class="fld-link">${name}${canEdit() ? html`<button type="button" class="fld-off" data-card="dev-release-drop"
    data-name="${name}" aria-label="Убрать из выпуска ${name}">✕</button>` : ""}</span>`)}${canEdit() ?
      html`<button type="button" class="ghost small" data-card="dev-release-add">+ Выпуск</button>` : item.more_releases.length ?
        "" : "–"}</span>`)}
    ${item.cycle_named || canEdit() ? line("Отрезок", canEdit() ?
      html`<button type="button" class="ghost small" data-card="dev-cycle-pick">${item.cycle_named ?
        `${item.cycle_named.title}, до ${day(item.cycle_named.last)}` : "Выбрать"}</button>`
      : item.cycle_named.title) : ""}`;
}

export const forecastButton = item => (item.more_releases ? html`<button type="button" class="ghost" data-card="dev-when">Когда будет готово</button>` : "");

async function releaseNames(project) {
  return (await api("releases", { project })).releases.filter(release => release.status !== "released").map(release => release.name);
}

async function askRelease(project, title) {
  const names = await releaseNames(project);
  const values = await ask({ title, button: "Поставить", fields: [...(names.length ?
    [{ name: "chosen", title: "Выпуск", value: names[0], options: [...names.map(name => [name, name]), ["", "новый"]] }] : []),
    { name: "name", title: names.length ? "Или новый" : "Название выпуска", value: "" }] });
  return values && (values.name || values.chosen);
}

export const RELEASE_CARD_ACTIONS = {
  async "dev-release-add"() {
    const { item } = cardNow();
    const name = await askRelease(item.project, `${item.code}: в выпуск`);
    if (name) {
      await actOn("release_put", { codes: [item.code], name });
    }
  },
  "dev-release-drop": ({ name }) => actOn("release_put", { codes: [cardNow().item.code], name, remove: true }),
  async "dev-cycle-pick"() {
    const { item } = cardNow();
    const { spaces } = await api("dev_spaces");
    const team = spaces.find(space => space.projects.some(project => project.key === item.project));
    const cycles = team ? (await api("cycles", { space: team.id })).cycles.filter(cycle => cycle.state !== "past") : [];
    if (!cycles.length) {
      toast(team ? "У команды ещё нет отрезков: «Разработка» → «Отрезки»" : "Проект не стоит ни у одной команды: «Разработка» → «Команда»",
        { bad: true });
      return;
    }
    const values = await ask({ title: `${item.code}: отрезок`,
      fields: [{ name: "cycle", title: "Отрезок", value: item.cycle || cycles[0].id,
        options: [[0, "без отрезка"], ...cycles.map(cycle => [cycle.id,
      `${cycle.title}, ${day(cycle.first)} – ${day(cycle.last)}`])] }] });
    if (values) {
      await act("set", { changes: { cycle: Number(values.cycle) } });
    }
  },
  "dev-when": () => showForecast({ code: cardNow().item.code }),
};

// ---------------------------------------------------------------- windows

const DAYS = { best: "Если всё пойдёт хорошо", likely: "Скорее всего", careful: "С запасом" };

export async function showForecast(given) {
  const answer = await api("forecast", given);
  const window_ = document.createElement("dialog");
  window_.className = "dialog dev-forecast";
  window_.innerHTML = html`<form method="dialog"><header><h2>${given.code ||
    `Выпуск ${given.name}`}: когда будет готово</h2><button class="icon ghost" aria-label="Закрыть">${icon("close")}</button></header>
    ${answer.forecast ? html`<dl>${Object.entries(DAYS).map(([name,
      title]) => html`<div><dt>${title}</dt><dd>${day(answer.forecast[name])}</dd></div>`)}</dl>
      ${answer.due_date ? html`<p>Срок ${day(answer.due_date)}: ${verdictMark(answer.verdict)}</p>` : ""}` : html`<p>${answer.problem ||
        "Всё уже закрыто: ждать нечего."}</p>`}
    ${answer.explained && answer.forecast ? html`<h3>Из чего сложилось</h3><p>${answer.explained.words}</p><div class="dev-weeks" aria-hidden="true">${[...answer.explained.weeks].reverse().map(total => html`<i
      style="height:${Math.round(total / Math.max(...answer.explained.weeks, 1) * 48) +
        2}px" title="${total}"></i>`)}</div><p class="muted">Столбик это неделя, последняя справа. Прогноз меняется вместе с очередью.</p>` : ""}
    <footer><button class="primary">Понятно</button></footer></form>`.text;
  document.body.append(window_);
  window_.addEventListener("close", () => window_.remove());
  window_.showModal();
}

const findRelease = ({ project, name }, { extra }) => extra.data.releases.find(release => release.project === project &&
  release.name === name);

export const RELEASE_ACTIONS = {
  async "dev-release"(dataset, shown) {
    const release = dataset.name ? findRelease(dataset, shown) : null;
    const { team, scope } = shown.extra;
    const projects = team ? team.projects.map(project => [project.key, project.title]) : [[scope.project, projectTitle(scope.project)]];
    const values = await ask({ title: release ? `Выпуск ${release.name}` : "Новый выпуск",
      fields: [...(release ? [] : [{ name: "project", title: "Проект", value: projects[0]?.[0], options: projects }]),
      { name: "name", title: "Название", required: true, value: release?.name, hint: "Например, 1.0.8" },
        { name: "start_date", title: "Начало", type: "date", value: release?.start_date },
      { name: "due_date", title: "Срок", type: "date", value: release?.due_date },
        { name: "note", title: "Что в выпуске", type: "area", rows: 3, value: release?.note },
      { name: "status", title: "Состояние", value: release?.status || "known", options: Object.entries(STATE) }] });
    if (values) {
      await api("release_save", { ...values, project: release?.project || values.project, name: release?.name || values.name,
        ...(release && values.name !== release.name ? { new_name: values.name } : {}) });
      changed();
    }
  },
  async "dev-release-place"({ project, name }) {
    const { portfolios } = await api("portfolios");
    if (!portfolios.length) {
      toast("Портфелей пока нет. Их заводят в «Портфели»", { bad: true });
      return;
    }
    const values = await ask({ title: `${name}: в портфель`, button: "Поставить",
      fields: [{ name: "portfolio", title: "Портфель", options: portfolios.map(portfolio => [portfolio.id, portfolio.title]),
        value: portfolios[0].id }] });
    if (values) {
      await api("release_portfolio", { project, name, portfolio: Number(values.portfolio) });
      toast("Выпуск стоит в портфеле", { action: "Открыть", onAction: () => {
        location.hash = `#/portfolio?id=${values.portfolio}`;
      } });
    }
  },
  async "dev-release-off"({ project, name, portfolio }) {
    await api("release_portfolio", { project, name, portfolio: Number(portfolio), remove: true });
    changed();
  },
  "dev-forecast": ({ code, project, name }) => showForecast(code ? { code } : { project, name }),
  async "dev-put"({ code }, { extra }) {
    const project = extra.data.items.find(item => item.code === code).project;
    const name = await askRelease(project, `${code}: в выпуск`);
    if (name) {
      await api("release_put", { codes: [code], name });
      changed();
    }
  },
  async "dev-cycles"(_, { extra }) {
    const values = await ask({ title: "Нарезать отрезки", button: "Нарезать",
      fields: [{ name: "weeks", title: "Длина", value: extra.team.cycle_weeks || 2, options: [[1, "одна неделя"], [2, "две недели"]] },
      { name: "count", title: "Сколько подряд", type: "number", value: 2 },
        { name: "from", title: "Первый день", type: "date", hint: "Пусто: сразу за последним" }] });
    if (values) {
      await api("cycles_make", { space: extra.team.id, weeks: Number(values.weeks), count: Number(values.count),
        ...(values.from ? { from: values.from } : {}) });
      changed();
    }
  },
  async "dev-cycle"({ id }, { extra }) {
    const cycle = extra.data.chosen;
    const values = await ask({ title: cycle.title, fields: [{ name: "title", title: "Название", value: cycle.title, required: true },
      { name: "first", title: "Первый день", type: "date", value: cycle.first },
      { name: "last", title: "Последний день", type: "date", value: cycle.last },
        { name: "remove", title: "Убрать отрезок, записи останутся", type: "flag" }] });
    if (values && (!values.remove || await askSure("Убрать отрезок?", "Записи останутся в очереди.", "Убрать"))) {
      await api("cycle_save", { id: Number(id), ...values });
      changed();
    }
  },
  async "dev-fill"({ id }) {
    const plan = await api("cycle_fill", { id: Number(id) });
    const names = items => items.map(item => `${item.code} ${item.title}`).join("\n");
    const total = plan.carried.length + plan.fresh.length;
    if (!total) {
      toast(plan.inside.length ? "Отрезок уже полон: столько команда и успевает" : "Очередь пуста, брать нечего", { bad: true });
      return;
    }
    const sure = await ask({ title: "Наполнить отрезок?", button: `Взять ${records(total)}`,
      text: `Команда обычно закрывает ${plan.per_week} в неделю, на отрезок выходит ${plan.room}.`
      + `${plan.inside.length ? ` Уже внутри: ${plan.inside.length}.` : ""}`,
        fields: [...(plan.carried.length ? [{ name: "carried", title: "Не доделано раньше", type: "area",
          rows: Math.min(5, plan.carried.length), value: names(plan.carried) }] : []),
      ...(plan.fresh.length ? [{ name: "fresh", title: "С верха очереди", type: "area", rows: Math.min(8, plan.fresh.length),
        value: names(plan.fresh) }] : [])] });
    if (sure) {
      await api("cycle_fill", { id: Number(id), apply: true });
      changed();
    }
  },
};
