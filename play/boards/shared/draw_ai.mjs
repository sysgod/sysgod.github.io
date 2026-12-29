// How a step of a chain and a helper on the board are drawn. A step: a sheet with the sign of the assistant, what it makes and its wish.
// A helper: the arrow of a cursor and a plate with its name, so it looks like one more person at the board.
import { fillColor, lettersOn, strongColor } from "./colors.mjs";
import { MAKES } from "./helper_words.mjs";
import { textBlock } from "./parts.mjs";
import { placed } from "./path_box.mjs";
import { roundedBox } from "./shapes.mjs";
import { clampLines, measureText, wrapText } from "./text.mjs";

const HEAD = 34;
const VIOLET = "violet";
// The cat of Мурка (murka.mjs of the page; murka_words_gate.mjs holds the two alike): the service draws boards too and has no page beside it.
const FACE = "M5 4l4 3.500h6L19 4v9c0 4-3.100 7-7 7s-7-3-7-7zM9 12v1.500M15 12v1.500M10.500 16c.5.700 1 .700 1.500 0c.5.700 1 .700 1.500 0";

export const makesWords = ({ stepMakes = "doc" }) => MAKES[stepMakes] || MAKES.doc;

function drawStep(object, { theme }) {
  const { x, y, width, height } = object;
  const strong = strongColor(VIOLET, theme);
  const head = fillColor(VIOLET);
  const about = makesWords(object);
  const left = width - measureText("Мурка", 14, true) - 64;
  return [
    { path: roundedBox(x, y, width, height, 14), fill: theme.sheet, stroke: strong, strokeWidth: 2 },
    { path: roundedBox(x, y, width, HEAD, 14), fill: head },
    { path: placed(FACE, x + 12, y + 7, 20 / 24), stroke: lettersOn(head), strokeWidth: 1.7, round: true },
    { lines: [{ text: "Мурка", x: x + 38, y: y + 23 }], size: 14, bold: true, color: lettersOn(head), anchor: "start" },
    measureText(about, 13) < left ? { lines: [{ text: about, x: x + width - 14, y: y + 23 }], size: 13, color: lettersOn(head),
      anchor: "end" } : null,
    ...textBlock(object.text || "Что сделать? Двойное нажатие, и пишите",
      { x: x + 14, y: y + HEAD + 8, width: width - 28, height: height - HEAD - 16 },
      { align: "left", valign: "top", color: object.text ? theme.ink : theme.muted, size: object.textSize, largest: 18 }),
  ].filter(Boolean);
}

function drawMate(object, { theme }) {
  const { x, y, width, height } = object;
  const fill = strongColor(VIOLET, theme);
  const ink = lettersOn(fill);
  const size = Math.max(12, Math.min(20, height * 0.3));
  const plate = { x: x + 20, y: y + height * 0.28, width: width - 20, height: height * 0.72 };
  const room = plate.width - size * 1.6 - 34;
  const [name = ""] = clampLines(wrapText(object.text || "Помощник", room, size, true).lines, 1);
  const middle = plate.y + plate.height / 2 + size * 0.35;
  return [
    { path: `M${x} ${y}L${x + 7} ${y + 22}L${x + 12} ${y + 13}L${x + 21} ${y + 9}Z`, fill, stroke: theme.sheet, strokeWidth: 1.5 },
    { path: roundedBox(plate.x, plate.y, plate.width, plate.height, plate.height / 2), fill },
    { lines: [{ text: object.emoji || "🤖", x: plate.x + 16 + size * 0.6, y: middle }], size: size * 1.2, color: ink, anchor: "middle" },
    { lines: [{ text: name, x: plate.x + 24 + size * 1.4, y: middle }], size, bold: true, color: ink, anchor: "start" }];
}

export const AI_LOOKS = { types: {
  aistep: { draw: drawStep, tip: () => "Шаг Мурки: возьмёт то, что входит по линиям, и положит ответ под собой" },
  mate: { draw: drawMate, tip: object => `Нажмите, чтобы поговорить: ${object.text || "Помощник"}` },
} };
