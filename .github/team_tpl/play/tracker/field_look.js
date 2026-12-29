// A value of an own field as words, and as a control of a window: the same for records, rows of tables, projects, goals, people.
import { html, markdown, raw, shortDate } from "tracker/base";
import { personName, state } from "tracker/api";

export const TYPE_WORDS = { text: "Текст", number: "Число", money: "Сумма", percent: "Проценты", select: "Один из вариантов",
  multi: "Несколько вариантов", date: "Дата",
  person: "Человек", people: "Несколько людей", flag: "Да или нет", link: "Ссылка на страницу", formula: "Формула", reference: "Связь",
    lookup: "Значение из связанной строки",
  id: "Номер с приставкой", timer: "Сколько в этом состоянии" };
export const COUNTED = ["formula", "lookup", "id", "timer"];
export const NUMBERS = ["number", "money", "percent"];
const isEmpty = value => value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);

export function numberText(value, type, { digits, unit, currency } = {}) {
  const shown = Number(value).toLocaleString("ru-RU", digits === undefined ? { maximumFractionDigits: 2 } : { minimumFractionDigits: digits,
    maximumFractionDigits: digits });
  const ended = type === "money" ? (currency && currency !== "$" ? `${shown} ${currency}` : `$${shown}`) : type === "percent" ?
    `${shown} %` : shown;
  return unit ? `${ended} ${unit}` : ended;
}

const momentText = text => (text.length > 10 ? `${shortDate(text.slice(0, 10))} ${text.slice(11)}` : shortDate(text));
const dateText = text => String(text).split("..").map(momentText).join(" – ");

export function valueWords(field, value) {
  if (isEmpty(value)) {
    return "";
  }
  if (field.type === "timer") {
    return `${numberText(value, "", { digits: 1 })} ч`;
  }
  if (NUMBERS.includes(field.type) || (field.type === "formula" && typeof value === "number")) {
    return numberText(value, field.type, field);
  }
  if (field.type === "date" || (field.type === "formula" && /^\d{4}-\d{2}-\d{2}$/.test(value))) {
    return dateText(value);
  }
  if (field.type === "text" && field.rich) {
    return value.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`#>]+/g, "").trim();
  }
  return field.type === "flag" ? (value ? "да" : "") : ["person", "people"].includes(field.type) ?
    [value].flat().map(personName).join(", ") : [value].flat().join(", ");
}

export const chipOf = (field, option) => html`<span class="fld-chip" data-tint="${field.colors?.[option] || ""}">${option}</span>`;

// The same with colours, links and marks of a text.
export function valueView(field, value) {
  if (isEmpty(value)) {
    return "";
  }
  if (["select", "multi"].includes(field.type)) {
    return html`${[value].flat().map(option => chipOf(field, option))}`;
  }
  if (field.type === "link" && /^https?:/.test(value)) {
    return html`<a href="${value}" target="_blank" rel="noopener noreferrer">${value.replace(/^https?:\/\//, "").slice(0, 60)}</a>`;
  }
  return field.type === "text" && field.rich ? html`<div class="text">${markdown(value)}</div>` : valueWords(field, value);
}

// An option that was switched off stays where it is already chosen.
export const optionsFor = (field, value) => field.options.filter(option => !field.off?.includes(option) || [value].flat().includes(option));

const people = value => state.start.people.filter(person => (person.active && person.role !== "guest") ||
  [value].flat().includes(person.id));

// A line of a window that asks (dialogs.js `ask`).
export function askLine(field, value, name = field.name) {
  const line = { name, title: field.name, hint: field.note || "", value: value ?? "" };
  if (field.type === "select") {
    return { ...line, options: [["", "–"], ...optionsFor(field, value).map(option => [option, option])] };
  }
  if (field.type === "multi") {
    return { ...line, type: "checks", value: value || [], options: optionsFor(field, value).map(option => [option, option]) };
  }
  if (field.type === "person") {
    return { ...line, options: [["", "–"], ...people(value).map(person => [person.id, person.name])] };
  }
  if (field.type === "people") {
    return { ...line, type: "checks", value: value || [], options: people(value).map(person => [person.id, person.name]) };
  }
  if (field.type === "flag") {
    return { ...line, type: "flag", value: !!value };
  }
  if (field.type === "text" && field.rich) {
    return { ...line, type: "area", rows: 5, hint: field.note || "**жирно**, *косо*, [слова](https://адрес)" };
  }
  if (field.type === "date" && field.form === "period") {
    return { ...line, hint: "Промежуток: 2026-12-01..2026-12-31" };
  }
  const type = NUMBERS.includes(field.type) ? "number" : field.type === "date" ?
    (field.form === "time" ? "datetime-local" : "date") : field.type === "link" ? "url" : "text";
  return { ...line, type, value: type === "datetime-local" ? String(value ?? "").replace(" ", "T") : value ?? "",
    title: field.unit ? `${field.name}, ${field.unit}` : field.name };
}

export const isTyped = field => !COUNTED.includes(field.type) && field.type !== "reference";
export const checkedIf = condition => condition ? raw("checked") : "";
