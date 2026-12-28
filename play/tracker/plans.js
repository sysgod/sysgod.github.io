// What stands above single records (TR-03): goals, portfolios, workload, time, forms. Views, their data, and what the buttons do.
import { slidesButton } from "tracker/slides";
import { ago, addDays, csvLine, dayNumber, durationText, fullTime, html, icon, isoDate, markdown, parseDuration, plural, raw, saveFile, shortDate, toast } from "tracker/base";
import { api, attempt, canEdit, isClosed, label, personName, projectTitle, state, vocabulary } from "tracker/api";
import { HEALTH_LABEL, PRIORITY_LABEL, avatar, empty } from "tracker/views";
import { ask, option, peopleOptions, projectOptions } from "tracker/dialogs";
import { GROUP_LABEL, KIND_LABEL, MEASURE_LABEL, typesOption } from "tracker/charts";

const changed = () => window.dispatchEvent(new CustomEvent("tracker:changed"));
const healthOptions = () => Object.entries(HEALTH_LABEL);
const healthMark = health => health ? html`<span class="health h-${health}">${HEALTH_LABEL[health]}</span>` : "";
const progressBar = (share, health = "") => html`<span class="progress h-${health}" role="img" aria-label="${share} %"><i style="width:${share}%"></i></span><b class="percent">${share} %</b>`;
const activeProjects = () => state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]);

// ---------------------------------------------------------------- goals

function goalRow(goal, goals) {
  const children = goals.filter(child => child.parent === goal.id);
  const number = goal.measure === "manual" ? html`<span class="muted">${goal.value} из ${goal.target_value} ${goal.unit}</span>`
    : html`<span class="muted">${goal.measure === "items" ? "по закрытым записям" : "среднее по вложенным"}</span>`;
  return html`<section class="panelbox goal ${goal.closed ? "done" : ""}"><header><h3>${goal.title}</h3>${goal.period ? html`<span class="mark">${goal.period}</span>` : ""}${healthMark(goal.health)}
      <span class="grow"></span>${goal.owner ? avatar(goal.owner) : ""}</header>
    <div class="goalline">${progressBar(goal.progress, goal.health)}${number}${goal.due_date ? html`<span class="muted">срок ${shortDate(goal.due_date)}</span>` : ""}</div>
    ${goal.description ? html`<div class="text">${markdown(goal.description)}</div>` : ""}
    ${goal.links.length ? html`<p class="muted">Считается по: ${goal.links.map((link, index) => html`${index ? ", " : ""}${link.item ? html`<a href="#/item/${link.item}">${link.item}</a>`
      : html`<a href="#/project/${encodeURIComponent(link.project)}/list${link.version ? `?version=${encodeURIComponent(link.version)}&status=all` : ""}">${projectTitle(link.project)} ${link.version || ""}</a>`}`)}</p>` : ""}
    ${goal.update ? html`<article class="update h-${goal.update.health}"><span class="muted">${goal.update.author}, ${ago(goal.update.created)}</span><div class="text">${markdown(goal.update.text)}</div></article>` : ""}
    ${canEdit() ? html`<div class="actions"><button type="button" class="ghost small" data-act="goal-update" data-id="${goal.id}">Как идёт</button>
      <button type="button" class="ghost small" data-act="goal-edit" data-id="${goal.id}">Изменить</button>
      <button type="button" class="ghost small" data-act="goal-new" data-parent="${goal.id}">Вложенная цель</button>
      <button type="button" class="ghost small" data-act="goal-close" data-id="${goal.id}">${goal.closed ? "Открыть снова" : "Закончить"}</button></div>` : ""}
    ${children.length ? html`<div class="inner">${children.map(child => goalRow(child, goals))}</div>` : ""}</section>`;
}

export function goalsView({ goals }, showClosed) {
  const isTop = goal => !goal.parent || !goals.some(entry => entry.id === goal.parent);
  return html`<div class="overview"><div class="actions">${canEdit() ? html`<button type="button" class="primary" data-act="goal-new">${icon("plus", 16)} Новая цель</button>` : ""}
      <a class="chipbutton ${showClosed ? "on" : ""}" href="#/goals${showClosed ? "" : "?closed=1"}">С законченными</a></div>
    ${goals.length ? goals.filter(isTop).map(goal => goalRow(goal, goals)) : empty("Целей пока нет", "Цель это число, к которому идём: например D1 40 %, или версия, которую надо выпустить.")}</div>`;
}

async function askGoal(goal, goals, parent) {
  const links = (goal?.links || []).map(link => link.item || [link.project, link.version].filter(Boolean).join(" ")).join("\n");
  const values = await ask({ title: goal ? "Изменить цель" : "Новая цель", fields: [
    { name: "title", title: "Чего хотим", required: true, value: goal?.title }, { name: "description", title: "Зачем", type: "area", value: goal?.description, rows: 2 },
    { name: "owner", title: "Кто ведёт", options: [...peoplePairs()], value: goal?.owner ?? state.start.me.person },
    { name: "parent", title: "Входит в цель", value: goal?.parent || parent || "", options: [["", "сама по себе"], ...goals.filter(entry => entry.id !== goal?.id).map(entry => [entry.id, entry.title])] },
    { name: "period", title: "Период", value: goal?.period, hint: "Например 2027 Q1" }, { name: "due_date", title: "Срок", type: "date", value: goal?.due_date },
    { name: "measure", title: "Как считать", value: goal?.measure || "manual", options: [["manual", "число, пишем сами"], ["items", "доля закрытых записей"], ["goals", "среднее по вложенным целям"]] },
    { name: "start_value", title: "Было", type: "number", value: goal?.start_value ?? 0 }, { name: "value", title: "Сейчас", type: "number", value: goal?.value ?? 0 },
    { name: "target_value", title: "Нужно", type: "number", value: goal?.target_value ?? 100 }, { name: "unit", title: "Единица", value: goal?.unit, hint: "%, игроков, $" },
    { name: "links", title: "По каким записям считать", type: "area", rows: 2, value: links, hint: "По одному на строке: RailEmpire, RailEmpire 1.0.7 или T-12" }] });
  if (!values) {
    return null;
  }
  const parsed = values.links.split("\n").map(line => line.trim()).filter(Boolean).map(line => {
    const [first, ...others] = line.split(/\s+/);
    return /^[BDITP]-\d+/i.test(first) ? { item: first.toUpperCase() } : { project: first, ...(others.length ? { version: others.join(" ") } : {}) };
  });
  return { ...values, parent: Number(values.parent) || 0, start_value: Number(values.start_value), value: Number(values.value), target_value: Number(values.target_value), links: parsed };
}

const peoplePairs = () => [["", "Никто"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name])];

// ---------------------------------------------------------------- portfolios

export function portfoliosView({ portfolios }) {
  return html`<div class="overview">${canEdit() ? html`<div class="actions"><button type="button" class="primary" data-act="portfolio-new">${icon("plus", 16)} Новый портфель</button></div>` : ""}
    ${portfolios.length ? html`<div class="projectgrid">${portfolios.map(entry => html`<a class="panelbox projecttile" href="#/portfolio?id=${entry.id}"><h3>${entry.title}</h3>
      ${entry.parent ? html`<p class="muted">внутри «${portfolios.find(other => other.id === entry.parent)?.title}»</p>` : ""}
      <p class="muted">${plural(entry.projects.length, "проект", "проекта", "проектов")}: ${entry.projects.map(projectTitle).join(", ")}</p></a>`)}</div>`
    : empty("Портфелей пока нет", "Портфель это несколько проектов на одном экране: готовность, сроки, вехи и блокеры рядом.")}</div>`;
}

function portfolioTimeline(projects) {
  const dated = projects.filter(project => project.last_day);
  if (!dated.length) {
    return html`<p class="muted">Сроков в этих проектах пока нет.</p>`;
  }
  const today = isoDate(new Date());
  const first = addDays([today, ...dated.map(project => project.first_day || project.last_day)].sort()[0], -7);
  const last = addDays([today, ...dated.map(project => project.last_day)].sort().at(-1), 14);
  const place = day => (dayNumber(day) - dayNumber(first)) / (dayNumber(last) - dayNumber(first)) * 100;
  return html`<div class="lanes"><div class="lanehead"><span>${shortDate(first)}</span><span>${shortDate(last)}</span></div>${dated.map(project => {
    const from = place(project.first_day && project.first_day < project.last_day ? project.first_day : project.last_day);
    return html`<div class="lane"><a href="#/project/${encodeURIComponent(project.key)}/timeline">${project.title}</a><div class="laneline"><i class="now" style="left:${place(today)}%"></i>
      <b style="left:${from}%;width:${Math.max(1, place(project.last_day) - from)}%"></b>${project.milestones.map(item => html`<a class="diamond ${isClosed(item.status) ? "closed" : ""}"
      href="#/item/${item.code}" style="left:${place(item.due_date)}%" title="${item.title}, ${shortDate(item.due_date)}"></a>`)}</div></div>`;
  })}</div>`;
}

const insideRow = entry => html`<tr><td><a href="#/portfolio?id=${entry.id}">${icon("portfolio", 16)} ${entry.title}</a> <span class="muted">${plural(entry.projects, "проект", "проекта", "проектов")}</span></td>
  <td class="progresscell">${progressBar(entry.total ? Math.round(entry.closed / entry.total * 100) : 0, entry.health)}</td><td>${entry.health ? healthMark(entry.health) : ""}</td><td>${entry.total - entry.closed}</td>
  <td class="${entry.blockers ? "late" : ""}">${entry.blockers}</td><td class="${entry.late ? "late" : ""}">${entry.late}</td><td></td></tr>`;

export function portfolioView({ portfolio, projects, inside }) {
  return html`<div class="overview wide">${portfolio.description ? html`<div class="text">${markdown(portfolio.description)}</div>` : ""}
    <section class="panelbox"><h3>Проекты</h3><table class="table"><thead><tr><th>Проект</th><th>Готово</th><th>Состояние</th><th>Осталось</th><th>Блокеры</th><th>Опаздывают</th><th>Последний срок</th></tr></thead>
    <tbody>${inside.map(insideRow)}${projects.map(project => html`<tr><td><a href="#/project/${encodeURIComponent(project.key)}/overview">${project.title}</a></td>
      <td class="progresscell">${progressBar(project.total ? Math.round(project.closed / project.total * 100) : 0, project.update?.health)}</td>
      <td>${project.update ? html`<span title="${project.update.text}">${healthMark(project.update.health)} <span class="muted">${ago(project.update.created)}</span></span>` : html`<span class="muted">никто не писал</span>`}</td>
      <td>${project.total - project.closed}</td><td class="${project.blockers ? "late" : ""}">${project.blockers}</td><td class="${project.late ? "late" : ""}">${project.late}</td>
      <td>${project.last_day ? shortDate(project.last_day) : "–"}</td></tr>`)}</tbody></table></section>
    <section class="panelbox"><h3>Сроки и вехи</h3>${portfolioTimeline(projects)}</section>
    ${canEdit() ? html`<div class="actions"><button type="button" class="ghost" data-act="portfolio-edit" data-id="${portfolio.id}">Изменить портфель</button>
      <button type="button" class="ghost danger" data-act="portfolio-remove" data-id="${portfolio.id}">Убрать портфель</button>${slidesButton}</div>` : ""}</div>`;
}

async function askPortfolio(portfolio, chosen) {
  const { portfolios } = await api("portfolios");
  const values = await ask({ title: portfolio ? "Изменить портфель" : "Новый портфель", fields: [{ name: "title", title: "Название", required: true, value: portfolio?.title },
  { name: "description", title: "О чём", type: "area", rows: 2, value: portfolio?.description }, { name: "projects", title: "Проекты", type: "checks", options: activeProjects(), value: chosen },
  { name: "parent", title: "Внутри портфеля", value: portfolio?.parent || 0, options: [[0, "Сам по себе"], ...portfolios.filter(entry => entry.id !== portfolio?.id).map(entry => [entry.id, entry.title])] }] });
  return values && { ...values, parent: Number(values.parent) };
}

// ---------------------------------------------------------------- workload

const HOUR = 60;
let openCell = "";

export const workloadItems = ({ people }) => [...new Map(people.flatMap(row => [...row.no_due, ...row.weeks.flatMap(week => week.items)]).map(item => [item.code, item])).values()];

export function workloadView({ from, weeks, people }) {
  const starts = Array.from({ length: weeks }, (_, index) => addDays(from, index * 7));
  const cell = (row, week, index) => {
    const share = row.capacity ? week.minutes / HOUR / row.capacity : week.minutes ? 2 : 0;
    const key = `${row.person}:${index}`;
    return html`<td class="load ${share > 1 ? "toomuch" : ""} ${openCell === key ? "open" : ""}"><button type="button" data-act="load-open" data-key="${key}" ${week.items.length ? "" : raw("disabled")}
      title="${personName(row.person)}, неделя с ${shortDate(starts[index])}: ${durationText(week.minutes)} из ${row.capacity} ч"><i style="height:${Math.min(100, share * 100)}%"></i>
      <span>${week.items.length ? week.minutes ? `${Math.round(week.minutes / 6) / 10} ч` : `${week.items.length} без оценки` : ""}${share > 1 ? " !" : ""}</span></button></td>`;
  };
  const [person, index] = openCell.split(":");
  const opened = openCell && people.find(row => row.person === person);
  const chip = item => html`<a class="chip t-${item.type}" href="#/item/${item.code}" data-drag="${item.code}">${item.code} ${item.title} <span class="muted">${item.estimate ? durationText(item.estimate) : "без оценки"}</span></a>`;
  return html`<div class="overview wide"><div class="calendarhead"><button type="button" class="ghost" data-act="load-week" data-step="-${weeks}" aria-label="Раньше">‹</button>
      <h2>${shortDate(from)} – ${shortDate(addDays(from, weeks * 7 - 1))}</h2><button type="button" class="ghost" data-act="load-week" data-step="${weeks}" aria-label="Позже">›</button>
      <button type="button" class="ghost" data-act="load-week" data-step="0">Эта неделя</button></div>
    <p class="muted">Часы берутся из оценки записи и ложатся на рабочие дни между началом и сроком. «!» = больше, чем человек может. Нажми на клетку: увидишь записи, перетащи запись на строку другого человека.</p>
    <div class="sheetbox"><table class="workload"><thead><tr><th>Кто</th>${starts.map(day => html`<th>${shortDate(day)}</th>`)}<th>Без срока</th></tr></thead>
    <tbody>${people.map(row => html`<tr data-drop-field="assignee" data-drop-value="${row.person}"><th>${avatar(row.person)} ${personName(row.person)}
      ${canEdit() ? html`<button type="button" class="ghost small" data-act="capacity" data-person="${row.person}" data-hours="${row.capacity}" title="Часов в неделю">${row.capacity} ч</button>` : html`<span class="muted">${row.capacity} ч</span>`}</th>
      ${row.weeks.map((week, place) => cell(row, week, place))}<td class="load ${openCell === `${row.person}:none` ? "open" : ""}"><button type="button" data-act="load-open" data-key="${row.person}:none"
      ${row.no_due.length ? "" : raw("disabled")}><span>${row.no_due.length || ""}</span></button></td></tr>`)}</tbody></table></div>
    ${opened ? html`<section class="panelbox"><h3>${personName(person)}: ${index === "none" ? "без срока" : `неделя с ${shortDate(starts[Number(index)])}`}</h3>
      <div class="chips">${(index === "none" ? opened.no_due : opened.weeks[Number(index)].items).map(chip)}</div></section>` : ""}</div>`;
}

// ---------------------------------------------------------------- time

export function timeView({ from, to, people, projects, items, running, daily }, { days, project }) {
  const total = people.reduce((sum, row) => sum + row.minutes, 0);
  const byDay = new Map(daily.map(row => [row.name, row.value]));
  const all = Array.from({ length: Math.min(120, dayNumber(to) - dayNumber(from) + 1) }, (_, index) => addDays(from, index)).map(day => ({ name: day, value: byDay.get(day) || 0 }));
  const most = Math.max(1, ...all.map(row => row.value));
  const link = (value, title) => html`<a class="chipbutton ${value === days ? "on" : ""}" href="#/time?days=${value}${project ? `&project=${encodeURIComponent(project)}` : ""}">${title}</a>`;
  const bars = (title, rows, nameOf) => html`<section class="panelbox"><h3>${title}</h3><div class="hbars">${rows.map(row => html`<div class="hbar"><span>${nameOf(row)}</span>
    <i><b style="width:${row.minutes / rows[0].minutes * 100}%"></b></i><em>${durationText(row.minutes)}</em></div>`)}</div></section>`;
  return html`<div class="overview"><div class="filters flat">${link(7, "7 дней")}${link(30, "30 дней")}${link(90, "90 дней")}
      <select data-goto="#/time?days=${days}&project=" aria-label="Проект">${projectOptions(project, "Все проекты")}</select>
      <button type="button" class="ghost" data-act="time-csv">Скачать CSV</button></div>
    <div class="numbers"><div class="number"><b>${durationText(total) || "0"}</b><span>${shortDate(from)} – ${shortDate(to)}</span></div>
      ${running.map(row => html`<a class="number" href="#/item/${row.item}"><b>${durationText(Math.max(1, Math.round((Date.now() - row.started) / 60000)))}</b><span>идёт сейчас: ${personName(row.person)}, ${row.item}</span></a>`)}</div>
    ${total ? html`<section class="panelbox"><h3>По дням</h3><div class="bars">${all.map(row => html`<i style="height:${Math.round(row.value / most * 100)}%" title="${shortDate(row.name)}: ${durationText(row.value) || "0"}"></i>`)}</div>
        <div class="lanehead plain"><span>${shortDate(from)}</span><span>${shortDate(to)}</span></div></section>
      ${bars("По людям", people, row => personName(row.person))}${bars("По проектам", projects, row => projectTitle(row.project) || "Без проекта")}
      <section class="panelbox"><h3>По записям</h3><table class="table"><thead><tr><th>Запись</th><th>Ушло</th><th>Оценка</th></tr></thead><tbody>${items.map(item => html`<tr><td><a href="#/item/${item.code}">${item.code}</a> ${item.title}</td>
      <td>${durationText(item.minutes)}</td><td class="${item.estimate && item.minutes > item.estimate ? "late" : ""}">${durationText(item.estimate) || "–"}</td></tr>`)}</tbody></table></section>`
    : empty("Времени пока нет", "В карточке записи нажми «Начать» или впиши, сколько ушло. Агенты пишут время командой tr time.")}</div>`;
}

// ---------------------------------------------------------------- forms

const QUESTION_TYPES = [["text", "строка"], ["area", "много слов"], ["select", "один вариант"], ["multi", "несколько вариантов"], ["number", "число"], ["date", "дата"], ["flag", "да или нет"]];
const GOES_TO = [["", "в описание"], ["title", "заголовок записи"], ["place", "где"], ["steps", "как повторить"], ["expected", "должно быть"], ["actual", "происходит"], ["device", "устройство"],
  ["found_in", "версия, где нашёл"], ["due_date", "срок"], ["link", "ссылка"], ["priority", "приоритет"]];

export function formsView({ forms }) {
  return html`<div class="overview">${canEdit() ? html`<div class="actions"><button type="button" class="primary" data-act="form-new">${icon("plus", 16)} Новая форма</button></div>` : ""}
    ${forms.length ? forms.map(form => html`<section class="panelbox"><h3>${form.title}</h3><p class="muted">${projectTitle(form.project)} · ${plural(form.questions.length, "вопрос", "вопроса", "вопросов")}
      · ответов ${form.sent || 0} · ${form.access === "link" ? "открыта всем, у кого есть ссылка" : "для своих, после входа"}${form.enabled ? "" : " · выключена"}</p>
      <div class="actions"><a class="ghost" href="#/form/${form.id}">Открыть</a><button type="button" class="ghost" data-act="form-link" data-id="${form.id}">Скопировать ссылку</button>
      ${canEdit() ? html`<button type="button" class="ghost" data-act="form-edit" data-id="${form.id}">Изменить</button><button type="button" class="ghost danger" data-act="form-remove" data-id="${form.id}">Убрать</button>` : ""}</div></section>`)
    : empty("Форм пока нет", "Форма это страница с вопросами: каждый ответ становится записью в проекте.")}</div>`;
}

function answerControl(question, index) {
  const name = `answer${index}`;
  const must = question.required ? raw("required") : "";
  if (question.type === "area") {
    return html`<textarea name="${name}" rows="4" ${must}></textarea>`;
  }
  if (question.type === "select") {
    return html`<select name="${name}" ${must}><option value="">Выбери</option>${question.options.map(value => html`<option>${value}</option>`)}</select>`;
  }
  if (question.type === "multi") {
    return html`<span class="checks">${question.options.map(value => html`<label class="flag"><input type="checkbox" name="${name}" value="${value}"> ${value}</label>`)}</span>`;
  }
  return question.type === "flag" ? html`<label class="flag"><input type="checkbox" name="${name}" value="да"> да</label>` : html`<input type="${question.type}" name="${name}" ${must} autocomplete="off">`;
}

export function formPage(form, isInside) {
  return html`<form class="publicform panelbox" data-form="form-send" data-id="${form.id}"><h2>${form.title}</h2>${form.intro ? html`<div class="text">${markdown(form.intro)}</div>` : ""}
    ${form.enabled ? "" : html`<p class="late">Форма сейчас не принимает ответы.</p>`}
    ${form.questions.map((question, index) => html`<div class="fieldline" data-question="${index}"><span>${question.name}${question.required ? " *" : ""}</span>${answerControl(question, index)}
      ${question.hint ? html`<small>${question.hint}</small>` : ""}</div>`)}
    ${isInside ? "" : html`<div class="fieldline"><span>Как тебя зовут</span><input name="writer" maxlength="60" autocomplete="name"></div>`}
    <button class="primary" ${form.enabled ? "" : raw("disabled")}>Отправить</button></form>`;
}

function answersOf(form, element) {
  const data = new FormData(element);
  return Object.fromEntries(form.questions.map((question, index) => [question.name, question.type === "multi" ? data.getAll(`answer${index}`) : String(data.get(`answer${index}`) || "")]));
}

// Questions that depend on another answer appear when it fits.
export function refreshForm(form, element) {
  const answers = answersOf(form, element);
  form.questions.forEach((question, index) => {
    const given = question.show_if && answers[question.show_if.question];
    const isShown = !question.show_if || (Array.isArray(given) ? given.includes(question.show_if.value) : given === question.show_if.value);
    const place = element.querySelector(`[data-question="${index}"]`);
    place.hidden = !isShown;
    place.querySelectorAll("input, select, textarea").forEach(control => {
      control.disabled = !isShown;
    });
  });
}

export async function sendForm(form, element) {
  const answer = await api("form_send", { id: form.id, answers: answersOf(form, element), ...(element.elements.writer?.value ? { name: element.elements.writer.value } : {}) });
  element.innerHTML = html`<h2>Отправлено</h2><p>${form.thanks || "Спасибо, ответ записан."}</p>${answer.code ? html`<p><a href="#/item/${answer.code}">Открыть ${answer.code}</a></p>` : ""}
    <button type="button" class="ghost" data-act="retry">Отправить ещё</button>`.text;
}

function questionRow(question, all) {
  const fields = state.start.projects.flatMap(project => project.custom_fields || []).filter(field => field.type !== "formula");
  const places = [...GOES_TO, ...[...new Set(fields.map(field => field.name))].map(name => [`custom:${name}`, `поле «${name}»`])];
  const earlier = all.slice(0, all.indexOf(question)).filter(entry => entry.options?.length || entry.type === "flag");
  return html`<fieldset class="questionrow"><label class="fieldline"><span>Вопрос</span><input name="name" value="${question.name || ""}" required maxlength="200"></label>
    <div class="two"><label class="fieldline"><span>Ответ</span><select name="type">${QUESTION_TYPES.map(([key, title]) => option(key, title, question.type || "text"))}</select></label>
    <label class="fieldline"><span>Куда записать</span><select name="goes_to">${places.map(([key, title]) => option(key, title, question.goes_to || ""))}</select></label></div>
    <label class="fieldline"><span>Варианты через запятую</span><input name="options" value="${(question.options || []).join(", ")}"></label>
    <div class="two"><label class="fieldline"><span>Показывать, если</span><select name="show_question">${[option("", "всегда", ""), ...earlier.map(entry => option(entry.name, entry.name, question.show_if?.question))]}</select></label>
    <label class="fieldline"><span>ответили</span><input name="show_value" value="${question.show_if?.value || ""}"></label></div>
    <div class="actions"><label class="flag"><input type="checkbox" name="required" ${question.required ? raw("checked") : ""}> обязательно</label><span class="grow"></span>
    <button type="button" class="ghost small" data-row="up">↑</button><button type="button" class="ghost small" data-row="remove">Убрать</button></div></fieldset>`;
}

const NEW_QUESTIONS = [{ name: "Что случилось?", type: "text", goes_to: "title", required: true }, { name: "Подробности", type: "area", goes_to: "" }];

export function editForm(form, project) {
  const window_ = document.createElement("dialog");
  window_.className = "dialog wide";
  let questions = form ? form.questions.map(question => ({ ...question })) : NEW_QUESTIONS.map(question => ({ ...question }));
  const top = { title: form?.title || "", intro: form?.intro || "", thanks: form?.thanks || "", type: form?.type || "bug", project: form?.project || project, access: form?.access || "team",
    enabled: form ? !!form.enabled : true, assignee: form?.defaults.assignee || "", priority: form?.defaults.priority || "normal" };
  function readRows() {
    questions = [...window_.querySelectorAll(".questionrow")].map(row => {
      const value = name => row.querySelector(`[name=${name}]`).value.trim();
      return { name: value("name"), type: value("type"), goes_to: value("goes_to"), options: value("options").split(",").map(entry => entry.trim()).filter(Boolean),
        required: row.querySelector("[name=required]").checked, ...(value("show_question") ? { show_if: { question: value("show_question"), value: value("show_value") } } : {}) };
    });
    window_.querySelectorAll("[data-top]").forEach(control => {
      top[control.dataset.top] = control.type === "checkbox" ? control.checked : control.value;
    });
  }
  function render() {
    window_.innerHTML = html`<form method="dialog"><header><h2>${form ? "Изменить форму" : "Новая форма"}</h2><button type="button" class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>
      <label class="fieldline"><span>Название</span><input data-top="title" value="${top.title}" required maxlength="120"></label>
      <label class="fieldline"><span>Текст сверху</span><textarea data-top="intro" rows="2">${top.intro}</textarea></label>
      <div class="two"><label class="fieldline"><span>Проект</span><select data-top="project" required>${projectOptions(top.project, "Выбери проект")}</select></label>
      <label class="fieldline"><span>Что создаётся</span><select data-top="type">${Object.entries(vocabulary().types).map(([key, title]) => option(key, title, top.type))}</select></label></div>
      <div class="two"><label class="fieldline"><span>Кому назначать</span><select data-top="assignee">${peopleOptions(top.assignee)}</select></label>
      <label class="fieldline"><span>Приоритет</span><select data-top="priority">${vocabulary().priorities.map(name => option(name, PRIORITY_LABEL[name], top.priority))}</select></label></div>
      <h3>Вопросы</h3>${questions.map(question => questionRow(question, questions))}<button type="button" class="ghost" data-row="add">+ Вопрос</button>
      <label class="fieldline"><span>Что показать после отправки</span><input data-top="thanks" value="${top.thanks}"></label>
      <label class="fieldline"><span>Кто может отвечать</span><select data-top="access">${option("team", "только свои, после входа", top.access)}${option("link", "любой, у кого есть ссылка (до 100 ответов в день)", top.access)}</select></label>
      <label class="flag"><input type="checkbox" data-top="enabled" ${top.enabled ? raw("checked") : ""}> принимает ответы</label>
      <footer><button type="button" class="ghost" data-close>Отмена</button><button class="primary">Сохранить</button></footer></form>`.text;
  }
  window_.addEventListener("click", event => {
    const button = event.target.closest("[data-row], [data-close]");
    if (!button) {
      return;
    }
    if (button.dataset.close !== undefined) {
      window_.close();
      return;
    }
    readRows();
    const index = [...window_.querySelectorAll(".questionrow")].indexOf(button.closest(".questionrow"));
    if (button.dataset.row === "add") {
      questions.push({ name: "", type: "text" });
    } else if (button.dataset.row === "remove") {
      questions.splice(index, 1);
    } else if (index > 0) {
      questions.splice(index - 1, 0, ...questions.splice(index, 1));
    }
    const scroll = window_.scrollTop;
    render();
    window_.scrollTop = scroll;
  });
  window_.addEventListener("submit", async event => {
    event.preventDefault();
    readRows();
    const { assignee, priority, ...fields } = top;
    const saved = await attempt(() => api("form_save", { ...fields, questions, defaults: { ...(form?.defaults || {}), priority, assignee: assignee || undefined }, ...(form ? { id: form.id } : {}) }));
    if (saved) {
      window_.close();
      toast("Форма сохранена");
      changed();
    }
  });
  window_.addEventListener("close", () => window_.remove());
  render();
  document.body.append(window_);
  window_.showModal();
}

// ---------------------------------------------------------------- the files of a project

export function filesView({ files }) {
  if (!files.length) {
    return empty("Файлов нет", "Снимки и видео из карточек проекта собираются здесь.");
  }
  return html`<div class="gallery">${files.map(file => html`<a class="picture" href="#/item/${file.item}">${/^image\/(png|jpeg|webp|gif)$/.test(file.type) ? html`<img data-file="${file.id}" alt="">`
    : html`<span class="nopicture">${icon("clip", 34)}</span>`}<span class="picturetitle"><span class="code">${file.item}</span> ${file.name}</span>
    <span class="marks"><span class="mark">${Math.ceil(file.size / 1024)} КБ</span><span class="mark">${file.author}</span><span class="mark" title="${fullTime(file.created)}">${ago(file.created)}</span></span></a>`)}</div>`;
}

// ---------------------------------------------------------------- what the buttons of these pages do

async function askChart(chart, project) {
  const values = await ask({ title: chart ? "Изменить график" : "Новый график", fields: [{ name: "title", title: "Название", required: true, value: chart?.title },
    { name: "kind", title: "Вид", value: chart?.kind || "bar", options: Object.entries(KIND_LABEL) }, { name: "group", title: "Группировать", value: chart?.query.group || "status",
      options: [...Object.entries(GROUP_LABEL), ...(state.start.projects.find(entry => entry.key === project)?.custom_fields || []).filter(field => field.type !== "formula").map(field => [`custom:${field.name}`, `поле «${field.name}»`])] },
    { name: "measure", title: "Что считать", value: chart?.query.measure || "count", options: Object.entries(MEASURE_LABEL) },
    { name: "type", title: "Только тип", value: chart?.query.filter?.type, options: [["", "все"], ...typesOption()] },
    { name: "status", title: "Какие записи", value: chart?.query.filter?.status, options: [["", "открытые"], ["closed", "закрытые"], ["all", "все"], ...vocabulary().work_statuses.map(name => [name, label(name)])] },
    { name: "days", title: "За сколько дней (для линий)", type: "number", value: chart?.query.days || 30 }] });
  if (!values) {
    return null;
  }
  const filter = Object.fromEntries(["type", "status"].filter(name => values[name]).map(name => [name, values[name]]));
  return { title: values.title, kind: values.kind, project, query: { group: values.group, measure: values.measure, days: Number(values.days) || 30, filter } };
}

const askSure = (title, text, button) => ask({ title, text, button, danger: true });

export const PLAN_ACTIONS = {
  async "goal-new"({ parent }, { extra }) {
    const values = await askGoal(null, extra.goals, Number(parent) || 0);
    if (values) {
      await api("goal_save", values);
      changed();
    }
  },
  async "goal-edit"({ id }, { extra }) {
    const values = await askGoal(extra.goals.find(goal => goal.id === Number(id)), extra.goals);
    if (values) {
      await api("goal_save", { id: Number(id), ...values });
      changed();
    }
  },
  async "goal-update"({ id }, { extra }) {
    const goal = extra.goals.find(entry => entry.id === Number(id));
    const values = await ask({ title: goal.title, button: "Написать", fields: [{ name: "health", title: "Состояние", options: healthOptions(), value: goal.health || "good" },
      ...(goal.measure === "manual" ? [{ name: "value", title: `Сейчас, ${goal.unit || "число"}`, type: "number", value: goal.value }] : []), { name: "text", title: "Что изменилось", type: "area", required: true }] });
    if (values) {
      await api("goal_update", { id: goal.id, health: values.health, text: values.text, ...(values.value ? { value: Number(values.value) } : {}) });
      changed();
    }
  },
  async "goal-close"({ id }, { extra }) {
    await api("goal_save", { id: Number(id), closed: !extra.goals.find(goal => goal.id === Number(id)).closed });
    changed();
  },
  async "portfolio-new"() {
    const values = await askPortfolio(null, []);
    if (values) {
      location.hash = `#/portfolio?id=${(await api("portfolio_save", values)).id}`;
    }
  },
  async "portfolio-edit"({ id }, { extra }) {
    const values = await askPortfolio(extra.portfolio, extra.projects.map(project => project.key));
    if (values) {
      await api("portfolio_save", { id: Number(id), ...values });
      changed();
    }
  },
  async "portfolio-remove"({ id }, { extra }) {
    if (await askSure(`Убрать портфель «${extra.portfolio.title}»?`, "Проекты и записи останутся.", "Убрать")) {
      await api("portfolio_remove", { id: Number(id) });
      location.hash = "#/portfolios";
    }
  },
  "load-open"({ key }) {
    openCell = openCell === key ? "" : key;
    window.dispatchEvent(new CustomEvent("tracker:render"));
  },
  "load-week"({ step }, { extra }) {
    openCell = "";
    location.hash = Number(step) ? `#/workload?from=${addDays(extra.from, Number(step) * 7)}` : "#/workload";
  },
  async capacity({ person, hours }) {
    const values = await ask({ title: personName(person), fields: [{ name: "hours", title: "Часов в неделю", type: "number", value: hours, required: true }] });
    if (values) {
      await api("capacity_set", { person, hours: Number(values.hours) });
      changed();
    }
  },
  "time-csv"(_, { extra }) {
    const rows = [["Номер", "Название", "Проект", "Ушло, ч", "Оценка, ч"], ...extra.items.map(item => [item.code, item.title, item.project, Math.round(item.minutes / 6) / 10, Math.round((item.estimate || 0) / 6) / 10])];
    saveFile(`время ${extra.from} ${extra.to}.csv`, `\uFEFF${rows.map(csvLine).join("\r\n")}`, "text/csv");
  },
  "form-new": (_, { route }) => editForm(null, route.project || route.filter.project || ""),
  "form-edit": ({ id }, { extra }) => editForm(extra.forms.find(form => form.id === id)),
  async "form-link"({ id }) {
    await navigator.clipboard.writeText(`${location.origin}${location.pathname}#/form/${id}`);
    toast("Ссылка на форму скопирована");
  },
  async "form-remove"({ id }, { extra }) {
    if (await askSure(`Убрать форму «${extra.forms.find(form => form.id === id).title}»?`, "Записи, которые из неё пришли, останутся. Ссылка перестанет работать.", "Убрать")) {
      await api("form_remove", { id });
      changed();
    }
  },
  async "chart-new"(_, { route }) {
    const values = await askChart(null, route.project);
    if (values) {
      await api("chart_save", values);
      changed();
    }
  },
  async "chart-edit"({ id }, { route, extra }) {
    const values = await askChart(extra.charts.find(chart => chart.id === Number(id)), route.project);
    if (values) {
      await api("chart_save", { id: Number(id), ...values });
      changed();
    }
  },
  async "chart-remove"({ id }) {
    await api("chart_remove", { id: Number(id) });
    changed();
  },
};

export const askTime = () => ask({ title: "Сколько ушло времени", button: "Записать", fields: [{ name: "time", title: "Время", required: true, hint: "1.5 ч, 45 м, 2 ч 30 м" },
  { name: "day", title: "День", type: "date", value: isoDate(new Date()) }, { name: "note", title: "Что делал" }] }).then(values => values && { ...values, minutes: parseDuration(values.time) });
