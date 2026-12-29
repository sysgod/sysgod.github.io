// How often a record comes back: the words for a rule and the window for an unusual one. The rules themselves:
// Tools/Tracker/core/repeat.mjs.
import { plural, shortDate } from "tracker/base";
import { ask, option } from "tracker/dialogs";

export const REPEAT_LABEL = { "": "не повторять", daily: "каждый день", weekdays: "по рабочим дням", weekly: "каждую неделю",
  monthly: "каждый месяц", yearly: "каждый год" };

export const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const UNITS = { days: ["день", "дня", "дней"], weeks: ["неделю", "недели", "недель"], months: ["месяц", "месяца", "месяцев"] };
const DAY_NAMES = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const WHICH = [["", "–"], ["1", "Первый"], ["2", "Второй"], ["3", "Третий"], ["4", "Четвёртый"], ["last", "Последний"],
  ["last day", "Последний день месяца"]];

function readRule(rule) {
  const until = rule.match(/ until (\S+)$/)?.[1] || "";
  const rest = rule.replace(/ until \S+$/, "");
  return { base: rest.replace(/ after close$/, ""), isAfterClose: rest.endsWith(" after close"), until };
}

function baseText(base) {
  const [kind, first, second] = base.split(" ");
  if (kind === "every") {
    return `раз в ${plural(Number(first), ...UNITS[second])}`;
  }
  if (kind === "week") {
    return `по дням: ${first.split(",").map(day => WEEKDAYS[day - 1]).join(", ")}`;
  }
  if (kind === "month") {
    const which = WHICH.find(([value]) => value === (second === "day" ? "last day" : first))[1].toLowerCase();
    return second === "day" ? which : `каждый месяц, ${which} ${WEEKDAYS[DAY_NAMES.indexOf(second)]}`;
  }
  return REPEAT_LABEL[base];
}

export function repeatText(rule) {
  const { base, isAfterClose, until } = readRule(rule);
  return `${baseText(base)}${isAfterClose ? ", от дня закрытия" : ""}${until ? `, до ${shortDate(until)}` : ""}`;
}

export const repeatOptions = rule => [...Object.keys(REPEAT_LABEL).map(name => option(name, REPEAT_LABEL[name], rule)),
  ...(rule && !(rule in REPEAT_LABEL) ? [option(rule, repeatText(rule), rule)] : []),
  option("custom", "по-своему…", "")];

const EVERY_OF = { daily: [1, "days"], weekly: [1, "weeks"], monthly: [1, "months"], yearly: [12, "months"] };

export async function askRepeat(rule = "") {
  const { base, isAfterClose, until } = readRule(rule);
  const [kind, first, second] = base.split(" ");
  const [count, unit] = kind === "every" ? [Number(first), second] : EVERY_OF[base] || [2, "weeks"];
  const values = await ask({ title: "Повторять", fields: [{ name: "count", title: "Раз в", type: "number", value: count },
    { name: "unit", title: "", options: [["days", "дней"], ["weeks", "недель"], ["months", "месяцев"]], value: unit },
    { name: "days", title: "Или по дням недели", type: "checks", options: WEEKDAYS.map((name, index) => [String(index + 1), name]),
      value: kind === "week" ? first.split(",") : base === "weekdays" ? ["1", "2", "3", "4", "5"] : [] },
    { name: "which", title: "Или раз в месяц", options: WHICH, value: kind === "month" ? second === "day" ? "last day" : first : "" },
    { name: "weekday", title: "День недели", options: DAY_NAMES.map((name, index) => [name, WEEKDAYS[index]]), value: kind === "month"
      && second !== "day" ? second : "mon" },
    { name: "isAfterClose", title: "Считать от дня закрытия, а не от срока", type: "flag", value: isAfterClose },
    { name: "until", title: "До какого дня (пусто = всегда)", type: "date", value: until }] });
  if (!values) {
    return null;
  }
  const chosen = values.days.length ? `week ${values.days.join(",")}` : values.which === "last day" ? "month last day"
    : values.which ? `month ${values.which} ${values.weekday}` : `every ${Math.round(Number(values.count))} ${values.unit}`;
  return `${chosen}${values.isAfterClose ? " after close" : ""}${values.until ? ` until ${values.until}` : ""}`;
}
