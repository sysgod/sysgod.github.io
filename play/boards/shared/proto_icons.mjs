// Small signs for the parts of a screen, in a box of 24 by 24: the lines of our kits (glyphs.mjs) and what an interface of a game needs.
import { GLYPHS } from "./glyphs.mjs";
import { circle, roundedBox } from "./shapes.mjs";
import { placed } from "./path_box.mjs";

const kit = (name, label) => ({ path: GLYPHS[name], label });
const sign = (path, label, fill = "") => ({ path, label, ...(fill ? { fill } : {}) });

export const ICONS = {
  back: sign("M15 5l-7 7l7 7", "назад"), next: sign("M9 5l7 7l-7 7", "дальше"), up: sign("M5 15l7-7l7 7", "вверх"),
  down: sign("M5 9l7 7l7-7", "вниз"), close: sign("M6 6l12 12M18 6l-12 12", "закрыть крестик"), menu: sign("M4 6h16M4 12h16M4 18h16", "меню"),
  more: sign(`${circle(5, 12, 1.2)}${circle(12, 12, 1.2)}${circle(19, 12, 1.2)}`, "ещё точки"), plus: sign("M12 5v14M5 12h14", "плюс добавить"),
  minus: sign("M5 12h14", "минус"), check: sign("M5 12.500l5 5l9-10", "галочка готово"), home: sign("M4 11l8-7l8 7v9h-5v-6h-6v6h-5z", "дом главная"),
  bag: sign("M5 8h14l1 12h-16zM9 8v-1a3 3 0 0 1 6 0v1", "сумка магазин"), pause: sign("M8 5v14M16 5v14", "пауза"),
  refresh: sign("M19 12a7 7 0 1 1-2-5M19 4v4h-4", "заново повтор"), edit: sign("M4 20h4l11-11l-4-4l-11 11z", "правка карандаш"),
  trash: sign("M5 7h14M9 7v-3h6v3M7 7l1 13h8l1-13", "корзина удалить"), info: sign(`${circle(12, 12, 9)}M12 11v6M12 7.500v.500`, "сведения"),
  coin: sign(`${circle(12, 12, 9)}${circle(12, 12, 5.5)}`, "монета деньги", "#ffc83d"),
  gem: sign("M7 4h10l4 6l-9 10l-9-10zM3 10h18M9 10l3 10l3-10", "кристалл алмаз", "#74c0fc"),
  energy: sign("M13 2l-8 12h6l-1 8l9-13h-6z", "энергия молния", "#ffd43b"),
  heart_full: sign("M12 20l-8-8a5 5 0 0 1 8-6a5 5 0 0 1 8 6z", "жизнь сердце", "#ff6b6b"),
  star_full: sign("M12 3l2.700 6l6.300.700l-4.700 4.300l1.300 6.500l-5.600-3.300l-5.600 3.300l1.300-6.500l-4.700-4.300l6.300-.700z", "звезда рейтинг", "#ffd43b"),
  cup: sign("M7 4h10v5a5 5 0 0 1-10 0zM7 6h-3a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 20h8", "кубок награда", "#ffc83d"),
  gift: sign(`${roundedBox(4, 10, 16, 10, 1)}${roundedBox(3, 7, 18, 3, 1)}M12 7v13M12 7c-5 0-5-5-2-4zM12 7c5 0 5-5 2-4z`, "подарок", "#ff8787"),
  chest: sign(`${roundedBox(3, 10, 18, 10, 1)}M3 10a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5M12 10v4`, "сундук", "#d9985f"),
  sword: sign("M20 4l-10 10M20 4h-4l-8 8M20 4v4l-8 8M7 12l5 5M4 20l4-4", "меч бой"),
  joystick: sign(`${circle(12, 6, 3)}M12 9v7${roundedBox(5, 16, 14, 4, 2)}`, "джойстик игра"),
  search: kit("search", "поиск лупа"), gear: kit("gear", "настройки шестерёнка"), user: kit("user", "профиль человек"),
  users: kit("users", "друзья люди"), bell: kit("bell", "уведомления звонок"), mail: kit("mail", "письмо почта"),
  chat: kit("chat", "чат сообщение"), cart: kit("cart", "корзина покупки"), lock: kit("lock", "замок закрыто"), key: kit("key", "ключ"),
  heart: kit("heart", "нравится сердце"), star: kit("star", "избранное звезда"), camera: kit("camera", "камера фото"),
  picture: kit("picture", "картинка"), video: kit("video", "видео реклама"), play: kit("play", "играть пуск"), map: kit("map", "карта"),
  pin: kit("pin", "место метка"), calendar: kit("calendar", "день календарь"), schedule: kit("schedule", "время часы"),
  chart: kit("chart", "график"), eye: kit("eye", "показать глаз"), mic: kit("mic", "микрофон голос"), link: kit("link", "ссылка"),
  tag: kit("tag", "ценник скидка"), money: kit("money", "деньги"), shield: kit("shield", "щит защита"), crown: kit("crown", "корона"),
  book: kit("book", "книга"), rocket: kit("rocket", "ракета"), flag: kit("flag", "флаг цель"), building: kit("building", "здание"),
  tools: kit("tools", "инструменты"), globe: kit("globe", "язык мир"), folder: kit("folder", "папка"), file: kit("file", "файл"),
};
export const isIcon = name => Object.hasOwn(ICONS, name);

// The sign in a square with this corner. color: its lines; signs of a resource keep the colour everybody knows them by.
export function iconParts(name, x, y, side, color, { isPlain = false, thick = 1.8 } = {}) {
  const icon = ICONS[isIcon(name) ? name : "star"];
  const scale = side / 24;
  return [{ path: placed(icon.path, x, y, scale), ...(icon.fill && !isPlain ? { fill: icon.fill } : {}), stroke: icon.fill && !isPlain ? "#4a3414" : color,
    strokeWidth: Math.max(0.6, thick * scale), round: true }];
}
