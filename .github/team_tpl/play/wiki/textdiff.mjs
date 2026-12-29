// What changed between two texts, letter by letter, and one text out of two that were changed apart. No page in here.
import { changedRanges } from "./lines.js";

const WORD_SIDE = 24;   // a longer replaced piece is compared word by word
const splitLines = text => text.match(/[^\n]*\n|[^\n]+$/g) || [];
const splitWords = text => text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || [];
// A word with the space before it: spaces alone look alike and would pair the wrong words.
const splitSpaced = text => text.match(/\s*(?:[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_])|\s+$/gu) || [];
const plain = text => text.replace(/\r\n/g, "\n");

// ---------------- values that are changed as a whole ----------------
const TABLE_ROW = /^\s*\|.*\|\s*$/;
// Settings of a block, not words of a person: two halves of them would mean nothing.
const WHOLE_LINE = /^\s*(?:`{3,}|~{3,}|:::(?! toggle)|> \[!|(?:column|view|rule|template|group|do|label|title|color|icon|cover) ?[^:]*:)/;
const LINE_START = /^(?:\s*(?:#{1,6} |(?:[-*+]|\d+[.)]) (?:\[[ xX]\] )?|::: toggle (?:#{1,6} )?)|(?:> ?)+|\s+)?/;
const LINE_END = /(?: ?<!-- [\w-]+=[^>]*-->)?\n?$/;

function cutLine(line) {
  const start = line.match(LINE_START)[0];
  const end = line.slice(start.length).match(LINE_END)[0];
  return { start, words: line.slice(start.length, line.length - end.length), end };
}

// "| a | b |" -> places of what stands between the lines: [[from, to]]
function cellsOf(line) {
  const cells = [];
  let from = line.indexOf("|") + 1;
  for (let at = from; at < line.length; at++) {
    if (line[at] === "\\") {
      at++;
    } else if (line[at] === "|") {
      cells.push([from, at]);
      from = at + 1;
    }
  }
  return cells;
}

const sameHead = (first, second) => {
  let at = 0;
  while (at < first.length && at < second.length && first[at] === second[at]) {
    at++;
  }
  return at;
};
const sameTail = (first, second, most) => {
  let at = 0;
  while (at < most && first[first.length - 1 - at] === second[second.length - 1 - at]) {
    at++;
  }
  return at;
};

// "Аня" -> "Агент Аня": the new word is "Агент ", not "гент А" behind the old letter. The place moves back to where a word begins.
function toWordStart(old, at, piece, size) {
  const isBreak = place => place === 0 || /\s/.test(old[place - 1]) !== /\s/.test(old[place + size] ?? " ") || old[place - 1] === "\n";
  let moved = piece;
  for (let place = at; ; place--) {
    if (isBreak(place)) {
      return { place, moved };
    }
    if (old[place - 1] !== moved[moved.length - 1]) {
      return { place: at, moved: piece };
    }
    moved = moved[moved.length - 1] + moved.slice(0, -1);
  }
}

// caret: where the caret stands in the new text. Among equal letters ("аа") the new one is the one before the caret.
function changeOfLetters(old, next, at, caret = -1) {
  if (old === next) {
    return [];
  }
  let head = sameHead(old, next);
  let tail = sameTail(old, next, Math.min(old.length, next.length) - head);
  const added = next.length - old.length;
  if (caret >= 0 && added > 0 && tail + head === old.length && caret - added >= 0 && caret - added < head
    && old.slice(caret - added) === next.slice(caret)) {
    head = caret - added;
    tail = old.length - head;
  }
  const from = old.slice(head, old.length - tail);
  const to = next.slice(head, next.length - tail);
  if (caret < 0 && !from !== !to) {
    const { place, moved } = toWordStart(old, head, from || to, from.length);
    return [{ from: at + place, to: at + place + from.length, text: to && moved }];
  }
  if (from.length + to.length > WORD_SIDE && from && to) {
    const [oldWords, newWords] = [splitWords(from), splitWords(to)];
    const placeOf = (words, index) => words.slice(0, index).join("").length;
    return changedRanges(oldWords, newWords).map(range => ({ from: at + head + placeOf(oldWords, range.from),
      to: at + head + placeOf(oldWords, range.to), text: newWords.slice(range.start, range.end).join("") }));
  }
  return [{ from: at + head, to: at + old.length - tail, text: to }];
}

// Words were changed inside a longer text of a cell. A number, a name out of a list or a new text is a value: it is changed as a whole.
function isSentence(old, next) {
  const head = sameHead(old, next);
  return old.trim().includes(" ") && (head + sameTail(old, next, Math.min(old.length, next.length) - head)) * 2 > old.length;
}

function changeOfLine(old, next, at, caret) {
  if (old === next) {
    return [];
  }
  if (TABLE_ROW.test(old) && TABLE_ROW.test(next)) {
    const [oldCells, newCells] = [cellsOf(old), cellsOf(next)];
    if (oldCells.length === newCells.length) {
      return oldCells.flatMap(([from, to], index) => {
        const [oldCell, newCell] = [old.slice(from, to), next.slice(...newCells[index])];
        return isSentence(oldCell, newCell) ? changeOfLetters(oldCell, newCell, at + from)
          : oldCell === newCell ? [] : [{ from: at + from, to: at + to, text: newCell, isField: true }];
      });
    }
  }
  if (WHOLE_LINE.test(old) && WHOLE_LINE.test(next) && old.endsWith("\n") === next.endsWith("\n")) {
    const size = line => line.length - (line.endsWith("\n") ? 1 : 0);
    return [{ from: at, to: at + size(old), text: next.slice(0, size(next)), isField: true }];
  }
  const [before, after] = [cutLine(old), cutLine(next)];
  if (before.end.endsWith("\n") !== after.end.endsWith("\n")) {
    return changeOfLetters(old, next, at, caret);
  }
  const changes = [];
  if (before.start !== after.start) {
    changes.push({ from: at, to: at + before.start.length, text: after.start, isField: true });
  }
  const wordsAt = at + before.start.length;
  changes.push(...changeOfLetters(before.words, after.words, wordsAt, caret - after.start.length));
  if (before.end !== after.end) {
    const endAt = wordsAt + before.words.length;
    const size = end => end.length - (end.endsWith("\n") ? 1 : 0);
    changes.push({ from: endAt, to: endAt + size(before.end), text: after.end.slice(0, size(after.end)), isField: true });
  }
  return changes;
}

// Rows were added or taken away beside a changed one: the changed cell is still a cell, not letters.
function changesOfRows(old, next, at) {
  const places = pairLines(old, next);
  const changes = [];
  let oldAt = at;
  let newIndex = 0;
  const addUntil = end => {
    const text = next.slice(newIndex, end).join("");
    changes.push(...(text ? [{ from: oldAt, to: oldAt, text }] : []));
    newIndex = Math.max(newIndex, end);
  };
  old.forEach((line, index) => {
    const place = places[index];
    if (place < 0) {
      changes.push({ from: oldAt, to: oldAt + line.length, text: "" });
    } else {
      addUntil(place);
      changes.push(...changeOfLine(line, next[place], oldAt, -1));
      newIndex = place + 1;
    }
    oldAt += line.length;
  });
  addUntil(next.length);
  return changes;
}

// [{ from, to, text, isField }] in places of the old text, the first one first. Lines that did not change are not touched.
export function changesOf(oldText, newText, caret = -1) {
  if (oldText === newText) {
    return [];
  }
  const [oldLines, newLines] = [splitLines(oldText), splitLines(newText)];
  const changes = [];
  let oldIndex = 0;
  let newIndex = 0;
  let oldAt = 0;
  let newAt = 0;
  for (const range of changedRanges(oldLines, newLines)) {
    while (oldIndex < range.from) {
      oldAt += oldLines[oldIndex++].length;
    }
    while (newIndex < range.start) {
      newAt += newLines[newIndex++].length;
    }
    const isPaired = range.to - range.from === range.end - range.start;
    if (isPaired) {
      while (oldIndex < range.to) {
        changes.push(...changeOfLine(oldLines[oldIndex], newLines[newIndex], oldAt, caret - newAt));
        oldAt += oldLines[oldIndex++].length;
        newAt += newLines[newIndex++].length;
      }
    } else {
      const [oldPart, newPart] = [oldLines.slice(range.from, range.to), newLines.slice(range.start, range.end)];
      const [old, next] = [oldPart.join(""), newPart.join("")];
      const hasRows = oldPart.some(line => TABLE_ROW.test(line)) && newPart.some(line => TABLE_ROW.test(line));
      changes.push(...(hasRows && oldPart.length * newPart.length < PAIRS_LIMIT ? changesOfRows(oldPart, newPart, oldAt)
        : changeOfLetters(old, next, oldAt, caret - newAt)));
      oldIndex = range.to;
      newIndex = range.end;
      oldAt += old.length;
      newAt += next.length;
    }
  }
  return changes;
}

// Puts the difference into a shared text (cotext.mjs).
export function applyText(shared, newText, caret = -1) {
  changesOf(shared.text(), newText, caret).reverse().forEach(({ from, to, text, isField }) => shared.change(from, to, text, isField));
}

// ---------------- two texts that were changed apart ----------------
const LETTER = /[\p{L}\p{N}_]/u;
const isSpaceNeeded = (before, after) => LETTER.test(before.slice(-1)) && LETTER.test(after.slice(0, 1));

// The same words stand in the other text, not only the same letters: "А" is not a part of "Агент", somebody is still typing it.
function holdsWords(text, words) {
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    if (!isSpaceNeeded(text.slice(0, at), words) && !isSpaceNeeded(words, text.slice(at + words.length))) {
      return true;
    }
  }
  return false;
}

// Both lists of words in their order, what they share stands once.
function joinWords(first, second) {
  let result = "";
  let from = 0;
  for (const range of changedRanges(first, second)) {
    const [one, two] = [first.slice(range.from, range.to).join(""), second.slice(range.start, range.end).join("")];
    result += first.slice(from, range.from).join("");
    if (holdsWords(one, two) || holdsWords(two, one)) {
      result += holdsWords(one, two) ? one : two;
    } else {
      result += one + (isSpaceNeeded(one, two) ? " " : "") + two;
    }
    from = range.to;
  }
  return result + first.slice(from).join("");
}

// Both added something at one place. The same words typed further on one side stand once, different ones stand side by side: always in
// the same order, whoever of the two joins the texts, or two people who do it at once would get two texts.
function joinAdded(one, two, isSamePerson = false) {
  const [theirs, mine] = one < two ? [one, two] : [two, one];
  if (isSamePerson && (mine.startsWith(theirs) || theirs.startsWith(mine))) {
    return mine.length > theirs.length ? mine : theirs;   // "при" and "привет": the same word, typed further
  }
  if (holdsWords(mine, theirs)) {
    return mine;
  }
  if (holdsWords(theirs, mine)) {
    return theirs;
  }
  const isLines = mine.includes("\n") || theirs.includes("\n");
  if (isLines && sameHead(mine, theirs) * 2 < Math.min(mine.length, theirs.length)) {
    return theirs + mine;
  }
  return joinWords(splitSpaced(theirs), splitSpaced(mine));
}

// parts: lists of lines or of words. Returns the pieces of the result; clashes are handed to `settle(base, mine, theirs)`.
function mergeParts(base, mine, theirs, settle) {
  const own = changedRanges(base, mine);
  const others = changedRanges(base, theirs);
  const pieces = [];
  let at = 0;
  // The new words of one side for base[from..to): its changes there, the untouched words between them.
  const wordsOf = (ranges, list, from, to) => {
    const words = [];
    let place = from;
    for (const range of ranges) {
      words.push(...base.slice(place, range.from), ...list.slice(range.start, range.end));
      place = range.to;
    }
    return [...words, ...base.slice(place, to)];
  };
  while (own.length || others.length) {
    let from = Math.min(own[0]?.from ?? Infinity, others[0]?.from ?? Infinity);
    let to = from;
    const taken = [[], []];
    for (let isGrowing = true; isGrowing;) {
      isGrowing = false;
      [own, others].forEach((ranges, side) => {
        while (ranges.length && (ranges[0].from < to || ranges[0].from === from)) {
          to = Math.max(to, ranges[0].to);
          taken[side].push(ranges.shift());
          isGrowing = true;
        }
      });
    }
    pieces.push(...base.slice(at, from));
    const sides = [wordsOf(taken[0], mine, from, to), wordsOf(taken[1], theirs, from, to)];
    if (!taken[0].length || !taken[1].length) {
      pieces.push(...(taken[0].length ? sides[0] : sides[1]));
    } else {
      pieces.push(settle(base.slice(from, to), ...sides, taken));
    }
    at = to;
  }
  return [...pieces, ...base.slice(at)].join("");
}

// How much of a line stands in the other one, 0..1.
function likeness(first, second) {
  const [some, others] = [first, second].map(line => new Set(splitWords(line).filter(word => word.trim() && word !== "|")));
  const common = [...some].filter(word => others.has(word)).length;
  return some.size + others.size ? common * 2 / (some.size + others.size) : 1;
}

// For every old line the place of the same line in the new list, or -1.
const ALIKE = 0.3;
const PAIRS_LIMIT = 20000;
function pairLines(old, next) {
  const best = Array.from({ length: old.length + 1 }, () => new Array(next.length + 1).fill(0));
  const alike = old.map(line => next.map(other => {
    const part = likeness(line, other);
    return part >= ALIKE ? part : 0;
  }));
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = next.length - 1; j >= 0; j--) {
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], alike[i][j] ? alike[i][j] + best[i + 1][j + 1] : 0);
    }
  }
  const places = [];
  let from = 0;
  old.forEach((_, index) => {
    while (from < next.length && best[index][from] === best[index][from + 1] && best[index][from] !== best[index + 1][from]) {
      from++;
    }
    const isPair = from < next.length && alike[index][from] && best[index][from] === alike[index][from] + best[index + 1][from + 1];
    places.push(isPair ? from : -1);
    from += isPair ? 1 : 0;
  });
  return places;
}

// { text, clashes }: a clash is the same words replaced by different ones; both stay in the text, clashes: [{ base, mine, theirs }].
// isSamePerson: a draft of the person who has written the other text too.
export function mergeWords(baseText, myText, theirText, { isSamePerson = false } = {}) {
  const clashes = [];
  const [base, mine, theirs] = [baseText, myText, theirText].map(plain);
  if (mine === theirs || base === theirs) {
    return { text: mine, clashes };
  }
  if (base === mine) {
    return { text: theirs, clashes };
  }
  const settleWords = (old, own, other, [ownRanges, otherRanges]) => {
    const [ownText, otherText, oldText] = [own, other, old].map(words => words.join(""));
    if (ownText === otherText) {
      return ownText;
    }
    if (!oldText) {
      return joinAdded(ownText, otherText, isSamePerson);
    }
    // One side only added words next to what the other one replaced.
    const isAdding = ranges => ranges.every(range => range.from === range.to);
    if (isAdding(ownRanges) || isAdding(otherRanges)) {
      const [adder, changer] = isAdding(ownRanges) ? [ownText, otherText] : [otherText, ownText];
      const isKept = part => changer.includes(part.trim()) && part.trim();
      if (adder.endsWith(oldText)) {
        const added = adder.slice(0, -oldText.length);
        return isKept(added) ? changer : added + changer;
      }
      if (adder.startsWith(oldText)) {
        const added = adder.slice(oldText.length);
        return isKept(added) ? changer : changer + added;
      }
      const head = sameHead(adder, oldText);
      const added = adder.slice(head, adder.length - sameTail(adder, oldText, oldText.length - head));
      return changer.includes(added) ? changer : head ? changer + added : added + changer;
    }
    if (!ownText.trim() || !otherText.trim()) {
      return ownText.trim() ? ownText : otherText;
    }
    clashes.push({ base: oldText, mine: ownText, theirs: otherText });
    return joinAdded(ownText, otherText);
  };
  const settleLines = (old, own, other) => {
    if (!old.length) {
      return joinAdded(own.join(""), other.join(""), isSamePerson);
    }
    if (old.length === own.length && old.length === other.length && old.length > 1) {
      return old.map((line, index) => settleLines([line], [own[index]], [other[index]])).join("");
    }
    if (own.join("") === other.join("")) {
      return own.join("");
    }
    if (!own.join("").trim() || !other.join("").trim()) {
      // One side took these lines away: of the other side stays what it has changed in them.
      return (own.join("").trim() ? own : other).filter(line => !old.includes(line)).join("");
    }
    if (old.length === 1 && own.length === 1 && other.length === 1 && [old, own, other].every(([line]) => TABLE_ROW.test(line))) {
      return mergeRow(old[0], own[0], other[0]);
    }
    if (old.some(line => TABLE_ROW.test(line)) && old.length * Math.max(own.length, other.length) < PAIRS_LIMIT) {
      return settleRows(old, own, other);
    }
    return mergeParts(splitWords(old.join("")), splitWords(own.join("")), splitWords(other.join("")), settleWords);
  };
  // Rows of a table stay whole: each one is compared with the same row of the other side.
  const settleRows = (old, own, other) => {
    const [ownPlaces, otherPlaces] = [pairLines(old, own), pairLines(old, other)];
    let [ownAt, otherAt] = [0, 0];
    let result = "";
    const addBetween = (ownEnd, otherEnd) => {
      result += joinAdded(own.slice(ownAt, ownEnd).join(""), other.slice(otherAt, otherEnd).join(""));
    };
    old.forEach((line, index) => {
      const [ownPlace, otherPlace] = [ownPlaces[index], otherPlaces[index]];
      addBetween(ownPlace < 0 ? ownAt : ownPlace, otherPlace < 0 ? otherAt : otherPlace);
      ownAt = ownPlace < 0 ? ownAt : ownPlace + 1;
      otherAt = otherPlace < 0 ? otherAt : otherPlace + 1;
      const [ownLine, otherLine] = [own[ownPlace], other[otherPlace]];
      if (ownLine !== undefined && otherLine !== undefined) {
        result += ownLine === line ? otherLine : otherLine === line ? ownLine : settleLines([line], [ownLine], [otherLine]);
      } else {
        const left = ownLine ?? otherLine;   // one side took the line away: it stays only when the other one changed it
        result += left === undefined || left === line ? "" : left;
      }
    });
    addBetween(own.length, other.length);
    return result;
  };
  // Cells are values: the one that was changed on this side wins over the other one.
  const mergeRow = (old, own, other) => {
    const [oldCells, ownCells, otherCells] = [old, own, other].map(line => cellsOf(line).map(place => line.slice(...place)));
    if (oldCells.length !== ownCells.length || oldCells.length !== otherCells.length) {
      return mergeParts(splitWords(old), splitWords(own), splitWords(other), settleWords);
    }
    const cells = oldCells.map((cell, index) => {
      if (ownCells[index] !== cell && otherCells[index] !== cell && ownCells[index] !== otherCells[index]) {
        clashes.push({ base: cell, mine: ownCells[index], theirs: otherCells[index] });
      }
      return ownCells[index] === cell ? otherCells[index] : ownCells[index];
    });
    const end = old.match(/\|(\s*)$/)[1];
    return `${old.slice(0, old.indexOf("|"))}|${cells.join("|")}|${end}`;
  };
  return { text: mergeParts(splitLines(base), splitLines(mine), splitLines(theirs), settleLines), clashes };
}
