// A new format as it comes from «+» and from the list of boards: a scheme is a frame, a prototype has its own screens and parts
// (proto_make.mjs). On the whole screen they stand alone.
import { changeFor, createObject } from "./objects.mjs";
import { startPrototype } from "./proto_make.mjs";

export const FORMAT_KINDS = { doc: "Документ", table: "Таблица данных", scheme: "Схема", deck: "Слайды", prototype: "Прототип" };

// Objects of an empty scheme or of a prototype with its first screens; the format itself comes first.
export function startFrame(kind, { x = 0, y = 0, z = 0, title = FORMAT_KINDS[kind] } = {}) {
  return kind === "prototype" ? startPrototype({ x, y, z, title }).objects
    : [createObject("frame", { x, y, z, width: 1600, height: 900, text: title })];
}

export const startChanges = (kind, given) => startFrame(kind, given).map(changeFor);
