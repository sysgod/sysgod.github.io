// A day said in words: «завтра», «в пятницу в 14», «следующая среда», «через 3 недели», «30 декабря 10:30», "next friday", «напомнить завтра».
import { dateWords } from "./render.js";

const DAY_MS = 86400000;
const NOON_MS = DAY_MS / 2;
const NEAR = { сегодня: 0, today: 0, завтра: 1, tomorrow: 1, послезавтра: 2, вчера: -1, yesterday: -1, позавчера: -2 };
const WEEK_DAYS = ["понедельник monday", "вторник tuesday", "среда среду wednesday", "четверг thursday", "пятница пятницу friday",
  "суббота субботу saturday", "воскресенье sunday"].map(names => names.split(" "));
const MONTHS = ["января january", "февраля february", "марта march", "апреля april", "мая may", "июня june", "июля july", "августа august",
  "сентября september", "октября october", "ноября november", "декабря december"].map(names => names.split(" "));
const REMIND = /^(?:напомн\S*|remind\S*)\s*/;
// «за 2 дня», «за час», "2 days before": how long before the day.
const BEFORE = /(?:^|\s)(?:за\s+(?:(\d{1,2})\s+)?(мин|час|дн|день|дня|недел)\S*|(\d{1,2}|an?)\s+(min|hour|day|week)\S*\s+before)$/;
const UNITS = { мин: ["m", 1], час: ["h", 1], дн: ["d", 1], день: ["d", 1], дня: ["d", 1], недел: ["d", 7], min: ["m", 1], hour: ["h", 1], day: ["d", 1], week: ["d", 7] };
const NAMES = { m: ["минуту", "минуты", "минут"], h: ["час", "часа", "часов"], d: ["день", "дня", "дней"] };
function takeBefore(words) {
  const match = words.match(BEFORE);
  const [unit, size] = UNITS[match?.[2] || match?.[4]] || [];
  return match ? { rest: words.slice(0, match.index).trim(), before: `${(Number(match[1] || match[3]) || 1) * size}${unit}` } : { rest: words, before: "" };
}
// "2d" -> «за 2 дня»
export function remindWords(remind) {
  const [, digits, unit] = remind.match(/^(\d+)([mhd])$/) || [];
  const count = Number(digits);
  if (!unit || !count) {
    return unit ? "в это время" : remind;
  }
  const last = count % 100 > 10 && count % 100 < 20 ? 0 : count % 10;
  const name = NAMES[unit][last === 1 ? 0 : last > 1 && last < 5 ? 1 : 2];
  return count === 1 ? `за ${name}` : `за ${count} ${name}`;
}
const pad = number => String(number).padStart(2, "0");
export const dayText = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const shifted = (from, days) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);

// "в 14", "14:30", "at 9" at the end of the words
function takeClock(words) {
  const match = words.match(/(?:^|\s)(?:(?:в|во|at)\s+(\d{1,2})(?::(\d{2}))?|(\d{1,2}):(\d{2}))$/);
  const hour = Number(match?.[1] ?? match?.[3]);
  const minute = Number(match?.[2] ?? match?.[4] ?? 0);
  return match && hour < 24 && minute < 60 ? { rest: words.slice(0, match.index).trim(), clock: `${pad(hour)}:${pad(minute)}` } : { rest: words, clock: "" };
}

const startsOne = (names, typed) => typed.length > 2 && names.some(name => name.startsWith(typed));

function weekDay(words, today) {
  const isNext = /^(следующ\S*|next)\s+/.test(words);
  const typed = words.replace(/^(следующ\S*|next|эт\S*|this)\s+/, "");
  if (isNext && /^(недел|week)/.test(typed)) {
    return shifted(today, 7 - (today.getDay() + 6) % 7);
  }
  if (isNext && /^(месяц|month)/.test(typed)) {
    return new Date(today.getFullYear(), today.getMonth() + 1, 1);
  }
  const index = WEEK_DAYS.findIndex(names => startsOne(names, typed));
  if (index < 0) {
    return null;
  }
  const now = (today.getDay() + 6) % 7;
  return shifted(today, isNext ? 7 - now + index : (index - now + 7) % 7 || 7);
}

function later(words, today) {
  const match = words.match(/^(?:через|in)\s+(?:(\d{1,3}|a|an)\s+)?(д|н|м|г|л|day|week|month|year)/);
  if (!match) {
    return null;
  }
  const count = Number(match[1]) || 1;
  const kind = { д: "day", н: "week", м: "month", г: "year", л: "year" }[match[2]] || match[2];
  return kind === "month" ? new Date(today.getFullYear(), today.getMonth() + count, today.getDate())
    : kind === "year" ? new Date(today.getFullYear() + count, today.getMonth(), today.getDate()) : shifted(today, count * (kind === "week" ? 7 : 1));
}

function written(words, today) {
  const full = words.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const digits = words.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2}|\d{4}))?$/);
  const named = words.match(/^(\d{1,2})\s+([a-zа-я]{3,})(?:\s+(\d{4}))?$/);
  const month = named ? MONTHS.findIndex(names => startsOne(names, named[2])) : -1;
  let parts = null;
  if (full) {
    parts = [Number(full[1]), full[2] - 1, Number(full[3])];
  } else if (digits) {
    parts = [digits[3] ? Number(digits[3].padStart(4, "20")) : 0, digits[2] - 1, Number(digits[1])];
  } else if (month >= 0) {
    parts = [Number(named[3] || 0), month, Number(named[1])];
  }
  if (!parts) {
    return null;
  }
  const date = new Date(parts[0] || today.getFullYear(), parts[1], parts[2]);
  if (date.getMonth() !== parts[1]) {
    return null;   // the 31st of a month that has none
  }
  return parts[0] || date >= today ? date : new Date(date.getFullYear() + 1, parts[1], parts[2]);
}

// -> { text: "@2026-12-30 14:00 ⏰0m", label } or null when the words name no day
export function readDateWords(typed, now = new Date()) {
  const lower = typed.toLowerCase().replace(/\s+/g, " ").trim();
  const { rest: asked, before } = takeBefore(lower);
  const isReminder = REMIND.test(asked) || !!before;
  const all = asked.replace(REMIND, "") || (isReminder ? "завтра" : "");
  const { rest, clock } = takeClock(all);
  const words = rest.replace(/^(?:в|во|на|к|on)\s+/, "");
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const near = NEAR[words] ?? Object.entries(NEAR).find(([name]) => words.length > 2 && name.startsWith(words))?.[1];
  const date = !words ? (clock ? today : null)
    : near !== undefined ? shifted(today, near) : later(words, today) || written(words, today) || weekDay(words, today);
  if (!date || Number.isNaN(date.getTime() + NOON_MS)) {
    return null;
  }
  const time = clock || (isReminder ? "10:00" : "");
  const text = `${dayText(date)}${time ? ` ${time}` : ""}`;
  return { text: `@${text}${isReminder ? ` ⏰${before || "0m"}` : ""}`,
    label: `${isReminder ? "Напомнить " : ""}${dateWords(text)}${before ? ` ${remindWords(before)}` : ""}` };
}
