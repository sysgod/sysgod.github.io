// The words of a document with their look. Kept as one line of text: plain words as they are, words with a look as {marks|words}, where
// marks = "b,i,c=red,l=https://…". A backslash stands before { } | and itself. Here also lives the joining of two people's edits.
const NAMES = { b: "bold", i: "italic", u: "underline", s: "strike", k: "code", c: "color", h: "highlight", l: "link", p: "person",
  d: "day",
  t: "talk", "+": "added", "-": "removed" };
const SHORT = Object.fromEntries(Object.entries(NAMES).map(([short, name]) => [name, short]));
const FLAGS = ["bold", "italic", "underline", "strike", "code"];
const MOST_COMPARED = 2_000_000;
export const BORDER = "\u0000";   // where a block begins, when several are joined as one text (doc_sync.mjs)
const PATTERNS = { color: /^[a-z]{3,10}$/, highlight: /^[a-z]{3,10}$/, link: /^(https?:\/\/|mailto:|#\/b_)[^\s]+$/i, person: /^.{1,80}$/,
  day: /^\d{4}-\d{2}-\d{2}$/, talk: /^o_[0-9a-f]{12}$/, added: /^.{1,120}$/, removed: /^.{1,120}$/ };

const escaped = text => text.replace(/[\\{}|]/g, letter => `\\${letter}`);
const packed = value => encodeURIComponent(value).replace(/%(20|3A|2F|40|3F|3D|26|23|2B)/gi, sign => decodeURIComponent(sign))
  .replace(/%D[01]%[89AB][0-9A-F]/gi, sign => decodeURIComponent(sign));

function unpacked(value) {
  try {
    return decodeURIComponent(value.replace(/%(?![0-9a-f]{2})/gi, "%25"));
  } catch (error) {
    return value;
  }
}

// A style is one string of marks, always in one order: equal looks are equal strings.
export function styleOf(marks) {
  return Object.entries(SHORT).filter(([name]) => marks[name])
    .map(([name, short]) => (FLAGS.includes(name) ? short : `${short}=${packed(marks[name])}`)).join(",");
}

const readStyles = new Map();
export function marksOf(style) {
  let marks = readStyles.get(style);
  if (!marks) {
    marks = {};
    for (const entry of style.split(",").filter(Boolean)) {
      const place = entry.indexOf("=");
      const name = NAMES[place < 0 ? entry : entry.slice(0, place)];
      const value = place < 0 ? true : unpacked(entry.slice(place + 1));
      if (name && (FLAGS.includes(name) ? value === true : value !== true && PATTERNS[name].test(value))) {
        marks[name] = value;
      }
    }
    if (readStyles.size > 5000) {
      readStyles.clear();
    }
    readStyles.set(style, marks);
  }
  return marks;
}

export const isChip = style => /(^|,)[pd]=/.test(style);

// Text -> [{ text, style }]: one letter each, a person or a date is one piece.
export function lettersIn(text) {
  const letters = [];
  let at = 0;
  const readUntil = end => {
    let words = "";
    while (at < text.length && !end.includes(text[at])) {
      if (text[at] === "\\" && at + 1 < text.length) {
        at += 1;
      }
      words += text[at];
      at += 1;
    }
    return words;
  };
  const given = String(text);
  while (at < given.length) {
    if (given[at] !== "{") {
      const words = readUntil("{");
      for (const letter of words) {
        letters.push({ text: letter, style: "" });
      }
      continue;
    }
    const start = at;
    at += 1;
    const marks = readUntil("|}");
    if (given[at] !== "|") {
      // A bracket without marks is only a bracket.
      at = start + 1;
      letters.push({ text: "{", style: "" });
      continue;
    }
    at += 1;
    const words = readUntil("}");
    at += 1;
    const style = styleOf(marksOf(marks));
    if (isChip(style)) {
      letters.push({ text: words, style });
    } else {
      for (const letter of words) {
        letters.push({ text: letter, style });
      }
    }
  }
  return letters;
}

export function textOfLetters(letters) {
  let text = "";
  for (let i = 0; i < letters.length;) {
    const { style } = letters[i];
    let words = letters[i].text;
    i += 1;
    while (!isChip(style) && i < letters.length && letters[i].style === style) {
      words += letters[i].text;
      i += 1;
    }
    text += style ? `{${style}|${escaped(words)}}` : escaped(words);
  }
  return text;
}

// [{ text, marks, style }] for drawing: neighbours with one look are one piece.
export function runsIn(text) {
  const runs = [];
  for (const letter of lettersIn(text)) {
    const last = runs[runs.length - 1];
    if (last && last.style === letter.style && !isChip(letter.style)) {
      last.text += letter.text;
    } else {
      runs.push({ ...letter });
    }
  }
  return runs.map(run => ({ ...run, marks: marksOf(run.style) }));
}

export const plainOf = text => lettersIn(text).map(letter => letter.text).join("");
export const plainText = words => escaped(String(words));
export const isEmptyText = text => !lettersIn(text).some(letter => letter.text.trim());

export function restyled(letters, from, until, change) {
  return letters.map((letter, index) => (index >= from && index < until
    ? { ...letter, style: styleOf({ ...marksOf(letter.style), ...change }) } : letter));
}

// ---------------------------------------------------------------- what has changed, and two changes of one text joined

const isSame = (first, second) => first.text === second.text;

// Pairs [index in before, index in after] of the letters that stayed.
function stayed(before, after) {
  let head = 0;
  while (head < before.length && head < after.length && isSame(before[head], after[head])) {
    head += 1;
  }
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head
    && isSame(before[before.length - 1 - tail], after[after.length - 1 - tail])) {
    tail += 1;
  }
  const pairs = Array.from({ length: head }, (_, index) => [index, index]);
  const rows = before.length - head - tail;
  const columns = after.length - head - tail;
  if (rows && columns && rows * columns <= MOST_COMPARED) {
    const wide = columns + 1;
    const longest = new Uint16Array((rows + 1) * wide);
    for (let row = rows - 1; row >= 0; row--) {
      for (let column = columns - 1; column >= 0; column--) {
        longest[row * wide + column] = isSame(before[head + row], after[head + column]) ? longest[(row + 1) * wide + column + 1] + 1
          : Math.max(longest[(row + 1) * wide + column], longest[row * wide + column + 1]);
      }
    }
    let row = 0;
    let column = 0;
    while (row < rows && column < columns) {
      if (isSame(before[head + row], after[head + column])) {
        pairs.push([head + row, head + column]);
        row += 1;
        column += 1;
      } else if (longest[(row + 1) * wide + column] >= longest[row * wide + column + 1]) {
        row += 1;
      } else {
        column += 1;
      }
    }
  }
  for (let i = tail; i > 0; i--) {
    pairs.push([before.length - i, after.length - i]);
  }
  return pairs;
}

// For every gap before a letter of the old text: what was put there; for every letter: its new look, or null when it was taken away.
function changesOf(before, after) {
  const inserted = Array.from({ length: before.length + 1 }, () => []);
  const kept = before.map(() => null);
  let next = 0;
  for (const [from, to] of [...stayed(before, after), [before.length, after.length]]) {
    inserted[from].push(...after.slice(next, to));
    if (from < before.length) {
      kept[from] = after[to];
    }
    next = to + 1;
  }
  return { inserted, kept };
}

const wordsIn = letters => letters.map(letter => letter.text).join("");

// What both have put at one place, one after another: theirs first, but all that stands in the old paragraph comes before the new ones.
function putTogether(own, other, { isMineFirst, isBegun }) {
  // The same words put in the same place by both are one edit that came twice (a lost answer, a change sent again).
  if (!own.length || wordsIn(own) === wordsIn(other)) {
    return other;
  }
  if (isMineFirst) {
    return [...own, ...other];
  }
  const [ownBorder, otherBorder] = [own, other].map(letters => letters.findIndex(letter => letter.text[0] === BORDER));
  if (!isBegun || otherBorder < 0) {
    return [...other, ...own];
  }
  const ownEnd = ownBorder < 0 ? own.length : ownBorder;
  return [...other.slice(0, otherBorder), ...own.slice(0, ownEnd), ...other.slice(otherBorder), ...own.slice(ownEnd)];
}

// Two people changed one text from the same start. Nothing anybody has written is lost: both insertions stay (theirs first), a letter goes
// when one of them took it away, a look is the one that was changed, mine when both changed it.
// mineFirstAt: places of the base where they have put a whole paragraph behind the words I was typing behind. places: filled with the place
// in the joined text of every letter of the base, or where it stood.
export function mergeLetters(base, mine, theirs, { mineFirstAt = new Set(), places = [] } = {}) {
  const own = changesOf(base, mine);
  const other = changesOf(base, theirs);
  const merged = [];
  // Whether something of the paragraph we are in is still there on their side. When they have joined it to the one before, the words of
  // that one come first.
  let isBegun = true;
  for (let i = 0; i <= base.length; i++) {
    if (i) {
      isBegun = !!other.kept[i - 1] || (isBegun && base[i - 1].text[0] !== BORDER);
    }
    for (const letter of putTogether(own.inserted[i], other.inserted[i], { isMineFirst: mineFirstAt.has(i), isBegun })) {
      merged.push(letter);
    }
    places.push(merged.length);
    if (i < base.length && own.kept[i] && other.kept[i]) {
      merged.push(own.kept[i].style === base[i].style ? other.kept[i] : own.kept[i]);
    }
  }
  return merged;
}

export function mergeTexts(base, mine, theirs) {
  if (mine === theirs || theirs === base) {
    return mine;
  }
  return mine === base ? theirs : textOfLetters(mergeLetters(lettersIn(base), lettersIn(mine), lettersIn(theirs)));
}

// Where a caret of the old text stands in the new one.
export function movedPlace(before, after, place) {
  const pairs = stayed(before, after);
  let at = 0;
  for (const [from, to] of pairs) {
    if (from < place) {
      at = to + 1;
    }
  }
  return Math.min(at, after.length);
}

// ---------------------------------------------------------------- proposals: words that are added or crossed out until somebody decides

// What was typed becomes a proposal: new letters are marked as added by this person, removed ones stay crossed out. Own added letters go
// at once.
export function proposed(before, after, who) {
  const { inserted, kept } = changesOf(before, after);
  const result = [];
  for (let i = 0; i <= before.length; i++) {
    result.push(...inserted[i].map(letter => ({ ...letter, style: styleOf({ ...marksOf(letter.style), added: who, removed: "" }) })));
    if (i === before.length) {
      break;
    }
    if (kept[i]) {
      result.push(kept[i]);
    } else {
      const marks = marksOf(before[i].style);
      if (!marks.added) {
        result.push({ ...before[i], style: styleOf({ ...marks, removed: marks.removed || who }) });
      }
    }
  }
  return result;
}

// isWanted(who) chooses whose proposals are decided now.
export function decided(letters, isAccepted, isWanted = () => true) {
  return letters.flatMap(letter => {
    const marks = marksOf(letter.style);
    const who = marks.added || marks.removed;
    if (!who || !isWanted(who, letter)) {
      return [letter];
    }
    const stays = marks.added ? isAccepted : !isAccepted;
    return stays ? [{ ...letter, style: styleOf({ ...marks, added: "", removed: "" }) }] : [];
  });
}

export const hasProposals = letters => letters.some(letter => /(^|,)[+-]=/.test(letter.style));
