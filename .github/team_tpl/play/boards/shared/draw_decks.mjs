// Block "decks": how its types are drawn: the sheet under the slides, its name, how many slides there are. The slides are frames.
import { DECK, placeSlides, SLIDE } from "./deck_slides.mjs";
import { statePlate } from "./formats.mjs";
import { roundedBox } from "./shapes.mjs";
import { wrapClamped } from "./text.mjs";

const countOf = (count, [one, few, many]) => `${count} ${count % 10 === 1 && count % 100 !== 11 ? one : [2, 3, 4].includes(count % 10)
  && ![12, 13, 14].includes(count % 100) ? few : many}`;
export const slideCount = count => countOf(count, ["слайд", "слайда", "слайдов"]);

function layoutDeck(object, objects) {
  const { rows } = placeSlides(object, objects || new Map());
  const count = rows.reduce((sum, row) => sum + row.slides.length, 0);
  return { width: object.width, height: object.height, rows, count,
    spots: [{ kind: "title", key: "title", field: "text", x: object.x + DECK.pad - 6,
    y: object.y + 8, width: Math.min(700, object.width - DECK.pad * 2), height: 38, text: object.text || "", size: 24, bold: true,
      align: "left" }] };
}

function drawDeck(object, { theme }, { rows, count }) {
  const { x, y, width, height } = object;
  const plate = statePlate(object, x + width - DECK.pad, y + 16);
  const parts = [{ path: roundedBox(x, y, width, height, 14), fill: theme.sheetLine, opacity: 0.45, stroke: theme.sheetLine,
    strokeWidth: 2 },
    ...plate.parts];
  const title = `${object.text || "Слайды"} · ${slideCount(count)}`;
  parts.push({ lines: [{ text: wrapClamped(title, width - DECK.pad * 2 - plate.width, 24, 1, true)[0], x: x + DECK.pad, y: y + 36 }],
    size: 24,
    bold: true, color: theme.ink, anchor: "start" });
  rows.flatMap(row => row.slides).forEach(({ slide, x: left, y: top }, index) => {
    const name = wrapClamped(`${index + 1}. ${slide.text || "Без названия"}${slide.hidden ? " (скрыт)" : ""}`, slide.width, DECK.name,
      1)[0];
    parts.push({ lines: [{ text: name, x: left + 2, y: top - 10 }], size: DECK.name, color: theme.muted, anchor: "start" });
  });
  if (!count) {
    parts.push({ path: roundedBox(x + DECK.pad, y + DECK.title, SLIDE.width, SLIDE.height, 10), stroke: theme.muted, strokeWidth: 2,
      dash: "dash" }, { lines: [{ text: "Здесь пока нет слайдов. Добавьте плюсом или перетащите сюда рамку", x: x + width / 2,
      y: y + DECK.title + SLIDE.height / 2 }], size: 24, color: theme.muted, anchor: "middle" });
  }
  return parts;
}

const describeDeck = (object, objects) => placeSlides(object, objects || new Map()).rows.map((row, index) =>
  `Ряд ${index + 1}: ${row.slides.map(({ slide }) => slide.text || "без названия").join(" | ")}`);

export const DECKS_LOOKS = {
  types: {
    deck: { layout: layoutDeck, draw: drawDeck, describe: describeDeck, depends: (_, objects) => objects?.revision, isFreeSize: true },
  },
};
