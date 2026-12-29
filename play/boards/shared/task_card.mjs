// A card of a task on the board: its own values, or the window to a row of data (then both are one thing and change together).
// Its own values lie in the same cells a row has, so the drawing, the window with all fields and the files know only one way.
import { dataOf, readSet, valueOf } from "./records.mjs";

const field = (title, kind, order, more = {}) => ({ title, kind, order, ...more });
const cells = {
  cstatus: field("Состояние", "select", 0), cwho: field("Кому", "person", 1), cstart: field("Начало", "date", 2),
  cdue: field("Срок", "date", 3), clink: field("Ссылка", "link", 5), cfiles: field("Файлы", "files", 6),
  otodo: { title: "Сделать", color: "gray", field: "cstatus", order: 0 }, odoing: { title: "В работе", color: "blue", field: "cstatus",
    order: 1 }, odone: { title: "Готово", color: "green", field: "cstatus", order: 2 }, name: { title: "Задача" },
};
export const TASK_SET = Object.freeze({ id: "o_000000000000", type: "records", text: "Карточки", ...Object.fromEntries(Object.entries(cells)
  .flatMap(([key, cell]) => Object.entries(cell).map(([name, value]) => [`cell.${key}.${name}`, value]))) });
export const TASK = { status: "cstatus", who: "cwho", start: "cstart", due: "cdue", link: "clink", files: "cfiles" };
export const STATUS = { todo: "otodo", doing: "odoing", done: "odone" };

// { record, set, records, byId, isLinked, shown (its fields), statusKey }, or null when the row is gone.
export function taskTarget(object, objects) {
  if (!object.record) {
    return { record: object, set: TASK_SET, records: [object], byId: new Map(), isLinked: false, shown: readSet(TASK_SET).fields,
      statusKey: TASK.status };
  }
  const record = objects.get(object.record);
  const data = record && !record.deleted ? dataOf(record.source, objects) : null;
  if (!data?.set) {
    return null;
  }
  const { fields } = readSet(data.set);
  const status = fields.find(entry => entry.kind === "select");
  return { record, set: data.set, records: data.records, byId: data.byId, isLinked: true, shown: fields, statusKey: status?.key || "" };
}

export const tagNames = object => (object.tags || []).map(tag => tag.split("|")[0]);
export const statusOf = task => Object.keys(STATUS).find(name => STATUS[name] === valueOf(task, readSet(TASK_SET).byKey.get(TASK.status),
  TASK_SET)) || "";
