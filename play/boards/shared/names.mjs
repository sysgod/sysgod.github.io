// Names of things on a board: types, shapes, line ends, colours. Only words, no rules (fields.mjs) and no drawing (shapes.mjs).

// solid: takes place on the board, can be dragged, aligned, connected. The others hang on something or have no place at all.
export const TYPE_LABEL = {
  sticky: "стикер", text: "текст", shape: "фигура", frame: "рамка", connector: "связь", picture: "картинка", pen: "рисунок",
  card: "карточка трекера", wiki: "страница вики", link: "ссылка", comment: "комментарий", reply: "ответ", table: "таблица",
  kanban: "канбан", timeline: "план по датам", mindmap: "карта мыслей", doc: "документ", code: "код", chart: "график", lanes: "дорожки",
  sticker: "наклейка", media: "файл", embed: "встроенная страница",
};
export const OBJECT_TYPES = Object.keys(TYPE_LABEL);
export const WIDGET_TYPES = ["table", "kanban", "timeline", "mindmap", "doc", "code", "chart", "lanes"];
export const CONTAINER_TYPES = ["frame", "lanes"];

// What can be done with a type. A block adds its own types to these lists by "traits" in its shared/kinds_<block>.mjs.
// placeless: has no place of its own on the board (an answer in a talk, a row of a table), so nothing draws, chooses or moves it.
export const TRAITS = {
  placeless: ["reply"],
  editable: ["sticky", "text", "shape", "frame", "connector", "link", "media", "embed", "chart"],
  oneLine: ["frame", "connector", "link", "media", "embed", "chart"],
  written: ["sticky", "text", "shape"],
  turned: ["sticky", "shape", "text", "picture", "sticker"],
  keepsShape: ["sticky", "picture"],
  votable: ["sticky", "shape", "text", "picture", "card", "link", "wiki", "frame"],
  pictured: ["picture", "link", "embed"],
  opened: ["card", "wiki", "link", "picture", "media", "embed"],
  nested: [],
  uncolored: ["picture", "card", "wiki", "link", "comment", "media", "embed", "sticker"],
};

// The picture a thing shows, as a number of a file: the picture itself, the picture of a page, the still of a video.
export const pictureIn = object => (TRAITS.pictured.includes(object.type) ? object.file : object.still) || "";

export const SHAPE_KITS = {
  basic: { label: "Основные", shapes: {
    rectangle: "Прямоугольник", rounded: "Скруглённый", ellipse: "Эллипс", diamond: "Ромб", triangle: "Треугольник", arrow: "Стрелка",
    cylinder: "Цилиндр", cloud: "Облако", pill: "Капсула", parallelogram: "Параллелограмм", trapezoid: "Трапеция", pentagon: "Пятиугольник",
    hexagon: "Шестиугольник", octagon: "Восьмиугольник", star: "Звезда", cross: "Крест", arrow_left: "Стрелка влево",
    arrow_both: "Двойная стрелка", chevron: "Шеврон", speech: "Реплика", brace_left: "Скобка слева", brace_right: "Скобка справа",
    container: "Контейнер" } },
  flow: { label: "Блок-схема", shapes: {
    document: "Документ", documents: "Документы", subprocess: "Подпроцесс", manual_input: "Ручной ввод", manual: "Ручная операция",
    delay: "Ожидание", display: "Показ", storage: "Внутренняя память", stored_data: "Хранимые данные", offpage: "На другую страницу",
    merge: "Слияние", or_junction: "Или", sum_junction: "Сумма", punch_card: "Карта", loop_limit: "Граница цикла", note: "Заметка" } },
  bpmn: { label: "BPMN", shapes: {
    event_start: "Начало", event_middle: "Событие", event_end: "Конец", event_message: "Сообщение", event_timer: "Таймер",
    gateway_one: "Одно из", gateway_all: "Все сразу", gateway_any: "Любые", task_user: "Задача человека",
      task_service: "Задача сервиса" } },
  uml: { label: "UML", shapes: {
    uml_class: "Класс", actor: "Актёр", package: "Пакет", component: "Компонент", lifeline: "Линия жизни", interface: "Интерфейс" } },
  wireframe: { label: "Экраны", shapes: {
    browser: "Окно браузера", phone: "Телефон", button: "Кнопка", input: "Поле ввода", dropdown: "Список выбора", checkbox: "Галочка",
    radio: "Выбор одного", toggle: "Переключатель", slider: "Ползунок", search: "Поиск", image_box: "Место картинки", avatar: "Аватар",
    text_lines: "Строки текста", progress: "Полоса хода" } },
};
export const SHAPE_LABEL = Object.assign({}, ...Object.values(SHAPE_KITS).map(kit => kit.shapes));
export const SHAPES = Object.keys(SHAPE_LABEL);

export const SIDES = ["top", "right", "bottom", "left"];
export const LINE_STYLES = ["straight", "elbow", "curve"];
export const LINE_ENDS = {
  none: "Без конца", arrow: "Стрелка", triangle: "Треугольник", triangle_open: "Пустой треугольник", diamond: "Ромб",
  diamond_open: "Пустой ромб", circle: "Круг", circle_open: "Пустой круг", bar: "Черта", crow: "Много", crow_one: "Один или много",
  crow_zero: "Ноль или много", one_only: "Ровно один", one_zero: "Ноль или один",
};
export const STROKES = { solid: "Сплошная", dash: "Штрихи", dot: "Точки", none: "Без линии" };
export { FONTS } from "./fonts.mjs";
export const CHART_KINDS = { bar: "Столбцы", stacked: "Сложенные столбцы", line: "Линии", area: "Площадь", pie: "Круг", ring: "Кольцо" };
export const FRAME_SIZES = {
  free: { label: "Своя", width: 900, height: 600 }, wide: { label: "16:9", width: 1280, height: 720 },
  classic: { label: "4:3", width: 1024, height: 768 }, square: { label: "Квадрат", width: 800, height: 800 },
  page: { label: "A4 стоя", width: 794, height: 1123 }, page_wide: { label: "A4 лёжа", width: 1123, height: 794 },
  phone: { label: "Телефон", width: 390, height: 844 }, tablet: { label: "Планшет", width: 820, height: 1180 },
};

// fill: the body of a sticky or a shape. strong: lines, pen and coloured text. Names, not values, are stored, so a theme can differ.
export const PALETTE = {
  yellow: { label: "Жёлтый", fill: "#ffe066", strong: "#e8a200" },
  orange: { label: "Оранжевый", fill: "#ffc078", strong: "#e8590c" },
  red: { label: "Красный", fill: "#ffa8a8", strong: "#e03131" },
  pink: { label: "Розовый", fill: "#fcc2d7", strong: "#d6336c" },
  violet: { label: "Фиолетовый", fill: "#d0bfff", strong: "#7048e8" },
  blue: { label: "Голубой", fill: "#a5d8ff", strong: "#1c7ed6" },
  teal: { label: "Бирюзовый", fill: "#99e9f2", strong: "#0c8599" },
  green: { label: "Зелёный", fill: "#b2f2bb", strong: "#2f9e44" },
  gray: { label: "Серый", fill: "#dee2e6", strong: "#868e96" },
  white: { label: "Белый", fill: "#ffffff", strong: "#ced4da" },
  black: { label: "Чёрный", fill: "#343a40", strong: "#212529" },
};
