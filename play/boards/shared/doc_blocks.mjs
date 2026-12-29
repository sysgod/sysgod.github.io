// A document is a list of blocks. Every block is its own cells of the object: cell.b….text, .kind, .order, so two people who write in two
// paragraphs never meet, and in one paragraph their words are joined (doc_marks.mjs mergeTexts). Old documents hold one Markdown text in
// `body`; they are read the same way and turned into blocks by the first edit.
import { byPlace, cellField, cellsOf, newKey, withoutKeys } from "./cells.mjs";
import { blocksFromMarkdown } from "./doc_markdown.mjs";
import { plainOf } from "./doc_marks.mjs";
import { chained, unchained, wordsSet } from "./doc_sync.mjs";

export const BLOCK_KINDS = {
  p: "Текст", h1: "Заголовок 1", h2: "Заголовок 2", h3: "Заголовок 3", bullet: "Список", number: "Список с номерами",
    check: "Дела с галочкой",
  quote: "Цитата", callout: "Выноска", code: "Код", line: "Черта", embed: "Вещь с доски",
};
export const LIST_KINDS = ["bullet", "number", "check"];
export const SILENT_KINDS = ["line", "embed"];
// Things that cannot lie in a document: they hold others or have no place of their own.
export const NOT_IN_DOC = ["doc", "deck", "prototype", "screen", "part", "frame", "lanes", "connector", "comment", "reply"];
export const DOC_LETTERS = 80000;
export const DOC_LETTERS_NEAR = 72000;
export const DOC_BLOCKS = 3000;
const LAST_LEVEL = 5;
const SMALLEST_STEP = 0.002;
const ROOMY_STEP = 0.02;
const FIELDS = ["text", "kind", "order", "level", "done", "icon", "ref", "wide", "high", "plus"];

const known = new WeakMap();
const keyAt = index => `b${String(index + 1).padStart(4, "0")}`;

// [{ key, kind, text, order, level, done, icon, ref, wide, high, plus }] from the top down.
export function blocksOf(object) {
  let blocks = known.get(object);
  if (!blocks) {
    const cells = [...cellsOf(object)].filter(([key]) => key[0] === "b");
    blocks = cells.length || !object.body ? cells.map(([key, cell]) => ({ key, ...cell, text: String(cell.text ?? ""),
      kind: Object.hasOwn(BLOCK_KINDS, cell.kind) ? cell.kind : "p", level: Math.min(LAST_LEVEL, Number(cell.level) || 0) })).sort(byPlace)
      : blocksFromMarkdown(object.body).map((block, index) => ({ level: 0, ...block, key: keyAt(index), order: index }));
    known.set(object, blocks);
  }
  return blocks;
}

export const isOldDoc = object => !!object.body && ![...cellsOf(object).keys()].some(key => key[0] === "b");

export function blockSet({ key, ...block }) {
  return Object.fromEntries(FIELDS.filter(name => block[name] !== undefined && block[name] !== "" || name === "text")
    .filter(name => !(name === "kind" && block.kind === "p") && !(name === "level" && !block.level))
    .map(name => [cellField(key, name), block[name] ?? ""]));
}

// Everybody turns an old text into the same blocks with the same keys, so two people doing it at once do it once.
export function upgraded(object) {
  return isOldDoc(object) ? { ...Object.assign({}, ...blocksOf(object).map(block => ({ ...blockSet(block),
    ...wordsSet(block.key, block.text, block.text) }))), body: null } : {};
}

// Places for `count` blocks behind the block number `index` (-1: at the top): { orders, set }, set = blocks around them that move aside.
// The service keeps three digits of a place, so ten lines typed one after another between two paragraphs used up all the room and stood
// mixed with the paragraph below. When it gets tight, as few neighbours as possible are spread anew; the others stay where they are, so
// what somebody else puts there at the same moment still finds its place.
export function roomAfter(all, index, count) {
  const placeOf = position => all[position]?.order;
  let from = index;
  let to = index + 1;
  const stepBetween = () => {
    const [low, high] = [placeOf(from), placeOf(to)];
    return low === undefined || high === undefined ? 1 : (high - low) / (to - from - 1 + count + 1);
  };
  for (let isUp = true; stepBetween() < (to - from === 1 ? SMALLEST_STEP : ROOMY_STEP); isUp = !isUp) {
    isUp ? to += 1 : from -= 1;
  }
  const step = stepBetween();
  const low = placeOf(from) ?? (placeOf(to) === undefined ? -1 : placeOf(to) - (to - from - 1 + count + 1) * step);
  const orderAt = position => Math.round((low + position * step) * 1000) / 1000;
  const orders = Array.from({ length: count }, (_, place) => orderAt(index - from + 1 + place));
  const set = {};
  for (let position = from + 1; position < to; position++) {
    set[cellField(all[position].key, "order")] = orderAt(position - from + (position > index ? count : 0));
  }
  return { orders, set };
}

// blocks: [{ kind, text, ... }] without keys; they come after this one, afterKey null: at the top, "end": at the end.
// Returns the fields and the keys.
export function insertBlocks(object, blocks, afterKey = null) {
  const all = blocksOf(object);
  const index = afterKey === null ? -1 : afterKey === "end" ? all.length - 1 : all.findIndex(block => block.key === afterKey);
  const keys = [].concat(newKey("b", Math.max(1, blocks.length)));
  const { orders, set } = roomAfter(all, index, blocks.length);
  blocks.forEach((block, place) => Object.assign(set, blockSet({ ...block, key: keys[place], order: orders[place] })));
  const made = keys.slice(0, blocks.length);
  return { set: { ...set, ...(index < 0 ? {} : chained(object, made, all[index].key)) }, keys: made };
}

export const removeBlocks = (object, keys) => withoutKeys(object, keys);

// The places alone, for blocks that already belong behind afterKey.
export function placesAfter(object, keys, afterKey) {
  const moved = new Set(keys);
  const rest = blocksOf(object).filter(block => !moved.has(block.key));
  const list = blocksOf(object).filter(block => moved.has(block.key));
  const { orders, set } = roomAfter(rest, afterKey === null ? -1 : rest.findIndex(block => block.key === afterKey), list.length);
  list.forEach((block, place) => {
    set[cellField(block.key, "order")] = orders[place];
  });
  return set;
}

// Moves blocks that stand together so that they come right after afterKey (null: to the top).
export function moveBlocks(object, keys, afterKey) {
  const set = placesAfter(object, keys, afterKey);
  const list = blocksOf(object).filter(block => keys.includes(block.key));
  // It stands behind another one now, so the chain (doc_sync.mjs) goes on without it.
  return { ...set, ...unchained(object, keys), ...Object.fromEntries(list.filter(block => block.cut)
    .map(block => [cellField(block.key, "cut"), null])) };
}

export const docFromMarkdown = text => insertBlocks({}, blocksFromMarkdown(text)).set;

// All blocks of the old document go, the new text takes their place.
export function replaceDoc(object, blocks) {
  return { ...removeBlocks(object, blocksOf(object).map(block => block.key)), ...(object.body === undefined ? {} : { body: null }),
    ...insertBlocks({}, blocks).set };
}

// A new version of the whole text: blocks that stay the same keep their keys, so what people have said about them and what somebody types
// in
// them right now is not lost.
export function rewriteDoc(object, blocks) {
  const old = blocksOf(object);
  const signOf = block => `${block.kind}|${block.level || 0}|${plainOf(block.text)}`;
  const places = new Map();
  old.forEach((block, index) => places.set(signOf(block), [...(places.get(signOf(block)) || []), index]));
  const taken = new Set();
  let last = -1;
  const keys = blocks.map(block => {
    const place = (places.get(signOf(block)) || []).find(index => index > last);
    if (place === undefined) {
      return "";
    }
    taken.add(place);
    last = place;
    return old[place].key;
  });
  // Between two blocks that stayed, a changed one takes the place of the old one of the same kind.
  let from = 0;
  blocks.forEach((block, index) => {
    if (keys[index]) {
      from = old.findIndex(entry => entry.key === keys[index]) + 1;
      return;
    }
    const next = keys.slice(index + 1).find(Boolean);
    const until = next ? old.findIndex(entry => entry.key === next) : old.length;
    const place = old.findIndex((entry, at) => at >= from && at < until && !taken.has(at) && entry.kind === block.kind);
    if (place >= 0) {
      taken.add(place);
      keys[index] = old[place].key;
      from = place + 1;
    }
  });
  const set = { ...upgraded(object), ...removeBlocks(object, old.filter((_, index) => !taken.has(index)).map(block => block.key)) };
  const fresh = [].concat(newKey("b", Math.max(1, blocks.length)));
  blocks.forEach((block, index) => {
    const before = keys[index] && old.find(entry => entry.key === keys[index]);
    const key = keys[index] || fresh[index];
    Object.assign(set, blockSet({ ...block, key, order: index }));
    if (before) {
      const wanted = plainOf(before.text) === plainOf(block.text) ? before.text : block.text;
      Object.assign(set, wordsSet(key, before.text, wanted), { [cellField(key, "level")]: block.level || null,
        [cellField(key, "done")]: block.done || null });
    }
  });
  return set;
}

export const lettersOfDoc = object => blocksOf(object).reduce((sum, block) => sum + plainOf(block.text).length, 0);

// Numbers of a list with numbers: every level counts by itself, another block between them starts anew.
export function numbersOf(blocks) {
  const numbers = new Map();
  const counts = [];
  for (const { key, kind, level } of blocks) {
    if (kind === "number") {
      counts.length = level + 1;
      counts[level] = (counts[level] || 0) + 1;
      numbers.set(key, counts[level]);
    } else if (!LIST_KINDS.includes(kind) || level === 0) {
      counts.length = 0;
    }
  }
  return numbers;
}
