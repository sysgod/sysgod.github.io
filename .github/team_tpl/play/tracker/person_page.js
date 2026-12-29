// A person (block W): the page with their work, projects, goals and days away; the small card that comes when a pointer rests on a name; how a name sounds;
// and the mark «away» wherever somebody is chosen.
import { changed } from "tracker/hooks";
import { html, icon, isoDate, plural, shortDate, toast } from "tracker/base";
import { api, attempt, canEdit, isGuest, personName, state, toBase64 } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { showActions } from "tracker/access_kit";
import { HEALTH_LABEL, row, tile } from "tracker/views";
import { showFaces } from "tracker/account";

const today = () => isoDate(new Date());

// ---------------------------------------------------------------- away

export const awayNow = person => (state.start?.away || []).find(period => period.person === person && period.start_date <= today() && period.end_date >= today());
export const awayWords = period => `нет до ${shortDate(period.end_date)}${period.note ? `, ${period.note}` : ""}${period.stand_in ? `, вместо: ${personName(period.stand_in)}` : ""}`;

// Work given to somebody who is away is not refused, only said aloud, with the one who stands in.
export function warnAway(person, code) {
  const period = person && awayNow(person);
  if (period) {
    toast(`${personName(person)}: ${awayWords(period)}`, period.stand_in && code ? { action: `Отдать: ${personName(period.stand_in)}`, onAction: () => attempt(() => api("set", { code, changes: { assignee: period.stand_in } })).then(changed) } : {});
  }
}

// Every list where a person is chosen says who is away.
export function markAway(root) {
  root.querySelectorAll("select option").forEach(entry => {
    const period = !entry.dataset.away && awayNow(entry.value);
    if (period) {
      entry.dataset.away = "1";
      entry.textContent += ` (нет до ${shortDate(period.end_date)})`;
    }
  });
}

// ---------------------------------------------------------------- the page

export const loadPerson = async ({ id }) => {
  const [page, { fields, people }] = await Promise.all([api("person_page", { person: id }), api("directory", { person: id }).catch(() => ({ fields: [], people: [] }))]);
  return { ...page, card: people[0], fields };
};

const VIEWS = { list: "Список", board: "Доска" };
let view = "list";

function weekOf(open) {
  const days = Array.from({ length: 7 }, (_, index) => { const date = new Date(); date.setDate(date.getDate() + index); return isoDate(date); });
  return html`<div class="wk-week">${days.map(day => {
    const items = open.filter(item => item.due_date === day);
    return html`<div class="${awayNowOn(open.person, day) ? "wk-off" : ""}"><b>${shortDate(day)}</b>${items.map(item => html`<a class="chip t-${item.type}" href="#/item/${item.code}">${item.title}</a>`)}</div>`;
  })}</div>`;
}
const awayNowOn = (person, day) => (state.start.away || []).some(period => period.person === person && period.start_date <= day && period.end_date >= day);

export function personView({ person, open, done, done_week: week, projects, goals, share, away = [], card, fields = [] }) {
  const isMe = person.id === state.start.me.person;
  const list = Object.assign([...open], { person: person.id });
  return html`<div class="overview"><section class="panelbox wk-person"><div class="face"><span class="photo" data-photo="${card?.photo ? person.id : ""}">${[...person.name][0]}</span><div><h2>${person.name}</h2>
      <p class="muted">${person.words ? `${person.words} · ` : ""}@${person.id}${card?.clock ? ` · у ${isMe ? "меня" : "человека"} сейчас ${card.clock}` : ""}${card?.is_working ? " · работает" : ""}</p>
      ${away.map(period => html`<p class="${period.start_date <= today() ? "late" : "muted"}">${period.start_date <= today() ? `Сейчас ${awayWords(period)}` : `Не будет ${shortDate(period.start_date)} – ${shortDate(period.end_date)}${period.note ? `, ${period.note}` : ""}`}</p>`)}</div></div>
      ${card?.about ? html`<p>${card.about}</p>` : ""}${fields.filter(field => card?.fields[field.id]).map(field => html`<p><span class="muted">${field.title}:</span> ${card.fields[field.id]}</p>`)}
      <div class="actions">${person.has_sound ? html`<button type="button" class="ghost" data-act="name-play" data-person="${person.id}">▶ Как звучит имя</button>` : ""}
        ${isMe ? html`<button type="button" class="ghost" data-act="name-set" data-words="${person.words}">Обращение и звук имени</button><a class="ghost" href="#/account?part=card">Изменить карточку</a>`
    : html`<button type="button" class="ghost" data-act="message-new" data-person="${person.id}">${icon("comment", 16)} Написать</button>`}
        ${canEdit() && !isMe ? html`<button type="button" class="ghost" data-act="person-give" data-person="${person.id}">${icon("plus", 16)} Поручить</button>` : ""}
        ${share ? html`<a class="ghost" href="#/my?of=${person.id}">Список «Мои»${share === "edit" ? ": можно раскладывать" : ""}</a>` : ""}</div></section>
    <section class="panelbox"><h3>В работе <span class="count">${open.length}</span></h3><p class="muted">За неделю сделано: ${week}</p>${weekOf(list)}
      <div class="inline">${Object.entries(VIEWS).map(([name, title]) => html`<button type="button" class="chipbutton ${view === name ? "on" : ""}" data-act="person-view" data-name="${name}">${title}</button>`)}</div>
      ${view === "board" ? html`<div class="board">${[...new Set(open.map(item => item.status))].map(status => html`<section class="column"><h3>${state.start.vocabulary.labels[status]}</h3><div class="tiles">${open.filter(item => item.status === status)
    .map(item => tile(item))}</div></section>`)}</div>` : open.map(item => row(item, { pick: false }))}</section>
    <section class="panelbox"><h3>Проекты</h3>${projects.length ? projects.map(project => html`<p><a href="#/project/${encodeURIComponent(project.key)}">${project.title}</a>${project.leads ? html` <span class="muted">ведёт</span>` : ""}</p>`) : html`<p class="muted">Нет.</p>`}</section>
    <section class="panelbox"><h3>Цели</h3>${goals.length ? goals.map(goal => html`<p><a href="#/goals?goal=${goal.id}">${goal.title}</a> <span class="muted">${HEALTH_LABEL[goal.health] || ""}</span></p>`) : html`<p class="muted">Нет.</p>`}</section>
    <section class="panelbox"><h3>Недавно сделано</h3>${done.length ? done.map(item => row(item, { pick: false })) : html`<p class="muted">Пока ничего.</p>`}</section></div>`;
}

// ---------------------------------------------------------------- the small card of a name

const HOVER_MS = 450;
let timer = 0;
let shownCard = null;
const known = new Map();

function hideCard() {
  clearTimeout(timer);
  shownCard?.remove();
  shownCard = null;
}

// The page may be drawn anew under a resting pointer: then the same name is another element at the same place.
let pointer = [0, 0];
const nameUnder = person => document.elementsFromPoint(...pointer).map(element => element.closest("[data-who]")).find(element => element?.dataset.who === person);

async function showCard(person) {
  const kept = known.get(person);
  const answer = kept && Date.now() - kept.at < 60000 ? kept.answer : await loadPerson({ id: person }).catch(() => null);
  const target = nameUnder(person);
  if (!answer || !target) {
    return;
  }
  known.set(person, { at: Date.now(), answer });
  hideCard();
  const { person: who, open, card } = answer;
  const period = awayNow(person);
  const place = Object.assign(document.createElement("div"), { className: "wk-hover", role: "tooltip" });
  const now = open.filter(item => item.status === "in_work").slice(0, 3);
  place.innerHTML = html`<div class="face"><span class="photo" data-photo="${card?.photo ? person : ""}">${[...who.name][0]}</span><div><b>${who.name}</b>${who.words ? html`<br><span class="muted">${who.words}</span>` : ""}
    <br><span class="muted">${card?.about ? card.about.slice(0, 80) : `@${person}`}</span></div></div>${period ? html`<p class="late">Сейчас ${awayWords(period)}</p>` : card?.clock ? html`<p class="muted">Сейчас ${card.clock}${card.is_working ? ", работает" : ""}</p>` : ""}
    ${now.length ? html`<p>Делает: ${now.map(item => item.title).join("; ")}</p>` : html`<p class="muted">Открыто: ${plural(open.length, "запись", "записи", "записей")}</p>`}<a href="#/person/${person}">Страница человека</a>`.text;
  document.body.append(place);
  const box = target.getBoundingClientRect();
  place.style.left = `${Math.max(8, Math.min(box.left, innerWidth - place.offsetWidth - 8))}px`;
  place.style.top = `${box.bottom + place.offsetHeight + 8 > innerHeight ? Math.max(8, box.top - place.offsetHeight - 6) : box.bottom + 6}px`;
  place.addEventListener("pointerleave", hideCard);
  shownCard = place;
  showFaces();
}

document.addEventListener("pointerover", event => {
  const target = event.target.closest?.("[data-who]");
  if (event.pointerType === "mouse" && target?.dataset.who && !isGuest() && state.start?.has_work) {
    clearTimeout(timer);
    const { who } = target.dataset;
    pointer = [event.clientX, event.clientY];
    timer = setTimeout(() => showCard(who), HOVER_MS);
  } else if (shownCard && !event.target.closest(".wk-hover")) {
    clearTimeout(timer);
    timer = setTimeout(hideCard, 250);
  } else if (!target) {
    clearTimeout(timer);
  }
});
window.addEventListener("hashchange", hideCard);
document.addEventListener("pointermove", event => { pointer = [event.clientX, event.clientY]; }, { passive: true });
document.addEventListener("keydown", event => event.key === "Escape" && hideCard());

// ---------------------------------------------------------------- how a name sounds

const LONGEST_MS = 10000;

async function recordName() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
  if (!stream) {
    toast("Браузер не дал микрофон. Разреши его и попробуй ещё раз", { bad: true });
    return null;
  }
  const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
  const parts = [];
  recorder.addEventListener("dataavailable", event => parts.push(event.data));
  recorder.start();
  const timerOfEnd = setTimeout(() => recorder.state !== "inactive" && recorder.stop(), LONGEST_MS);
  const isKept = await askSure("Скажи своё имя", "Запись идёт, до 10 секунд.", "Готово");
  clearTimeout(timerOfEnd);
  if (recorder.state !== "inactive") {
    await new Promise(resolve => {
      recorder.addEventListener("stop", resolve);
      recorder.stop();
    });
  }
  stream.getTracks().forEach(track => track.stop());
  return isKept ? new Blob(parts, { type: recorder.mimeType.split(";")[0] }) : null;
}

export const PERSON_ACTIONS = {
  "person-view"({ name }) {
    view = name;
    changed();
  },
  async "name-play"({ person }) {
    const { type, data } = await api("name_sound", { person });
    await new Audio(`data:${type};base64,${data}`).play();
  },
  "name-set": ({ words }) => showActions("Моё имя", "", [
    ["Как ко мне обращаться", async () => {
      const values = await ask({ title: "Обращение", fields: [{ name: "words", title: "Увидят рядом с именем", value: words, hint: "«она», «они», «просто Саша». Пусто = ничего" }] });
      return values ? api("my_name_set", { words: values.words }) : false;
    }],
    ["Записать, как звучит имя", async () => {
      const sound = await recordName();
      return sound ? api("my_name_set", { type: sound.type, data: toBase64(new Uint8Array(await sound.arrayBuffer())) }) : false;
    }],
    ["Убрать запись голоса", () => api("my_name_set", { data: "" })],
  ]),
  async "person-give"({ person }) {
    const values = await ask({ title: `Поручить: ${personName(person)}`, button: "Поручить", fields: [{ name: "title", title: "Что сделать", required: true }, { name: "project", title: "Проект", options: state.start.projects.filter(project => project.status === "active")
      .map(project => [project.key, project.title]) }, { name: "due_date", title: "Срок", type: "date" }] });
    if (values) {
      const { item } = await api("add", { type: "task", title: values.title, project: values.project, assignee: person, ...(values.due_date ? { due_date: values.due_date } : {}) });
      toast(`${item.code} поручена`);
      warnAway(person, item.code);
      changed();
    }
  },
};

