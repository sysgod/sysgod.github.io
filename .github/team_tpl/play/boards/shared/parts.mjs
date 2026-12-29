// Pieces that every drawer uses: words in a box, badges on the lower edge, the kind of a line. A leaf: draw_<block>.mjs may import it.
import { votesOf } from "./objects.mjs";
import { fillColor, lettersOn, LIGHT_LETTERS } from "./colors.mjs";
import { roundedBox } from "./shapes.mjs";
import { fitText, LINE_HEIGHT, measureText, wrapText } from "./text.mjs";
import { wideOf } from "./fonts.mjs";
import { hasList, richBlock } from "./word_looks.mjs";

export const TEXT_MARGIN = 14;
const BULLETS = { dot: () => "•  ", number: index => `${index + 1}.  `, check: () => "☐  " };

export function bulleted(text, bullets) {
  const mark = BULLETS[bullets];
  return mark ? text.split("\n").map((line, index) => (line.trim() ? mark(index) + line : line)).join("\n") : text;
}

// How the words of an object look. The same fields work for a sticky, a shape and a text.
export const lookOf = object => ({ align: object.align, valign: object.valign, size: object.textSize, bold: object.bold,
  italic: object.italic,
  underline: object.underline || !!object.href, strike: object.strike, font: object.font, bullets: object.bullets,
  highlight: object.highlight, looks: object.looks });

export function textBlock(given, box, { looks, ...look }) {
  if (looks || hasList(given)) {
    return richBlock(given, looks, box, { ...look, wide: wideOf(look.font) });
  }
  const { align = "center", valign = "middle", color, size, bold, largest, bullets, highlight, ...style } = look;
  const text = bulleted(given, bullets);
  const width = box.width / wideOf(style.font);
  const fitted = size ? { size, lines: wrapText(text, width, size, bold).lines } : fitText(text, width, box.height,
    { largest, bold });
  const lineHeight = fitted.size * LINE_HEIGHT;
  const free = box.height - fitted.lines.length * lineHeight;
  const top = box.y + { top: 0, middle: free / 2, bottom: free }[valign];
  const x = { left: box.x, center: box.x + box.width / 2, right: box.x + box.width }[align];
  const block = {
    lines: fitted.lines.map((line, index) => ({ text: line, x, y: top + lineHeight * (index + 0.78) })),
    size: fitted.size, bold, color, anchor: { left: "start", center: "middle", right: "end" }[align], ...style,
  };
  if (!highlight) {
    return [block];
  }
  const share = { left: 0, center: 0.5, right: 1 }[align];
  const marks = block.lines.filter(line => line.text.trim()).map(line => {
    const width = measureText(line.text, fitted.size, bold) * wideOf(style.font) + 6;
    return roundedBox(line.x - width * share - 3 * (1 - share * 2), line.y - fitted.size * 0.92, width, lineHeight, 3);
  });
  return [{ path: marks.join(""), fill: fillColor(highlight) }, { ...block, color: lettersOn(fillColor(highlight)) }];
}

export function badges(object) {
  const parts = [];
  const votes = votesOf(object);
  const line = object.y + object.height;
  let right = object.x + object.width - 8;
  const badge = (text, fill) => {
    const width = Math.max(24, measureText(text, 13, true) + 14);
    parts.push({ path: roundedBox(right - width, line - 32, width, 24, 12), fill });
    parts.push({ lines: [{ text, x: right - width / 2, y: line - 15 }], size: 13, bold: true, color: LIGHT_LETTERS, anchor: "middle" });
    right -= width + 6;
  };
  if (votes) {
    badge(String(votes), "#7048e8");
  }
  if (object.item) {
    badge(object.item, "#1f2329");
  }
  return parts;
}

export const strokeOf = (object, usual) => (object.stroke ? { none: "" }[object.stroke] ?? object.stroke : object.dash ? "dash" : usual);
