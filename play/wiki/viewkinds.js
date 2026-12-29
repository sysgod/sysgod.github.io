// Names of the choices a view has. A file without imports: the window of a view reads them while the other modules are still loading.
export const GROUP_TYPES = ["select", "status", "person", "checkbox", "multi", "date", "number", "item", "relation", "text", "creator",
  "editor", "created", "edited", "formula", "rollup", "verification", "place"];
export const OPEN_MODES = { "": "Окном по центру", side: "Сбоку", full: "Страницей" };
// What may stand on top of a card beside a column with files.
export const COVERS = { page: "Обложка страницы строки", content: "Начало текста страницы" };
export const TIMELINE_STEPS = { hours: "Часы", day: "День", week: "Неделя", biweek: "Две недели", month: "Месяц", quarter: "Квартал",
  year: "Год", years: "Пять лет" };
export const CHART_KINDS = { column: "Столбцы", bar: "Полосы", line: "Линия", donut: "Кольцо", number: "Число" };
// "mix" tells names apart; the others are one colour from light to dark, for things that have an order.
export const PALETTES = { mix: { label: "Разные" }, blue: { label: "Синий" }, green: { label: "Зелёный" }, orange: { label: "Оранжевый" },
  violet: { label: "Фиолетовый" },
  pink: { label: "Розовый" }, gray: { label: "Серый" } };
export const VIEW_ICONS = { table: "table", board: "columns", list: "list", gallery: "image", calendar: "calendar", timeline: "sort",
  chart: "chart",
  feed: "comment", form: "form", dashboard: "board", map: "globe" };
