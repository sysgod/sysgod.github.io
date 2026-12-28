// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Formulas of table columns (spec WK-02 «Формулы»): prop("Цена") * 2, if(...), dates, lists, let. Shared with the page.
// A small parser and evaluator, no code of the document is ever run. Dates are { start, end, hasTime } in milliseconds, day by UTC.

const DAY_MS = 86400000;
const MOST_TOKENS = 4000;
const MOST_STEPS = 200000;
const TEXT_LIMIT = 100000;
const WORD = /[\p{L}_][\p{L}\p{N}_]*/uy;
const NUMBER = /\d+(?:\.\d+)?/y;
const SIGNS = ["==", "!=", ">=", "<=", "&&", "||", "+", "-", "*", "/", "%", "^", ">", "<", "!", "(", ")", "[", "]", ",", "?", ":", "."];
const ESCAPES = { n: "\n", t: "\t" };

export class FormulaError extends Error {}

const refuse = words => {
  throw new FormulaError(words);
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
  return refuse("В формуле не закрыта кавычка");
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
  const sign = SIGNS.find(entry => text.startsWith(entry, at)) || refuse(`Непонятный знак «${text[at]}» в формуле`);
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
    tokens.push(token);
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

  isNext(...values) {
    const token = this.tokens[this.at];
    return !!token && token.kind !== "string" && values.includes(token.value);
  }

  take(value) {
    if (!this.isNext(value)) {
      const token = this.tokens[this.at];
      refuse(token ? `Перед «${token.value}» нужно «${value}»` : `Формула оборвана: нужно «${value}»`);
    }
    this.at++;
  }

  expression() {
    const condition = this.level(0);
    if (!this.isNext("?")) {
      return condition;
    }
    this.take("?");
    const yes = this.expression();
    this.take(":");
    return { kind: "call", name: "if", args: [condition, yes, this.expression()] };
  }

  level(depth) {
    if (depth === LEVELS.length) {
      return this.unary();
    }
    let left = this.level(depth + 1);
    while (this.isNext(...LEVELS[depth])) {
      const sign = this.tokens[this.at++].value;
      left = { kind: "sign", sign, left, right: this.level(depth + 1) };
    }
    return left;
  }

  unary() {
    if (this.isNext("-", "!", "not") && !(this.isNext("not") && this.tokens[this.at + 1]?.value === "(")) {
      const sign = this.tokens[this.at++].value;
      return { kind: "unary", sign, value: this.unary() };
    }
    const base = this.postfix();
    if (this.isNext("^")) {
      this.at++;
      return { kind: "sign", sign: "^", left: base, right: this.unary() };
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
    let value = this.primary();
    while (this.isNext(".")) {
      this.at++;
      const token = this.tokens[this.at++];
      if (token?.kind !== "word") {
        refuse("После точки нужно имя функции");
      }
      const args = this.isNext("(") ? (this.at++, this.list(")")) : [];
      value = { kind: "call", name: token.value, args: [value, ...args] };
    }
    return value;
  }

  primary() {
    const token = this.tokens[this.at++] || refuse("Формула оборвана");
    if (token.kind === "number" || token.kind === "string") {
      return { kind: "value", value: token.value };
    }
    if (token.kind === "word") {
      if (this.isNext("(")) {
        this.at++;
        return { kind: "call", name: token.value, args: this.list(")") };
      }
      return { kind: "name", name: token.value };
    }
    if (token.value === "(") {
      const inner = this.expression();
      this.take(")");
      return inner;
    }
    return token.value === "[" ? { kind: "list", items: this.list("]") } : refuse(`Лишний знак «${token.value}»`);
  }
}

export function parseFormula(text) {
  const parser = new Parser(tokenise(String(text)));
  if (!parser.tokens.length) {
    refuse("Формула пустая");
  }
  const tree = parser.expression();
  if (parser.at < parser.tokens.length) {
    refuse(`Лишнее в формуле: «${parser.tokens[parser.at].value}»`);
  }
  return tree;
}

// ---------------- values ----------------
export const isDate = value => !!value && typeof value === "object" && !Array.isArray(value) && typeof value.start === "number";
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
  if (Array.isArray(value)) {
    return value.map(textOf).join(", ");
  }
  if (typeof value === "boolean") {
    return value ? "да" : "нет";
  }
  return typeof value === "number" ? String(Math.round(value * 1e10) / 1e10) : String(value);
}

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
  const number = Number(textOf(value).replace(/[\s\u00a0]/g, "").replace(",", "."));
  return value === null || value === undefined || value === "" ? 0 : Number.isFinite(number) ? number
    : refuse(`«${textOf(value)}» не число`);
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

const needDate = value => (isDate(value) ? value : dateOf(textOf(value)) || refuse(`«${textOf(value)}» не дата`));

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
const part = value => new Date(needDate(value).start);
const round = (value, digits = 0) => Math.round((numberOf(value) + Number.EPSILON) * 10 ** digits) / 10 ** digits;

const FUNCTIONS = {
  empty: value => isEmpty(value), length: value => (Array.isArray(value) ? value.length : [...textOf(value)].length),
  format: textOf, toNumber: value => numberOf(value), formatNumber: (value, kind = "", digits = 2) =>
    `${numberOf(value).toLocaleString("ru-RU", { maximumFractionDigits: numberOf(digits) })}${kind ? ` ${textOf(kind)}` : ""}`,
  lower: value => textOf(value).toLowerCase(), upper: value => textOf(value).toUpperCase(), trim: value => textOf(value).trim(),
  contains: (value, piece) => (Array.isArray(value) ? value.some(entry => isSame(entry, piece)) : textOf(value).includes(textOf(piece))),
  includes: (value, piece) => FUNCTIONS.contains(value, piece),
  test: (value, pattern) => safeRule(textOf(pattern), "u").test(textOf(value)),
  match: (value, pattern) => textOf(value).match(safeRule(textOf(pattern), "gu")) || [],
  replace: (value, pattern, next) => textOf(value).replace(safeRule(textOf(pattern), "u"), textOf(next)),
  replaceAll: (value, pattern, next) => textOf(value).replace(safeRule(textOf(pattern), "gu"), textOf(next)),
  substring: (value, from, to) => [...textOf(value)].slice(numberOf(from), to === undefined ? undefined : numberOf(to)).join(""),
  repeat: (value, times) => textOf(value).repeat(Math.max(0, Math.min(1000, numberOf(times)))),
  padStart: (value, size, filler = " ") => textOf(value).padStart(Math.min(1000, numberOf(size)), textOf(filler)),
  padEnd: (value, size, filler = " ") => textOf(value).padEnd(Math.min(1000, numberOf(size)), textOf(filler)),
  split: (value, separator = ",") => textOf(value).split(textOf(separator)), join: (list, separator = ", ") =>
    listOf(list).map(textOf).join(textOf(separator)),
  link: (label, address) => `[${textOf(label).replace(/[[\]]/g, "")}](${textOf(address)})`, style: value => textOf(value),
  unstyle: value => textOf(value).replace(/\*\*|__|~~|`/g, ""), name: textOf, email: textOf,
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
  minute: value => part(value).getUTCMinutes(), hour: value => part(value).getUTCHours(), date: value => part(value).getUTCDate(),
  day: value => part(value).getUTCDay() || 7, week: value => weekOf(needDate(value).start), month: value => part(value).getUTCMonth() + 1,
  year: value => part(value).getUTCFullYear(), dateAdd: (value, amount, unit) => shiftDate(value, numberOf(amount), textOf(unit)),
  dateSubtract: (value, amount, unit) => shiftDate(value, -numberOf(amount), textOf(unit)),
  dateBetween: (first, second, unit) => between(first, second, textOf(unit)),
  dateRange: (first, second) => ({ start: needDate(first).start, end: needDate(second).start,
    hasTime: needDate(first).hasTime || needDate(second).hasTime }),
  dateStart: value => ({ ...needDate(value), end: null }),
  dateEnd: value => ({ start: needDate(value).end || needDate(value).start, end: null, hasTime: needDate(value).hasTime }),
  timestamp: value => needDate(value).start, fromTimestamp: value => ({ start: numberOf(value), end: null, hasTime: true }),
  formatDate: (value, pattern) => formatDate(value, textOf(pattern)), parseDate: value => dateOf(textOf(value)),
  at: (list, index) => at(listOf(list), numberOf(index)), first: list => at(listOf(list), 0), last: list => at(listOf(list), -1),
  slice: (list, from, to) => listOf(list).slice(numberOf(from), to === undefined ? undefined : numberOf(to)),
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

export const FORMULA_WORDS = ["prop", "if", "ifs", "and", "or", "not", "let", "lets", "now", "today", ...Object.keys(FUNCTIONS),
  ...Object.keys(LIST_FUNCTIONS)];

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

// read(name) gives the value of a column of the row, now is the moment for now() and today().
export function runFormula(tree, { read, now }) {
  let steps = 0;
  const callFunction = ({ name, args }, names) => {
    const value = index => (args[index] === undefined ? undefined : evaluate(args[index], names));
    switch (name) {
      case "prop": return read(textOf(value(0)));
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
      case "id": return read("#id");
      case "now": return { start: now, end: null, hasTime: true };
      case "today": return { start: Math.floor(now / DAY_MS) * DAY_MS, end: null, hasTime: false };
      case "let":
      case "lets": {
        const known = { ...names };
        for (let index = 0; index + 1 < args.length; index += 2) {
          known[args[index].name] = evaluate(args[index + 1], known);
        }
        return evaluate(args[args.length - 1], known);
      }
      default:
    }
    if (Object.hasOwn(LIST_FUNCTIONS, name)) {
      const work = args[1] && ((current, index) => evaluate(args[1], { ...names, current, index }));
      return LIST_FUNCTIONS[name](listOf(value(0)), work);
    }
    return Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name](...args.map((_, index) => value(index)))
      : refuse(`Нет функции «${name}»`);
  };
  const evaluate = (node, names) => {
    if (++steps > MOST_STEPS) {
      refuse("Формула считается слишком долго");
    }
    switch (node.kind) {
      case "value": return node.value;
      case "list": return node.items.map(item => evaluate(item, names));
      case "call": return callFunction(node, names);
      case "unary": return node.sign === "-" ? -numberOf(evaluate(node.value, names)) : isEmpty(evaluate(node.value, names));
      case "name": return Object.hasOwn(names, node.name) ? names[node.name]
        : { true: true, false: false, pi: Math.PI, e: Math.E }[node.name] ?? read(node.name);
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
