// The views of the tracker: list, board, calendar, timeline, gallery, overview and the special pages. Every function returns safe HTML.
import { accessLine, connectionsBlock } from "tracker/team";
import { slidesButton } from "tracker/slides";
import { addDays, ago, durationText, fromIso, fullTime, html, icon, isoDate, markdown, plural, raw, shortDate } from "tracker/base";
import { gameView } from "tracker/games";
import { canEdit, isClosed, isOwner, label, personName, projectTitle, state, statusesOf, vocabulary } from "tracker/api";

export const PRIORITY_LABEL = { blocker: "Блокер", high: "Важно", normal: "Обычно", low: "Потом" };
export const SUBTYPE_LABEL = { "": "обычная", milestone: "веха", approval: "согласование", art: "графика" };
export const REPEAT_LABEL = { "": "не повторять", daily: "каждый день", weekdays: "по рабочим дням", weekly: "каждую неделю", monthly: "каждый месяц", yearly: "каждый год" };
export const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

export function repeatText(rule) {
  const every = rule.match(/^every (\d+) (\w+)$/);
  const week = rule.match(/^week (.+)$/);
  const units = { days: ["день", "дня", "дней"], weeks: ["неделю", "недели", "недель"], months: ["месяц", "месяца", "месяцев"] };
  return every ? `раз в ${plural(Number(every[1]), ...units[every[2]])}` : week ? `по дням: ${week[1].split(",").map(day => WEEKDAYS[day - 1]).join(", ")}` : REPEAT_LABEL[rule];
}

export const HEALTH_LABEL = { good: "всё по плану", risk: "есть риск", bad: "плохо", paused: "на паузе", finished: "закончен" };
export const VERSION_LABEL = { known: "упомянута", in_work: "в работе", released: "вышла", cancelled: "отменена" };
export const FIELD_LABEL = {
  title: "заголовок", body: "описание", status: "статус", priority: "приоритет", assignee: "кому", project: "проект", section: "раздел", type: "тип",
  subtype: "вид", parent: "главная запись", start_date: "начало", due_date: "срок", repeat_rule: "повтор", found_in: "найдено в версии",
  fixed_in: "исправлено в версии", target: "сделать к версии", place: "место", steps: "как повторить", expected: "должно быть", actual: "происходит",
  device: "устройство", reference: "референс", link: "ссылка", verdict: "оценка", prototype: "прототип", production: "продакшен",
  proof: "доказательство", cover: "обложка", tags: "метки", also_in: "ещё в проектах", blocked_by: "ждёт", followers: "следят", brief: "бриф",
  custom: "свои поля", created: "создано", trashed: "корзина", duplicate_of: "дубликат", claimed_by: "делает", reopened: "открыта снова", file: "файл",
  estimate: "оценка", due_time: "время срока", access: "кто видит",
};
export const TYPE_PLURAL = { bug: "Баги", change: "Правки", task: "Задачи", idea: "Идеи" };
const GROUPS = { status: "по статусу", section: "по разделам", priority: "по приоритету", assignee: "по людям", type: "по типу", project: "по проектам",
  version: "по версии" };

export function avatar(id) {
  const name = personName(id);
  const hue = [...id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 360, 7);
  return html`<span class="avatar" style="--hue:${hue}" title="${name}">${[...name][0].toUpperCase()}</span>`;
}

export function statusPill(status) {
  return html`<span class="status s-${status}">${label(status)}</span>`;
}

export function typeMark(type) {
  return html`<span class="type t-${type}" title="${vocabulary().types[type]}">${icon(type, 16)}</span>`;
}

function marks(item) {
  const today = isoDate(new Date());
  const late = item.due_date && item.due_date < today && !isClosed(item.status);
  return html`${item.waits_for ? html`<span class="mark wait" title="Ждёт ${item.waits_for.join(", ")}">ждёт ${item.waits_for.join(", ")}</span>` : ""}
    ${item.reopened ? html`<span class="mark again" title="Открывали снова">↻ ${item.reopened}</span>` : ""}
    ${item.subtasks ? html`<span class="mark" title="Подзадачи">☑ ${item.subtasks}</span>` : ""}
    ${item.comments ? html`<span class="mark" title="Комментарии">${icon("comment", 13)} ${item.comments}</span>` : ""}
    ${item.reference ? html`<span class="mark">референс</span>` : ""}
    ${(item.tags || []).map(tag => html`<span class="mark tag">#${tag}</span>`)}
    ${item.fixed_in && isClosed(item.status) ? html`<span class="mark" title="Исправлено в версии">✓ ${item.fixed_in}</span>` : ""}
    ${item.target && !isClosed(item.status) ? html`<span class="mark" title="Сделать к версии">→ ${item.target}</span>` : ""}
    ${item.likes ? html`<span class="mark" title="Нравится">${icon("heart", 13)} ${item.likes}</span>` : ""}
    ${item.estimate ? html`<span class="mark" title="Оценка${item.spent ? ` и сколько уже ушло` : ""}">${item.spent ? `${durationText(item.spent)} / ` : ""}${durationText(item.estimate)}</span>` : ""}
    ${item.repeat_rule ? html`<span class="mark" title="${repeatText(item.repeat_rule)}">${icon("repeat", 13)}</span>` : ""}
    ${item.due_date ? html`<span class="mark ${late ? "late" : ""}" title="Срок">${shortDate(item.due_date)}${item.due_time ? ` ${item.due_time}` : ""}</span>` : ""}`;
}

export function row(item, { project = true, pick = true } = {}) {
  return html`<div class="row p-${item.priority}" data-code="${item.code}" data-drag="${item.code}">
    ${pick && canEdit() ? html`<input type="checkbox" class="pick" data-pick="${item.code}" ${state.selected.has(item.code) ? raw("checked") : ""}
      aria-label="Выбрать ${item.code}">` : ""}
    <a class="rowlink" href="#/item/${item.code}">
      ${typeMark(item.type)}<span class="code">${item.code}</span><span class="rowtitle">${item.title}</span>
      <span class="marks">${item.priority === "blocker" || item.priority === "high" ? html`<span class="mark pr-${item.priority}">
        ${PRIORITY_LABEL[item.priority]}</span>` : ""}${marks(item)}
        ${project && item.project ? html`<span class="mark project">${projectTitle(item.project)}</span>` : ""}</span>
      ${statusPill(item.status)}${item.assignee ? avatar(item.assignee) : html`<span class="avatar none" title="Никому не назначено"></span>`}
    </a></div>`;
}

function groupKey(item, by) {
  if (by === "section") {
    return String(item.section || "");
  }
  return by === "version" ? item.target || item.found_in || "" : item[by] || "";
}

function groupsOf(items, by, sections) {
  const statuses = [...new Set([...vocabulary().work_statuses, ...vocabulary().idea_statuses])];
  const order = {
    status: statuses, priority: vocabulary().priorities, type: Object.keys(vocabulary().types),
    section: ["", ...sections.map(section => String(section.id))],
  }[by] || [...new Set(items.map(item => groupKey(item, by)))].sort();
  const names = {
    status: label, priority: key => PRIORITY_LABEL[key], type: key => vocabulary().types[key], assignee: key => key ? personName(key) : "Никому",
    project: key => key ? projectTitle(key) : "Без проекта", version: key => key || "Без версии",
    section: key => key ? sections.find(section => String(section.id) === key)?.title || "Раздел" : "Без раздела",
  }[by];
  return order.map(key => ({ key, title: names(key), items: items.filter(item => groupKey(item, by) === key) }));
}

function quickAdd(group, by) {
  const usable = ["status", "section", "priority", "assignee", "type"].includes(by) && !isClosed(group.key);
  return usable ? html`<form class="quick" data-quick data-field="${by}" data-value="${group.key}">
    <input name="title" placeholder="+ Добавить и Enter" aria-label="Новая запись: ${group.title}" maxlength="300" autocomplete="off"></form>` : "";
}

export function listView(items, { group, sections, project }) {
  const by = GROUPS[group] ? group : "status";
  const groups = groupsOf(items, by, sections).filter(entry => entry.items.length || by === "section");
  if (!groups.length) {
    return empty("Здесь пусто", "Ничего не подходит под фильтр. Новая запись: кнопка «+ Создать».");
  }
  const dropField = by === "version" ? "target" : by;
  return html`<div class="list">${groups.map(entry => html`<section class="group" data-drop-field="${dropField}" data-drop-value="${entry.key}">
    <h3>${entry.title} <span class="count">${entry.items.length}</span></h3>
    ${entry.items.map(item => row(item, { project: !project }))}${quickAdd(entry, by)}</section>`)}</div>`;
}

export function groupOptions(view, chosen) {
  const allowed = view === "board" ? ["status", "section", "priority", "assignee", "version"] : Object.keys(GROUPS);
  return allowed.map(name => html`<option value="${name}" ${name === chosen ? raw("selected") : ""}>${GROUPS[name]}</option>`);
}

export function tile(item, { project = true } = {}) {
  return html`<a class="tile p-${item.priority}" href="#/item/${item.code}" data-code="${item.code}" data-drag="${item.code}">
    ${item.cover ? html`<img class="cover" data-file="${item.cover}" alt="">` : ""}
    <span class="tilehead">${typeMark(item.type)}<span class="code">${item.code}</span><span class="grow"></span>
      ${item.assignee ? avatar(item.assignee) : ""}</span>
    <span class="tiletitle">${item.title}</span>
    <span class="marks">${item.priority === "blocker" || item.priority === "high" ? html`<span class="mark pr-${item.priority}">
      ${PRIORITY_LABEL[item.priority]}</span>` : ""}${marks(item)}
      ${project && item.project ? html`<span class="mark project">${projectTitle(item.project)}</span>` : ""}</span></a>`;
}

export function boardView(items, { group, sections, project, type }) {
  const by = ["status", "section", "priority", "assignee", "version"].includes(group) ? group : "status";
  let columns = groupsOf(items, by, sections);
  if (by === "status") {
    const allowed = type ? statusesOf(type) : items.every(item => item.type === "idea") && items.length
      ? vocabulary().idea_statuses : vocabulary().work_statuses;
    columns = columns.filter(column => column.items.length || (allowed.includes(column.key) && !["duplicate", "triage", "rejected", "parked"].includes(column.key)));
  }
  if (by === "assignee") {
    const present = new Set(columns.map(column => column.key));
    const people = state.start.people.filter(person => person.active && !present.has(person.id));
    columns = [...columns, ...people.map(person => ({ key: person.id, title: person.name, items: [] }))];
  }
  const dropField = by === "version" ? "target" : by;
  return html`<div class="board">${columns.map(column => html`<section class="column" data-drop-field="${dropField}" data-drop-value="${column.key}">
    <h3>${column.title} <span class="count">${column.items.length}</span></h3>
    <div class="tiles">${column.items.slice(0, 200).map(item => tile(item, { project: !project }))}</div>${quickAdd(column, by)}</section>`)}</div>`;
}

const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

export function calendarView(items, month) {
  const first = fromIso(`${month}-01`);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const today = isoDate(new Date());
  const days = Array.from({ length: 42 }, (_, index) => addDays(isoDate(start), index));
  const weeks = days[35].slice(0, 7) === month ? 6 : 5;
  const without = items.filter(item => !item.due_date).length;
  return html`<div class="calendarhead"><button type="button" class="ghost" data-act="month" data-step="-1" aria-label="Прошлый месяц">‹</button>
    <h2>${MONTHS[first.getMonth()]} ${first.getFullYear()}</h2>
    <button type="button" class="ghost" data-act="month" data-step="1" aria-label="Следующий месяц">›</button>
    <button type="button" class="ghost" data-act="month" data-step="0">Сегодня</button>
    <span class="muted">${without ? `Без срока: ${without}` : ""}</span><span class="grow"></span>
    <button type="button" class="ghost" data-act="ics-save" title="Файл для Google Calendar, Outlook и телефона">Файл .ics</button>
    <button type="button" class="ghost" data-act="calendar-link" title="Сроки сами обновляются в твоём календаре">Подписаться</button></div>
    <div class="calendar">${["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map(name => html`<b class="weekday">${name}</b>`)}
    ${days.slice(0, weeks * 7).map(day => html`<div class="day ${day.slice(0, 7) === month ? "" : "other"} ${day === today ? "today" : ""}"
      data-drop-field="due_date" data-drop-value="${day}"><button type="button" class="daynumber" data-act="new" data-due="${day}"
      title="Новая запись на ${shortDate(day)}">${Number(day.slice(8))}</button>
      ${items.filter(item => item.due_date === day).map(item => html`<a class="chip t-${item.type} ${isClosed(item.status) ? "closed" : ""}"
        href="#/item/${item.code}" data-drag="${item.code}" title="${item.title}">${item.title}</a>`)}</div>`)}</div>`;
}

export function galleryView(items) {
  if (!items.length) {
    return empty("Здесь пусто", "Идеи и референсы из чата «Идеи» появляются здесь сами.");
  }
  return html`<div class="gallery">${items.map(item => html`<a class="picture" href="#/item/${item.code}" data-code="${item.code}">
    ${item.cover ? html`<img data-file="${item.cover}" alt="">` : html`<span class="nopicture">${icon(item.type, 34)}</span>`}
    <span class="picturetitle"><span class="code">${item.code}</span> ${item.title}</span>
    <span class="marks">${statusPill(item.status)}${item.reference ? html`<span class="mark">референс</span>` : ""}
    ${item.verdict ? html`<span class="mark" title="${item.verdict}">оценка есть</span>` : ""}</span></a>`)}</div>`;
}

export function empty(title, text) {
  return html`<div class="empty"><h2>${title}</h2><p>${text}</p></div>`;
}

// ---------------------------------------------------------------- project overview

export function overviewView(data) {
  const { project, versions, counts, updates, soon, sections } = data;
  const open = type => counts.filter(entry => entry.type === type && !isClosed(entry.status)).reduce((sum, entry) => sum + entry.total, 0);
  const done = counts.filter(entry => ["done", "production"].includes(entry.status)).reduce((sum, entry) => sum + entry.total, 0);
  const most = Math.max(1, ...data.per_day.map(day => day.created));
  return html`<div class="overview">
    <div class="numbers">${Object.entries(TYPE_PLURAL).map(([type, name]) => html`<a class="number" href="#/project/${encodeURIComponent(project.key)}/list?type=${type}">
      <b>${open(type)}</b><span>${name} открыты</span></a>`)}
      <div class="number"><b>${done}</b><span>Сделано всего</span></div>
      <div class="number"><b>${data.days_to_close ?? "–"}</b><span>Дней до закрытия в среднем</span></div>
      <div class="number"><b>${data.reopened}</b><span>Открывали снова</span></div></div>
    ${canEdit() ? gameView(data.facts || [], data.facts_problem) : ""}
    <section class="panelbox"><h3>О проекте</h3>
      ${project.description ? html`<div class="text">${markdown(project.description)}</div>` : html`<p class="muted">Описания пока нет.</p>`}
      <p class="muted">Версия сейчас: <b>${data.current_version}</b>${project.owner ? html` · ведёт ${personName(project.owner)}` : ""}
      ${project.folders.length ? html` · ${project.folders.join(", ")}` : ""}</p>${accessLine(project)}
      ${canEdit() ? html`<button type="button" class="ghost" data-act="project-edit">Изменить проект</button>
      <button type="button" class="ghost danger" data-act="project-trash">Удалить проект</button>` : ""}</section>
    <section class="panelbox"><h3>Как дела</h3>
      ${updates.map(update => html`<article class="update h-${update.health}"><b>${HEALTH_LABEL[update.health]}</b>
        <span class="muted">${update.author}, ${ago(update.created)}</span><div class="text">${markdown(update.text)}</div></article>`)}
      ${updates.length ? "" : html`<p class="muted">Ещё никто не писал.</p>`}
      ${canEdit() ? html`<form data-form="project-update" class="stack"><select name="health" aria-label="Состояние">
        ${Object.entries(HEALTH_LABEL).map(([key, name]) => html`<option value="${key}">${name}</option>`)}</select>
        <textarea name="text" rows="3" required placeholder="Что сделано, что мешает, что дальше"></textarea><div class="actions"><button class="primary">Написать</button>
        <button type="button" class="ghost" data-act="status-draft">Заполнить из записей</button></div></form>` : ""}
      ${updates.length > 2 ? html`<button type="button" class="ghost small" data-act="status-all">Вся история</button>` : ""}</section>
    <section class="panelbox notpaper"><h3>Формы и файлы</h3><div class="actions"><a class="ghost" href="#/forms?project=${encodeURIComponent(project.key)}">${icon("form", 16)} Формы</a>
      <a class="ghost" href="#/files?project=${encodeURIComponent(project.key)}">${icon("files", 16)} Все файлы проекта</a>
      <a class="ghost" href="#/messages?project=${encodeURIComponent(project.key)}">${icon("comment", 16)} Сообщения</a>${slidesButton}
      ${canEdit() ? html`<button type="button" class="ghost" data-act="setup-copy">Взять настройки другого проекта</button>` : ""}</div></section>
    <section class="panelbox"><h3>Версии</h3><table class="table"><thead><tr><th>Версия</th><th>Состояние</th><th>Исправлено</th><th>Найдено багов</th>
      <th>Осталось</th></tr></thead><tbody>${versions.map(version => html`<tr><td><a href="#/project/${encodeURIComponent(project.key)}/list?version=${encodeURIComponent(version.name)}&status=all">
      ${version.name}</a></td><td>${canEdit() ? html`<select data-version="${version.name}" aria-label="Состояние версии ${version.name}">
      ${vocabulary().version_statuses.map(status => html`<option value="${status}" ${status === version.status ? raw("selected") : ""}>${VERSION_LABEL[status]}</option>`)}
      </select>` : VERSION_LABEL[version.status]}</td><td>${version.fixed}</td><td>${version.found}</td><td>${version.left_open}</td></tr>`)}</tbody></table>
      ${canEdit() ? html`<form data-form="version" class="inline"><input name="name" required placeholder="1.0.8 или 2026-12-31" aria-label="Новая версия">
      <button class="ghost">Добавить версию</button></form>` : ""}</section>
    <section class="panelbox"><h3>Ближайшие сроки</h3>${soon.length ? soon.map(item => html`<a class="soon" href="#/item/${item.code}">
      <b class="${item.due_date < isoDate(new Date()) ? "late" : ""}">${shortDate(item.due_date)}</b> ${item.title}</a>`) : html`<p class="muted">Сроков нет.</p>`}</section>
    <section class="panelbox"><h3>Новые записи за 30 дней</h3>${data.per_day.length ? html`<div class="bars">${data.per_day.map(day => html`<i
      style="height:${Math.round(day.created / most * 100)}%" title="${shortDate(day.day)}: заведено ${day.created}, из них закрыто ${day.closed}"></i>`)}</div>`
      : html`<p class="muted">За 30 дней ничего не заводили.</p>`}</section>
    <section class="panelbox notpaper"><h3>Разделы</h3>${sections.map(section => html`<form data-form="section" data-id="${section.id}" class="inline">
      <input name="title" value="${section.title}" required aria-label="Название раздела"><button class="ghost">Сохранить</button>
      <button type="button" class="ghost" data-act="section-remove" data-id="${section.id}">Удалить</button></form>`)}
      ${canEdit() ? html`<form data-form="section" class="inline"><input name="title" required placeholder="Новый раздел" aria-label="Новый раздел">
      <button class="ghost">Добавить раздел</button></form>` : ""}</section>
    </div>`;
}

// ---------------------------------------------------------------- special pages

function block(title, items, hint) {
  return items.length ? html`<section class="group"><h3>${title} <span class="count">${items.length}</span></h3>
    ${hint ? html`<p class="muted">${hint}</p>` : ""}${items.map(item => row(item, { pick: false }))}</section>` : "";
}

export function myView({ todo, check, answer, blockers, sections }) {
  const ready = todo.filter(item => !item.waits_for);
  const mine = title => {
    const items = ready.filter(item => item.my_place === title);
    return html`<section class="group" data-drop-field="my_place" data-drop-value="${title}"><h3>${title} <span class="count">${items.length || ""}</span></h3>
      ${items.map(item => row(item, { pick: false }))}</section>`;
  };
  const waiting = todo.filter(item => item.waits_for);
  const nothing = !todo.length && !check.length && !answer.length && !blockers.length;
  return html`${nothing ? empty("Дел нет", "Тебе ничего не назначено. Свободные записи: «Все записи», фильтр «Никому».") : ""}
    <div class="list">${ready.length ? html`${sections.map(mine)}<p><button type="button" class="ghost small" data-act="my-sections">Мои разделы…</button></p>` : ""}${block("Проверить", check, "Посмотри и нажми «Готово» или «Не исправлено».")}
    ${block("Ждут твоего ответа", answer)}${block("Ждут других", waiting)}${block("Блокеры студии", blockers)}</div>`;
}

const NOTICE_KINDS = [["", "Всё"], ["assigned", "Назначили"], ["mention,comment,message", "Написали"], ["due", "Сроки"], ["check", "Проверить"], ["status,free", "Изменилось"], ["blocker", "Блокеры"]];

export function inboxView(notices, chosen = "") {
  const chips = html`<div class="filters flat">${NOTICE_KINDS.map(([kind, title]) => html`<a class="chipbutton ${kind === chosen ? "on" : ""}" href="#/inbox${kind ? `?kind=${kind}` : ""}">${title}</a>`)}</div>`;
  if (!notices.length) {
    return html`${chips}${empty(chosen ? "Такого нет" : "Входящих нет", "Сюда приходит то, что касается тебя: назначили, позвали через @, ответили, закрыли, подошёл срок.")}`;
  }
  return html`${chips}<div class="list"><p><button type="button" class="ghost" data-act="seen-all">Отметить всё прочитанным</button></p>
    ${notices.map(notice => html`<a class="notice ${notice.seen ? "seen" : ""}" href="${notice.kind === "message" ? `#/message?id=${notice.item.slice(2)}` : `#/item/${notice.item}`}"
    data-notice="${notice.id}"><span class="code">${notice.kind === "message" ? icon("comment") : notice.item}</span><span class="noticetext">${notice.text}</span><span class="muted">${notice.author}, ${ago(notice.created)}</span></a>`)}</div>`;
}

export function triageView(items) {
  if (!items.length) {
    return empty("Разбирать нечего", "Сюда попадает из чатов то, в чём Мурка не уверена: проект, тип или нужно ли это вообще.");
  }
  return html`<div class="list">${items.map(item => html`<div class="triage">${row(item, { pick: false })}<p class="muted">${item.body || ""}</p>
    ${canEdit() ? html`<div class="actions"><button type="button" class="primary" data-act="triage-take" data-code="${item.code}">Это запись, взять в план</button>
    <a class="ghost" href="#/item/${item.code}">Поправить</a>
    <button type="button" class="ghost" data-act="triage-drop" data-code="${item.code}">Не нужно</button></div>` : ""}</div>`)}</div>`;
}

const CODEX_LABEL = { queued: "ждёт очереди", drawing: "рисует сейчас", ready: "нарисовано, проверь", failed: "не вышло, смотри комментарий",
  stopped: "три попытки не вышли" };

export function codexView(items) {
  if (!items.length) {
    return empty("Графики в очереди нет", "Открой задачу, выбери вид «графика», заполни бриф и нажми «Отправить в Codex».");
  }
  const groups = ["ready", "failed", "stopped", "drawing", "queued"].map(key => [key, items.filter(item => item.custom.codex === key && !isClosed(item.status))]);
  return html`<div class="list">${groups.map(([key, group]) => block(CODEX_LABEL[key], group))}
    ${block("Принято", items.filter(item => isClosed(item.status)))}</div>`;
}

export function reportView({ days, done, reopened, left, late }, project) {
  const projects = [...new Set(left.map(entry => entry.project))].sort();
  const count = (key, test) => left.filter(entry => entry.project === key && test(entry)).reduce((sum, entry) => sum + entry.total, 0);
  return html`<div class="overview"><div class="numbers">
    <div class="number"><b>${done.length}</b><span>Сделано за ${plural(days, "день", "дня", "дней")}</span></div>
    <div class="number"><b>${left.reduce((sum, entry) => sum + entry.total, 0)}</b><span>Осталось открыто</span></div>
    <div class="number"><b>${reopened.length}</b><span>Вернулись после закрытия</span></div>
    <div class="number"><b>${late.length}</b><span>Просрочено</span></div></div>
    <p>${[7, 14, 30, 90].map(option => html`<a class="chipbutton ${option === days ? "on" : ""}" href="#/report?days=${option}${project ? `&project=${encodeURIComponent(project)}` : ""}">
      ${plural(option, "день", "дня", "дней")}</a>`)} ${slidesButton}</p>
    <section class="panelbox"><h3>Осталось по проектам</h3><table class="table"><thead><tr><th>Проект</th><th>Блокеры</th><th>Баги</th><th>Правки</th><th>Задачи</th>
      </tr></thead><tbody>${projects.map(key => html`<tr><td><a href="#/project/${encodeURIComponent(key)}/list">${projectTitle(key) || "Без проекта"}</a></td>
      <td>${count(key, entry => entry.priority === "blocker")}</td><td>${count(key, entry => entry.type === "bug")}</td>
      <td>${count(key, entry => entry.type === "change")}</td><td>${count(key, entry => entry.type === "task")}</td></tr>`)}</tbody></table></section>
    ${late.length ? html`<section class="panelbox"><h3>Просрочено</h3>${late.map(item => html`<a class="soon" href="#/item/${item.code}">
      <b class="late">${shortDate(item.due_date)}</b> ${item.title} <span class="muted">${item.assignee ? personName(item.assignee) : "никому"}</span></a>`)}</section>` : ""}
    <section class="panelbox"><h3>Сделано</h3>${done.map(item => html`<a class="soon" href="#/item/${item.code}"><span class="code">${item.code}</span> ${item.title}
      <span class="muted">${projectTitle(item.project)}${item.fixed_in ? `, ${item.fixed_in}` : ""}</span></a>`)}
      ${done.length ? "" : html`<p class="muted">Ничего не закрыто.</p>`}</section></div>`;
}

export function trashView(items, projects) {
  if (!items.length && !projects.length) {
    return empty("Корзина пуста", "Удалённое лежит здесь, пока владелец не удалит его навсегда.");
  }
  return html`<div class="list">${projects.map(project => html`<div class="trashline"><b>Проект ${project.title}</b>
    <button type="button" class="ghost" data-act="project-restore" data-key="${project.key}">Вернуть с записями</button></div>`)}
    ${items.map(item => html`<div class="trashline"><span class="code">${item.code}</span><span class="rowtitle">${item.title}</span>
    <span class="muted">удалил ${item.trashed_by}, ${ago(item.trashed)}</span>
    ${canEdit() ? html`<button type="button" class="ghost" data-act="restore" data-code="${item.code}">Вернуть</button>` : ""}
    ${isOwner() ? html`<button type="button" class="ghost danger" data-act="purge" data-code="${item.code}">Удалить навсегда</button>` : ""}</div>`)}</div>`;
}

export function rulesView(rules, templates) {
  return html`<div class="overview"><section class="panelbox"><h3>Правила</h3>
    <p class="muted">Когда что-то случилось и запись подходит, трекер делает действие сам. Каждое действие видно в истории записи.</p>
    ${rules.map(rule => html`<div class="trashline"><b>${rule.title}</b><span class="muted">${rule.project ? projectTitle(rule.project) : "все проекты"} ·
      ${ruleText(rule)}</span>${canEdit() ? html`<button type="button" class="ghost" data-act="rule-toggle" data-id="${rule.id}">${rule.enabled ? "Выключить" : "Включить"}</button>
      <button type="button" class="ghost" data-act="rule-remove" data-id="${rule.id}">Удалить</button>` : ""}</div>`)}
    ${rules.length ? "" : html`<p class="muted">Правил пока нет.</p>`}
    ${canEdit() ? html`<button type="button" class="primary" data-act="rule-new">Новое правило</button>` : ""}</section>
    <section class="panelbox"><h3>Шаблоны записей</h3><p class="muted">Шаблон делается из карточки: «Ещё» → «Сделать шаблоном».</p>
    ${templates.map(template => html`<div class="trashline"><b>${template.title}</b><button type="button" class="ghost" data-act="template-use" data-id="${template.id}">
      Создать по шаблону</button>${canEdit() ? html`<button type="button" class="ghost" data-act="template-remove" data-id="${template.id}">Удалить</button>` : ""}</div>`)}
    ${templates.length ? "" : html`<p class="muted">Шаблонов пока нет.</p>`}</section></div>`;
}

export const EVENT_LABEL = { added: "запись создана", status: "сменился статус", assigned: "запись назначили", priority: "сменился приоритет", section: "запись сменила раздел",
  due: "сменился срок", field: "изменилось своё поле", comment: "написали комментарий", file: "добавили файл", unblocked: "всё, чего ждала запись, закрыто", due_soon: "срок завтра",
  overdue: "срок прошёл вчера" };

function ruleText(rule) {
  const value = (name, text) => ({ status: label, priority: key => PRIORITY_LABEL[key], assignee: personName, type: key => vocabulary().types[key] })[name]?.(text) || text;
  const nameOf = name => ({ tag: "метка", text: "есть слово" })[name] || FIELD_LABEL[name] || name;
  const condition = Object.entries(rule.condition).map(([name, text]) => `${nameOf(name)} = ${value(name, text)}`).join(", ");
  const listed = (name, words) => rule.action[name]?.length ? [`${words} ${rule.action[name].join(", ")}`] : [];
  const action = [
    ...Object.entries(rule.action.set || {}).map(([name, text]) => `поставить ${FIELD_LABEL[name] || name} = ${value(name, text)}`),
    ...(rule.action.comment ? [`написать «${rule.action.comment}»`] : []), ...(rule.action.notify ? [`позвать ${rule.action.notify.map(personName).join(", ")}`] : []),
    ...listed("subtasks", "добавить подзадачи:"), ...listed("add_tags", "добавить метки"), ...listed("add_followers", "подписать"), ...listed("add_projects", "показать и в проектах"),
  ].join(", ");
  return `если ${EVENT_LABEL[rule.event]}${condition ? ` и ${condition}` : ""}: ${action}`;
}

export function settingsView(me, people, connections) {
  return html`<div class="overview"><section class="panelbox"><h3>Я</h3><p>${me.name} · ${{ owner: "владелец", member: "участник", tester: "тестировщик" }[me.role]}</p>
    <button type="button" class="ghost" data-act="logout">Выйти на этом устройстве</button>
    <button type="button" class="ghost" data-act="logout-all">Выйти везде</button></section>${connectionsBlock(connections)}
    ${isOwner() ? html`<section class="panelbox"><h3>Люди</h3><p class="muted">Новый человек появляется сам, когда впервые попросит у Мурки код входа.</p>
      <table class="table"><thead><tr><th>Имя</th><th>Роль</th><th>Доступ</th></tr></thead><tbody>${people.map(person => html`<tr><td>${person.name}
      <span class="muted">${person.id}</span></td><td><select data-person-role="${person.id}" aria-label="Роль ${person.name}">
      ${[["owner", "владелец"], ["member", "участник"], ["tester", "тестировщик"]].map(([role, name]) => html`<option value="${role}" ${role === person.role ? raw("selected") : ""}>
      ${name}</option>`)}</select></td><td><label><input type="checkbox" data-person-active="${person.id}" ${person.active ? raw("checked") : ""}> есть</label></td></tr>`)}
      </tbody></table></section>
    <section class="panelbox"><h3>Ключ для агентов</h3><p class="muted">Нужен один на каждый ПК, где работают Claude и Codex. Ключ покажется один раз: сохрани его в файл
      <code>Tools/Tracker/.env</code>. В git он не попадает.</p><form data-form="agent-key" class="inline"><input name="label" required placeholder="Какой это ПК" aria-label="Какой это ПК">
      <button class="ghost">Создать ключ</button></form><div id="agentKey"></div></section>` : ""}</div>`;
}

export function helpView() {
  return html`<div class="overview text">
    <section class="panelbox"><h3>За минуту</h3><ul>
      <li><b>Баг</b>: сломано. <b>Правка</b>: работает, но сделать иначе. <b>Задача</b>: работа. <b>Идея</b>: что попробовать или на что смотреть.</li>
      <li>Нашёл что-то: кнопка «+ Создать». Пока пишешь заголовок, трекер показывает похожие записи.</li>
      <li>Снимок экрана вставляется прямо в карточку: Ctrl+V.</li>
      <li>Сделано, но проверить должен другой: «Проверить». Проверил: «Готово». Снова то же самое: «Открыть снова», новую запись заводить не нужно.</li>
      <li>Удалённое лежит в корзине, его можно вернуть. Любое изменение поля можно отменить в истории карточки.</li></ul></section>
    <section class="panelbox"><h3>Приоритеты</h3><ul><li><b>Блокер</b>: играть или выпускать нельзя. Владелец узнаёт сразу.</li><li><b>Важно</b>: в ближайшую версию.</li>
      <li><b>Обычно</b>: по очереди.</li><li><b>Потом</b>: когда будет время.</li></ul></section>
    <section class="panelbox"><h3>Планы и люди</h3><ul><li><b>Таблица</b>: нажми на клетку, чтобы изменить. Под числами стоит сумма, столбцы выбираются.</li>
      <li><b>Сроки</b>: тяни полосу или её край мышью, на телефоне подержи палец и веди. Кто ждёт эту запись, сдвинется сам.</li><li><b>Загрузка</b>: часы людей по неделям. Нужна оценка в карточке.</li>
      <li><b>Цели</b>: к какому числу идём. <b>Портфель</b>: несколько проектов рядом.</li><li><b>Графики</b>: у проекта и у всей студии, можно собрать свои.</li></ul></section>
    <section class="panelbox"><h3>Вместе</h3><ul><li>Чужие правки видны сразу. В карточке написано, кто ещё её смотрит.</li>
      <li><b>Сообщения</b>: разговор не про одну запись. Ответ приходит во «Входящие».</li>
      <li><b>Кто видит</b>: ведущий может закрыть проект, во вкладке «Обзор». Закрытого проекта нет ни в поиске, ни в отчёте у тех, кого не выбрали.</li>
      <li><b>Подписаться</b> во вкладке «Календарь»: сроки сами появляются в Google, Apple или Outlook.</li>
      <li>Печать и PDF: значок принтера сверху. Презентация .pptx: в «Обзоре», «Отчёте» и портфеле.</li></ul></section>
    <section class="panelbox"><h3>Чтобы не делать руками</h3><ul><li><b>Правила</b>: случилось одно, трекер сам делает другое.</li>
      <li><b>Форма</b>: страница с вопросами, ответ становится записью.</li><li><b>Шаблон проекта</b>: у проекта «Изменить» → «это шаблон». Новый проект возьмёт из него всё, сроки сдвинутся.</li>
      <li><b>CSV</b>: таблица из Asana или Excel загружается во вкладке «Таблица».</li></ul></section>
    <section class="panelbox"><h3>Что с игрой</h3><p>Вкладка «Обзор» проекта показывает игроков, ошибки, магазин, сборки, настройки, проверки, документы и доски.
      Ошибку оттуда можно завести одной кнопкой.</p></section>
    <section class="panelbox"><h3>Из Telegram</h3><ul><li>Замечания из тем «Прототипы», «Правки» и «Идеи» Мурка заводит сама.</li>
      <li>В чём она не уверена, лежит в «Разобрать».</li><li>Прямо в чате: <code>Мурка, баг RailEmpire: поезд едет сквозь станцию</code>.</li></ul></section>
    <section class="panelbox"><h3>Графика для Codex</h3><p>Задача с видом «графика» и полным брифом уходит в Codex кнопкой. Готовая картинка возвращается в карточку, рядом с референсом.</p></section>
    <section class="panelbox"><h3>Клавиши</h3><p><kbd>N</kbd> новая запись, <kbd>/</kbd> поиск, <kbd>Esc</kbd> закрыть.</p></section>
    <section class="panelbox"><h3>Для агентов</h3><p><code>node Tools/Tracker/tr.mjs</code> печатает короткую инструкцию. Правила: <code>StudioDocs/Skills/studio-tracker/SKILL.md</code>.</p></section></div>`;
}

export { fullTime };
