// Block "canvas": what the plain work on a board adds to an object. Types without a place: the settings of the board and its layers.
import { CUTS } from "./picture_cut.mjs";
import { SIGN_NAMES } from "./signs.mjs";
import { ARTS } from "./sticker_art.mjs";
import { flag, identifier, oneOf, string, webAddress, whole } from "./rules.mjs";
import { checkLooks } from "./word_looks.mjs";

const file = value => (/^[0-9a-f]{32}$/.test(value) ? value : undefined);

export const DIVIDERS = { line: "Черта", dash: "Штрихи", dot: "Точки", double: "Двойная", thick: "Толстая", wave: "Волна",
  zigzag: "Зигзаг", ends: "С точками на концах", star: "Со знаком посередине", fade: "Тающая" };

export const CANVAS_KINDS = {
  types: {
    settings: { label: "устройство доски", defaults: {}, traits: ["placeless"] },
    layer: { label: "слой", defaults: { text: "Слой", place: 1 }, traits: ["placeless"] },
    divider: { label: "разделитель", defaults: { width: 600, height: 24, divider: "line", color: "gray", lineWidth: 3 }, traits: ["turned"] },
    bundle: { label: "группа с названием", defaults: { width: 400, height: 240, text: "Группа" }, traits: ["editable", "oneLine"], isContainer: true,
      layer: 1 },
    sign: { label: "значок", defaults: { width: 80, height: 80, sign: "star", color: "gray" }, traits: ["turned", "keepsShape"] },
    synced: { label: "связанная копия", defaults: { width: 600, height: 400 }, traits: ["opened", "keepsShape", "uncolored"] },
    stack: { label: "стопка стикеров", defaults: { width: 180, height: 198, color: "yellow" }, traits: ["keepsShape"] },
  },
  fields: {
    layer: { rule: identifier, label: "слой" },
    isMain: { rule: flag, label: "основной слой" },
    place: { rule: whole(-1000, 1000), label: "место слоя в стопке, 0 = основной" },
    radius: { rule: whole(0, 400), label: "скругление углов" },
    cut: { rule: oneOf(Object.keys(CUTS)), label: "форма, по которой обрезана картинка" },
    divider: { rule: oneOf(Object.keys(DIVIDERS)), label: "вид разделителя" },
    textAlong: { rule: flag, label: "подпись вдоль линии" },
    isPlain: { rule: flag, label: "подпись без плашки" },
    isNameless: { rule: flag, label: "имя автора скрыто: стикер очищен для нового раза" },
    pinnedTo: { rule: identifier, label: "вещь, на которой это нарисовано" },
    leadsTo: { rule: value => (/^o_/.test(value) ? identifier : webAddress)(value), label: "куда ведёт нажатие: номер вещи этой доски или https://…" },
    fromBoard: { rule: value => (/^b_[0-9a-f]{12}$/.test(value) ? value : undefined), label: "доска, на которой лежит исходное" },
    fromObject: { rule: identifier, label: "исходный объект связанной копии" },
    sign: { rule: oneOf(SIGN_NAMES), label: "какой значок" },
    art: { rule: oneOf(ARTS), label: "рисованная наклейка; live.… меняется от голосов" },
    isNotes: { rule: flag, label: "это заметки доски: текст сбоку, без места на холсте" },
    still: { rule: file, label: "кадр видео, виден на карточке" },
    described: { rule: file, label: "видео с тем же содержанием и словесным описанием" },
    credit: { rule: string(300), label: "автор и лицензия картинки, видны под ней" },
    isClosed: { rule: flag, label: "содержимое рамки закрыто от участников" },
    closedBy: { rule: string(80), label: "кто закрыл" },
    isStub: { rule: flag, label: "рамка закрыта от вас, содержимого здесь нет" },
    isFramesAuto: { rule: flag, label: "порядок рамок по месту на доске" },
    looks: { rule: checkLooks, label: "вид отдельных слов: место + сколько букв : b, i, u, s, c=red, h=yellow, l=https://…" },
  },
};
