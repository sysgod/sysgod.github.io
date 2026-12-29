// A word of a sticky, a shape or a text may look different from the others. The words stay plain in `text` (search, agents and the history
// read them as before); `looks` keeps only places: "0+5:b;7+3:c=red,l=https://…" = from letter 0 five letters are bold. The marks are the
// ones of the documents (doc_marks.mjs). Here also: lists inside the words, and the layout of rows made of pieces with different looks.
import { marksOf, mergeLetters, styleOf } from "./doc_marks.mjs";
import { fillColor, lettersOn, strongColor, THEMES } from "./colors.mjs";
import { roundedBox } from "./shapes.mjs";
import { LINE_HEIGHT, measureText } from "./text.mjs";

export const WORD_MARKS = ["bold", "italic", "underline", "strike", "color", "highlight", "link"];
const MOST_RUNS = 200;
const LEVEL_SHARE = 1.3;
const MARKER_SHARE = 1.15;
const RUN = /^(\d{1,5})\+(\d{1,5}):(.{1,900})$/;

const onlyWords = style => {
  const marks = marksOf(style);
  return styleOf(Object.fromEntries(WORD_MARKS.filter(name => marks[name]).map(name => [name, marks[name]])));
};

const runsOf = looks => String(looks || "").split(";").map(entry => entry.match(RUN)).filter(Boolean).slice(0, MOST_RUNS)
  .map(([, from, count, style]) => ({ from: Number(from), until: Number(from) + Number(count), style: onlyWords(style) }));

// Text and looks -> [{ text, style }], one letter each.
export function lettersOf(text, looks) {
  const letters = [...String(text || "")].map(letter => ({ text: letter, style: "" }));
  for (const { from, until, style } of runsOf(looks)) {
    for (let i = from; i < Math.min(until, letters.length); i++) {
      letters[i].style = style;
    }
  }
  return letters;
}

export function looksOf(letters) {
  const runs = [];
  letters.forEach(({ style }, index) => {
    const last = runs[runs.length - 1];
    if (last && last.style === style && last.until === index) {
      last.until += 1;
    } else if (style) {
      runs.push({ from: index, until: index + 1, style });
    }
  });
  return runs.slice(0, MOST_RUNS).map(({ from, until, style }) => `${from}+${until - from}:${style}`).join(";") || null;
}

export const wordsOf = letters => letters.map(letter => letter.text).join("");

// The words were changed by somebody who knows nothing of looks (replace in the whole board, an agent): what stayed keeps its look.
export function carriedLooks(before, looks, after) {
  const plain = lettersOf(before);
  return looksOf(mergeLetters(plain, lettersOf(after), lettersOf(before, looks)));
}

// The rule of the field: broken or foreign marks do not get in.
export function checkLooks(value) {
  if (typeof value !== "string" || value.length > 12000) {
    throw new Error("нужна строка вида 0+5:b;7+3:c=red");
  }
  const runs = value.split(";").map(entry => entry.match(RUN));
  if (!value || runs.length > MOST_RUNS || runs.some(run => !run || !onlyWords(run[3]))) {
    throw new Error("нужна строка вида 0+5:b;7+3:c=red (место + сколько букв : b, i, u, s, c=цвет, h=маркер, l=адрес)");
  }
  return runs.map(([, from, count, style]) => `${from}+${count}:${onlyWords(style)}`).join(";");
}

// ---------------------------------------------------------------- lists inside the words

const LIST_LINE = /^( *)(•|◦|▪|☐|☑|\d{1,3}\.) /;
export const LIST_KINDS = { dot: "Точки", number: "Номера", check: "Дела" };
const BULLETS = ["•", "◦", "▪"];
export const MOST_LEVELS = 5;
const hasListLine = /(^|\n) *(•|◦|▪|☐|☑|\d{1,3}\.) /;
export const hasList = text => hasListLine.test(text || "");

// -> { level, kind, isDone, length (of the marker with its spaces) } or null
export function listLine(line) {
  const match = line.match(LIST_LINE);
  if (!match) {
    return null;
  }
  const [whole, spaces, sign] = match;
  const kind = /\d/.test(sign) ? "number" : "☐☑".includes(sign) ? "check" : "dot";
  return { level: Math.min(MOST_LEVELS, Math.floor(spaces.length / 2)), kind, isDone: sign === "☑", sign, length: whole.length };
}

export const markerFor = (kind, level, number = 1) =>
  `${"  ".repeat(level)}${{ dot: BULLETS[level % 3], number: `${number}.`, check: "☐" }[kind]} `;

// Numbers of every level count on by themselves. Works on letters, so looks stay with their words.
export function renumbered(letters) {
  const result = [];
  const counts = [];
  let line = [];
  const flush = () => {
    const found = listLine(wordsOf(line));
    if (found) {
      counts.length = found.level + 1;
      if (found.kind === "number") {
        // The first number of a list is as it was typed: a list may begin with 3.
        counts[found.level] = counts[found.level] ? counts[found.level] + 1 : Number(found.sign.slice(0, -1)) || 1;
        line = [...[...markerFor("number", found.level, counts[found.level])].map(text => ({ text, style: "" })),
          ...line.slice(found.length)];
      } else {
        counts[found.level] = 0;
      }
    } else {
      counts.length = 0;
    }
    result.push(...line);
    line = [];
  };
  for (const letter of letters) {
    line.push(letter);
    letter.text === "\n" && flush();
  }
  flush();
  return result;
}

// ---------------------------------------------------------------- rows of pieces

const BULLET_KIND = { dot: "dot", number: "number", check: "check" };

function paragraphs(letters, bullets) {
  const lines = [[]];
  letters.forEach(letter => (letter.text === "\n" ? lines.push([]) : lines[lines.length - 1].push(letter)));
  return lines.map((line, index) => {
    const words = wordsOf(line);
    const list = listLine(words);
    if (list) {
      return { list, sign: list.sign, letters: line.slice(list.length) };
    }
    return BULLET_KIND[bullets] && words.trim() ? { list: { level: 0, kind: bullets }, letters: line,
      sign: markerFor(bullets, 0, index + 1).trim() } : { letters: line };
  });
}

// A word is [{ text, style, width }] with its spaces behind it.
function wordsIn(letters, size, isBold) {
  const words = [];
  let word = null;
  letters.forEach(({ text, style }, index) => {
    if (!word || (text !== " " && index && letters[index - 1].text === " ")) {
      word = [];
      words.push(word);
    }
    const last = word[word.length - 1];
    if (last && last.style === style) {
      last.text += text;
    } else {
      word.push({ text, style });
    }
  });
  words.forEach(pieces => pieces.forEach(piece => {
    piece.width = measureText(piece.text, size, isBold || !!marksOf(piece.style).bold);
  }));
  return words;
}

const widthOf = pieces => pieces.reduce((sum, piece) => sum + piece.width, 0);
const trimmed = (pieces, size, isBold) => {
  const last = pieces[pieces.length - 1];
  const text = last ? last.text.trimEnd() : "";
  if (!last || text === last.text) {
    return pieces;
  }
  return text ? [...pieces.slice(0, -1), { ...last, text, width: measureText(text, size, isBold || !!marksOf(last.style).bold) }]
    : trimmed(pieces.slice(0, -1), size, isBold);
};

// -> { rows: [{ pieces, width, indent, sign, isDone }], broken }
export function flowRows(letters, width, size, { bold = false, bullets } = {}) {
  const rows = [];
  let broken = false;
  for (const { list, sign, letters: own } of paragraphs(letters, bullets)) {
    const shift = list ? (list.level * LEVEL_SHARE + MARKER_SHARE) * size
      + (list.kind === "number" ? size * 0.25 * (sign.length - 1) : 0) : 0;
    const free = Math.max(size, width - shift);
    let row = { pieces: [], width: 0, indent: shift, sign, isDone: !!list?.isDone };
    const put = piece => {
      const last = row.pieces[row.pieces.length - 1];
      if (last && last.style === piece.style) {
        last.text += piece.text;
        last.width += piece.width;
      } else {
        row.pieces.push({ ...piece });
      }
      row.width += piece.width;
    };
    const breakRow = () => {
      rows.push(row);
      row = { pieces: [], width: 0, indent: shift, isDone: !!list?.isDone };
    };
    for (const word of wordsIn(own, size, bold)) {
      const wide = widthOf(trimmed(word, size, bold));
      if (row.pieces.length && row.width + wide > free) {
        breakRow();
      }
      if (wide <= free) {
        word.forEach(put);
        continue;
      }
      broken = true;
      for (const { text, style } of word) {
        for (const letter of text) {
          const letterWide = measureText(letter, size, bold || !!marksOf(style).bold);
          row.pieces.length && row.width + letterWide > free && breakRow();
          put({ text: letter, style, width: letterWide });
        }
      }
    }
    rows.push(row);
  }
  rows.forEach(row => {
    row.pieces = trimmed(row.pieces, size, bold);
    row.width = widthOf(row.pieces);
  });
  return { rows, broken };
}

// Rows of one text are asked for many times (the size of a sticky is found by trying), so the last answers are kept.
const fitted = new Map();
export function fitRows(letters, key, box, { size, largest = 40, smallest = 9, bold, bullets }) {
  const name = `${key}|${box.width}|${size ? "" : box.height}|${size || largest}|${bold}|${bullets}`;
  let found = fitted.get(name);
  if (!found) {
    for (let tried = size || largest; !found; tried -= tried > 20 ? 2 : 1) {
      const { rows, broken } = flowRows(letters, box.width, tried, { bold, bullets });
      if (size || tried <= smallest || ((!broken || tried <= 14) && rows.length * tried * LINE_HEIGHT <= box.height)) {
        const most = size ? rows.length : Math.max(1, Math.floor(box.height / (tried * LINE_HEIGHT)));
        found = { size: tried, rows: rows.slice(0, most) };
      }
    }
    fitted.size > 3000 && fitted.clear();
    fitted.set(name, found);
  }
  return found;
}

// Parts for words with looks or lists; the same box and look as textBlock of parts.mjs takes.
export function richBlock(text, looks, box, { align = "center", valign = "middle", color, size, bold, largest, bullets, highlight, wide = 1,
  ...style }) {
  const letters = lettersOf(text, looks);
  const { size: used, rows } = fitRows(letters, `${looks || ""}\n${text}`, { width: box.width / wide, height: box.height },
    { size, largest, bold, bullets });
  const lineHeight = used * LINE_HEIGHT;
  const free = box.height - rows.length * lineHeight;
  const top = box.y + { top: 0, middle: free / 2, bottom: free }[valign];
  const share = { left: 0, center: 0.5, right: 1 }[align];
  // Rows of a list begin under one another, the list as a whole stands where the words stand.
  const listWidth = Math.max(0, ...rows.filter(row => row.indent).map(row => (row.indent + row.width) * wide));
  const theme = isDark(color) ? THEMES.light : THEMES.dark;
  const whole = { bold, color, anchor: { left: "start", center: "middle", right: "end" }[align] };
  const plates = [];
  const parts = [];
  rows.forEach((row, index) => {
    const y = top + lineHeight * (index + 0.78);
    const left = row.indent ? box.x + (box.width - listWidth) * share + row.indent * wide : box.x + (box.width - row.width * wide) * share;
    if (row.sign) {
      parts.push({ lines: [{ text: row.sign, x: left - used * MARKER_SHARE * wide
        - (/\d/.test(row.sign) ? used * 0.25 * (row.sign.length - 1) : 0),
        y }], size: used, bold, color, anchor: "start", font: style.font, whole });
    }
    const isSingle = row.pieces.length === 1 && !row.indent;
    let x = left;
    for (const piece of row.pieces) {
      const marks = marksOf(piece.style);
      const width = piece.width * wide;
      const ground = marks.highlight || highlight;
      if (ground && piece.text.trim()) {
        plates.push({ path: roundedBox(x - 2, y - used * 0.92, width + 4, lineHeight, 3), fill: fillColor(ground) });
      }
      parts.push({ lines: [{ text: piece.text, x: isSingle ? box.x + box.width * share : x, y }], size: used, ...style, whole,
        anchor: isSingle ? whole.anchor : "start", bold: bold || !!marks.bold, italic: style.italic || !!marks.italic,
        underline: style.underline || !!marks.underline || !!marks.link, strike: style.strike || !!marks.strike || row.isDone,
        color: ground ? lettersOn(fillColor(ground)) : marks.color ? strongColor(marks.color, theme) : color,
        ...(isSingle || row.pieces.length === 1 ? {} : { fit: width }), ...(marks.link ? { link: marks.link } : {}),
        place: { x, y: y - used, width, height: lineHeight } });
      x += width;
    }
  });
  return [...plates, ...parts];
}

function isDark(color) {
  const match = /^#(..)(..)(..)$/.exec(color || "");
  return !match || match.slice(1).reduce((sum, part) => sum + parseInt(part, 16), 0) < 384;
}

export function richHeight(text, looks, width, size, { bold, bullets } = {}) {
  return Math.ceil(flowRows(lettersOf(text, looks), width, size, { bold, bullets }).rows.length * size * LINE_HEIGHT);
}
