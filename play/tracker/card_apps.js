// Apps of the studio: the catalogue with the switch per project, and on the card of a record their block, button, window and search. What an app
// answers is words and links only: it is drawn by us, never as markup.
import { changed } from "tracker/hooks";
import { html, toast } from "tracker/base";
import { api, attempt, isOwner, projectTitle, state } from "tracker/api";
import { ask, askSure, showOnce } from "tracker/dialogs";

export const loadApps = () => api("card_apps");
const partWords = (parts, all) => parts.map(part => all[part]).join(", ");

export function appsView({ apps, parts }) {
  return html`<div class="overview"><section class="panelbox"><h3>Приложения студии</h3><p>Своя программа на карточке записи: показывает сборку, деньги рекламы, отзывы. Приложение узнаёт только о записях тех проектов, где стоит.</p>
      ${isOwner() ? html`<button type="button" class="primary" data-act="cardapp-new">Добавить приложение</button>` : ""}</section>
    ${apps.map(app => html`<section class="panelbox"><div class="ru-head"><h3>${app.title}</h3>${app.enabled ? "" : html`<span class="ru-mark">выключено</span>`}</div><p>${app.about}</p><p class="muted">${app.host}: ${partWords(app.parts, parts)}</p>
      ${app.projects.length ? html`<p>Стоит: ${app.projects.map(projectTitle).join(", ")}</p>` : html`<p class="muted">Пока нигде не стоит.</p>`}<div class="actions"><button type="button" class="ghost" data-act="cardapp-put" data-id="${app.id}">Поставить в проект</button>
      ${app.projects.length ? html`<button type="button" class="ghost" data-act="cardapp-out" data-id="${app.id}">Убрать из проекта</button>` : ""}${isOwner() ? html`<button type="button" class="ghost" data-act="cardapp-edit" data-id="${app.id}">Изменить</button>
      <button type="button" class="ghost danger" data-act="cardapp-remove" data-id="${app.id}">Убрать из студии</button>` : ""}</div></section>`)}
    ${apps.length ? "" : html`<p class="muted">Приложений пока нет.</p>`}
    ${isOwner() ? html`<details class="panelbox"><summary>Что должно уметь приложение</summary><p>Отвечать на POST с JSON {event, item, person, values, text}. Подпись X-Studio-Signature проверяется ключом приложения.</p>
      <pre class="dv-code">block  → {"title": "Сборка 41", "lines": [{"name": "Состояние", "text": "готова", "link": "https://…"}]}
press  → {"text": "Пошло"} или {"fields": [{"name": "branch", "title": "Ветка", "type": "select", "options": ["main"]}]}
send   → {"text": "Готово"}
search → {"found": [{"title": "Сборка 40", "link": "https://…"}]}</pre></details>` : ""}</div>`;
}

const askApp = (app, parts) => ask({ title: app ? "Изменить приложение" : "Новое приложение", fields: [{ name: "title", title: "Название", value: app?.title, required: true }, { name: "about", title: "Что делает", value: app?.about },
  { name: "url", title: "Адрес программы", value: app?.url, required: true, hint: "https://…" }, { name: "parts", title: "Что умеет", type: "checks", options: Object.entries(parts), value: app?.parts || ["block"] },
  { name: "button", title: "Слова кнопки", value: app?.button }, { name: "enabled", title: "Включено", type: "flag", value: app ? !!app.enabled : true }] });

async function moveApp(id, extra, off) {
  const app = extra.apps.find(entry => entry.id === id);
  const choice = state.start.projects.filter(project => project.status === "active" && app.projects.includes(project.key) === off);
  const values = await ask({ title: off ? "Убрать из проекта" : "Поставить в проект", text: off ? "" : `${app.title} (${app.host}) узнаёт номер, название, состояние и поля записи, когда её откроют.`, button: off ? "Убрать" : "Поставить",
    fields: [{ name: "project", title: "Проект", options: choice.map(project => [project.key, project.title]) }] });
  if (values) {
    await api("card_app_put", { id, project: values.project, off });
    changed();
  }
}

// ---------------------------------------------------------------- the card

const pressOf = (app, act, words) => html`<button type="button" class="ghost" data-card="${act}" data-app="${app.id}" data-code="${app.code}">${words}</button>`;

export const cardApps = ({ item, apps = [] }) => (apps.length && !item.private ? html`${apps.map(given => ({ ...given, code: item.code })).map(app => html`<section data-app-box="${app.id}" data-code="${item.code}" data-parts="${app.parts.join(",")}"><h3>${app.title}</h3>
  <div data-app-block>${app.parts.includes("block") ? html`<p class="muted">Спрашиваю…</p>` : ""}</div>
  ${app.links.map(link => html`<div class="linkline"><a class="grow" href="${link.link}" target="_blank" rel="noopener noreferrer">${link.title}</a><button type="button" class="ghost small" data-card="app-unlink" data-app="${app.id}" data-code="${item.code}" data-link="${link.id}">Отвязать</button></div>`)}
  <div class="actions">${app.parts.includes("button") ? pressOf(app, "app-press", app.button || app.title) : ""}${app.parts.includes("search") ? pressOf(app, "app-search", "Найти и привязать") : ""}</div></section>`)}` : "");

// The block of an app comes after the card is drawn: a slow program never holds the card.
const seen = new Map();
export function fillApps(layer) {
  for (const box of layer.querySelectorAll("[data-app-box]")) {
    const place = box.querySelector("[data-app-block]");
    if (!box.dataset.parts.split(",").includes("block")) {
      continue;
    }
    const name = `${box.dataset.appBox}/${box.dataset.code}`;
    const kept = seen.get(name);
    const asked = kept && Date.now() - kept.time < 60000 ? kept.answer : api("card_app_ask", { id: Number(box.dataset.appBox), code: box.dataset.code, event: "block" }).catch(error => ({ error: error.message }));
    seen.set(name, { time: kept?.answer === asked ? kept.time : Date.now(), answer: asked });
    asked.then(answer => {
      place.innerHTML = (answer.error ? html`<p class="muted">${answer.error}</p>` : html`${answer.title ? html`<b>${answer.title}</b>` : ""}${answer.text ? html`<p>${answer.text}</p>` : ""}${answer.lines.map(line => html`<div class="linkline"><span
        class="grow">${line.name ? html`<span class="muted">${line.name}:</span> ` : ""}${line.link ? html`<a href="${line.link}" target="_blank" rel="noopener noreferrer">${line.text || line.link}</a>` : line.text}</span></div>`)}`).text;
    });
  }
}

async function press({ app, code }) {
  const id = Number(app);
  let answer = await api("card_app_ask", { id, code, event: "press" });
  // Up to three windows one after another: the app asks, the person answers.
  for (let turn = 0; turn < 3 && answer.fields.length; turn++) {
    const values = await ask({ title: answer.title || "Приложение спрашивает", text: answer.text, button: "Отправить", fields: answer.fields });
    if (!values) {
      return;
    }
    answer = await api("card_app_ask", { id, code, event: "send", values });
  }
  seen.delete(`${app}/${code}`);
  toast(answer.text || "Готово");
  changed();
}

async function search({ app, code }) {
  const id = Number(app);
  const asked = await ask({ title: "Что найти?", button: "Найти", fields: [{ name: "text", title: "Слова", required: true }] });
  if (!asked) {
    return;
  }
  const { found } = await api("card_app_ask", { id, code, event: "search", text: asked.text });
  if (!found.length) {
    toast("Ничего не нашлось", { bad: true });
    return;
  }
  const chosen = await ask({ title: "Что привязать", button: "Привязать", fields: [{ name: "place", title: "Нашлось", options: found.map((entry, index) => [String(index), entry.title]) }] });
  if (chosen) {
    await api("card_app_link", { id, code, ...found[Number(chosen.place)] });
    changed();
  }
}

export const APP_CARD_ACTIONS = {
  "app-press": press,
  "app-search": search,
  async "app-unlink"({ app, code, link }) {
    await api("card_app_link", { id: Number(app), code, remove: Number(link) });
    changed();
  },
};

export const APP_ACTIONS = {
  "cardapp-new": (_, { extra }) => attempt(async () => {
    const values = await askApp(null, extra.parts);
    if (values) {
      const { secret } = await api("card_app_save", values);
      showOnce("Ключ подписи", "Дай его программе: им она проверит X-Studio-Signature. Показан один раз.", secret);
      changed();
    }
  }),
  "cardapp-edit": ({ id }, { extra }) => attempt(async () => {
    const values = await askApp(extra.apps.find(app => app.id === Number(id)), extra.parts);
    if (values) {
      await api("card_app_save", { id: Number(id), ...values });
      changed();
    }
  }),
  "cardapp-put": ({ id }, { extra }) => moveApp(Number(id), extra, false),
  "cardapp-out": ({ id }, { extra }) => moveApp(Number(id), extra, true),
  async "cardapp-remove"({ id }) {
    if (await askSure("Убрать приложение из студии?", "Оно пропадёт со всех карточек, его привязки сотрутся.", "Убрать")) {
      await api("card_app_remove", { id: Number(id) });
      changed();
    }
  },
};
