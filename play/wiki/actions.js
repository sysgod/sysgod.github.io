// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// What rules, buttons and templates of a table say (spec WK-03 «Правила и кнопки»). Shared with the page.
//   rule Готово: when Статус = Готово and Цена > 5 in Доска let итог = prop("Цена") * 2 do set Дата=today do notify Алёна: {Название},
// {итог}
//   rule Отчёт: off when every week on Пн at 09:00 do add Отчёты: Название=Неделя {today}
//   template Баг: set Статус=Новый; page [[X.md]]; every day at 09:00
import { columnAt, plain, rowTitle, wantedValue } from "./tabledata.js";
import { isEvery, parseEvery } from "./schedule.js";
import { CHOICE_TYPES, relationNames } from "./table.js";

export const ACTION_KINDS = { set: "Поставить значения", edit: "Изменить строки таблицы", add: "Добавить строку в таблицу",
  notify: "Сообщить людям",
  ticket: "Завести запись в трекере", chat: "Написать в чат студии", mail: "Послать письмо", webhook: "Отправить данные на адрес", archive: "Убрать строку в архив",
    open: "Открыть страницу или адрес",
  insert: "Вставить текст", ask: "Спросить «Точно?»", confetti: "Праздник на экране" };
const KIND_WORDS = Object.keys(ACTION_KINDS).join("|");
const ALONE = ["archive", "confetti"];
const TEXT_ONLY = ["set", "insert", "open", "ask", "chat"];
export const MOST_ACTIONS = 20;
export const MOST_TRIGGERS = 10;

// Splits a text by a sign that stands outside of quotes and of {braces}.
export function splitOutside(text, isSplit) {
  const parts = [""];
  let quote = "";
  let depth = 0;
  for (let at = 0; at < text.length; at++) {
    const sign = text[at];
    if (depth && quote) {
      quote = sign === quote && text[at - 1] !== "\\" ? "" : quote;
    } else if (depth && (sign === "\"" || sign === "'")) {
      quote = sign;
    } else if (sign === "{") {
      depth++;
    } else if (sign === "}") {
      depth = Math.max(0, depth - 1);
    }
    const length = depth ? 0 : isSplit(text, at);
    if (length) {
      parts.push("");
      at += length - 1;
    } else {
      parts[parts.length - 1] += sign;
    }
  }
  return parts;
}

const NEXT_ACTION = new RegExp(`^(?:^|\\s+)do\\s+(?=(?:${KIND_WORDS})(?:\\s|$|:))`, "i");
const ACTION = new RegExp(`^(${KIND_WORDS})(?:\\s+(.+))?$`, "is");
const firstColon = text => {
  const [head] = splitOutside(text, (whole, at) => (whole[at] === ":" && !/^:\/\//.test(whole.slice(at)) ? 1 : 0));
  return head.length < text.length ? head.length : -1;
};

// [{ kind, target, text }]; "edit Задачи where "Кто" = "me": Статус=Готово" has target "Задачи" and where.
export function parseActions(text) {
  const parts = splitOutside(String(text), (whole, at) => {
    const isStart = at === 0 || /\s/.test(whole[at]);
    return isStart ? (whole.slice(at).match(NEXT_ACTION) || [""])[0].length : 0;
  }).map(part => part.trim()).filter(Boolean);
  if (parts.length > MOST_ACTIONS) {
    throw new Error(`Действий больше ${MOST_ACTIONS}`);
  }
  return parts.map(part => {
    const match = part.match(ACTION);
    const kind = match?.[1].toLowerCase();
    const words = (match?.[2] || "").trim();
    if (!match || (!words && !ALONE.includes(kind))) {
      throw new Error(`Непонятное действие «${part.slice(0, 60)}». Есть: ${Object.keys(ACTION_KINDS).join(", ")}`);
    }
    if (TEXT_ONLY.includes(kind) || ALONE.includes(kind)) {
      return { kind, target: "", text: words };
    }
    const colon = firstColon(words);
    const head = (colon < 0 ? words : words.slice(0, colon)).trim();
    const where = kind === "edit" ? head.match(/^(.*?)\s+where\s+(.+)$/i) : null;
    return { kind, target: where ? where[1] : head, ...(where ? { where: where[2] } : {}), text: colon < 0 ? "" : words.slice(colon
      + 1).trim() };
  });
}

// "do mail {Почта} copy boss@a.com reply me@a.com: Тема // Слова письма" -> { to, copy, reply, subject, words }
const listed = text => (text || "").split(/[,\s]+/).filter(Boolean);
export function readLetter({ target, text }) {
  const [, to, copy, reply] = target.match(/^(.*?)(?:(?:^|\s+)copy\s+(.*?))?(?:(?:^|\s+)reply\s+(.*))?$/i);
  const [subject, ...words] = text.split(/\s+\/\/\s+/);
  return { to: listed(to), copy: listed(copy), reply: (reply || "").trim(), subject: subject.trim(), words: words.join(" // ").trim() };
}

export const writeAction = ({ kind, target = "", where = "", text = "" }) =>
  `do ${kind}${target ? ` ${target}` : ""}${where ? ` where ${where}` : ""}${
  target && (text || where) ? ":" : ""}${text ? ` ${text}` : ""}`;

// "Статус=Готово, Метки+=срочно, Кто-=me, Счёт+=1" -> [{ name, sign, text }]; a comma that is not followed by "Имя=" belongs to the value.
export function parseChanges(text) {
  return splitOutside(String(text), (whole, at) => (whole[at] === "," && /^,[^,={}]+=/.test(whole.slice(at)) ? 1 : 0)).map(part => {
    const at = part.indexOf("=");
    const sign = at > 0 && "+-".includes(part[at - 1]) ? part[at - 1] : "";
    return at > 0 ? { name: part.slice(0, at - sign.length).trim(), sign: `${sign}=`, text: part.slice(at + 1).trim() } : null;
  }).filter(change => change?.name);
}

export const parseValues = text => Object.fromEntries(parseChanges(text).map(({ name, text: value }) => [name, value]));

const inWords = value => {
  const flat = plain(value);
  return Array.isArray(flat) ? flat.join(", ") : typeof flat === "boolean" ? (flat ? "да" : "нет") : String(flat ?? "");
};

// {Название} becomes the value of that column, {= prop("Цена") * 2} what the formula counts, {today}, {now} and {me} what they say.
// values: variables of the rule and values of the row that started it.
export function fillValues(text, table, row, read, { now, me = "", values = {} }) {
  const day = new Date(now || 0).toISOString();
  const known = { today: day.slice(0, 10), сегодня: day.slice(0, 10), now: day.slice(0, 16).replace("T", " "), сейчас: day.slice(0,
    16).replace("T", " "), me, я: me };
  let result = "";
  const source = String(text);
  for (let at = 0; at < source.length; at++) {
    if (source[at] !== "{") {
      result += source[at];
      continue;
    }
    let end = at + 1;
    for (let quote = ""; end < source.length && (quote || source[end] !== "}"); end++) {
      const sign = source[end];
      quote = quote ? (sign === quote && source[end - 1] !== "\\" ? "" : quote) : source[at + 1] === "=" && (sign === "\"" || sign === "'")
        ? sign : "";
    }
    const name = source.slice(at + 1, end).trim();
    const index = columnAt(table, name);
    if (end >= source.length) {
      result += source.slice(at);
      break;
    }
    if (name.startsWith("=")) {
      result += inWords(read.count(row, name.slice(1), values));
    } else if (Object.hasOwn(values, name)) {
      result += inWords(values[name]);
    } else if (index >= 0) {
      result += index ? inWords(read(row, table.columns[index])) : rowTitle(row);
    } else {
      result += known[name.toLowerCase()] ?? source.slice(at, end + 1);
    }
    at = end;
  }
  return /^(now|сейчас)$/i.test(result.trim()) ? known.now : wantedValue(result, { now, me });
}

// New values of a row: { Имя: value }. "+=" adds an option, a person, a related row or a number, "-=" takes it away.
export function fillChanges(text, table, row, read, place) {
  const result = {};
  for (const { name, sign, text: words } of parseChanges(text)) {
    const value = fillValues(words, table, row, read, place);
    const column = table.columns[columnAt(table, name)];
    if (sign === "=" || !column) {
      result[name] = value;
      continue;
    }
    const cell = result[column.name] ?? row.cells[table.columns.indexOf(column)] ?? "";
    if (column.type === "number") {
      result[column.name] = String(Math.round((Number(String(cell).replace(",", ".")) + Number(`${sign[0]}1`) * Number(value.replace(",",
        "."))) * 1e6) / 1e6);
    } else if (["relation", "person"].includes(column.type) || CHOICE_TYPES.includes(column.type)) {
      const split = list => (column.type === "relation" ? relationNames(String(list))
        : String(list).split(",").map(part => part.trim()).filter(Boolean));
      const given = split(Array.isArray(value) ? value.join(", ") : value);
      const has = (list, one) => list.some(entry => entry.toLowerCase() === one.toLowerCase());
      const before = Array.isArray(cell) ? cell : split(cell);
      const next = sign === "+=" ? [...before, ...given.filter(one => !has(before, one))] : before.filter(one => !has(given, one));
      result[column.name] = column.type === "relation" ? next : next.join(", ");
    } else {
      result[column.name] = sign === "+=" ? `${cell}${value}` : String(cell).replace(value, "");
    }
  }
  return result;
}

// ---------------- rules ----------------
const TEST = /^(.+?)\s+(=|!=|>=|<=|>|<|~|!~)(?:\s+(.*))?$/;

function parseTrigger(text) {
  const words = text.trim();
  if (/^(added|any)$/i.test(words)) {
    return { kind: words.toLowerCase() };
  }
  if (isEvery(words)) {
    return { kind: "every", plan: parseEvery(words), words };
  }
  const form = words.match(/^form(?:\s+(.+))?$/i);
  if (form) {
    return { kind: "form", view: form[1] || "" };
  }
  const arrives = words.match(/^(.+?)\s+arrives(?:\s+at\s+(\d{1,2}:\d{2}))?$/i);
  if (arrives) {
    return { kind: "arrives", column: arrives[1], at: (arrives[2] || "09:00").padStart(5, "0") };
  }
  const gets = words.match(/^(.+?)\s+(gets|loses)(?:\s+(.+))?$/i);
  if (gets) {
    return { kind: gets[2].toLowerCase(), column: gets[1], value: gets[3] || "" };
  }
  const test = words.match(TEST);
  return test ? { kind: "test", column: test[1], sign: test[2], value: test[3] || "" } : { kind: "changed",
    column: words.replace(/\s+changed$/i, "") };
}

// -> { isOff, triggers, joint: "and" | "or", view, values: [{ name, text }], actions }; trigger is the first of the triggers.
export function parseRule(text) {
  const match = String(text).match(/^(off\s+)?when\s+(.+?)\s+(do\s+.+)$/is);
  if (!match) {
    throw new Error("Правило пишется так: when Статус = Готово do set Дата=today do notify Алёна: {Название} готово");
  }
  const [head, ...lets] = match[2].split(/\s+let\s+/i);
  const values = lets.map(part => {
    const at = part.indexOf("=");
    if (at < 1) {
      throw new Error(`Переменная пишется так: let итог = prop("Цена") * 2, а не «${part}»`);
    }
    return { name: part.slice(0, at).trim(), text: part.slice(at + 1).trim() };
  });
  const [when, view = ""] = head.split(/\s+in view\s+/i);
  const isAny = /\s+or\s+/i.test(when) && !isEvery(when);
  const isAll = /\s+and\s+/i.test(when) && !isEvery(when);
  if (isAny && isAll) {
    throw new Error("Поводы соединяются или словом and, или словом or, а не обоими сразу");
  }
  const triggers = (isEvery(when) ? [when] : when.split(isAny ? /\s+or\s+/i : /\s+and\s+/i)).map(parseTrigger);
  if (triggers.length > MOST_TRIGGERS) {
    throw new Error(`Поводов больше ${MOST_TRIGGERS}`);
  }
  return { isOff: !!match[1], triggers, trigger: triggers[0], joint: isAny ? "or" : "and", view: view.trim(), values,
    actions: parseActions(match[3]) };
}

const writeTrigger = trigger => ({ added: "added", any: "any", every: trigger.words, form: `form${trigger.view ? ` ${trigger.view}` : ""}`,
  arrives: `${trigger.column} arrives at ${trigger.at}`, gets: `${trigger.column} gets ${trigger.value || ""}`.trim(),
  loses: `${trigger.column} loses ${trigger.value || ""}`.trim(), changed: `${trigger.column} changed`,
  test: `${trigger.column} ${trigger.sign} ${trigger.value}`.trim() }[trigger.kind]);

export const writeRule = ({ isOff, triggers, joint, view, values = [], actions }) => `${isOff ? "off " : ""}when ${
  triggers.map(writeTrigger).join(` ${joint || "and"} `)}${view ? ` in view ${view}` : ""}${
  values.map(({ name, text }) => ` let ${name} = ${text}`).join("")} ${actions.map(writeAction).join(" ")}`;

// Values of "let": each one sees the row and the ones before it.
export function countVariables(rule, row, read) {
  const known = {};
  for (const { name, text } of rule.values) {
    known[name] = read.count(row, text, known);
  }
  return known;
}

// ---------------- templates of rows ----------------
// [{ name, values, page, every, isDefault, views }]: "set Статус=Новый; page [[X.md]]; every day at 09:00; default" or "default Доска,
// Список".
export function readTemplates(table) {
  return table.extras.filter(extra => extra.kind === "template").map(({ name, text }) => {
    const parts = splitOutside(text, (whole, at) => (whole[at] === ";" ? 1 : 0)).map(part => part.trim());
    const after = word => parts.find(part => new RegExp(`^${word}(\\s|$)`, "i").test(part));
    const main = after("default");
    return { name, values: after("set") ? parseValues(after("set").slice(4)) : {}, page: (after("page")
      || "").slice(5).trim().replace(/^\[\[|\]\]$/g, ""),
      every: after("every") || "", isDefault: main !== undefined && !main.slice(8).trim(),
      views: main ? main.slice(8).split(",").map(view => view.trim()).filter(Boolean) : [] };
  });
}

export const writeTemplate = ({ values, page, every, isDefault, views = [] }) => [
  Object.keys(values).length
    ? `set ${Object.entries(values).map(([name, value]) => `${name}=${String(value).replace(/;/g, " ")}`).join(", ")}` : "",
  page ? `page [[${page}]]` : "", every, isDefault ? "default" : views.length ? `default ${views.join(", ")}`
    : ""].filter(Boolean).join("; ");
