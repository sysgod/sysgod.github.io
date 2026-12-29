// What the calendar screen knows, its words for time and its calls (spec WK-04). Every time on the screen is a wall time of cal.zone:
// "2026-12-30 14:00" or "2026-12-30"; moments (ms) are used only for "now" and for reminders.
import { call, newRequestKey } from "./api.js";
import { button, make, openDialog, toast } from "./dom.js";
import { isPhone, problemText } from "./state.js";
import * as time from "./calendar_time.js";

export const COLOURS = { blue: "Синий", green: "Зелёный", orange: "Оранжевый", purple: "Фиолетовый", red: "Красный", pink: "Розовый",
  yellow: "Жёлтый",
  brown: "Коричневый", gray: "Серый" };
export const KINDS = { meeting: "Встреча", focus: "Работа без отвлечений", away: "Меня не будет", birthday: "День рождения" };
export const ANSWERS = { yes: "Буду", maybe: "Возможно", no: "Не буду" };
export const CALLS = { none: "Без звонка", personal: "Моя ссылка", studio: "Звонок студии", link: "Другая ссылка" };
export const VIEWS = { day: "День", days: "Несколько дней", week: "Неделя", month: "Месяц", list: "Список" };
const DAY_NAMES = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
const DAY_WORDS = ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"];
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const MONTHS_OF = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

export const cal = { view: "week", day: 0, days: 7, zone: "", peek: "", data: null, work: { entries: [], problems: [] }, people: new Set(),
  names: new Map(), chosen: new Set(), open: null,
  draft: null, panel: null, marking: null, isPulled: false, redraw: () => {}, reload: async () => {}, openEntry: () => {},
    startDraft: () => {}, clockShift: 0 };

// ---------------- time in words ----------------
export const dayName = day => DAY_NAMES[time.weekdayOf(day)];
export const dayWord = day => DAY_WORDS[time.weekdayOf(day)];
export const monthOf = day => MONTHS[Number(time.dayText(day).slice(5, 7)) - 1];
export const dateNumber = day => Number(time.dayText(day).slice(8));
export const dayWords = day => `${dateNumber(day)} ${MONTHS_OF[Number(time.dayText(day).slice(5, 7)) - 1]}`;
export const nowMoment = () => Date.now() + cal.clockShift;
export const nowPlace = () => time.toWall(cal.zone, nowMoment());

export function clockWords(clock) {
  if (!cal.data?.settings.is_12_hours) {
    return clock.replace(/^0(\d)/, "$1");
  }
  const [hour, minute] = clock.split(":").map(Number);
  return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""} ${hour < 12 || hour === 24 ? "AM" : "PM"}`;
}

export function whenWords(entry) {
  const [first, last] = [time.dayNumber(entry.start), time.dayNumber(entry.end || entry.start)];
  if (entry.all_day) {
    return first === last ? `${dayWord(first)}, ${dayWords(first)}` : `${dayWords(first)} - ${dayWords(last)}`;
  }
  const clocks = `${clockWords(entry.start.slice(11))} - ${clockWords(entry.end.slice(11))}`;
  return first === last ? `${dayWord(first)}, ${dayWords(first)}, ${clocks}`
    : `${dayWords(first)} ${clockWords(entry.start.slice(11))} - ${dayWords(last)} ${clockWords(entry.end.slice(11))}`;
}

export function untilWords(moment) {
  const minutes = Math.round((moment - nowMoment()) / 60000);
  return minutes <= 0 ? "идёт сейчас" : minutes < 60 ? `через ${minutes} мин` : minutes < 1440
    ? `через ${Math.floor(minutes / 60)} ч${minutes % 60 ? ` ${minutes % 60} мин` : ""}` : "";
}
const CITIES = { "Europe/Moscow": "Москва", "Europe/Kaliningrad": "Калининград", "Europe/Samara": "Самара",
  "Asia/Yekaterinburg": "Екатеринбург", "Asia/Omsk": "Омск", "Asia/Novosibirsk": "Новосибирск",
  "Asia/Krasnoyarsk": "Красноярск", "Asia/Irkutsk": "Иркутск", "Asia/Vladivostok": "Владивосток", "Europe/Kiev": "Киев",
    "Europe/Kyiv": "Киев", "Europe/Minsk": "Минск", "Asia/Almaty": "Алматы", "Asia/Tashkent": "Ташкент",
  "Asia/Tbilisi": "Тбилиси", "Asia/Yerevan": "Ереван", "Asia/Baku": "Баку", "Europe/Istanbul": "Стамбул", "Asia/Nicosia": "Никосия",
    "Asia/Dubai": "Дубай", "Asia/Jerusalem": "Иерусалим", "Europe/Belgrade": "Белград",
  "Europe/Podgorica": "Подгорица", "Europe/Berlin": "Берлин", "Europe/Paris": "Париж", "Europe/London": "Лондон",
    "Europe/Lisbon": "Лиссабон", "Europe/Madrid": "Мадрид", "Europe/Rome": "Рим", "Europe/Prague": "Прага",
  "Europe/Warsaw": "Варшава", "Europe/Vienna": "Вена", "Europe/Riga": "Рига", "Europe/Vilnius": "Вильнюс", "Europe/Tallinn": "Таллин",
    "Europe/Helsinki": "Хельсинки", "Asia/Bangkok": "Бангкок", "Asia/Makassar": "Бали",
  "Asia/Singapore": "Сингапур", "Asia/Shanghai": "Шанхай", "Asia/Hong_Kong": "Гонконг", "Asia/Seoul": "Сеул", "Asia/Tokyo": "Токио",
    "Asia/Calcutta": "Индия", "Asia/Kolkata": "Индия", "Australia/Sydney": "Сидней",
  "America/New_York": "Нью-Йорк", "America/Chicago": "Чикаго", "America/Denver": "Денвер", "America/Los_Angeles": "Лос-Анджелес",
    "America/Toronto": "Торонто", "America/Sao_Paulo": "Сан-Паулу",
  "America/Argentina/Buenos_Aires": "Буэнос-Айрес", "America/Buenos_Aires": "Буэнос-Айрес" };
export const zoneCity = zone => CITIES[zone] || zone.split("/").pop().replace(/_/g, " ");

// ---------------- the days on the screen ----------------
export function shownDays() {
  const { settings } = cal.data || { settings: { first_day: 0, has_weekends: true, days: 3 } };
  if (cal.view === "day") {
    return [cal.day];
  }
  const count = cal.view === "days" ? cal.days : 7;
  const first = cal.view === "week" ? time.weekStart(cal.day, settings.first_day) : cal.day;
  const days = Array.from({ length: count }, (_, index) => first + index);
  return cal.view === "week" && !settings.has_weekends ? days.filter(day => time.weekdayOf(day) < 5) : days;
}

export function shownRange() {
  if (cal.view === "month") {
    const first = time.weekStart(time.dayNumber(`${time.dayText(cal.day).slice(0, 7)}-01`), cal.data?.settings.first_day || 0);
    return [first, first + 41];
  }
  if (cal.view === "list") {
    return [cal.day, cal.day + 29];
  }
  const days = shownDays();
  return [days[0], days[days.length - 1]];
}

export function stepDay(direction) {
  const text = time.dayText(cal.day);
  if (cal.view === "month") {
    const month = Number(text.slice(0, 4)) * 12 + Number(text.slice(5, 7)) - 1 + direction;
    return time.dayNumber(`${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, "0")}-01`);
  }
  return cal.day + direction * { day: 1, days: cal.days, week: 7, list: 30 }[cal.view];
}

export function titleOfRange() {
  const [first, last] = shownRange();
  const middle = cal.view === "month" ? cal.day : first;
  if (isNarrow() && cal.view !== "day") {
    const word = monthOf(middle);
    return word[0].toUpperCase() + word.slice(1);
  }
  const isTwoMonths = cal.view !== "month" && monthOf(first) !== monthOf(last);
  const name = `${monthOf(middle)}${isTwoMonths ? ` - ${monthOf(last)}` : ""} ${time.dayText(isTwoMonths ? last : middle).slice(0, 4)}`;
  const words = cal.view === "day" ? `${dayWords(cal.day)}, ${dayName(cal.day)}` : name;
  return words[0].toUpperCase() + words.slice(1);
}

// ---------------- entries ----------------
export const nameOfEntry = entry => (entry.id ? `${entry.id}|${entry.key}` : entry.source === "row" ? `row|${entry.calendar}|${entry.row}`
  : entry.source === "task" ? `task|${entry.code}` : "");
export const calendarOf = entry => cal.data.calendars.find(calendar => calendar.id === entry.calendar);
export const colourOf = entry => entry.colour || (entry.person ? "gray" : calendarOf(entry)?.colour || "blue");
export const canMove = entry => entry.isDraft || entry.source === "row" || entry.source === "task"
  || (entry.source === "event" && entry.access === "edit" && !entry.is_feed);
export const personName = id => (id === cal.data?.me ? "Вы" : cal.names.get(id)
  || cal.data?.others.find(other => other.person === id)?.name || id);
export const allEntries = () => [...cal.data.entries, ...cal.work.entries, ...cal.data.others.flatMap(other => other.entries)];

// ---------------- calls ----------------
export const problem = error => toast(problemText(error));

export async function ask(operation, given = {}) {
  return call(operation, given, newRequestKey());
}

// A change that is shown at once, then the calendar is read again: other people may have moved something too.
export async function change(operation, given, words = "", undo = null) {
  try {
    const answer = await ask(operation, given);
    await cal.reload();
    const warnings = (answer.warnings || []).map(warning => warning.text);
    const back = undo?.(answer);
    if (words || warnings.length) {
      toast([words, ...warnings].filter(Boolean).join(". "), back ? { label: "Отменить", run: back } : undefined);
    }
    return answer;
  } catch (error) {
    problem(error);
    await cal.reload();
    return null;
  }
}

// A question with two or three answers of equal weight. -> the name of the answer, "" when the window was closed: then nothing is done.
export function askChoice(title, choices, text = "") {
  return new Promise(resolve => {
    let answer = "";
    const body = make("div", { class: "dialog-body cal-scope" }, text ? make("p", { text }) : null,
      Object.entries(choices).map(([name, label]) => button(label, () => {
      answer = name;
      opened.close();
    }, { class: "quiet", data: { scope: name } })));
    const opened = openDialog(title, body, { onclose: () => resolve(answer) });
  });
}

// For a meeting that repeats: which days are meant.
export const askScope = (title, { hasOne = true } = {}) => askChoice(title,
  { ...(hasOne ? { one: "Только эту" } : {}), following: "Эту и следующие", all: "Все" });

export async function moveEntry(entry, place) {
  if (entry.isDraft) {
    cal.panel?.place?.(place);
    return null;
  }
  const given = { start: place.start, end: place.end, clock: cal.zone };
  if (entry.source === "row") {
    return change("calendar_row_set", { calendar: entry.calendar, row: entry.row, title: entry.title, ...given,
      ...(entry.has_end || entry.end !== entry.start && entry.all_day || place.isResized ? {} : { end: "" }) }, "Дата изменена");
  }
  if (entry.source === "task") {
    return change("calendar_task_set", { code: entry.code, start: place.start, clock: cal.zone }, `Срок ${entry.code} изменён`);
  }
  const scope = entry.repeats ? await askScope("Какие встречи перенести?") : undefined;
  if (scope === "") {
    cal.redraw();
    return null;
  }
  const back = { start: entry.start, end: entry.end, all_day: entry.all_day, clock: cal.zone };
  return change("calendar_change", { id: entry.id, key: entry.key, ...(scope ? { scope } : {}), ...given, all_day: place.all_day },
    "Перенесено",
    answer => (scope && scope !== "one" ? null : () => change("calendar_change",
      { id: answer.id, key: answer.key, ...(scope ? { scope } : {}), ...back }, "Возвращено")));
}

export async function removeEntry(entry) {
  const scope = entry.repeats ? await askScope("Какие встречи удалить?") : undefined;
  if (scope === "") {
    return false;
  }
  const answer = await change("calendar_remove", { id: entry.id, key: entry.key, ...(scope ? { scope } : {}) }, "Встреча удалена",
    ({ undo }) => (undo ? () => change("calendar_restore", undo, "Встреча возвращена") : null));
  return !!answer;
}

// ---------------- small pieces of forms ----------------
export const field = (label, ...inputs) => make("label", { class: "cal-field" }, make("span", { text: label }), ...inputs);
export const picker = (values, chosen, options = {}) => make("select", options, Object.entries(values).map(([value, text]) => {
  const option = make("option", { value, text });
  option.selected = String(chosen) === value;
  return option;
}));
export const tick = (label, isOn, options = {}) => make("label", { class: "cal-tick" },
  make("input", { type: "checkbox", checked: isOn, ...options }), make("span", { text: label }));
export const lengthWords = minutes => (minutes < 60 ? `${minutes} мин`
  : `${Math.floor(minutes / 60)} ч${minutes % 60 ? ` ${minutes % 60} мин` : ""}`);
export const personPicker = (people,
  options = {}) => picker(Object.fromEntries([["", "Кого?"], ...people.map(person => [person.id, person.name])]), "", options);
export const isNarrow = () => isPhone();

export const ZONES = (() => {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return ["Europe/Moscow", "Europe/Berlin", "Europe/London", "Asia/Tbilisi", "Asia/Tokyo", "America/New_York", "America/Los_Angeles",
      "UTC"];
  }
})();
export function zoneInput(value, options = {}) {
  const list = make("datalist", { id: "calZones" },
    ZONES.map(zone => make("option", { value: zone, label: `${zoneCity(zone)}, ${time.offsetText(zone, nowMoment())}` })));
  document.getElementById("calZones")?.remove();
  return make("span", { class: "cal-zone-input" },
    make("input", { list: "calZones", value, placeholder: "Город: Берлин, Tokyo", autocomplete: "off", ...options }), list);
}

// "berlin" or "берлин" is enough: the first zone whose city begins so.
export function readZone(text) {
  const own = text.trim().toLowerCase();
  const known = own && Object.keys(CITIES).find(zone => CITIES[zone].toLowerCase().startsWith(own) && time.isZone(zone));
  if (known) {
    return known;
  }
  const typed = text.trim().replace(/ /g, "_").toLowerCase();
  return !typed ? "" : ZONES.find(zone => zone.toLowerCase() === typed)
    || ZONES.find(zone => zone.split("/").pop().toLowerCase().startsWith(typed)) || (time.isZone(text.trim()) ? text.trim() : "");
}
