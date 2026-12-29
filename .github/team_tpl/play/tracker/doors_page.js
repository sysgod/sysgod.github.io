// Addresses by which other programs and foreign forms bring records in: make one, choose which of their fields goes where, close it.
import { changed, redraw } from "tracker/hooks";
import { ago, html, raw, toast } from "tracker/base";
import { api, attempt, projectTitle, serviceAddress, state } from "tracker/api";
import { ask, askSure, showOnce } from "tracker/dialogs";

const TYPES = [["task", "задача"], ["bug", "баг"], ["change", "правка"], ["idea", "идея"]];
const FIRST = ["title", "body", "priority", "assignee", "due_date", "tags", "section", "outside"];
const GOOGLE = address => `// Таблица или форма Google: «Расширения», «Apps Script», вставить это,
// затем «Триггеры»: функция sendAnswer, событие «Отправка формы».
function sendAnswer(event) {
  var answers = {};
  event.response.getItemResponses().forEach(function (one) {
    answers[one.getItem().getTitle()] = String(one.getResponse());
  });
  UrlFetchApp.fetch(${JSON.stringify(address)}, { method: "post", contentType: "application/json",
    payload: JSON.stringify({ id: event.response.getId(), answers: answers }) });
}`;
// What is chosen and not saved yet, and how a record would look with it.
let draft = null;

export async function loadDoors({ id }) {
  const { doors, places } = await api("doors");
  const door = doors.find(entry => String(entry.id) === String(id)) || null;
  if (door && draft?.id !== door.id) {
    draft = { id: door.id, map: door.map, look: null };
  }
  const fields = door ? (await api("project", { key: door.project })).project.custom_fields || [] : [];
  return { doors, places, door, fields };
}

const doorLine = door => html`<a class="mt-line" href="#/doors/${door.id}"><b>${door.title}</b><span class="muted">${projectTitle(door.project)}${door.enabled ? "" : ", выключен"}, ${
  door.last_time ? `посылка ${ago(door.last_time)}` : "посылок ещё не было"}${door.error ? html`, <span class="bad">${door.error}</span>` : ""}</span></a>`;

function doorView({ door, places, fields }) {
  const names = Object.keys(door.sample);
  const shownPlaces = [...Object.entries(places), ...fields.filter(field => field.type !== "money").map(field => [`custom:${field.name}`, `поле «${field.name}»`])];
  const lineOf = to => draft.map.find(line => line.to === to) || {};
  const used = shownPlaces.filter(([to]) => FIRST.includes(to) || lineOf(to).to || to.startsWith("custom:"));
  const rest = shownPlaces.filter(entry => !used.includes(entry));
  const choice = ([to, title]) => html`<label class="fieldline"><span>${title}</span><input list="door-names" name="to ${to}" data-door-to="${to}" value="${lineOf(to).text ?? (lineOf(to).from ? `{${lineOf(to).from}}` : "")}" placeholder="сам угадает или пусто" autocomplete="off"></label>`;
  return html`<div class="overview"><a class="ghost small dv-back" href="#/doors">Все адреса</a><section class="panelbox"><div class="ru-head"><h2>${door.title}</h2><span class="ru-mark ${door.enabled ? "good" : ""}">${door.enabled ? "принимает" : "выключен"}</span></div>
      <p class="muted">${projectTitle(door.project)}, вид: ${TYPES.find(([key]) => key === door.type)?.[1]}. Записи заводятся от твоего имени.</p>
      <div class="actions"><button type="button" class="ghost" data-act="door-edit" data-id="${door.id}">Изменить</button><button type="button" class="ghost" data-act="door-turn" data-id="${door.id}" data-on="${door.enabled ? "" : 1}">${door.enabled ? "Выключить" : "Включить"}</button>
        <button type="button" class="ghost danger" data-act="door-remove" data-id="${door.id}">Закрыть адрес</button></div></section>
    <section class="panelbox"><h3>Последняя посылка</h3>${names.length ? html`<table class="table">${names.map(name => html`<tr><td><code>${name}</code></td><td class="dv-value">${door.sample[name].slice(0, 200)}</td></tr>`)}</table>`
      : html`<p class="muted">Пришли пробную посылку с той стороны: здесь появятся её поля.</p>`}</section>
    <section class="panelbox"><h3>Что куда положить</h3><p class="muted">Впиши поле их посылки в скобках: {${names[0] || "answers.Имя"}}. Можно со своими словами: «Заявка от {name}». Пусто везде = трекер угадает сам.</p>
      <datalist id="door-names">${names.map(name => html`<option value="{${name}}">`)}</datalist><form class="dv-try" data-form="door-map"><div class="dv-map">${used.map(choice)}</div><details><summary>Ещё места</summary><div class="dv-map">${rest.map(choice)}</div></details>
      <div class="actions"><button type="button" class="ghost" data-act="door-look" ${names.length ? "" : raw("disabled title=\"Нужна пробная посылка\"")}>Показать, что выйдет</button><button class="primary">Сохранить</button></div></form>
      ${draft.look ? html`<div class="dv-look" data-door-look><b>${draft.look.fields.title || "без названия"}</b>${Object.entries(draft.look.fields).filter(([name]) => name !== "title").map(([name, value]) => html`<div><span class="muted">${places[name] || name}:</span> ${
        typeof value === "object" ? Object.entries(value).map(part => part.join(": ")).join(", ") : value}</div>`)}</div>` : ""}</section></div>`;
}

export function doorsView(extra) {
  if (extra.door) {
    return doorView(extra);
  }
  return html`<div class="overview"><section class="panelbox"><h3>Входящие адреса</h3><p>Чужая программа или форма (Google Forms, Wufoo, Zapier, своя служба) шлёт сюда, а в проекте появляется запись. Второй раз та же посылка меняет её, а не заводит новую.</p>
    ${extra.doors.map(doorLine)}<button type="button" class="primary" data-act="door-new">Новый адрес</button></section></div>`;
}

const mapOf = form => [...form.querySelectorAll("[data-door-to]")].filter(input => input.value.trim()).map(input => {
  const only = input.value.trim().match(/^\{([^{}]+)\}$/);
  return { to: input.dataset.doorTo, ...(only ? { from: only[1] } : { text: input.value.trim() }) };
});

export const DOOR_ACTIONS = {
  async "door-new"() {
    const values = await ask({ title: "Новый входящий адрес", button: "Получить адрес", fields: [{ name: "title", title: "От кого посылки", required: true, hint: "Форма набора тестеров" },
      { name: "project", title: "Куда класть", options: state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]) }, { name: "type", title: "Чем станет посылка", options: TYPES },
      { name: "google", title: "Это форма Google: дать готовый код", type: "flag" }] });
    if (values) {
      const { google, ...given } = values;
      const { id, path } = await api("door_make", given);
      const address = serviceAddress(path);
      location.hash = `#/doors/${id}`;
      changed();
      showOnce("Адрес для посылок", google ? "Код для Apps Script с этим адресом. Показан один раз: кто его знает, заводит записи от твоего имени." : "Туда шлют POST с JSON или обычной формой. Показан один раз: кто его знает, заводит записи от твоего имени.", google ? GOOGLE(address) : address);
    }
  },
  "door-look": () => attempt(async () => {
    const map = mapOf(document.querySelector("[data-form=door-map]"));
    draft = { ...draft, map, look: await api("door_try", { id: draft.id, map }) };
    redraw();
  }),
  async "door-edit"({ id }, { extra: { door } }) {
    const values = await ask({ title: "Адрес", fields: [{ name: "title", title: "От кого посылки", value: door.title, required: true }, { name: "type", title: "Чем станет посылка", options: TYPES, value: door.type }] });
    if (values) {
      await api("door_set", { id: Number(id), ...values });
      changed();
    }
  },
  async "door-turn"({ id, on }) {
    await api("door_set", { id: Number(id), enabled: !!on });
    changed();
  },
  async "door-remove"({ id }) {
    if (await askSure("Закрыть адрес?", "Посылки больше не придут. Записи останутся.", "Закрыть")) {
      await api("door_remove", { id: Number(id) });
      location.hash = "#/doors";
      changed();
    }
  },
};

export const DOOR_FORMS = {
  "door-map": form => attempt(async () => {
    const map = mapOf(form);
    await api("door_set", { id: draft.id, map });
    draft = { ...draft, map };
    toast("Сохранено");
    changed();
  }),
};
