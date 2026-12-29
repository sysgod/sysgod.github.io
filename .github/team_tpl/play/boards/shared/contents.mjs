// All words of a board together, whatever they stand in: search, replacing, counting, a table for Excel. The page and the service use it.
import { HEADING } from "./cluster.mjs";
import { isThing, isWidget, PALETTE, reactionsOf, TYPE_LABEL, votesOf } from "./objects.mjs";
import { textHeight } from "./draw.mjs";
import { widgetChange } from "./widgets.mjs";

const NAMES = ["text", "body", "notes", "alt"];
const ADDRESSES = ["code", "path", "url", "name", "soundWords"];
const CELL = /^cell\.[a-z0-9]{1,12}\.([a-z0-9]{1,12})$/;
const MOST_WORDS = 12;

// The fields people write in. A table keeps its words under the keys of columns, every other widget under "text".
export function writtenFields(object) {
  return Object.keys(object).filter(field => {
    const [, name] = field.match(CELL) || [];
    return typeof object[field] === "string" && object[field] !== ""
      && (NAMES.includes(field) || (name && (object.type === "table" || name === "text")));
  });
}

export function allWords(object) {
  return [...writtenFields(object), ...ADDRESSES.filter(field => object[field])].map(field => object[field]).join("\n");
}

export function findObjects(objects, query, { isExact = false } = {}) {
  const wanted = isExact ? query : query.trim().toLowerCase();
  return wanted ? [...objects].filter(object => (isExact ? allWords(object) : allWords(object).toLowerCase()).includes(wanted)) : [];
}

// "Монеты" -> "Алмазы": a word at the beginning of a sentence keeps its large letter.
function likeFirst(found, replacement) {
  const isLarge = found[0] !== found[0].toLowerCase();
  return isLarge ? replacement.slice(0, 1).toUpperCase() + replacement.slice(1) : replacement;
}

const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Changes for "this word to that word". Locked things and other people's comments stay as they are. count: how many places.
export function replaceWords(objects, find, replacement, { isExact = false } = {}) {
  const pattern = new RegExp(literal(find), isExact ? "g" : "gi");
  let count = 0;
  const changes = [];
  if (!find) {
    return { changes, count };
  }
  for (const object of objects) {
    if (object.locked || !isThing(object)) {
      continue;
    }
    const set = {};
    for (const field of writtenFields(object)) {
      const places = object[field].match(pattern)?.length || 0;
      if (places) {
        count += places;
        set[field] = object[field].replace(pattern, found => (isExact ? replacement : likeFirst(found, replacement)));
      }
    }
    if (Object.keys(set).length) {
      const height = object.type === "text" ? { height: textHeight({ ...object, ...set }) } : {};
      changes.push({ id: object.id, set: isWidget(object) ? widgetChange(object, set) : { ...set, ...height } });
    }
  }
  return { changes, count };
}

function counted(list) {
  const sums = new Map();
  list.filter(Boolean).forEach(name => sums.set(name, (sums.get(name) || 0) + 1));
  return [...sums].sort((first, second) => second[1] - first[1] || (first[0] < second[0] ? -1 : 1));
}

// Lists of [name, count], the largest first.
export function countBoard(objects) {
  const all = [...objects];
  const notes = all.filter(object => object.type === "sticky");
  const threads = all.filter(object => object.type === "comment");
  return {
    objects: all.length, types: counted(all.map(object => TYPE_LABEL[object.type] || object.type)),
    authors: counted(all.map(object => object.authorName)), colors: counted(notes.map(note => PALETTE[note.color || "yellow"]?.label
      || note.color)),
    tags: counted(all.flatMap(object => (object.tags || []).map(tag => tag.split("|")[0]))),
    votes: all.map(object => [object.text || object.name || TYPE_LABEL[object.type], votesOf(object)]).filter(entry => entry[1])
      .sort((first, second) => second[1] - first[1]).slice(0, MOST_WORDS),
    comments: { open: threads.filter(thread => !thread.resolved).length, closed: threads.filter(thread => thread.resolved).length },
    letters: all.reduce((sum, object) => sum + writtenFields(object).reduce((part, field) => part + object[field].length, 0), 0),
  };
}

export const NOTE_COLUMNS = ["Текст", "Рамка", "Метки", "Цвет", "Автор", "Голоса", "Реакции", "Трекер"];

// Stickies, texts and shapes as rows of a table, frame by frame, in reading order.
export function noteRows(list, objects) {
  return list.filter(object => ["sticky", "text", "shape"].includes(object.type) && object.text && object.name !== HEADING)
    .sort((first, second) => (first.frame || "").localeCompare(second.frame || "") || first.y - second.y || first.x - second.x)
    .map(note => [note.text, objects.get(note.frame)?.text || "", (note.tags || []).map(tag => tag.split("|")[0]).join(", "),
      note.color || "", note.authorName || "", votesOf(note) || "",
      reactionsOf(note).map(([emoji, people]) => `${emoji} ${people.length}`).join(" "), note.item || ""]);
}
