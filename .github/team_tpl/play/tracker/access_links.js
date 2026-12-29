// A project by an address, only to look at: making and closing addresses, and the page an outsider sees (#/shared/<secret>). Server:
// core/share_links.mjs.
import { addDays, ago, dayNumber, html, icon, isoDate, plural, shortDate, toast } from "tracker/base";
import { api, canEdit, personName, projectTitle, state } from "tracker/api";
import { empty } from "tracker/views";
import { ask, askSure, showOnce } from "tracker/dialogs";
import { addressOf, lineOf, thenChanged } from "tracker/access_kit";

const VIEWS = [["list", "Список"], ["board", "Доска"], ["calendar", "Календарь"], ["bars", "Полосы"]];
const AUDIENCE = { any: "любой, у кого она есть", studio: "только свои, после входа" };
const isLinksOff = () => state.start.studio.features_off.includes("links");
const wasOpened = link => (link.last_used ? `открывали ${ago(link.last_used)}` : "ещё не открывали");

// ---------------------------------------------------------------- the addresses of one project

export function linksBox({ links, project }) {
  if (!canEdit()) {
    return "";
  }
  return html`<section class="panelbox"><h3>Ссылки для просмотра</h3><p class="muted">Открывают без входа: названия, состояние и сроки.
    Людей, текстов и номеров
    записей там нет.</p>${links.map(link => lineOf(html`<b>${link.label || "Без имени"}</b> <span class="muted">${link.views.map(view =>
    VIEWS.find(([name]) => name === view)[1].toLowerCase()).join(", ")}<br>Откроет ${AUDIENCE[link.audience]}, ${wasOpened(link)}, автор
      ${personName(link.author)}</span>`,
  [["link-look", "Глазами гостя", { id: link.id }], ["link-refresh", "Новый адрес", { id: link.id }],
    ["link-close", "Закрыть", { kind: "project", id: link.id }, "ghost danger"]]))}
    ${isLinksOff() ? html`<p class="muted">Владелец студии выключил ссылки наружу.</p>`
      : html`<button type="button" class="primary" data-act="link-make"
      data-project="${project}">${icon("link", 16)} Новая ссылка</button>`}</section>`;
}

const showLink = key => showOnce("Ссылка для просмотра", "Скопируй её сейчас: второй раз адрес не покажется, можно только сделать новый.",
  addressOf(`#/shared/${key}`));

// ---------------------------------------------------------------- everything that is open to the outside

const KIND_TITLE = { project: "Проект по ссылке", plan: "Сроки по ссылке", form: "Форма без входа" };

export function openLinksPart({ links }) {
  return html`<section class="panelbox"><h3>Что открыто без входа</h3><p class="muted">Все адреса студии, по которым видно что-то без входа
    в трекер.</p>
    ${links.length ? links.map(link => lineOf(html`<b>${KIND_TITLE[link.kind]}</b> «${projectTitle(link.project)}» ${link.label}<br><span
      class="muted">автор
      ${personName(link.author)} ${link.created ? ago(link.created) : ""}${link.kind === "form" ? ""
        : `, ${wasOpened(link)}`}${link.audience === "studio" ? ", только для своих" : ""}</span>`,
    [["link-close", "Закрыть", { kind: link.kind, id: link.id }, "ghost danger"]]))
      : html`<p class="muted">Таких адресов нет.</p>`}</section>`;
}

export const LINK_ACTIONS = {
  "link-make": thenChanged(async ({ project }) => {
    const values = await ask({ title: "Ссылка для просмотра", button: "Сделать", fields: [{ name: "label", title: "Кому она",
      hint: "Чтобы узнать её в списке" },
      { name: "views", title: "Что показать", type: "checks", options: VIEWS, value: VIEWS.map(([name]) => name) },
      { name: "audience", title: "Кто откроет", options: Object.entries(AUDIENCE) }] });
    if (!values) {
      return false;
    }
    showLink((await api("project_link_make", { project, ...values })).key);
    return true;
  }),
  "link-refresh": thenChanged(async ({ id }) => {
    if (!await askSure("Сделать новый адрес?", "Старый сразу перестанет открываться у всех, кому его дали.", "Сделать")) {
      return false;
    }
    showLink((await api("project_link_refresh", { id: Number(id) })).key);
    return true;
  }),
  "link-close": thenChanged(async ({ kind, id }) => {
    if (!await askSure("Закрыть ссылку?", kind === "form" ? "Форма перестанет приниматься. Включить её снова можно в «Формах» проекта."
      : "Она сразу перестанет открываться.",
      "Закрыть")) {
      return false;
    }
    await api("link_close", { kind, id });
    toast("Закрыто");
    return true;
  }),
  async "link-look"({ id }) {
    const seen = await api("project_link_view", { id: Number(id) });
    const window_ = Object.assign(document.createElement("dialog"), { className: "dialog lookbox" });
    window_.innerHTML = html`<div class="lookhead"><b>Так это видит гость</b><button type="button" class="icon ghost"
      aria-label="Закрыть">${icon("close")}</button></div>
      <div class="lookbody">${sharedPage(seen)}</div>`.text;
    window_.querySelector(".lookhead button").addEventListener("click", () => window_.close());
    window_.addEventListener("close", () => window_.remove());
    document.body.append(window_);
    listenShared(window_.querySelector(".lookbody"), seen);
    window_.showModal();
  },
};

// ---------------------------------------------------------------- what an outsider sees

export const loadShared = ({ id }) => api("shared_project", { key: id || "" });

const dates = item => (item.due_date ? `${item.start_date && item.start_date !== item.due_date ? `${shortDate(item.start_date)} – `
  : ""}${shortDate(item.due_date)}` : "");
const isLate = item => !item.is_done && item.due_date && item.due_date < isoDate(new Date());
const card = item => html`<div class="sharedcard ${item.is_done ? "isdone" : ""}"><span>${item.is_milestone ? "◆ " : ""}${item.title}</span>
  <span class="muted">${item.state}${dates(item) ? html`, <span class="${isLate(item) ? "late" : ""}">${dates(item)}</span>`
    : ""}</span></div>`;

function groupsOf(items, names, field) {
  return names.map(name => [name, items.filter(item => item[field] === name)]).filter(([, rows]) => rows.length);
}

const sharedList = ({ items, sections }) => groupsOf(items, [...sections, ""], "section").map(([name,
  rows]) => html`<section class="group"><h3>${name || "Без раздела"}
  <span class="count">${rows.length}</span></h3>${rows.map(card)}</section>`);

const sharedBoard = ({ items }) => html`<div class="board">${groupsOf(items, [...new Set(items.map(item => item.state))],
  "state").map(([name, rows]) => html`<section
  class="column"><h3>${name} <span class="count">${rows.length}</span></h3><div class="tiles">${rows.map(card)}</div></section>`)}</div>`;

let month = isoDate(new Date()).slice(0, 7);

function sharedCalendar({ items }) {
  const first = `${month}-01`;
  const shift = (new Date(`${first}T00:00:00`).getDay() + 6) % 7;
  const days = Array.from({ length: 42 }, (_, index) => addDays(first, index - shift));
  const title = new Date(`${first}T00:00:00`).toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
  return html`<div class="calendarhead"><button type="button" class="ghost" data-month="-1"
    aria-label="Раньше">‹</button><h2>${title}</h2><button type="button" class="ghost"
    data-month="1" aria-label="Позже">›</button></div><div class="calendar">${["Пн", "Вт", "Ср", "Чт", "Пт", "Сб",
      "Вс"].map(name => html`<div
    class="weekday">${name}</div>`)}${days.map(day => html`<div class="day ${day.startsWith(month) ? ""
      : "other"}"><span class="muted">${Number(day.slice(8))}</span>
    ${items.filter(item => item.due_date === day).map(item => html`<span class="chip t-task ${item.is_done ? "closed"
      : ""}" title="${item.title}">${item.title}</span>`)}</div>`)}</div>`;
}

function sharedBars({ items }) {
  const rows = items.filter(item => item.due_date).map(item => ({ ...item, from: item.start_date || item.due_date }));
  if (!rows.length) {
    return empty("Дат пока нет", "Полосы появятся, когда у записей будут сроки.");
  }
  const first = rows.map(item => item.from).sort()[0];
  const last = rows.map(item => item.due_date).sort().at(-1);
  const length = dayNumber(last) - dayNumber(first) + 1;
  const place = day => (dayNumber(day) - dayNumber(first)) / length * 100;
  return html`<div class="sharedbars"><div class="barends
    muted"><span>${shortDate(first)}</span><span>${shortDate(last)}</span></div>${rows.map(item => html`<div class="sharedbar"><span
    class="${item.is_done ? "isdone" : ""}">${item.title}</span><i><b class="${item.is_milestone ? "diamond" : ""} ${isLate(item)
      ? "islate" : ""}" title="${dates(item)}"
    style="left:${place(item.from)}%;width:${Math.max((dayNumber(item.due_date) - dayNumber(item.from) + 1) / length * 100,
      1)}%"></b></i></div>`)}</div>`;
}

const DRAW = { list: sharedList, board: sharedBoard, calendar: sharedCalendar, bars: sharedBars };
let chosen = "list";

export function sharedPage(shared) {
  const view = shared.views.includes(chosen) ? chosen : shared.views[0];
  return html`<div class="shared"><h1>${shared.title}</h1><p class="muted">Только просмотр, ${plural(shared.items.length, "запись",
    "записи", "записей")}, всегда свежее</p>
    <div class="filters flat">${VIEWS.filter(([name]) => shared.views.includes(name)).map(([name,
      title]) => html`<button type="button" class="chipbutton ${name === view ? "on"
      : ""}" data-look="${name}">${title}</button>`)}</div>${shared.items.length ? DRAW[view](shared) : empty("Здесь пока пусто",
      "Записи появятся сами, ссылка та же.")}</div>`;
}

export function listenShared(root, shared) {
  root.onclick = event => {
    const button = event.target.closest(".shared [data-look], .shared [data-month]");
    if (button) {
      chosen = button.dataset.look || chosen;
      if (button.dataset.month) {
        const [year, number] = month.split("-").map(Number);
        month = isoDate(new Date(year, number - 1 + Number(button.dataset.month), 1)).slice(0, 7);
      }
      root.querySelector(".shared").outerHTML = sharedPage(shared).text;
    }
  };
}
