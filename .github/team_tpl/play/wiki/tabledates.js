// How a date of a table looks: "about Срок: day dmy; clock 12; zone Europe/Lisbon" (spec WK-02 «Колонки»). Without words it looks as in a
// text.
import { make } from "./dom.js";
import { ownDate } from "./ownclock.js";
import { dateWords } from "./render.js";
import { zoneShift } from "./tabledata.js";

export const DAY_LOOKS = { "": "Коротко: 28 дек.", full: "Полностью: 28 декабря 2026", dmy: "28.12.2026", mdy: "12/28/2026",
  ymd: "2026-12-28",
  relative: "Через 3 дня, вчера" };
export const CLOCK_LOOKS = { "": "14:00", 12: "2:00 PM", 24: "14:00, всегда с нулём" };
// The zones people here ask for first; any other name of a zone can be typed.
export const ZONES = ["Europe/Moscow", "Europe/Lisbon", "Europe/London", "Europe/Berlin", "Europe/Kyiv", "Asia/Tbilisi", "Asia/Almaty",
  "Asia/Dubai",
  "Asia/Tokyo", "Asia/Shanghai", "America/New_York", "America/Los_Angeles", "America/Sao_Paulo", "UTC"];
export const zoneName = zone => zone.split("/").pop().replace(/_/g, " ");
const DAY_MS = 86400000;
const FORMS = { full: { day: "numeric", month: "long", year: "numeric" }, dmy: { day: "2-digit", month: "2-digit", year: "numeric" } };

function relativeDay(date) {
  const now = new Date();
  const days = Math.round((date - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY_MS);
  const [unit, size] = Math.abs(days) < 14 ? ["day", 1] : Math.abs(days) < 60 ? ["week", 7] : Math.abs(days) < 700 ? ["month", 30.44]
    : ["year", 365.25];
  return new Intl.RelativeTimeFormat("ru", { numeric: "auto" }).format(Math.round(days / size), unit);
}

function dayWords(day, look) {
  const date = new Date(`${day}T00:00:00Z`);
  if (look === "ymd") {
    return day;
  }
  if (look === "mdy") {
    return `${day.slice(5, 7)}/${day.slice(8, 10)}/${day.slice(0, 4)}`;
  }
  return look === "relative" ? relativeDay(date) : date.toLocaleDateString("ru-RU", { ...FORMS[look], timeZone: "UTC" });
}

function clockWords(time, clock) {
  if (!time || clock !== "12") {
    return time;
  }
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

function momentWords(text, about) {
  const [day, time = ""] = text.split(" ");
  const words = about.day ? dayWords(day, about.day) : dateWords(day);
  return `${words}${time ? ` ${clockWords(time, String(about.clock || ""))}` : ""}`;
}

// The same moment on the clock of the reader: "у вас 28 дек. 17:00".
function readersTime(text, zone) {
  const wall = Date.parse(`${text.replace(" ", "T")}:00Z`);
  const here = ownDate(wall - zoneShift(zone, wall));
  return here.toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

// A date of a total in the look of its column.
export const dateWordsOf = (cell, column) => cell.split(" → ").map(part => momentWords(part, column.about || {})).join(" → ");

export function dateNodes(cell, about = {}) {
  const [period, remind] = String(cell).split(" ⏰");
  const parts = period.split(" → ");
  const words = `${parts.map(part => momentWords(part, about)).join(" → ")}${remind ? " ⏰" : ""}`;
  const hasZone = about.zone && /\d:\d/.test(period);
  const title = hasZone ? `У вас ${parts.filter(part => part.includes(":")).map(part => readersTime(part, about.zone)).join(" → ")}`
    : about.day === "relative" ? period : null;
  return [make("span", { text: words, title }), hasZone ? make("small", { class: "soft zone", text: ` ${zoneName(about.zone)}`, title })
    : null]
    .filter(Boolean);
}
