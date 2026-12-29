// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Time of the calendar (spec WK-04): zones with their summer time, repeats (RFC 5545), free intervals. Pure functions, shared with the
// page.
//
// A moment is a number of milliseconds (UTC). A wall time is what a clock on the wall of a zone shows: "2026-12-30 14:00", a whole day is
// "2026-12-30". Days are counted from 1970-01-01 (dayNumber). test/calendar_gate.mjs compares everything here with a slow second
// calculation.
//   event = { all_day, wall, zone, minutes, days, rule, skipped: [key], extra: [key] }   key = the wall time at which an occurrence would
// begin
//   minutes: length of an event with hours; days: length of an event of whole days

export const MINUTE_MS = 60000;
export const HOUR_MS = 3600000;
export const DAY_MS = 86400000;
export const STUDIO_ZONE = "Europe/Moscow";
export const FAR = 253402300799000;            // the end of year 9999: a repeat without an end
const LOOK_AROUND_MS = 15 * HOUR_MS;           // no zone is further than 14 hours from UTC
const REMEMBER_DAYS = 4000;
const LONGEST_COUNT = 5000;
const LAST_LOOK_DAYS = 73200;                  // 200 years
export const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const DAY_CODES = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const FREQUENCIES = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];

// ---------------- days and walls ----------------
export const dayNumber = day => Math.round(Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`) / DAY_MS);
export const dayText = number => new Date(number * DAY_MS).toISOString().slice(0, 10);
export const weekdayOf = number => (((number + 3) % 7) + 7) % 7;      // 0 = Monday
export const weekStart = (number, first = 0) => number - ((weekdayOf(number) - first + 7) % 7);
const two = number => String(number).padStart(2, "0");
export const clockText = minute => `${two(Math.floor(minute / 60))}:${two(minute % 60)}`;
export const wallText = (day, minute) => `${dayText(day)} ${clockText(minute)}`;
export const isDay = text => /^\d{4}-\d{2}-\d{2}$/.test(text) && Number.isFinite(dayNumber(text)) && dayText(dayNumber(text)) === text;
export const isClock = text => /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
export const isWall = text => isDay(String(text).slice(0, 10)) && text[10] === " " && isClock(text.slice(11));
export const minuteOf = clock => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

export function readWall(text) {
  return { day: dayNumber(text), minute: text.length > 10 ? minuteOf(text.slice(11, 16)) : 0 };
}

export function addMinutes(wall, minutes) {
  const { day, minute } = readWall(wall);
  const total = day * 1440 + minute + minutes;
  return wallText(Math.floor(total / 1440), ((total % 1440) + 1440) % 1440);
}

// ISO week: the week with the first Thursday of a year is its first.
export function weekNumber(day) {
  const thursday = weekStart(day) + 3;
  const yearStart = dayNumber(`${dayText(thursday).slice(0, 4)}-01-01`);
  return Math.floor((thursday - yearStart) / 7) + 1;
}

// ---------------- zones ----------------
const formatters = new Map();
const knownDays = new Map();

function formatterOf(zone) {
  if (!formatters.has(zone)) {
    formatters.set(zone, new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric",
      day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric" }));
  }
  return formatters.get(zone);
}

export function isZone(zone) {
  try {
    formatterOf(zone);
    return typeof zone === "string" && zone.length > 0;
  } catch {
    return false;
  }
}

function measureOffset(zone, time) {
  const parts = {};
  for (const { type, value } of formatterOf(zone).formatToParts(time)) {
    parts[type] = Number(value);
  }
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(time / 1000) * 1000;
}

// How far the clock of the zone is ahead of UTC at this moment. A day without a change of the clock is measured once.
export function zoneOffset(zone, time) {
  if (zone === "UTC") {
    return 0;
  }
  const day = Math.floor(time / DAY_MS);
  if (!knownDays.has(zone)) {
    knownDays.set(zone, new Map());
  }
  const days = knownDays.get(zone);
  if (!days.has(day)) {
    if (days.size > REMEMBER_DAYS) {
      days.clear();
    }
    const first = measureOffset(zone, day * DAY_MS);
    days.set(day, first === measureOffset(zone, (day + 1) * DAY_MS) ? first : null);
  }
  return days.get(day) ?? measureOffset(zone, time);
}

// An hour that the clock skips is read as if the clock had not been moved yet, an hour that comes twice is the first of the two (RFC 5545).
export function toMoment(zone, day, minute) {
  const wall = day * DAY_MS + minute * MINUTE_MS;
  const before = zoneOffset(zone, wall - LOOK_AROUND_MS);
  const after = zoneOffset(zone, wall + LOOK_AROUND_MS);
  if (before === after || zoneOffset(zone, wall - before) === before || zoneOffset(zone, wall - after) !== after) {
    return wall - before;
  }
  return wall - after;
}

export const momentOf = (zone, wall) => {
  const { day, minute } = readWall(wall);
  return toMoment(zone, day, minute);
};

export function toWall(zone, time) {
  const local = time + zoneOffset(zone, time);
  const day = Math.floor(local / DAY_MS);
  return { day, minute: Math.floor((local - day * DAY_MS) / MINUTE_MS) };
}
export const wallOf = (zone, time) => {
  const { day, minute } = toWall(zone, time);
  return wallText(day, minute);
};

export function offsetText(zone, time) {
  const minutes = Math.round(zoneOffset(zone, time) / MINUTE_MS);
  const size = Math.abs(minutes);
  return `UTC${minutes < 0 ? "-" : "+"}${Math.floor(size / 60)}${size % 60 ? `:${two(size % 60)}` : ""}`;
}

// ---------------- repeats ----------------
const listOf = (text, low, high, name) => text.split(",").map(word => {
  const number = Number(word);
  if (!Number.isInteger(number) || !number || Math.abs(number) > high || (low > 0 && number < low)) {
    throw new Error(`Повтор: непонятное «${name}=${text}»`);
  }
  return number;
});

function readUntil(text) {
  const match = text.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/);
  if (!match || !isDay(`${match[1]}-${match[2]}-${match[3]}`)) {
    throw new Error(`Повтор: непонятный конец «${text}»`);
  }
  const day = dayNumber(`${match[1]}-${match[2]}-${match[3]}`);
  const minute = match[4] === undefined ? null : Number(match[4]) * 60 + Number(match[5]);
  return { day, minute, isUtc: match[7] === "Z" };
}

// "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5" -> { frequency, interval, count, until, days: [{ day, nth }], dates, months, yearDays,
// places, first }
const readRules = new Map();
export function parseRule(text) {
  if (readRules.has(text)) {
    return readRules.get(text);
  }
  const words = Object.fromEntries(String(text).trim().toUpperCase().replace(/^RRULE:/, "").split(";").filter(Boolean)
    .map(part => part.split(/=(.*)/s).slice(0, 2)));
  const known = ["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "BYMONTHDAY", "BYMONTH", "BYYEARDAY", "BYSETPOS", "WKST"];
  const strange = Object.keys(words).find(name => !known.includes(name));
  if (strange || !FREQUENCIES.includes(words.FREQ)) {
    throw new Error(`Такой повтор календарь не умеет: ${strange || `FREQ=${words.FREQ || ""}`}`);
  }
  const interval = words.INTERVAL === undefined ? 1 : Number(words.INTERVAL);
  const count = words.COUNT === undefined ? 0 : Number(words.COUNT);
  if (!Number.isInteger(interval) || interval < 1 || interval > 1000 || !Number.isInteger(count) || count < 0
    || (words.COUNT !== undefined && !count)) {
    throw new Error("Повтор: INTERVAL и COUNT это целые числа от 1");
  }
  const days = (words.BYDAY || "").split(",").filter(Boolean).map(word => {
    const match = word.match(/^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/);
    if (!match || (match[1] && !["MONTHLY", "YEARLY"].includes(words.FREQ))) {
      throw new Error(`Повтор: непонятный день «${word}»`);
    }
    return { day: DAY_CODES.indexOf(match[2]), nth: Number(match[1] || 0) };
  });
  const rule = { frequency: words.FREQ, interval, count, until: words.UNTIL ? readUntil(words.UNTIL) : null, days,
    dates: words.BYMONTHDAY ? listOf(words.BYMONTHDAY, -31, 31, "BYMONTHDAY") : [], months: words.BYMONTH
      ? listOf(words.BYMONTH, 1, 12, "BYMONTH") : [],
    yearDays: words.BYYEARDAY ? listOf(words.BYYEARDAY, -366, 366, "BYYEARDAY") : [],
    places: words.BYSETPOS ? listOf(words.BYSETPOS, -366, 366, "BYSETPOS") : [],
      first: Math.max(0, DAY_CODES.indexOf(words.WKST || "MO")) };
  if ((rule.yearDays.length && rule.frequency !== "YEARLY") || (rule.dates.length && rule.frequency === "WEEKLY")) {
    throw new Error("Повтор: эти слова не подходят друг к другу");
  }
  if (readRules.size > 2000) {
    readRules.clear();
  }
  readRules.set(text, rule);
  return rule;
}

export function writeRule({ frequency, interval = 1, count = 0, until = null, days = [], dates = [], months = [], yearDays = [],
  places = [], first = 0 }) {
  const compact = ({ day, minute, isUtc }) =>
    `${dayText(day).replaceAll("-", "")}${minute === null ? "" : `T${clockText(minute).replace(":", "")}00${isUtc ? "Z" : ""}`}`;
  return [`FREQ=${frequency}`, interval > 1 ? `INTERVAL=${interval}` : "", months.length ? `BYMONTH=${months.join(",")}` : "",
    yearDays.length ? `BYYEARDAY=${yearDays.join(",")}` : "", dates.length ? `BYMONTHDAY=${dates.join(",")}` : "",
    days.length ? `BYDAY=${days.map(({ day, nth }) => `${nth || ""}${DAY_CODES[day]}`).join(",")}` : "", places.length
      ? `BYSETPOS=${places.join(",")}` : "",
    count ? `COUNT=${count}` : "", until ? `UNTIL=${compact(until)}` : "", first ? `WKST=${DAY_CODES[first]}`
      : ""].filter(Boolean).join(";");
}

const partsOf = day => {
  const date = new Date(day * DAY_MS);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth(), date: date.getUTCDate() };
};
const firstOfMonth = (year, month) => Date.UTC(year, month, 1) / DAY_MS;

// The first and the last day of the period number `index` of a repeat.
function periodOf(rule, startDay, index) {
  const { year, month } = partsOf(startDay);
  const step = index * rule.interval;
  if (rule.frequency === "DAILY") {
    return [startDay + step, startDay + step];
  }
  if (rule.frequency === "WEEKLY") {
    const first = weekStart(startDay, rule.first) + step * 7;
    return [first, first + 6];
  }
  return rule.frequency === "MONTHLY" ? [firstOfMonth(year, month + step), firstOfMonth(year, month + step + 1) - 1]
    : [firstOfMonth(year + step, 0), firstOfMonth(year + step + 1, 0) - 1];
}

const isListed = (list, number, size) => list.includes(number) || list.includes(number - size - 1);

function isDayFit(rule, day, start, yearSpan) {
  const { month, date, year } = partsOf(day);
  if (rule.months.length && !rule.months.includes(month + 1)) {
    return false;
  }
  if (rule.yearDays.length && !isListed(rule.yearDays, day - yearSpan[0] + 1, yearSpan[1] - yearSpan[0] + 1)) {
    return false;
  }
  const monthStart = firstOfMonth(year, month);
  const monthEnd = firstOfMonth(year, month + 1) - 1;
  if (rule.dates.length && !isListed(rule.dates, date, monthEnd - monthStart + 1)) {
    return false;
  }
  if (rule.days.length) {
    const isWholeYear = rule.frequency === "YEARLY" && !rule.months.length;
    const [from, to] = isWholeYear ? yearSpan : [monthStart, monthEnd];
    const place = Math.floor((day - from) / 7) + 1;
    const fromEnd = -Math.floor((to - day) / 7) - 1;
    return rule.days.some(({ day: weekday, nth }) => weekday === weekdayOf(day) && (!nth || nth === place || nth === fromEnd));
  }
  if (rule.dates.length || rule.yearDays.length || rule.frequency === "DAILY") {
    return true;
  }
  if (rule.frequency === "WEEKLY") {
    return weekdayOf(day) === weekdayOf(start);
  }
  const own = partsOf(start);
  return date === own.date && (rule.frequency === "MONTHLY" || rule.months.length > 0 || month === own.month);
}

// The days of a repeat in order. The first day of the event always counts as its first occurrence, whether the rule names it or not.
function* daysOfRule(rule, startDay, fromDay, lastDay) {
  let left = rule.count || Infinity;
  if (startDay >= fromDay) {
    yield startDay;
  }
  left--;
  const longest = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[rule.frequency] * rule.interval;
  let index = rule.count ? 0 : Math.max(0, Math.floor((fromDay - startDay) / longest) - 1);
  for (; left > 0; index++) {
    const [first, last] = periodOf(rule, startDay, index);
    if (first > lastDay) {
      return;
    }
    const { year } = partsOf(first);
    const yearSpan = [firstOfMonth(year, 0), firstOfMonth(year + 1, 0) - 1];
    let days = [];
    for (let day = first; day <= last; day++) {
      if (isDayFit(rule, day, startDay, yearSpan)) {
        days.push(day);
      }
    }
    if (rule.places.length) {
      days = days.filter((_, place) => rule.places.includes(place + 1) || rule.places.includes(place - days.length));
    }
    for (const day of days) {
      if (day > startDay && left > 0) {
        left--;
        if (day >= fromDay) {
          yield day;
        }
      }
    }
  }
}

function placeAt(event, key) {
  const { day, minute } = readWall(key);
  if (event.all_day) {
    return { key, day, days: event.days, start: day * DAY_MS, end: (day + event.days) * DAY_MS };
  }
  const start = toMoment(event.zone, day, minute);
  return { key, start, end: start + event.minutes * MINUTE_MS };
}

// The first day always stands, also when somebody set a last day before it: an event must not become invisible.
function isAfterEnd(event, rule, day, place) {
  if (!rule.until || day <= readWall(event.wall).day) {
    return false;
  }
  const { day: lastDay, minute, isUtc } = rule.until;
  if (minute === null || event.all_day) {
    return day > lastDay;
  }
  return isUtc ? place.start > lastDay * DAY_MS + minute * MINUTE_MS : day * 1440 + readWall(event.wall).minute > lastDay * 1440 + minute;
}

// Occurrences that touch [from, to). Whole days are asked in days: { from, to, fromDay, toDay }, so that a day stays a day in every zone.
//   -> [{ key, start, end }], with day and days for an event of whole days
export function occurrences(event, range, limit = 3000) {
  const { day: startDay, minute } = readWall(event.wall);
  const length = event.all_day ? event.days : Math.ceil(event.minutes / 1440) + 1;
  const isInside = place => (event.all_day ? place.day < range.toDay && place.day + place.days > range.fromDay
    : place.start < range.to && (place.end > range.from || (place.end === place.start && place.start >= range.from)));
  const keyOf = day => (event.all_day ? dayText(day) : wallText(day, minute));
  if (!event.rule && !event.extra?.length) {
    const place = placeAt(event, event.wall);
    return isInside(place) ? [place] : [];
  }
  const firstDay = (event.all_day ? range.fromDay : Math.floor(range.from / DAY_MS) - 1) - length;
  const lastDay = event.all_day ? range.toDay : Math.ceil(range.to / DAY_MS) + 1;
  const skipped = new Set(event.skipped || []);
  const found = new Map();
  if (event.rule) {
    const rule = parseRule(event.rule);
    for (const day of daysOfRule(rule, startDay, firstDay, lastDay)) {
      const place = placeAt(event, keyOf(day));
      if (isAfterEnd(event, rule, day, place) || day > lastDay) {
        break;
      }
      if (isInside(place) && !skipped.has(place.key)) {
        found.set(place.key, place);
      }
      if (found.size >= limit) {
        break;
      }
    }
  }
  for (const key of [...(event.rule ? [] : [event.wall]), ...(event.extra || [])]) {
    const place = placeAt(event, key);
    if (isInside(place) && !skipped.has(key)) {
      found.set(key, place);
    }
  }
  return [...found.values()].sort((first, second) => first.start - second.start);
}

// [first moment, last moment] an event can touch: what the index of the database holds. Skipped ones are counted too: it may only be too
// wide.
export function spanOf(event) {
  const first = placeAt(event, event.wall);
  let end = first.end;
  let { start } = first;
  for (const key of event.extra || []) {
    const place = placeAt(event, key);
    start = Math.min(start, place.start);
    end = Math.max(end, place.end);
  }
  if (event.rule) {
    const rule = parseRule(event.rule);
    if ((!rule.count && !rule.until) || rule.count > LONGEST_COUNT) {
      return [start, FAR];
    }
    if (rule.until) {
      return [start, Math.max(end, (rule.until.day + 2) * DAY_MS + (first.end - first.start))];
    }
    const { day } = readWall(event.wall);
    const lastDay = day + LAST_LOOK_DAYS;
    const [last] = occurrences({ ...event, skipped: [], extra: [] }, { from: first.start, to: lastDay * DAY_MS, fromDay: day,
      toDay: lastDay }, LONGEST_COUNT)
      .slice(-1);
    end = Math.max(end, last?.end ?? end);
  }
  return [start, end];
}

// Does an occurrence with this key exist? Number of the ones before it as well: a repeat is cut in two there.
export function placeInRepeat(event, key) {
  const { day } = readWall(key);
  const { day: startDay, minute } = readWall(event.wall);
  const all = [];
  if (event.rule) {
    const rule = parseRule(event.rule);
    for (const found of daysOfRule(rule, startDay, startDay, day)) {
      const own = event.all_day ? dayText(found) : wallText(found, minute);
      if (found > day || isAfterEnd(event, rule, found, placeAt(event, own))) {
        break;
      }
      all.push(own);
    }
  } else {
    all.push(event.wall);
  }
  const index = all.indexOf(key);
  return { isThere: index >= 0 || !!event.extra?.includes(key), before: index < 0 ? all.length : index };
}

export const firstPlace = event => placeAt(event, event.wall);
export const placeOfKey = placeAt;

// The same repeat after its first day moved by some days: "every Monday" that was carried to Tuesday means every Tuesday.
export function shiftRule(text, fromDay, toDay) {
  const shift = toDay - fromDay;
  if (!text || !shift) {
    return text;
  }
  const rule = structuredClone(parseRule(text));
  const target = partsOf(toDay);
  if (rule.until && rule.until.minute === null) {
    rule.until.day += shift;
  }
  if (rule.frequency === "WEEKLY") {
    rule.days = rule.days.map(({ day }) => ({ day: (((day + shift) % 7) + 7) % 7, nth: 0 })).sort(
      (first, second) => first.day - second.day);
    rule.first = (((rule.first + shift) % 7) + 7) % 7;      // "every second week" keeps its weeks
  } else if (rule.frequency !== "DAILY") {
    if (rule.days.length === 1 && rule.days[0].nth) {
      const isLast = rule.days[0].nth === -1 && partsOf(toDay + 7).month !== target.month;
      rule.days = [{ day: weekdayOf(toDay), nth: isLast ? -1 : Math.min(5, Math.floor((target.date - 1) / 7) + 1) }];
    }
    const isLastDate = rule.dates.length === 1 && rule.dates[0] === -1 && partsOf(toDay + 1).date === 1;
    rule.dates = rule.dates.length === 1 && !isLastDate ? [target.date] : rule.dates;
    rule.months = rule.months.length === 1 ? [target.month + 1] : rule.months;
  }
  return writeRule(rule);
}

const plural = (number, one, few, many) => {
  const last = number % 10;
  const teen = Math.floor((number % 100) / 10) === 1;
  return teen || last > 4 || !last ? many : last === 1 ? one : few;
};
const NTH = { 1: "первый", 2: "второй", 3: "третий", 4: "четвёртый", 5: "пятый", [-1]: "последний", [-2]: "предпоследний" };
const MONTH_NAMES = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

export function ruleWords(text, wall = "") {
  const rule = parseRule(text);
  const { interval, days, dates, frequency } = rule;
  const [every, unit] = { DAILY: ["каждый день", ["день", "дня", "дней"]], WEEKLY: ["каждую неделю", ["неделю", "недели", "недель"]],
    MONTHLY: ["каждый месяц", ["месяц", "месяца", "месяцев"]], YEARLY: ["каждый год", ["год", "года", "лет"]] }[frequency];
  const isWorkWeek = frequency === "WEEKLY" && interval === 1 && days.map(({ day }) => day).join() === "0,1,2,3,4";
  const start = wall ? partsOf(dayNumber(wall)) : null;
  const named = days.map(({ day, nth }) => `${nth ? `${NTH[nth] || `${nth}-й`} ` : ""}${WEEKDAYS[day]}`).join(", ");
  const place = isWorkWeek ? "" : named ? `, ${named}` : dates.length
    ? `, ${dates.map(date => (date === -1 ? "последний день" : `${date}-го`)).join(", ")}`
    : frequency === "YEARLY" && start ? `, ${start.date} ${MONTH_NAMES[start.month]}` : "";
  const end = rule.count ? `, ${rule.count} ${plural(rule.count, "раз", "раза", "раз")}` : rule.until
    ? `, до ${dayText(rule.until.day).split("-").reverse().join(".")}` : "";
  return `${isWorkWeek ? "по будням" : interval > 1 ? `раз в ${interval} ${plural(interval, ...unit)}` : every}${place}${end}`;
}

// ---------------- free and busy ----------------
export function joinIntervals(intervals) {
  const joined = [];
  for (const [start, end] of [...intervals].filter(([from, to]) => to > from).sort((first, second) => first[0] - second[0])) {
    const last = joined[joined.length - 1];
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      joined.push([start, end]);
    }
  }
  return joined;
}

export function subtractIntervals(intervals, busy) {
  const taken = joinIntervals(busy);
  return joinIntervals(intervals).flatMap(([start, end]) => {
    const free = [];
    let from = start;
    for (const [busyStart, busyEnd] of taken) {
      if (busyEnd > from && busyStart < end) {
        if (busyStart > from) {
          free.push([from, busyStart]);
        }
        from = Math.max(from, busyEnd);
      }
    }
    return from < end ? [...free, [from, end]] : free;
  });
}

export const sharedIntervals = (first, second) => joinIntervals(first).flatMap(([start, end]) => joinIntervals(second)
  .map(([from, to]) => [Math.max(start, from), Math.min(end, to)]).filter(([from, to]) => to > from));

// week: { 1: [["10:00", "19:00"]], ... } with 1 = Monday; a shift that ends before it begins goes over midnight.
export function windowsOf(week, zone, fromDay, toDay, awayDays = new Set()) {
  const windows = [];
  for (let day = fromDay - 1; day < toDay; day++) {
    if (!awayDays.has(day)) {
      for (const [from, to] of week[weekdayOf(day) + 1] || []) {
        const isNight = to <= from;
        const start = toMoment(zone, day, minuteOf(from));
        const end = to === "24:00" ? toMoment(zone, day + 1, 0) : toMoment(zone, day + (isNight ? 1 : 0), minuteOf(to));
        windows.push([start, end]);
      }
    }
  }
  return joinIntervals(windows);
}

// Beginnings of meetings of this length inside free intervals, on round times of the zone's clock.
export function slotsOf(free, minutes, { step = 30, zone = "UTC", limit = 2000 } = {}) {
  const slots = [];
  for (const [start, end] of joinIntervals(free)) {
    const offset = zoneOffset(zone, start);
    for (let time = Math.ceil((start + offset) / (step * MINUTE_MS)) * step * MINUTE_MS - offset; time
      + minutes * MINUTE_MS <= end; time += step * MINUTE_MS) {
      slots.push(time);
      if (slots.length >= limit) {
        return slots;
      }
    }
  }
  return slots;
}
