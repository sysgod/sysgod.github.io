// Words of a comment as pieces: addresses that may be pressed, names of people who were called. Pure: the page makes nodes of it, and
// nothing typed by somebody ever becomes markup.
const ADDRESS = /https?:\/\/[^\s<>"'«»]+/gi;
const TAIL = /[).,;:!?\]}]+$/;

const quoted = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// people = [{ id, name }] who were called here. -> [{ text }, { text, href }, { text, person }]
export function piecesOf(text, people = []) {
  const found = [];
  for (const match of String(text).matchAll(ADDRESS)) {
    const href = match[0].replace(TAIL, "");
    if (URL.canParse(href)) {
      found.push({ from: match.index, to: match.index + href.length, href });
    }
  }
  const named = people.filter(person => person.name).sort((first, second) => second.name.length - first.name.length);
  if (named.length) {
    const pattern = new RegExp(`@(${named.map(person => quoted(person.name)).join("|")})(?![\\p{L}\\d_])`, "gu");
    for (const match of String(text).matchAll(pattern)) {
      if (!found.some(piece => match.index < piece.to && match.index + match[0].length > piece.from)) {
        found.push({ from: match.index, to: match.index + match[0].length, person: named.find(person => person.name === match[1]).id });
      }
    }
  }
  found.sort((first, second) => first.from - second.from);
  const pieces = [];
  let place = 0;
  for (const { from, to, ...more } of found) {
    if (from > place) {
      pieces.push({ text: text.slice(place, from) });
    }
    pieces.push({ text: text.slice(from, to), ...more });
    place = to;
  }
  if (place < text.length) {
    pieces.push({ text: text.slice(place) });
  }
  return pieces;
}

// Whose names still stand in the words: a name that was rubbed out calls nobody.
export const stillNamed = (text, people) => people.filter(person => piecesOf(text, [person]).some(piece => piece.person))
  .map(person => person.id);

// The word behind «@» or «:» right before the caret -> { sign, from, query } or null.
export function hintAt(text, caret) {
  const before = text.slice(Math.max(0, caret - 40), caret);
  const [, sign, query] = before.match(/(?:^|[\s(«"])([@:])([\p{L}\d_-]*(?: [\p{L}\d_-]*)?)$/u) || [];
  if (!sign || (sign === ":" && (/\s/.test(query) || !query))) {
    return null;
  }
  return { sign, query, from: caret - query.length - 1 };
}
