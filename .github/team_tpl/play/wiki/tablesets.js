// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// What a new table may begin with: ready sets (tasks, projects, meetings, contacts and others), one table of a wanted view, and the columns
// a name hints at. The page has a copy of this file (cloud/admin.mjs shared).
import { VIEW_KINDS } from "./table.js";

const COLUMNS = {
  status: "column Статус: status = Новый {blue} / В работе {orange} / Готово {green}",
  person: "column Кто: person",
  date: "column Дата: date",
  due: "column Срок: date",
  weight: "column Важность: select = Высокая {red}, Обычная {gray}, Низкая {blue}",
  picture: "column Картинка: files",
  number: "column Число: number",
  sum: "column Сумма: number = dollar 2",
  tags: "column Метки: multi",
  link: "column Ссылка: link",
  phone: "column Телефон: text",
  mail: "column Почта: text",
  note: "column Заметка: text",
  place: "column Место: place",
  isDone: "column Сделано: checkbox",
};
export const nameOfColumn = line => line.match(/^column ([^:]+):/)[1];

// icon: a name of the page's own signs. rows: what stands in the first column to show the sense of the set.
export const TABLE_SETS = {
  tasks: { label: "Задачи", icon: "check", words: "дела todo tasks", first: "Задача", columns: ["status", "person", "due", "weight"],
    views: ["Все: table", "Доска: board; group Статус", "Мои: table; filter Кто = me", "Месяц: calendar; date Срок"] },
  projects: { label: "Проекты", icon: "flow", words: "projects планы", first: "Проект", columns: ["status", "person", "due", "note"],
    views: ["Шкала: timeline; date Срок; size month", "Все: table", "Доска: board; group Статус"] },
  meetings: { label: "Встречи", icon: "calendar", words: "meetings созвоны заметки", first: "Встреча", columns: ["date", "person", "tags",
    "note"],
    views: ["Все: table; sort Дата desc", "Месяц: calendar; date Дата"] },
  contacts: { label: "Контакты", icon: "person", words: "contacts люди crm клиенты", first: "Имя", columns: ["phone", "mail", "link",
    "tags", "note"],
    views: ["Все: table", "Карточки: gallery"] },
  content: { label: "План публикаций", icon: "image", words: "content посты контент", first: "Публикация",
    columns: ["status", "date", "tags", "picture", "link"], views: ["Месяц: calendar; date Дата", "Доска: board; group Статус",
      "Карточки: gallery; cover Картинка"] },
  money: { label: "Расходы", icon: "table", words: "expenses деньги траты бюджет", first: "Расход", columns: ["sum", "date", "tags",
    "note"],
    views: ["Все: table; sort Дата desc; calc Сумма sum", "График: chart; group Дата; by month; count Сумма; size sum; chart column"] },
};

const KINDS = {
  table: { label: "Таблица с видами", icon: "table", words: "база database", columns: ["status", "date"], view: "Таблица: table",
    more: ["Доска: board; group Статус"] },
  board: { label: "Доска по статусу", icon: "board", words: "канбан board kanban", columns: ["status", "person"],
    view: "Доска: board; group Статус" },
  list: { label: "Таблица списком", icon: "list", words: "список list", columns: ["status", "date"], view: "Список: list" },
  calendar: { label: "Календарь", icon: "calendar", words: "calendar месяц", columns: ["date", "person"],
    view: "Календарь: calendar; date Дата" },
  gallery: { label: "Карточки", icon: "image", words: "галерея gallery cards", columns: ["picture", "tags"],
    view: "Карточки: gallery; cover Картинка" },
  timeline: { label: "Шкала времени", icon: "sort", words: "timeline гант gantt", columns: ["due", "person"],
    view: "Шкала: timeline; date Срок; size month" },
  chart: { label: "График", icon: "chart", words: "chart диаграмма столбцы кольцо линия", columns: ["status", "number"],
    view: "График: chart; group Статус; chart column",
    rows: ["| Первое | Новый | 5 |", "| Второе | В работе | 3 |", "| Третье | Готово | 8 |"] },
  feed: { label: "Лента", icon: "comment", words: "feed новости записи", columns: ["date", "tags"], view: "Лента: feed" },
  map: { label: "Карта", icon: "globe", words: "map места", columns: ["place", "note"], view: "Карта: map; place Место" },
  form: { label: "Форма", icon: "edit", words: "form опрос анкета", columns: ["mail", "note"], view: "Форма: form", more: ["Ответы: table"],
    first: "Имя" },
  dashboard: { label: "Панель", icon: "columns", words: "dashboard сводка", columns: ["status", "number"], view: "Таблица: table",
    more: ["График: chart; group Статус; chart column", "Панель: dashboard; row Таблица 50, График 50"] },
};
export const START_KINDS = Object.fromEntries(Object.entries(KINDS).map(([kind, entry]) => [kind, { label: entry.label, icon: entry.icon,
  words: entry.words }]));

// Columns a name hints at, for the window of a new table; without a hint the usual ones.
const HINTS = [[/задач|дел[ао]|todo|task|баг/i, ["status", "person", "due", "weight"]], [/проект|project|план/i, ["status", "person",
  "due"]],
  [/встреч|созвон|meeting|событ/i, ["date", "person", "place"]], [/контакт|клиент|люди|people|crm/i, ["phone", "mail", "link"]],
  [/расход|трат|бюджет|деньг|цен/i, ["sum", "date", "tags"]], [/мест|город|карт[аы]|поездк/i, ["place", "date", "note"]],
  [/пост|контент|публикац|видео|картин/i, ["status", "date", "picture", "link"]]];
export function suggestColumns(name) {
  const found = HINTS.filter(([words]) => words.test(name)).flatMap(([, keys]) => keys);
  return [...new Set([...found, "status", "person", "date", "tags", "number", "isDone", "note", "link", "picture",
    "place"])].map(key => COLUMNS[key]);
}

const safeName = name => String(name || "").replace(/[\r\n`;|]/g, " ").trim();

// set: a word of TABLE_SETS, kind: a word of VIEW_KINDS, columns: own lines "column ..." instead of the ready ones.
export function makeTable({ name, set = "", kind = "", columns = null }) {
  const known = TABLE_SETS[set];
  if (set && !known) {
    throw new Error(`Нет набора «${set}». Есть: ${Object.keys(TABLE_SETS).join(", ")}`);
  }
  if (kind && !KINDS[kind]) {
    throw new Error(`Нет вида «${kind}». Есть: ${Object.keys(VIEW_KINDS).join(", ")}`);
  }
  const base = KINDS[kind || "table"];
  const needed = known && !kind ? known.columns : base.columns;
  const own = columns && known ? columns : columns ? [...columns, ...needed.map(key => COLUMNS[key]).filter(line => viewNeeds(base, line)
    && !columns.some(entry => nameOfColumn(entry) === nameOfColumn(line)))] : needed.map(key => COLUMNS[key]);
  const views = known && !kind ? known.views : [base.view, ...(base.more || [])];
  const names = [known?.first || base.first || "Название", ...own.map(nameOfColumn)];
  const isKnown = view => (view.match(/(?:group|date|cover|place|filter|sort|calc|count) ([^\s;=]+)/g)
    || []).every(word => names.includes(word.split(" ")[1]));
  const kept = views.filter(isKnown);
  const rows = !columns && !known && base.rows ? base.rows : [`|${names.map(() => " |").join("")}`];
  const viewLines = (kept.length ? kept : ["Таблица: table"]).map(view => `view ${view}`).join("\n");
  return `\`\`\`table ${safeName(name) || known?.label || "Таблица"}\n${own.join("\n")}\n${viewLines}\n`
    + `| ${names.join(" | ")} |\n${rows.join("\n")}\n\`\`\`\n`;
}
// A view of the kind cannot live without some of its columns: a board without a status, a map without a place.
const viewNeeds = (base, line) => new RegExp(`(?:group|date|cover|place) ${nameOfColumn(line)}(?:\\b|(?=;|$))`).test(base.view);
