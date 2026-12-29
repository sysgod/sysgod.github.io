// The page of whoever asks: the words of the queue, articles found while typing, the questions, one's own ticket by a secret address.
// It works without signing in. The server's part: Tools/Tracker/core/service_portal.mjs.
import { changed, partsOf } from "tracker/hooks";
import { handOver } from "tracker/ai_desk";
import { debounce, html, icon, markdown, raw, shortDate, toast } from "tracker/base";
import { api, state } from "tracker/api";
import { askSure } from "tracker/dialogs";
import { takeFile } from "tracker/thing_talk";
import { messageBox } from "tracker/service_desk";
import { copyLink, press, sendParts } from "tracker/service_kit";

const doorOf = id => (/^\d{1,9}$/.test(id) ? { queue: Number(id) } : { key: id });
const FILES = "image/*,video/mp4,video/webm,video/quicktime,audio/mpeg,application/pdf,application/zip,text/plain";

// One browser has one vote about an article; the number says nothing about the person.
function readerNumber() {
  try {
    const known = localStorage.getItem("tracker.reader") || [...crypto.getRandomValues(new Uint8Array(16))].map(byte =>
      byte.toString(16).padStart(2, "0")).join("");
    localStorage.setItem("tracker.reader", known);
    return known;
  } catch {
    return "0".repeat(32);
  }
}

export const loadAsk = async ({ id, filter }) => {
  const door = doorOf(id);
  const page = await api("service_portal", door);
  return { ...page, door, id, article: filter.article ? (await api("kb_read", { id: Number(filter.article), ...door })).article : null };
};

function control(field, index) {
  const name = `own${index}`;
  const must = field.required ? raw("required") : "";
  const kinds = { select: () => html`<select name="${name}" ${must}><option value="">Выбери</option>${field.options.map(value =>
    html`<option>${value}</option>`)}</select>`,
    multi: () => html`<span class="checks">${field.options.map(value =>
      html`<label class="flag"><input type="checkbox" name="${name}" value="${value}"> ${value}</label>`)}</span>`,
    flag: () => html`<label class="flag"><input type="checkbox" name="${name}" value="да"> да</label>` };
  const type = { number: "number", percent: "number", date: "date", link: "url" }[field.type] || "text";
  return html`<div class="fieldline"><span>${field.name}${field.required ? " *" : ""}</span>${kinds[field.type]?.() ||
    html`<input type="${type}" name="${name}" maxlength="500" ${type === "number" ?
      raw("step=\"any\"") : ""} ${must} autocomplete="off">`}${field.note ? html`<small>${field.note}</small>` : ""}</div>`;
}

const articleView = ({ article, id }) => html`<article class="panelbox kb-page kb-text"><p><a href="#/ask/${id}">Назад к вопросу</a></p><h2>${article.title}</h2><div class="text">${markdown(article.body)}</div>
  <div class="actions" data-kb-vote>${press("kb-vote", "Помогло", { useful: "yes" }, "primary")}${press("kb-vote", "Не помогло",
    { useful: "no" })}</div></article>`;

function categoryOptions(categories) {
  const groups = Object.entries(Object.groupBy(categories, category => category.group || ""));
  return groups.map(([group, own]) => (group ? html`<optgroup label="${group}">${own.map(category =>
    html`<option>${category.title}</option>`)}</optgroup>` : own.map(category => html`<option>${category.title}</option>`)));
}

export function askView(extra) {
  const { queue, ours, article } = extra;
  if (article) {
    return articleView(extra);
  }
  return html`${partsOf("askPage").map(part => part.view(extra))}<form class="panelbox publicform svc-page svc-ask" data-form="svc-ask" data-tint="${queue.color}"><h2>${queue.title}</h2>${queue.hello ? html`<div class="text">${markdown(queue.hello)}</div>` : ""}
    <label class="fieldline"><span>Что случилось *</span><input name="title" required maxlength="200" autocomplete="off" data-kb-typing></label><div class="kb-found" data-kb-found aria-live="polite"></div>
    ${queue.categories.length ? html`<label class="fieldline"><span>О чём это</span><select name="category"><option value="">Не знаю</option>${categoryOptions(queue.categories)}</select></label>` : ""}
    <label class="fieldline"><span>Подробности</span><textarea name="body" rows="5" maxlength="20000"></textarea></label>${queue.fields.map(control)}<label class="fieldline"><span>Город</span><input name="city" maxlength="60" autocomplete="address-level2"></label>
    ${ours ? "" : html`<div class="two"><label class="fieldline"><span>Как тебя зовут *</span><input name="name" required maxlength="80" autocomplete="name"></label><label class="fieldline"><span>Почта *</span><input type="email" name="mail" required maxlength="200" autocomplete="email"></label></div>`}
    <label class="ghost svc-pick">${icon("clip", 16)} <span data-file-names>Приложить файлы</span><input type="file" name="files" multiple hidden accept="${FILES}"></label>
    <p class="bad" role="alert" data-form-problem></p><button class="primary">Отправить</button></form>`;
}

// Articles are looked for while the person types; the words are remembered once, when they stop.
export function askReady(extra, root) {
  const input = root.querySelector("[data-kb-typing]");
  const place = root.querySelector("[data-kb-found]");
  if (!input || !extra.bases.length) {
    return;
  }
  const look = async final => {
    const text = input.value.trim();
    const { articles } = text.length < 3 ? { articles: [] } : await api("kb_search",
      { text, ...extra.door, ...(final ? { final: true } : {}) }).catch(() => ({ articles: [] }));
    if (!final && place.isConnected) {
      place.innerHTML = articles.length ? html`<p class="muted">Возможно, ответ уже есть:</p>${articles.slice(0,
        5).map(article => html`<a href="#/ask/${extra.id}?article=${article.id}">${icon("files", 14)} ${article.title}</a>`)}`.text : "";
    }
  };
  input.addEventListener("input", debounce(() => look(false), 300));
  input.addEventListener("change", () => look(true));
}

const ticketAddress = ({ id, secret }) => `${location.origin}${location.pathname}#/myticket/${id}?key=${secret}`;

async function sendFiles(files, ticket) {
  const secret = ticket.secret ? { secret: ticket.secret } : {};
  const ids = [];
  for (const file of files) {
    ids.push(await sendParts(file, given => api("service_file_start", { id: ticket.id, ...secret, ...given }),
      ({ started, part, data }) => api("service_file_part", { id: started.id, ...secret, part, data })));
  }
  return ids;
}

const given = (form, fields) => Object.fromEntries(fields.map((field, index) => {
  const values = new FormData(form).getAll(`own${index}`).map(String).filter(Boolean);
  return [field.name, field.type === "multi" ? values : field.type === "flag" ? values.length > 0 : values[0] || ""];
}));

export const ASK_FORMS = {
  async "svc-ask"(form, { extra: { queue, door, ours } }) {
    const problem = form.querySelector("[data-form-problem]");
    const button = form.querySelector("button.primary");
    const values = Object.fromEntries([...new FormData(form)].filter(([name, value]) => typeof value === "string" &&
      !/^own\d+$/.test(name)));
    problem.textContent = "";
    button.disabled = true;
    try {
      const { files } = form.elements.files;
      const ticket = await api(ours ? "service_ask" : "service_ask_outside", { ...door, ...values, fields: given(form, queue.fields) });
      await handOver(ticket);
      const late = files.length ? await sendFiles(files, ticket).then(() => "", error => error.message) : "";
      form.innerHTML = html`<h2 class="form-sent">Заявка ${ticket.number} принята</h2><p>${ticket.thanks ||
        "Ответ появится на странице заявки."}</p>${late ? html`<p class="bad">Файл не дошёл: ${late}. Приложи его на странице заявки.</p>` : ""}
        <p><a class="primary" href="#/myticket/${ticket.id}${ticket.secret ? `?key=${ticket.secret}` : ""}">Открыть заявку</a></p>
        ${ticket.secret ? html`<p>Сохрани ссылку: другого входа к этой заявке нет.</p><p>${press("svc-copy", "Скопировать ссылку",
          { address: ticketAddress(ticket) })}</p>` : ""}`.text;
    } catch (error) {
      problem.textContent = error.message;
      button.disabled = false;
    }
  },
  async "svc-say"(form, { extra: { ticket, secret } }) {
    const files = await sendFiles(form.elements.files.files, { id: ticket.id, secret });
    await api("service_say", { id: ticket.id, ...(secret ? { secret } : {}), text: form.elements.text.value, files });
    form.reset();
    toast("Отправлено");
    again();
  },
};

// Without signing in the page has no routes of its own: another address is a new reading.
window.addEventListener("hashchange", () => {
  if (!state.start && /^#\/(ask|myticket)\//.test(location.hash)) {
    location.reload();
  }
});

// Whoever is not signed in has no news from the service: their page is read again as a whole.
const again = () => (state.start ? changed() : location.reload());

// ---------------------------------------------------------------- one's own ticket

export const loadMine = async ({ id, filter }) => ({ secret: filter.key || "",
  ...await api("service_my_ticket", { id: Number(id), ...(filter.key ? { secret: filter.key } : {}) }) });

export function mineView({ ticket, messages, files }) {
  const named = new Set(messages.flatMap(message => message.files));
  const loose = files.filter(file => !named.has(file.id));
  return html`<div class="svc-page svc-ticket svc-own"><section class="panelbox publicform" data-tint="${ticket.color}"><p class="muted">${ticket.queue_title} · ${ticket.number} · ${shortDate(new Date(ticket.created).toISOString().slice(0, 10))}</p><h2>${ticket.title}</h2>
      <p><span class="svc-state m-${ticket.means}">${ticket.state_title}</span></p>${ticket.body ?
        html`<div class="text">${markdown(ticket.body)}</div>` : ""}${loose.map(file =>
          html`<button type="button" class="ghost small" data-act="svc-file" data-id="${file.id}">${icon("clip",
            14)} ${file.name}</button>`)}</section>
    ${messages.map(message => messageBox(message, files, message.author))}
    <form data-form="svc-say" class="panelbox stack"><textarea name="text" rows="3" required aria-label="Написать" placeholder="${ticket.means === "solved" ? "Не помогло? Напиши, и заявка откроется снова" : "Написать"}"></textarea>
      <label class="ghost svc-pick">${icon("clip", 16)} <span data-file-names>Приложить файлы</span><input type="file" name="files" multiple hidden accept="${FILES}"></label>
      <div class="actions"><button class="primary">Отправить</button>${ticket.means === "solved" ? "" : press("svc-close-mine",
        "Помощь больше не нужна")}</div></form></div>`;
}

export const ASK_ACTIONS = {
  "svc-copy": ({ address }) => copyLink(address, "Ссылка скопирована"),
  "svc-file": ({ id }, { extra: { secret, queue } }) => takeFile(part => (queue?.rules ? api("thing_file",
    { id, part }) : api("service_file", { id, part, ...(secret ? { secret } : {}) }))),
  async "svc-close-mine"(_, { extra: { ticket, secret } }) {
    if (await askSure("Закрыть заявку?", "Если напишешь снова, она откроется.", "Закрыть")) {
      await api("service_close_mine", { id: ticket.id, ...(secret ? { secret } : {}) });
      again();
    }
  },
  async "kb-vote"({ useful }, { extra: { article, door = {} } }) {
    await api("kb_vote", { id: article.id, ...door, useful: useful === "yes", ...(state.start ? {} : { reader: readerNumber() }) });
    document.querySelector("[data-kb-vote]").innerHTML = html`<p>${useful === "yes" ?
      "Спасибо, рады помочь." : "Спасибо. Напиши нам, и мы разберёмся."}</p>`.text;
  },
};

export function pickedNames(input) {
  const place = input.closest(".svc-pick")?.querySelector("[data-file-names]");
  if (!place) {
    return false;
  }
  place.textContent = input.files.length ? [...input.files].map(file => file.name).join(", ") : "Приложить файлы";
  return true;
}
