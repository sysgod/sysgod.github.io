// Document (simple Markdown) and code: many lines of words with their own look, laid out without a browser.
import { fillColor } from "./colors.mjs";
import { roundedBox } from "./shapes.mjs";
import { LINE_HEIGHT, measureText, wrapClamped } from "./text.mjs";

const MARGIN = 22;
const BODY = 16;
const HEADINGS = { 1: 28, 2: 22, 3: 18 };
const CODE = 14;
const TITLE = 36;
export const MONO_WIDTH = 0.55;
const INLINE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|`[^`\n]+`|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\s]+\))/g;

function runsOf(text) {
  return text.split(INLINE).filter(Boolean).map(piece => {
    if (/^(\*\*|__).+\1$/.test(piece)) {
      return { text: piece.slice(2, -2), bold: true };
    }
    if (/^~~.+~~$/.test(piece)) {
      return { text: piece.slice(2, -2), strike: true };
    }
    if (/^`.+`$/.test(piece)) {
      return { text: piece.slice(1, -1), font: "mono" };
    }
    if (/^\*.+\*$/.test(piece)) {
      return { text: piece.slice(1, -1), italic: true };
    }
    const link = piece.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    return link ? { text: link[1], underline: true, isLink: true } : { text: piece };
  });
}

const widthOf = (text, size, style) => (style.font === "mono" ? [...text].length * size * 0.92 * MONO_WIDTH
  : measureText(text, size, style.bold));

// Words of different looks flow in one paragraph. Returns rows of [{ text, left, ...style }].
function flow(runs, width, size, isBold) {
  const rows = [[]];
  let left = 0;
  for (const run of runs) {
    const style = { ...run, bold: run.bold || isBold };
    for (const word of run.text.split(/(?<= )/)) {
      const wide = widthOf(word.trimEnd(), size, style);
      if (left && left + wide > width) {
        rows.push([]);
        left = 0;
      }
      const row = rows[rows.length - 1];
      const last = row[row.length - 1];
      if (last && last.run === run) {
        last.text += word;
      } else {
        row.push({ ...style, text: word, left, run });
      }
      left += widthOf(word, size, style);
    }
  }
  for (const row of rows.filter(pieces => pieces.length > 1)) {
    row.forEach(piece => {
      piece.fit = widthOf(piece.text, size, piece);
    });
  }
  return rows;
}

// Blocks of the text -> rows with their height from the top.
export function layoutText(body, width) {
  const rows = [];
  let top = 0;
  let isCode = false;
  let number = 0;
  const add = (runs, { size = BODY, bold = false, indent = 0, before = 0, mark = "", ...more } = {}) => {
    top += before;
    flow(runs, width - indent, size, bold).forEach((row, index) => {
      rows.push({ row, size, indent, top, mark: index ? "" : mark, ...more });
      top += size * LINE_HEIGHT * 1.08;
    });
  };
  String(body).replace(/\r/g, "").split("\n").forEach((line, index) => {
    if (/^\s*```/.test(line)) {
      isCode = !isCode;
      top += 6;
      return;
    }
    if (isCode) {
      add([{ text: line || " ", font: "mono" }], { size: CODE, isCode: true, indent: 8 });
      return;
    }
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    const item = line.match(/^(\s*)([-*•]|\d+[.)])\s+(\[[ xXхХ]\]\s+)?(.*)$/);
    number = item && /\d/.test(item[2]) ? number + 1 : 0;
    if (heading) {
      add(runsOf(heading[2]), { size: HEADINGS[heading[1].length], bold: true, before: index ? 10 : 0 });
    } else if (item) {
      const indent = 24 + Math.min(4, Math.floor(item[1].replace(/\t/g, "  ").length / 2)) * 22;
      const isDone = /[xXхХ]/.test(item[3] || "");
      const mark = item[3] ? (isDone ? "☑" : "☐") : number ? `${number}.` : "•";
      add(runsOf(item[4]).map(run => (isDone ? { ...run, strike: true } : run)),
        { indent, mark, line: index, isCheck: !!item[3], before: 2 });
    } else if (/^\s*>/.test(line)) {
      add(runsOf(line.replace(/^\s*>\s?/, "")), { indent: 16, isQuote: true });
    } else if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      rows.push({ row: [], size: BODY, indent: 0, top: top + 8, isLine: true });
      top += 18;
    } else if (!line.trim()) {
      top += BODY * 0.6;
    } else {
      add(runsOf(line), { before: 3 });
    }
  });
  return { rows, height: top };
}

export function layoutDoc(object) {
  const text = layoutText(object.body || "", object.width - MARGIN * 2);
  const left = object.x + MARGIN;
  const top = object.y + MARGIN;
  const spots = text.rows.filter(row => row.isCheck && row.mark).map(row => ({ kind: "check", key: `line${row.line}`, line: row.line,
    x: left + row.indent - 28, y: top + row.top - 2, width: 28, height: 26 }));
  return { width: object.width, height: Math.max(80, Math.round(text.height + MARGIN * 2)), rows: text.rows, left, top, spots };
}

export function drawDoc(object, { theme }, { height, rows, left, top }) {
  const parts = [{ path: roundedBox(object.x, object.y, object.width, height, 8), fill: object.color ? fillColor(object.color) : theme.card,
    stroke: theme.sheetLine, strokeWidth: 1.5 }];
  const ink = theme.ink;
  if (!rows.length) {
    parts.push({ lines: [{ text: "Документ. Нажмите дважды, чтобы писать", x: left, y: top + 14 }], size: BODY, color: theme.muted,
      anchor: "start" });
  }
  for (const { row, size, indent, top: down, mark, isCode, isQuote, isLine } of rows) {
    const y = top + down + size * 1.02;
    if (isLine) {
      parts.push({ path: `M${left} ${top + down}h${object.width - MARGIN * 2}`, stroke: theme.sheetLine, strokeWidth: 1.5 });
    }
    if (isCode) {
      parts.push({ path: `M${left} ${top + down - 2}h${object.width - MARGIN * 2}v${size * LINE_HEIGHT * 1.08 + 0.5}`
        + `h${MARGIN * 2 - object.width}z`,
        fill: theme.sheetLine, opacity: 0.35 });
    }
    if (isQuote) {
      parts.push({ path: `M${left + 3} ${top + down}v${size * LINE_HEIGHT * 1.08}`, stroke: theme.accent, strokeWidth: 3 });
    }
    if (mark) {
      parts.push({ lines: [{ text: mark, x: left + indent - 22, y }], size, color: theme.muted, anchor: "start" });
    }
    for (const piece of row) {
      parts.push({ lines: [{ text: piece.text, x: left + indent + piece.left, y }], size: piece.font === "mono" ? size * 0.92 : size,
        bold: piece.bold, italic: piece.italic, strike: piece.strike, underline: piece.underline, font: piece.font, fit: piece.fit,
        color: piece.isLink ? theme.accent : isQuote ? theme.muted : ink, anchor: "start" });
    }
  }
  return parts;
}

// A press on a box of a list turns it.
export function turnCheck(object, line) {
  const lines = String(object.body || "").split("\n");
  if (lines[line] === undefined) {
    return {};
  }
  lines[line] = lines[line].replace(/\[([ xXхХ])\]/, (_, mark) => (mark === " " ? "[x]" : "[ ]"));
  return { body: lines.join("\n") };
}

// ---------------------------------------------------------------- code

const KEYWORDS = new Set(("abstract and as async await base bool boolean break case catch class const continue def default delete do "
  + "double elif "
  + "else end enum export extends extern false final finally float fn for foreach from func function get global if implements import "
    + "in int "
  + "interface internal is lambda let local long match mut namespace new nil none None not null object or out override package pass "
    + "private "
  + "protected public raise readonly ref return sealed select self set static string struct super switch this throw true True try type "
    + "typeof "
  + "undefined using var virtual void when where while with yield False SELECT FROM WHERE INSERT UPDATE DELETE JOIN ORDER BY GROUP AND OR")
  .split(" "));
// In this order: a comment, words in quotes, a number, a name, anything else.
const TOKEN = new RegExp([/(\/\/.*|\/\*.*?\*\/|^\s*#(?!include|region|if|end).*|--\s.*)/, /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)/,
  /(\b\d[\d_.]*\w*\b)/, /([A-Za-z_]\w*)/, /(\s+|.)/].map(part => part.source).join("|"), "g");
const CODE_COLORS = {
  light: { comment: "#667080", string: "#2b8a3e", number: "#c2410c", word: "#6741d9" },
  dark: { comment: "#a0a7b1", string: "#8ce99a", number: "#ffa94d", word: "#b197fc" },
};
const CODE_LINE = 20;

export function layoutCode(object) {
  const lines = String(object.body || "").replace(/\r/g, "").replace(/\t/g, "    ").split("\n");
  const count = String(lines.length).length;
  const gutter = count * CODE * MONO_WIDTH + 24;
  const letters = Math.max(4, Math.floor((object.width - gutter - 14) / (CODE * MONO_WIDTH)));
  const rows = [];
  lines.forEach((line, index) => {
    for (let start = 0; start === 0 || start < line.length; start += letters) {
      rows.push({ text: line.slice(start, start + letters), number: start ? "" : String(index + 1) });
    }
  });
  return { width: object.width, height: Math.max(90, rows.length * CODE_LINE + TITLE + 24), rows, gutter, spots: [] };
}

export function drawCode(object, { theme }, { height, rows, gutter }) {
  const { x, y, width } = object;
  const colors = theme.board === "#17181b" ? CODE_COLORS.dark : CODE_COLORS.light;
  const parts = [{ path: roundedBox(x, y, width, height, 8), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 },
    { path: `M${x} ${y + TITLE}h${width}`, stroke: theme.sheetLine, strokeWidth: 1 },
    { lines: [{ text: wrapClamped(object.text || object.language || "Код", width - 28, 14, 1, true)[0], x: x + 14, y: y + 23 }], size: 14,
      bold: true, color: theme.muted, anchor: "start" }];
  const left = x + gutter;
  const byColor = new Map();
  rows.forEach((row, index) => {
    const down = y + TITLE + 22 + index * CODE_LINE;
    const add = (color, text, column) => byColor.set(color, [...(byColor.get(color) || []),
      { text, x: left + column * CODE * MONO_WIDTH, y: down }]);
    let column = 0;
    for (const [text, comment, string, number, word] of row.text.matchAll(TOKEN)) {
      const color = comment ? colors.comment : string ? colors.string : number ? colors.number : KEYWORDS.has(word) ? colors.word
        : theme.ink;
      if (text.trim()) {
        add(color, text, column);
      }
      column += [...text].length;
    }
  });
  parts.push({ lines: rows.map((row, index) => ({ text: row.number, x: left - 12, y: y + TITLE + 22 + index * CODE_LINE }))
    .filter(line => line.text), size: 12, font: "mono", color: theme.muted, opacity: 0.7, anchor: "end" });
  // spacing: letters of a monospaced font stand exactly in columns, whichever font this computer has.
  byColor.forEach((lines, color) => parts.push({ lines, size: CODE, font: "mono", spacing: MONO_WIDTH, color, anchor: "start" }));
  return parts;
}
