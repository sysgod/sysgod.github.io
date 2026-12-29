// The card of one item: every field, files, subtasks, comments and history. It opens over the list and never loses typed text.
import { gathered, partsOf, told } from "tracker/hooks";
import { ago, durationText, fullTime, html, icon, markdown, parseDuration, plural, raw, toast } from "tracker/base";
import {
  api, attempt, authorWords, canEdit, fileUrl, isClosed, isGuest, label, personName, projectTitle, showPictures, state, statusesOf, upload, vocabulary,
} from "tracker/api";
import { fieldLabel, PRIORITY_LABEL, statusPill, SUBTYPE_LABEL } from "tracker/views";
import { ask, askCheck, askClose, askReopen, openNewItem, option, peopleOptions, projectOptions } from "tracker/dialogs";
import { filesBlock, fileClick, viewPicture } from "tracker/item_files";
import { aroundLine, noteOpened, wideButton } from "tracker/item_menu";
import { addChildren, bodyBox, isWriting, partsClick, saveBody, showVersions, startWriting, stopWriting, subtasksBlock } from "tracker/item_parts";
import { feast } from "tracker/look";
import { tellTyping } from "tracker/room";
import { pointAtWords, sendWords, signsUnder, talkBlock, talkChange, talkClick } from "tracker/talk";
import { nameLinks, offerPreviews, wordBox } from "tracker/word_box";

export { viewPicture };
import { kindMark, kindOf } from "tracker/kinds_look";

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
  if (isWriting(card?.item.code) && card.item.code !== answer.item.code) {
    stopWriting();
  }
  card = answer;
  noteOpened();
  if (answer.item.project && sectionsOf !== answer.item.project) {
    sectionsOf = answer.item.project;
    sections = (await api("project", { key: sectionsOf }).catch(() => ({ sections: [] }))).sections;
  } else if (!answer.item.project) {
    sectionsOf = "";
    sections = [];
  }
  render();
}

export function line(title, control, wide = false) {
  return html`<label class="cardfield ${wide ? "wide" : ""}"><span>${title}</span>${control}</label>`;
}

export function textInput(name, value, placeholder = "", type = "text") {
  return html`<input type="${type}" data-set="${name}" value="${value || ""}" placeholder="${placeholder}" autocomplete="off">`;
}

export function listInput(name, value, placeholder) {
  return html`<input data-set-list="${name}" value="${(value || []).join(", ")}" placeholder="${placeholder}" autocomplete="off">`;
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

function details(item) {
  const bug = item.type === "bug";
  const names = bug ? [["body", "Описание"], ["steps", "Как повторить"], ["expected", "Должно быть"], ["actual", "Происходит"]]
    : item.type === "idea" ? [["body", "Описание"], ["verdict", "Оценка"]] : [["body", "Описание"]];
  if (editing === "text") {
    return html`<section><form data-cardform="text" class="stack">${names.map(([name, title]) => html`<div class="fieldline"><span>${title}</span>
      ${name === "body" ? bodyBox(item) : wordBox({ name, value: item[name] || "", rows: 2, label: title, more: raw("data-inside") })}</div>`)}
      <div class="actions"><button class="primary">Сохранить</button><button type="button" class="ghost" data-card="edit-cancel">Отмена</button></div></form></section>`;
  }
  const filled = names.filter(([name]) => item[name]);
  return html`<section class="text">${filled.map(([name, title]) => html`${filled.length > 1 || name !== "body" ? html`<h3>${title}</h3>` : ""}${markdown(item[name])}`)}
    ${item.source?.link ? html`<p class="muted"><a href="${item.source.link}" target="_blank" rel="noopener noreferrer">Сообщение в Telegram</a></p>` : ""}
    ${/^https?:/.test(item.link || "") ? html`<p><a href="${item.link}" target="_blank" rel="noopener noreferrer">${item.link}</a></p>` : ""}
    <button type="button" class="ghost" data-card="edit-text">${filled.length ? "Изменить текст" : "Добавить описание"}</button>
    ${item.body && state.start.has_work && !isGuest() ? html`<button type="button" class="ghost" data-card="versions">Прошлые тексты</button>` : ""}</section>`;
}

const entry = (other, extra = "") => html`<div class="linkline"><a href="#/item/${other.code}"><span class="code">${other.code}</span> ${other.title}</a>
    ${statusPill(other.status)}${extra}</div>`;

function similarBlock({ duplicates, similar }) {
  return html`${duplicates.length ? html`<section><h3>Дубликаты</h3>${duplicates.map(copy => html`${entry(copy)}<div class="text copy">${markdown([copy.body, copy.steps].filter(Boolean).join("\n"))}
      ${copy.comments.map(comment => html`<p><b>${authorWords(comment.author)}</b>: ${comment.text}</p>`)}</div>`)}</section>` : ""}
    ${similar.length ? html`<section class="similar"><h3>Похоже на это</h3>${similar.map(other => entry(other, canEdit() ? html`<button type="button" class="ghost small"
      data-merge="${other.code}">Это одно и то же</button>` : ""))}</section>` : ""}`;
}

export const wordsOfChange = change => html`${fieldLabel(change.field)}: <s>${valueText(change, "old")}</s> → ${valueText(change, "new")}`;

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
  const shown = changes.filter(change => !["claimed_at", "trashed_by", "trashed_with", "status_before", "position"].includes(change.field));
  return html`<details><summary>История: ${shown.length}</summary>${shown.map(change => html`<div class="change"><span class="muted" title="${fullTime(change.created)}">
    ${ago(change.created)}, ${authorWords(change.author)}</span> ${wordsOfChange(change)}
    ${canEdit() && !NOT_REVERTED.includes(change.field) ? html`<button type="button" class="ghost small" data-revert="${change.id}">Вернуть как было</button>` : ""}</div>`)}</details>`;
}

// Who else may use the card: a block draws its lines with these and sends its changes through `act` and `change`.
export const cardNow = () => card;

const OWN_FIELDS = [
  { order: 10, view: item => line("Кому", html`<select data-set="assignee">${peopleOptions(item.assignee)}</select>`) },
  { order: 20, view: item => line("Приоритет", html`<select data-set="priority">${vocabulary().priorities.map(name => option(name, PRIORITY_LABEL[name], item.priority))}</select>`) },
  { order: 30, view: item => line("Проект", html`<select data-set="project">${projectOptions(item.project)}</select>`) },
  { order: 40, view: item => line("Срок", textInput("due_date", item.due_date, "", "date")) },
  { order: 50, view: item => line("Сколько займёт", html`<input data-set-time="estimate" value="${durationText(item.estimate)}" placeholder="1.5 ч" autocomplete="off">`) },
  { order: 60, view: item => item.type === "idea" ? "" : html`${item.type === "bug" ? line("Найдено в версии", textInput("found_in", item.found_in, "1.0.7")) : ""}
    ${line("Сделать к версии", textInput("target", item.target, "1.0.8"))}${line("Исправлено в версии", textInput("fixed_in", item.fixed_in))}` },
  { order: 70, view: item => item.type === "bug" ? html`${line("Где", textInput("place", item.place, "экран, уровень"))}${line("Устройство", textInput("device", item.device, "Pixel 7, Chrome"))}` : "" },
  { order: 80, view: item => item.type === "idea" ? html`${line("Прототип", textInput("prototype", item.prototype, "имя папки"))}${line("Ссылка", textInput("link", item.link, "https://"))}` : "" },
];
const OWN_MORE = [
  { order: 10, view: item => sections.length ? line("Раздел", html`<select data-set-number="section">${[option("", "Без раздела", item.section), ...sections.map(section =>
    option(section.id, section.title, item.section))]}</select>`) : "" },
  { order: 20, view: item => line("Тип", html`<select data-set="type">${Object.entries(vocabulary().types).map(([type, name]) => option(type, name, item.type))}</select>`) },
  { order: 30, view: item => item.type === "task" ? line("Вид", html`<select data-set="subtype">${vocabulary().subtypes.map(name => option(name, SUBTYPE_LABEL[name], item.subtype))}</select>`) : "" },
  { order: 70, view: item => line("Метки", listInput("tags", item.tags, "релиз, звук")) },
  { order: 90, view: item => html`${line("Ещё в проектах", listInput("also_in", item.also_in, "DigDrop"))}${line("Следят", listInput("followers", item.followers, "alena, me"))}
    ${line("Главная запись", textInput("parent", item.parent, "T-3"))}${line("Доказательство", textInput("proof", item.proof))}` },
  { order: 100, view: item => item.type === "idea" ? line("Референс", html`<input type="checkbox" data-set-flag="reference" ${item.reference ? raw("checked") : ""}>`) : "" },
];
const OWN_PARTS = [
  { order: 10, view: ({ item }) => details(item) },
  { order: 30, view: whole => filesBlock(whole) },
  { order: 40, view: whole => subtasksBlock(whole) },
  { order: 46, view: whole => similarBlock(whole) },
  { order: 60, view: whole => talkBlock(whole, drafts.get(whole.item.code) || "") },
  { order: 70, view: ({ history: changes }) => historyBlock(changes) },
];
const OWN_BUTTONS = [
  { order: 10, view: () => html`<button type="button" class="ghost" data-card="template">Сделать шаблоном</button>` },
  { order: 20, view: item => canEdit() && !item.trashed ? html`<button type="button" class="ghost" data-card="duplicate">Сделать копию</button>` : "" },
  { order: 30, view: item => canEdit() && !item.trashed ? html`<button type="button" class="ghost" data-card="merge">Это дубликат…</button>` : "" },
  { order: 40, view: item => canEdit() && !item.trashed ? html`<button type="button" class="ghost danger" data-card="trash">Удалить в корзину</button>` : "" },
];

// A record of an own type is moved through the states of that type; the usual status follows.
function stateSelect(item) {
  const kind = kindOf(item.kind);
  const isStill = item.trashed || item.status === "duplicate" ? raw("disabled") : "";
  return kind && item.stage ? html`<select data-set="stage" aria-label="Состояние" class="statusselect s-${item.status}" ${isStill}>${kind.states.map(entry => option(entry.id, entry.title, item.stage))}</select>`
    : html`<select data-set="status" aria-label="Статус" class="statusselect s-${item.status}" ${isStill}>${statusesOf(item.type).filter(name => name !== "duplicate"
      || item.status === "duplicate").map(name => option(name, label(name), item.status))}</select>`;
}

function render() {
  const { item } = card;
  const previous = layer.querySelector(".cardbody");
  const scroll = previous ? previous.scrollTop : 0;
  const openDetails = [...layer.querySelectorAll("details")].map(element => element.open);
  layer.innerHTML = html`<div class="shade" data-card="hide"></div><aside class="card" aria-label="Карточка ${item.code}">
    <header class="cardhead">${kindMark(item)}<b class="code">${item.code}</b>${stateSelect(item)}
      ${item.claimed_by && item.status === "in_work" ? html`<span class="muted claimed">делает ${item.claimed_by}</span>` : ""}<span class="grow"></span>
      <button type="button" class="ghost ${(item.liked_by || []).includes(state.start.me.person) ? "liked" : ""}" data-like="${item.code}" title="${(item.liked_by || []).map(personName).join(", ") || "Нравится"}"
        aria-label="Нравится">${icon("heart")}${item.liked_by?.length || ""}</button>
      ${state.start.has_work ? wideButton : ""}<button type="button" class="ghost icon notphone" data-card="print" title="Напечатать или сохранить в PDF" aria-label="Печать">${icon("print")}</button>
      <button type="button" class="ghost icon" data-card="copy" title="Скопировать ссылку" aria-label="Скопировать ссылку">${icon("link")}</button>
      <button type="button" class="ghost icon" data-card="hide" aria-label="Закрыть">${icon("close")}</button></header>
    <p id="lookers" class="lookers" role="status" hidden></p><div class="cardbody">
      ${item.trashed ? html`<p class="warning">В корзине с ${fullTime(item.trashed)}.</p>` : ""}
      ${item.duplicate_of ? html`<p class="warning">Дубликат <a href="#/item/${item.duplicate_of}">${item.duplicate_of}</a>.</p>` : ""}
      ${item.parent ? html`<p class="muted">Подзадача <a href="#/item/${item.parent}">${item.parent}</a></p>` : ""}
      <textarea class="cardtitle" data-set="title" rows="1" maxlength="300" aria-label="Заголовок">${item.title}</textarea>
      <div class="actions">${actions(item)}</div>${aroundLine(card, signsUnder(item.code, card.reactions || []))}
      <div class="cardfields">
        ${partsOf("cardFields", OWN_FIELDS).map(part => part.view(item))}
      </div>
      <details><summary>Ещё поля</summary><div class="cardfields">
        ${partsOf("cardMore", OWN_MORE).map(part => part.view(item))}</div></details>
      ${partsOf("cardParts", OWN_PARTS).map(part => part.view(card))}
      <p class="muted">Завёл ${personName(item.author)} ${fullTime(item.created)}</p>
      <div class="actions">${partsOf("cardButtons", OWN_BUTTONS).map(part => part.view(item))}</div>
    </div></aside>`.text;
  layer.querySelectorAll("details").forEach((element, index) => {
    element.open = openDetails[index] || false;
  });
  layer.querySelector(".cardbody").scrollTop = scroll;
  growTitle();
  showPictures(layer);
  nameLinks(layer);
  offerPreviews(layer);
  pointAtWords(layer);
  told("cardDrawn", layer);
  window.dispatchEvent(new CustomEvent("tracker:card", { detail: item.code }));
}

export const redrawCard = () => card && render();

function growTitle() {
  const title = layer.querySelector(".cardtitle");
  title.style.height = "auto";
  title.style.height = `${title.scrollHeight + 2}px`;
}

// One action on the card: send, tell the rest of the page, show the fresh card.
export async function act(operation, body, done = "") {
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

export const change = changes => act("set", { rev: card.item.rev, changes });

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
  async close() {
    const { item } = card;
    const values = await askClose(item);
    if (values) {
      if (await act("close", Object.fromEntries(Object.entries(values).filter(([, value]) => value)), `${item.code} закрыта`)) {
        feast();
      }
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
  versions: showVersions,
  "edit-text"() {
    editing = "text";
    startWriting();
    tellTyping(card.item.code);
    render();
    layer.querySelector("[data-cardform=text] textarea").focus();
  },
  "edit-cancel"() {
    editing = "";
    stopWriting();
    tellTyping("");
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
    const { projects } = state.start;
    const values = await ask({ title: "Сделать шаблоном", text: "Возьмёт поля, метки, подзадачи со связями и файлы. Сроки запомнит днями от начала.", fields: [
      { name: "title", title: "Название шаблона", required: true, value: item.title },
      { name: "project", title: "Где виден", value: item.project, options: [["", "во всей студии"], ...projects.filter(entry => entry.key === item.project).map(entry => [entry.key, entry.title])] }] });
    if (values && await attempt(() => api("template_from", { code: item.code, ...values }))) {
      toast("Шаблон сохранён: он в «Правила и шаблоны», «Шаблоны»");
    }
  },
};

const CARD_FORMS = {
  // The description is laid together with what others wrote meanwhile; the short fields go as before.
  async text(form) {
    const { body = "", ...others } = Object.fromEntries([...new FormData(form)]);
    if (state.start.has_work ? !await saveBody(body) : false) {
      return;
    }
    const changes = Object.fromEntries(Object.entries({ ...others, ...(state.start.has_work ? {} : { body }) }).filter(([name, value]) => value !== (card.item[name] || "")));
    editing = "";
    stopWriting();
    tellTyping("");
    window.dispatchEvent(new CustomEvent("tracker:changed"));
    await (Object.keys(changes).length ? act("set", { changes }) : openCard(card.item.code, { quiet: true }));
  },
  async subtask(form) {
    const title = form.elements.title.value.trim();
    if (title) {
      const { code } = card.item;
      form.elements.title.value = "";
      await attempt(() => addChildren(title));
      await openCard(code, { quiet: true });
      layer.querySelector("[data-cardform=subtask] input")?.focus();
    }
  },
  async comment(form) {
    if (await sendWords(form)) {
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
    attempt(async () => (CARD_ACTIONS[dataset.card] || gathered("cardActions")[dataset.card])(dataset));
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
  } else if (dataset.commentEdit) {
    editComment(Number(dataset.commentEdit));
  } else if (!talkClick(target) && !fileClick(target) && !partsClick(target)) {
    told("cardClick", target);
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
    const { code } = card.item;
    change({ [dataset.set]: target.value.trim() }).then(answer => answer && dataset.set === "assignee" && told("assigned", target.value, code));
  } else if (dataset.setNumber) {
    change({ [dataset.setNumber]: target.value ? Number(target.value) : null });
  } else if (dataset.setList) {
    change({ [dataset.setList]: target.value.split(",").map(entry => entry.trim()).filter(Boolean) });
  } else if (dataset.setFlag) {
    change({ [dataset.setFlag]: target.checked });
  } else if (dataset.setTime) {
    attempt(async () => change({ [dataset.setTime]: parseDuration(target.value) }));
  } else if (dataset.customMulti) {
    const chosen = [...layer.querySelectorAll("[data-custom-multi]:checked")].filter(box => box.dataset.customMulti === dataset.customMulti).map(box => box.value);
    change({ custom: { ...(card.item.custom || {}), [dataset.customMulti]: chosen } });
  } else if (dataset.custom) {
    change({ custom: { ...(card.item.custom || {}), [dataset.custom]: target.type === "checkbox" ? target.checked : target.value } });
  } else if (!talkChange(target)) {
    told("cardChange", target);
  }
});

layer.addEventListener("submit", event => {
  event.preventDefault();
  const name = event.target.dataset.cardform;
  (CARD_FORMS[name] || gathered("cardForms")[name])?.(event.target);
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
window.addEventListener("tracker:card-render", () => redrawCard());

layer.addEventListener("drop", event => {
  event.preventDefault();
  if (card && event.dataTransfer.files.length) {
    addFiles([...event.dataTransfer.files]);
  }
});
