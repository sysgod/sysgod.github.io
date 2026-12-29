// A link of a prototype names a screen by its number. A leaf: the common copy of things (copies.mjs) asks here what a copy leads to.
const LINKS = ["goTo", "startScreen"];

// named: Map old number -> new number. What was copied along is led to, the rest stays as it was.
export function linksAfter(copy, named) {
  const set = Object.fromEntries(LINKS.filter(link => named.has(copy[link])).map(link => [link, named.get(copy[link])]));
  return copy.goItems ? { ...set, goItems: copy.goItems.map(goal => named.get(goal) || goal) } : set;
}
