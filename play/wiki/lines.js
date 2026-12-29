// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Line work on two or three texts: difference, merge, line endings. Shared with the page, so no imports.

const STEP_LIMIT = 1500;

const split = text => text.match(/[^\n]*\n|[^\n]+$/g) || [];

// Changed ranges of two lists [{ from, to, start, end }]: old[from..to) became new[start..end).
export function changedRanges(oldLines, newLines) {
  let head = 0;
  while (head < oldLines.length && head < newLines.length && oldLines[head] === newLines[head]) {
    head++;
  }
  let tail = 0;
  while (tail < oldLines.length - head && tail < newLines.length - head
    && oldLines[oldLines.length - 1 - tail] === newLines[newLines.length - 1 - tail]) {
    tail++;
  }
  const oldPart = oldLines.slice(head, oldLines.length - tail);
  const newPart = newLines.slice(head, newLines.length - tail);
  const kept = oldPart.length && newPart.length ? commonPairs(oldPart, newPart) : [];
  const ranges = [];
  let oldAt = 0;
  let newAt = 0;
  for (const [oldIndex, newIndex] of [...kept, [oldPart.length, newPart.length]]) {
    if (oldIndex > oldAt || newIndex > newAt) {
      ranges.push({ from: head + oldAt, to: head + oldIndex, start: head + newAt, end: head + newIndex });
    }
    oldAt = oldIndex + 1;
    newAt = newIndex + 1;
  }
  return ranges;
}

// Myers: the pairs [old index, new index] of the lines both lists keep.
function commonPairs(oldPart, newPart) {
  const limit = Math.min(STEP_LIMIT, oldPart.length + newPart.length);
  const offset = limit + 1;
  const reach = new Int32Array(2 * limit + 3);
  const trace = [];
  for (let step = 0; step <= limit; step++) {
    trace.push(reach.slice(offset - step - 1, offset + step + 2));
    for (let diagonal = -step; diagonal <= step; diagonal += 2) {
      const goesDown = diagonal === -step || (diagonal !== step && reach[offset + diagonal - 1] < reach[offset + diagonal + 1]);
      let oldAt = goesDown ? reach[offset + diagonal + 1] : reach[offset + diagonal - 1] + 1;
      let newAt = oldAt - diagonal;
      while (oldAt < oldPart.length && newAt < newPart.length && oldPart[oldAt] === newPart[newAt]) {
        oldAt++;
        newAt++;
      }
      reach[offset + diagonal] = oldAt;
      if (oldAt >= oldPart.length && newAt >= newPart.length) {
        return walkBack(trace, step, oldPart.length, newPart.length);
      }
    }
  }
  return [];   // too different to compare line by line: the whole part counts as replaced
}

function walkBack(trace, lastStep, oldLength, newLength) {
  const pairs = [];
  let oldAt = oldLength;
  let newAt = newLength;
  for (let step = lastStep; step >= 0; step--) {
    const reachAt = diagonal => trace[step][diagonal + step + 1];
    const diagonal = oldAt - newAt;
    const goesDown = diagonal === -step || (diagonal !== step && reachAt(diagonal - 1) < reachAt(diagonal + 1));
    const previous = goesDown ? diagonal + 1 : diagonal - 1;
    const previousOld = reachAt(previous);
    const previousNew = previousOld - previous;
    while (oldAt > previousOld && newAt > previousNew) {
      oldAt--;
      newAt--;
      pairs.push([oldAt, newAt]);
    }
    oldAt = previousOld;
    newAt = previousNew;
  }
  return pairs.reverse();
}

// [{ kind: "same" | "old" | "new", text, oldLine, newLine }]
export function diffLines(oldText, newText) {
  const oldLines = split(oldText);
  const newLines = split(newText);
  const result = [];
  let oldAt = 0;
  let newAt = 0;
  const pushSame = until => {
    while (oldAt < until) {
      result.push({ kind: "same", text: oldLines[oldAt], oldLine: ++oldAt, newLine: ++newAt });
    }
  };
  for (const range of changedRanges(oldLines, newLines)) {
    pushSame(range.from);
    while (oldAt < range.to) {
      result.push({ kind: "old", text: oldLines[oldAt], oldLine: ++oldAt });
    }
    while (newAt < range.end) {
      result.push({ kind: "new", text: newLines[newAt], newLine: ++newAt });
    }
  }
  pushSame(oldLines.length);
  return result;
}

export function countChanges(oldText, newText) {
  const ranges = changedRanges(split(oldText), split(newText));
  return {
    added: ranges.reduce((sum, range) => sum + range.end - range.start, 0),
    removed: ranges.reduce((sum, range) => sum + range.to - range.from, 0),
  };
}

// The usual patch text: changed lines with a few lines around them.
export function patchText(lines, around = 3) {
  const isShown = lines.map(() => false);
  lines.forEach((line, index) => {
    if (line.kind !== "same") {
      isShown.fill(true, Math.max(0, index - around), Math.min(lines.length, index + around + 1));
    }
  });
  const sign = { same: " ", old: "-", new: "+" };
  const output = [];
  lines.forEach((line, index) => {
    if (isShown[index]) {
      if (!isShown[index - 1]) {
        output.push(`@@ строка ${line.newLine || line.oldLine} @@`);
      }
      output.push(sign[line.kind] + line.text.replace(/\r?\n$/, ""));
    }
  });
  return output.join("\n");
}

function overlaps(mine, theirs) {
  if (mine.from === mine.to || theirs.from === theirs.to) {
    const point = mine.from === mine.to ? mine : theirs;
    const other = point === mine ? theirs : mine;
    return other.from === other.to ? point.from === other.from : point.from > other.from && point.from < other.to;
  }
  return mine.from < theirs.to && theirs.from < mine.to;
}

// Three-way merge by lines. { text, conflicts: [{ line, base, yours, theirs }] }; text is null when there are conflicts.
export function mergeTexts(baseText, yourText, theirText) {
  const base = split(baseText);
  const yours = split(yourText);
  const theirs = split(theirText);
  const theirRanges = changedRanges(base, theirs);
  const newTextOf = (lines, range) => lines.slice(range.start, range.end).join("");
  const conflicts = [];
  const taken = theirRanges.map(range => ({ from: range.from, to: range.to, text: newTextOf(theirs, range) }));
  for (const mine of changedRanges(base, yours)) {
    const mineNew = newTextOf(yours, mine);
    const crossed = theirRanges.filter(range => overlaps(mine, range));
    const isRepeated = crossed.length === 1 && crossed[0].from === mine.from && crossed[0].to === mine.to
      && newTextOf(theirs, crossed[0]) === mineNew;
    if (isRepeated) {
      continue;
    }
    if (!crossed.length) {
      taken.push({ from: mine.from, to: mine.to, text: mineNew });
      continue;
    }
    const from = Math.min(mine.from, crossed[0].from);
    const to = Math.max(mine.to, crossed[crossed.length - 1].to);
    conflicts.push({ line: from + 1, base: base.slice(from, to).join(""), yours: mineNew,
      theirs: crossed.map(range => newTextOf(theirs, range)).join("") });
  }
  if (conflicts.length) {
    return { text: null, conflicts };
  }
  taken.sort((first, second) => first.from - second.from || first.to - second.to);
  let result = "";
  let at = 0;
  for (const range of taken) {
    result += base.slice(at, range.from).join("") + range.text;
    at = range.to;
  }
  return { text: result + base.slice(at).join(""), conflicts: [] };
}

// A browser field turns every line ending into \n, and the block editor sends a mix: \n in the typed blocks, \r\n in the untouched ones.
// Kept and rewritten lines get their own ending back, new lines get the usual one of the file.
export function keepEndings(originalText, editedText) {
  if (!originalText.includes("\r\n")) {
    return originalText.includes("\n") ? editedText.replace(/\r\n/g, "\n") : editedText;
  }
  const original = split(originalText);
  const windowsCount = original.filter(line => line.endsWith("\r\n")).length;
  const usualEnding = windowsCount * 2 >= original.length ? "\r\n" : "\n";
  const unix = original.map(line => line.replace(/\r\n$/, "\n"));
  const edited = split(editedText.replace(/\r\n/g, "\n"));
  const result = edited.map(line => line.replace(/\n$/, usualEnding));
  let oldAt = 0;
  let newAt = 0;
  for (const range of [...changedRanges(unix, edited), { from: unix.length, to: unix.length, start: edited.length, end: edited.length }]) {
    while (oldAt < range.from) {
      result[newAt++] = original[oldAt++];
    }
    for (let index = range.from; index < Math.min(range.to, range.from + range.end - range.start); index++) {
      const at = range.start + index - range.from;
      result[at] = edited[at].replace(/\n$/, original[index].match(/\r?\n$/)?.[0] || usualEnding);
    }
    oldAt = range.to;
    newAt = range.end;
  }
  return result.join("");
}
