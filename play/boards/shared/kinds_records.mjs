// Block "records": its types and fields. The set and its rows have no place on the board, only views and cards do.
import { VIEW_KINDS } from "./records.mjs";
import { identifier, key, oneOf, string } from "./rules.mjs";

// Between two neighbours there is always a number, so moving a row changes only that row.
const place = value => {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e9) {
    throw new Error("нужно число");
  }
  return value;
};

const boardNumber = value => {
  if (!/^b_[0-9a-f]{12}$/.test(value)) {
    throw new Error("нужен номер доски b_…");
  }
  return value;
};

const choice = label => ({ rule: key, label });

export const RECORDS_KINDS = {
  types: {
    records: { label: "данные", isWidget: true, traits: ["placeless", "uncolored"], defaults: { width: 1, height: 1, text: "" } },
    record: { label: "строка данных", isWidget: true, traits: ["placeless"], defaults: { width: 1, height: 1, text: "" } },
    dataview: { label: "таблица данных", isWidget: true, traits: ["uncolored"], defaults: { width: 940, height: 520, text: "",
      view: "table" } },
    task: { label: "карточка задачи", isWidget: true, defaults: { width: 300, height: 150, text: "" } },
  },
  fields: {
    view: { rule: oneOf(Object.keys(VIEW_KINDS)), label: "вид" },
    under: { rule: identifier, label: "внутри строки" },
    rowAt: { rule: place, label: "место строки" },
    record: { rule: identifier, label: "строка данных" },
    tracker: { rule: string(1000), label: "что взять из трекера" },
    itemRev: { rule: place, label: "состояние записи" },
    itemProblem: { rule: string(300), label: "отказ трекера" },
    home: { rule: boardNumber, label: "доска, где лежат строки" },
    groupBy: choice("группы"), columnBy: choice("столбцы"), laneBy: choice("дорожки"), startBy: choice("поле начала"),
    endBy: choice("поле срока"), colorBy: choice("цвет по полю"), barText: choice("слова на полосе"), moodBy: choice("кривая"), loadBy: choice("нагрузка столбцов"),
    cardLook: { rule: oneOf(["plain", "rich"]), label: "вид карточек" },
    pathColor: { rule: oneOf(["lane", "stage"]), label: "цвет пути" },
  },
};
