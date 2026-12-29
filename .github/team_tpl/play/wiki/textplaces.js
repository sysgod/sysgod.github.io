// The caret between two ways of counting: letters of one block as they are seen, and characters of the whole Markdown text. The text is
// what people share (session.mjs), the seen letters are what the browser knows.
import { cutRuns, restoreSource, textOfRuns, valueRuns, writeRuns } from "./inline.js";
import { joinPieces, rawOf } from "./rows.js";

const SIGN = "\uE000";   // stands for the caret for a moment, never gets into a document
const REACH = 60;        // marks around words ("**", a link) are stepped over

const withoutEnding = raw => raw.replace(/\n$/, "");

// Every line of the value inside the raw text: [{ from, at, length }] = its place in the value, in the raw text, its length.
function linesOf(row) {
  const raw = withoutEnding(rawOf(row));
  const lines = String(row.value ?? "").split("\n");
  const rawLines = raw.split("\n");
  const skipped = row.kind === "code" && !row.isIndented ? 1 : Math.max(0, rawLines.length - lines.length);
  const result = [];
  let from = 0;
  let at = rawLines.slice(0, skipped).reduce((sum, line) => sum + line.length + 1, 0);
  lines.forEach((line, index) => {
    const rawLine = rawLines[skipped + index] ?? "";
    const words = line.trimEnd();
    const inside = row.kind === "code" && !row.isIndented ? 0 : Math.max(0, words ? rawLine.lastIndexOf(words) : rawLine.length);
    result.push({ from, at: Math.min(at + inside, raw.length), length: line.length });
    from += line.length + 1;
    at += rawLine.length + 1;
  });
  return result;
}

const rawFromValue = (row, offset) => {
  const lines = linesOf(row);
  const line = lines.filter(entry => entry.from <= offset).pop() || lines[0];
  return Math.min(line.at + offset - line.from, withoutEnding(rawOf(row)).length);
};
const valueFromRaw = (row, offset) => {
  const lines = linesOf(row);
  const line = lines.filter(entry => entry.at <= offset).pop() || lines[0];
  return line.from + Math.min(Math.max(0, offset - line.at), line.length);
};

function valueFromLetters(row, runs, letters) {
  if (row.kind === "code") {
    return letters;
  }
  const near = cutRuns(runs, Math.max(0, letters - 1), Math.max(1, letters))[0];
  const marked = [...cutRuns(runs, 0, letters), { text: SIGN, marks: near?.marks || {} }, ...cutRuns(runs, letters)];
  const before = row.written ?? writeRuns(valueRuns(row.value));
  const at = restoreSource(row.value, before, writeRuns(marked)).indexOf(SIGN);
  return at < 0 ? Math.min(letters, row.value.length) : at;
}

function lettersFromValue(row, offset) {
  if (row.kind === "code") {
    return offset;
  }
  const seen = textOfRuns(valueRuns(row.value));
  const at = place => {
    const words = textOfRuns(valueRuns(row.value.slice(0, place) + SIGN + row.value.slice(place)));
    const found = words.indexOf(SIGN);
    return found >= 0 && words.replace(SIGN, "") === seen ? found : -1;
  };
  for (let step = 0; step <= REACH; step++) {
    for (const place of step ? [offset + step, offset - step] : [offset]) {
      const found = place >= 0 && place <= row.value.length ? at(place) : -1;
      if (found >= 0) {
        return found;
      }
    }
  }
  return offset * 2 < row.value.length ? 0 : seen.length;
}

// The place in the whole text of `letters` seen letters of a block; runs: its words as they are on the screen.
export function offsetOf(rows, row, runs, letters) {
  let start = 0;
  for (const piece of joinPieces(rows)) {
    if (piece.row === row) {
      return start + rawFromValue(row, valueFromLetters(row, runs, letters));
    }
    if (rows.indexOf(piece.row) > rows.indexOf(row)) {
      break;   // a new empty block is not in the text yet: it stands behind the block before it
    }
    start += piece.raw.length;
  }
  return Math.max(0, start - 1);
}

// The other way: { row, value: place in its value, letters }. A place between blocks belongs to the end of the block before it.
export function blockAt(rows, offset) {
  let start = 0;
  let last = null;
  for (const { row, raw } of joinPieces(rows)) {
    if (row && !["blank", "close"].includes(row.kind)) {
      if (last && offset < start) {
        break;
      }
      last = { row, start, end: start + withoutEnding(raw).length };
    }
    start += raw.length;
  }
  if (!last) {
    return null;
  }
  const value = valueFromRaw(last.row, Math.max(0, Math.min(offset, last.end) - last.start));
  return { row: last.row, value, letters: lettersFromValue(last.row, value) };
}
