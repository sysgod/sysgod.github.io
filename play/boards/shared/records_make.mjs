// Data made out of words: a set with its fields and rows, rows from a file, stickies that become rows, a table that goes out as a file.
// The page and the service both take it, so a file gives the same rows whoever brings it. Every function returns changes [{ id, set }].
import { changeFor, createObject, newObjectId } from "./objects.mjs";
import { FIELD_KINDS, lastPlace, NAME, newField, newOption, newRecord, nameOfRecord, readDay, readSet, readWords, RECORD_LIMITS, setValue,
  textOfValue, valueOf } from "./records.mjs";
import { cellsOf, linesOf, paintOf } from "./cells.mjs";
import { TASK, tagNames, taskTarget } from "./task_card.mjs";
import { cardsIn } from "./widget_kanban.mjs";
import { rowsOf } from "./widget_table.mjs";
import { barsOf, dayText as barDay } from "./widget_timeline.mjs";

const plain = text => String(text ?? "").replace(/\s+/g, " ").trim().toLowerCase();

export class RecordProblem extends Error {}
const refuse = message => {
  throw new RecordProblem(message);
};

export function kindOf(words) {
  const wanted = plain(words) || "text";
  const found = Object.entries(FIELD_KINDS).find(([kind, label]) => kind === wanted || label.toLowerCase() === wanted);
  return found ? found[0] : refuse(`Нет вида поля «${words}». Есть: ${Object.entries(FIELD_KINDS).map(([kind, label]) => `${kind} (${label})`)
    .join(", ")}`);
}

export function findField(set, wanted) {
  const { fields, name } = readSet(set);
  if (wanted === NAME || plain(wanted) === plain(name)) {
    return { key: NAME, kind: "name", title: name, options: [] };
  }
  return fields.find(field => field.key === wanted) || fields.find(field => plain(field.title) === plain(wanted))
    || refuse(`Нет поля «${wanted}». Есть: ${[name, ...fields.map(field => field.title)].join(", ")}`);
}

// A new set. fields: [{ title, kind, options, unit, look, ... }]. The set lies on the board without a place.
export function makeSet({ title = "", name = "Название", fields = [] }) {
  const set = { ...createObject("records", { x: 0, y: 0 }), text: String(title).slice(0, 300), "cell.name.title": String(name).slice(0,
    200) };
  for (const field of fields.slice(0, RECORD_LIMITS.fields)) {
    const kind = kindOf(field.kind);
    Object.assign(set, newField({ ...set }, { ...field, title: String(field.title ?? "").slice(0, 200), kind }).set);
  }
  return set;
}

// The fields of a row by the names of the fields: { set, add (cells for the set of the data), problems: [sentence] }.
export function fillRow(dataSet, record, values, facts) {
  const set = {};
  const add = {};
  const problems = [];
  let known = dataSet;
  for (const [wanted, words] of Object.entries(values)) {
    const field = findField(known, wanted);
    if (field.kind === "name") {
      set.text = String(words ?? "").slice(0, 5000);
      continue;
    }
    if (field.kind === "updates") {
      problems.push(`Поле «${field.title}»: новость добавляется отдельным действием`);
      continue;
    }
    const said = Array.isArray(words) ? words.join("\n") : typeof words === "boolean" ? (words ? "да" : "нет") : words;
    let answer = readWords(field, said, { set: known, ...facts });
    if (answer.add) {
      for (const title of answer.add) {
        const option = newOption(known, field.key, { title });
        Object.assign(add, option.set);
        known = { ...known, ...option.set };
      }
      answer = readWords(readSet(known).byKey.get(field.key), said, { set: known, ...facts });
    }
    if (answer.problem) {
      problems.push(`Поле «${field.title}»: ${answer.problem}`);
    } else {
      Object.assign(set, setValue(record, field, answer.value));
    }
  }
  return { set, add, problems, known };
}

// Rows in words -> new records. rows: [{ name, values: { field: words }, body, under }] or lists of cells in the order of the fields.
export function makeRows(dataSet, records, rows, facts = {}) {
  if (records.length + rows.length > RECORD_LIMITS.rows) {
    refuse(`В данных не больше ${RECORD_LIMITS.rows} строк, сейчас ${records.length}`);
  }
  const { name, fields } = readSet(dataSet);
  let known = dataSet;
  const add = {};
  const problems = [];
  const made = [];
  let rowAt = lastPlace(records);
  for (const row of rows) {
    const given = Array.isArray(row) ? { name: row[0], values: Object.fromEntries(fields.map((field, index) => [field.key, row[index + 1]])
      .filter(([, words]) => words !== undefined && words !== null && words !== "")) } : row;
    const { name: rowName, text, body, values = {}, color, under } = given;
    const empty = newRecord(dataSet.id, { text: String(rowName ?? text ?? values[name] ?? "").slice(0, 5000), rowAt });
    const filled = fillRow(known, empty, values, { ...facts, records: [...records, ...made] });
    known = filled.known;
    Object.assign(add, filled.add);
    problems.push(...filled.problems.map(problem => `Строка «${nameOfRecord(empty)}». ${problem}`));
    const parent = under && [...records, ...made].find(record => record.id === under || plain(record.text) === plain(under));
    const record = { ...empty, ...filled.set, ...(body ? { body: String(body).slice(0, 20000) } : {}), ...(color ? { color } : {}),
      ...(parent ? { under: parent.id } : {}) };
    made.push(Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null)));
    rowAt += 1;
  }
  return { records: made, add, problems, changes: [...(Object.keys(add).length ? [{ id: dataSet.id, set: add }] : []),
    ...made.map(changeFor)] };
}

// What the columns of a file look like: numbers, days, yes and no, a short list that repeats, else words.
export function guessFields(rows, today) {
  const [head = [], ...body] = rows;
  return head.slice(1, RECORD_LIMITS.fields + 1).map((title, index) => {
    const words = body.map(row => String(row[index + 1] ?? "").trim()).filter(Boolean);
    const all = test => words.length > 0 && words.every(test);
    const different = new Set(words);
    const kind = all(word => /^-?[\d\s]+([.,]\d+)?\s*%?$/.test(word)) ? "number" : all(word => !!readDay(word, today)) ? "date"
      : all(word => /^(да|нет|yes|no|true|false|\+|-)$/i.test(word)) ? "check" : all(word => /^https?:\/\/\S+$/i.test(word)) ? "link"
        : words.length >= 4 && different.size <= Math.min(12, words.length / 2) && all(word => word.length <= 40) ? "select" : "text";
    return { title: String(title ?? "").trim() || `Поле ${index + 1}`, kind,
      ...(kind === "number" && all(word => word.includes("%")) ? { unit: "percent" } : {}) };
  });
}

// ---------------------------------------------------------------- a set out of what lies on the board already

export const START_FIELDS = [
  { title: "Состояние", kind: "select", options: [{ title: "Сделать", color: "gray" }, { title: "В работе", color: "blue" },
    { title: "Готово",
    color: "green" }] }, { title: "Кому", kind: "person" }, { title: "Начало", kind: "date" }, { title: "Срок", kind: "date" },
];

// A sticky, a shape, a text or a card as a row: its first line is the name, the rest is the story, its labels go into a field of labels.
export function rowsOfThings(dataSet, records, things, facts) {
  const { fields } = readSet(dataSet);
  const byKind = kind => fields.find(field => field.kind === kind);
  const rows = things.map(thing => {
    const target = thing.type === "task" && taskTarget(thing, new Map());
    const [first = "", ...rest] = String(thing.text || thing.name || thing.code || "").split("\n");
    const values = {};
    if (thing.type === "task" && target) {
      const from = (key, field) => {
        const own = readSet(target.set).byKey.get(key);
        const words = own && textOfValue(valueOf(thing, own, target.set), own, target.set);
        if (field && words) {
          values[field.key] = own.kind === "date" ? valueOf(thing, own, target.set) : words;
        }
      };
      const dates = fields.filter(field => field.kind === "date");
      from(TASK.status, byKind("select"));
      from(TASK.who, byKind("person"));
      from(TASK.start, dates.length > 1 ? dates[0] : null);
      from(TASK.due, dates.length > 1 ? dates[1] : dates[0]);
      from(TASK.link, byKind("link"));
    }
    if (tagNames(thing).length && byKind("multi")) {
      values[byKind("multi").key] = tagNames(thing).join(", ");
    }
    const story = [rest.join("\n"), thing.body || ""].filter(Boolean).join("\n");
    return { name: first.slice(0, 300), values, ...(story ? { body: story } : {}),
      ...(thing.color && thing.type !== "task" && !["yellow", "white"].includes(thing.color) ? { color: thing.color } : {}) };
  });
  return makeRows(dataSet, records, rows, facts);
}

export const mayBecomeRow = thing => ["sticky", "text", "shape", "task", "card", "link"].includes(thing.type) && !thing.locked
  && !thing.record;

// ---------------------------------------------------------------- copies and files

// The same rows once more, rows inside of rows stay inside of their copies.
export function copyRecords(rows, all, { source = null } = {}) {
  const ids = new Map(rows.map(row => [row.id, newObjectId()]));
  let rowAt = lastPlace(all);
  return rows.map(row => {
    const { author, authorName, created, item, itemRev, itemProblem, ...rest } = row;
    // A copy is a new row: it has no number in the tracker. In a copy of the whole table the number stays as a link to read.
    if (item && !source) {
      Object.keys(rest).filter(name => String(rest[name]).endsWith(`/item/${item}`))
        .forEach(name => [name, name.replace(/v$/, "t")].forEach(gone => delete rest[gone]));
    }
    const under = ids.get(row.under) || (source ? undefined : row.under);
    const copy = { ...rest, id: ids.get(row.id), source: source || row.source, rowAt: rowAt++, under };
    // «Зависит от»: links to rows that are copied too go to the copies.
    for (const field of Object.keys(copy).filter(name => /^cell\.[a-z0-9]+\.[0-9a-f]{12}$/.test(name))) {
      const target = ids.get(`o_${field.split(".")[2]}`);
      if (target) {
        delete copy[field];
        copy[`${field.slice(0, -12)}${target.slice(2)}`] = 1;
      }
    }
    return Object.fromEntries(Object.entries(copy).filter(([, value]) => value !== undefined));
  });
}

// A whole set with its rows under new numbers: what is changed in the copy stays in the copy.
export function copySet(set, records, title = set.text) {
  const { author, authorName, created, tracker, ...rest } = set;
  Object.keys(rest).filter(name => /^cell\.[a-z0-9]+\.tracker$/.test(name)).forEach(name => delete rest[name]);
  const copy = { ...rest, id: newObjectId(), text: title };
  return { set: copy, records: copyRecords(records, [], { source: copy.id }) };
}

export function rowsOfTable(answer) {
  const { set, fields, shown, byId } = answer;
  return [[readSet(set).name, ...fields.map(field => field.title), "Описание"], ...shown.map(record => [record.text || "",
    ...fields.map(field => {
      const value = valueOf(record, field, set);
      return field.kind === "date" ? value : field.kind === "link" && value ? value.url : field.kind === "number"
        && typeof value === "number"
        ? String(value).replace(".", ",") : textOfValue(value, field, set, byId);
    }), record.body || ""])];
}

export function rowsOfTasks(tasks, objects) {
  const rows = tasks.map(task => ({ task, target: taskTarget(task, objects) })).filter(({ target }) => target);
  const word = (target, key) => {
    const field = readSet(target.set).byKey.get(key);
    const value = field ? valueOf(target.record, field, target.set) : "";
    return field ? (field.kind === "date" ? value : field.kind === "link" && value ? value.url : textOfValue(value, field, target.set))
      : "";
  };
  return [["Карточка", "Состояние", "Кому", "Начало", "Срок", "Метки", "Ссылка", "Описание"], ...rows.map(({ task, target }) => {
    const { fields } = readSet(target.set);
    const dates = fields.filter(field => field.kind === "date");
    const own = kind => fields.find(field => field.kind === kind)?.key;
    return [target.record.text || "", word(target, target.statusKey), word(target, own("person")), word(target, dates.length > 1
      ? dates[0].key : ""), word(target, (dates[1] || dates[0])?.key), tagNames(task).join(", "), word(target, own("link")),
    target.record.body || ""];
  })];
}

// ---------------------------------------------------------------- an older widget of the board as data

const cellWords = (object, key, name = "text") => String(cellsOf(object).get(key)?.[name] ?? "");

// A table, a kanban or a time line of the board: { title, name, fields, rows (name, values by the titles of the fields, color) }.
export function planOfWidget(object, today) {
  if (object.type === "table") {
    const rows = rowsOf(object);
    const [head, ...body] = rows;
    const fields = guessFields(rows, today);
    return { title: object.text || "Таблица", name: String(head[0] || "Название"), fields, view: "table",
      rows: body.map(row => ({ name: row[0], values: Object.fromEntries(fields.map((field, index) => [field.title, row[index + 1]])
        .filter(([, words]) => String(words ?? "").trim())) })) };
  }
  if (object.type === "kanban") {
    const columns = linesOf(object, "columns");
    const title = key => cellWords(object, key) || "Без названия";
    return { title: object.text || "Канбан", fields: [{ title: "Состояние", kind: "select",
      options: columns.map(key => ({ title: title(key),
      ...(paintOf(object, key) ? { color: paintOf(object, key) } : {}) })) }, ...START_FIELDS.slice(1)], view: "kanban",
    rows: columns.flatMap(key => cardsIn(object, key).map(card => ({ name: String(card.text ?? ""), values: { "Состояние": title(key),
      ...(card.person ? { "Кому": String(card.person) } : {}) }, color: paintOf(object, card.key) }))) };
  }
  const lines = linesOf(object, "rows");
  const title = key => cellWords(object, key) || "Без названия";
  return { title: object.text || "Лента", fields: [{ title: "Ряд", kind: "select", options: lines.map(title) }, { title: "Начало",
    kind: "date" }, { title: "Срок", kind: "date" }], view: "timeline", rows: barsOf(object).map(bar => ({ name: String(bar.text ?? ""),
    values: { "Ряд": title(bar.row), "Начало": barDay(bar.start), "Срок": barDay(bar.end) }, color: paintOf(object, bar.key) })) };
}
export const mayBecomeData = object => ["table", "kanban", "timeline"].includes(object.type) && !object.locked;
