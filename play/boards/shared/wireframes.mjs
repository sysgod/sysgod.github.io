// Ready screens for a wireframe: a phone, a tablet or a computer with its pieces, all of one group, so the screen moves as one thing.
import { createObject, newObjectId } from "./objects.mjs";

export const DEVICES = {
  phone: { label: "Телефон", shape: "phone", width: 360, height: 740, inset: [18, 44, 18, 40] },
  tablet: { label: "Планшет", shape: "tablet", width: 820, height: 1100, inset: [26, 36, 26, 40] },
  computer: { label: "Компьютер", shape: "browser", width: 1200, height: 760, inset: [24, 50, 24, 20] },
};

// A piece = [shape, words, height, more]. more: columns = how many stand side by side, narrow = share of the width.
export const SCREENS = {
  empty: { label: "Пустой экран", pieces: [] },
  sign_in: { label: "Вход", isNarrow: true, pieces: [["image_box", "Знак", 120, { share: 0.5 }], ["input", "Почта", 48], ["input", "Пароль",
    48],
    ["checkbox", "Запомнить меня", 32], ["button", "Войти", 52, { color: "blue" }], ["text_lines", "", 24, { share: 0.6 }]] },
  list: { label: "Список", hasMenu: true, pieces: [["search", "Поиск", 44], ["switcher", "Все", 38], ["list_item", "Первая строка", 64],
    ["list_item", "Вторая строка", 64], ["list_item", "Третья строка", 64], ["list_item", "Четвёртая строка", 64]] },
  profile: { label: "Профиль", hasMenu: true, pieces: [["avatar", "Имя игрока", 96, { share: 0.3, after: 24 }], ["rating", "", 34,
    { share: 0.6 }],
    ["progress", "Уровень 7", 24, { after: 24 }], ["menu_list", "Настройки", 190], ["button", "Выйти", 48]] },
  settings: { label: "Настройки", hasMenu: true, pieces: [["toggle", "Звук", 36], ["toggle", "Музыка", 36], ["toggle", "Сообщения", 36],
    ["slider", "Яркость", 30, { after: 24 }], ["dropdown", "Язык: русский", 48], ["button", "Сохранить", 50, { color: "blue" }]] },
  shop: { label: "Магазин", hasMenu: true, pieces: [["tabs", "Наборы", 44], ["card_box", ["Набор 1", "Набор 2"], 170, { columns: 2 }],
    ["card_box", ["Набор 3", "Набор 4"], 170, { columns: 2 }], ["button", "Смотреть видео", 48, { color: "green" }]] },
  game: { label: "Экран игры", pieces: [["progress", "Ход уровня", 22, { after: 22 }], ["image_box", "Поле игры", 380],
    ["button", ["Ускорить", "Подсказка"], 56, { columns: 2, color: "yellow" }]] },
  popup: { label: "Окно поверх экрана", pieces: [["text_lines", "", 88], ["window", "Название окна", 260], ["text_lines", "", 88]] },
};

export const listScreens = () => Object.entries(SCREENS).map(([name, { label }]) => ({ name, label }));

// The words of these pieces lie on the white body of the device, not on the board: they are dark in a dark theme as well.
const ON_THE_BODY = ["avatar", "progress", "slider", "toggle", "checkbox", "radio", "rating"];
const LETTERS = "#343a40";

// The words of the screen may be other ones: texts go to the pieces in their order.
export function buildScreen(name, device = "phone", { x = 0, y = 0, z = 0, title = "", texts = [] } = {}) {
  const screen = SCREENS[name];
  const { shape, width, height, inset } = DEVICES[device];
  const group = newObjectId();
  const [left, top, right, bottom] = inset;
  const made = [];
  const add = (kind, text, place, more = {}) => made.push(createObject("shape", { shape: kind, text, group, z: z + made.length,
    ...Object.fromEntries(Object.entries(place).map(([key, value]) => [key, Math.round(value)])), textSize: 15, color: "white", ...more }));
  add(shape, "", { x, y, width, height });
  if (name === "empty" && !title) {
    return made;
  }
  const isWide = device === "computer";
  const room = { x: x + left, y: y + top, width: width - left - right, height: height - top - bottom };
  add("top_bar", title || screen.label, { x: room.x, y: room.y, width: room.width, height: 44 }, { bold: true, color: "gray" });
  let [from, across, at] = [room.x, room.width, room.y + 60];
  if (isWide && screen.hasMenu) {
    add("side_menu", "Разделы", { x: room.x, y: at - 8, width: 210, height: room.height - 52 });
    [from, across] = [room.x + 234, room.width - 234];
  } else if (screen.hasMenu) {
    add("bottom_bar", "", { x: room.x, y: room.y + room.height - 52, width: room.width, height: 52 }, { color: "gray" });
  }
  const until = room.y + room.height - (!isWide && screen.hasMenu ? 64 : 0);
  if (screen.isNarrow && across > 420) {
    [from, across] = [from + (across - 420) / 2, 420];
  }
  let word = 0;
  for (const [kind, text, tall, { columns = 1, share = 1, after = 0, color } = {}] of screen.pieces) {
    const wide = (across - 12 * (columns - 1)) / columns;
    if (at + tall > until) {
      break;
    }
    const words = [].concat(text);
    for (let column = 0; column < columns; column++) {
      const own = wide * share;
      const height = kind === "avatar" ? Math.min(tall, own) : tall;
      add(kind, words[column] ? texts[word++] || words[column] : "", { x: from + column * (wide + 12) + (wide - own) / 2, y: at, width: own,
        height },
        { ...(color ? { color } : {}), ...(ON_THE_BODY.includes(kind) ? { textColor: LETTERS } : {}) });
    }
    at += tall + 12 + after;
  }
  return made;
}

// How large a piece is when it is put by one press.
const PIECE_SIZE = {
  browser: [900, 600], phone: [360, 740], tablet: [600, 800], laptop: [900, 580], monitor: [900, 640], button: [180, 52], input: [280, 48],
  dropdown: [280, 48], checkbox: [220, 28], radio: [220, 28], toggle: [220, 32], slider: [240, 28], search: [300, 44], image_box: [240,
    160],
  avatar: [72, 72], text_lines: [280, 88], progress: [260, 20], top_bar: [360, 48], bottom_bar: [360, 56], tabs: [360, 44],
  side_menu: [210, 420], menu_list: [240, 190], window: [420, 260], list_item: [340, 64], wire_table: [480, 240], card_box: [220, 220],
  video_box: [360, 210], map_box: [340, 220], date_field: [220, 48], text_area: [320, 130], stepper: [160, 44], rating: [180, 36],
  spinner: [48, 48], bubble: [200, 64], switcher: [300, 40], pages: [260, 40], keyboard: [360, 200],
};
export const pieceSize = name => ({ width: PIECE_SIZE[name]?.[0] || 200, height: PIECE_SIZE[name]?.[1] || 120 });
