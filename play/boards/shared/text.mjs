// Text without a browser: the widest of Segoe UI and Arial per letter, measured in Chrome 2026-12-28 (thousandths of the font size).
// The page and the server wrap with the same table, so the picture an agent sees has the same lines as the board.
const WIDTH_GROUPS = {
  240: "'’", 260: "ijl|", 280: " ,.:;I", 300: "!", 320: "[]f", 340: "()`t{}", 360: "r", 380: "\\„“”", 400: "\"-/г°", 420: "*•", 460: "зт",
  500: "Jcksvxyzксух", 520: "э", 540: "вь", 560: "$0123456789?L_aeГаеяё«»–", 580: "hnuбнпч", 600: "#bdgopqКдийлор", 620: "FTZЗТц",
    640: "Уъ",
  660: "БЬ", 680: "ABEKPSVXYАВЕЛРХЧЁ", 700: "+<=>^~Д×", 720: "ПЭмы", 740: "CDHRUwНСЯ", 760: "NИЙЦж", 780: "GOQОФ", 800: "Ъ", 820: "&шю",
  840: "фщ", 880: "m", 900: "%MМЫ", 940: "Ж", 960: "WШ", 980: "Щ", 1000: "—…→←", 1020: "@Ю", 1140: "№",
};
const UNKNOWN_WIDTH = 1000;
const BOLD_FACTOR = 1.08;
const FIT_CACHE_LIMIT = 6000;
const CUT_WORDS_AT = 14;   // a long address is cut rather than shown in letters nobody can read
export const LINE_HEIGHT = 1.28;
export const FONT_FAMILY = "\"Segoe UI\", Arial, sans-serif";
export const FONT_STACKS = { sans: FONT_FAMILY, serif: "Georgia, \"Times New Roman\", serif",
  mono: "Consolas, Menlo, \"Courier New\", monospace",
  hand: "\"Segoe Print\", \"Comic Sans MS\", cursive" };

const letterWidth = new Map();
for (const [width, letters] of Object.entries(WIDTH_GROUPS)) {
  for (const letter of letters) {
    letterWidth.set(letter, Number(width));
  }
}

export function measureText(text, size, bold = false) {
  let width = 0;
  for (const letter of text) {
    width += letterWidth.get(letter) ?? UNKNOWN_WIDTH;
  }
  return width * size / 1000 * (bold ? BOLD_FACTOR : 1);
}

function breakWord(word, maximumWidth, size, bold) {
  const pieces = [];
  let piece = "";
  for (const letter of word) {
    if (piece && measureText(piece + letter, size, bold) > maximumWidth) {
      pieces.push(piece);
      piece = "";
    }
    piece += letter;
  }
  pieces.push(piece);
  return pieces;
}

// Returns { lines, broken }: broken = a word did not fit and was cut, a sign that the size is too big.
export function wrapText(text, maximumWidth, size, bold = false) {
  const lines = [];
  let broken = false;
  for (const paragraph of String(text).split("\n")) {
    let line = "";
    for (const word of paragraph.split(/ +/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (measureText(candidate, size, bold) <= maximumWidth) {
        line = candidate;
        continue;
      }
      if (line) {
        lines.push(line);
      }
      if (measureText(word, size, bold) <= maximumWidth) {
        line = word;
        continue;
      }
      broken = true;
      const pieces = breakWord(word, maximumWidth, size, bold);
      line = pieces.pop();
      lines.push(...pieces);
    }
    lines.push(line);
  }
  return { lines, broken };
}

const fitted = new Map();

// The largest size at which the text fits the box, without cutting words while letters stay readable. The rest gets an ellipsis.
export function fitText(text, width, height, { largest = 40, smallest = 9, bold = false } = {}) {
  const key = `${width}|${height}|${largest}|${smallest}|${bold}|${text}`;
  const known = fitted.get(key);
  if (known) {
    return known;
  }
  let result = null;
  for (let size = largest; size >= smallest && !result; size -= size > 20 ? 2 : 1) {
    const { lines, broken } = wrapText(text, width, size, bold);
    if ((!broken || size <= CUT_WORDS_AT) && lines.length * size * LINE_HEIGHT <= height) {
      result = { size, lines };
    }
  }
  if (!result) {
    const { lines } = wrapText(text, width, smallest, bold);
    result = { size: smallest, lines: clampLines(lines, Math.max(1, Math.floor(height / (smallest * LINE_HEIGHT)))) };
  }
  if (fitted.size >= FIT_CACHE_LIMIT) {
    fitted.clear();
  }
  fitted.set(key, result);
  return result;
}

export function clampLines(lines, count) {
  if (lines.length <= count) {
    return lines;
  }
  const kept = lines.slice(0, count);
  kept[count - 1] = `${kept[count - 1].replace(/[\s.,]+$/, "")}…`;
  return kept;
}

export function wrapClamped(text, width, size, count, bold = false) {
  return clampLines(wrapText(text, width, size, bold).lines, count);
}

export const CONNECTOR_TEXT = 16;

// The plate with the words of a connector: drawing and the automatic layout must agree about its size.
export function labelPlate(text, size = CONNECTOR_TEXT) {
  const lines = wrapClamped(text, 200, size, 3);
  return { lines, width: Math.max(...lines.map(line => measureText(line, size))) + 12, height: lines.length * size * LINE_HEIGHT + 4 };
}
