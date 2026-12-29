// Time spent on records and projects: the report, the timer and the lines on a card. The sheet of a week: timesheet.js.
import { addDays, csvLine, dayNumber, durationText, fullTime, html, icon, isoDate, parseDuration, saveFile, shortDate } from "tracker/base";
import { api, attempt, canEdit, isOwner, loadStart, personName, projectTitle, state } from "tracker/api";
import { empty } from "tracker/views";
import { ask, projectOptions } from "tracker/dialogs";
import { act, openCode } from "tracker/card";
import { plot, plotTable } from "tracker/plots";
import { placeWith, settingSelect } from "tracker/scale_parts";

const MOST_COLUMNS = 45;
const WEEK = 7;
const MOST_ROWS_IN_CSV = 50000;
const GROUP_LABEL = { "": "без разреза", kind: "по видам", tag: "по меткам", type: "по типам записей", week: "по неделям",
  month: "по месяцам", billable: "оплачиваемое и своё" };

const reportQuery = filter =>
  ({ days: Number(filter.days) || WEEK,
  ...Object.fromEntries(["project", "person", "kind", "tag", "group"].filter(name => filter[name]).map(name => [name, filter[name]])),
  ...(filter.billable ? { billable: filter.billable === "yes" } : {}) });

export async function loadTimeReport({ filter }) {
  const [report, { kinds }] = await Promise.all([api("time_report", reportQuery(filter)), api("time_kinds").catch(() => ({ kinds: [] }))]);
  return { ...report, kinds };
}

const ownFields = () => [
  ...new Set(state.start.projects.flatMap(project => (project.custom_fields || []).filter(field => field.type !== "formula")
  .map(field => field.name)))];

function groupName(group, name) {
  if (group === "billable") {
    return Number(name) ? "Оплачивается" : "Не оплачивается";
  }
  return { week: () => `неделя с ${shortDate(name)}`, month: () => name, kind: () => name || "Работа",
    type: () => ({ bug: "Баги", change: "Правки", task: "Задачи", idea: "Идеи" })[name] || "Без записи" }[group]?.()
    || name || "Пусто";
}

// By days while they fit, by weeks after that.
function timeColumns({ from, to, daily }) {
  const count = dayNumber(to) - dayNumber(from) + 1;
  const known = new Map(daily.map(row => [row.name, row]));
  const step = count > MOST_COLUMNS ? WEEK : 1;
  return Array.from({ length: Math.ceil(count / step) }, (_, index) => {
    const days = Array.from({ length: step }, (_empty, place) => known.get(addDays(from, index * step + place))).filter(Boolean);
    const billable = days.reduce((sum, row) => sum + (row.billable || 0), 0);
    const all = days.reduce((sum, row) => sum + row.value, 0);
    return { name: addDays(from, index * step), title: shortDate(addDays(from, index * step)),
      values: [all - billable, billable].map(minutes => minutes / 60) };
  });
}

const hoursText = hours => durationText(Math.round(hours * 60)) || "0";

function timeChart(extra) {
  const chart = { title: "Время по дням", rows: timeColumns(extra), series: [{ title: "Своё" }, { title: "Оплачивается" }],
    format: hoursText };
  const shown = extra.total?.billable ? chart
    : { ...chart, series: [{ title: "Время" }], rows: chart.rows.map(row => ({ ...row, values: [row.values[0] + row.values[1]] })) };
  return html`<section class="panelbox"><h3>${extra.daily.length && dayNumber(extra.to) - dayNumber(extra.from) >= MOST_COLUMNS
    ? "По неделям" : "По дням"}, часов</h3>${plot({ ...shown, isWide: true })}${plotTable({ ...shown, head: "День" })}</section>`;
}

export function timeView(extra, filter) {
  const { from, to, people, projects, items, running, groups, kinds = [] } = extra;
  const days = Number(filter.days) || WEEK;
  const total = people.reduce((sum, row) => sum + row.minutes, 0);
  const billable = extra.total?.billable || 0;
  const page = "time";
  const link = (value, title) => html`<a class="chipbutton ${value === days ? "on"
    : ""}" href="${placeWith(page, filter, { days: value })}">${title}</a>`;
  const bars = (title, rows, nameOf) =>
    html`<section class="panelbox"><h3>${title}</h3><div
    class="hbars">${rows.map(row => html`<div class="hbar"><span title="${nameOf(row)}">${nameOf(row)}</span>
    <i><b style="width:${row.minutes / Math.max(...rows.map(other => other.minutes),
      1) * 100}%"></b></i><em>${durationText(row.minutes)}</em></div>`)}</div></section>`;
  const cuts = [...Object.entries(GROUP_LABEL), ...ownFields().map(name => [`field:${name}`, `по полю «${name}»`])];
  const everybody = state.start.people.filter(person => person.active && person.role !== "guest").map(person => [person.id, person.name]);
  return html`<div class="overview"><div class="filters flat">${link(7, "7 дней")}${link(30, "30 дней")}${link(90, "90 дней")}${link(365,
    "Год")}
      <select data-goto="${placeWith(page, { ...filter, days }, { project: "" })}&project="
        aria-label="Проект">${projectOptions(filter.project || "", "Все проекты")}</select>
      <details class="more"><summary>Фильтры${["person", "kind", "billable", "tag"].some(name => filter[name]) ? " ·"
        : ""}</summary><div class="moregrid">
        <label>Кто${settingSelect({ page, filter, name: "person", title: "Кто", options: [["", "Все"], ...everybody] })}</label>
        <label>Вид${settingSelect({ page, filter, name: "kind", title: "Вид времени",
          options: [["", "Любой"], ...kinds.map(kind => [kind.title, kind.title])] })}</label>
        <label>Оплачивается${settingSelect({ page, filter, name: "billable", title: "Оплачивается",
          options: [["", "Всё"], ["yes", "Да"], ["no", "Нет"]] })}</label>
        <label>Метка<input data-time-tag value="${filter.tag || ""}" placeholder="релиз"></label></div></details>
      <button type="button" class="primary" data-act="time-write">${icon("plus", 16)} Записать</button>
      <button type="button" class="ghost" data-act="time-csv">Скачать CSV</button></div>
    <div class="numbers"><div class="number"><b>${durationText(total) || "0"}</b><span>${shortDate(from)} – ${shortDate(to)}</span></div>
      ${billable ? html`<div class="number"><b>${durationText(billable)}</b><span>оплачивается, ${Math.round(billable / total * 100)}
        %</span></div>` : ""}
      ${running.map(row => html`<a class="number" href="${row.item ? `#/item/${row.item}`
        : "#/time?part=sheet"}"><b>${durationText(Math.max(1, Math.round((Date.now() - row.started) / 60000)))}</b>
        <span>идёт сейчас: ${personName(row.person)}, ${row.item || projectTitle(row.project)}</span></a>`)}</div>
    ${total ? html`${timeChart(extra)}
      <section class="panelbox"><h3>Разрез</h3><div
        class="scalebar">${settingSelect({ page, filter, name: "group", title: "Разрез", options: cuts })}</div>
        ${groups?.length ? html`<div
          class="hbars">${groups.map(row =>
          html`<div class="hbar"><span>${groupName(filter.group, row.name)}</span><i><b
          style="width:${row.minutes / Math.max(...groups.map(other => other.minutes), 1) * 100}%"></b></i>
          <em>${durationText(row.minutes)}</em></div>`)}</div>${filter.group === "tag"
            ? html`<p class="muted">Запись с двумя метками посчитана в обеих.</p>` : ""}` : ""}</section>
      ${bars("По людям", people, row => personName(row.person))}${bars("По проектам", projects, row => projectTitle(row.project)
        || "Без проекта")}
      ${items.length ? html`<section class="panelbox"><h3>По
        записям</h3><table class="table"><thead><tr><th>Запись</th><th>Ушло</th><th>Оценка</th></tr></thead><tbody>${items.map(item =>
        html`<tr><td><a href="#/item/${item.code}">${item.code}</a> ${item.title}</td>
      <td>${durationText(item.minutes)}</td><td class="${item.estimate && item.minutes > item.estimate ? "late"
        : ""}">${durationText(item.estimate) || "–"}</td></tr>`)}</tbody></table></section>` : ""}`
    : empty("Времени пока нет",
      "В карточке записи нажми «Начать» или впиши, сколько ушло. На проект без записи: кнопка «Записать». Агенты пишут время командой "
      + "tr time.")}</div>`;
}

const BILLABLE_CHOICES = [["", "как у проекта"], ["yes", "да"], ["no", "нет"]];

// `withTarget`: the time is written from the page, so it is asked what it went to.
export async function askTime({ withTarget = false, project = "" } = {}) {
  const { kinds, writers } = await api("time_kinds").catch(() => ({ kinds: [], writers: [] }));
  const live = kinds.filter(kind => !kind.archived);
  const { person: mine } = state.start.me;
  const mayWriteForOthers = canEdit() || writers.includes(mine);
  const values = await ask({ title: "Сколько ушло времени", button: "Записать", fields: [
    ...(withTarget ? [{ name: "project", title: "Проект", value: project,
      options: [["", "–"], ...state.start.projects.filter(entry => entry.status === "active").map(entry => [entry.key, entry.title])] },
      { name: "code", title: "Или номер записи", hint: "T-12. Можно и без записи" }] : []),
    { name: "time", title: "Время", required: true, hint: "1.5 ч, 45 м, 2 ч 30 м" },
      { name: "day", title: "День", type: "date", value: isoDate(new Date()) }, { name: "note", title: "Что делал" },
    ...(live.length ? [{ name: "kind", title: "Вид", options: [["", "работа"], ...live.map(kind => [kind.title, kind.title])] }] : []),
    { name: "billable", title: "Оплачивается", options: BILLABLE_CHOICES },
    ...(mayWriteForOthers ? [{ name: "person", title: "Чьё время", value: mine,
      options: state.start.people.filter(person => person.active && person.role !== "guest").map(person => [person.id, person.name]) }]
      : [])] });
  if (!values) {
    return null;
  }
  const { time, billable, person, kind, code, project: chosen, ...rest } = values;
  return { ...rest, minutes: parseDuration(time), ...(kind ? { kind } : {}), ...(billable ? { billable: billable === "yes" } : {}),
    ...(person && person !== mine ? { person } : {}),
    ...(code ? { code: code.toUpperCase() } : chosen ? { project: chosen } : {}) };
}

const entryWords = entry => [entry.kind_title, entry.billable === 1 ? "оплачивается" : "", entry.note].filter(Boolean).join(", ");

export function timeBlock({ item, time }) {
  const isRunning = state.start.timer?.item === item.code;
  const spent = item.spent ? html`<b class="${item.estimate && item.spent > item.estimate ? "late" : ""}">${durationText(item.spent)}</b>`
    : "ещё не писали";
  const hasInside = item.spent_inside || item.estimate_inside;
  return html`<section><h3>Время</h3><p>Ушло: ${spent}${item.estimate ? html` <span class="muted">из ${durationText(item.estimate)}</span>`
    : ""}</p>
    ${hasInside ? html`<p class="timeinside">С подзадачами: <b>${durationText((item.spent || 0) + item.spent_inside)
      || "0"}</b> <span class="muted">из ${durationText((item.estimate || 0) + item.estimate_inside) || "без оценки"}</span></p>` : ""}
    <div class="actions">${isRunning
      ? html`<button type="button" class="primary" data-card="time-stop">${icon("clock", 16)} Остановить, идёт с
      ${fullTime(state.start.timer.started).slice(-5)}</button>`
      : html`<button type="button" class="ghost" data-card="time-start">${icon("clock", 16)} Начать</button>`}<button type="button"
        class="ghost" data-card="time-add">Вписать время</button></div>
    ${time.length ? html`<details><summary>Записи времени:
      ${time.length}</summary>${time.map(entry => html`<div class="change">${shortDate(entry.day)} ${personName(entry.person)}:
      ${entry.minutes ? durationText(entry.minutes)
        : "идёт сейчас"} <span class="muted">${entryWords(entry)}</span>${entry.person === state.start.me.person || isOwner()
      ? html` <button type="button" class="ghost small" data-time-remove="${entry.id}">Убрать</button>` : ""}</div>`)}</details>`
        : ""}</section>`;
}

// The timer is part of the start answer: the card is drawn again only after it is known.
async function turnTimer(operation, body) {
  if (await attempt(() => api(operation, body))) {
    await loadStart();
    window.dispatchEvent(new CustomEvent("tracker:refresh"));
  }
}

// Every line of time as a table, page after page.
async function saveTimeCsv(filter) {
  const { group: _, ...query } = reportQuery(filter);
  const rows = [];
  let next = 0;
  let range = null;
  while (next !== null && rows.length < MOST_ROWS_IN_CSV) {
    const answer = await api("time_rows", { ...query, ...(next ? { after: next } : {}) });
    rows.push(...answer.rows);
    range = range || answer;
    ({ next } = answer);
  }
  const lines = [["День", "Кто", "Проект", "Номер", "Название", "Часы", "Вид", "Оплачивается", "Слова"],
    ...rows.map(row => [row.day, personName(row.person), projectTitle(row.project), row.code, row.title,
    Math.round(row.minutes / 0.6) / 100, row.kind, row.billable ? "да" : "нет", row.note])];
  saveFile(`время ${range.from} ${range.to}.csv`, `\uFEFF${lines.map(csvLine).join("\r\n")}`, "text/csv");
}

export const TIME_ACTIONS = {
  "time-csv": (_, { route }) => saveTimeCsv(route.filter),
  async "time-write"(_, { route }) {
    const values = await askTime({ withTarget: true, project: route.filter.project });
    if (values) {
      await api("time_add", values);
      window.dispatchEvent(new CustomEvent("tracker:changed"));
    }
  },
  "timer-stop": () => turnTimer("time_stop", {}),
};

export const TIME_CARD_ACTIONS = {
  "time-start": () => turnTimer("time_start", { code: openCode() }),
  "time-stop": () => turnTimer("time_stop", {}),
  async "time-add"() {
    const values = await askTime();
    if (values) {
      await act("time_add", values);
    }
  },
};

// The timer runs on a record or on a project alone.
export function timerMark() {
  const { timer } = state.start;
  if (!timer) {
    return "";
  }
  return html`<a class="timer" href="${timer.item ? `#/item/${timer.item}`
    : "#/time?part=sheet"}" title="Счётчик времени идёт">${icon("clock", 16)} <span>${timer.item || projectTitle(timer.project)}</span>
    <span>${durationText(Math.max(1, Math.round((Date.now() - timer.started) / 60000)))}</span></a>`;
}

export function chooseTag(target) {
  if (!target.matches("[data-time-tag]")) {
    return false;
  }
  const filter = Object.fromEntries(new URLSearchParams(location.hash.split("?")[1] || ""));
  location.hash = placeWith("time", filter, { tag: target.value.trim() });
  return true;
}
