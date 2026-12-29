// The ready parts of a screen: what each is called, how large it comes, what it holds and what it does in a show. How they are drawn lies in
// proto_draw.mjs. Sizes are for a phone 390 wide; a screen of a game multiplies them (proto_devices.mjs, `letters`).
import { isIcon } from "./proto_icons.mjs";

export const PART_GROUPS = { game: "Игра", buttons: "Кнопки", fields: "Поля", choice: "Выбор", bars: "Полосы и меню", lists: "Списки",
  words: "Слова", pictures: "Картинки", state: "Ход и состояние" };

const part = (group, label, words, [width, height], more = {}) => ({ group, label, words, width, height, live: "", cells: "", set: {}, ...more });

// live: what a press does in a show. cells: how the entries of the part stand; each entry may lead to a screen of its own.
// An entry: "Слова", "значок|Слова" or "значок|Слова|подпись".
export const PARTS = {
  counter: part("game", "Счётчик со значком", "монеты ресурс валюта деньги", [116, 38], { set: { partIcon: "coin", text: "1 250", isOn: true } }),
  big_button: part("game", "Большая кнопка", "играть цена купить", [250, 72], { set: { text: "Играть", textSize: 26 } }),
  popup: part("game", "Окно с кнопками", "попап награда диалог", [330, 380], { cells: "popup",
    set: { text: "Уровень пройден", partIcon: "cup", partItems: ["close|", "Забрать", "Удвоить"], textSize: 20 } }),
  game_tabs: part("game", "Полоса вкладок", "таб бар лобби меню внизу", [390, 84], { cells: "across", live: "pick",
    set: { partItems: ["bag|Магазин", "user|Герой", "home|База", "users|Клан", "map|Карта"], partValue: 2, textSize: 11 } }),
  bar_progress: part("game", "Полоса уровня", "опыт ход прогресс", [260, 32], { set: { text: "Уровень 7", partValue: 60, partIcon: "star_full" } }),
  reward: part("game", "Награда", "приз предмет плитка", [92, 104], { set: { partIcon: "gift", text: "×10" } }),
  goods: part("game", "Товары магазина", "набор цена карточки покупка", [350, 330], { cells: "cards",
    set: { partItems: ["coin|Горсть|0,99 $", "coin|Мешок|4,99 $", "gem|Кристаллы|1,99 $", "chest|Сундук|9,99 $"], textSize: 14 } }),
  round_button: part("game", "Круглая кнопка", "иконка сбоку событие", [60, 60], { set: { partIcon: "gift" } }),
  timer: part("game", "Время", "таймер осталось часы", [116, 34], { set: { partIcon: "schedule", text: "02:15" } }),
  ribbon: part("game", "Лента с названием", "заголовок событие", [300, 58], { set: { text: "Событие недели", textSize: 20 } }),
  stars: part("game", "Три звезды", "итог уровня", [210, 80], { set: { partValue: 2 }, live: "rate" }),
  level_map: part("game", "Путь уровней", "карта этапы", [330, 300], { set: { partValue: 3 } }),
  stick: part("game", "Джойстик", "управление палец", [130, 130]),

  button: part("buttons", "Кнопка", "нажать дальше сохранить", [200, 50], { set: { text: "Дальше" } }),
  line_button: part("buttons", "Кнопка контуром", "вторая отмена", [200, 50], { set: { text: "Отмена" } }),
  icon_button: part("buttons", "Кнопка-значок", "иконка", [48, 48], { set: { partIcon: "gear" } }),
  text_button: part("buttons", "Кнопка словами", "ссылка пропустить", [140, 36], { set: { text: "Пропустить" } }),

  field: part("fields", "Поле", "ввод почта имя", [320, 50], { live: "type", set: { text: "Имя" } }),
  password: part("fields", "Пароль", "ввод секрет", [320, 50], { live: "type", set: { text: "Пароль" } }),
  search: part("fields", "Поиск", "найти лупа", [320, 46], { live: "type", set: { text: "Поиск" } }),
  area: part("fields", "Большое поле", "сообщение отзыв текст", [320, 120], { live: "type", set: { text: "Напишите нам" } }),
  picker: part("fields", "Список выбора", "выпадающий язык страна", [320, 50], { live: "choose",
    set: { text: "Язык", partItems: ["Русский", "English", "Deutsch"] } }),
  date: part("fields", "Дата", "день календарь", [200, 50], { live: "type", set: { text: "Дата" } }),

  check: part("choice", "Галочка", "согласен чекбокс", [260, 32], { live: "turn", set: { text: "Запомнить меня", isOn: true } }),
  toggle: part("choice", "Переключатель", "тумблер звук включить", [320, 44], { live: "turn", set: { text: "Звук", isOn: true } }),
  radio: part("choice", "Один из", "радио выбор", [260, 108], { live: "pick", cells: "down",
    set: { partItems: ["Лёгкий", "Обычный", "Сложный"], partValue: 1 } }),
  segments: part("choice", "Выбор в ряд", "сегменты день неделя", [320, 42], { live: "pick", cells: "across",
    set: { partItems: ["День", "Неделя", "Месяц"], partValue: 0 } }),
  chips: part("choice", "Метки", "фильтры чипы", [340, 38], { live: "pick", cells: "across",
    set: { partItems: ["Все", "Новые", "Мои"], partValue: 0, textSize: 14 } }),
  slider: part("choice", "Ползунок", "громкость яркость", [320, 48], { live: "slide", set: { text: "Громкость", partValue: 70 } }),
  stepper: part("choice", "Сколько: − и +", "число количество", [150, 46], { live: "step", set: { partValue: 1 } }),
  rating: part("choice", "Оценка звёздами", "отзыв", [220, 44], { live: "rate", set: { partValue: 4 } }),

  top_bar: part("bars", "Верхняя полоса", "заголовок назад шапка", [390, 56], { cells: "bar",
    set: { text: "Название", partItems: ["back|", "more|"], textSize: 18 } }),
  tab_bar: part("bars", "Нижнее меню", "вкладки таб бар", [390, 64], { live: "pick", cells: "across",
    set: { partItems: ["home|Главная", "search|Поиск", "heart|Моё", "user|Профиль"], partValue: 0, textSize: 11 } }),
  tabs: part("bars", "Вкладки", "разделы", [390, 46], { live: "pick", cells: "across",
    set: { partItems: ["Обзор", "Отзывы", "Похожие"], partValue: 0, textSize: 15 } }),
  side_menu: part("bars", "Боковое меню", "разделы навигация", [240, 420], { live: "pick", cells: "rows",
    set: { text: "Разделы", partItems: ["home|Главная", "chart|Числа", "users|Люди", "gear|Настройки"], partValue: 0, textSize: 15 } }),
  menu: part("bars", "Меню", "выпадающее действия", [220, 150], { cells: "down",
    set: { partItems: ["edit|Изменить", "link|Ссылка", "trash|Удалить"], textSize: 15 } }),
  dots: part("bars", "Точки страниц", "листать карусель", [90, 20], { set: { partValue: 1 }, live: "pick", cells: "dots" }),

  list: part("lists", "Список", "строки таблица", [360, 228], { cells: "down",
    set: { partItems: ["user|Алёна|в игре", "user|Борис|был вчера", "user|Вера|новая заявка"], textSize: 16 } }),
  settings: part("lists", "Строки настроек", "меню пункты", [360, 156], { cells: "down",
    set: { partItems: ["bell|Уведомления", "globe|Язык|Русский", "info|О программе"], textSize: 16 } }),
  table: part("lists", "Таблица", "рейтинг места числа", [360, 180], { cells: "down",
    set: { partItems: ["1|Алёна|980", "2|Борис|870", "3|Вера|655", "4|Вы|640"], textSize: 15 } }),
  card: part("lists", "Карточка", "товар новость картинка", [340, 240], { set: { text: "Название карточки", partItems: ["Пара слов о ней"] } }),
  message: part("lists", "Сообщение", "чат реплика пузырь", [250, 58], { set: { text: "Привет! Идём на босса?", textSize: 15 } }),

  title: part("words", "Заголовок", "крупный", [340, 40], { set: { text: "Заголовок", textSize: 28 } }),
  text: part("words", "Текст", "абзац описание", [340, 66], { set: { text: "Пара строк обычного текста, чтобы увидеть, сколько места он займёт." } }),
  badge: part("words", "Значок со словом", "новое метка", [70, 26], { set: { text: "Новое", textSize: 13, color: "red" } }),
  divider: part("words", "Черта", "линия разделитель", [340, 10]),

  picture: part("pictures", "Картинка", "фото место рисунок", [340, 200]),
  icon: part("pictures", "Значок", "иконка", [40, 40], { set: { partIcon: "star" } }),
  avatar: part("pictures", "Портрет", "аватар профиль", [72, 72]),
  video: part("pictures", "Видео", "ролик", [340, 192]),
  map: part("pictures", "Карта", "место", [340, 220]),
  box: part("pictures", "Плашка", "фон прямоугольник подложка", [340, 160]),
  shade: part("pictures", "Затемнение", "фон под окном", [390, 844]),

  progress: part("state", "Полоса хода", "загрузка прогресс", [320, 22], { set: { partValue: 45 } }),
  spinner: part("state", "Ожидание", "загрузка круг", [48, 48]),
  toast: part("state", "Сообщение снизу", "уведомление тост", [340, 52], { set: { text: "Сохранено", partIcon: "check" } }),
};
export const PART_NAMES = Object.keys(PARTS);
export const USUAL_LETTERS = 16;

const plainly = text => text.toLowerCase().replace(/ё/g, "е");
// Every word of the search stands in the name or in the words of the part.
export function findParts(query = "") {
  const wanted = plainly(query).split(/\s+/).filter(Boolean);
  return PART_NAMES.filter(name => {
    const words = plainly(`${PARTS[name].label} ${PARTS[name].words} ${PART_GROUPS[PARTS[name].group]} ${name}`);
    return wanted.every(word => words.includes(word));
  });
}

export function entryOf(text) {
  const [first, ...rest] = String(text ?? "").split("|");
  return rest.length ? { icon: isIcon(first) ? first : "", mark: isIcon(first) ? "" : first, text: rest[0], about: rest.slice(1).join("|") }
    : { icon: "", mark: "", text: first, about: "" };
}
export const entriesOf = object => (object.partItems || []).map(entryOf);

const across = ({ x, y, width, height }, count, gap = 0) => Array.from({ length: count }, (_, index) => {
  const wide = (width - gap * (count - 1)) / count;
  return { x: x + index * (wide + gap), y, width: wide, height };
});
const down = ({ x, y, width, height }, count) => Array.from({ length: count }, (_, index) =>
  ({ x, y: y + index * height / count, width, height: height / count }));

function popupCells({ x, y, width, height }, count, letter) {
  const side = letter * 2.2;
  const high = letter * 2.7;
  const row = { x: x + letter, y: y + height - high - letter, width: width - letter * 2, height: high };
  return [{ x: x + width - side - letter * 0.3, y: y + letter * 0.3, width: side, height: side }, ...across(row, count - 1, letter * 0.6)];
}

function barCells({ x, y, width, height }, count) {
  const side = Math.min(height, width / 4);
  return Array.from({ length: count }, (_, index) => ({ x: index ? x + width - side * (count - index) : x, y: y + (height - side) / 2, width: side,
    height: side }));
}

function cardCells({ x, y, width, height }, count, letter) {
  const columns = Math.min(count, Math.max(1, Math.min(4, Math.round(width / (letter * 11)))));
  const rows = Math.ceil(count / columns);
  const gap = letter * 0.7;
  return down({ x, y, width, height: height + gap }, rows).flatMap((row, index) =>
    across({ ...row, height: row.height - gap }, columns, gap).slice(0, count - index * columns));
}

const CELLS = {
  across: (box, count) => across(box, count), down, popup: popupCells, bar: barCells, cards: cardCells,
  rows: ({ x, y, width }, count, letter) => Array.from({ length: count }, (_, index) => ({ x, y: y + letter * (3.6 + index * 2.9), width,
    height: letter * 2.9 })),
  dots: box => across(box, 4),
};

export const letterOf = object => object.textSize || USUAL_LETTERS;
// Where every entry of the part stands, on the board: { x, y, width, height }.
export function cellsOf(object) {
  const kind = PARTS[object.piece]?.cells;
  const count = kind === "dots" ? 4 : (object.partItems || []).length;
  return kind && count ? CELLS[kind](object, count, letterOf(object)) : [];
}

export function cellAt(object, x, y) {
  return cellsOf(object).findIndex((cell, index) => x >= cell.x && y >= cell.y && x <= cell.x + cell.width && y <= cell.y + cell.height
    && !(PARTS[object.piece].cells === "popup" && !object.partItems[index]));
}

export const targetOf = (object, index = -1) => (index >= 0 && object.goItems?.[index]) || object.goTo || "";
