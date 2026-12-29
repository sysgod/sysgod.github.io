// Days in words: «завтра», «через 3 дня», «в пятницу», «5 марта» -> 2027-03-05, and back.
const DAY_MS = 86400000;
const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const WEEKDAYS = ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"];
const SHORT_DAYS = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
const NEAR = { "сегодня": 0, "завтра": 1, "послезавтра": 2, "вчера": -1, "позавчера": -2 };
const UNIT_DAYS = { "д": 1, "н": 7 };

const numberOf = day => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const textOf = number => new Date(number * DAY_MS).toISOString().slice(0, 10);
const isReal = text => !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) && textOf(numberOf(text)) === text;

export function dayInWords(day, today = "") {
  const [year, month, number] = day.split("-").map(Number);
  const near = today ? Object.entries(NEAR).find(([, shift]) => numberOf(today) + shift === numberOf(day)) : null;
  return near ? near[0] : `${number} ${MONTHS[month - 1]}${today.slice(0, 4) === String(year) ? "" : ` ${year}`}`;
}

function addMonths(day, count) {
  const [year, month, number] = day.split("-").map(Number);
  const last = new Date(Date.UTC(year, month - 1 + count + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + count, Math.min(number, last))).toISOString().slice(0, 10);
}

// Returns the day or "" when these words name no day.
export function dayFromWords(words, today) {
  const text = words.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
  if (!text) {
    return "";
  }
  const now = numberOf(today);
  if (Object.hasOwn(NEAR, text)) {
    return textOf(now + NEAR[text]);
  }
  const later = text.match(/^через (?:(\d{1,3}) )?(д|н|м|г)[а-я]*$/);
  if (later) {
    const count = Number(later[1] || 1);
    return UNIT_DAYS[later[2]] ? textOf(now + count * UNIT_DAYS[later[2]]) : addMonths(today, count * (later[2] === "г" ? 12 : 1));
  }
  const weekday = text.replace(/^(в|во) /, "").replace(/^следующ[а-я]+ /, "");
  const isNext = /следующ/.test(text);
  const index = weekday.length > 1 ? Math.max(SHORT_DAYS.indexOf(weekday), WEEKDAYS.findIndex(name => name.replace(/ё/g, "е") === weekday
    || (weekday.length > 3 && name.slice(0, -1) === weekday.slice(0, -1)))) : -1;
  if (index >= 0) {
    const current = (new Date(now * DAY_MS).getUTCDay() + 6) % 7;
    return textOf(now + ((index - current + 7) % 7 || 7) + (isNext && index > current ? 7 : 0));
  }
  const whole = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dotted = text.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2}|\d{4}))?$/);
  const named = text.match(/^(\d{1,2}) ([а-я]{3,})(?: (\d{4}))?$/);
  const month = named ? MONTHS.findIndex(name => name.startsWith(named[2].slice(0, 3))) + 1 : dotted ? Number(dotted[2]) : 0;
  if (whole) {
    return isReal(text) ? text : "";
  }
  const found = named || dotted;
  if (!found || !month || month > 12) {
    return "";
  }
  const given = found[3] ? (found[3].length === 2 ? `20${found[3]}` : found[3]) : "";
  const make = year => `${year}-${String(month).padStart(2, "0")}-${found[1].padStart(2, "0")}`;
  const day = make(given || today.slice(0, 4));
  // «5 марта» said in December is the next March.
  const wanted = !given && isReal(day) && numberOf(day) < now - 60 ? make(Number(today.slice(0, 4)) + 1) : day;
  return isReal(wanted) ? wanted : "";
}
