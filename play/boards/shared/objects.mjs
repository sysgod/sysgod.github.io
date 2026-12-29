// Studio Boards: what an object on a board is. One source for the page and the server (spec BD-01 §4).
// An object is a flat list of fields. A change is { id, set: { field: value } }; null removes the field.

import { reactorOf, voterOf } from "./fields.mjs";
import { isLayerHidden } from "./board_layers.mjs";
import { sortedFrames } from "./frame_order.mjs";
import { BLOCK_DEFAULTS, BLOCK_LAYERS } from "./kinds.mjs";
import { CONTAINER_TYPES, TRAITS, TYPE_LABEL, WIDGET_TYPES } from "./names.mjs";

export * from "./fields.mjs";
export * from "./names.mjs";

export const BOARD_RULES = {
  pollTogetherMs: 1500, pollAloneMs: 6000, pollHiddenMs: 30000, grid: 20, snapPixels: 7, zoomMin: 0.01, zoomMax: 20, pictureSide: 1600,
  pictureQuality: 0.85, partBytes: 900 * 1024, gap: 24, framePadding: 40, noteSize: 200, undoSteps: 200, sendObjects: 400,
    fileBytes: 12 * 1024 * 1024, videoBytes: 150 * 1024 * 1024,
};

export function applySet(object, set) {
  const next = { ...object };
  for (const [field, value] of Object.entries(set)) {
    if (value === null) {
      delete next[field];
    } else {
      next[field] = value;
    }
  }
  return next;
}

// One change per object, the later value wins.
export function joinChanges(changes) {
  const joined = new Map();
  changes.forEach(({ id, set }) => joined.set(id, { ...joined.get(id), ...set }));
  return [...joined].map(([id, set]) => ({ id, set }));
}

export function newObjectId() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `o_${[...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("")}`;
}

export const DEFAULTS = {
  sticky: { width: 200, height: 200, color: "yellow", text: "" },
  text: { width: 260, height: 40, text: "", textSize: 24, align: "left" },
  shape: { width: 200, height: 120, shape: "rounded", color: "white", text: "" },
  frame: { width: 900, height: 600, text: "Рамка" },
  connector: { style: "elbow", fromEnd: "none", toEnd: "arrow" },
  picture: { width: 400, height: 300 },
  pen: { width: 10, height: 10, pen: "pen", color: "black", lineWidth: 4 },
  card: { width: 300, height: 130 },
  wiki: { width: 300, height: 110 },
  link: { width: 300, height: 100, text: "" },
  comment: { width: 36, height: 36, text: "" },
  reply: { text: "" },
  table: { width: 480, height: 160, header: true, rows: [], columns: [], columnWidths: [], rowHeights: [] },
  kanban: { width: 780, height: 260, columns: [] },
  timeline: { width: 900, height: 200, rows: [] },
  mindmap: { width: 200, height: 60, direction: "right" },
  doc: { width: 520, height: 400, text: "", body: "" },
  code: { width: 520, height: 260, text: "", body: "", language: "" },
  chart: { width: 520, height: 320, chart: "bar", text: "" },
  lanes: { width: 1100, height: 480, rows: [], rowHeights: [], direction: "right" },
  sticker: { width: 90, height: 90, emoji: "👍" },
  media: { width: 340, height: 96 },
  embed: { width: 560, height: 340 },
  ...BLOCK_DEFAULTS,
};

export function createObject(type, fields = {}) {
  return { id: newObjectId(), type, ...DEFAULTS[type], ...fields };
}

// Creation and any other edit are the same thing: a change that sets fields.
export function changeFor(object) {
  const { id, ...set } = object;
  return { id, set };
}

export function votesOf(object) {
  return Object.entries(object).filter(([field, value]) => voterOf(field) && value > 0).reduce((sum, [, value]) => sum + value, 0);
}

// How often each emoji stands on an object: [["👍", ["vadim", "claude"]], ...].
export function reactionsOf(object) {
  const found = new Map();
  for (const [field, value] of Object.entries(object)) {
    const person = field.startsWith("react.") && reactorOf(field);
    for (const emoji of person ? value.split(" ").filter(Boolean) : []) {
      found.set(emoji, [...(found.get(emoji) || []), person]);
    }
  }
  return [...found];
}

export function isWidget(object) {
  return WIDGET_TYPES.includes(object.type);
}

export function isContainer(object) {
  return CONTAINER_TYPES.includes(object.type);
}

// What lies in a document (inDoc) is drawn by the document; the notes of a board stand beside it, in a panel.
export const isPlaceless = object => !!object.inDoc || !!object.isNotes || TRAITS.placeless.includes(object.type);

// A thing on the board: neither a talk about it nor something without a place.
export const isThing = object => object.type !== "comment" && !isPlaceless(object);

export function isSolid(object) {
  return object.type !== "connector" && isThing(object);
}

// Frames lie under everything else: a frame is a sheet of paper, not a thing on it. Lanes lie on the sheet, under the things.
const LAYER_OF_TYPE = { frame: 0, lanes: 1, ...BLOCK_LAYERS };
export function byLayer(first, second) {
  return (LAYER_OF_TYPE[first.type] ?? 2) - (LAYER_OF_TYPE[second.type] ?? 2) || (first.z || 0) - (second.z || 0)
    || (first.id < second.id ? -1 : 1);
}

const DEEPEST_FRAME = 12;
function liesInHidden(object, objects) {
  for (let holder = objects.get(object.frame), i = 0; holder && i < DEEPEST_FRAME; holder = objects.get(holder.frame), i++) {
    if (holder.hidden) {
      return true;
    }
  }
  return false;
}

// Hidden itself, lying in a hidden frame, or a line to something hidden.
export function isHidden(object, objects) {
  return !!(object.hidden || (object.frame && liesInHidden(object, objects)) || isLayerHidden(object, objects)
    || (object.type === "connector" && (objects.get(object.fromId)?.hidden || objects.get(object.toId)?.hidden)));
}

export function topLayer(objects) {
  let top = 0;
  for (const object of objects) {
    top = Math.max(top, object.z || 0);
  }
  return top;
}

export function framesInOrder(objects) {
  return sortedFrames(objects.filter(object => object.type === "frame"),
    objects.some(object => object.type === "settings" && object.isFramesAuto));
}

export function shortText(object, limit = 60) {
  const said = object.type === "picture" ? object.text || object.name : object.text;
  const text = String(said || object.code || object.path || object.url || object.name || TYPE_LABEL[object.type])
    .replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}
