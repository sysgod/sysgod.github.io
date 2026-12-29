// «Календарь»: a month or a big week of records, those of several days as one stripe; the tray of what has no date; and the file for other calendars.
import { changed, redraw } from "tracker/hooks";
import { addDays, dayNumber, fromIso, html, isoDate, raw, saveFile, shortDate } from "tracker/base";
import { api, attempt, canEdit, isClosed, personName, state } from "tracker/api";
import { localDue, momentOf } from "tracker/clock";
import { MONTHS } from "tracker/gantt";
import { weekdays, weekStart } from "tracker/look";
import { tableFields } from "tracker/table";

const LOOK_KEY = "tracker_calendar";
const look = { mode: "month", color: "type", weekends: true, tray: false, ...JSON.parse(localStorage.getItem(LOOK_KEY) || "{}") };
const keep = changes => {
  Object.assign(look, changes);
  localStorage.setItem(LOOK_KEY, JSON.stringify(look));
};
const MOST_IN_DAY = 60;
let shownDay = isoDate(new Date());

const firstOfWeek = day => addDays(day, -((fromIso(day).getDay() - weekStart() + 7) % 7));

// ---------------------------------------------------------------- colours

const TONES = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)", "var(--violet)", "var(--critical)"];
const COLORS = { type: "по типу", assignee: "по исполнителю", project: "по проекту", priority: "по приоритету", section: "по разделу" };
const colorKey = item => look.color.startsWith("own.") ? String(item.custom?.[look.color.slice(4)] ?? "") : String(item[look.color] ?? "");
const toneOf = key => !key ? "var(--line-strong)" : TONES[[...key].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 997, 7) % TONES.length];
function toneFor(item) {
  const project = look.color === "project" && state.start.projects.find(entry => entry.key === item.project)?.color;
  return look.color === "type" ? "" : raw(`style="--tone:${/^#[0-9a-f]{6}$/i.test(project || "") ? project : toneOf(colorKey(item))}"`);
}

// ---------------------------------------------------------------- one chip on one day

function chip({ item, due, start }, day, isFirst) {
  const isLast = day === due.day;
  const isLong = start < due.day;
  return html`<a class="chip t-${item.type} ${isClosed(item.status) ? "closed" : ""} ${isLong ? `wk-span ${day === start ? "wk-from" : ""} ${isLast ? "wk-to" : ""}` : ""}" ${toneFor(item)} href="#/item/${item.code}" data-code="${item.code}"
    data-drag="${item.code}" data-day="${day}" title="${item.title}${item.assignee ? `, ${personName(item.assignee)}` : ""}">${day === start || isFirst ? html`${due.time && !isLong ? html`<b>${due.time}</b> ` : ""}${item.title}${item.subtasks
    ? html` <small title="Подзадачи">☑ ${item.subtasks}</small>` : ""}` : html`&nbsp;`}${isLast && canEdit() ? html`<i class="wk-stretch" data-stretch="${item.code}" title="Тяни: срок"></i>` : ""}</a>`;
}

// A stripe keeps its line for the whole week, so it does not jump from day to day.
function linesOf(days, placed) {
  const lines = [];
  const inside = placed.filter(({ start, due }) => start <= days.at(-1) && due.day >= days[0])
    .sort((first, second) => (first.start < first.due.day ? 0 : 1) - (second.start < second.due.day ? 0 : 1) || first.start.localeCompare(second.start) || first.due.time.localeCompare(second.due.time));
  for (const entry of inside) {
    const line = lines.find(taken => days.every(day => !(day >= entry.start && day <= entry.due.day) || !taken.has(day)));
    const place = line || new Map();
    days.filter(day => day >= entry.start && day <= entry.due.day).forEach(day => place.set(day, entry));
    if (!line) {
      lines.push(place);
    }
  }
  return lines;
}

function week(days, placed, { month, today, isBig }) {
  const lines = linesOf(days, placed);
  return days.filter(day => look.weekends || ![0, 6].includes(fromIso(day).getDay())).map((day, index, seen) => {
    const cells = lines.map(line => line.get(day));
    const last = cells.findLastIndex(Boolean);
    return html`<div class="day ${isBig || day.slice(0, 7) === month ? "" : "other"} ${day === today ? "today" : ""} ${isBig ? "wk-bigday" : ""}" data-drop-field="due_date" data-drop-value="${day}" data-daybox="${day}">
      <button type="button" class="daynumber" data-act="new" data-due="${day}" title="Новая запись на ${shortDate(day)}">${Number(day.slice(8))}</button>
      ${cells.slice(0, last + 1).slice(0, MOST_IN_DAY).map(entry => entry ? chip(entry, day, day === seen[0]) : html`<span class="chip wk-gap">&nbsp;</span>`)}</div>`;
  });
}

const optionOf = (value, title, chosen) => html`<option value="${value}" ${value === chosen ? raw("selected") : ""}>${title}</option>`;

export function calendarView(items, { project = "" } = {}) {
  const isWeek = look.mode === "week";
  const month = shownDay.slice(0, 7);
  const today = isoDate(new Date());
  const start = firstOfWeek(isWeek ? shownDay : `${month}-01`);
  const count = isWeek ? 1 : [6, 5, 4].find(total => addDays(start, (total - 1) * 7).slice(0, 7) === month);
  const weeks = Array.from({ length: count }, (_, index) => Array.from({ length: 7 }, (__, day) => addDays(start, index * 7 + day)));
  const placed = items.filter(item => item.due_date).map(item => {
    const due = localDue(item);
    return { item, due, start: item.start_date && item.start_date < due.day ? item.start_date : due.day };
  });
  const without = items.filter(item => !item.due_date && !isClosed(item.status));
  const own = tableFields(project).filter(field => ["select", "person"].includes(field.type));
  const end = addDays(start, 6);
  const title = isWeek ? `${shortDate(start)} – ${shortDate(end)}` : `${MONTHS[fromIso(`${month}-01`).getMonth()]} ${month.slice(0, 4)}`;
  const names = weekdays().filter((name, index) => look.weekends || ![0, 6].includes((index + weekStart()) % 7));
  const isInside = !!state.start;
  return html`<div class="calendarhead"><button type="button" class="ghost" data-act="month" data-step="-1" aria-label="${isWeek ? "Прошлая неделя" : "Прошлый месяц"}">‹</button>
    <h2>${title}</h2>
    <button type="button" class="ghost" data-act="month" data-step="1" aria-label="${isWeek ? "Следующая неделя" : "Следующий месяц"}">›</button>
    <button type="button" class="ghost" data-act="month" data-step="0">Сегодня</button>
    ${isInside ? html`<select data-calendar="mode" aria-label="Месяц или неделя">${optionOf("month", "Месяц", look.mode)}${optionOf("week", "Неделя", look.mode)}</select>
    <select data-calendar="color" aria-label="Цвет">${Object.entries(COLORS).map(([name, words]) => optionOf(name, `Цвет ${words}`, look.color))}${own.map(field => optionOf(`own.${field.name}`, `Цвет: ${field.name}`, look.color))}</select>
    <label class="flag"><input type="checkbox" data-calendar="weekends" ${look.weekends ? raw("checked") : ""}> Выходные</label>
    <button type="button" class="ghost ${look.tray ? "on" : ""}" data-act="calendar-tray" aria-pressed="${look.tray}">Без срока: ${without.length}</button>` : html`<span class="muted">${without.length ? `Без срока: ${without.length}` : ""}</span>`}<span class="grow"></span>
    <button type="button" class="ghost" data-act="ics-save" title="Файл для Google Calendar, Outlook и телефона">Файл .ics</button>
    <button type="button" class="ghost" data-act="calendar-link" title="Сроки сами обновляются в твоём календаре">Подписаться</button></div>
    <div class="wk-calendar"><div class="calendar" style="--days:${names.length}">${names.map(name => html`<b class="weekday">${name}</b>`)}
    ${weeks.map(days => week(days, placed, { month, today, isBig: isWeek }))}</div>
    ${look.tray && isInside ? html`<aside class="wk-tray" data-drop-field="due_date" data-drop-value="" aria-label="Без срока"><h3>Без срока</h3><p class="muted">Перетащи на день, и у записи появится срок. Сюда: срок уйдёт.</p>
      ${without.slice(0, 200).map(item => html`<a class="chip t-${item.type}" ${toneFor(item)} href="#/item/${item.code}" data-code="${item.code}" data-drag="${item.code}">${item.title}</a>`)}</aside>` : ""}</div>`;
}

export function calendarChange({ dataset, type, checked, value }) {
  if (!dataset.calendar) {
    return false;
  }
  keep({ [dataset.calendar]: type === "checkbox" ? checked : value });
  redraw();
  return true;
}

// A record of several days moves with its length, whichever of its days was taken.
export function dropOnDay(finished, { items }) {
  const day = finished.zone?.dataset.dropValue;
  const item = items.find(entry => entry.code === finished.code);
  if (!finished.zone?.closest(".wk-calendar") || !item) {
    return false;
  }
  const taken = finished.source.dataset.day;
  const shift = day && taken ? dayNumber(day) - dayNumber(taken) : 0;
  const changes = !day ? { due_date: "", start_date: "" } : taken ? { due_date: addDays(item.due_date, shift), ...(item.start_date ? { start_date: addDays(item.start_date, shift) } : {}) } : { due_date: day };
  if (day && taken && !shift || !day && !item.due_date) {
    return true;
  }
  attempt(() => api("set", { code: item.code, changes })).then(changed);
  return true;
}

// An empty place of a day begins a record of that day; the chips on it stay links.
document.addEventListener("click", event => event.target.matches?.("#content [data-daybox]") && canEdit() && event.target.querySelector(".daynumber").click());

let stretched = null;
const boxUnder = event => document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-daybox]");

document.addEventListener("pointerdown", event => {
  const grip = event.target.closest?.("[data-stretch]");
  if (grip) {
    event.preventDefault();
    event.stopPropagation();
    stretched = { code: grip.dataset.stretch, start: grip.closest("[data-day]").dataset.day, day: "" };
  }
}, true);
document.addEventListener("pointermove", event => {
  const box = stretched && boxUnder(event);
  if (box) {
    document.querySelectorAll(".wk-over").forEach(place => place.classList.remove("wk-over"));
    box.classList.add("wk-over");
    stretched.day = box.dataset.daybox;
  }
});
document.addEventListener("pointerup", () => {
  const done = stretched;
  stretched = null;
  document.querySelectorAll(".wk-over").forEach(place => place.classList.remove("wk-over"));
  if (!done?.day || done.day === done.start) {
    return;
  }
  const swallow = click => {
    click.preventDefault();
    click.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 60);
  attempt(async () => {
    const { item } = await api("show", { code: done.code });
    const start = item.start_date || done.start;
    await api("set", { code: done.code, changes: done.day < start ? { start_date: done.day, due_date: done.day } : { start_date: start, due_date: done.day } });
    changed();
  });
});

// ---------------------------------------------------------------- a calendar file for Google Calendar, Outlook and phones

const icsText = text => String(text).replace(/[\\;,]/g, sign => `\\${sign}`).replace(/\r?\n/g, "\\n");

export function icsOf(items) {
  const stamp = `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const day = text => text.replaceAll("-", "");
  const events = items.filter(item => item.due_date).flatMap(item => {
    const first = item.start_date && item.start_date <= item.due_date ? item.start_date : item.due_date;
    const stampOf = (date, time) => item.time_zone ? `${new Date(momentOf(date, time, item.time_zone)).toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`
      : `${day(date)}T${time.replace(":", "")}00`;
    const begins = item.start_time && item.start_date && item.start_date <= item.due_date ? stampOf(item.start_date, item.start_time) : stampOf(item.due_date, item.due_time || "00:00");
    const time = item.due_time ? [`DTSTART:${begins}`, `DTEND:${stampOf(item.due_date, item.due_time)}`]
      : [`DTSTART;VALUE=DATE:${day(first)}`, `DTEND;VALUE=DATE:${day(addDays(item.due_date, 1))}`];
    return ["BEGIN:VEVENT", `UID:${item.code}@studio-tracker`, `DTSTAMP:${stamp}`, ...time, `SUMMARY:${icsText(`${item.code} ${item.title}`)}`, "END:VEVENT"];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Studio tracker//RU", ...events, "END:VCALENDAR", ""].join("\r\n");
}

export const CALENDAR_ACTIONS = {
  month({ step }) {
    if (step === "0") {
      shownDay = isoDate(new Date());
    } else if (look.mode === "week") {
      shownDay = addDays(shownDay, Number(step) * 7);
    } else {
      const date = fromIso(`${shownDay.slice(0, 7)}-15`);
      date.setMonth(date.getMonth() + Number(step));
      shownDay = isoDate(date);
    }
    redraw();
  },
  "calendar-tray"() {
    keep({ tray: !look.tray });
    redraw();
  },
  "ics-save": (_, { route, items }) => saveFile(`${route.project || "трекер"}.ics`, icsOf(items), "text/calendar"),
};

export function projectSoon({ soon }) {
  return html`<section class="panelbox"><h3>Ближайшие сроки</h3>${soon.length ? soon.map(item => html`<a class="soon" href="#/item/${item.code}">
      <b class="${item.due_date < isoDate(new Date()) ? "late" : ""}">${shortDate(item.due_date)}</b> ${item.title}</a>`) : html`<p class="muted">Сроков нет.</p>`}</section>`;
}
