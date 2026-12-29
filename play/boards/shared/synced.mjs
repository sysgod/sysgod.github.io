// A synced copy: a window onto a thing of another board. It holds only where the original is; what is seen in it is read again and again
// with the rights of whoever looks, so an edit of the original is seen everywhere and nobody sees more than the original lets them.
import { copiesOf } from "./copies.mjs";
import { boundsOf } from "./geometry.mjs";
import { carriedWith } from "./layout.mjs";
import { changeFor, createObject, isSolid, isThing, shortText, TYPE_LABEL } from "./objects.mjs";

export const MOST_SYNCED = 40;
const [LARGEST, SMALLEST] = [4000, 80];

export const mayBeSynced = object => isThing(object) && isSolid(object) && object.type !== "comment";
export const nameOfSynced = object => (shortText(object, 80) || TYPE_LABEL[object.type] || "").replace(/\s+/g, " ");

// The original with everything that lies in it and the lines between; a list, the original first.
export function originalWith(object, objects) {
  const ids = carriedWith([object.id], objects);
  const isInside = other => ids.has(other.id) || (other.type === "connector" && ids.has(other.fromId) && ids.has(other.toId));
  return [object, ...[...objects.values()].filter(other => other.id !== object.id && isInside(other) && isThing(other)
    && other.type !== "comment")];
}

export function newSynced(board, object) {
  const { width, height } = boundsOf(object);
  const scale = Math.min(1, LARGEST / Math.max(width, height));
  // A copy of a copy looks at the same original.
  const from = object.type === "synced" ? { fromBoard: object.fromBoard, fromObject: object.fromObject } : { fromBoard: board,
    fromObject: object.id };
  return createObject("synced", { ...from, text: nameOfSynced(object).slice(0, 200), width: Math.max(SMALLEST, Math.round(width * scale)),
    height: Math.max(SMALLEST, Math.round(height * scale)) });
}

// Plain things instead of the copy, at the same place: from now on they live by themselves. originals: the list of originalWith.
export function freeChanges(synced, originals, objects) {
  const { x, y } = boundsOf(originals[0]);
  const copies = copiesOf(originals, { x: synced.x - x, y: synced.y - y }, objects);
  return { ids: copies.map(({ id }) => id), changes: [...copies.map(changeFor), { id: synced.id, set: { deleted: true } }] };
}
