// Ready layouts of a slide: where the title, the words and the pictures stand. Everything on them is usual text and shapes, so all of it
// can be changed at once. `given` fills the places with words: { title, text, items: [...] }.
import { textHeight } from "./draw.mjs";
import { SLIDE } from "./deck_slides.mjs";
import { createObject } from "./objects.mjs";

const EDGE = 64;
const INNER = SLIDE.width - EDGE * 2;
const text = (words, x, y, width, textSize, more = {}) => {
  const object = createObject("text", { text: words, x, y, width, textSize, ...more });
  return { ...object, height: textHeight(object) };
};
const heading = words => text(words, EDGE, 48, INNER, 40, { bold: true });
const box = (words, x, y, width, height, more = {}) => createObject("shape",
  { shape: "rounded", color: "gray", text: words, x, y, width, height,
  ...more });
// The place of a picture: a press on it and a dropped picture do the rest.
const picturePlace = (x, y, width, height) => box("Место для картинки", x, y, width, height, { stroke: "dash" });
const listed = (items, usual, count) => Array.from({ length: count }, (_, index) => items?.[index] ?? usual[index] ?? "");

export const SLIDE_LAYOUTS = {
  blank: { title: "Пустой", make: () => [] },
  cover: { title: "Обложка", make: given => [text(given.title || "Название", EDGE, 180, INNER, 64, { bold: true, align: "center" }),
    text(given.text || "Кто и когда", EDGE, 300, INNER, 28, { align: "center", color: "gray" })] },
  text: { title: "Заголовок и текст", make: given => [heading(given.title || "Заголовок"),
    text(given.items?.length ? given.items.join("\n") : given.text || "Первая мысль\nВторая мысль\nТретья мысль", EDGE, 130, INNER, 26,
      given.text && !given.items?.length ? {} : { bullets: "dot" })] },
  columns: { title: "Две колонки", make: given => {
    const [left, right] = listed(given.items, ["Было", "Стало"], 2);
    return [heading(given.title || "Сравнение"), box(left, EDGE, 140, INNER / 2 - 16, 330, { color: "yellow", textSize: 26 }),
      box(right, EDGE + INNER / 2 + 16, 140, INNER / 2 - 16, 330, { color: "green", textSize: 26 })];
  } },
  picture: { title: "Текст и картинка", make: given => [text(given.title || "Заголовок", EDGE, 60, 380, 40, { bold: true }),
    text(given.text || "Что на картинке и почему это важно", EDGE, 180, 380, 24), picturePlace(500, 48, SLIDE.width - 500 - 48, 444)] },
  numbers: { title: "Три числа", make: given => [heading(given.title || "Коротко в числах"),
    ...listed(given.items, ["40 % вернулись", "12 минут в день", "3 недели"], 3).flatMap((item, index) => {
      const [, first, rest] = String(item).match(/^(\D{0,2}[\d.,]+(?:\s?[%₽$€])?|\S+)\s*([\s\S]*)$/) || ["", item, ""];
      const wide = (INNER - 48) / 3;
      const x = Math.round(EDGE + index * (wide + 24));
      return [text(first, x, 200, Math.round(wide), 72, { bold: true, align: "center", color: "blue" }),
        text(rest || "что это", x, 310, Math.round(wide), 24, { align: "center" })];
    })] },
  quote: { title: "Цитата", make: given => [text(`«${given.text || "Слова, ради которых сделан этот слайд"}»`, 120, 170, SLIDE.width - 240,
    40,
    { align: "center", italic: true }), text(given.title || "Кто это сказал", 120, 380, SLIDE.width - 240, 24,
      { align: "center", color: "gray" })] },
  steps: { title: "Шаги", make: given => {
    const items = given.items?.length ? given.items.slice(0, 5) : ["Первый шаг", "Второй шаг", "Третий шаг"];
    const wide = (INNER - (items.length - 1) * 24) / items.length;
    return [heading(given.title || "Что делаем дальше"), ...items.map((item, index) => box(`${index + 1}. ${item}`,
      Math.round(EDGE + index * (wide + 24)), 190, Math.round(wide), 200, { color: "blue", textSize: 24 }))];
  } },
};

// -> the frame of the slide and what stands on it, from the corner (x, y). z: the layer the things begin at.
export function makeSlide(layout, { x, y, z = 1, notes = "", name = "", ...given }) {
  const frame = createObject("frame", { ...SLIDE, x, y, text: name || given.title || "", ...(notes ? { notes } : {}) });
  const things = SLIDE_LAYOUTS[layout].make(given).map((thing, index) => ({ ...thing, x: Math.round(thing.x + x),
    y: Math.round(thing.y + y),
    z: z + index, frame: frame.id }));
  return [frame, ...things];
}
