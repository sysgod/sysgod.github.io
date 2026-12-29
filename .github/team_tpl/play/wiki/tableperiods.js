// Dates of rows for the calendar and the timeline: from when to when a row lies, and its new cells after it was moved or stretched.
import { plainValue } from "./tabledata.js";

export const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
export const SHORT_MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
export const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const DAY_MS = 86400000;
const DAY_MINUTES = 1440;
const DATED = /^\d{4}-\d{2}-\d{2}/;

const twoDigits = number => String(number).padStart(2, "0");
export const dayKey = date => `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
// Days since 1970: 2026-12-29 -> 20816; a clock adds a part of a day.
export const numberOf = key => Math.round(Date.parse(`${key.slice(0, 10)}T00:00:00Z`) / DAY_MS);
export const keyOf = number => new Date(Math.floor(number) * DAY_MS).toISOString().slice(0, 10);
export const weekdayOf = number => (Math.floor(number) + 3) % 7;
const minutesOf = text => {
  const [, hours, minutes] = text.match(/^\d{4}-\d{2}-\d{2}[ T](\d{2}):(\d{2})/) || [];
  return hours === undefined ? null : Number(hours) * 60 + Number(minutes);
};
export const momentOf = text => numberOf(text) + (minutesOf(text) || 0) / DAY_MINUTES;
const clockText = minutes => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
export function writeMoment(moment, hasClock) {
  const all = Math.round(moment * DAY_MINUTES);
  return `${keyOf(Math.floor(all / DAY_MINUTES))}${hasClock ? ` ${clockText(all % DAY_MINUTES)}` : ""}`;
}

export const columnBy = (table, name) => table.columns.find(column => column.name.toLowerCase() === String(name || "").toLowerCase());
export const isMovable = grid => grid.canEdit && columnBy(grid.table, grid.view.date)?.type === "date";

// { start, end } as day keys with first and last in parts of days, or null. The end stands in the same cell or in the column named by
// "end".
export function periodOf(grid, row) {
  const column = columnBy(grid.table, grid.view.date);
  const text = column ? String(plainValue(grid.read(row, column)) ?? "") : "";
  const [start, own = ""] = text.split(" → ");
  if (!DATED.test(start)) {
    return null;
  }
  const ending = columnBy(grid.table, grid.view.end);
  const other = ending ? String(plainValue(grid.read(row, ending)) ?? "") : "";
  const found = [other, own].find(value => DATED.test(value)) || "";
  const end = found && momentOf(found) >= momentOf(start) ? found : start;
  const first = momentOf(start);
  const endMinutes = minutesOf(end);
  // A day without a clock lasts until its end; a moment without an end is one hour long.
  const last = endMinutes === null ? numberOf(end) + 1 : end === start ? first + 60 / DAY_MINUTES : momentOf(end);
  return { start: start.slice(0, 10), end: end.slice(0, 10), first, last, clock: minutesOf(start) === null ? "" : start.slice(11, 16) };
}

// "2026-12-29 10:00" moved by days or by parts of a day; a day without a clock gets one only when it moves by hours.
function moved(text, days) {
  const minutes = minutesOf(text);
  if (minutes === null && Number.isInteger(days)) {
    return keyOf(numberOf(text) + days) + text.slice(10);
  }
  return writeMoment(momentOf(text) + days, true);
}

// New cells of a row moved by some days or with a new end: times and reminders of the cell stay.
export function shifted(grid, row, startShift, endShift) {
  const { table, view } = grid;
  const column = columnBy(table, view.date);
  const cell = row.cells[table.columns.indexOf(column)];
  const [period, remind = ""] = cell.split(" ⏰");
  const [start, own = ""] = period.split(" → ");
  const ending = columnBy(table, view.end);
  const other = ending?.type === "date" ? row.cells[table.columns.indexOf(ending)] : "";
  const values = {};
  const next = moved(start, startShift);
  if (ending?.type === "date" && (other || endShift !== startShift)) {
    values[ending.name] = moved(other || start.slice(0, 10), endShift);
  }
  const hasOwnEnd = ending?.type !== "date" && (own || endShift !== startShift);
  // A bar of whole days that is stretched by hours ends where its last day ends.
  const base = own || (minutesOf(start) === null ? start.slice(0, 10) : moved(start, 60 / DAY_MINUTES));
  const end = hasOwnEnd ? moved(!Number.isInteger(endShift) && minutesOf(base) === null ? keyOf(numberOf(base) + 1) : base, endShift) : "";
  const isLonger = end && momentOf(end) > momentOf(next);
  values[column.name] = `${next}${isLonger ? ` → ${end}` : ""}${remind ? ` ⏰${remind}` : ""}`;
  return values;
}
