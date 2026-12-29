// How the card of an app is drawn: a stripe of its colour, the name, a state, a few words, fields in two columns.
import { fillColor, lettersOn, strongColor } from "./colors.mjs";
import { badges } from "./parts.mjs";
import { roundedBox } from "./shapes.mjs";
import { clampLines, LINE_HEIGHT, measureText, wrapText } from "./text.mjs";

const MARGIN = 14;
const TITLE = 16;
const SMALL = 13;
const ROW = SMALL * LINE_HEIGHT + 3;

const cut = (text, width, size, bold = false) => clampLines(wrapText(text, width, size, bold).lines, 1)[0] || "";
export const fieldsOf = object => (object.appFields || []).map(field => {
  const [name, ...value] = field.split("|");
  return { name: name.trim(), value: value.join("|").trim() };
});

function drawCard(object, { theme }) {
  const { x, y, width, height } = object;
  const color = strongColor(object.color || "blue", theme);
  const inner = width - MARGIN * 2;
  const parts = [{ path: roundedBox(x, y, width, height, 10), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 },
    { path: roundedBox(x, y, 6, height, 3), fill: color }];
  let line = y + MARGIN + TITLE;
  const state = object.appState || "";
  const plate = state ? Math.min(inner * 0.5, measureText(state, SMALL, true) + 16) : 0;
  const titles = clampLines(wrapText(object.text || "Без названия", inner - (plate ? plate + 8 : 0), TITLE, true).lines, 2);
  parts.push({ lines: titles.map((text, index) => ({ text, x: x + MARGIN, y: line + index * TITLE * LINE_HEIGHT })), size: TITLE,
    bold: true,
    color: theme.ink, anchor: "start" });
  if (state) {
    const fill = fillColor(object.color || "blue");
    parts.push({ path: roundedBox(x + width - MARGIN - plate, y + MARGIN - 3, plate, 22, 11), fill },
      { lines: [{ text: cut(state, plate - 12, SMALL,
      true), x: x + width - MARGIN - plate / 2, y: y + MARGIN + 13 }], size: SMALL, bold: true, color: lettersOn(fill), anchor: "middle" });
  }
  line += titles.length * TITLE * LINE_HEIGHT;
  const room = () => y + height - MARGIN - line;
  if (object.appAbout && room() > 0) {
    const about = clampLines(wrapText(object.appAbout, inner, SMALL).lines, Math.max(1, Math.min(3, Math.floor(room() / ROW))));
    parts.push({ lines: about.map((text, index) => ({ text, x: x + MARGIN, y: line + index * ROW })), size: SMALL, color: theme.muted,
      anchor: "start" });
    line += about.length * ROW + 4;
  }
  for (const { name, value } of fieldsOf(object)) {
    if (room() < 0) {
      break;
    }
    parts.push({ lines: [{ text: cut(name, inner * 0.42, SMALL), x: x + MARGIN, y: line }], size: SMALL, color: theme.muted,
      anchor: "start" },
      { lines: [{ text: cut(value, inner * 0.55, SMALL, true), x: x + MARGIN + inner * 0.44, y: line }], size: SMALL, bold: true,
        color: theme.ink,
        anchor: "start" });
    line += ROW;
  }
  return [...parts, ...badges(object)];
}

const describe = object => [object.text, object.appState && `[${object.appState}]`, object.appAbout,
  ...fieldsOf(object).map(({ name, value }) =>
  `${name}: ${value}`)].filter(Boolean).join("; ");

export const APPS_LOOKS = { types: { appcard: { draw: drawCard, describe, tip: object => (object.url
  ? `${object.text}. Двойное нажатие откроет`
  : object.text) } } };
