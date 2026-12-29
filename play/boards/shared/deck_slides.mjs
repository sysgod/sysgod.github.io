// Slides of a deck: frames that lie in it (`frame` = the deck) in one or several rows (`deckRow`), in a row by `deckAt`.
// The places are counted from the order, so everybody sees the same and nothing overlaps.
import { carriedWith, shiftChanges } from "./layout.mjs";
import { applySet, byLayer, isPlaceless, joinChanges } from "./objects.mjs";

export const SLIDE = { width: 960, height: 540 };
export const DECK = { pad: 24, title: 92, gap: 36, rowGap: 56, name: 20, slides: 300 };

const number = (value, usual) => (Number.isFinite(value) ? value : usual);
export const isInDeck = (object, objects) => object.type === "frame" && !!object.frame && objects.get(object.frame)?.type === "deck";
export const isSlide = (object, deck) => object.type === "frame" && object.frame === deck.id;

// -> [[slide, …], …], rows without slides are not there.
export function slideRows(deck, objects) {
  const rows = new Map();
  for (const object of objects.values()) {
    if (isSlide(object, deck)) {
      const row = number(object.deckRow, 0);
      rows.set(row, [...(rows.get(row) || []), object]);
    }
  }
  return [...rows.keys()].sort((first, second) => first - second).map(row => rows.get(row).sort((first, second) =>
    number(first.deckAt, 1e6) - number(second.deckAt, 1e6) || first.x - second.x || (first.id < second.id ? -1 : 1)));
}

export const slidesOf = (deck, objects) => slideRows(deck, objects).flat();
export const shownSlides = (deck, objects) => slidesOf(deck, objects).filter(slide => !slide.hidden);

// Whose picture a thing belongs to: what lies on the slide, on lanes or a grid on it, and the lines between such things.
export function thingsOfSlide(slide, objects) {
  const isInside = object => {
    for (let holder = object, depth = 0; holder?.frame && depth < 5; holder = objects.get(holder.frame), depth++) {
      if (holder.frame === slide.id) {
        return true;
      }
    }
    return false;
  };
  const isOver = (x, y) => x >= slide.x && x <= slide.x + slide.width && y >= slide.y && y <= slide.y + slide.height;
  const holdsEnd = (line, end) => {
    const thing = line[`${end}Id`] && objects.get(line[`${end}Id`]);
    return thing ? isInside(thing) : isOver(line[`${end}X`], line[`${end}Y`]);
  };
  return [...objects.values()].filter(object => !isPlaceless(object) && object.type !== "comment" && !object.hidden
    && (isInside(object) || (object.type === "connector" && holdsEnd(object, "from") && holdsEnd(object, "to")))).sort(byLayer);
}

// ---------------------------------------------------------------- places

// Where every slide stands and how big the deck is: { rows: [{ y, height, slides: [{ slide, x, y }] }], width, height }.
export function placeSlides(deck, objects) {
  let y = deck.y + DECK.title;
  let width = SLIDE.width + DECK.pad * 2;
  const rows = slideRows(deck, objects).map(slides => {
    let x = deck.x + DECK.pad;
    const placed = slides.map(slide => {
      x += slide.width + DECK.gap;
      return { slide, x: x - slide.width - DECK.gap, y };
    });
    width = Math.max(width, x - DECK.gap + DECK.pad - deck.x);
    const height = Math.max(...slides.map(slide => slide.height));
    y += height + DECK.rowGap;
    return { y: y - height - DECK.rowGap, height, slides: placed };
  });
  return { rows, width: Math.round(width), height: Math.round((rows.length ? y - DECK.rowGap : y + SLIDE.height) + DECK.pad - deck.y) };
}

const differing = (object, wanted) => Object.fromEntries(Object.entries(wanted).filter(([field,
  value]) => (object[field] ?? null) !== value));

// The board after these changes.
export function boardAfter(changes, objects) {
  const next = new Map(objects);
  for (const { id, set } of changes) {
    const object = applySet(next.get(id) || { id }, set);
    if (object.deleted || !object.type) {
      next.delete(id);
    } else {
      next.set(id, object);
    }
  }
  return next;
}

// Changes that bring every slide to its place with all that lies on it, and the deck to its size. Asked twice, there is nothing to do.
export function settleDeck(deck, given) {
  const { rows, width, height } = placeSlides(deck, given);
  let objects = given;
  const changes = [];
  const take = more => {
    changes.push(...more);
    objects = boardAfter(more, objects);
  };
  for (const { slide, x, y } of rows.flatMap(row => row.slides)) {
    if (slide.x !== x || slide.y !== y) {
      const ids = carriedWith([slide.id], objects);
      thingsOfSlide(slide, objects).forEach(thing => ids.add(thing.id));
      take(shiftChanges(ids, x - slide.x, y - slide.y, objects));
    }
  }
  const size = differing(deck, { width, height });
  return joinChanges([...changes, ...(Object.keys(size).length ? [{ id: deck.id, set: size }] : [])]);
}

// The place in the order for a slide at this spot: { deckRow, deckAt }. moved: slides that are being put, they do not count as neighbours.
export function spotInDeck(deck, objects, [x, y], moved = new Set()) {
  const { rows } = placeSlides(deck, objects);
  if (!rows.length) {
    return { deckRow: 0, deckAt: 0 };
  }
  const last = rows[rows.length - 1];
  if (y > last.y + last.height) {
    return { deckRow: number(last.slides[0].slide.deckRow, 0) + 1, deckAt: 0 };
  }
  const row = rows.find(entry => y <= entry.y + entry.height + DECK.rowGap / 2) || last;
  const others = row.slides.filter(({ slide }) => !moved.has(slide.id));
  const after = others.filter(({ slide, x: left }) => x > left + slide.width / 2).at(-1)?.slide;
  return placeAfter(row.slides[0].slide, others.map(entry => entry.slide), after);
}

function placeAfter(anyone, slides, after) {
  const index = after ? slides.findIndex(slide => slide.id === after.id) : -1;
  const [before, behind] = [slides[index], slides[index + 1]].map(slide => slide && number(slide.deckAt, 0));
  const deckAt = before === undefined ? behind === undefined ? 0 : behind - 1 : behind === undefined ? before + 1 : (before + behind) / 2;
  return { deckRow: number(anyone.deckRow, 0), deckAt };
}

// after: a slide, { before: a slide }, "start", "end" or "row" (a new row under the last one).
export function orderAfter(deck, objects, after, moved = new Set()) {
  const rows = slideRows(deck, objects);
  const all = rows.map(row => row.filter(slide => !moved.has(slide.id)));
  const { before } = after;
  if (before) {
    const index = rows.findIndex(row => row.some(slide => slide.id === before.id));
    return placeAfter(before, all[index], all[index][all[index].findIndex(slide => slide.id === before.id) - 1]);
  }
  if (after === "row" || !rows.length) {
    return { deckRow: rows.length ? number(rows[rows.length - 1][0].deckRow, 0) + 1 : 0, deckAt: 0 };
  }
  if (after === "start") {
    return placeAfter(rows[0][0], all[0], null);
  }
  const index = after === "end" ? rows.length - 1 : rows.findIndex(row => row.some(slide => slide.id === after.id));
  const row = all[Math.max(0, index)];
  return placeAfter(rows[Math.max(0, index)][0], row, after === "end" ? row.at(-1) : after);
}

// ---------------------------------------------------------------- what an edit means for the decks

// A slide taken by its corner may lie far aside and still belong here: it leaves when almost nothing of it touches the deck.
function isStillOver(slide, deck) {
  const across = Math.min(slide.x + slide.width, deck.x + deck.width) - Math.max(slide.x, deck.x);
  const down = Math.min(slide.y + slide.height, deck.y + deck.height) - Math.max(slide.y, deck.y);
  return across > slide.width / 5 && down > slide.height / 5;
}

// A frame let go over a deck becomes its slide, a slide pulled out is a frame again, a deck in the trash takes its slides along.
// changes and the answer: [{ id, set }]; objects: the board before the edit. isHand: a frame moved by itself looks for a new place in the
// order; in what a page has sent this is decided already.
export function followDecks(changes, objects, { isHand = true } = {}) {
  const isDeck = object => object?.type === "deck";
  const isNew = changes.some(({ set }) => set.type === "deck");
  if (!isNew && ![...objects.values()].some(isDeck)) {
    return [];
  }
  const sets = new Map(joinChanges(changes).map(({ id, set }) => [id, set]));
  let next = boardAfter(changes, objects);
  const answer = [];
  const add = more => {
    answer.push(...more);
    next = boardAfter(more, next);
  };
  const affected = new Set();
  for (const [id, set] of sets) {
    const before = objects.get(id);
    if (isDeck(before) && set.deleted) {
      add([...carriedWith([id], objects)].filter(inside => inside !== id && !sets.get(inside)?.deleted)
        .map(inside => ({ id: inside, set: { deleted: true } })));
      continue;
    }
    // A slide goes with everything on it: the others close ranks and would lie on what is left.
    if (set.deleted && before?.type === "frame" && isDeck(next.get(before.frame))) {
      add([...objects.values()].filter(object => object.frame === id && !sets.get(object.id)?.frame && !sets.get(object.id)?.deleted)
        .map(object => ({ id: object.id, set: { deleted: true } })));
    }
    const after = next.get(id);
    if (isDeck(after)) {
      affected.add(id);
    }
    if ((after || before)?.type !== "frame") {
      continue;
    }
    [before?.frame, after?.frame].filter(holder => isDeck(next.get(holder))).forEach(holder => affected.add(holder));
    const isByHand = isHand && after && ("x" in set || "y" in set) && !(set.frame && "deckAt" in set) && !after.locked;
    if (!isByHand || sets.has(after.frame)) {
      continue;
    }
    const middle = [after.x + after.width / 2, after.y + after.height / 2];
    const over = [...next.values()].filter(object => isDeck(object) && !object.locked);
    const deck = over.find(object => middle[0] >= object.x && middle[1] >= object.y && middle[0] <= object.x + object.width
      && middle[1] <= object.y + object.height) || over.find(object => object.id === after.frame && isStillOver(after, object));
    if (deck) {
      const seen = new Map(next).set(id, before?.frame === deck.id ? before : { ...after, frame: null });
      add([{ id, set: { frame: deck.id, ...spotInDeck(deck, seen, middle, new Set([id])) } }]);
      affected.add(deck.id);
    } else if (after.frame) {
      add([{ id, set: { frame: null, deckRow: null, deckAt: null } }]);
    }
  }
  affected.forEach(id => next.has(id) && add(settleDeck(next.get(id), next)));
  return joinChanges(answer);
}
