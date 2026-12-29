// What a view shows of a set: filter, search, order, groups, totals, colours by rules. Pure rules over the objects.
import { cellsOf } from "./cells.mjs";
import { dataOf, dayNumber, dayText, NAME, readSet, RECORD_LIMITS, showNumber, textOfValue, valueOf } from "./records.mjs";

// ---------------------------------------------------------------- conditions

const EMPTY = { empty: "пусто", filled: "заполнено" };
export const TESTS = {
  words: { has: "содержит", hasnt: "не содержит", is: "равно", ...EMPTY },
  number: { is: "равно", more: "больше", less: "меньше", between: "от и до", ...EMPTY },
  date: { is: "в этот день", before: "до", after: "после", today: "сегодня", week: "ближайшие 7 дней", past: "уже прошло", ...EMPTY },
  option: { any: "одно из", none: "ни одно из", ...EMPTY },
  person: { any: "один из", me: "это я", ...EMPTY },
  check: { on: "отмечено", off: "не отмечено" },
  list: { ...EMPTY },
};
const FAMILY = { name: "words", text: "words", link: "words", number: "number", date: "date", select: "option", multi: "option",
  person: "person", check: "check", updates: "list", files: "list", depends: "list" };
export const familyOf = (field, sample) => (field.kind === "formula" ? (typeof sample === "number" ? "number" : "words")
  : FAMILY[field.kind] || "words");
export const NO_VALUE = ["empty", "filled", "today", "week", "past", "me", "on", "off"];

const plain = text => String(text ?? "").trim().toLowerCase();
const isEmptyValue = value => value === "" || value === null || value === undefined || value === false
  || (Array.isArray(value) && !value.length) || !!value?.problem;
const number = text => Number(String(text ?? "").replace(/\s/g, "").replace(",", "."));

export function passes(value, { test, value: wanted = "", until = "" }, field, set, { today, me = "" }) {
  if (test === "empty" || test === "filled") {
    return isEmptyValue(value) === (test === "empty");
  }
  const family = familyOf(field, value);
  const list = String(wanted).split("\n").filter(Boolean);
  if (family === "check") {
    return !!value === (test === "on");
  }
  if (family === "number") {
    if (typeof value !== "number" || !Number.isFinite(number(wanted))) {
      return false;
    }
    return { is: value === number(wanted), more: value > number(wanted), less: value < number(wanted),
      between: value >= number(wanted) && value <= number(until) }[test] ?? true;
  }
  if (family === "date") {
    const near = value ? dayNumber(value) - dayNumber(today) : NaN;
    return { is: value === wanted, before: !!value && value < wanted, after: !!value && value > wanted, today: near === 0,
      week: near >= 0 && near < 7, past: near < 0 }[test] ?? true;
  }
  if (family === "option" || family === "person") {
    const have = field.kind === "person" ? value.map(person => person.id) : [].concat(value || []);
    if (test === "me") {
      return have.includes(me);
    }
    return list.length ? list.some(entry => have.includes(entry)) === (test !== "none") : true;
  }
  const words = plain(textOfValue(value, field, set));
  return !plain(wanted) || ({ has: words.includes(plain(wanted)), hasnt: !words.includes(plain(wanted)), is: words === plain(wanted) }[test]
    ?? true);
}

const listOf = (view, letter) => [...cellsOf(view)].filter(([key]) => key[0] === letter).map(([key, cell]) => ({ key, ...cell }))
  .sort((first, second) => (first.order ?? 0) - (second.order ?? 0) || (first.key < second.key ? -1 : 1));
export const filtersOf = view => listOf(view, "f").filter(filter => filter.f && filter.test);
export const sortsOf = view => listOf(view, "s").filter(sort => sort.f);

export const nameField = set => ({ key: NAME, kind: "name", title: readSet(set).name });
export const fieldOf = (set, key) => (key === NAME ? nameField(set) : readSet(set).byKey.get(key));

// Conditions of one group must all hold; it is enough when one group holds.
function filterOf(view, set, facts) {
  const groups = new Map();
  for (const filter of filtersOf(view)) {
    const field = fieldOf(set, filter.f);
    if (field) {
      groups.set(filter.grp ?? 0, [...(groups.get(filter.grp ?? 0) || []), { filter, field }]);
    }
  }
  const list = [...groups.values()];
  return record => !list.length || list.some(group => group.every(({ filter, field }) => passes(valueOf(record, field, set), filter, field,
    set, facts)));
}

// ---------------------------------------------------------------- order

function sortKey(record, field, set) {
  const value = valueOf(record, field, set);
  if (isEmptyValue(value) && field.kind !== "check") {
    return null;
  }
  const { optionByKey } = readSet(set);
  const options = field.kind === "select" || field.kind === "multi" ? field.options.map(option => option.key) : null;
  return { number: () => value, check: () => (value ? 1 : 0), date: () => value, select: () => options.indexOf(optionByKey.get(value)?.key),
    multi: () => options.indexOf(value[0]), updates: () => value[0].at || 0, files: () => value.length, depends: () => value.length,
    formula: () => (typeof value === "number" ? value : plain(value)) }[field.kind]?.() ?? plain(textOfValue(value, field, set));
}

const collator = new Intl.Collator("ru", { numeric: true });
const compare = (first, second) => (typeof first === "number" && typeof second === "number" ? first - second
  : collator.compare(String(first), String(second)));

// Empty values stand last in both directions, as in every table people know.
function sorted(records, view, set) {
  const sorts = sortsOf(view).map(sort => ({ field: fieldOf(set, sort.f), sign: sort.way === "down" ? -1 : 1 })).filter(sort => sort.field);
  if (!sorts.length) {
    return records;
  }
  const keyed = records.map((record, index) => ({ record, index, keys: sorts.map(({ field }) => sortKey(record, field, set)) }));
  keyed.sort((first, second) => {
    for (let i = 0; i < sorts.length; i++) {
      const [one, other] = [first.keys[i], second.keys[i]];
      const step = one === null || other === null ? (one === null ? 1 : 0) - (other === null ? 1 : 0) : compare(one, other) * sorts[i].sign;
      if (step) {
        return step;
      }
    }
    return first.index - second.index;
  });
  return keyed.map(({ record }) => record);
}

// ---------------------------------------------------------------- the answer

const answers = new WeakMap();

// { set, fields, shown (rows after filter, search and order), all, isMissing }. Kept until the rows, the view or the question change.
export function queryView(view, objects, { search = "", today = "2026-01-01", me = "" } = {}) {
  const data = dataOf(view.source, objects);
  const { set, records, byId } = data;
  if (!set) {
    return { view, set: null, fields: [], shown: [], all: [], records: [], byId, isMissing: true };
  }
  const question = `${search}|${today}|${me}`;
  const known = answers.get(view);
  if (known?.data === data && known.question === question) {
    return known.answer;
  }
  const { fields } = readSet(set);
  const isShown = filterOf(view, set, { today, me });
  const words = plain(search);
  const all = [nameField(set), ...fields];
  const found = record => !words || all.some(field => plain(textOfValue(valueOf(record, field, set), field, set, byId)).includes(words))
    || plain(record.body).includes(words);
  const shown = sorted(records.filter(record => isShown(record) && found(record)), view, set);
  const answer = { view, set, fields, shown, all: records, records, byId, isMissing: false, isFiltered: shown.length < records.length };
  answers.set(view, { data, question, answer });
  return answer;
}

export const isHiddenIn = (view, key) => !!cellsOf(view).get(key)?.hide;
export const isFoldedIn = (view, key) => !!cellsOf(view).get(key)?.fold;

// Rows inside of rows, flat, in the order they are shown: [{ record, depth, count, isFolded }]. A child without its parent on the screen
// stands as a top row, so a filter never hides what it has found.
export function ladder(records, view) {
  const isHere = new Set(records.map(record => record.id));
  const children = new Map();
  const tops = [];
  for (const record of records) {
    if (record.under && record.under !== record.id && isHere.has(record.under)) {
      children.set(record.under, [...(children.get(record.under) || []), record]);
    } else {
      tops.push(record);
    }
  }
  const lines = [];
  const seen = new Set();
  const put = (record, depth) => {
    if (seen.has(record.id)) {
      return;
    }
    seen.add(record.id);
    const inside = children.get(record.id) || [];
    const isFolded = inside.length > 0 && isFoldedIn(view, record.id.slice(2));
    lines.push({ record, depth, count: inside.length, isFolded });
    if (isFolded) {
      inside.forEach(child => markSeen(child));
    } else {
      inside.forEach(child => put(child, Math.min(depth + 1, RECORD_LIMITS.depth)));
    }
  };
  const markSeen = record => {
    if (!seen.has(record.id)) {
      seen.add(record.id);
      (children.get(record.id) || []).forEach(markSeen);
    }
  };
  tops.forEach(record => put(record, 0));
  // A circle has no top: it is shown from its first row on.
  records.forEach(record => put(record, 0));
  return lines;
}

// Groups by a field: [{ key, title, color, records }]. A choice keeps the order of its options, empty groups included when asked.
export function groupsOf(records, field, set, { withEmpty = false } = {}) {
  if (!field) {
    return [{ key: "all", title: "", color: "", records }];
  }
  const groups = new Map();
  const add = (key, title, color, record) => {
    if (!groups.has(key)) {
      groups.set(key, { key, title, color, records: [] });
    }
    if (record) {
      groups.get(key).records.push(record);
    }
  };
  if (field.options?.length && withEmpty) {
    field.options.forEach(option => add(option.key, String(option.title ?? ""), option.color));
  }
  const { optionByKey } = readSet(set);
  for (const record of records) {
    const value = valueOf(record, field, set);
    if (field.kind === "check") {
      add(value ? "on" : "off", value ? field.title : `Не: ${field.title}`, "", record);
    } else if (isEmptyValue(value)) {
      add("none", "Без значения", "", record);
    } else if (field.kind === "select" || field.kind === "multi") {
      [].concat(value).forEach(key => add(key, String(optionByKey.get(key)?.title ?? ""), optionByKey.get(key)?.color, record));
    } else if (field.kind === "person") {
      value.forEach(person => add(`p_${person.id}`, person.name, "", record));
    } else {
      const words = textOfValue(value, field, set);
      add(`w_${words}`, words, "", record);
    }
  }
  const order = (field.options || []).map(option => option.key);
  const place = group => (group.key === "none" ? Infinity : order.indexOf(group.key));
  return [...groups.values()].sort((first, second) => (order.length ? place(first) - place(second) || 0
    : (first.key === "none") - (second.key === "none") || collator.compare(first.title, second.title)));
}

// ---------------------------------------------------------------- totals

export const CALCS = { sum: "Сумма", avg: "Среднее", median: "Середина", min: "Меньшее", max: "Большее", filled: "Заполнено",
  empty: "Пусто", unique: "Разных" };
const NUMERIC = ["sum", "avg", "median"];
export const calcsFor = field => Object.keys(CALCS).filter(name => (NUMERIC.includes(name) ? ["number", "formula"].includes(field.kind)
  : ["min", "max"].includes(name) ? ["number", "formula", "date"].includes(field.kind) : true));

export function calculate(name, records, field, set) {
  const values = records.map(record => valueOf(record, field, set)).filter(value => !isEmptyValue(value));
  if (name === "filled") {
    return String(values.length);
  }
  if (name === "empty") {
    return String(records.length - values.length);
  }
  if (name === "unique") {
    return String(new Set(values.map(value => textOfValue(value, field, set))).size);
  }
  if (field.kind === "date") {
    const days = [...values].sort();
    return days.length ? textOfValue(name === "min" ? days[0] : days[days.length - 1], field, set) : "";
  }
  const numbers = values.filter(value => typeof value === "number").sort((first, second) => first - second);
  if (!numbers.length) {
    return "";
  }
  const sum = numbers.reduce((total, value) => total + value, 0);
  const middle = Math.floor(numbers.length / 2);
  const answer = { sum, avg: sum / numbers.length, min: numbers[0], max: numbers[numbers.length - 1],
    median: numbers.length % 2 ? numbers[middle] : (numbers[middle - 1] + numbers[middle]) / 2 }[name];
  return showNumber(Math.round(answer * 1e6) / 1e6, field);
}

// The colour of a value by the rules of the set: the first rule that holds wins.
export function ruleColor(value, field, set, facts) {
  return readSet(set).rules.find(rule => rule.f === field.key && passes(value, rule, field, set, facts))?.color || "";
}

// A number as a share of its own borders, for a bar: 0..1.
export function shareOf(value, field, records, set) {
  if (typeof value !== "number") {
    return null;
  }
  const isPercent = field.unit === "percent";
  const low = typeof field.min === "number" ? field.min : 0;
  const high = typeof field.max === "number" ? field.max : isPercent ? 100
    : Math.max(...records.map(record => valueOf(record, field, set)).filter(entry => typeof entry === "number"), 1);
  return high > low ? Math.max(0, Math.min(1, (value - low) / (high - low))) : 0;
}

// Which date fields a time line uses: chosen ones, else the first two of the set.
export function spanFields(view, set) {
  const dates = readSet(set).fields.filter(field => field.kind === "date");
  const start = dates.find(field => field.key === view.startBy) || dates[0];
  const end = dates.find(field => field.key === view.endBy) || dates.find(field => field !== start) || start;
  return { start, end };
}

// The days of a row: { from, until } as numbers, or { problem, fixed } when a day is missing or the end stands before the start.
export function daysOf(record, { start, end }, set) {
  const from = start ? valueOf(record, start, set) : "";
  const until = end ? valueOf(record, end, set) : "";
  if (!from && !until) {
    return { problem: "Нет дат" };
  }
  if (!from || !until) {
    return start === end ? { from: dayNumber(from), until: dayNumber(from) }
      : { problem: from ? "Нет срока" : "Нет начала", from: dayNumber(from || until), until: dayNumber(from || until) };
  }
  return from > until ? { problem: "Конец раньше начала", from: dayNumber(until), until: dayNumber(from) }
    : { from: dayNumber(from), until: dayNumber(until) };
}

// One press on such a row: a missing day becomes the other one, crossed days change places, no days at all become today and a week.
export function mendDays(record, { start, end }, set, today) {
  const from = valueOf(record, start, set);
  const until = valueOf(record, end, set);
  const pair = !from && !until ? [today, dayText(dayNumber(today) + 6)] : !from || !until ? [from || until, until || from] : [until, from];
  return { [`cell.${start.key}.v`]: pair[0], [`cell.${end.key}.v`]: pair[1] };
}

