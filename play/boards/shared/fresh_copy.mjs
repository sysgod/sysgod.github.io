// The same objects with new numbers: every field that names one of them names its copy, whatever kind of object it is.
import { newObjectId } from "./objects.mjs";

const OWN = ["author", "authorName", "created", "item", "locked", "lockedBy"];

export function freshCopy(objects) {
  const names = new Map(objects.map(object => [object.id, newObjectId()]));
  const groups = new Map();
  const groupOf = group => groups.get(group) || groups.set(group, newObjectId()).get(group);
  const renamed = value => {
    if (typeof value === "string") {
      return names.get(value) || value;
    }
    if (Array.isArray(value)) {
      return value.map(renamed);
    }
    return value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, renamed(inner)])) : value;
  };
  return objects.map(object => {
    const copy = Object.fromEntries(Object.entries(object).filter(([field]) => !OWN.includes(field))
      .map(([field, value]) => [field, field === "text" || field === "body" ? value : renamed(value)]));
    for (const link of ["fromId", "toId", "frame"]) {
      if (object[link] && !names.has(object[link])) {
        delete copy[link];
      }
    }
    if (object.group) {
      copy.group = groupOf(object.group);
    }
    if (object.groups) {
      copy.groups = object.groups.map(groupOf);
    }
    return copy;
  }).filter(copy => copy.type !== "connector" || ((copy.fromId || Number.isFinite(copy.fromX)) && (copy.toId || Number.isFinite(copy.toX))));
}
