// «Встречи»: what is today, what to prepare, one meeting with its agenda, words and results. The server's part: Tools/Tracker/core/meetings.mjs.
import { changed, partsOf } from "tracker/hooks";
import { ago, html, plural, toast } from "tracker/base";
import { api, label, personName, projectTitle, state } from "tracker/api";
import { localOf, myZone } from "tracker/clock";
import { ask, askSure } from "tracker/dialogs";
import { itemOption } from "tracker/meeting_items";

const ACCESS = [["people", "только позванным"], ["project", "всем, кто видит проект"], ["studio", "всей студии"]];
const people = () => state.start.people.filter(person => person.active).map(person => [person.id, person.name]);
const projects = none => [["", none], ...state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title])];
const dayWords = day => new Date(`${day}T12:00:00`).toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "long" });

function whenWords(meeting) {
  const { day, time } = localOf(meeting.day, meeting.time, meeting.zone);
  return `${dayWords(day)}${time ? `, ${time}` : ", весь день"}${time && meeting.minutes ? `, ${meeting.minutes} мин` : ""}`;
}

// The place is a link only when it is a usual address; anything else stays words.
const placeOf = place => (/^https:\/\/[^\s"<>]+$/.test(place || "") ? html`<a href="${place}" target="_blank" rel="noopener noreferrer">${new URL(place).hostname}</a>` : place);

// ---------------------------------------------------------------- the list

export const loadMeetings = ({ filter }) => api("meetings", { ...(filter.project ? { project: filter.project } : {}), ...(filter.text ? { text: filter.text } : {}) }).then(answer => ({ ...answer, project: filter.project || "", text: filter.text || "" }));

const line = meeting => html`<a class="mt-line" href="#/meeting/${meeting.id}"><b>${meeting.title}</b><span class="muted">${whenWords(meeting)}${meeting.project ? ` · ${projectTitle(meeting.project)}` : ""}${
  meeting.source ? " · из моего календаря" : ""}</span>${meeting.results ? html`<span class="muted">${meeting.results}</span>` : ""}</a>`;
const box = (title, list, empty = "") => (list.length || empty ? html`<section class="panelbox"><h3>${title}</h3>${list.map(line)}${list.length ? "" : html`<p class="muted">${empty}</p>`}</section>` : "");

export function meetingsView({ today, ahead, past, prepare, calendars, project, text }) {
  return html`<div class="overview"><section class="panelbox"><div class="actions"><button type="button" class="primary" data-act="meeting-new" data-project="${project}">Новая встреча</button>
      <button type="button" class="ghost" data-act="meeting-calendar">Подключить мой календарь</button></div>
      <form class="inline ru-search" data-form="meeting-search"><input type="search" name="text" value="${text}" placeholder="Название или итоги" aria-label="Найти встречу"><button class="ghost">Найти</button></form>
      ${calendars.map(calendar => html`<div class="linkline"><span class="grow">${calendar.title} <span class="${calendar.error ? "bad" : "muted"}">${calendar.error || `прочитан ${ago(calendar.last_read)}`}</span></span>
        <button type="button" class="ghost small" data-act="meeting-calendar-read" data-id="${calendar.id}">Прочесть</button><button type="button" class="ghost small" data-act="meeting-calendar-remove" data-id="${calendar.id}">Отключить</button></div>`)}</section>
    ${prepare.length ? html`<section class="panelbox"><h3>Подготовиться</h3>${prepare.map(entry => html`<div class="mt-line"><a href="#/meeting/${entry.id}"><b>${entry.title}</b></a><span class="muted">${dayWords(entry.day)}</span>
      ${entry.no_agenda ? html`<span>Нет повестки</span>` : ""}${entry.items.map(item => html`<a href="#/item/${item.code}">${item.code} ${item.title}</a>`)}</div>`)}</section>` : ""}
    ${text ? "" : box("Сегодня", today, "Сегодня встреч нет.")}${box("Впереди", ahead)}${box("Прошли", past)}</div>`;
}

// ---------------------------------------------------------------- one meeting

export const loadMeeting = ({ id }) => api("meeting", { id: Number(id) });
export const meetingTitle = extra => extra?.meeting?.title || "Встреча";

const itemLine = (item, more = "") => html`<div class="linkline"><span class="grow"><a href="#/item/${item.code}">${item.code} ${item.title}</a> <span class="muted">${label(item.status)}${item.assignee ? ` · ${personName(item.assignee)}` : ""}${
  item.reason ? ` · ${item.reason}` : ""}</span></span>${more}</div>`;

export function meetingView(extra) {
  const { meeting, agenda, made, worth } = extra;
  const may = meeting.may_edit;
  const local = localOf(meeting.day, meeting.time, meeting.zone);
  return html`<div class="overview"><section class="panelbox"><div class="ru-head"><h2>${meeting.title}</h2>${meeting.finished ? html`<span class="ru-mark good">итоги есть</span>` : ""}</div>
      <p>${whenWords(meeting)}${meeting.zone && meeting.zone !== myZone() ? html` <span class="muted">у тебя; ${meeting.time} по ${meeting.zone}</span>` : ""}</p>
      ${meeting.place ? html`<p>${placeOf(meeting.place)}</p>` : ""}<p class="muted">${[meeting.project ? projectTitle(meeting.project) : "", meeting.people.map(personName).join(", "), `видна ${ACCESS.find(([key]) => key === meeting.access)[1]}`].filter(Boolean).join(" · ")}</p>
      <div class="actions">${partsOf("meetingButtons").map(part => part.view(extra))}</div>${may ? html`<div class="actions">${meeting.finished ? "" : html`<button type="button" class="primary" data-act="meeting-finish">Записать итоги</button>`}<button type="button" class="ghost" data-act="meeting-edit" data-day="${local.day}">Изменить</button>
        ${meeting.author === state.start.me.person ? html`<button type="button" class="ghost danger" data-act="meeting-remove" data-id="${meeting.id}">Убрать</button>` : ""}</div>` : ""}</section>
    ${meeting.results ? html`<section class="panelbox"><h3>Итоги</h3><p class="mt-text">${meeting.results}</p>${made.map(item => itemLine(item))}${may ? html`<button type="button" class="ghost" data-act="meeting-finish">Дописать</button>` : ""}</section>` : ""}
    <section class="panelbox"><h3>Повестка</h3>${meeting.agenda ? html`<p class="mt-text">${meeting.agenda}</p>` : ""}${agenda.map(item => itemLine(item, may ? html`<button type="button" class="ghost small" data-act="meeting-item-drop" data-id="${meeting.id}"
        data-code="${item.code}">Убрать</button>` : ""))}${meeting.agenda || agenda.length ? "" : html`<p class="muted">Повестки пока нет.</p>`}
      ${worth.length ? html`<h4>Просят разговора</h4>${worth.map(item => itemLine(item, may ? html`<button type="button" class="ghost small" data-act="meeting-item-add" data-id="${meeting.id}" data-code="${item.code}">В повестку</button>` : ""))}` : ""}
      ${may ? html`<div class="actions">${worth.length ? html`<button type="button" class="ghost" data-act="meeting-agenda" data-id="${meeting.id}">Взять все</button>` : ""}<button type="button" class="ghost" data-act="meeting-item-named" data-id="${meeting.id}">Добавить запись</button></div>` : ""}</section>
    <section class="panelbox"><h3>Что говорили</h3>${meeting.notes ? html`<p class="mt-text">${meeting.notes}</p>` : html`<p class="muted">Заметок нет.</p>`}
      ${meeting.transcript ? html`<details><summary>Расшифровка</summary><p class="mt-text">${meeting.transcript}</p></details>` : meeting.has_transcript ? html`<p class="muted">Расшифровка открыта только тем, кто был на встрече.</p>` : ""}
      ${may ? html`<button type="button" class="ghost" data-act="meeting-words">${meeting.notes || meeting.transcript ? "Изменить" : "Записать"}</button>` : ""}</section></div>`;
}

export const cardMeetings = ({ meetings = [] }) => (meetings.length ? html`<section><h3>Встречи</h3>${meetings.map(meeting => html`<p><a href="#/meeting/${meeting.id}">${meeting.title}</a> <span class="muted">${dayWords(meeting.day)}${
  meeting.kind === "result" ? ", появилась по итогам" : ""}</span></p>`)}</section>` : "");

// ---------------------------------------------------------------- actions

async function editMeeting(meeting, project = "") {
  const isOutside = !!meeting?.source;
  const values = await ask({ title: meeting ? "Изменить встречу" : "Новая встреча", text: isOutside ? "День, время и название приходят из твоего календаря: меняй их там." : "", button: meeting ? "Сохранить" : "Позвать", fields: [
    ...(isOutside ? [] : [{ name: "title", title: "О чём", required: true, value: meeting?.title }, { name: "day", title: "День", type: "date", required: true, value: meeting?.day || new Date().toISOString().slice(0, 10) },
      { name: "time", title: "Время", type: "time", value: meeting ? meeting.time : "10:00", hint: `Пусто = весь день. Пояс: ${meeting?.zone || myZone()}` }, { name: "minutes", title: "Сколько минут", type: "number", value: meeting?.minutes ?? 30 },
      { name: "place", title: "Где", value: meeting?.place, hint: "Место или ссылка на звонок" }]),
    { name: "project", title: "Проект", options: projects("без проекта"), value: meeting ? meeting.project : project }, { name: "people", title: "Кого позвать", type: "checks", options: people(), value: meeting?.people || [state.start.me.person] },
    { name: "agenda", title: "О чём говорим", type: "area", value: meeting?.agenda }, { name: "access", title: "Кому видна встреча", options: ACCESS, value: meeting?.access || "people" },
    { name: "transcript_access", title: "Кому видна расшифровка", options: ACCESS, value: meeting?.transcript_access || "people" }] });
  if (values) {
    const { minutes, ...rest } = values;
    const { id } = await api("meeting_save", { ...rest, ...(meeting ? { id: meeting.id } : { zone: myZone() }), ...(minutes === undefined ? {} : { minutes: Number(minutes) || 0 }) });
    changed();
    location.hash = `#/meeting/${id}`;
  }
}

// «Нарисовать вход | boris | 2027-01-15»: a record, whom, by when.
function readTasks(text) {
  return text.split("\n").map(entry => entry.trim()).filter(Boolean).map(entry => {
    const [title, person = "", day = ""] = entry.split("|").map(part => part.trim());
    const found = state.start.people.find(row => [row.id, row.name].some(name => name.toLowerCase() === person.toLowerCase()));
    if (person && !found) {
      throw new Error(`Не знаю человека «${person}»`);
    }
    return { title, ...(found ? { assignee: found.id } : {}), ...(day ? { due_date: day } : {}) };
  });
}

const agendaWith = async (id, given) => {
  await api("meeting_agenda", { id: Number(id), ...given });
  changed();
};

export const MEETING_ACTIONS = {
  "meeting-new": ({ project }) => editMeeting(null, project),
  "meeting-edit": (_, { extra }) => editMeeting(extra.meeting),
  async "meeting-finish"(_, { extra }) {
    const { meeting } = extra;
    const values = await ask({ title: "Итоги встречи", button: "Записать", fields: [{ name: "results", title: "Что решили", type: "area", rows: 4, required: true, value: meeting.results },
      ...(meeting.project ? [{ name: "tasks", title: "Новые записи", type: "area", rows: 4, hint: "По одной на строке. Можно назвать человека и срок: Нарисовать вход | boris | 2027-01-15" }] : [])] });
    if (values) {
      const { made } = await api("meeting_finish", { id: meeting.id, results: values.results, tasks: readTasks(values.tasks || "") });
      toast(made.length ? `Итоги записаны, ${plural(made.length, "новая запись", "новые записи", "новых записей")}` : "Итоги записаны");
      changed();
    }
  },
  async "meeting-words"(_, { extra }) {
    const { meeting } = extra;
    const values = await ask({ title: "Что говорили", fields: [{ name: "notes", title: "Заметки", type: "area", rows: 5, value: meeting.notes }, { name: "transcript", title: "Расшифровка", type: "area", rows: 6, value: meeting.transcript, hint: "Готовый текст из программы звонка" }] });
    if (values) {
      await api("meeting_words", { id: meeting.id, ...values });
      changed();
    }
  },
  async "meeting-remove"({ id }) {
    if (await askSure("Убрать встречу?", "Её записи останутся.", "Убрать")) {
      await api("meeting_remove", { id: Number(id) });
      location.hash = "#/meetings";
      changed();
      toast("Встреча убрана", { action: "Вернуть", onAction: async () => {
        await api("meeting_remove", { id: Number(id), back: true });
        changed();
      } });
    }
  },
  "meeting-agenda": ({ id }) => agendaWith(id, {}),
  "meeting-item-add": ({ id, code }) => agendaWith(id, { items: [code] }),
  "meeting-item-drop": ({ id, code }) => agendaWith(id, { remove: code }),
  async "meeting-item-named"({ id }) {
    const code = await itemOption("О какой записи говорим");
    if (code) {
      await agendaWith(id, { items: [code] });
    }
  },
  async "meeting-calendar"() {
    const values = await ask({ title: "Мой календарь", text: "Его встречи появятся здесь, увидишь их только ты. Google: настройки календаря → «Закрытый адрес в формате iCal». Адрес это ключ к календарю: трекер никому его не показывает.", button: "Подключить",
      fields: [{ name: "address", title: "Ссылка iCal", required: true, hint: "https://… или webcal://…" }, { name: "title", title: "Название", value: "Мой календарь" }] });
    if (values) {
      const { events } = await api("meeting_calendar", values);
      toast(`Календарь подключён, встреч: ${events}`);
      changed();
    }
  },
  async "meeting-calendar-read"({ id }) {
    const { error, events } = await api("meeting_calendar", { id: Number(id), read: true });
    toast(error || `Прочитано встреч: ${events}`, { bad: !!error });
    changed();
  },
  async "meeting-calendar-remove"({ id }) {
    if (await askSure("Отключить календарь?", "Его встречи уйдут, кроме тех, где есть заметки, итоги или записи.", "Отключить")) {
      await api("meeting_calendar", { id: Number(id), remove: true });
      changed();
    }
  },
};

export const MEETING_FORMS = {
  "meeting-search"(form) {
    location.hash = `#/meetings?text=${encodeURIComponent(form.elements.text.value.trim())}`;
  },
};
