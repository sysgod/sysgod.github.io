// Records of the studio's tracker as rows of data: which field of the table is which field of the tracker, and the way there and back.
// The set carries `tracker` (what to show: project=…&status=… or codes=…), its fields and options `cell.<key>.tracker` (the name in the
// tracker), a row `item` (its number), `itemRev` (which state of the tracker it shows), `itemProblem` (why the tracker refused).
import { cellField } from "./cells.mjs";
import { makeSet } from "./records_make.mjs";
import { newRecord, readPeople, readSet, setValue, valueOf } from "./records.mjs";

const STATUSES = [["triage", "Разобрать", "gray"], ["new", "Новое", "blue"], ["clarify", "Ждёт уточнения", "orange"],
  ["planned", "В плане", "teal"], ["in_work", "В работе", "yellow"], ["check", "Проверить", "violet"], ["done", "Готово", "green"],
  ["analyzed", "Оценена", "teal"], ["prototype", "Прототип", "pink"], ["production", "В продакшене", "green"], ["parked", "Отложена",
    "gray"],
  ["rejected", "Отклонено", "red"], ["duplicate", "Дубликат", "gray"]];
const PRIORITIES = [["blocker", "Блокер", "red"], ["high", "Высокий", "orange"], ["normal", "Обычный", "blue"], ["low", "Низкий", "gray"]];
const TYPES = [["bug", "Баг", "red"], ["change", "Правка", "orange"], ["task", "Задача", "blue"], ["idea", "Идея", "violet"]];
const options = list => list.map(([tracker, title, color]) => ({ tracker, title, color }));

export const TRACKER_FIELDS = [{ title: "Состояние", kind: "select", tracker: "status", options: options(STATUSES) },
  { title: "Кому", kind: "person", tracker: "assignee" }, { title: "Начало", kind: "date", tracker: "start_date" },
  { title: "Срок", kind: "date", tracker: "due_date" }, { title: "Важность", kind: "select", tracker: "priority",
    options: options(PRIORITIES) },
  { title: "Вид", kind: "select", tracker: "type", options: options(TYPES) }, { title: "Номер", kind: "link", tracker: "code" }];

// A board of planning (core/planner.mjs) stands on two more fields: the sprint is `cycle` of the tracker, its size is the estimate in hours
// or an own number of the project (custom.<name>).
const SPRINT_COLOR = { past: "gray", now: "green", next: "blue" };
const shortDay = day => `${Number(day.slice(8))}.${day.slice(5, 7)}`;
export const sprintOption = ({ id, title, first, last, state }) => ({ tracker: String(id),
  title: `${title}, ${shortDay(first)}–${shortDay(last)}`, color: SPRINT_COLOR[state] });
export const plannerFields = (cycles, points) => [{ title: "Спринт", kind: "select", tracker: "cycle", options: cycles.map(sprintOption) },
  { title: points || "Оценка", kind: "number", tracker: points ? `custom.${points}` : "estimate", ...(points ? {} : { unit: "ч" }) },
  ...TRACKER_FIELDS];
const isNumber = value => typeof value === "number" && Number.isFinite(value);

function valueIn(item, name) {
  if (name === "estimate") {
    return item.estimate ? Math.round(item.estimate / 60 * 100) / 100 : null;
  }
  if (name.startsWith("custom.")) {
    const value = Number(item.custom?.[name.slice(7)] ?? NaN);
    return isNumber(value) ? value : null;
  }
  return name === "cycle" ? String(item.cycle || "") : item[name] || "";
}

export const queryText = query => new URLSearchParams(Object.entries(query).filter(([, value]) => value)).toString();
export const readQuery = text => Object.fromEntries(new URLSearchParams(text || ""));
export const isFromTracker = set => typeof set?.tracker === "string";
export const isLive = set => ["project", "team"].some(name => readQuery(set?.tracker)[name]);

export const trackerSet = (title, query, fields = TRACKER_FIELDS) => ({ ...makeSet({ title, name: "Запись", fields }),
  tracker: queryText(query) });

// The number of a row is counted from the number in the tracker, so two people who bring the same record at once make one row.
export async function rowId(setId, code) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${setId}:${code}`)));
  return `o_${[...bytes.slice(0, 6)].map(byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

const mappedFields = set => readSet(set).fields.filter(field => field.tracker);
export const trackerAddress = code => `../tracker/#/item/${code}`;

// What the row has to hold to show this record: fields to set. nameOf: person id -> name.
export function rowFields(set, record, item, nameOf) {
  const wanted = { text: String(item.title || "").slice(0, 5000), item: item.code, itemRev: item.rev || 0, itemProblem: null };
  for (const field of mappedFields(set)) {
    const value = valueIn(item, field.tracker);
    if (field.tracker === "code") {
      Object.assign(wanted, { [cellField(field.key, "v")]: trackerAddress(item.code), [cellField(field.key, "t")]: item.code });
    } else if (field.kind === "select") {
      Object.assign(wanted, setValue(record, field, field.options.find(option => option.tracker === value)?.key || ""));
    } else if (field.kind === "person") {
      Object.assign(wanted, setValue(record, field, value ? [{ id: value, name: nameOf(value) }] : []));
    } else {
      Object.assign(wanted, setValue(record, field, value));
    }
  }
  return wanted;
}

export const emptyRow = (setId, id, rowAt) => ({ ...newRecord(setId, { rowAt }), id });

// What a changed row asks of the tracker: { changes, problem }. fields: names of the changed fields of the object.
export function trackerChanges(set, record, fields) {
  const changes = {};
  if (fields.includes("text")) {
    changes.title = String(record.text || "").trim();
  }
  for (const field of mappedFields(set)) {
    if (!fields.some(name => name.startsWith(`cell.${field.key}.`))) {
      continue;
    }
    if (field.tracker === "code") {
      return { changes, problem: "Номер записи даёт трекер, поменять его нельзя" };
    }
    const value = valueOf(record, field, set);
    if (field.kind === "select") {
      const option = field.options.find(entry => entry.key === value);
      if (value && !option?.tracker) {
        return { changes, problem: `В трекере нет значения «${option?.title || ""}» для поля «${field.title}»` };
      }
      changes[field.tracker] = field.tracker === "cycle" ? Number(option?.tracker || 0) : option?.tracker || "";
    } else if (field.kind === "person") {
      const people = readPeople(record[cellField(field.key, "v")]);
      if (people.length > 1) {
        return { changes, problem: "В трекере за запись отвечает один человек" };
      }
      changes[field.tracker] = people[0]?.id || "";
    } else if (field.tracker === "estimate") {
      changes.estimate = Math.round((isNumber(value) ? value : 0) * 60);
    } else if (field.tracker.startsWith("custom.")) {
      changes.custom = { ...changes.custom, [field.tracker.slice(7)]: isNumber(value) ? value : null };
    } else {
      changes[field.tracker] = value || "";
    }
  }
  return { changes, problem: "" };
}
