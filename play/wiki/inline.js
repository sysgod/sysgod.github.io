// The words of one block. Markdown -> page elements (render.js) and back: the elements are read as pieces with marks, the pieces are
// written as Markdown. What was not touched keeps its own characters (restoreSource), so a small correction is a small line in git.
import { bare, inlineTokens, splitLines } from "./markdown.js";

// Chrome puts no caret after an element that cannot be edited: an invisible letter stands there. It never gets into a document.
export const NOTHING = "\u200B";
// Page node -> its Markdown. A string for a piece that is one whole (a link to a page, a date), { text, raw } for words with a "\*".
export const sourceOf = new WeakMap();
const MARK_ORDER = ["link", "colour", "background", "underline", "strong", "em", "strike", "code"];
const TAG_MARKS = { STRONG: "strong", B: "strong", EM: "em", I: "em", S: "strike", DEL: "strike", STRIKE: "strike", U: "underline",
  CODE: "code" };
const LINE_BREAK = "\\\n";
// "A2. Numbers, not adjectives." at the start of a line: the studio rules are written so, one rule per line of a paragraph.
const RULE_NUMBER = /^(?:[A-ZА-Я]{1,3}-?\d+[a-z]?[.):]\s|[-*+•]\s|\d{1,2}[.)]\s)/;
const LETTER = /[\p{L}\p{N}_]/u;

// ---------------- Markdown -> pieces ----------------
// Lines of a paragraph run together, two spaces or a backslash at the end keep the break. [{ text }, { lineBreak: its Markdown }]
export function linePieces(value) {
  const pieces = [];
  // A break at the very end has an empty line after it: without that line the break reads as a lonely "\\" and the next word loses it.
  const lines = [...splitLines(value), ...(/(?: {2}|\\)\r?\n$/.test(value) ? [""] : [])];
  let joined = "";
  let isAfterGap = false;
  const flush = () => {
    if (joined) {
      pieces.push({ text: joined });
    }
    joined = "";
  };
  lines.forEach((line, index) => {
    const isLast = index === lines.length - 1;
    const words = isLast ? bare(line).trimStart() : bare(line).trim();
    if (!words.trim() && !isLast) {
      flush();
      pieces.push({ lineBreak: "\n" });
      isAfterGap = true;
      return;
    }
    if (isAfterGap || (index && joined && RULE_NUMBER.test(words))) {
      flush();
      pieces.push({ lineBreak: "\n" });
      isAfterGap = false;
    }
    joined += (index && joined && words ? " " : "") + (index ? words : isLast ? bare(line) : bare(line).trimEnd());
    const mark = isLast ? null : line.match(/( {2,}|\\)\r?\n$/);
    if (mark) {
      joined = joined.replace(/\\$/, "");
      flush();
      pieces.push({ lineBreak: mark[1] === "\\" ? LINE_BREAK : "  \n" });
    }
  });
  flush();
  return pieces;
}

function tokenRuns(tokens, marks) {
  return tokens.flatMap(token => {
    switch (token.kind) {
      case "text": return [{ text: token.text, raw: token.raw, marks }];
      case "code": return [{ text: token.text, marks: { ...marks, code: true } }];
      case "strong":
      case "em":
      case "strike":
      case "underline": return tokenRuns(token.children, { ...marks, [token.kind]: true });
      case "colour": return tokenRuns(token.children, { ...marks, [token.color.endsWith("_bg") ? "background" : "colour"]: token.color });
      case "link": return token.isMention ? [{ whole: token.raw, marks }] : token.raw === token.target ? [{ text: token.target, marks }]
        : tokenRuns(token.children, { ...marks, link: token.target });
      case "break": return [{ lineBreak: token.raw, marks }];
      default: return [{ whole: token.raw, marks }];
    }
  });
}

export const valueRuns = value => linePieces(value).flatMap(piece => (piece.lineBreak ? [{ lineBreak: piece.lineBreak, marks: {} }]
  : tokenRuns(inlineTokens(piece.text), {})));

// ---------------- page elements -> pieces ----------------
function marksOf(element) {
  const name = TAG_MARKS[element.nodeName];
  if (name) {
    return { [name]: true };
  }
  const { target, isAuto, colour } = element.dataset;
  if (target !== undefined) {
    return isAuto && element.textContent === target ? {} : { link: target };
  }
  return colour ? { [colour.endsWith("_bg") ? "background" : "colour"]: colour } : {};
}

// One letter typed into "\\*слово": the letters before and after it keep their own characters.
function keepLetters({ text, raw }, data) {
  const letters = raw.match(/\\[!-/:-@[-`{-~]|[\s\S]/g);
  if (letters.length !== text.length) {
    return null;
  }
  const most = Math.min(text.length, data.length);
  let head = 0;
  while (head < most && text[head] === data[head]) {
    head++;
  }
  let tail = 0;
  while (tail < most - head && text[text.length - 1 - tail] === data[data.length - 1 - tail]) {
    tail++;
  }
  return [{ text: text.slice(0, head), raw: letters.slice(0, head).join("") }, { text: data.slice(head, data.length - tail) },
    { text: tail ? text.slice(-tail) : "", raw: tail ? letters.slice(-tail).join("") : "" }].filter(part => part.text);
}

export function readRuns(root) {
  const runs = [];
  const addText = (text, marks) => text.split("\n").forEach((part, index) => {
    if (index) {
      runs.push({ lineBreak: LINE_BREAK, marks });
    }
    if (part) {
      runs.push({ text: part, marks });
    }
  });
  const walk = (parent, marks) => {
    for (const node of parent.childNodes) {
      const source = sourceOf.get(node);
      if (node.nodeType === Node.TEXT_NODE) {
        if (source && source.text === node.data) {
          runs.push({ text: node.data, raw: source.raw, marks });
        } else {
          const data = node.data.replaceAll(NOTHING, "");
          const kept = source && !data.includes("\n") && keepLetters(source, data);
          if (kept) {
            runs.push(...kept.map(part => ({ ...part, marks })));
          } else {
            addText(data, marks);
          }
        }
      } else if (node.nodeName === "BR") {
        if (!node.dataset.filler) {
          runs.push({ lineBreak: source || LINE_BREAK, marks });
        }
      } else if (typeof source === "string") {
        runs.push({ whole: source, marks });
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (["DIV", "P"].includes(node.nodeName) && runs.length) {
          runs.push({ lineBreak: LINE_BREAK, marks });
        }
        walk(node, { ...marks, ...marksOf(node) });
      }
    }
  };
  walk(root, {});
  return runs;
}

// ---------------- pieces -> Markdown ----------------
export const lengthOf = run => (run.text === undefined ? 1 : run.text.length);
export const runsLength = runs => runs.reduce((sum, run) => sum + lengthOf(run), 0);

function writeCode(text) {
  const longest = Math.max(0, ...(text.match(/`+/g) || []).map(ticks => ticks.length));
  const fence = "`".repeat(longest + 1);
  const pad = /^`|`$/.test(text) || (/^ .* $/.test(text) && text.trim()) ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

const writeTarget = target => (/[\s()<>]/.test(target) ? `<${target.replace(/[<>]/g, "")}>` : target);

function wrap(name, value, inner, { before, after, isInStrong }) {
  if (name === "link") {
    return `[${inner}](${writeTarget(value)})`;
  }
  if (name === "colour" || name === "background") {
    return `<span color="${value}">${inner}</span>`;
  }
  if (name === "underline") {
    return `<u>${inner}</u>`;
  }
  const [, lead, words, trail] = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!words) {
    return inner;
  }
  // *** is read in a wrong way: inside bold words italics are written with _
  const canUnderscore = !LETTER.test(before.slice(-1)) && !LETTER.test(after.slice(0, 1));
  const mark = { strong: "**", strike: "~~", em: isInStrong && canUnderscore ? "_" : "*" }[name];
  return `${lead}${mark}${words}${mark}${trail}`;
}

const plainOf = run => run?.text ?? " ";

export function writeRuns(runs, order = MARK_ORDER, around = { before: "", after: "", isInStrong: false }) {
  const [name, ...rest] = order;
  if (!name) {
    return runs.map(run => run.raw ?? run.text ?? run.whole ?? run.lineBreak).join("");
  }
  let result = "";
  for (let index = 0; index < runs.length;) {
    const value = runs[index].marks[name];
    let end = index + 1;
    while (end < runs.length && runs[end].marks[name] === value) {
      end++;
    }
    const group = runs.slice(index, end);
    const place = { before: index ? plainOf(runs[index - 1]) : around.before, after: end < runs.length ? plainOf(runs[end]) : around.after,
      isInStrong: around.isInStrong || (name === "strong" && !!value) };
    if (!value) {
      result += writeRuns(group, rest, place);
    } else if (name === "code") {
      result += writeCode(group.map(run => run.text ?? run.whole ?? " ").join(""));
    } else {
      result += wrap(name, value, writeRuns(group, rest, place), { ...place, isInStrong: around.isInStrong });
    }
    index = end;
  }
  return result;
}

// The same words and marks, whatever the characters around them: tells whether the page shows what the Markdown means.
export function signatureOf(runs) {
  const parts = [];
  for (const run of runs) {
    const marks = MARK_ORDER.filter(name => run.marks[name]).map(name => `${name}=${run.marks[name]}`).join();
    const last = parts[parts.length - 1];
    if (run.text !== undefined && last?.marks === marks && last.text !== undefined) {
      last.text += run.text;
    } else if (run.text !== "") {
      parts.push({ marks, ...(run.text === undefined ? { whole: run.whole || "break" } : { text: run.text }) });
    }
  }
  return JSON.stringify(parts);
}

// original: the Markdown of the block; before and after: what writeRuns gave for it before and after the change. The words that stayed at
// the start and at the end keep the original characters: line ends inside a paragraph, __bold__, "\*".
export function restoreSource(original, before, after) {
  if (before === after) {
    return original;
  }
  const wordsOf = text => [...text.matchAll(/\S+/g)].map(match =>
    ({ word: match[0], start: match.index, end: match.index + match[0].length }));
  const [source, old, next] = [original, before, after].map(wordsOf);
  if (source.length !== old.length) {
    return after;
  }
  const most = Math.min(old.length, next.length);
  // A second space typed between two words is a change too, though the words are the same.
  const gapBefore = (text, words, index) => (index > 0 && index < words.length ? text.slice(words[index - 1].end, words[index].start) : "");
  const isSameGap = (oldIndex, nextIndex) => gapBefore(before, old, oldIndex) === gapBefore(after, next, nextIndex);
  let head = 0;
  while (head < most && old[head].word === next[head].word && isSameGap(head, head)) {
    head++;
  }
  let tail = 0;
  while (tail < most - head && old[old.length - 1 - tail].word === next[next.length - 1 - tail].word
    && (!tail || isSameGap(old.length - tail, next.length - tail))) {
    tail++;
  }
  const start = head ? original.slice(0, source[head - 1].end) : "";
  const end = tail ? original.slice(source[source.length - tail].start) : "";
  const middle = after.slice(head ? next[head - 1].end : 0, tail ? next[next.length - tail].start : undefined);
  const isUntouchedGap = !middle.trim() && head + tail === source.length && tail && head
    && original.slice(source[head - 1].end, source[head].start).replace(/\s+/g, " ") === middle;
  return start + (isUntouchedGap ? original.slice(source[head - 1].end, source[head].start) : middle) + end;
}

// ---------------- changing pieces ----------------
function sliceRun(run, start, end) {
  if (run.text === undefined || (start <= 0 && end >= run.text.length)) {
    return run;
  }
  const piece = { ...run, text: run.text.slice(start, end) };
  delete piece.raw;
  if (run.raw !== undefined && run.raw !== run.text) {
    const letters = run.raw.match(/\\[!-/:-@[-`{-~]|[\s\S]/g);
    if (letters.length === run.text.length) {
      piece.raw = letters.slice(start, end).join("");
    }
  }
  return piece;
}

export function cutRuns(runs, start, end = Infinity) {
  const result = [];
  let at = 0;
  for (const run of runs) {
    const length = lengthOf(run);
    if (at < end && at + length > start) {
      // Never below 0: slice counts a negative start from the end and would lose letters.
      result.push(sliceRun(run, Math.max(0, start - at), end - at));
    }
    at += length;
  }
  return result;
}

// value undefined: switch the mark over. Whole words get it when some of them do not have it yet.
export function markRuns(runs, start, end, name, value) {
  const inside = cutRuns(runs, start, end);
  const words = inside.filter(run => run.text?.trim());
  const isOn = words.length > 0 && words.every(run => run.marks[name]);
  const next = value === undefined ? !isOn : value;
  const marked = inside.map(run => {
    const marks = { ...run.marks, [name]: next };
    if (!next) {
      delete marks[name];
    }
    return { ...run, marks };
  });
  return [...cutRuns(runs, 0, start), ...marked, ...cutRuns(runs, end)];
}

export function marksAt(runs, start, end) {
  const words = cutRuns(runs, start, end).filter(run => run.text?.trim());
  return Object.fromEntries(MARK_ORDER.filter(name => words.length && words.every(run => run.marks[name]))
    .map(name => [name, words[0].marks[name]]));
}

// ---------------- the caret, counted in letters ----------------
const isWhole = node => typeof sourceOf.get(node) === "string" && node.nodeName !== "BR";
const lettersOf = text => text.replaceAll(NOTHING, "").length;

function* leavesOf(root) {
  for (const node of root.childNodes) {
    if (node.nodeType === Node.TEXT_NODE || node.nodeName === "BR" || isWhole(node)) {
      yield node;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      yield* leavesOf(node);
    }
  }
}

const widthOf = leaf => (leaf.nodeType === Node.TEXT_NODE ? lettersOf(leaf.data) : leaf.dataset?.filler ? 0 : 1);

export function offsetAt(root, node, offset) {
  const place = document.createRange();
  place.selectNodeContents(root);
  try {
    place.setEnd(node, offset);
  } catch {
    return 0;
  }
  let count = 0;
  for (const leaf of leavesOf(root)) {
    if (leaf === node) {
      return count + lettersOf(leaf.data.slice(0, offset));
    }
    const parent = leaf.parentNode;
    const at = [...parent.childNodes].indexOf(leaf);
    if (place.comparePoint(parent, at + 1) > 0) {
      return count;
    }
    count += widthOf(leaf);
  }
  return count;
}

function dataOffset(text, letters) {
  let at = 0;
  for (let count = 0; at < text.length && count < letters; at++) {
    count += text[at] === NOTHING ? 0 : 1;
  }
  return at;
}

export function placeAt(root, offset) {
  let left = offset;
  let last = null;
  for (const leaf of leavesOf(root)) {
    const width = widthOf(leaf);
    if (leaf.nodeType === Node.TEXT_NODE && left <= width) {
      return { node: leaf, offset: dataOffset(leaf.data, left) };
    }
    if (left < width) {
      return { node: leaf.parentNode, offset: [...leaf.parentNode.childNodes].indexOf(leaf) };
    }
    left -= width;
    last = leaf;
  }
  return last ? { node: last.parentNode, offset: [...last.parentNode.childNodes].indexOf(last) + 1 } : { node: root, offset: 0 };
}

// isOutside: the caret leaves the bold word (the link, the code) it stands at the end of, so the next letters are plain.
export function setCaret(root, start, end = start, { isOutside = false } = {}) {
  const from = placeAt(root, start);
  const to = end === start ? from : placeAt(root, end);
  if (isOutside && from.node.nodeType === Node.TEXT_NODE && from.node.parentNode !== root) {
    let top = from.node;
    while (top.parentNode !== root) {
      top = top.parentNode;
    }
    const next = top.nextSibling;
    const isRoom = next && next.nodeType === Node.TEXT_NODE;
    const room = isRoom ? next : document.createTextNode(NOTHING);
    if (!isRoom) {
      top.after(room);
    }
    Object.assign(from, { node: room, offset: room.data.startsWith(NOTHING) ? 1 : 0 });
  }
  root.focus({ preventScroll: true });
  const selection = getSelection();
  selection.removeAllRanges();
  const range = document.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  selection.addRange(range);
}

// { start, end } in letters, or null when the selection is not inside these words.
export function readCaret(root) {
  const selection = getSelection();
  if (!selection.rangeCount) {
    return null;
  }
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
    return null;
  }
  const start = offsetAt(root, range.startContainer, range.startOffset);
  return { start, end: range.collapsed ? start : offsetAt(root, range.endContainer, range.endOffset) };
}

export const textOfRuns = runs => runs.map(run => run.text ?? (run.lineBreak ? "\n" : "\uFFFC")).join("");
