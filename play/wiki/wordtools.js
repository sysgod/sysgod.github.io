// What can be done with chosen words besides their marks: all looks away, a formula, the last colour, how many words and letters.
import { cutRuns, marksAt, textOfRuns } from "./inline.js";
import { toast } from "./dom.js";

const LAST_COLOUR = "wiki_last_colour";
const PLAIN_MARKS = ["strong", "em", "strike", "underline", "code", "colour", "background"];

export function countWords(text) {
  const words = text.match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu)?.length || 0;
  const letters = [...text.replace(/[\n\uFFFC]/g, "")].length;
  return { words, letters };
}

export function sayCount(text) {
  const { words, letters } = countWords(text);
  return `${words} сл. · ${letters} зн.`;
}

export const keepColour = colour => localStorage.setItem(LAST_COLOUR, colour);
export const lastColour = () => localStorage.getItem(LAST_COLOUR) || "yellow_bg";

function chosen(editor) {
  const row = editor.activeRow();
  const caret = editor.caret();
  return row && caret && editor.isText(row) ? { row, ...caret } : null;
}

// Links stay: their address is not a look.
export function clearMarks(editor) {
  const part = chosen(editor);
  if (!part) {
    return;
  }
  const isAll = part.start === part.end;
  const [start, end] = isAll ? [0, editor.lengthOfRow(part.row)] : [part.start, part.end];
  const runs = editor.runsOf(part.row);
  const clean = cutRuns(runs, start, end).map(run => ({ ...run,
    marks: Object.fromEntries(Object.entries(run.marks).filter(([name]) => !PLAIN_MARKS.includes(name))) }));
  editor.remember();
  editor.setRuns(part.row, [...cutRuns(runs, 0, start), ...clean, ...cutRuns(runs, end)], part.start, part.end);
}

export function paintAgain(editor) {
  const part = chosen(editor);
  if (!part || part.start === part.end) {
    toast("Сначала выделите слова");
    return;
  }
  const colour = lastColour();
  const name = colour.endsWith("_bg") ? "background" : "colour";
  const now = marksAt(editor.runsOf(part.row), part.start, part.end)[name];
  editor.mark(name, now === colour ? "" : colour);
}

// Chosen words become a formula, a chosen formula becomes words again. Without a choice the caller asks for the formula.
export function turnMath(editor, ask) {
  const part = chosen(editor);
  if (!part) {
    return;
  }
  const inside = cutRuns(editor.runsOf(part.row), part.start, part.end);
  const [only] = inside;
  const formula = inside.length === 1 && only.whole?.match(/^\$`([^`\n]+)`\$$/);
  if (formula) {
    editor.replaceRange(part.row, part.start, part.end, formula[1].replace(/([\\*_[\]<>`~])/g, "\\$1"));
  } else if (part.end > part.start) {
    const words = textOfRuns(inside).replace(/[\n\uFFFC`]/g, " ").trim();
    if (words) {
      editor.replaceRange(part.row, part.start, part.end, `$\`${words}\`$`);
    }
  } else {
    ask(part.row, part.start);
  }
}
