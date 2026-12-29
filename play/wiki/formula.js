// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Formulas of table columns (spec WK-02 «Формулы»): prop("Цена") * 2, if(...), dates, lists, let. Shared with the page.
// A small parser and evaluator, no code of the document is ever run. Dates are { start, end, hasTime } in milliseconds, day by UTC.
// A row of a related table is { title, prop(name) }: prop("Связь").first().prop("Цена"). Words about every function: formula_help.mjs.
// An error knows its place in the text: FormulaError.place = { at, end }.
import { isNumberForm, numberText } from "./numbers.js";

const DAY_MS = 86400000;
const MOST_TOKENS = 4000;
const MOST_STEPS = 200000;
const TEXT_LIMIT = 100000;
const WORD = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMBER = /\d+(?:\.\d+)?/y;
const SIGNS = ["==", "!=", ">=", "<=", "&&", "||", "+", "-", "*", "/", "%", "^", ">", "<", "!", "(", ")", "[", "]", ",", "?", ":", "."];
const ESCAPES = { n: "\n", t: "\t" };

export class FormulaError extends Error {
  constructor(words, place = null) {
    super(words);
    this.place = place;
  }
}

const refuse = (words, place) => {
  throw new FormulaError(words, place);
};

function readString(text, start) {
  let value = "";
  for (let at = start + 1; at < text.length; at++) {
    if (text[at] === "\\") {
      value += ESCAPES[text[at + 1]] ?? text[at + 1] ?? "";
      at++;
    } else if (text[at] === text[start]) {
      return { value, end: at + 1 };
    } else {
      value += text[at];
    }
  }
  return refuse("В формуле не закрыта кавычка", { at: start, end: text.length });
}

function readNext(text, at) {
  if (text[at] === "\"" || text[at] === "'") {
    const { value, end } = readString(text, at);
    return { token: { kind: "string", value }, end };
  }
  for (const [kind, rule] of [["number", NUMBER], ["word", WORD]]) {
    rule.lastIndex = at;
    const match = rule.exec(text);
    if (match) {
      return { token: { kind, value: kind === "number" ? Number(match[0]) : match[0] }, end: at + match[0].length };
    }
  }
  const sign = SIGNS.find(entry => text.startsWith(entry, at)) || refuse(`Непонятный знак «${text[at]}» в формуле`, { at, end: at + 1 });
  return { token: { kind: "sign", value: sign }, end: at + sign.length };
}

function tokenise(text) {
  const tokens = [];
  for (let at = 0; at < text.length;) {
    if (/\s/.test(text[at])) {
      at++;
      continue;
    }
    if (text.startsWith("/*", at)) {
      const end = text.indexOf("*/", at + 2);
      at = end < 0 ? text.length : end + 2;
      continue;
    }
    const { token, end } = readNext(text, at);
    tokens.push({ ...token, at, end });
    at = end;
    if (tokens.length > MOST_TOKENS) {
      refuse("Формула слишком длинная");
    }
  }
  return tokens;
}

const LEVELS = [["or", "||"], ["and", "&&"], ["==", "!="], [">", "<", ">=", "<="], ["+", "-"], ["*", "/", "%"]];

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.at = 0;
  }

  // The words of the text a piece of the tree stands for, from the token called start to the last one taken.
  placed(node, start) {
    return { ...node, at: this.tokens[start].at, end: this.tokens[Math.max(start, this.at - 1)].end };
  }

  // Where an error stands: the token itself, or the last one when the text ends too early.
  placeOf(token) {
    const known = token || this.tokens[this.tokens.length - 1];
    return known ? { at: known.at, end: known.end } : null;
  }

  isNext(...values) {
    const token = this.tokens[this.at];
    return !!token && token.kind !== "string" && values.includes(token.value);
  }

  take(value) {
    if (!this.isNext(value)) {
      const token = this.tokens[this.at];
      refuse(token ? `Перед «${token.value}» нужно «${value}»` : `Формула оборвана: нужно «${value}»`, this.placeOf(token));
    }
    this.at++;
  }

  expression() {
    const start = this.at;
    const condition = this.level(0);
    if (!this.isNext("?")) {
      return condition;
    }
    this.take("?");
    const yes = this.expression();
    this.take(":");
    return this.placed({ kind: "call", name: "if", args: [condition, yes, this.expression()] }, start);
  }

  level(depth) {
    if (depth === LEVELS.length) {
      return this.unary();
    }
    const start = this.at;
    let left = this.level(depth + 1);
    while (this.isNext(...LEVELS[depth])) {
      const sign = this.tokens[this.at++].value;
      left = this.placed({ kind: "sign", sign, left, right: this.level(depth + 1) }, start);
    }
    return left;
  }

  unary() {
    if (this.isNext("-", "!", "not") && !(this.isNext("not") && this.tokens[this.at + 1]?.value === "(")) {
      const start = this.at;
      const sign = this.tokens[this.at++].value;
      return this.placed({ kind: "unary", sign, value: this.unary() }, start);
    }
    const start = this.at;
    const base = this.postfix();
    if (this.isNext("^")) {
      this.at++;
      return this.placed({ kind: "sign", sign: "^", left: base, right: this.unary() }, start);
    }
    return base;
  }

  list(closing) {
    const items = [];
    while (!this.isNext(closing)) {
      items.push(this.expression());
      if (!this.isNext(closing)) {
        this.take(",");
      }
    }
    this.take(closing);
    return items;
  }

  postfix() {
    const start = this.at;
    let value = this.primary();
    while (this.isNext(".")) {
      this.at++;
      const token = this.tokens[this.at++];
      if (token?.kind !== "word") {
        refuse("После точки нужно имя функции", this.placeOf(token));
      }
      const args = this.isNext("(") ? (this.at++, this.list(")")) : [];
      value = this.placed({ kind: "call", name: token.value, args: [value, ...args] }, start);
    }
    return value;
  }

  primary() {
    const start = this.at;
    const token = this.tokens[this.at++] || refuse("Формула оборвана: после последнего знака нужно значение", this.placeOf());
    if (token.kind === "number" || token.kind === "string") {
      return this.placed({ kind: "value", value: token.value }, start);
    }
    if (token.kind === "word") {
      if (this.isNext("(")) {
        this.at++;
        return this.placed({ kind: "call", name: token.value, args: this.list(")") }, start);
      }
      return this.placed({ kind: "name", name: token.value }, start);
    }
    if (token.value === "(") {
      const inner = this.expression();
      this.take(")");
      return inner;
    }
    return token.value === "[" ? this.placed({ kind: "list", items: this.list("]") }, start)
      : refuse(`Лишний знак «${token.value}»`, this.placeOf(token));
  }
}

// A name that is no function is found before the formula runs: the branch with it may never be reached.
function checkCalls(node) {
  if (node.kind === "call") {
    if (!isFunction(node.name)) {
      refuse(`Нет функции «${node.name}»${nearWord(node.name)}`, { at: node.at, end: node.end });
    }
    const least = LEAST_ARGUMENTS[node.name] ?? (Object.hasOwn(FUNCTIONS, node.name) ? FUNCTIONS[node.name].length : 0);
    if (node.args.length < least) {
      refuse(`«${node.name}»: нужно значений: ${least}, дано: ${node.args.length}`, { at: node.at, end: node.end });
    }
  }
  [node.left, node.right, node.kind === "unary" ? node.value : null, ...(node.args || []), ...(node.items || [])].filter(Boolean)
    .forEach(checkCalls);
}

export function parseFormula(text) {
  const parser = new Parser(tokenise(String(text)));
  if (!parser.tokens.length) {
    refuse("Формула пустая");
  }
  const tree = parser.expression();
  if (parser.at < parser.tokens.length) {
    refuse(`Лишнее в формуле: «${parser.tokens[parser.at].value}»`, parser.placeOf(parser.tokens[parser.at]));
  }
  checkCalls(tree);
  return tree;
}

// Names of the columns a formula reads: prop("Цена").
export function columnsIn(node) {
  const own = node.kind === "call" && node.name === "prop" && node.args.length === 1 && node.args[0].kind === "value"
    ? [String(node.args[0].value)] : [];
  return [...own, ...[node.left, node.right, node.kind === "unary" ? node.value : null, ...(node.args || []), ...(node.items
    || [])].filter(Boolean).flatMap(columnsIn)];
}

// ---------------- values ----------------
export const isDate = value => !!value && typeof value === "object" && !Array.isArray(value) && typeof value.start === "number";
export const isRow = value => !!value && typeof value === "object" && typeof value.prop === "function";
export const isEmpty = value => value === null || value === undefined || value === "" || value === 0 || value === false
  || (Array.isArray(value) && !value.length);
const listOf = value => (Array.isArray(value) ? value : value === null || value === undefined || value === "" ? [] : [value]);

const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?/;
function readMoment(text) {
  const match = String(text).trim().match(DATE_TEXT);
  return match ? { time: Date.UTC(match[1], match[2] - 1, match[3], match[4] || 0, match[5] || 0), hasTime: match[4] !== undefined } : null;
}

// "2026-12-28 14:00 → 2026-12-30 ⏰1d" as a date value, null when it is no date.
export function dateOf(text) {
  const [first, second = ""] = String(text).split("⏰")[0].split("→");
  const start = readMoment(first);
  const end = readMoment(second);
  return start ? { start: start.time, end: end ? end.time : null, hasTime: start.hasTime || !!end?.hasTime } : null;
}

const pad = number => String(number).padStart(2, "0");
export function dateText({ start, end, hasTime }) {
  const write = time => {
    const moment = new Date(time);
    const day = `${moment.getUTCFullYear()}-${pad(moment.getUTCMonth() + 1)}-${pad(moment.getUTCDate())}`;
    return hasTime ? `${day} ${pad(moment.getUTCHours())}:${pad(moment.getUTCMinutes())}` : day;
  };
  return Number.isFinite(start) ? write(start) + (end ? ` → ${write(end)}` : "") : "";
}

export function textOf(value) {
  if (value === null || value === undefined) {
    return "";
  }
  if (isDate(value)) {
    return dateText(value);
  }
  if (isRow(value)) {
    return value.title;
  }
  if (Array.isArray(value)) {
    return value.map(textOf).join(", ");
  }
  if (typeof value === "boolean") {
    return value ? "да" : "нет";
  }
  return typeof value === "number" ? String(Math.round(value * 1e10) / 1e10) : String(value);
}

// What kind of value it is, in the words of the studio: for the answer line of the editor and for errors.
export const VALUE_KINDS = { empty: "пусто", number: "число", text: "текст", date: "дата", boolean: "да или нет", list: "список",
  row: "строка базы" };
export function kindOfValue(value) {
  if (value === null || value === undefined || value === "") {
    return "empty";
  }
  if (Array.isArray(value)) {
    return "list";
  }
  return isDate(value) ? "date" : isRow(value) ? "row" : { number: "number", boolean: "boolean" }[typeof value] || "text";
}
const shownKind = value => {
  const kind = VALUE_KINDS[kindOfValue(value)];
  return ["empty", "boolean"].includes(kindOfValue(value)) ? kind : `${kind} «${textOf(value).slice(0, 40)}»`;
};

function numberOf(value) {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (isDate(value)) {
    return value.start;
  }
  const number = Array.isArray(value) ? NaN : Number(textOf(value).replace(/[\s\u00a0]/g, "").replace(",", "."));
  return value === null || value === undefined || value === "" ? 0 : Number.isFinite(number) ? number
    : refuse(`нужно число, а пришло: ${shownKind(value)}`);
}

function orderOf(first, second) {
  if (typeof first === "number" || typeof second === "number" || isDate(first) || isDate(second)) {
    return numberOf(first) - numberOf(second);
  }
  return textOf(first).localeCompare(textOf(second), "ru", { numeric: true });
}

function isSame(first, second) {
  if (isDate(first) || isDate(second) || Array.isArray(first) || Array.isArray(second)) {
    return textOf(first) === textOf(second);
  }
  return typeof first === typeof second ? first === second : textOf(first) === textOf(second);
}

const UNITS = { years: "month", year: "month", quarters: "month", quarter: "month", months: "month", month: "month", weeks: 7 * DAY_MS,
  week: 7 * DAY_MS, days: DAY_MS, day: DAY_MS, hours: 3600000, hour: 3600000, minutes: 60000, minute: 60000 };
const MONTHS_IN = { years: 12, year: 12, quarters: 3, quarter: 3, months: 1, month: 1 };

const needDate = value => (isDate(value) ? value : dateOf(textOf(value)) || refuse(`нужна дата, а пришло: ${shownKind(value)}`));
// An empty date is no mistake: the row is simply not filled yet, so everything counted from it is empty too.
const isBlank = value => value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length);
const dated = work => (value, ...rest) => (isBlank(value) ? null : work(value, ...rest));
const bothDated = work => (first, second, ...rest) => (isBlank(first) || isBlank(second) ? null : work(first, second, ...rest));

function shiftDate(value, amount, unit) {
  const date = needDate(value);
  const kind = UNITS[unit] || refuse(`Нет единицы «${unit}». Есть: years, quarters, months, weeks, days, hours, minutes`);
  const move = time => {
    if (kind !== "month") {
      return time + amount * kind;
    }
    const moment = new Date(time);
    const day = moment.getUTCDate();
    moment.setUTCDate(1);
    moment.setUTCMonth(moment.getUTCMonth() + amount * MONTHS_IN[unit]);
    moment.setUTCDate(Math.min(day, new Date(Date.UTC(moment.getUTCFullYear(), moment.getUTCMonth() + 1, 0)).getUTCDate()));
    return moment.getTime();
  };
  return { start: move(date.start), end: date.end ? move(date.end) : null,
    hasTime: date.hasTime || ["hours", "hour", "minutes", "minute"].includes(unit) };
}

function between(first, second, unit) {
  const [later, earlier] = [needDate(first).start, needDate(second).start];
  const kind = UNITS[unit] || refuse(`Нет единицы «${unit}»`);
  if (kind !== "month") {
    return Math.trunc((later - earlier) / kind);
  }
  const [from, to] = later >= earlier ? [new Date(earlier), new Date(later)] : [new Date(later), new Date(earlier)];
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();
  months -= to.getUTCDate() < from.getUTCDate() ? 1 : 0;
  return (later >= earlier ? 1 : -1) * Math.trunc(months / MONTHS_IN[unit]);
}

function weekOf(time) {
  const moment = new Date(time);
  const thursday = new Date(Date.UTC(moment.getUTCFullYear(), moment.getUTCMonth(), moment.getUTCDate() + 4 - (moment.getUTCDay() || 7)));
  return Math.ceil(((thursday - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / DAY_MS + 1) / 7);
}

const MONTH_NAMES = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const DAY_NAMES = ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];

export function formatDate(value, pattern) {
  const moment = new Date(needDate(value).start);
  const words = { YYYY: moment.getUTCFullYear(), YY: pad(moment.getUTCFullYear() % 100), MMMM: MONTH_NAMES[moment.getUTCMonth()],
    MMM: MONTH_NAMES[moment.getUTCMonth()].slice(0, 3), MM: pad(moment.getUTCMonth() + 1), M: moment.getUTCMonth() + 1,
    DD: pad(moment.getUTCDate()), D: moment.getUTCDate(), dddd: DAY_NAMES[moment.getUTCDay()], HH: pad(moment.getUTCHours()),
    H: moment.getUTCHours(), mm: pad(moment.getUTCMinutes()), W: weekOf(moment.getTime()) };
  return String(pattern).replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|HH|H|mm|W/g, found => words[found]);
}

// A pattern such as (a+)+ can hang a page for minutes, so repeated groups with a repeat inside are refused.
function safeRule(pattern, flags) {
  if (pattern.length > 200 || /\([^)]*[+*{][^)]*\)[+*{]/.test(pattern)) {
    refuse("Такой шаблон поиска слишком тяжёлый");
  }
  try {
    return new RegExp(pattern, flags);
  } catch {
    return refuse(`Непонятный шаблон «${pattern}»`);
  }
}

const numbersOf = values => values.flatMap(listOf).filter(value => value !== null && value !== "").map(numberOf);
const total = values => values.reduce((sum, value) => sum + value, 0);
function median(values) {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return !sorted.length ? null : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
const at = (list, index) => list[index < 0 ? list.length + index : index] ?? null;
const part = read => dated(value => read(new Date(needDate(value).start)));

// style("Срочно", "b", "red", "yellow_background") writes the marks of the document, so a cell shows them as any other text.
const STYLES = { b: ["**", "**"], i: ["*", "*"], u: ["<u>", "</u>"], s: ["~~", "~~"], c: ["`", "`"] };
const STYLE_ALIASES = { bold: "b", italic: "i", underline: "u", strikethrough: "s", strike: "s", code: "c" };
const STYLE_COLOURS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
const styleName = given => {
  const name = textOf(given).toLowerCase().replace(/_background$/, "_bg");
  return STYLE_ALIASES[name] || name;
};
const isColour = name => STYLE_COLOURS.includes(name.replace(/_bg$/, ""));

function styleText(value, ...marks) {
  const names = marks.map(styleName);
  const strange = names.find(name => !STYLES[name] && !isColour(name));
  if (strange !== undefined) {
    refuse(`нет оформления «${strange}». Есть: b, i, u, s, c, ${STYLE_COLOURS.join(", ")} и цвет с _background`);
  }
  // Code is the inside one: marks within it would be shown as they are written.
  return [...names].sort((first, second) => (second === "c") - (first === "c"))
    .reduce((text, name) => (!text ? text : STYLES[name] ? STYLES[name][0] + text + STYLES[name][1]
      : `<span color="${name}">${text}</span>`), textOf(value));
}

function unstyleText(value, ...marks) {
  const names = marks.map(styleName);
  const isTaken = name => !names.length || names.includes(name);
  let text = textOf(value);
  const drop = (name, rule) => {
    text = isTaken(name) ? text.replace(rule, "$1") : text;
  };
  drop("b", /\*\*(.+?)\*\*/gs);
  drop("b", /__(.+?)__/gs);
  drop("i", /(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/gs);
  drop("s", /~~(.+?)~~/gs);
  drop("c", /`([^`]+)`/g);
  drop("u", /<u>(.*?)<\/u>/gs);
  for (let i = 0; i < STYLE_COLOURS.length && /<span color="/.test(text); i++) {
    text = text.replace(/<span color="(\w+)">((?:(?!<span |<\/span>).)*)<\/span>/gs, (whole, colour, inner) =>
      (isTaken(colour) || (!names.length && isColour(colour)) ? inner : whole.replace("<span ", "<span\u0000")));
  }
  return text.replaceAll("<span\u0000", "<span ");
}

const formatNumber = (value, form = "", digits) => {
  const words = textOf(form).trim();
  const tail = digits === undefined ? "" : ` digits ${numberOf(digits)}`;
  return isNumberForm(words) ? numberText(numberOf(value), `${words || "comma"}${tail}`)
    : `${numberText(numberOf(value), `comma${tail}`)} ${words}`;   // any other word is a unit: 12 шт
};
const round = (value, digits = 0) => Math.round((numberOf(value) + Number.EPSILON) * 10 ** digits) / 10 ** digits;

const FUNCTIONS = {
  empty: value => isEmpty(value), length: value => (Array.isArray(value) ? value.length : [...textOf(value)].length),
  format: value => textOf(value), toNumber: value => (isBlank(value) ? null : numberOf(value)), formatNumber,
  lower: value => textOf(value).toLowerCase(), upper: value => textOf(value).toUpperCase(), trim: value => textOf(value).trim(),
  contains: (value, piece) => (Array.isArray(value) ? value.some(entry => isSame(entry, piece)) : textOf(value).includes(textOf(piece))),
  includes: (value, piece) => FUNCTIONS.contains(value, piece),
  test: (value, pattern) => safeRule(textOf(pattern), "u").test(textOf(value)),
  match: (value, pattern) => textOf(value).match(safeRule(textOf(pattern), "gu")) || [],
  replace: (value, pattern, next) => textOf(value).replace(safeRule(textOf(pattern), "u"), textOf(next)),
  replaceAll: (value, pattern, next) => textOf(value).replace(safeRule(textOf(pattern), "gu"), textOf(next)),
  substring: (value, from, ...[to]) => [...textOf(value)].slice(numberOf(from), to === undefined ? undefined : numberOf(to)).join(""),
  repeat: (value, times) => textOf(value).repeat(Math.max(0, Math.min(1000, numberOf(times)))),
  padStart: (value, size, filler = " ") => textOf(value).padStart(Math.min(1000, numberOf(size)), textOf(filler)),
  padEnd: (value, size, filler = " ") => textOf(value).padEnd(Math.min(1000, numberOf(size)), textOf(filler)),
  split: (value, separator = ",") => textOf(value).split(textOf(separator)), join: (list, separator = ", ") =>
    listOf(list).map(textOf).join(textOf(separator)),
  link: (label, address) => `[${textOf(label).replace(/[[\]]/g, "")}](${textOf(address)})`, style: styleText,
  unstyle: unstyleText, name: value => (Array.isArray(value) ? value.map(textOf) : textOf(value)),
  add: (first, second) => numberOf(first) + numberOf(second), subtract: (first, second) => numberOf(first) - numberOf(second),
  multiply: (first, second) => numberOf(first) * numberOf(second), divide: (first, second) => divide(first, second),
  mod: (first, second) => numberOf(first) % numberOf(second), pow: (first, second) => numberOf(first) ** numberOf(second),
  equal: isSame, unequal: (first, second) => !isSame(first, second), abs: value => Math.abs(numberOf(value)), round,
  ceil: value => Math.ceil(numberOf(value)), floor: value => Math.floor(numberOf(value)), sqrt: value => Math.sqrt(numberOf(value)),
  cbrt: value => Math.cbrt(numberOf(value)), exp: value => Math.exp(numberOf(value)), ln: value => Math.log(numberOf(value)),
  log10: value => Math.log10(numberOf(value)), log2: value => Math.log2(numberOf(value)), sign: value => Math.sign(numberOf(value)),
  pi: () => Math.PI, e: () => Math.E,
  min: (...values) => (numbersOf(values).length ? Math.min(...numbersOf(values)) : null),
  max: (...values) => (numbersOf(values).length ? Math.max(...numbersOf(values)) : null),
  sum: (...values) => total(numbersOf(values)), median: (...values) => median(numbersOf(values)),
  mean: (...values) => (numbersOf(values).length ? total(numbersOf(values)) / numbersOf(values).length : null),
  minute: part(moment => moment.getUTCMinutes()), hour: part(moment => moment.getUTCHours()), date: part(moment => moment.getUTCDate()),
  day: part(moment => moment.getUTCDay() || 7), week: part(moment => weekOf(moment.getTime())), month: part(moment => moment.getUTCMonth()
    + 1),
  year: part(moment => moment.getUTCFullYear()),
  dateAdd: dated((value, amount, unit) => shiftDate(value, numberOf(amount), textOf(unit))),
  dateSubtract: dated((value, amount, unit) => shiftDate(value, -numberOf(amount), textOf(unit))),
  dateBetween: bothDated((first, second, unit) => between(first, second, textOf(unit))),
  dateRange: bothDated((first, second) => ({ start: needDate(first).start, end: needDate(second).start,
    hasTime: needDate(first).hasTime || needDate(second).hasTime })),
  dateStart: dated(value => ({ ...needDate(value), end: null })),
  dateEnd: dated(value => ({ start: needDate(value).end || needDate(value).start, end: null, hasTime: needDate(value).hasTime })),
  timestamp: dated(value => needDate(value).start), fromTimestamp: dated(value => ({ start: numberOf(value), end: null, hasTime: true })),
  formatDate: dated((value, pattern) => formatDate(value, textOf(pattern))), parseDate: value => dateOf(textOf(value)),
  at: (list, index) => at(listOf(list), numberOf(index)), first: list => at(listOf(list), 0), last: list => at(listOf(list), -1),
  slice: (list, from, ...[to]) => listOf(list).slice(numberOf(from), to === undefined ? undefined : numberOf(to)),
  concat: (...lists) => lists.flatMap(listOf), reverse: list => [...listOf(list)].reverse(), flat: list => listOf(list).flat(),
  unique: list => listOf(list).filter((value, index, all) => all.findIndex(entry => isSame(entry, value)) === index),
  count: list => listOf(list).length,
};

const LIST_FUNCTIONS = {
  map: (list, work) => list.map(work), filter: (list, work) => list.filter((value, index) => !isEmpty(work(value, index))),
  find: (list, work) => list.find((value, index) => !isEmpty(work(value, index))) ?? null,
  findIndex: (list, work) => list.findIndex((value, index) => !isEmpty(work(value, index))),
  some: (list, work) => list.some((value, index) => !isEmpty(work(value, index))),
  every: (list, work) => list.every((value, index) => !isEmpty(work(value, index))),
  sort: (list, work) => list.map((value, index) => ({ value, key: work ? work(value, index) : value }))
    .sort((first, second) => orderOf(first.key, second.key)).map(entry => entry.value),
};

const OWN_FUNCTIONS = ["prop", "if", "ifs", "and", "or", "not", "let", "lets", "now", "today", "id", "email"];
export const FORMULA_WORDS = [...OWN_FUNCTIONS, ...Object.keys(FUNCTIONS), ...Object.keys(LIST_FUNCTIONS)];
// How many values a function cannot do without; for the others the number of its own arguments says it.
const LEAST_ARGUMENTS = { prop: 1, if: 2, ifs: 2, and: 1, or: 1, not: 1, let: 3, lets: 3, email: 1, style: 2, unstyle: 1, map: 2, filter: 2,
  find: 2, findIndex: 2, some: 2, every: 2, sort: 1, min: 1, max: 1, sum: 1, median: 1, mean: 1, concat: 1, dateAdd: 3, dateSubtract: 3,
  dateBetween: 3, dateRange: 2, dateStart: 1, dateEnd: 1, timestamp: 1, fromTimestamp: 1, formatDate: 2, minute: 1, hour: 1, day: 1,
    date: 1,
  week: 1, month: 1, year: 1, contains: 2, formatNumber: 1 };
const isFunction = name => FORMULA_WORDS.includes(name);

// "Если хотели lower" for a name typed in other letters or with a letter lost.
function nearWord(name) {
  const lower = name.toLowerCase();
  const near = FORMULA_WORDS.find(word => word.toLowerCase() === lower)
    || FORMULA_WORDS.find(word => word.length > 3 && lower.length > 2 && (word.toLowerCase().startsWith(lower)
      || lower.startsWith(word.toLowerCase())));
  return near ? `. Может быть, «${near}»?` : "";
}

const SELF = Symbol("a variable that is being counted");

function divide(first, second) {
  return numberOf(second) === 0 ? null : numberOf(first) / numberOf(second);
}

const SIGN_WORK = {
  "+": (first, second) => ([first, second].some(value => typeof value === "string" || Array.isArray(value) || isDate(value))
    ? (textOf(first) + textOf(second)).slice(0, TEXT_LIMIT) : numberOf(first) + numberOf(second)),
  "-": (first, second) => numberOf(first) - numberOf(second), "*": (first, second) => numberOf(first) * numberOf(second), "/": divide,
  "%": (first, second) => numberOf(first) % numberOf(second), "^": (first, second) => numberOf(first) ** numberOf(second),
  "==": isSame, "!=": (first, second) => !isSame(first, second), ">": (first, second) => orderOf(first, second) > 0,
  "<": (first, second) => orderOf(first, second) < 0, ">=": (first, second) => orderOf(first, second) >= 0,
  "<=": (first, second) => orderOf(first, second) <= 0,
};

const propOf = (value, name) => (isRow(value) ? value.prop(textOf(name)) : isBlank(value) ? null
  : refuse(Array.isArray(value) ? "у списка строк возьмите одну: .first(), .at(0), или все: .map(current.prop(\"Колонка\"))"
    : `поле можно взять только у строки базы, а пришло: ${shownKind(value)}`));

// read(name) gives the value of a column of the row, now is the moment for now() and today(), mailOf(name) the address of a person.
export function runFormula(tree, { read, now, mailOf = () => "" }) {
  let steps = 0;
  const nameVariables = (args, names) => {
    const known = { ...names };
    for (let index = 0; index + 1 < args.length; index += 2) {
      const { kind, name } = args[index];
      if (kind !== "name") {
        refuse("сначала имя переменной, потом её значение: let(сумма, 5, сумма * 2)");
      }
      known[name] = evaluate(args[index + 1], Object.hasOwn(known, name) ? known : { ...known, [name]: SELF });
    }
    return evaluate(args[args.length - 1], known);
  };
  const callFunction = ({ name, args }, names) => {
    const value = index => (args[index] === undefined ? undefined : evaluate(args[index], names));
    switch (name) {
      case "prop": return args.length > 1 ? propOf(value(0), value(1)) : read(textOf(value(0)));
      case "email": {
        const people = value(0);
        const addresses = listOf(people).map(textOf).map(person => person.match(/[^\s<>@]+@[^\s<>@]+/)?.[0]
          || mailOf(person)).filter(Boolean);
        return Array.isArray(people) ? addresses : addresses[0] || null;
      }
      case "if": return isEmpty(value(0)) ? value(2) ?? null : value(1);
      case "ifs": {
        for (let index = 0; index + 1 < args.length; index += 2) {
          if (!isEmpty(value(index))) {
            return value(index + 1);
          }
        }
        return args.length % 2 ? value(args.length - 1) : null;
      }
      case "and": return args.every((_, index) => !isEmpty(value(index)));
      case "or": return args.some((_, index) => !isEmpty(value(index)));
      case "not": return isEmpty(value(0));
      case "id": {
        const given = value(0);
        return isRow(given) ? given.prop("#id") : read("#id");
      }
      case "now": return { start: now, end: null, hasTime: true };
      case "today": return { start: Math.floor(now / DAY_MS) * DAY_MS, end: null, hasTime: false };
      case "let":
      case "lets": return nameVariables(args, names);
      default:
    }
    if (Object.hasOwn(LIST_FUNCTIONS, name)) {
      const work = args[1] && ((current, index) => evaluate(args[1], { ...names, current, index }));
      return LIST_FUNCTIONS[name](listOf(value(0)), work);
    }
    return Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name](...args.map((_, index) => value(index)))
      : refuse(`Нет функции «${name}»`);
  };
  const nameOf = (name, names) => {
    if (Object.hasOwn(names, name)) {
      return names[name] === SELF ? refuse(`Переменная «${name}» ссылается сама на себя`) : names[name];
    }
    return { true: true, false: false, pi: Math.PI, e: Math.E }[name] ?? read(name);
  };
  // The innermost piece that failed gives the place and the name of the action.
  const evaluate = (node, names) => {
    try {
      return evaluateNode(node, names);
    } catch (error) {
      if (error instanceof FormulaError && !error.place) {
        error.place = { at: node.at, end: node.end };
        error.message = /^[а-я]/.test(error.message) ? `«${node.name || node.sign}»: ${error.message}` : error.message;
      }
      throw error;
    }
  };
  const evaluateNode = (node, names) => {
    if (++steps > MOST_STEPS) {
      refuse("Формула считается слишком долго");
    }
    switch (node.kind) {
      case "value": return node.value;
      case "list": return node.items.map(item => evaluate(item, names));
      case "call": return callFunction(node, names);
      case "unary": return node.sign === "-" ? -numberOf(evaluate(node.value, names)) : isEmpty(evaluate(node.value, names));
      case "name": return nameOf(node.name, names);
      default: {
        const left = evaluate(node.left, names);
        if (["and", "&&", "or", "||"].includes(node.sign)) {
          const isAnd = ["and", "&&"].includes(node.sign);
          return isAnd ? !isEmpty(left) && !isEmpty(evaluate(node.right, names)) : !isEmpty(left) || !isEmpty(evaluate(node.right, names));
        }
        return SIGN_WORK[node.sign](left, evaluate(node.right, names));
      }
    }
  };
  const result = evaluate(tree, {});
  return typeof result === "number" && !Number.isFinite(result) ? null : result ?? null;
}
