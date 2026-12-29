// New decks and slides as changes for the board: an empty deck, ready slides, frames that become slides, slides read from a file.
import { textHeight } from "./draw.mjs";
import { DECK, orderAfter, placeSlides, SLIDE, slidesOf, spotInDeck } from "./deck_slides.mjs";
import { makeSlide } from "./deck_layouts.mjs";
import { changeFor, createObject, topLayer } from "./objects.mjs";
import { tableFromRows } from "./widget_table.mjs";
import { widgetChange } from "./widgets.mjs";

export const MOST_THINGS = 200;

export function makeDeck({ title = "", ...place }) {
  return createObject("deck", { x: Math.round(place.x || 0), y: Math.round(place.y || 0), text: title, z: place.z ?? 1 });
}

// after: a slide, "start", "end" or "row". The place itself is counted by settleDeck, here it is only near.
export function slideChanges(deck, objects, layout, { after = "end", ...given } = {}) {
  if (slidesOf(deck, objects).length >= DECK.slides) {
    throw new Error(`В колоде уже ${DECK.slides} слайдов, больше не помещается`);
  }
  const { width, height } = slidesOf(deck, objects)[0] || SLIDE;
  const [frame, ...things] = makeSlide(layout, { ...given, x: deck.x + DECK.pad, y: deck.y + DECK.title,
    z: topLayer(objects.values()) + 1 });
  Object.assign(frame, orderAfter(deck, objects, after), { frame: deck.id, width: Math.max(width, SLIDE.width), height: Math.max(height,
    SLIDE.height) });
  return { slide: frame, changes: [frame, ...things].map(changeFor) };
}

// Frames of the board become slides, one after another.
export function takeFrames(deck, objects, frames, after = "end") {
  const changes = [];
  let next = new Map(objects);
  let place = after;
  for (const frame of frames) {
    const set = { frame: deck.id, ...orderAfter(deck, next, place, new Set([frame.id])) };
    changes.push({ id: frame.id, set });
    next = new Map(next).set(frame.id, { ...next.get(frame.id), ...set });
    place = next.get(frame.id);
  }
  return changes;
}

export function moveSlides(deck, objects, ids, after) {
  return takeFrames(deck, objects, ids.map(id => objects.get(id)), after);
}

// The slide leaves the deck and lies on the board under it, a frame like all others.
export function takeOutSlide(deck, slide, objects) {
  const { height } = placeSlides(deck, objects);
  return { set: { frame: null, deckRow: null, deckAt: null }, x: slide.x, y: deck.y + height + 80 };
}

export { spotInDeck };

export function objectOf(thing, files) {
  const { kind, x, y, width, height, isTitle: _title, valign, rows, file, path: _path, type: _type, isFlipped, hasArrow, ...more } = thing;
  if (kind === "text") {
    const object = createObject("text", { ...more, x, y, width });
    const high = textHeight(object);
    const room = height - high;
    return { ...object, height: high, y: Math.round(y + (room > 0 ? { middle: room / 2, bottom: room }[valign] || 0 : 0)) };
  }
  if (kind === "picture") {
    return files.has(file) ? createObject("picture", { file: files.get(file), x, y, width: Math.max(8, width), height: Math.max(8, height),
      ...(more.angle ? { angle: more.angle } : {}) }) : null;
  }
  if (kind === "table") {
    const empty = createObject("table", { x, y });
    return { ...empty, ...widgetChange(empty, tableFromRows(rows)) };
  }
  if (kind === "line") {
    return createObject("connector", { style: "straight", fromX: x, fromY: isFlipped ? y + height : y, toX: x + width,
      toY: isFlipped ? y : y + height, toEnd: hasArrow ? "arrow" : "none", ...(more.color ? { color: more.color } : {}) });
  }
  return createObject("shape", { ...more, x, y, width: Math.max(8, width), height: Math.max(8, height) });
}

// slides = what readPptx or readPdf gave; files: Map file of a picture -> its number on the board. -> objects of the board.
export function deckFromFile({ slides, width, height }, { title, files, x = 0, y = 0, z = 1 }) {
  const deck = makeDeck({ x, y, title, z });
  const objects = [deck];
  slides.forEach((slide, index) => {
    const frame = createObject("frame", { width: slide.width || width, height: slide.height || height, x: x + DECK.pad, y: y + DECK.title,
      text: slide.title || "", frame: deck.id, deckRow: 0, deckAt: index, z: z + 1, ...(slide.notes ? { notes: slide.notes.slice(0, 5000) }
        : {}), ...(slide.isHidden ? { hidden: true } : {}), ...(slide.color ? { color: slide.color } : {}) });
    const things = slide.things.slice(0, MOST_THINGS).map(thing => objectOf(thing, files)).filter(Boolean);
    objects.push(frame, ...things.map((thing, place) => ({ ...thing, z: z + 2 + place, ...(thing.type === "connector" ? {
      fromX: Math.round(thing.fromX + frame.x), toX: Math.round(thing.toX + frame.x), fromY: Math.round(thing.fromY + frame.y),
      toY: Math.round(thing.toY + frame.y) } : { x: Math.round(thing.x + frame.x), y: Math.round(thing.y + frame.y),
        frame: frame.id }) })));
  });
  // Everything stands on its place at once: lines without things on their ends would not find their slide otherwise.
  const known = new Map(objects.map(object => [object.id, object]));
  const { rows, width: wide, height: high } = placeSlides(deck, known);
  Object.assign(deck, { width: wide, height: high });
  let shift = 0;
  for (const object of objects.slice(1)) {
    if (object.type === "frame") {
      shift = rows[0].slides.find(place => place.slide.id === object.id).x - object.x;
      object.x += shift;
    } else if (object.type === "connector") {
      Object.assign(object, { fromX: object.fromX + shift, toX: object.toX + shift });
    } else {
      object.x += shift;
    }
  }
  return objects;
}
