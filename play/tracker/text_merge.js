// Two people write one text at the same time (block W). What each of them changed since the common base is laid over the other; where both wrote in
// the same place, both words stay. The same file lies on the page (teamsite/play/tracker/text_merge.js): work_gate.mjs compares the two.
const MOST_LINES = 1500;

function commonEdges(first, second) {
  const most = Math.min(first.length, second.length);
  let start = 0;
  while (start < most && first[start] === second[start]) {
    start += 1;
  }
  let end = 0;
  while (end < most - start && first[first.length - 1 - end] === second[second.length - 1 - end]) {
    end += 1;
  }
  return { start, end };
}

// Pairs of equal lines, the longest chain of them.
function equalLines(first, second) {
  const lengths = Array.from({ length: first.length + 1 }, () => new Uint16Array(second.length + 1));
  for (let i = first.length - 1; i >= 0; i--) {
    for (let j = second.length - 1; j >= 0; j--) {
      lengths[i][j] = first[i] === second[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const pairs = [];
  for (let i = 0, j = 0; i < first.length && j < second.length;) {
    if (first[i] === second[j]) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

// What turns `base` into `text`: [{start, end, text}] in letters of the base, one after another.
export function changesOf(base, text) {
  if (base === text) {
    return [];
  }
  const outer = commonEdges(base, text);
  const from = base.lastIndexOf("\n", outer.start - 1) + 1;
  const baseEnd = base.length - outer.end;
  const textEnd = text.length - outer.end;
  const [oldLines, newLines] = [base.slice(from, baseEnd).split(/(?<=\n)/), text.slice(from, textEnd).split(/(?<=\n)/)];
  const isBig = oldLines.length > MOST_LINES || newLines.length > MOST_LINES;
  const pairs = [...isBig ? [] : equalLines(oldLines, newLines), [oldLines.length, newLines.length]];
  const changes = [];
  let [oldLine, newLine, place] = [0, 0, from];
  for (const [nextOld, nextNew] of pairs) {
    const before = oldLines.slice(oldLine, nextOld).join("");
    const after = newLines.slice(newLine, nextNew).join("");
    if (before !== after) {
      const edges = commonEdges(before, after);
      changes.push({ start: place + edges.start, end: place + before.length - edges.end, text: after.slice(edges.start, after.length - edges.end) });
    }
    place += before.length + (oldLines[nextOld] || "").length;
    [oldLine, newLine] = [nextOld + 1, nextNew + 1];
  }
  return changes;
}

const isTouching = (change, other) => change.start <= other.end && other.start <= change.end
  && !(change.end === other.start && change.start < change.end && other.start < other.end)
  && !(other.end === change.start && change.start < change.end && other.start < other.end);

export function mergeTexts(base, mine, theirs) {
  if (mine === base || mine === theirs) {
    return theirs;
  }
  if (theirs === base) {
    return mine;
  }
  const waiting = [...changesOf(base, theirs).map(change => ({ ...change, isMine: false })), ...changesOf(base, mine).map(change => ({ ...change, isMine: true }))]
    .sort((first, second) => first.start - second.start || first.end - second.end || Number(first.isMine) - Number(second.isMine));
  const joined = [];
  for (const change of waiting) {
    const last = joined[joined.length - 1];
    if (last && isTouching(last, change) && last.isMine !== change.isMine) {
      // Both wrote here: one word written by both stays once, otherwise both stay.
      last.text = last.text === change.text ? last.text : last.text + change.text;
      last.end = Math.max(last.end, change.end);
    } else {
      joined.push({ ...change });
    }
  }
  let result = "";
  let place = 0;
  for (const change of joined) {
    result += base.slice(place, Math.max(place, change.start)) + change.text;
    place = Math.max(place, change.end);
  }
  return result + base.slice(place);
}

// Where a cursor stands after somebody else changed the text around it.
export function movedCursor(before, after, cursor) {
  let place = cursor;
  for (const change of changesOf(before, after)) {
    if (change.end <= cursor && !(change.start === change.end && change.start === cursor)) {
      place += change.text.length - (change.end - change.start);
    } else if (change.start < cursor) {
      place += Math.min(change.text.length, cursor - change.start) - (cursor - change.start);
    }
  }
  return place;
}
