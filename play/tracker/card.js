// The card of one item: every field, files, subtasks, comments and history. It opens over the list and never loses typed text.
import { ago, durationText, fullTime, html, icon, markdown, parseDuration, plural, raw, shortDate, toast } from "tracker/base";
import { api, attempt, canEdit, fileUrl, isClosed, isOwner, label, loadStart, personName, projectTitle, showPictures, state, statusesOf, upload, vocabulary } from "tracker/api";
import { FIELD_LABEL, PRIORITY_LABEL, REPEAT_LABEL, SUBTYPE_LABEL, WEEKDAYS, avatar, repeatText, statusPill, typeMark } from "tracker/views";
import { numberText } from "tracker/table";
import { askTime } from "tracker/plans";
import { ask, askCheck, askClose, askReopen, openNewItem, option, peopleOptions, projectOptions } from "tracker/dialogs";

const layer = document.getElementById("layer");
const drafts = new Map();
let card = null;
let editing = "";
let sections = [];
let sectionsOf = "";

export const openCode = () => card?.item.code || "";

export function closeCard() {
  keepDraft();
  card = null;
  editing = "";
  layer.innerHTML = "";
  document.body.classList.remove("withcard");
  window.dispatchEvent(new CustomEvent("tracker:card", { detail: "" }));
}

function keepDraft() {
  const box = layer.querySelector("#comment");
  if (card && box) {
    drafts.set(card.item.code, box.value);
  }
}

// Somebody else's change must not wipe what is being typed here.
export function isBusy() {
  const active = document.activeElement;
  return !!editing || (layer.contains(active) && active.matches("input, textarea, select"));
}

export async function openCard(code, { quiet = false } = {}) {
  if (!quiet && openCode() !== code) {
    keepDraft();
    editing = "";
    layer.innerHTML = html`<aside class="card" aria-label="Карточка"><p class="loading">Открываю ${code}…</p></aside>`.text;
    document.body.classList.add("withcard");
  }
  const answer = await attempt(() => api("show", { code }));
  if (!answer) {
    if (!card) {
      closeCard();
      history.length > 1 ? history.back() : location.replace("#/my");
    }
    return;
  }
  card = answer;
  if (answer.item.project && sectionsOf !== answer.item.project) {
    sectionsOf = answer.item.project;
    sections = (await api("project", { key: sectionsOf }).catch(() => ({ sections: [] }))).sections;
  } else if (!answer.item.project) {
    sectionsOf = "";
    sections = [];
  }
  render();
}

function line(title, control, wide = false) {
  return html`<label class="cardfield ${wide ? "wide" : ""}"><span>${title}</span>${control}</label>`;
}

function textInput(name, value, placeholder = "", type = "text") {
  return html`<input type="${type}" data-set="${name}" value="${value || ""}" placeholder="${placeholder}" autocomplete="off">`;
}

function listInput(name, value, placeholder) {
  return html`<input data-set-list="${name}" value="${(value || []).join(", ")}" placeholder="${placeholder}" autocomplete="off">`;
}

function customFields(item) {
  const fields = state.start.projects.find(project => project.key === item.project)?.custom_fields || [];
  return fields.map(field => {
    const value = (item.custom || {})[field.name] ?? "";
    if (field.type === "select") {
      return line(field.name, html`<select data-custom="${field.name}">${[option("", "–", value), ...field.options.map(name => option(name, name, value))]}</select>`);
    }
    if (field.type === "person") {
      return line(field.name, html`<select data-custom="${field.name}">${peopleOptions(value, "–")}</select>`);
    }
    if (field.type === "flag") {
      return line(field.name, html`<input type="checkbox" data-custom="${field.name}" ${value ? raw("checked") : ""}>`);
    }
    if (field.type === "formula") {
      const result = item.formulas?.[field.name];
      return line(field.name, html`<output title="${field.formula}">${result === null || result === undefined ? "–" : numberText(result, "")}</output>`);
    }
    if (field.type === "multi") {
      return html`<div class="cardfield"><span>${field.name}</span><span class="checks">${field.options.map(name => html`<label class="flag"><input type="checkbox" data-custom-multi="${field.name}"
        value="${name}" ${(value || []).includes(name) ? raw("checked") : ""}> ${name}</label>`)}</span></div>`;
    }
    if (field.type === "link" && /^https?:/.test(value)) {
      return line(field.name, html`<span class="linkline"><input data-custom="${field.name}" value="${value}"><a href="${value}" target="_blank" rel="noopener noreferrer">открыть</a></span>`);
    }
    const input = { date: "date", number: "number", money: "number", percent: "number" }[field.type] || "text";
    return line(`${field.name}${{ money: ", $", percent: ", %" }[field.type] || ""}`, html`<input type="${input}" step="any" data-custom="${field.name}" value="${value}">`);
  });
}

function actions(item) {
  const button = (act, text, look = "ghost") => html`<button type="button" class="${look}" data-card="${act}">${text}</button>`;
  if (item.trashed) {
    return canEdit() ? button("restore", "Вернуть из корзины", "primary") : "";
  }
  if (item.status === "duplicate") {
    return canEdit() ? button("unmerge", `Не дубликат ${item.duplicate_of}`) : "";
  }
  if (isClosed(item.status)) {
    return button("reopen", "Открыть снова", "primary");
  }
  if (item.type === "idea") {
    return canEdit() ? html`${button("to-task", "Сделать задачу из идеи", "primary")}${button("close", "Закрыть")}` : "";
  }
  const codex = item.subtype === "art" && !["queued", "drawing"].includes(item.custom?.codex) && canEdit() ? button("codex", "Отправить в Codex", "primary") : "";
  if (item.subtype === "approval") {
    return html`${button("approve", "Принять", "primary")}${button("ask-changes", "Попросить изменить")}${button("decline", "Отклонить", "danger")}`;
  }
  if (item.status === "check") {
    return html`${button("close", "Готово", "primary")}${button("reopen", "Не исправлено", "danger")}`;
  }
  if (item.status === "in_work") {
    return html`${codex}${button("close", "Готово", "primary")}${button("check", "На проверку")}${canEdit() ? button("release", "Отпустить") : ""}`;
  }
  return html`${codex}${canEdit() ? button("take", "Взять в работу", codex ? "ghost" : "primary") : ""}${button("close", "Готово")}`;
}

function brief(item) {
  if (item.subtype !== "art") {
    return "";
  }
  const value = item.brief || {};
  const files = (value.files || []).map(file => `${file.name} ${file.width}x${file.height}`).join("\n");
  const references = (value.references || []).map(reference => `${reference.path || reference.file} : ${reference.role}`).join("\n");
  return html`<section><h3>Бриф для Codex</h3><form data-cardform="brief" class="stack">
    <label class="fieldline"><span>Что нарисовать</span><textarea name="what" rows="2" required>${value.what || ""}</textarea></label>
    <label class="fieldline"><span>На каком экране и где стоит</span><input name="screen" value="${value.screen || ""}" required></label>
    <label class="fieldline"><span>Файлы и размеры, по одному на строке</span><textarea name="files" rows="2" required placeholder="crystal.png 512x512">${files}</textarea></label>
    <label class="fieldline"><span>Референсы: файл и что из него взять</span><textarea name="references" rows="2" required
      placeholder="Prototipes/RailEmpire/img/shop.png : стиль и цвета">${references}</textarea></label>
    <label class="fieldline"><span>Чего не менять</span><input name="keep" value="${value.keep || ""}" required></label>
    <label class="fieldline"><span>Фон</span><select name="transparent">${[option("true", "прозрачный", value.transparent), option("false", "с фоном", value.transparent)]}</select></label>
    ${canEdit() ? html`<button class="ghost">Сохранить бриф</button>` : ""}</form></section>`;
}

function details(item) {
  const bug = item.type === "bug";
  const names = bug ? [["body", "Описание"], ["steps", "Как повторить"], ["expected", "Должно быть"], ["actual", "Происходит"]]
    : item.type === "idea" ? [["body", "Описание"], ["verdict", "Оценка"]] : [["body", "Описание"]];
  if (editing === "text") {
    return html`<section><form data-cardform="text" class="stack">${names.map(([name, title]) => html`<label class="fieldline"><span>${title}</span>
      <textarea name="${name}" rows="${name === "body" ? 6 : 2}">${item[name] || ""}</textarea></label>`)}
      <div class="actions"><button class="primary">Сохранить</button><button type="button" class="ghost" data-card="edit-cancel">Отмена</button></div></form></section>`;
  }
  const filled = names.filter(([name]) => item[name]);
  return html`<section class="text">${filled.map(([name, title]) => html`${filled.length > 1 || name !== "body" ? html`<h3>${title}</h3>` : ""}${markdown(item[name])}`)}
    ${item.source?.link ? html`<p class="muted"><a href="${item.source.link}" target="_blank" rel="noopener noreferrer">Сообщение в Telegram</a></p>` : ""}
    ${/^https?:/.test(item.link || "") ? html`<p><a href="${item.link}" target="_blank" rel="noopener noreferrer">${item.link}</a></p>` : ""}
    <button type="button" class="ghost" data-card="edit-text">${filled.length ? "Изменить текст" : "Добавить описание"}</button></section>`;
}

function filesBlock(files) {
  const isPicture = file => /^image\/(png|jpeg|webp|gif)$/.test(file.type);
  return html`<section><h3>Файлы</h3><div class="files">${files.map(file => html`<figure class="file ${file.role || ""}">
    ${isPicture(file) ? html`<button type="button" class="thumb" data-view="${file.id}" aria-label="Открыть ${file.name}"><img data-file="${file.id}" alt="${file.name}"></button>`
      : html`<button type="button" class="thumb plain" data-download="${file.id}" data-name="${file.name}">${/^video/.test(file.type) ? "▶" : icon("clip", 26)}</button>`}
    <figcaption title="${file.original || file.name}">${file.role === "result" ? "Codex: " : ""}${file.name}</figcaption>
    ${canEdit() ? html`<button type="button" class="remove" data-remove-file="${file.id}" aria-label="Убрать ${file.name}">✕</button>` : ""}</figure>`)}
    <label class="thumb add">${icon("plus", 24)}<span>Файл или Ctrl+V</span><input type="file" multiple hidden id="files"></label></div><div id="progress" class="muted"></div></section>`;
}

function linksBlock({ item, subtasks, blocks, duplicates, similar }) {
  const entry = (other, extra = "") => html`<div class="linkline"><a href="#/item/${other.code}"><span class="code">${other.code}</span> ${other.title}</a>
    ${statusPill(other.status)}${extra}</div>`;
  return html`${html`<section><h3>Подзадачи ${subtasks.length ? html`<span class="count">${subtasks.filter(child => isClosed(child.status)).length}/${subtasks.length}</span>` : ""}</h3>
    ${subtasks.map(child => entry(child, child.assignee ? avatar(child.assignee) : ""))}
    ${canEdit() ? html`<form data-cardform="subtask" class="quick"><input name="title" placeholder="+ Подзадача и Enter" aria-label="Новая подзадача" autocomplete="off"></form>` : ""}</section>`}
    ${item.waits_for ? html`<section><h3>Ждёт</h3>${item.waits_for.map(blocker => entry(blocker))}</section>` : ""}
    ${blocks.length ? html`<section><h3>Её ждут</h3>${blocks.map(waiting => entry(waiting))}</section>` : ""}
    ${duplicates.length ? html`<section><h3>Дубликаты</h3>${duplicates.map(copy => html`${entry(copy)}<div class="text copy">${markdown([copy.body, copy.steps].filter(Boolean).join("\n"))}
      ${copy.comments.map(comment => html`<p><b>${comment.author}</b>: ${comment.text}</p>`)}</div>`)}</section>` : ""}
    ${similar.length ? html`<section class="similar"><h3>Похоже на это</h3>${similar.map(other => entry(other, canEdit() ? html`<button type="button" class="ghost small"
      data-merge="${other.code}">Это одно и то же</button>` : ""))}</section>` : ""}`;
}

// Asana calls it proofing: a remark that stands on its place of a picture.
function pinsOf(fileId) {
  return card.comments.filter(comment => comment.file === fileId);
}

function timeBlock({ item, time }) {
  const running = state.start.timer?.item === item.code;
  const spent = item.spent ? html`<b class="${item.estimate && item.spent > item.estimate ? "late" : ""}">${durationText(item.spent)}</b>` : "ещё не писали";
  return html`<section><h3>Время</h3><p>Ушло: ${spent}${item.estimate ? html` <span class="muted">из ${durationText(item.estimate)}</span>` : ""}</p>
    <div class="actions">${running ? html`<button type="button" class="primary" data-card="time-stop">${icon("clock", 16)} Остановить, идёт с ${fullTime(state.start.timer.started).slice(-5)}</button>`
      : html`<button type="button" class="ghost" data-card="time-start">${icon("clock", 16)} Начать</button>`}<button type="button" class="ghost" data-card="time-add">Вписать время</button></div>
    ${time.length ? html`<details><summary>Записи времени: ${time.length}</summary>${time.map(entry => html`<div class="change">${shortDate(entry.day)} ${personName(entry.person)}:
      ${entry.minutes ? durationText(entry.minutes) : "идёт сейчас"} <span class="muted">${entry.note}</span>${entry.person === state.start.me.person || isOwner()
      ? html` <button type="button" class="ghost small" data-time-remove="${entry.id}">Убрать</button>` : ""}</div>`)}</details>` : ""}</section>`;
}

const repeatOptions = rule => [...Object.keys(REPEAT_LABEL).map(name => option(name, REPEAT_LABEL[name], rule)), ...(rule && !(rule in REPEAT_LABEL) ? [option(rule, repeatText(rule), rule)] : []),
  option("custom", "по-своему…", "")];

async function askRepeat() {
  const values = await ask({ title: "Повторять", fields: [{ name: "count", title: "Раз в", type: "number", value: 2 },
    { name: "unit", title: "", options: [["days", "дней"], ["weeks", "недель"], ["months", "месяцев"]], value: "weeks" },
    { name: "days", title: "Или по дням недели", type: "checks", options: WEEKDAYS.map((name, index) => [String(index + 1), name]) }] });
  return values && (values.days.length ? `week ${values.days.join(",")}` : `every ${Math.round(Number(values.count))} ${values.unit}`);
}

function valueText(change, side) {
  const value = change[side];
  if (value === "" || value === "[]" || value === "{}") {
    return "пусто";
  }
  const readable = { status: label, priority: name => PRIORITY_LABEL[name], assignee: personName, project: projectTitle }[change.field];
  const text = readable ? readable(value) : /^(claimed_at|trashed)$/.test(change.field) ? fullTime(Number(value)) : value;
  return text.length > 90 ? `${text.slice(0, 87)}…` : text;
}

const NOT_REVERTED = ["created", "file", "claimed_by", "claimed_at", "reopened", "trashed", "trashed_by", "trashed_with", "duplicate_of", "status_before", "status", "purged"];

function historyBlock(changes) {
  const shown = changes.filter(change => !["claimed_at", "trashed_by", "trashed_with", "status_before"].includes(change.field));
  return html`<details><summary>История: ${shown.length}</summary>${shown.map(change => html`<div class="change"><span class="muted" title="${fullTime(change.created)}">
    ${ago(change.created)}, ${change.author}</span> ${FIELD_LABEL[change.field] || change.field}: <s>${valueText(change, "old")}</s> → ${valueText(change, "new")}
    ${canEdit() && !NOT_REVERTED.includes(change.field) ? html`<button type="button" class="ghost small" data-revert="${change.id}">Вернуть как было</button>` : ""}</div>`)}</details>`;
}

function render() {
  const { item } = card;
  const previous = layer.querySelector(".cardbody");
  const scroll = previous ? previous.scrollTop : 0;
  const openDetails = [...layer.querySelectorAll("details")].map(element => element.open);
  const versions = item.type === "idea" ? "" : html`${item.type === "bug" ? line("Найдено в версии", textInput("found_in", item.found_in, "1.0.7")) : ""}
    ${line("Сделать к версии", textInput("target", item.target, "1.0.8"))}${line("Исправлено в версии", textInput("fixed_in", item.fixed_in))}`;
  layer.innerHTML = html`<div class="shade" data-card="hide"></div><aside class="card" aria-label="Карточка ${item.code}">
    <header class="cardhead">${typeMark(item.type)}<b class="code">${item.code}</b>
      <select data-set="status" aria-label="Статус" class="statusselect s-${item.status}" ${item.trashed || item.status === "duplicate" ? raw("disabled") : ""}>
        ${statusesOf(item.type).filter(name => name !== "duplicate" || item.status === "duplicate").map(name => option(name, label(name), item.status))}</select>
      ${item.claimed_by && item.status === "in_work" ? html`<span class="muted claimed">делает ${item.claimed_by}</span>` : ""}<span class="grow"></span>
      <button type="button" class="ghost ${(item.liked_by || []).includes(state.start.me.person) ? "liked" : ""}" data-like="${item.code}" title="${(item.liked_by || []).map(personName).join(", ") || "Нравится"}"
        aria-label="Нравится">${icon("heart")}${item.liked_by?.length || ""}</button>
      <button type="button" class="ghost icon notphone" data-card="print" title="Напечатать или сохранить в PDF" aria-label="Печать">${icon("print")}</button>
      <button type="button" class="ghost icon" data-card="copy" title="Скопировать ссылку" aria-label="Скопировать ссылку">${icon("link")}</button>
      <button type="button" class="ghost icon" data-card="hide" aria-label="Закрыть">${icon("close")}</button></header>
    <p id="lookers" class="lookers" role="status" hidden></p><div class="cardbody">
      ${item.trashed ? html`<p class="warning">В корзине с ${fullTime(item.trashed)}.</p>` : ""}
      ${item.duplicate_of ? html`<p class="warning">Дубликат <a href="#/item/${item.duplicate_of}">${item.duplicate_of}</a>.</p>` : ""}
      ${item.parent ? html`<p class="muted">Подзадача <a href="#/item/${item.parent}">${item.parent}</a></p>` : ""}
      <textarea class="cardtitle" data-set="title" rows="1" maxlength="300" aria-label="Заголовок">${item.title}</textarea>
      <div class="actions">${actions(item)}</div>
      <div class="cardfields">
        ${line("Кому", html`<select data-set="assignee">${peopleOptions(item.assignee)}</select>`)}
        ${line("Приоритет", html`<select data-set="priority">${vocabulary().priorities.map(name => option(name, PRIORITY_LABEL[name], item.priority))}</select>`)}
        ${line("Проект", html`<select data-set="project">${projectOptions(item.project)}</select>`)}
        ${line("Срок", textInput("due_date", item.due_date, "", "date"))}
        ${line("Сколько займёт", html`<input data-set-time="estimate" value="${durationText(item.estimate)}" placeholder="1.5 ч" autocomplete="off">`)}${versions}
        ${item.type === "bug" ? html`${line("Где", textInput("place", item.place, "экран, уровень"))}${line("Устройство", textInput("device", item.device, "Pixel 7, Chrome"))}` : ""}
        ${item.type === "idea" ? html`${line("Прототип", textInput("prototype", item.prototype, "имя папки"))}${line("Ссылка", textInput("link", item.link, "https://"))}` : ""}
        ${customFields(item)}
      </div>
      <details><summary>Ещё поля</summary><div class="cardfields">
        ${sections.length ? line("Раздел", html`<select data-set-number="section">${[option("", "Без раздела", item.section), ...sections.map(section =>
          option(section.id, section.title, item.section))]}</select>`) : ""}
        ${line("Тип", html`<select data-set="type">${Object.entries(vocabulary().types).map(([type, name]) => option(type, name, item.type))}</select>`)}
        ${item.type === "task" ? line("Вид", html`<select data-set="subtype">${vocabulary().subtypes.map(name => option(name, SUBTYPE_LABEL[name], item.subtype))}</select>`) : ""}
        ${line("Начало", textInput("start_date", item.start_date, "", "date"))}
        ${line("Повтор", html`<select data-repeat>${repeatOptions(item.repeat_rule || "")}</select>`)}
        ${line("Время срока", textInput("due_time", item.due_time, "", "time"))}
        ${line("Метки", listInput("tags", item.tags, "релиз, звук"))}${line("Ждёт записи", listInput("blocked_by", item.blocked_by, "B-12, T-3"))}
        ${line("Ещё в проектах", listInput("also_in", item.also_in, "DigDrop"))}${line("Следят", listInput("followers", item.followers, "alena, me"))}
        ${line("Главная запись", textInput("parent", item.parent, "T-3"))}${line("Доказательство", textInput("proof", item.proof))}
        ${item.type === "idea" ? line("Референс", html`<input type="checkbox" data-set-flag="reference" ${item.reference ? raw("checked") : ""}>`) : ""}</div></details>
      ${details(item)}${brief(item)}${filesBlock(card.files)}${linksBlock(card)}${item.type === "idea" ? "" : timeBlock(card)}
      <section><h3>Комментарии</h3>${card.comments.map(comment => html`<article class="comment">${avatar(comment.author.split("@")[0].split("/")[0])}
        <div><b>${comment.author.includes("@") ? comment.author : personName(comment.author)}</b> <span class="muted" title="${fullTime(comment.created)}">${ago(comment.created)}${comment.edited ? ", исправлено" : ""}</span>
        ${comment.file ? html`<button type="button" class="ghost small" data-view="${comment.file}" data-pin="${comment.id}">Место на картинке</button>` : ""}
        <div class="text">${markdown(comment.text)}</div><button type="button" class="ghost small" data-like="c${comment.id}" aria-label="Нравится">${icon("heart", 14)} ${comment.likes || ""}</button>${comment.author === state.start.me.person || isOwner() ? html`<button type="button" class="ghost small"
          data-comment-edit="${comment.id}">Изменить</button>` : ""}</div></article>`)}
        <form data-cardform="comment" class="stack"><textarea id="comment" name="text" rows="2" placeholder="Комментарий. @имя позовёт человека">${drafts.get(item.code) || ""}</textarea>
        <button class="primary">Отправить</button></form></section>
      ${historyBlock(card.history)}
      <p class="muted">Завёл ${personName(item.author)} ${fullTime(item.created)}</p>
      <div class="actions"><button type="button" class="ghost" data-card="template">Сделать шаблоном</button>
        ${canEdit() && !item.trashed ? html`<button type="button" class="ghost" data-card="duplicate">Сделать копию</button>` : ""}
        ${canEdit() && !item.trashed ? html`<button type="button" class="ghost" data-card="merge">Это дубликат…</button>
        <button type="button" class="ghost danger" data-card="trash">Удалить в корзину</button>` : ""}</div>
    </div></aside>`.text;
  layer.querySelectorAll("details").forEach((element, index) => {
    element.open = openDetails[index] || false;
  });
  layer.querySelector(".cardbody").scrollTop = scroll;
  growTitle();
  showPictures(layer);
  window.dispatchEvent(new CustomEvent("tracker:card", { detail: item.code }));
}

function growTitle() {
  const title = layer.querySelector(".cardtitle");
  title.style.height = "auto";
  title.style.height = `${title.scrollHeight + 2}px`;
}

// One action on the card: send, tell the rest of the page, show the fresh card.
async function act(operation, body, done = "") {
  const { code } = card.item;
  const answer = await attempt(() => api(operation, { code, ...body }));
  if (answer) {
    editing = "";
    if (done) {
      toast(done);
    }
    window.dispatchEvent(new CustomEvent("tracker:changed"));
  }
  if (openCode() === code) {
    await openCard(code, { quiet: true });
  }
  return answer;
}

// The timer is part of the start answer: the card is drawn again only after it is known.
async function turnTimer(operation, body) {
  if (await attempt(() => api(operation, body))) {
    await loadStart();
    window.dispatchEvent(new CustomEvent("tracker:refresh"));
  }
}

const change = changes => act("set", { rev: card.item.rev, changes });

const CARD_ACTIONS = {
  print: () => window.print(),
  hide: () => window.dispatchEvent(new CustomEvent("tracker:close-card")),
  async copy() {
    await navigator.clipboard.writeText(`${location.origin}${location.pathname}#/item/${card.item.code}`);
    toast("Ссылка скопирована");
  },
  take: () => act("take", {}),
  release: () => act("release", {}),
  restore: () => act("restore", {}, "Запись вернулась"),
  approve: () => act("decide", { decision: "approved" }, "Принято"),
  "time-start": () => turnTimer("time_start", { code: card.item.code }),
  "time-stop": () => turnTimer("time_stop", {}),
  async "time-add"() {
    const values = await askTime();
    if (values) {
      await act("time_add", { minutes: values.minutes, day: values.day, note: values.note });
    }
  },
  async "ask-changes"() {
    const values = await ask({ title: "Что изменить", button: "Отправить", fields: [{ name: "text", title: "Что изменить", type: "area", required: true }] });
    if (values) {
      await act("decide", { decision: "changes", text: values.text });
    }
  },
  async decline() {
    const values = await ask({ title: `Отклонить ${card.item.code}?`, button: "Отклонить", danger: true, fields: [{ name: "text", title: "Почему", type: "area" }] });
    if (values) {
      await act("decide", { decision: "rejected", text: values.text });
    }
  },
  async duplicate() {
    const answer = await attempt(() => api("copy", { code: card.item.code, title: `${card.item.title} (копия)`.slice(0, 300) }));
    if (answer) {
      window.dispatchEvent(new CustomEvent("tracker:changed"));
      toast(`Копия готова: ${plural(answer.copied, "запись", "записи", "записей")}`);
      location.hash = `#/item/${answer.item.code}`;
    }
  },
  unmerge: () => act("unmerge", {}),
  codex: () => act("codex_send", {}, "Задача стоит в очереди Codex"),
  async close() {
    const { item } = card;
    const values = await askClose(item);
    if (values) {
      await act("close", Object.fromEntries(Object.entries(values).filter(([, value]) => value)), `${item.code} закрыта`);
    }
  },
  async reopen() {
    const values = await askReopen(card.item);
    if (values) {
      await act("reopen", Object.fromEntries(Object.entries(values).filter(([, value]) => value)));
    }
  },
  async check() {
    const values = await askCheck(card.item);
    if (values) {
      await act("check", values);
    }
  },
  "edit-text"() {
    editing = "text";
    render();
    layer.querySelector("[data-cardform=text] textarea").focus();
  },
  "edit-cancel"() {
    editing = "";
    render();
  },
  "to-task"() {
    const { item } = card;
    openNewItem({ type: "task", title: item.title, project: item.project || "", body: `Из идеи ${item.code}\n${item.link || ""}`.trim() });
  },
  async merge() {
    const { item } = card;
    const values = await ask({ title: `${item.code} это дубликат`, button: "Объединить", text: "Текст, файлы и комментарии останутся видны в главной записи. Объединение можно отменить.",
      fields: [{ name: "into", title: "Номер главной записи", required: true }] });
    if (values) {
      await act("merge", { into: values.into });
    }
  },
  async trash() {
    const { code } = card.item;
    const answer = await attempt(() => api("trash", { code }));
    if (answer) {
      window.dispatchEvent(new CustomEvent("tracker:close-card"));
      window.dispatchEvent(new CustomEvent("tracker:changed"));
      toast(`${code} в корзине`, { action: "Вернуть", onAction: async () => {
        await attempt(() => api("restore", { code }));
        window.dispatchEvent(new CustomEvent("tracker:changed"));
      } });
    }
  },
  async template() {
    const { item } = card;
    const values = await ask({ title: "Сделать шаблоном", fields: [{ name: "title", title: "Название шаблона", required: true, value: item.title }] });
    if (values) {
      const names = ["type", "title", "body", "priority", "project", "assignee", "steps", "place", "subtype", "tags", "brief", "estimate", "custom", "due_time", "repeat_rule"];
      const content = Object.fromEntries(names.filter(name => item[name]).map(name => [name, item[name]]));
      if (await attempt(() => api("template_save", { title: values.title, content }))) {
        toast("Шаблон сохранён: он в разделе «Правила и шаблоны»");
      }
    }
  },
};

function parseBrief(form) {
  const text = name => form.elements[name].value.trim();
  const lines = name => text(name).split("\n").map(entry => entry.trim()).filter(Boolean);
  return {
    what: text("what"), screen: text("screen"), keep: text("keep"), transparent: text("transparent") === "true",
    files: lines("files").map(entry => {
      const match = entry.match(/^(\S+)\s+(\d+)\s*[xх×]\s*(\d+)$/i);
      if (!match) {
        throw new Error(`Не понял файл «${entry}». Пример: crystal.png 512x512`);
      }
      return { name: match[1], width: Number(match[2]), height: Number(match[3]) };
    }),
    references: lines("references").map(entry => {
      const at = entry.search(/\s:\s/);
      if (at < 0) {
        throw new Error(`У референса «${entry}» нет роли. Пример: img/shop.png : стиль и цвета`);
      }
      return { path: entry.slice(0, at).trim(), role: entry.slice(at + 3).trim() };
    }),
  };
}

const CARD_FORMS = {
  text: form => change(Object.fromEntries([...new FormData(form)])),
  brief: form => attempt(async () => change({ brief: parseBrief(form) })),
  async subtask(form) {
    const title = form.elements.title.value.trim();
    if (title) {
      const { code } = card.item;
      form.elements.title.value = "";
      await attempt(() => api("add", { type: "task", title, parent: code }));
      await openCard(code, { quiet: true });
      layer.querySelector("[data-cardform=subtask] input")?.focus();
    }
  },
  async comment(form) {
    const text = form.elements.text.value.trim();
    if (text && await act("comment", { text })) {
      drafts.delete(card.item.code);
      layer.querySelector("#comment").value = "";
    }
  },
};

async function addFiles(files) {
  const { code } = card.item;
  for (const file of files) {
    const place = layer.querySelector("#progress");
    await attempt(() => upload(code, file, share => {
      if (place) {
        place.textContent = `${file.name || "снимок"}: ${Math.round(share * 100)} %`;
      }
    }));
  }
  window.dispatchEvent(new CustomEvent("tracker:changed"));
  if (openCode() === code) {
    await openCard(code, { quiet: true });
  }
}

async function editComment(id) {
  const comment = card.comments.find(entry => entry.id === id);
  const values = await ask({ title: "Изменить комментарий", fields: [{ name: "text", title: "Текст (пусто = удалить)", type: "area", value: comment.text }] });
  if (values) {
    await attempt(() => api("comment_edit", { id, ...(values.text ? { text: values.text } : {}) }));
    await openCard(card.item.code, { quiet: true });
  }
}

export async function viewPicture(id, chosen = 0) {
  const url = await attempt(() => fileUrl(id));
  if (!url) {
    return;
  }
  const window_ = document.createElement("dialog");
  window_.className = "viewer";
  const pins = pinsOf(id);
  const { code } = card.item;
  window_.innerHTML = html`<div class="stage"><img src="${url}" alt="">${pins.map((pin, index) => html`<i class="pin ${pin.id === chosen ? "on" : ""}" style="left:${pin.x * 100}%;top:${pin.y * 100}%"
    title="${personName(pin.author)}: ${pin.text}">${index + 1}</i>`)}</div>
    <p class="viewhint">Нажми на место картинки, чтобы написать замечание к нему</p><button type="button" class="ghost icon" aria-label="Закрыть">${icon("close")}</button>`.text;
  window_.addEventListener("click", async event => {
    const picture = window_.querySelector("img");
    if (event.target !== picture) {
      if (!event.target.closest(".pin")) {
        window_.close();
      }
      return;
    }
    const box = picture.getBoundingClientRect();
    const [placeX, placeY] = [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
    const values = await ask({ title: "Замечание к этому месту", button: "Отправить", fields: [{ name: "text", title: "Что здесь не так", type: "area", required: true }] });
    if (values && await attempt(() => api("comment", { code, text: values.text, file: id, x: placeX, y: placeY }))) {
      window_.close();
      await openCard(code, { quiet: true });
      viewPicture(id);
    }
  });
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
}

async function download(id, name) {
  const url = await attempt(() => fileUrl(id));
  if (url) {
    Object.assign(document.createElement("a"), { href: url, download: name }).click();
  }
}

layer.addEventListener("click", event => {
  const target = event.target.closest("button, [data-card]");
  if (!target || !card) {
    if (event.target.closest("[data-card=hide]")) {
      CARD_ACTIONS.hide();
    }
    return;
  }
  const { dataset } = target;
  if (dataset.card) {
    attempt(async () => CARD_ACTIONS[dataset.card]());
  } else if (dataset.view) {
    viewPicture(dataset.view, Number(dataset.pin));
  } else if (dataset.download) {
    download(dataset.download, dataset.name);
  } else if (dataset.removeFile) {
    attempt(() => api("file_remove", { id: dataset.removeFile })).then(() => openCard(card.item.code, { quiet: true }));
  } else if (dataset.merge) {
    act("merge", { into: dataset.merge });
  } else if (dataset.revert) {
    act("revert", { change: Number(dataset.revert) });
  } else if (dataset.like) {
    attempt(() => api("like", { target: dataset.like })).then(() => openCard(card.item.code, { quiet: true }));
  } else if (dataset.timeRemove) {
    attempt(() => api("time_remove", { id: Number(dataset.timeRemove) })).then(() => openCard(card.item.code, { quiet: true }));
  } else if (dataset.commentEdit) {
    editComment(Number(dataset.commentEdit));
  }
});

layer.addEventListener("change", event => {
  const { target } = event;
  const { dataset } = target;
  if (target.id === "files") {
    addFiles([...target.files]);
  } else if (dataset.set === "status" && ["done"].includes(target.value)) {
    CARD_ACTIONS.close().then(() => card && render());
  } else if (dataset.set) {
    change({ [dataset.set]: target.value.trim() });
  } else if (dataset.setNumber) {
    change({ [dataset.setNumber]: target.value ? Number(target.value) : null });
  } else if (dataset.setList) {
    change({ [dataset.setList]: target.value.split(",").map(entry => entry.trim()).filter(Boolean) });
  } else if (dataset.setFlag) {
    change({ [dataset.setFlag]: target.checked });
  } else if (dataset.setTime) {
    attempt(async () => change({ [dataset.setTime]: parseDuration(target.value) }));
  } else if (dataset.repeat !== undefined) {
    (target.value === "custom" ? askRepeat() : Promise.resolve(target.value)).then(rule => rule === null ? render() : change({ repeat_rule: rule }));
  } else if (dataset.customMulti) {
    const chosen = [...layer.querySelectorAll("[data-custom-multi]:checked")].filter(box => box.dataset.customMulti === dataset.customMulti).map(box => box.value);
    change({ custom: { ...(card.item.custom || {}), [dataset.customMulti]: chosen } });
  } else if (dataset.custom) {
    change({ custom: { ...(card.item.custom || {}), [dataset.custom]: target.type === "checkbox" ? target.checked : target.value } });
  }
});

layer.addEventListener("submit", event => {
  event.preventDefault();
  CARD_FORMS[event.target.dataset.cardform]?.(event.target);
});

layer.addEventListener("input", event => {
  if (event.target.matches(".cardtitle")) {
    growTitle();
  } else if (event.target.id === "comment") {
    drafts.set(card.item.code, event.target.value);
  }
});

layer.addEventListener("keydown", event => {
  if (event.target.matches(".cardtitle") && event.key === "Enter") {
    event.preventDefault();
    event.target.blur();
  } else if (event.target.id === "comment" && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.target.form.requestSubmit();
  }
});

layer.addEventListener("paste", event => {
  if (card && event.clipboardData.files.length) {
    event.preventDefault();
    addFiles([...event.clipboardData.files]);
  }
});
document.addEventListener("paste", event => {
  if (card && !layer.contains(event.target) && event.clipboardData.files.length && !document.querySelector("dialog[open]")) {
    addFiles([...event.clipboardData.files]);
  }
});
layer.addEventListener("dragover", event => event.preventDefault());
layer.addEventListener("drop", event => {
  event.preventDefault();
  if (card && event.dataTransfer.files.length) {
    addFiles([...event.dataTransfer.files]);
  }
});
