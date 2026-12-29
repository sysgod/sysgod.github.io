// The notes of a board are one document with the mark `isNotes`. Two people who begin them at the same moment begin the same one: its
// number is made from the number of the board. A copy of a board keeps the old number, so the mark is looked for first.
import { cellField, cellsOf } from "./cells.mjs";

export const NOTES_TITLE = "Заметки доски";
export const notesIdOf = board => board.replace(/^b_/, "o_");
export const nameOfWriter = who => String(who || "").split("~")[1] || "";
export const writerOf = ({ id, name }) => `${id}~${String(name).replace(/[~,]/g, " ").slice(0, 40)}`;
const WRITTEN = /^cell\.b[a-z0-9]{1,11}\.(text|ref)$/;
const SIGNED = /^cell\.b[a-z0-9]{1,11}\.(by|made)$/;

export function notesOf(objects) {
  const all = [...objects.values()].filter(object => object.isNotes && object.type === "doc" && !object.deleted);
  return all.sort((first, second) => (first.created || 0) - (second.created || 0) || (first.id < second.id ? -1 : 1))[0] || null;
}

// Who began a paragraph and who wrote in it last, for every paragraph this change writes in. The page sets it at once, the service again:
// nobody signs for another person.
export function signedSet(notes, set, who) {
  const signed = {};
  const cells = cellsOf(notes);
  for (const field of Object.keys(set).filter(name => SIGNED.test(name))) {
    const [, key, name] = field.split(".");
    signed[field] = cells.get(key)?.[name] ?? null;
  }
  for (const field of Object.keys(set).filter(name => WRITTEN.test(name))) {
    const [, key, part] = field.split(".");
    // The joining of two people's words sends the neighbours of a paragraph too, with the same words: nobody has written there.
    if (set[field] !== null && cells.get(key)?.[part] === set[field]) {
      continue;
    }
    signed[cellField(key, "by")] = set[field] === null ? null : who;
    signed[cellField(key, "made")] = set[field] === null ? null : cells.get(key)?.made || who;
  }
  return signed;
}
