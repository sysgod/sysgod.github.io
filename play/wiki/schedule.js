// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// "every 2 weeks on Пн, Ср at 10:00 from 2026-12-29 zone Europe/Lisbon": when rules, templates and columns work by themselves.
// Shared with the page. Without a zone the clock is the studio's.
import { STUDIO_OFFSET_MS, zoneShift } from "./tabledata.js";

const DAY_MS = 86400000;
const LONGEST_LOOK_DAYS = 3700;
const DAY_NAMES = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const UNITS = { day: "day", days: "day", week: "week", weeks: "week", month: "month", months: "month", year: "year", years: "year" };
export const UNIT_WORDS = { day: "день", week: "неделю", month: "месяц", year: "год" };
const EVERY = /^every\s+(?:(\d+)\s+)?(days?|weeks?|months?|years?)(?:\s+on\s+(.+?))?(?:\s+at\s+(\d{1,2}:\d{2}))?(?:\s+from\s+(\d{4}-\d{2}-\d{2}))?(?:\s+zone\s+(\S+))?$/i;

export const isEvery = text => /^every\s/i.test(String(text).trim());

// { count, unit, days (0 = Monday), dates (of a month), yearDay "03-15", at "09:00", from, zone }
export function parseEvery(text) {
  const match = String(text).trim().match(EVERY);
  if (!match) {
    throw new Error("Расписание пишется так: every day at 09:00, every 2 weeks on Пн, Ср at 10:00, every month on 1, every year on 03-15");
  }
  const unit = UNITS[match[2].toLowerCase()];
  const words = (match[3] || "").split(",").map(word => word.trim()).filter(Boolean);
  const plan = { count: Math.max(1, Number(match[1]) || 1), unit, days: [], dates: [], yearDay: "", at: (match[4] || "09:00").padStart(5,
    "0"),
    from: match[5] || "", zone: match[6] || "" };
  if (Number(plan.at.slice(0, 2)) > 23 || Number(plan.at.slice(3)) > 59) {
    throw new Error(`Нет времени «${plan.at}»`);
  }
  if (unit === "week") {
    plan.days = words.map(word => DAY_NAMES.findIndex(name => name.toLowerCase() === word.toLowerCase()));
  } else if (unit === "month") {
    plan.dates = words.map(Number);
  } else if (unit === "year") {
    [plan.yearDay = ""] = words;
  }
  if (plan.days.includes(-1) || plan.dates.some(date => !(date >= 1 && date <= 31)) || (plan.yearDay
    && !/^\d{2}-\d{2}$/.test(plan.yearDay))) {
    throw new Error(`Непонятный день «${match[3]}»: у недели Пн, Вт, Ср, Чт, Пт, Сб, Вс, у месяца число от 1 до 31, у года 03-15`);
  }
  if (plan.zone) {
    zoneShift(plan.zone, 0);
  }
  return plan;
}

export function writeEvery({ count = 1, unit, days = [], dates = [], yearDay = "", at = "09:00", from = "", zone = "" }) {
  const on = unit === "week" ? days.map(day => DAY_NAMES[day]).join(", ") : unit === "month" ? dates.join(", ") : unit === "year" ? yearDay
    : "";
  return `every ${count > 1 ? `${count} ${unit}s` : unit}${on ? ` on ${on}` : ""} at ${at}${from ? ` from ${from}` : ""}${zone ? ` zone ${zone}` : ""}`;
}

export function everyWords(text) {
  const plan = parseEvery(text);
  const on = plan.unit === "week" ? plan.days.map(day => DAY_NAMES[day]).join(", ") : plan.unit === "month"
    ? plan.dates.map(date => `${date}-го`).join(", ")
    : plan.yearDay.split("-").reverse().join(".");
  const base = plan.count > 1 ? `каждые ${plan.count} ${{ day: "дн.", week: "нед.", month: "мес.", year: "г." }[plan.unit]}`
    : `${plan.unit === "week" ? "каждую" : "каждый"} ${UNIT_WORDS[plan.unit]}`;
  return `${base}${on ? `, ${on}` : ""} в ${plan.at}${plan.zone ? ` (${plan.zone})` : ""}`;
}

// The next moment (ms, UTC) after the given one, or null when there is none within ten years.
export function nextTime(plan, after) {
  const shiftAt = wall => (plan.zone ? zoneShift(plan.zone, wall) : STUDIO_OFFSET_MS);
  const today = Math.floor((after + shiftAt(after)) / DAY_MS);
  const fromDay = plan.from ? Date.parse(`${plan.from}T00:00:00Z`) / DAY_MS : 0;
  const base = new Date(fromDay * DAY_MS);
  const [hours, minutes] = plan.at.split(":").map(Number);
  const mondayOf = day => day - (day + 3) % 7;
  for (let day = Math.max(today, fromDay); day < today + LONGEST_LOOK_DAYS || day < fromDay + 400; day++) {
    const date = new Date(day * DAY_MS);
    const months = (date.getUTCFullYear() - base.getUTCFullYear()) * 12 + date.getUTCMonth() - base.getUTCMonth();
    const lastDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    const isFit = { day: () => (day - fromDay) % plan.count === 0,
      week: () => (plan.days.length ? plan.days : [plan.from ? (fromDay + 3) % 7 : 0]).includes((day + 3) % 7)
        && (mondayOf(day) - mondayOf(fromDay)) / 7 % plan.count === 0,
      month: () => months % plan.count === 0 && (plan.dates.length ? plan.dates : [plan.from ? base.getUTCDate() : 1])
        .some(wanted => Math.min(wanted, lastDate) === date.getUTCDate()),
      year: () => date.toISOString().slice(5, 10) === (plan.yearDay || (plan.from ? plan.from.slice(5) : "01-01"))
        && (date.getUTCFullYear() - base.getUTCFullYear()) % plan.count === 0 }[plan.unit]();
    if (isFit) {
      const wall = day * DAY_MS + (hours * 60 + minutes) * 60000;
      const moment = wall - shiftAt(wall);
      if (moment > after) {
        return moment;
      }
    }
  }
  return null;
}
