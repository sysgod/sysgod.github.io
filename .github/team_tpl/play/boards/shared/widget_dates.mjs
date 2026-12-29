// A ready grid of dates to put one's own things on: hours, days, weeks, months or years, with lanes, lying or standing. It is a container,
// as lanes are: what lies on it goes along. Days are plain text and all counting is in UTC, so no time zone can move a step.
import { cellField, cellsOf, linesOf, newKey, paintOf } from "./cells.mjs";
import { fillColor, lettersOn } from "./colors.mjs";
import { roundedBox } from "./shapes.mjs";
import { clampLines, LINE_HEIGHT, measureText, wrapClamped, wrapText } from "./text.mjs";
import { dayNumber, dayText } from "./widget_timeline.mjs";

export const DATE_UNITS = { hour: "Часы", day: "Дни", week: "Недели", month: "Месяцы", year: "Годы" };
export const MOST_STEPS = 120;
// How long a step is on a new grid and how many there are, so that a sticky fits on it.
const USUAL = { hour: [160, 12], day: [160, 14], week: [240, 8], month: [240, 12], year: [320, 5] };
const HEAD = 58;
const SIDE = 164;
const LANE_TITLE = 150;
const LANE_HEAD = 48;
const LANE = 240;
const HOUR_MS = 3600000;
const DAY_MS = 86400000;
const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const FULL_MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

export const isUpright = object => object.direction === "down";
export const unitOf = object => (DATE_UNITS[object.dateUnit] ? object.dateUnit : "day");

// The step begins on a whole unit: a week on Monday, a month on its first day.
function firstMoment(object) {
  const unit = unitOf(object);
  const moment = new Date((object.start ? dayNumber(object.start) : dayNumber("2026-01-01")) * DAY_MS);
  if (unit === "hour") {
    return moment.getTime() + (object.dateHour || 0) * HOUR_MS;
  }
  if (unit === "week") {
    return moment.getTime() - (moment.getUTCDay() + 6) % 7 * DAY_MS;
  }
  return unit === "month" ? Date.UTC(moment.getUTCFullYear(), moment.getUTCMonth()) : unit === "year" ? Date.UTC(moment.getUTCFullYear(), 0)
    : moment.getTime();
}

export function momentOf(object, step) {
  const unit = unitOf(object);
  const first = firstMoment(object);
  const date = new Date(first);
  return { hour: () => first + step * HOUR_MS, day: () => first + step * DAY_MS, week: () => first + step * 7 * DAY_MS,
    month: () => Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + step), year: () => Date.UTC(date.getUTCFullYear() + step,
      0) }[unit]();
}

const dayWords = date => `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;

// The words of a step and of the group above it.
function namesOf(object, step) {
  const date = new Date(momentOf(object, step));
  const year = date.getUTCFullYear();
  const month = `${FULL_MONTHS[date.getUTCMonth()]} ${year}`;
  return {
    hour: () => ({ text: `${String(date.getUTCHours()).padStart(2, "0")}:00`, group: `${WEEKDAYS[date.getUTCDay()]}, ${dayWords(date)}` }),
    day: () => ({ text: `${date.getUTCDate()} ${WEEKDAYS[date.getUTCDay()]}`, group: month, isRest: [0, 6].includes(date.getUTCDay()) }),
    week: () => ({ text: `${dayWords(date)} - ${dayWords(new Date(date.getTime() + 6 * DAY_MS))}`, group: month }),
    month: () => ({ text: FULL_MONTHS[date.getUTCMonth()], group: String(year) }),
    year: () => ({ text: String(year), group: "" }),
  }[unitOf(object)]();
}

export const stepsOf = object => Array.from({ length: Math.max(1, Math.min(MOST_STEPS, object.dateCount || 1)) },
  (_, index) => ({ index, ...namesOf(object, index) }));

// The step a day (and an hour) belongs to, or -1 when it is outside of the grid.
export function stepAt(object, day, hour = 0) {
  const moment = dayNumber(day) * DAY_MS + hour * HOUR_MS;
  const { length } = stepsOf(object);
  if (moment < momentOf(object, 0) || moment >= momentOf(object, length)) {
    return -1;
  }
  let step = 0;
  while (step + 1 < length && momentOf(object, step + 1) <= moment) {
    step += 1;
  }
  return step;
}

export function layoutDates(object) {
  const { x, y, width, height } = object;
  const isDown = isUpright(object);
  const lanes = linesOf(object, "rows");
  const hasTitles = lanes.length > 0;
  const [left, top] = isDown ? [SIDE, hasTitles ? LANE_HEAD : 0] : [hasTitles ? LANE_TITLE : 0, HEAD];
  const list = stepsOf(object);
  const field = { x: x + left, y: y + top, width: Math.max(1, width - left), height: Math.max(1, height - top) };
  const length = (isDown ? field.height : field.width) / list.length;
  const steps = list.map(step => ({ ...step, length, ...(isDown ? { x, y: field.y + step.index * length, width: SIDE, height: length }
    : { x: field.x + step.index * length, y, width: length, height: HEAD }) }));
  const across = (isDown ? field.width : field.height) / Math.max(1, lanes.length);
  const spots = lanes.map((key, index) => {
    const text = String(cellsOf(object).get(key)?.text ?? "");
    const place = isDown ? { x: field.x + index * across, y, width: across, height: LANE_HEAD }
      : { x, y: field.y + index * across, width: LANE_TITLE, height: across };
    return { kind: "lane", key, field: cellField(key, "text"), ...place, text, size: 16, bold: true, align: "center", color: paintOf(object,
      key),
      lines: clampLines(wrapText(text, place.width - 16, 16, true).lines, Math.max(1, Math.floor((place.height - 8) / 20))) };
  });
  return { width, height, steps, spots, field, across, isDown, lanes };
}

// Where a thing of this step and lane stands.
export function placeOf(object, step, lane = 0) {
  const { field, steps, across, isDown } = layoutDates(object);
  const { length } = steps[0];
  return isDown ? { x: field.x + lane * across, y: field.y + step * length, width: across, height: length }
    : { x: field.x + step * length, y: field.y + lane * across, width: length, height: across };
}

function groupsOf(steps, isDown) {
  const groups = [];
  for (const step of steps) {
    const last = groups[groups.length - 1];
    if (last?.text === step.group) {
      last.length += step.length;
    } else {
      groups.push({ text: step.group, at: isDown ? step.y : step.x, length: step.length });
    }
  }
  return groups.filter(group => group.text);
}

export function drawDates(object, { theme, today }, { steps, spots, field, across, isDown, lanes }) {
  const { x, y, width, height } = object;
  const head = object.color ? fillColor(object.color) : theme.sheetLine;
  const letters = object.color ? lettersOn(head) : theme.ink;
  const parts = [{ path: roundedBox(x, y, width, height, 8), fill: theme.sheet }];
  const band = isDown ? [x, y, SIDE, height] : [x, y, width, HEAD];
  parts.push({ path: roundedBox(...band, 8), fill: head, opacity: object.color ? 1 : 0.55 });
  const along = step => (isDown ? [field.x, step.y, field.width, step.height] : [step.x, field.y, step.width, field.height]);
  const rest = steps.filter(step => step.isRest);
  if (rest.length) {
    parts.push({ path: rest.map(step => roundedBox(...along(step), 0)).join(""), fill: theme.sheetLine, opacity: 0.35 });
  }
  const now = today && unitOf(object) !== "hour" ? stepAt(object, today) : -1;
  if (now >= 0) {
    parts.push({ path: roundedBox(...along(steps[now]), 0), fill: theme.accent, opacity: 0.12 });
  }
  for (const spot of spots.filter(entry => entry.color)) {
    parts.push({ path: roundedBox(spot.x, spot.y, spot.width, spot.height, 2), fill: fillColor(spot.color) });
  }
  const groups = groupsOf(steps, isDown);
  const lines = [
    ...steps.slice(1).map(step => (isDown ? `M${x + 44} ${step.y}H${x + width}` : `M${step.x} ${y + 28}V${y + height}`)),
    ...groups.slice(1).map(group => (isDown ? `M${x} ${group.at}H${x + width}` : `M${group.at} ${y}V${y + height}`)),
    ...lanes.map((_, index) => (isDown ? `M${field.x + index * across} ${y}V${y + height}`
      : `M${x} ${field.y + index * across}H${x + width}`)),
    isDown ? `M${field.x} ${y}V${y + height}` : `M${x} ${field.y}H${x + width}`,
    lanes.length ? (isDown ? `M${x} ${field.y}H${x + width}` : `M${field.x} ${y}V${y + height}`) : "",
  ];
  parts.push({ path: lines.join(""), stroke: theme.sheetLine, strokeWidth: 1.5 },
    { path: roundedBox(x, y, width, height, 8), stroke: theme.sheetLine, strokeWidth: 1.5 });
  // Steps narrower than their words are named every second, third... time.
  const widest = Math.max(...steps.map(step => measureText(step.text, 13))) + 10;
  const every = isDown ? Math.ceil(20 / steps[0].length) : Math.ceil(widest / steps[0].length);
  const hasGroups = groups.length > 0;
  const named = steps.filter(step => step.index % every === 0);
  parts.push({ lines: named.map(step => (isDown ? { text: wrapClamped(step.text, SIDE - 52, 13, 1)[0], x: x + 50, y: step.y + Math.min(20,
    step.length / 2 + 5) } : { text: step.text, x: every > 1 ? step.x + 5 : step.x + step.width / 2, y: y + (hasGroups ? 47 : 36) })),
      size: 13,
  color: letters, anchor: isDown || every > 1 ? "start" : "middle" });
  if (isDown) {
    groups.forEach(group => parts.push({ lines: [{ text: wrapClamped(group.text, group.length - 8, 13, 1, true)[0], x: 0, y: 14 }],
      size: 13,
      bold: true, color: letters, anchor: "start", turn: [-90, x + 14, group.at + group.length - 6] }));
  } else {
    parts.push({ lines: groups.map(group => ({ text: wrapClamped(group.text, group.length - 12, 14, 1, true)[0], x: group.at + 8, y: y
      + 20 })),
      size: 14, bold: true, color: letters, anchor: "start" });
  }
  spots.forEach(spot => {
    const top = spot.y + (spot.height - spot.lines.length * 16 * LINE_HEIGHT) / 2;
    parts.push({ lines: spot.lines.map((text, line) => ({ text, x: spot.x + spot.width / 2, y: top + 16 * LINE_HEIGHT * (line + 0.78) })),
      size: 16, bold: true, color: spot.color ? lettersOn(fillColor(spot.color)) : theme.ink, anchor: "middle" });
  });
  return parts;
}

// ---------------------------------------------------------------- settings -> fields

// given = { unit, start, hour, count, lanes: [names], direction, color }. Of a known grid the length of a step and the lanes stay.
export function datesOf(given, known = null) {
  const unit = DATE_UNITS[given.unit] ? given.unit : known ? unitOf(known) : "day";
  const [usualLength, usualCount] = USUAL[unit];
  const count = Math.max(1, Math.min(MOST_STEPS, Math.round(given.count) || known?.dateCount || usualCount));
  const direction = given.direction || known?.direction || "right";
  const isDown = direction === "down";
  const names = given.lanes || (known ? linesOf(known, "rows").map(key => String(cellsOf(known).get(key)?.text ?? "")) : []);
  const keys = known ? linesOf(known, "rows").slice(0, names.length) : [];
  const fresh = names.length > keys.length ? [].concat(newKey("r", names.length - keys.length)) : [];
  const rows = [...keys, ...fresh];
  const before = known && layoutDates(known);
  const isSame = known && unitOf(known) === unit && isUpright(known) === isDown;
  const length = isSame ? before.steps[0].length : isDown ? Math.max(usualLength * 0.6, 60) : usualLength;
  const across = isSame ? before.across * (before.lanes.length ? 1 : 1 / Math.max(1, rows.length)) : isDown ? 260 : LANE;
  const along = Math.round(count * length);
  const wide = Math.round(Math.max(1, rows.length) * Math.max(120, across));
  const gone = known ? linesOf(known, "rows").slice(names.length) : [];
  return { dateUnit: unit, dateCount: count, direction, rows,
    ...(given.start ? { start: given.start } : {}), ...(given.hour === undefined ? {} : { dateHour: given.hour }),
    ...(given.color === undefined ? {} : { color: given.color || null }),
    ...Object.fromEntries(rows.map((key, index) => [cellField(key, "text"), names[index]])
      .filter(([name, text]) => !known || String(known[name] ?? "") !== text)),
    ...Object.fromEntries(gone.map(key => [cellField(key, "text"), null])),
    width: isDown ? SIDE + wide : (rows.length ? LANE_TITLE : 0) + along, height: isDown ? (rows.length ? LANE_HEAD : 0) + along : HEAD
      + wide };
}

export function describeDates(object) {
  const steps = stepsOf(object);
  const lanes = linesOf(object, "rows").map(key => cellsOf(object).get(key)?.text || "без названия");
  const until = dayText(Math.floor((momentOf(object, steps.length) - 1) / DAY_MS));
  const from = dayText(Math.floor(momentOf(object, 0) / DAY_MS));
  return [`${DATE_UNITS[unitOf(object)].toLowerCase()}: ${steps.length}, с ${from} по ${until}`,
    ...(lanes.length ? [`дорожки: ${lanes.join(" | ")}`] : [])];
}

// Other settings of the grid: every thing stays on its day and its lane. What has no such day or lane any more comes to stand under the
// grid, off it, so that nothing shows a wrong date. Returns the changes and how many things lost their place.
export function moveThings(before, after, things) {
  const [old, next] = [layoutDates(before), layoutDates(after)];
  const lanesBefore = linesOf(before, "rows");
  const lanesAfter = linesOf(after, "rows");
  const changes = [];
  let lost = 0;
  for (const { id, x, y, width, height } of things) {
    const [centerX, centerY] = [x + width / 2 - old.field.x, y + height / 2 - old.field.y];
    const [along, across] = old.isDown ? [centerY, centerX] : [centerX, centerY];
    const step = Math.floor(along / old.steps[0].length);
    if (step < 0 || step >= old.steps.length || across < 0) {
      // It lay on the names, not on a day: it keeps its place from the corner.
      changes.push({ id, set: { x: x - before.x + after.x, y: y - before.y + after.y } });
      continue;
    }
    const [from, until] = [momentOf(before, step), momentOf(before, step + 1)];
    const moment = from + (along / old.steps[0].length - step) * (until - from);
    const place = next.steps.findIndex(({ index }) => momentOf(after, index) <= moment && moment < momentOf(after, index + 1));
    const line = Math.min(Math.max(0, lanesBefore.length - 1), Math.floor(across / old.across));
    const lane = lanesBefore.length && lanesAfter.length ? lanesAfter.indexOf(lanesBefore[line]) : 0;
    if (place < 0 || lane < 0) {
      changes.push({ id, set: { frame: null, inCell: null, x: Math.round(after.x + lost * (width + 12)),
        y: Math.round(after.y + after.height + 64) } });
      lost += 1;
      continue;
    }
    const [start, end] = [momentOf(after, place), momentOf(after, place + 1)];
    // The middle of the thing tells its moment, so days turned into months and back into days are the same days.
    const { length } = next.steps[place];
    const nextAlong = place * length + Math.max(2, Math.min(length - 2, (moment - start) / (end - start) * length));
    const inside = lanesBefore.length ? across - line * old.across : across;
    const nextAcross = lane * next.across + (next.isDown === old.isDown ? inside : Math.min(next.across - 2,
      inside / old.across * next.across));
    changes.push({ id, set: { x: Math.round(next.field.x + (next.isDown ? nextAcross : nextAlong) - width / 2),
      y: Math.round(next.field.y + (next.isDown ? nextAlong : nextAcross) - height / 2) } });
  }
  const known = new Map(things.map(thing => [thing.id, thing]));
  return { lost, changes: changes.filter(({ id, set }) => Object.entries(set).some(([name,
    value]) => (known.get(id)[name] ?? null) !== value)) };
}
