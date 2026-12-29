// The views of the tracker: list, board, gallery and the parts that every page uses. Every function returns safe HTML.
import { gathered, partsOf } from "tracker/hooks";
import { durationText, html, icon, isoDate, raw, shortDate } from "tracker/base";
import { canEdit, isClosed, label, personName, projectTitle, state, vocabulary } from "tracker/api";
import { localDue } from "tracker/clock";
import { repeatText } from "tracker/repeat";
import { kindMark, statePill } from "tracker/kinds_look";

export const PRIORITY_LABEL = { blocker: "Блокер", high: "Важно", normal: "Обычно", low: "Потом" };

export const SUBTYPE_LABEL = { "": "обычная", milestone: "веха", approval: "согласование", art: "графика" };

export const HEALTH_LABEL = { good: "всё по плану", risk: "есть риск", bad: "плохо", paused: "на паузе", finished: "закончен" };

export const FIELD_LABEL = {
  title: "заголовок", body: "описание", status: "статус", priority: "приоритет", assignee: "кому", project: "проект", section: "раздел", type: "тип",
  subtype: "вид", parent: "главная запись", start_date: "начало", due_date: "срок", repeat_rule: "повтор", found_in: "найдено в версии",
  fixed_in: "исправлено в версии", target: "сделать к версии", place: "место", steps: "как повторить", expected: "должно быть", actual: "происходит",
  device: "устройство", reference: "референс", link: "ссылка", verdict: "оценка", prototype: "прототип", production: "продакшен",
  proof: "доказательство", cover: "обложка", tags: "метки", also_in: "ещё в проектах", blocked_by: "ждёт", followers: "следят", brief: "бриф",
  custom: "свои поля", created: "создано", trashed: "корзина", duplicate_of: "дубликат", claimed_by: "делает", reopened: "открыта снова", file: "файл",
  estimate: "оценка", due_time: "время срока", access: "кто видит",
};

export const fieldLabel = name => FIELD_LABEL[name] || gathered("fieldLabels")[name] || name;
export const TYPE_PLURAL = { bug: "Баги", change: "Правки", task: "Задачи", idea: "Идеи" };

// A person who is away today has a grey ring around the letter.
const awayMark = id => {
  const today = isoDate(new Date());
  return (state.start?.away || []).some(period => period.person === id && period.start_date <= today && period.end_date >= today) ? "wk-away" : "";
};

export function avatar(id) {
  const name = personName(id);
  const isHer = ["murka", "assistant"].includes(id);
  const hue = isHer ? 265 : [...id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 360, 7);
  return html`<span class="avatar ${awayMark(id)}" style="--hue:${hue}" title="${name}" data-who="${id}">${isHer ? icon("murka", 17)
    : [...name][0].toUpperCase()}</span>`;
}

export function statusPill(status) {
  return html`<span class="status s-${status}">${label(status)}</span>`;
}

export function typeMark(type) {
  return html`<span class="type t-${type}" title="${vocabulary().types[type]}">${icon(type, 16)}</span>`;
}

function marks(item) {
  const today = isoDate(new Date());
  const due = localDue(item);
  const late = due.day && due.day < today && !isClosed(item.status);
  return html`${item.waits_for ? html`<span class="mark wait" title="Ждёт ${item.waits_for.join(", ")}">ждёт ${item.waits_for.join(", ")}</span>` : ""}
    ${item.reopened ? html`<span class="mark again" title="Открывали снова">↻ ${item.reopened}</span>` : ""}
    ${item.subtasks ? html`<span class="mark" title="Подзадачи">☑ ${item.subtasks}</span>` : ""}
    ${item.comments ? html`<span class="mark" title="Комментарии">${icon("comment", 13)} ${item.comments}</span>` : ""}
    ${item.reference ? html`<span class="mark">референс</span>` : ""}
    ${(item.tags || []).map(tag => html`<span class="mark tag" data-tint="${state.start.tag_looks?.[tag] || ""}">#${tag}</span>`)}
    ${item.fixed_in && isClosed(item.status) ? html`<span class="mark" title="Исправлено в версии">✓ ${item.fixed_in}</span>` : ""}
    ${item.target && !isClosed(item.status) ? html`<span class="mark" title="Сделать к версии">→ ${item.target}</span>` : ""}
    ${partsOf("marks").map(part => part.view(item))}
    ${item.likes ? html`<span class="mark" title="Нравится">${icon("heart", 13)} ${item.likes}</span>` : ""}
    ${item.estimate ? html`<span class="mark" title="Оценка${item.spent ? ` и сколько уже ушло` : ""}">${item.spent ? `${durationText(item.spent)} / ` : ""}${durationText(item.estimate)}</span>` : ""}
    ${item.repeat_rule ? html`<span class="mark" title="${repeatText(item.repeat_rule)}">${icon("repeat", 13)}</span>` : ""}
    ${item.due_date ? html`<span class="mark ${late ? "late" : ""}" title="Срок">${shortDate(due.day)}${due.time ? ` ${due.time}` : ""}</span>` : ""}`;
}

export function row(item, { project = true, pick = true, lead = "", depth = 0 } = {}) {
  return html`<div class="row p-${item.priority} ${depth ? "wk-nested" : ""} ${item.unopened && item.assignee === state.start.me.person ? "wk-new" : ""}" ${depth ? raw(`style="--depth:${depth}"`) : ""} data-code="${item.code}" data-drag="${item.code}">${lead}
    ${pick && canEdit() ? html`<input type="checkbox" class="pick" data-pick="${item.code}" ${state.selected.has(item.code) ? raw("checked") : ""}
      aria-label="Выбрать ${item.code}">` : ""}
    <a class="rowlink" href="#/item/${item.code}">
      ${kindMark(item)}<span class="code">${item.code}</span><span class="rowtitle">${item.title}</span>
      <span class="marks">${item.priority === "blocker" || item.priority === "high" ? html`<span class="mark pr-${item.priority}">
        ${PRIORITY_LABEL[item.priority]}</span>` : ""}${marks(item)}
        ${project && item.project ? html`<span class="mark project">${projectTitle(item.project)}</span>` : ""}</span>
      ${statePill(item)}${item.assignee ? avatar(item.assignee) : html`<span class="avatar none" title="Никому не назначено"></span>`}
    </a></div>`;
}

// What a tile shows is chosen for the project; without a choice everything that is filled in.
export const TILE_FIELDS = { cover: "обложка", assignee: "исполнитель", marks: "значки: срок, метки, слова", project: "проект" };
const isShown = (fields, name) => !fields || fields.includes(name);

export function tile(item, { project = true, fields = null } = {}) {
  return html`<a class="tile p-${item.priority}" href="#/item/${item.code}" data-code="${item.code}" data-drag="${item.code}">
    ${item.cover && isShown(fields, "cover") ? html`<img class="cover" data-file="${item.cover}" alt="">` : ""}
    <span class="tilehead">${kindMark(item)}<span class="code">${item.code}</span><span class="grow"></span>
      ${item.assignee && isShown(fields, "assignee") ? avatar(item.assignee) : ""}</span>
    <span class="tiletitle">${item.title}</span>
    <span class="marks">${item.priority === "blocker" || item.priority === "high" ? html`<span class="mark pr-${item.priority}">
      ${PRIORITY_LABEL[item.priority]}</span>` : ""}${isShown(fields, "marks") ? marks(item) : ""}
      ${(fields || []).filter(name => name.startsWith("own.") && ![undefined, "", null].includes(item.custom?.[name.slice(4)])).map(name => html`<span class="mark" title="${name.slice(4)}">${name.slice(4)}: ${[item.custom[name.slice(4)]].flat().join(", ")}</span>`)}
      ${project && item.project && isShown(fields, "project") ? html`<span class="mark project">${projectTitle(item.project)}</span>` : ""}</span></a>`;
}

export function galleryView(items) {
  if (!items.length) {
    return empty("Здесь пусто", "Идеи и референсы из чата «Идеи» появляются здесь сами.");
  }
  return html`<div class="gallery">${items.map(item => html`<a class="picture" href="#/item/${item.code}" data-code="${item.code}">
    ${item.cover ? html`<img data-file="${item.cover}" alt="">` : html`<span class="nopicture">${icon(item.type, 34)}</span>`}
    <span class="picturetitle"><span class="code">${item.code}</span> ${item.title}</span>
    <span class="marks">${statePill(item)}${item.reference ? html`<span class="mark">референс</span>` : ""}
    ${item.verdict ? html`<span class="mark" title="${item.verdict}">оценка есть</span>` : ""}</span></a>`)}</div>`;
}

export function empty(title, text) {
  return html`<div class="empty"><h2>${title}</h2><p>${text}</p></div>`;
}

// ---------------------------------------------------------------- special pages
export function block(title, items, hint) {
  return items.length ? html`<section class="group"><h3>${title} <span class="count">${items.length}</span></h3>
    ${hint ? html`<p class="muted">${hint}</p>` : ""}${items.map(item => row(item, { pick: false }))}</section>` : "";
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
    ${partsOf("help").map(part => part.view())}
    <section class="panelbox"><h3>Клавиши</h3><p><kbd>N</kbd> новая запись, <kbd>/</kbd> поиск, <kbd>Esc</kbd> закрыть.</p></section>
    <section class="panelbox"><h3>Для агентов</h3><p><code>node Tools/Tracker/tr.mjs</code> печатает короткую инструкцию. Правила: <code>StudioDocs/Skills/studio-tracker/SKILL.md</code>.</p></section></div>`;
}
