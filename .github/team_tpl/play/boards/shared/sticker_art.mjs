// Stickers drawn by the studio, in a box of 100 by 100: a list of [outline, colour, thickness of a line or 0 = filled]. The first ones
// make the silhouette and get the white edge of a real sticker. Kept as outlines, so they are sharp at any size and weigh nothing.
import { placed } from "./path_box.mjs";
import { circle, ellipse, roundedBox } from "./shapes.mjs";

const INK = "#2b2d42";
const [WHITE, CHEEK, RED, YELLOW, BLUE, GREEN, ORANGE] = ["#ffffff", "#ff9eb0", "#f25f5c", "#ffd23f", "#4d9de0", "#5cc48d", "#f79d3c"];
const [VIOLET, GREY, BROWN, DARK] = ["#9b7ede", "#b8c0cc", "#a8713f", "#5a6072"];
const at = (path, color, line = 0) => [path, color, line];
const eyes = (y = 50, reach = 13, size = 4.5) => [at(circle(50 - reach, y, size) + circle(50 + reach, y, size), INK),
  at(circle(51.5 - reach, y - 1.8, size * 0.34) + circle(51.5 + reach, y - 1.8, size * 0.34), WHITE)];
const cheeks = (y = 59, reach = 21) => at(circle(50 - reach, y, 4) + circle(50 + reach, y, 4), CHEEK);
const smile = (y = 57, size = 6) => at(`M${50 - size} ${y}q${size} ${size * 1.3} ${size * 2} 0`, INK, 2.6);
const face = (y = 50, reach = 13) => [...eyes(y, reach), cheeks(y + 9, reach + 8), smile(y + 7)];
const muzzle = (y, color = WHITE) => [at(ellipse(37, y - 8, 26, 18), color), at(ellipse(45, y - 7, 10, 7), INK),
  at(`M50 ${y}v3M43 ${y + 3}q3.5 4 7 0q3.500 4 7 0`, INK, 2.2)];

const ANIMALS = {
  cat: { label: "Кот", words: "кошка котик", edge: 3,
    art: [at("M22 44L20 14L42 28z", ORANGE), at("M78 44L80 14L58 28z", ORANGE), at(ellipse(16, 24, 68, 62), ORANGE),
    at("M25 26l-1-7l7 5zM75 26l1-7l-7 5z", CHEEK), at("M50 26v9M42 27v7M58 27v7", BROWN, 3), ...eyes(52), ...muzzle(66),
      at("M20 60h-9M21 66l-8 3M80 60h9M79 66l8 3", INK, 2)] },
  dog: { label: "Пёс", words: "собака щенок", edge: 3,
    art: [at(ellipse(8, 24, 22, 44), BROWN), at(ellipse(70, 24, 22, 44), BROWN), at(ellipse(19, 18, 62, 66), "#f0c48a"),
    at(ellipse(53, 34, 24, 26), BROWN), ...eyes(48), ...muzzle(64), at("M46 71q4 9 8 0z", RED)] },
  fox: { label: "Лиса", words: "лисичка хитрый", edge: 3,
    art: [at("M18 48L16 12L42 30z", ORANGE), at("M82 48L84 12L58 30z", ORANGE), at("M14 42Q50 8 86 42Q84 66 50 88Q16 66 14 42z", ORANGE),
    at("M14 46Q34 46 50 88Q18 68 14 46zM86 46Q66 46 50 88Q82 68 86 46z", WHITE), at("M21 27l0-8l8 6zM79 27l0-8l-8 6z", INK),
      ...eyes(50, 14), at(ellipse(45, 74, 10, 8), INK)] },
  bear: { label: "Медведь", words: "мишка", edge: 3,
    art: [at(circle(24, 26, 13), BROWN), at(circle(76, 26, 13), BROWN), at(ellipse(14, 18, 72, 68), BROWN),
    at(circle(24, 26, 6) + circle(76, 26, 6), "#d9a877"), ...eyes(48), ...muzzle(64, "#e9c9a2"), cheeks(60, 26)] },
  panda: { label: "Панда", words: "", edge: 3, art: [at(circle(23, 25, 13), INK), at(circle(77, 25, 13), INK),
    at(ellipse(13, 17, 74, 70), WHITE),
    at("M42 42q-4-10-14-4q-9 6-5 16q8 8 16-2zM58 42q4-10 14-4q9 6 5 16q-8 8-16-2z", INK), at(circle(33, 47, 4) + circle(67, 47, 4), WHITE),
      at(ellipse(44, 60, 12, 8), INK), smile(70, 7)] },
  frog: { label: "Лягушка", words: "жаба", edge: 3,
    art: [at(circle(29, 27, 15), GREEN), at(circle(71, 27, 15), GREEN), at(ellipse(9, 26, 82, 60), GREEN),
    at(circle(29, 27, 9) + circle(71, 27, 9), WHITE), at(circle(30, 28, 5) + circle(70, 28, 5), INK), at("M26 58q24 22 48 0", INK, 3),
      cheeks(60, 34)] },
  rabbit: { label: "Кролик", words: "заяц зайчик", edge: 3,
    art: [at(ellipse(26, 2, 18, 48), "#e8eaf2"), at(ellipse(56, 2, 18, 48), "#e8eaf2"), at(ellipse(17, 32, 66, 58), "#e8eaf2"),
    at(ellipse(31, 9, 8, 32) + ellipse(61, 9, 8, 32), CHEEK), ...eyes(58), cheeks(67), at("M46 66h8l-4 5z", RED),
      at("M44 74q3 3 6-1q3 4 6 1", INK, 2.2), at(roundedBox(46.500, 76, 7, 7, 1), WHITE)] },
  owl: { label: "Сова", words: "мудрый", edge: 3, art: [at("M20 36L18 12L40 24z", BROWN), at("M80 36L82 12L60 24z", BROWN),
    at(ellipse(16, 18, 68, 72), BROWN),
    at(ellipse(32, 52, 36, 36), "#e2bd90"), at(circle(36, 42, 15) + circle(64, 42, 15), WHITE),
      at(circle(38, 43, 7) + circle(62, 43, 7), INK), at(circle(40, 40, 2.4) + circle(64, 40, 2.4), WHITE),
    at("M45 50h10l-5 10z", ORANGE), at("M42 68l4 4l4-4l4 4l4-4M42 77l4 4l4-4l4 4l4-4", BROWN, 2.4)] },
};

const WEATHER = {
  sun: { label: "Солнце", words: "солнечно ясно", edge: 2, art: [at(Array.from({ length: 12 }, (_, index) => {
    const angle = Math.PI * index / 6;
    const point = (turn, reach) => `${(50 + Math.cos(angle + turn) * reach).toFixed(1)} ${(50 + Math.sin(angle + turn) * reach).toFixed(1)}`;
    return `M${point(-0.17, 32)}L${point(0, 47)}L${point(0.17, 32)}z`;
  }).join(""), ORANGE), at(circle(50, 50, 32), YELLOW), ...face(47)] },
  cloud: { label: "Облако", words: "облачно", edge: 1,
    art: [at("M26 78a19 19 0 0 1-2-38a26 26 0 0 1 49-6a22 22 0 0 1 3 44z", "#dcebfa"), ...face(55)] },
  rain: { label: "Дождь", words: "дождик туча", edge: 2,
    art: [at("M26 62a18 18 0 0 1-2-36a26 26 0 0 1 49-6a21 21 0 0 1 3 42z", "#9fb6d3"),
      at("M28 70l-5 14M43 70l-5 14M58 70l-5 14M73 70l-5 14", BLUE, 6),
    ...eyes(41), cheeks(50, 22), at("M44 52q6-7 12 0", INK, 2.6)] },
  storm: { label: "Гроза", words: "молния", edge: 2,
    art: [at("M26 58a18 18 0 0 1-2-36a26 26 0 0 1 49-6a21 21 0 0 1 3 42z", DARK), at("M54 52L34 76h13l-6 20l24-28H52z", YELLOW),
    at("M30 30l12 5M70 30l-12 5", WHITE, 3), at(circle(38, 40, 3.6) + circle(62, 40, 3.6), WHITE)] },
  rainbow: { label: "Радуга", words: "", edge: 6, art: [at("M10 74a40 40 0 0 1 80 0h-9a31 31 0 0 0-62 0z", RED),
    at("M18 74a32 32 0 0 1 64 0h-8a24 24 0 0 0-48 0z", YELLOW),
    at("M25 74a25 25 0 0 1 50 0h-8a17 17 0 0 0-34 0z", GREEN), at("M32 74a18 18 0 0 1 36 0h-8a10 10 0 0 0-20 0z", BLUE),
    at(ellipse(3, 64, 30, 20), "#eef4fb"), at(ellipse(67, 64, 30, 20), "#eef4fb")] },
  moon: { label: "Луна", words: "ночь месяц", edge: 1,
    art: [at("M62 8A43 43 0 1 0 92 66A37 37 0 0 1 62 8z", YELLOW), at(circle(38, 52, 4.4), INK), at("M50 56q6 2 9-3", INK, 0),
      at("M26 54q5 4 9 1", INK, 0),
    at("M34 66q9 6 17-1", INK, 2.6), at(circle(28, 62, 4), CHEEK),
      at("M76 18l2.500 5.500l5.500 2.500l-5.500 2.500l-2.500 5.500l-2.500-5.500l-5.500-2.500l5.500-2.500z", WHITE)] },
  snow: { label: "Снег", words: "снежинка холодно зима", edge: 1,
    art: [at(circle(50, 50, 42), "#bfe3f7"), at("M50 18v64M22 34l56 32M78 34L22 66M43 22l7 7l7-7M43 78l7-7l7 7M22 44l9-2l-2-9M78 56l-9 2l2 9M22 56l9 2l-2 9M78 44l-9-2l2-9", WHITE, 5)] },
  star: { label: "Звезда", words: "звёздочка", edge: 1,
    art: [at("M50 6l13 28l31 4l-23 21l6 31l-27-15l-27 15l6-31L6 38l31-4z", YELLOW), ...face(49, 10)] },
};

const PARTY = {
  cake: { label: "Торт", words: "день рождения пирог", edge: 4,
    art: [at(roundedBox(47, 12, 6, 24, 2), BLUE), at(roundedBox(14, 36, 72, 48, 8), "#f8d7b5"),
      at("M14 44q0-10 10-10h52q10 0 10 10v8q-6 10-12 0q-6 10-12 0q-6 10-12 0q-6 10-12 0q-6 10-12 0q-6 10-12 0z", CHEEK),
    at("M50 0q7 8 0 13q-7-5 0-13z", ORANGE), ...eyes(65, 11, 3.8), smile(70, 5)] },
  balloon: { label: "Шар", words: "воздушный шарик", edge: 2,
    art: [at(ellipse(20, 4, 60, 66), RED), at("M43 72h14l-7-8z", RED), at("M50 72q-8 8 0 14t0 12", DARK, 2.6),
      at("M34 18q-7 7-5 17", WHITE, 5), ...eyes(38, 11), smile(45, 6)] },
  gift: { label: "Подарок", words: "сюрприз коробка", edge: 4,
    art: [at(roundedBox(14, 42, 72, 46, 5), VIOLET), at(roundedBox(9, 30, 82, 16, 4), VIOLET),
      at("M50 30Q24 26 28 12Q42 4 50 30zM50 30Q76 26 72 12Q58 4 50 30z", YELLOW), at("M44 30h12v58h-12z", YELLOW),
    at("M9 46h82", "#7d61c0", 2)] },
  cup: { label: "Кубок", words: "победа награда", edge: 5,
    art: [at("M26 14h-14q0 30 20 32M74 14h14q0 30-20 32", ORANGE, 6), at("M24 8h52q2 44-26 50q-28-6-26-50z", YELLOW),
      at("M45 56h10v18h-10z", ORANGE), at(roundedBox(30, 74, 40, 14, 3), BROWN),
        at("M50 16l4.500 9l10 1.500l-7 7l1.500 10l-9-4.500l-9 4.500l1.500-10l-7-7l10-1.500z", WHITE)] },
  medal: { label: "Медаль", words: "первое место", edge: 3,
    art: [at("M28 4h18l8 34h-16z", BLUE), at("M72 4H54l-8 34h16z", RED), at(circle(50, 62, 30), YELLOW), at(circle(50, 62, 22), "#ffe588"),
      at("M44 54l8-6v28M44 76h15", ORANGE, 5)] },
  popper: { label: "Хлопушка", words: "ура праздник конфетти", edge: 1,
    art: [at("M8 92L30 40L60 70z", ORANGE), at("M22 60l18 18M16 74l10 10", YELLOW, 5),
      at("M52 40q4-16-4-28M62 48q18-2 26-16M60 60q14-2 26 8", VIOLET, 4),
    at(circle(66, 20, 5) + circle(86, 50, 5), RED), at(circle(34, 18, 4.5) + circle(80, 84, 4.5), BLUE),
      at("M70 34l6 3l-3 6l-6-3zM52 22l5-4l4 5l-5 4z", GREEN)] },
  heart: { label: "Сердце", words: "люблю", edge: 1,
    art: [at("M50 90Q6 62 6 34Q8 10 30 10Q44 12 50 26Q56 12 70 10Q92 10 94 34Q94 62 50 90z", RED), at("M22 22q-6 6-5 14", WHITE, 5),
      ...face(44)] },
  crown: { label: "Корона", words: "король лучший", edge: 1,
    art: [at("M10 26l20 20l20-32l20 32l20-20l-8 56H18z", YELLOW), at("M18 74h64v10H18z", ORANGE), at(circle(50, 58, 6), RED),
      at(circle(30, 62, 4) + circle(70, 62, 4), BLUE), at(circle(10, 24, 5) + circle(50, 12, 5) + circle(90, 24, 5), ORANGE)] },
};

const GAME = {
  chest: { label: "Сундук", words: "клад награда", edge: 2,
    art: [at("M10 46q0-30 24-30h32q24 0 24 30z", BROWN), at(roundedBox(10, 44, 80, 42, 5), "#8d5a2e"),
      at("M10 46h80M26 18v68M74 18v68", YELLOW, 6), at(roundedBox(40, 38, 20, 22, 4), YELLOW),
        at(circle(50, 47, 3.5) + "M48 48h4l1 7h-6z", INK)] },
  coin: { label: "Монета", words: "деньги золото", edge: 1,
    art: [at(circle(50, 50, 43), ORANGE), at(circle(50, 47, 40), YELLOW), at(circle(50, 47, 30), "#ffe588"), ...face(45, 11)] },
  gem: { label: "Кристалл", words: "алмаз камень", edge: 1,
    art: [at("M26 14h48l20 26L50 92L6 40z", "#5cc9e8"), at("M26 14l12 26L50 14zM74 14L62 40L50 14z", "#c8f1fb"),
      at("M6 40h32L50 92zM94 40H62L50 92z", "#36a9cf"), at("M20 24l-6 9", WHITE, 4)] },
  potion: { label: "Зелье", words: "колба бутылка", edge: 3,
    art: [at(roundedBox(38, 6, 24, 12, 4), BROWN), at("M42 16h16v20a30 30 0 1 1-16 0z", "#dff2ff"),
      at("M23 58h54a28 28 0 0 1-54 0z", VIOLET), at(circle(40, 72, 4) + circle(58, 66, 3) + circle(54, 80, 5), "#d3c3ff"),
        at("M30 50q3-6 8-9", WHITE, 4)] },
  sword: { label: "Меч", words: "бой оружие", edge: 3,
    art: [at("M88 6l4 18L46 70l-16-16L76 8z", "#dfe6ee"), at("M90 9L39 61", GREY, 4), at("M22 52l28 28l-6 6L16 58z", YELLOW),
      at("M26 66l8 8L20 88l-8-8z", BROWN), at(circle(14, 86, 7), RED)] },
  shield: { label: "Щит", words: "защита", edge: 1,
    art: [at("M50 6L88 18v28q0 32-38 48Q12 78 12 46V18z", BLUE), at("M50 15L80 24v22q0 25-30 38z", "#7bbbf0"),
      at("M50 28l6 13l14 2l-10 10l2 14l-12-7l-12 7l2-14l-10-10l14-2z", YELLOW)] },
  bomb: { label: "Бомба", words: "взрыв", edge: 3,
    art: [at(circle(46, 58, 34), DARK), at(roundedBox(54, 18, 20, 16, 4), GREY), at("M66 18q6-12 18-8", BROWN, 5),
      at("M86 0l3 7l8-1l-5 6l5 7l-8-2l-4 7l-3-8l-7-1l6-5z", ORANGE), at("M26 46q4-10 13-13", WHITE, 5),
        at(circle(36, 58, 4) + circle(57, 58, 4), WHITE), at("M38 70q8 7 16 0", WHITE, 3)] },
  key: { label: "Ключ", words: "открыть", edge: 2,
    art: [at(circle(30, 32, 25), YELLOW), at("M44 40l46 44l-8 9l-9-8l-6 6l-8-8l6-6l-8-8l-6 6l-8-8l6-6l-15-14z", YELLOW),
      at(circle(28, 30, 10), WHITE), at("M15 22q4-8 12-9", WHITE, 4)] },
};

const WORK_WORDS = { done: ["Готово", GREEN], urgent: ["Срочно", RED], doing: ["Делаем", BLUE], check: ["Проверить", VIOLET],
  question: ["Вопрос", ORANGE], idea: ["Идея", YELLOW], stop: ["Стоп", DARK], thanks: ["Спасибо", CHEEK] };
const WORK = Object.fromEntries(Object.entries(WORK_WORDS).map(([name, [label, color]]) =>
  [name, { label, words: "работа плашка", edge: 1, title: label,
  art: [at(roundedBox(4, 30, 92, 40, 14), color), at("M12 40q2-6 9-6h30", WHITE, 2.4)] }]));

// ---------------------------------------------------------------- stickers that change when people press them: the presses are votes

const MOODS = [["#c3cad6", "M38 68q12-12 24 0"], ["#ffd9a0", "M38 66q12-5 24 0"], [YELLOW, "M38 64h24"], [YELLOW, "M37 62q13 11 26 0"],
  [ORANGE, "M35 60q15 22 30 0z"]];
const PIPS = { 1: [[50, 50]], 2: [[32, 32], [68, 68]], 3: [[30, 30], [50, 50], [70, 70]], 4: [[32, 32], [68, 32], [32, 68], [68, 68]],
  5: [[30, 30], [70, 30], [50, 50], [30, 70], [70, 70]],
  6: [[32, 28], [68, 28], [32, 50], [68, 50], [32, 72], [68, 72]] };
const rolled = (id, count) => [...`${id}${count}`].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7) % 6 + 1;
export const LIVE = {
  clap: { label: "Аплодисменты", words: "хлопать браво", turns: false,
    art: count => [at(circle(50, 52, 40), count ? YELLOW : "#ffe9a8"),
      at("M34 66l-6-22q0-5 5-4l5 12l-2-22q1-6 6-4l5 20l1-22q3-5 7-1l1 23l4-18q4-4 7 0l-1 26q-2 20-18 20q-10 0-14-8z", WHITE),
    ...(count ? [at("M20 20l8 8M50 6v10M80 20l-8 8", ORANGE, 5)] : [])] },
  cake: { label: "Свечи на торте", words: "день рождения", turns: false,
    art: count => [at(roundedBox(10, 44, 80, 42, 8), "#f8d7b5"),
      at("M10 52q0-10 10-10h60q10 0 10 10q-5 12-13 0q-7 12-14 0q-6 12-13 0q-7 12-14 0q-6 12-13 0q-7 10-13 0z", CHEEK),
    ...[20, 35, 50, 65, 80].flatMap((x, index) => [at(roundedBox(x - 2.500, 24, 5, 20, 1.500), BLUE),
      ...(count > index ? [at(`M${x} 8q7 8 0 14q-7-6 0-14z`, ORANGE)] : [])])] },
  mood: { label: "Настроение", words: "лицо", turns: false, art: count => {
    const [color, mouth] = MOODS[Math.min(MOODS.length - 1, count)];
    return [at(circle(50, 50, 42), color), at(circle(36, 44, 5) + circle(64, 44, 5), INK),
      at(mouth, count > 3 ? RED : INK, count > 3 ? 0 : 3.5)];
  } },
  flask: { label: "Копилка сил", words: "градусник шкала", turns: false, art: count => {
    const high = Math.min(10, count) * 6;
    return [at(roundedBox(32, 6, 36, 88, 16), "#e6edf5"), at(roundedBox(38, 88 - high - 2, 24, high + 2, 6), count >= 10 ? GREEN : RED),
      at("M60 24h6M60 40h6M60 56h6M60 72h6", DARK, 2.4)];
  } },
  lamp: { label: "Лампа", words: "свет включить", turns: true,
    art: count => [at("M50 6a30 30 0 0 1 16 55v11H34V61A30 30 0 0 1 50 6z", count % 2 ? YELLOW : "#dfe4ea"),
      at(roundedBox(36, 72, 28, 18, 5), GREY),
    ...(count % 2 ? [at("M4 34h9M87 34h9M14 6l7 6M86 6l-7 6", ORANGE, 4)] : [])] },
  dice: { label: "Кубик", words: "случай бросить", turns: true,
    art: (count, id) => [at(roundedBox(12, 12, 76, 76, 16), count ? WHITE : "#e6edf5"),
    ...(count ? [at(PIPS[rolled(id, count)].map(([left, top]) => circle(left, top, 7)).join(""),
      INK)] : [at("M38 40q0-12 12-12t12 12q0 8-12 12v8", INK, 6), at(circle(50, 72, 4), INK)])] },
};

export const PACKS = { work: { label: "Работа", items: WORK }, animals: { label: "Зверята", items: ANIMALS },
  weather: { label: "Погода", items: WEATHER },
  party: { label: "Праздник", items: PARTY }, game: { label: "Игра", items: GAME }, live: { label: "Меняются от нажатий", items: LIVE } };
export const ARTS = Object.entries(PACKS).flatMap(([pack, { items }]) => Object.keys(items).map(name => `${pack}.${name}`));
const itemOf = art => {
  const [pack, name] = String(art || "").split(".");
  return PACKS[pack]?.items[name] || null;
};
export const isLive = object => object?.type === "sticker" && String(object.art || "").startsWith("live.");
export const artName = art => itemOf(art)?.label || "";
// A lamp and a dice go round and round; what is counted stops at the most votes one person has.
export const goesRound = object => !!itemOf(object.art)?.turns;

export function findArts(question) {
  const words = question.trim().toLowerCase();
  return ARTS.filter(art => `${itemOf(art).label} ${itemOf(art).words} ${PACKS[art.split(".")[0]].label}`.toLowerCase().includes(words));
}

// count: how many times people have pressed it, all together. This file knows nothing of objects, so the kinds of fields may read its
// names.
export function artParts(object, theme, count = 0) {
  const item = itemOf(object.art);
  if (!item) {
    return [];
  }
  const isAlive = isLive(object);
  const list = isAlive ? item.art(count, object.id) : item.art;
  const side = Math.min(object.width, object.height);
  const [x, y, scale] = [object.x + (object.width - side) / 2, object.y + (object.height - side) / 2, side / 100];
  const inner = { x: x + side * 0.05, y: y + side * 0.05, scale: scale * 0.9 };
  const shown = list.map(([path, color, line]) => ({ path: placed(path, inner.x, inner.y, inner.scale), color, line: line * inner.scale }));
  const edge = shown.slice(0, item.edge || 1);
  const around = (color, wide) => edge.map(({ path, line }) => ({ path, stroke: color, strokeWidth: line + wide * scale, round: true }));
  return [...around(theme.sheetLine, 9), ...around("#ffffff", 6.5),
    ...shown.map(({ path, color, line }) => (line ? { path, stroke: color, strokeWidth: line, round: true } : { path, fill: color })),
    ...(item.title ? [{ lines: [{ text: item.title, x: x + side / 2, y: y + side * 0.5 + side * 0.055 }],
      size: side * (item.title.length > 7 ? 0.13 : 0.16), bold: true,
      color: item.title === "Идея" ? INK : "#ffffff", anchor: "middle" }] : []),
    ...(isAlive && count && !item.turns ? [{ path: circle(x + side * 0.86, y + side * 0.86, side * 0.13), fill: theme.accent },
      { lines: [{ text: String(count), x: x + side * 0.86, y: y + side * 0.91 }], size: side * 0.14, bold: true, color: "#ffffff",
        anchor: "middle" }] : [])];
}
