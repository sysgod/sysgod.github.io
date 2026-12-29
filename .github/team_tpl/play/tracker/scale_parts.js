// What the load, the plan of people and the comparison share: the address with its settings, the scale, the head of columns, bars over the columns.
import { addDays, dayNumber, fromIso, html, isoDate, shortDate } from "tracker/base";
import { state } from "tracker/api";
import { option } from "tracker/dialogs";

const PHONE_WIDTH = 860;
const COLUMN_COUNT = { day: [7, 14], week: [3, 6], month: [3, 6] };
const SCALE_LABEL = { day: "по дням", week: "по неделям", month: "по месяцам" };

export const isNarrow = () => innerWidth < PHONE_WIDTH;
export const countFor = scale => COLUMN_COUNT[scale][isNarrow() ? 0 : 1];
export const listOf = text => text ? text.split(",").filter(Boolean) : [];

// The address of the same page with some settings changed; an empty value takes the setting out.
export function placeWith(page, filter, changes = {}) {
  const entries = Object.entries({ ...filter, ...changes }).filter(([, value]) => value !== "" && value !== undefined && value !== null);
  const query = new URLSearchParams(entries).toString();
  return `#/${page}${query ? `?${query}` : ""}`;
}

// One select that changes one setting of the address.
export function settingSelect({ page, filter, name, title, options, chosen }) {
  const rest = placeWith(page, filter, { [name]: "" });
  return html`<select data-goto="${rest}${rest.includes("?") ? "&" : "?"}${name}=" data-setting="${name}" aria-label="${title}">
    ${options.map(([key, text]) => option(key, text, chosen ?? filter[name] ?? ""))}</select>`;
}

export const scaleSelect = (page, filter, usual) => settingSelect({ page, filter, name: "scale", title: "Масштаб", options: Object.entries(SCALE_LABEL),
  chosen: filter.scale || usual });

function stepped(from, scale, count) {
  if (scale !== "month") {
    return addDays(from, count * (scale === "week" ? 7 : 1));
  }
  const day = fromIso(from);
  return isoDate(new Date(day.getFullYear(), day.getMonth() + count, 1));
}

export function rangeHead(page, filter, { columns, scale }) {
  const from = columns[0].start;
  return html`<div class="calendarhead"><a class="ghost" href="${placeWith(page, filter, { from: stepped(from, scale, -columns.length) })}" aria-label="Раньше">‹</a>
    <h2>${shortDate(from)} – ${shortDate(columns.at(-1).end)}</h2>
    <a class="ghost" href="${placeWith(page, filter, { from: stepped(from, scale, columns.length) })}" aria-label="Позже">›</a>
    <a class="ghost" href="${placeWith(page, filter, { from: "" })}">Сегодня</a></div>`;
}

const MONTH_NAME = new Intl.DateTimeFormat("ru", { month: "short", year: "numeric" });
const WEEKDAY_NAME = new Intl.DateTimeFormat("ru", { weekday: "short" });

export function columnTitle({ start }, scale) {
  if (scale === "month") {
    return MONTH_NAME.format(fromIso(start));
  }
  return scale === "day" ? `${WEEKDAY_NAME.format(fromIso(start))} ${shortDate(start)}` : shortDate(start);
}

// Two weeks of days stand side by side: the month is said on its first day only, the heading above names both ends.
function headTitle({ start }, scale) {
  const isMonthOpen = Number(start.slice(8)) === 1;
  return scale !== "day" || isMonthOpen ? columnTitle({ start }, scale) : `${WEEKDAY_NAME.format(fromIso(start))} ${Number(start.slice(8))}`;
}

const covers = (row, column) => row.start_date <= column.end && row.end_date >= column.start;

export const headCells = ({ columns, scale, holidays = [] }) => columns.map(column => {
  const free = holidays.filter(row => covers(row, column));
  const isNow = column.start <= isoDate(new Date()) && column.end >= isoDate(new Date());
  return html`<th class="${isNow ? "nowcolumn" : ""}" title="${columnTitle(column, scale)}">${headTitle(column, scale)}${free.length ? html` <span class="freeday" title="${free.map(row => row.title || "Выходной").join(", ")}">вых.</span>` : ""}</th>`;
});

// Days off of a person in this column: the word stands in the cell, not only a colour.
export const awayIn = (away, person, column) => away.find(row => row.person === person && covers(row, column));

// ---------------------------------------------------------------- bars over the columns

// The columns are equally wide and hold a different number of days (a month): the place is counted column by column.
export function placeOf(columns, day) {
  const number = dayNumber(day);
  const index = columns.findIndex(column => day <= column.end);
  if (index < 0) {
    return 100;
  }
  const first = dayNumber(columns[index].start);
  const length = dayNumber(columns[index].end) - first + 1;
  return (index + Math.max(0, number - first) / length) / columns.length * 100;
}

// The other way: a share of the width -> the number of the day.
export function dayAt(columns, share) {
  const place = Math.min(Math.max(share, 0), 0.99999) * columns.length;
  const column = columns[Math.floor(place)];
  const first = dayNumber(column.start);
  return first + Math.floor((place - Math.floor(place)) * (dayNumber(column.end) - first + 1));
}

function inLanes(bars) {
  const ends = [];
  return bars.map(bar => {
    const free = ends.findIndex(end => end < bar.start);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = bar.end;
    return { ...bar, lane };
  });
}

// bars: [{id, start, end, title, hint, tone, href, isLocked}]. Dragging is in strip_drag.js; a tap does `act` with data-id.
export function strips({ columns, bars, kind, act }) {
  const [first, last] = [columns[0].start, columns.at(-1).end];
  const shown = inLanes(bars.filter(bar => bar.start <= last && bar.end >= first).sort((left, right) => left.start.localeCompare(right.start)));
  const lanes = Math.max(1, ...shown.map(bar => bar.lane + 1));
  return html`<div class="strips" data-columns="${JSON.stringify(columns)}" style="--lanes:${lanes};--columns:${columns.length}">${shown.map(bar => {
    const from = placeOf(columns, bar.start < first ? first : bar.start);
    const to = placeOf(columns, addDays(bar.end > last ? last : bar.end, 1));
    return html`<button type="button" class="strip ${bar.tone || ""}" data-strip="${bar.id}" data-strip-kind="${bar.isLocked ? "" : kind}" data-act="${act}" data-id="${bar.id}"
      data-start="${bar.start}" data-end="${bar.end}" style="left:${from}%;width:${Math.max(1, to - from)}%;--lane:${bar.lane}" title="${bar.hint}">
      ${bar.isLocked ? "" : html`<i data-side="first"></i>`}<span>${bar.title}</span>${bar.isLocked ? "" : html`<i data-side="last"></i>`}</button>`;
  })}</div>`;
}

export const numberFields = () => [...new Set(state.start.projects.flatMap(project => (project.custom_fields || []).filter(field => field.type === "number").map(field => field.name)))];
