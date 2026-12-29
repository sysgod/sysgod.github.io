// Messages: a talk that is not about one record. A letter goes to people, groups and several projects at once, carries files, is followed or left, and
// becomes a record.
import { changed, redraw } from "tracker/hooks";
import { ago, fullTime, html, icon, markdown, plural, raw, toast } from "tracker/base";
import { api, attempt, canEdit, fileUrl, personName, projectTitle, state } from "tracker/api";
import { avatar, empty } from "tracker/views";
import { ask, askSure, projectOptions } from "tracker/dialogs";
import { activePeople } from "tracker/project_access";
import { keepThing } from "tracker/pages_page";
import { wordBox } from "tracker/word_box";

export const messageHash = code => `#/message?id=${code.slice(2)}`;

const placesOf = message => [message.project, ...(message.projects || [])].filter(Boolean);
const hashOf = filter => `#/messages?${new URLSearchParams(Object.entries(filter).filter(([, value]) => value))}`;

export function messagesView({ messages }, project, filter = {}) {
  return html`<div class="overview"><div class="actions"><button type="button" class="primary" data-act="message-new"
    data-project="${project}">${icon("plus", 16)} Написать</button>
      <select data-goto="${hashOf({ ...filter, project: "" })}${Object.values({ ...filter, project: "" }).some(Boolean) ? "&" : ""}project=" aria-label="Проект">${projectOptions(project, "Мои и всех проектов")}</select>
      <select data-goto="${hashOf({ ...filter, from: "" })}${Object.values({ ...filter, from: "" }).some(Boolean) ? "&" : ""}from=" aria-label="От кого">${[["", "От всех"], ...activePeople().map(person => [person.id, person.name])].map(([id, name]) => html`<option value="${id}"
        ${id === (filter.from || "") ? raw("selected") : ""}>${name}</option>`)}</select>
      <form data-form="message-find" class="inline"><input type="search" name="text" value="${filter.text || ""}" placeholder="Слова в письмах" aria-label="Слова в письмах"></form></div>
    ${messages.length ? html`<div class="list wide">${messages.map(message => html`<a class="notice seen" data-line="M-${message.id}"
      href="#/message?id=${message.id}">${avatar(message.author_person)}
      <span class="noticetext"><b>${message.title}</b><br><span class="muted">${message.text.replace(/[*_`#>]/g,
        "")}</span></span><span class="muted">${placesOf(message).map(projectTitle).join(", ") || "личное"}
      <br>${message.replies ? plural(message.replies, "ответ", "ответа", "ответов") : ""}<br>${ago(message.updated)}</span></a>`)}</div>`
    : empty("Сообщений нет", "Сообщение это разговор не про одну запись: новость проекта или вопрос человеку. Про баг или правку пиши в саму запись.")}</div>`;
}

const fileLine = file => /^image\//.test(file.type) ? html`<img class="wk-inside" data-file="t-${file.id}" alt="${file.name}">`
  : html`<button type="button" class="ghost" ${/^video\//.test(file.type) ? html`data-play="t-${file.id}"` : html`data-thing-load="t-${file.id}" data-name="${file.name}"`}>${icon("clip", 16)} ${file.name}</button>`;

let isWide = false;

export function messageView({ message, replies, files = [], items = [] }) {
  const mine = entry => entry.author_person === state.start.me.person;
  // A file that is not written into the words stands under the letter.
  const loose = files.filter(file => ![message, ...replies].some(entry => entry.text.includes(`file:t-${file.id}`)));
  const block = (entry, isFirst) => html`<article
    class="comment">${avatar(entry.author_person)}<div><b>${personName(entry.author_person)}</b>
    <span class="muted" title="${fullTime(entry.created)}">${ago(entry.created)}</span><div class="text">${markdown(entry.text)}</div>
    ${isFirst ? loose.map(fileLine) : ""}<div class="wk-under notpaper">${canEdit() && state.start.has_work ? html`<button type="button" class="ghost small" data-act="message-item" data-id="${entry.id}">Сделать записью</button>` : ""}
    ${mine(entry) ? html`<button type="button" class="ghost small" data-act="message-remove" data-id="${entry.id}" data-first="${isFirst
      ? 1 : ""}">Убрать</button>` : ""}</div></div></article>`;
  return html`<div class="overview ${isWide ? "wk-wideletter" : ""}"><section class="panelbox talk"><h2>${message.title}</h2><p class="muted">${placesOf(message).length
    ? placesOf(message).map((key, index) => html`${index ? ", " : ""}<a href="#/messages?project=${encodeURIComponent(key)}">${projectTitle(key)}</a>`) : "личное"}${message.people.length ? ` · кому: ${message.people.map(personName).join(", ")}`
      : ""}${items.length ? html` · записи: ${items.map(item => html`<a href="#/item/${item.code}">${item.code}</a> `)}` : ""}</p>
    ${state.start.has_work ? html`<div class="actions notpaper"><button type="button" class="ghost small ${message.following ? "on" : ""}" data-act="message-follow" data-id="${message.id}" data-on="${message.following ? "" : "1"}">${message.following ? "Слышу ответы: уйти" : "Слышать ответы"}</button>
      <button type="button" class="ghost small notphone" data-act="message-wide">${isWide ? "Обычная ширина" : "На весь экран"}</button></div>` : ""}
    ${block(message, true)}${replies.map(entry => block(entry, false))}
    <form data-form="message-reply" class="stack">${wordBox({ rows: 3, isRequired: true, label: "Ответ", placeholder: "Ответ. @имя позовёт человека", more: raw(`data-inside data-letter="${message.id}"`) })}<button class="primary">Ответить</button></form></section></div>`;
}

export const keepInLetter = box => box.dataset.letter ? file => keepThing("letter", box.dataset.letter, file) : undefined;

async function writeMessage({ project = "", person = "" }) {
  const others = activePeople().filter(entry => entry.id !== state.start.me.person).map(entry => [entry.id, entry.name]);
  const { groups } = state.start.has_work ? await api("groups").catch(() => ({ groups: [] })) : { groups: [] };
  const projects = state.start.projects.map(entry => [entry.key, entry.title]);
  const values = await ask({ title: "Сообщение", button: "Отправить", fields: [{ name: "title", title: "О чём", required: true },
    { name: "text", title: "Текст", type: "area", rows: 5, required: true },
    { name: "project", title: "Проект", options: [["", "Без проекта: только выбранным людям"], ...projects], value: project },
    { name: "people", title: "Кому придёт во «Входящие»", type: "checks", options: others, value: person ? [person] : [] },
    ...(state.start.has_work ? [{ type: "section", title: "Группам, ещё проектам, с файлами" }, ...(groups.length ? [{ name: "groups", title: "Группы людей", type: "checks", options: groups.map(group => [String(group.id), group.name]) }] : []),
      { name: "projects", title: "И в другие проекты", type: "checks", options: projects }, { name: "files", title: "После отправки приложить файлы", type: "flag" }] : [])] });
  if (values) {
    const { files, groups: chosenGroups = [], projects: more = [], ...letter } = values;
    const { id } = await api("message_send", { ...letter, ...(chosenGroups.length ? { groups: chosenGroups } : {}), ...(more.length ? { projects: more.filter(key => key !== letter.project) } : {}) });
    if (files) {
      await pickFiles(id);
    }
    location.hash = `#/message?id=${id}`;
  }
}

const pickFiles = id => new Promise(resolve => {
  const picker = Object.assign(document.createElement("input"), { type: "file", multiple: true, className: "picktable" });
  const finish = async () => {
    picker.remove();
    for (const file of picker.files) {
      await attempt(() => keepThing("letter", id, file));
    }
    resolve();
  };
  picker.addEventListener("change", finish);
  picker.addEventListener("cancel", finish);
  document.body.append(picker);
  picker.click();
});

document.addEventListener("click", event => {
  const button = event.target.closest?.("[data-thing-load]");
  if (button) {
    attempt(async () => Object.assign(document.createElement("a"), { href: await fileUrl(button.dataset.thingLoad), download: button.dataset.name }).click());
  }
});

export const MESSAGE_ACTIONS = {
  "message-new": dataset => writeMessage(dataset),
  "message-wide"() {
    isWide = !isWide;
    redraw();
  },
  async "message-follow"({ id, on }) {
    await api("message_follow", { id: Number(id), on: !!on });
    toast(on ? "Ответы придут во «Входящие»" : "Больше не слышишь это письмо");
    changed();
  },
  async "message-item"({ id }, { extra }) {
    const entry = [extra.message, ...extra.replies].find(letter => letter.id === Number(id));
    const values = await ask({ title: "Запись из письма", button: "Создать", fields: [{ name: "title", title: "Что сделать", value: (entry.title || entry.text).replace(/[*_`#>]/g, "").split("\n")[0].slice(0, 100), required: true },
      { name: "type", title: "Тип", value: "task", options: Object.entries(state.start.vocabulary.types).filter(([type]) => type !== "idea") }, { name: "project", title: "Проект", value: extra.message.project, options: state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]) },
      { name: "assignee", title: "Кому", options: [["", "никому"], ...activePeople().map(person => [person.id, person.name])] }] });
    if (values) {
      const { item } = await api("item_from_words", { message: entry.id, title: values.title, type: values.type, project: values.project, ...(values.assignee ? { assignee: values.assignee } : {}) });
      toast(`${item.code} создана`, { action: "Открыть", onAction: () => { location.hash = `#/item/${item.code}`; } });
      changed();
    }
  },
  async "message-remove"({ id, first }) {
    if (await askSure("Убрать сообщение?", first ? "Весь разговор исчезнет у всех. Вернуть можно из корзины." : "Ответ исчезнет у всех.", "Убрать")) {
      await api("message_remove", { id: Number(id) });
      if (first) {
        location.hash = "#/messages";
      } else {
        changed();
      }
    }
  },
};

export const MESSAGE_FORMS = {
  async "message-reply"(form, { extra }) {
    await api("message_reply", { id: extra.message.id, text: form.elements.text.value });
    form.elements.text.value = "";
    document.activeElement?.blur();
    changed();
  },
  "message-find": (form, { route }) => { location.hash = hashOf({ ...route.filter, text: form.elements.text.value.trim() }); },
};
