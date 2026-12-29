// Block "prototypes": its types and fields.
import { FONTS } from "./fonts.mjs";
import { DEVICES } from "./proto_devices.mjs";
import { ICONS } from "./proto_icons.mjs";
import { PART_NAMES } from "./proto_parts.mjs";
import { SKINS } from "./proto_skins.mjs";
import { flag, list, matching, OBJECT_ID, oneOf, string, whole } from "./rules.mjs";

// Between two neighbours there is always a number, so putting a screen changes only that screen.
const place = value => {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e6) {
    throw new Error("нужно число");
  }
  return value;
};
const goal = value => {
  if (typeof value !== "string" || !(OBJECT_ID.test(value) || ["back", ""].includes(value))) {
    throw new Error("номер экрана или back");
  }
  return value;
};
const hexOnly = matching(/^#[0-9a-f]{6}$/i, "#1c6fd6");
export const WAYS = { none: "Сразу", fade: "Проявиться", slide: "Сдвинуться сбоку", rise: "Подняться снизу" };

export const PROTOTYPES_KINDS = {
  types: {
    // Under the screens, as the sheet of a deck lies under its slides.
    prototype: { label: "прототип", isWidget: true, layer: -1, traits: ["uncolored"], defaults: { width: 502, height: 1028, text: "" } },
    screen: { label: "экран прототипа", isContainer: true, layer: 0, traits: ["editable", "oneLine"], defaults: { width: 390, height: 844, text: "Экран",
      device: "phone" } },
    part: { label: "часть экрана", traits: ["editable", "pictured"], defaults: { width: 200, height: 50, piece: "button" } },
    page: { label: "живая страница", traits: ["editable", "oneLine", "opened", "uncolored"], defaults: { width: 420, height: 300, text: "Страница" } },
  },
  fields: {
    device: { rule: oneOf(Object.keys(DEVICES)), label: "устройство" },
    isTurned: { rule: flag, label: "экран на боку" },
    screenAt: { rule: place, label: "место экрана по порядку" },
    startScreen: { rule: matching(OBJECT_ID, "o_12ab34cd56ef"), label: "с какого экрана начинать" },
    isFree: { rule: flag, label: "экраны лежат свободно" },
    hidesLinks: { rule: flag, label: "линии переходов скрыты" },
    skin: { rule: oneOf(Object.keys(SKINS)), label: "вид" },
    skinAccent: { rule: hexOnly, label: "главный цвет" }, skinGround: { rule: hexOnly, label: "фон экрана" },
    skinPlate: { rule: hexOnly, label: "цвет плашек" }, skinInk: { rule: hexOnly, label: "цвет букв" },
    skinLine: { rule: hexOnly, label: "цвет линий" }, skinFont: { rule: oneOf(Object.keys(FONTS)), label: "шрифт прототипа" },
    skinRound: { rule: whole(0, 60), label: "скругление" },
    piece: { rule: oneOf(PART_NAMES), label: "какая часть" },
    partItems: { rule: list(24, string(200)), label: "строки части" },
    partIcon: { rule: oneOf(Object.keys(ICONS)), label: "значок" },
    partValue: { rule: whole(0, 1000000), label: "число" },
    isOn: { rule: flag, label: "включено" },
    goTo: { rule: goal, label: "куда ведёт" },
    goItems: { rule: list(24, goal), label: "куда ведут строки" },
    goBy: { rule: oneOf(Object.keys(WAYS)), label: "как сменяется экран" },
    page: { rule: matching(/^[0-9a-f]{32}$/, "номер страницы"), label: "страница HTML" },
    pageBytes: { rule: whole(0, 100000000), label: "размер страницы" },
    pageFrom: { rule: string(60), label: "кто прислал" },
  },
};
