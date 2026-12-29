// Settings of the time (spec TR-06): kinds, who writes for others, a table of another counter.
import { changed } from "tracker/hooks";
import { durationText, html, icon, shortDate, toast } from "tracker/base";
import { api, attempt, canEdit, isOwner, personName, projectTitle, state } from "tracker/api";
import { ask } from "tracker/dialogs";

const ROWS_AT_ONCE = 200;
const MOST_SHOWN = 60;

let table = null;
let fileText = "";

export const loadTimeSetup = () => api("time_kinds");

const BILLABLE_WORDS = value => value === null || value === undefined ? "как у проекта" : value ? "оплачивается" : "не оплачивается";

function importBlock() {
  const good = table?.rows.filter(row => !row.problem) || [];
  return html`<section class="panelbox"><h3>Время из другого счётчика</h3><p class="muted">CSV из Toggl, Clockify, Harvest или своя таблица:
    день, часы, проект, человек, слова. Одна и та же строка второй раз не заводится.</p>
    <div class="actions"><label class="ghost">${icon("clip", 16)} Выбрать файл<input type="file" accept=".csv,text/csv" data-time-file
      hidden></label></div>
    ${table ? html`<p>Понятных строк: <b>${table.good}</b> из ${table.rows.length}, это ${durationText(table.minutes)
      || "0"}${table.unknown_columns.length ? html`. <span class="muted">Не взяты столбцы: ${table.unknown_columns.join(", ")}</span>`
      : ""}</p>
      <div class="scalebar"><label>Проект для неузнанных
        <select data-time-project><option value="">нет</option>${state.start.projects.filter(project => project.status === "active")
        .map(project => html`<option value="${project.key}">${project.title}</option>`)}</select></label></div>
      <table class="table"><thead><tr><th>День</th><th>Кто</th><th>На
        что</th><th>Ушло</th><th>Слова</th></tr></thead><tbody>${table.rows.slice(0, MOST_SHOWN)
        .map(row => html`<tr class="${row.problem ? "badrow" : ""}">
        <td>${row.day ? shortDate(row.day) : "?"}</td><td>${personName(row.person || state.start.me.person)}</td><td>${row.code
          || projectTitle(row.project) || "?"}</td><td>${durationText(row.minutes)}</td>
        <td>${row.problem ? html`<b class="late">строка ${row.line}: ${row.problem}</b>` : row.note}</td></tr>`)}</tbody></table>
      ${good.length ? html`<button type="button" class="primary" data-act="time-import">Залить строк: ${good.length}</button>` : ""}`
        : ""}</section>`;
}

export const timeSetupView = ({ kinds, writers }) => html`<div class="overview"><section class="panelbox"><h3>Виды времени</h3>
    ${kinds.map(kind => html`<div class="linkline"><span class="grow">${kind.title}
      <span class="muted">${BILLABLE_WORDS(kind.billable)}${kind.archived ? ", в архиве" : ""}</span></span>
      ${canEdit() ? html`<button type="button" class="ghost small" data-act="kind-edit" data-id="${kind.id}">Изменить</button>`
        : ""}</div>`)}
    ${kinds.length ? "" : html`<p class="muted">Пока всё время одного вида. Например: «Встречи», «Работа для клиента».</p>`}
    ${canEdit() ? html`<button type="button" class="ghost" data-act="kind-edit">${icon("plus", 16)} Вид</button>` : ""}</section>
  <section class="panelbox"><h3>Кто пишет время за других</h3><p>${writers.length ? writers.map(personName).join(", ")
    : "Только владелец и ведущие в своих проектах"}</p>
    ${isOwner() ? html`<button type="button" class="ghost" data-act="time-writers">Изменить</button>`
      : ""}</section>${importBlock()}</div>`;

const readTable = async (project = "") => {
  table = await api("time_csv_read", { text: fileText, ...(project ? { project } : {}) });
  changed();
};

export const TIME_SETUP_ACTIONS = {
  async "kind-edit"({ id }, { extra }) {
    const kind = extra.kinds.find(entry => entry.id === Number(id));
    const values = await ask({ title: kind ? kind.title : "Вид времени",
      fields: [{ name: "title", title: "Название", value: kind?.title || "", required: true },
      { name: "billable", title: "Оплачивается", value: !kind || kind.billable === null ? "" : kind.billable ? "yes" : "no",
        options: [["", "как у проекта"], ["yes", "да"], ["no", "нет"]] },
      ...(kind ? [{ name: "archived", title: "В архив: новым временем не предлагать", type: "flag", value: !!kind.archived }] : [])] });
    if (values) {
      await api("time_kind_save", { title: values.title, ...(values.billable ? { billable: values.billable === "yes" } : {}),
        ...(kind ? { id: kind.id, archived: values.archived } : {}) });
      changed();
    }
  },
  async "time-writers"(_, { extra }) {
    const people = state.start.people.filter(person => person.active && !["guest", "owner"].includes(person.role));
    const values = await ask({ title: "Кто пишет время за других",
      fields: [{ name: "people", title: "Люди", type: "checks", options: people.map(person => [person.id, person.name]),
      value: extra.writers }] });
    if (values) {
      await api("time_writers_set", { people: values.people });
      changed();
    }
  },
  async "time-import"() {
    const good = table.rows.filter(row => !row.problem)
      .map(({ line: _line, ...row }) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== "")));
    const sums = { added: 0, existed: 0 };
    for (let first = 0; first < good.length; first += ROWS_AT_ONCE) {
      const answer = await api("time_import", { rows: good.slice(first, first + ROWS_AT_ONCE) });
      sums.added += answer.added;
      sums.existed += answer.existed;
    }
    toast(`Залито строк: ${sums.added}${sums.existed ? `, уже были: ${sums.existed}` : ""}`);
    table = null;
    changed();
  },
};

export function timeFileChanged(target) {
  if (target.matches("[data-time-file]") && target.files.length) {
    attempt(async () => {
      fileText = await target.files[0].text();
      await readTable();
    });
    return true;
  }
  if (target.matches("[data-time-project]")) {
    attempt(() => readTable(target.value));
    return true;
  }
  return false;
}
