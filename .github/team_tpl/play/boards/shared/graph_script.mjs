// The text of a scheme lies in its object (`script`). An edit carries the text it started from (`scriptBase`), and the service puts the
// edits of two people together row by row, so nobody's row is lost.
let count = 0;

export const scriptOf = object => String(object?.script ?? "");
export const scriptGone = { script: null, scriptKind: null };

// The number makes every base another value, so the page never drops it as a field that has not changed.
export function scriptSet(before, after) {
  count += 1;
  return { script: after, scriptBase: `${Date.now().toString(36)}${count}|${before}` };
}

export const baseOf = field => String(field ?? "").slice(String(field ?? "").indexOf("|") + 1);

// For every row of the base: is it kept, and what was put before it. The last entry is what stands after everything.
function editsOf(base, next) {
  let first = 0;
  while (first < base.length && first < next.length && base[first] === next[first]) {
    first += 1;
  }
  let [baseEnd, nextEnd] = [base.length, next.length];
  while (baseEnd > first && nextEnd > first && base[baseEnd - 1] === next[nextEnd - 1]) {
    baseEnd -= 1;
    nextEnd -= 1;
  }
  const [rows, columns] = [baseEnd - first, nextEnd - first];
  const kept = base.map((_, index) => index < first || index >= baseEnd);
  const inserted = Array.from({ length: base.length + 1 }, () => []);
  if (rows * columns > 4000000) {
    inserted[first].push(...next.slice(first, nextEnd));
    return { kept, inserted };
  }
  const lengths = Array.from({ length: rows + 1 }, () => new Uint32Array(columns + 1));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      lengths[i][j] = base[first + i] === next[first + j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  let [row, column] = [0, 0];
  while (row < rows || column < columns) {
    if (row < rows && column < columns && base[first + row] === next[first + column]) {
      kept[first + row] = true;
      row += 1;
      column += 1;
    } else if (column < columns && (row === rows || lengths[row][column + 1] >= lengths[row + 1][column])) {
      inserted[first + row].push(next[first + column]);
      column += 1;
    } else {
      row += 1;
    }
  }
  return { kept, inserted };
}

export function mergeRows(base, mine, theirs) {
  if (mine === theirs || theirs === base) {
    return mine;
  }
  if (mine === base) {
    return theirs;
  }
  const rows = base.split("\n");
  const [own, other] = [editsOf(rows, mine.split("\n")), editsOf(rows, theirs.split("\n"))];
  const merged = [];
  for (let index = 0; index <= rows.length; index++) {
    const [first, second] = [other.inserted[index], own.inserted[index]];
    merged.push(...first, ...(first.join("\n") === second.join("\n") ? [] : second));
    if (index < rows.length && own.kept[index] && other.kept[index]) {
      merged.push(rows[index]);
    }
  }
  return merged.join("\n");
}
