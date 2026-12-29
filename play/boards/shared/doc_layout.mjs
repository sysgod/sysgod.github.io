// Where the words of a document stand: rows of pieces with their look, laid out without a browser, the same for the page and the service.
import { blocksOf, numbersOf } from "./doc_blocks.mjs";
import { dayInWords } from "./doc_dates.mjs";
import { runsIn } from "./doc_marks.mjs";
import { LINE_HEIGHT, measureText } from "./text.mjs";

export const DOC_MARGIN = 28;
export const DOC_HEAD = 34;
export const LEVEL_STEP = 24;
export const EMBED_LARGEST = 900;
const MONO_WIDTH = 0.55;
const SMALL_SHARE = 0.92;
const ROW = LINE_HEIGHT * 1.08;
// before: air above the block; inside: air inside of its plate.
export const BLOCK_LOOK = {
  p: { size: 16, before: 6 }, h1: { size: 28, bold: true, before: 16 }, h2: { size: 22, bold: true, before: 14 },
  h3: { size: 18, bold: true, before: 10 }, bullet: { size: 16, before: 3, indent: 26 }, number: { size: 16, before: 3, indent: 26 },
  check: { size: 16, before: 3, indent: 30 }, quote: { size: 16, before: 6, indent: 18 },
  callout: { size: 16, before: 8, indent: 44, inside: 12 }, code: { size: 14, before: 8, indent: 14, inside: 10, font: "mono" },
  line: { size: 16, before: 6 }, embed: { size: 16, before: 10 },
};

const widthOf = (text, size, { font, bold }) => (font === "mono" ? [...text].length * size * SMALL_SHARE * MONO_WIDTH
  : measureText(text, size, bold));
export const chipText = ({ text, marks }) => (marks.day ? dayInWords(marks.day) : text);

// Words of different looks flow in one paragraph: rows of [{ text, left, width, marks, bold, font }].
function flow(runs, width, look) {
  const rows = [[]];
  let left = 0;
  for (const run of runs) {
    const { marks } = run;
    const isPlate = !!(marks.person || marks.day);
    const style = { marks, isPlate, bold: marks.bold || look.bold, font: marks.code || look.font ? "mono" : "" };
    const words = isPlate ? [chipText(run)] : run.text.split(/(?<= )|(?<=\n)/);
    let piece = null;
    const put = text => {
      const wide = widthOf(text, look.size, style) + (isPlate ? 12 : 0);
      if (piece) {
        piece.text += text;
        piece.width += wide;
      } else {
        piece = { ...style, text, left, width: wide };
        rows[rows.length - 1].push(piece);
      }
      left += wide;
    };
    const breakRow = () => {
      rows.push([]);
      left = 0;
      piece = null;
    };
    for (const word of words) {
      const isBreak = word.endsWith("\n");
      const text = isBreak ? word.slice(0, -1) : word;
      const wide = widthOf(text.trimEnd(), look.size, style);
      if (left && left + wide > width) {
        breakRow();
      }
      if (wide > width && !isPlate) {
        // A word longer than the line (an address) is cut by letters.
        for (const letter of text) {
          if (left + widthOf(letter, look.size, style) > width && left) {
            breakRow();
          }
          put(letter);
        }
      } else if (text) {
        put(text);
      }
      if (isBreak) {
        breakRow();
      }
    }
  }
  return rows;
}

export function embedSize(block, width) {
  const [wide, high] = [Number(block.wide) || 320, Number(block.high) || 180];
  const scale = Math.min(1, width / wide, EMBED_LARGEST / high);
  return { width: Math.round(wide * scale), height: Math.round(high * scale), scale };
}

// -> { rows: [{ key, kind, pieces, size, x, y, height }], plates: [{ kind, x, y, width, height }], embeds, height }, from the corner (0,
// 0).
export function layoutBlocks(blocks, width) {
  const rows = [];
  const plates = [];
  const embeds = [];
  const numbers = numbersOf(blocks);
  let top = 0;
  blocks.forEach((block, index) => {
    const { key, kind, level, done, icon } = block;
    const look = BLOCK_LOOK[kind];
    const shift = level * LEVEL_STEP;
    const indent = shift + (look.indent || 0);
    top += index ? look.before : 0;
    const start = top;
    top += look.inside || 0;
    if (kind === "line") {
      plates.push({ kind, key, x: 0, y: top + 8, width, height: 0 });
      top += 18;
      return;
    }
    if (kind === "embed") {
      const size = embedSize(block, width);
      embeds.push({ key, ref: block.ref, x: 0, y: top, ...size });
      top += size.height;
      return;
    }
    const mark = kind === "bullet" ? ["•", "◦", "▪"][level % 3] : kind === "number" ? `${numbers.get(key)}.` : kind === "check"
      ? (done ? "☑" : "☐") : kind === "callout" ? icon || "💡" : "";
    flow(runsIn(block.text), width - indent - (look.inside || 0), look).forEach((pieces, line) => {
      rows.push({ key, kind, pieces, size: look.size, bold: look.bold, x: indent, y: top, height: look.size * ROW, isDone: !!done,
        mark: line ? "" : mark, markX: shift + (kind === "callout" ? 14 : 4) });
      top += look.size * ROW;
    });
    top += look.inside || 0;
    if (look.inside || kind === "quote") {
      plates.push({ kind, key, x: shift, y: start, width: kind === "quote" ? 3 : width - shift, height: top - start });
    }
  });
  return { rows, plates, embeds, height: top };
}

export function layoutDoc(object) {
  const width = object.width - DOC_MARGIN * 2;
  const text = layoutBlocks(blocksOf(object), width);
  const head = object.text || object.formatState ? DOC_HEAD : 0;
  const left = object.x + DOC_MARGIN;
  const top = object.y + DOC_MARGIN + head;
  const spots = [];
  for (const row of text.rows) {
    if (row.kind === "check" && row.mark) {
      spots.push({ kind: "check", key: row.key, x: left + row.markX - 4, y: top + row.y - 2, width: 30, height: 26 });
    }
    for (const piece of row.pieces) {
      const { talk, link } = piece.marks;
      if (talk || link) {
        spots.push({ kind: talk ? "talk" : "address", key: talk || link, text: piece.text, x: left + row.x + piece.left, y: top + row.y,
          width: piece.width, height: row.height });
      }
    }
  }
  return { ...text, width: object.width, height: Math.max(90, Math.round(text.height + DOC_MARGIN * 2 + head)), left, top, head, spots };
}
