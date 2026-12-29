// The first days of a new person and the way back (block W): steps with their marks, crumbs of what was open, the trash of everything.
import { changed } from "tracker/hooks";
import { ago, html, plural } from "tracker/base";
import { api, canEdit, isOwner, personName, projectTitle, state } from "tracker/api";
import { empty } from "tracker/views";

// ---------------------------------------------------------------- where to begin

const STEPS = [["card", "Заполни карточку: фото, чем занят, часы", "#/account?part=card", ({ card }) => !!(card?.photo || card?.about)], ["look", "Выбери вид: тема, плотность, меню", "#/look", () => Object.keys(state.start.prefs || {}).length > 0], ["project", "Открой проект и положи его в избранное", "#/projects", () => (state.start.stars || []).length > 0],
  ["record", "Заведи первую запись: клавиша N", "#/all/list", ({ made }) => made > 0], ["words", "Напиши слова под записью, позови кого-нибудь через @", "#/all/list", ({ words }) => words > 0], ["notices", "Реши, какие вести и куда приходят", "#/notices", ({ care }) => care],
  ["keys", "Посмотри клавиши: нажми ?", "#/help", () => (state.start.prefs?.trials || []).includes("keys_seen") || localStorage.getItem("studio_keys_seen") === "1"]];

export async function loadSteps() {
  const [{ people }, year, care] = await Promise.all([api("directory", { person: state.start.me.person }), api("my_year"), api("notice_care")]);
  const plain = JSON.stringify({ push: care.care.push, off: care.care.off, daily: care.care.daily.on, telegram: care.care.telegram.on });
  return { card: people[0], made: year.made, words: year.words, care: plain !== JSON.stringify({ push: { on: true, off: [] }, off: [], daily: false, telegram: false }) || care.browsers > 0 };
}

export function stepsView(extra) {
  const done = STEPS.filter(([, , , isDone]) => isDone(extra)).length;
  return html`<div class="overview"><section class="panelbox"><h2>С чего начать</h2><p class="muted">Сделано ${done} из ${STEPS.length}. Отметки ставятся сами.</p><progress max="${STEPS.length}" value="${done}" aria-label="Сделано ${done} из ${STEPS.length}"></progress>
    ${STEPS.map(([, title, hash, isDone]) => html`<a class="wk-step ${isDone(extra) ? "wk-stepdone" : ""}" href="${hash}"><span aria-hidden="true">${isDone(extra) ? "☑" : "☐"}</span> <span class="grow">${title}</span>${isDone(extra) ? html`<span class="muted">сделано</span>` : ""}</a>`)}</section></div>`;
}

// ---------------------------------------------------------------- crumbs

const trail = [];
const nameOf = (hash, title) => ({ hash, title: title.replace(/^\(\d+\)\s*/, "").replace(/ · Трекер$/, "") });

export function remember() {
  const hash = location.hash || "#/my";
  if (hash.startsWith("#/item/")) {
    return;
  }
  const now = nameOf(hash, document.title);
  const known = trail.findIndex(entry => entry.title === now.title);
  if (known >= 0) {
    trail.splice(known);
  }
  trail.push(now);
  trail.splice(0, Math.max(0, trail.length - 4));
}

// While a page is loading it is not in the trail yet: then the last place is a place before, too.
const before = () => trail.at(-1)?.hash === (location.hash || "#/my") ? trail.slice(0, -1) : trail.slice(-3);
export const crumbs = () => before().length ? html`<nav class="wk-crumbs notpaper" aria-label="Где я был"><button type="button" class="ghost icon" data-act="go-back" title="Назад" aria-label="Назад">‹</button><button type="button" class="ghost icon" data-act="go-on" title="Вперёд" aria-label="Вперёд">›</button>
  ${before().map(entry => html`<a href="${entry.hash}">${entry.title}</a><span aria-hidden="true">›</span>`)}</nav>` : "";

// ---------------------------------------------------------------- the trash of everything

const KIND_WORDS = { chart: "График", goal: "Цель", rule: "Правило", form: "Форма", letter: "Письмо", news: "Новость", portfolio: "Портфель", field: "Поле", page: "Страница", sheet: "Лист графиков", template: "Шаблон", project: "Проект" };

export async function loadTrash({ loadItems }) {
  const [{ items }, { projects }, more, pages] = await Promise.all([loadItems({ trashed: true }), api("projects", { trashed: true }), state.start.has_work ? api("trash_things") : { things: [] }, state.start.has_work ? api("pages", { scope: "trash" }) : { pages: [] }]);
  return { items, projects, things: more.things, days: more.days || 0, thing_days: more.thing_days || 0, pages: pages.pages };
}

const leftOf = (days, time) => days ? Math.max(0, Math.ceil(days - (Date.now() - time) / 86400000)) : null;
const leftWords = (days, time) => leftOf(days, time) === null ? "" : html` · <span class="${leftOf(days, time) < 4 ? "late" : "muted"}">исчезнет через ${plural(leftOf(days, time), "день", "дня", "дней")}</span>`;

export function trashView({ items, projects, things = [], pages = [], days = 0, thing_days: thingDays = 0 }) {
  if (!items.length && !projects.length && !things.length && !pages.length) {
    return empty("Корзина пуста", "Удалённое лежит здесь, пока владелец не удалит его навсегда.");
  }
  return html`<div class="list"><p class="muted">${days || thingDays ? `Хранится: записи ${days ? plural(days, "день", "дня", "дней") : "без срока"}, остальное ${thingDays ? plural(thingDays, "день", "дня", "дней") : "без срока"}.` : "Срок хранения не задан: удалённое лежит, пока владелец не удалит его навсегда."}</p>
    ${projects.map(project => html`<div class="trashline"><b>Проект ${project.title}</b>
    <button type="button" class="ghost" data-act="project-restore" data-key="${project.key}">Вернуть с записями</button></div>`)}
    ${things.map(thing => html`<div class="trashline"><span class="code">${KIND_WORDS[thing.kind] || thing.kind}</span><span class="rowtitle">${thing.title}</span><span class="muted">${thing.project ? `${projectTitle(thing.project)}, ` : ""}удалил(а) ${personName(thing.author.split("@")[0])}, ${ago(thing.created)}${leftWords(thingDays, thing.created)}</span>
      <button type="button" class="ghost" data-act="thing-return" data-id="${thing.id}">Вернуть</button></div>`)}
    ${pages.map(page => html`<div class="trashline"><span class="code">Страница</span><span class="rowtitle">${page.title}</span><span class="muted">удалено ${ago(page.trashed)}</span><button type="button" class="ghost" data-act="page-back" data-id="${page.id}">Вернуть</button></div>`)}
    ${items.map(item => html`<div class="trashline"><span class="code">${item.code}</span><span class="rowtitle">${item.title}</span>
    <span class="muted">удалил ${item.trashed_by}, ${ago(item.trashed)}${leftWords(days, item.trashed)}</span>
    ${canEdit() ? html`<button type="button" class="ghost" data-act="restore" data-code="${item.code}">Вернуть</button>` : ""}
    ${isOwner() ? html`<button type="button" class="ghost danger" data-act="purge" data-code="${item.code}">Удалить навсегда</button>` : ""}</div>`)}</div>`;
}

export const STEP_ACTIONS = {
  "go-back": () => history.back(),
  "go-on": () => history.forward(),
  async "thing-return"({ id }) {
    await api("trash_thing_return", { id: Number(id) });
    changed();
  },
};
