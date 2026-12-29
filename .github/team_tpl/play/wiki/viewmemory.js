// What a reader chose on a table and what stays on this computer: closed groups, the month of a calendar, own filters and order (spec
// WK-03). The chosen view, the search and the place of the scroll live only until the page is closed.
const KEPT = "wiki-table:";
const MOST_KEPT = 200;
const memories = new Map();

function readKept(key) {
  try {
    return JSON.parse(localStorage.getItem(KEPT + key)) || {};
  } catch {
    return {};      // a private window keeps nothing
  }
}

export function memoryOf(key) {
  if (!memories.has(key)) {
    const kept = readKept(key);
    memories.set(key, { view: "", search: "", isSearching: false, places: new Map(), closed: new Set(kept.closed),
      closedTrees: new Set(kept.trees),
      day: kept.day, mine: kept.mine || {}, local: kept.local || {} });
  }
  return memories.get(key);
}

export function keepMemory(key) {
  const { closed, closedTrees, day, mine, local } = memoryOf(key);
  const kept = { closed: [...closed], trees: [...closedTrees], day, mine, local, time: Date.now() };
  const isEmpty = !kept.closed.length && !kept.trees.length && !day && !Object.keys(mine).length && !Object.keys(local).length;
  try {
    if (isEmpty) {
      localStorage.removeItem(KEPT + key);
      return;
    }
    localStorage.setItem(KEPT + key, JSON.stringify(kept));
    const names = Object.keys(localStorage).filter(name => name.startsWith(KEPT));
    if (names.length > MOST_KEPT) {
      const timeOf = name => JSON.parse(localStorage.getItem(name))?.time || 0;
      names.sort((first, second) => timeOf(first) - timeOf(second)).slice(0,
        names.length - MOST_KEPT).forEach(name => localStorage.removeItem(name));
    }
  } catch {
    // a full or closed store: the choice lives until the page is closed
  }
}
