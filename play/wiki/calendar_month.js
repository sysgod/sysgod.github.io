// The month and the list of coming days (spec WK-04 «Вид»).
import { button, make } from "./dom.js";
import { addPointer, entryChip } from "./calendar_grid.js";
import { allEntries, cal, dateNumber, dayName, dayWord, dayWords, monthOf, nowPlace, shownRange } from "./calendar_state.js";
import * as time from "./calendar_time.js";

const byTime = (first, second) => (first.all_day === second.all_day ? (first.start < second.start ? -1 : 1) : first.all_day ? -1 : 1);
const lastDayOf = entry => time.dayNumber(entry.end) - (!entry.all_day && entry.end.slice(11) === "00:00" && entry.end !== entry.start ? 1
  : 0);
export const entriesOfDay = (entries, day) => entries.filter(entry => time.dayNumber(entry.start) <= day
  && lastDayOf(entry) >= day).sort(byTime);

export function drawMonth({ onSwipe }) {
  const { settings } = cal.data;
  const [first, last] = shownRange();
  const days = Array.from({ length: last - first + 1 }, (_, index) => first + index).filter(day => settings.has_weekends
    || time.weekdayOf(day) < 5);
  const across = settings.has_weekends ? 7 : 5;
  const entries = [...allEntries(), ...(cal.draft ? [cal.draft] : [])];
  const month = monthOf(cal.day);
  const today = nowPlace().day;
  const most = Math.max(2, Math.floor((innerHeight - 190) / 6 / 24) - 1);
  const grid = make("div", { class: `cal-month ${settings.has_week_numbers ? "has-weeks" : ""}`, data: { role: "month" } });
  grid.style.setProperty("--across", across);
  if (settings.has_week_numbers) {
    grid.append(make("span", { class: "cal-month-name" }));
  }
  days.slice(0, across).forEach(day => grid.append(make("span", { class: "cal-month-name", text: dayName(day) })));
  days.forEach((day, index) => {
    if (settings.has_week_numbers && index % across === 0) {
      grid.append(make("span", { class: "cal-week-number", text: String(time.weekNumber(day)) }));
    }
    const own = entriesOfDay(entries, day);
    const shown = own.length > most ? own.slice(0, most - 1) : own;
    const classes = ["cal-month-day", day === today ? "is-today" : "", monthOf(day) === month ? "" : "is-outside"].join(" ");
    grid.append(make("div", { class: classes, data: { day: String(day) } },
      button(String(dateNumber(day)), () => cal.show("day", day), { class: "cal-month-number",
      "aria-label": `Открыть день ${time.dayText(day)}` }),
      shown.map(entry => entryChip(entry, { class: entry.all_day ? "in-month is-whole" : "in-month", hasTime: true })),
      own.length > shown.length ? button(`ещё ${own.length - shown.length}`, () => cal.show("day", day),
        { class: "cal-more", data: { role: "more" } }) : null));
  });
  addPointer(grid, { onSwipe, isMonth: true });
  return grid;
}

export function drawList() {
  const [first, last] = shownRange();
  const entries = allEntries();
  const today = nowPlace().day;
  const list = make("div", { class: "cal-list", data: { role: "list" } });
  for (let day = first; day <= last; day++) {
    const own = entriesOfDay(entries, day);
    if (own.length || day === today) {
      list.append(make("section", {},
        make("h3", { class: day === today ? "is-today" : "",
        text: `${day === today ? "Сегодня, " : ""}${dayWord(day)}, ${dayWords(day)}` }),
        own.length ? own.map(entry => entryChip(entry, { class: "in-list", hasTime: true }))
          : make("p", { class: "soft", text: "Встреч нет" })));
    }
  }
  if (!list.children.length) {
    list.append(make("p", { class: "soft", text: "В эти дни ничего нет" }));
  }
  list.addEventListener("click", event => {
    const { entry } = event.target.closest(".cal-event") || {};
    if (entry) {
      cal.openEntry(entry, { isAdding: event.shiftKey });
    }
  });
  list.append(button("Ещё месяц", () => cal.step(1), { class: "quiet", data: { role: "later" } }));
  return list;
}
