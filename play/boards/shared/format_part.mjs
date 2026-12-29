// What belongs to one format: a document with what is put into it, a table with its rows, a deck with its slides, a scheme (frame) with
// everything on it. The page shows a scheme alone by it, the service closes the rest of a board from viewers by it.
import { blocksOf } from "./doc_blocks.mjs";

export const FORMAT_TYPES = { doc: "Документ", dataview: "Таблица данных", frame: "Схема", deck: "Слайды", prototype: "Прототип" };
export const isFormat = object => !!object && Object.hasOwn(FORMAT_TYPES, object.type);

// Fields that may bring a thing into a format or take it out of it.
const MEMBERSHIP = /^(deleted|frame|source|target|thread|fromId|toId|cell\..+\.ref)$/;
export const changesMembers = set => Object.keys(set).some(field => MEMBERSHIP.test(field));

// The ids of all things of the format. objects: Map of id -> object.
export function idsInside(format, objects) {
  const inside = new Set();
  const take = id => {
    const thing = objects.get(id);
    if (!thing || inside.has(id)) {
      return;
    }
    inside.add(id);
    if (thing.type === "doc") {
      blocksOf(thing).forEach(block => block.ref && take(block.ref));
    } else if (["dataview", "chart"].includes(thing.type) && thing.source) {
      take(thing.source);
    }
  };
  take(format?.id);
  // Slides stand on a deck, things on a slide, rows in a set, talk on a thing: every round finds the next step.
  for (let known = -1; known < inside.size;) {
    known = inside.size;
    for (const object of objects.values()) {
      const holder = object.type === "comment" ? object.target : object.type === "reply" ? object.thread
        : object.type === "record" ? object.source : object.frame;
      if (holder && inside.has(holder)) {
        take(object.id);
      }
    }
  }
  const holdsEnd = (line, end) => {
    const id = line[`${end}Id`];
    const [x, y] = [line[`${end}X`], line[`${end}Y`]];
    return id && objects.has(id) ? inside.has(id) : ["frame", "deck"].includes(format?.type) && x >= format.x && x <= format.x
      + format.width
      && y >= format.y && y <= format.y + format.height;
  };
  for (const line of objects.values()) {
    if (line.type === "connector" && holdsEnd(line, "from") && holdsEnd(line, "to")) {
      inside.add(line.id);
    }
  }
  return inside;
}
