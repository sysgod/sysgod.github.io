// Which fields an object may have and what may lie in them. One gate for the page, the server and every agent.
import { BLOCK_FIELDS } from "./kinds.mjs";
import { checkFont } from "./fonts.mjs";
import { CHART_KINDS, FRAME_SIZES, LINE_ENDS, LINE_STYLES, OBJECT_TYPES, SHAPES, SIDES, STROKES } from "./names.mjs";
import { cell, color, coordinate, crop, day, flag, identifier, length, list, matching, numbers, OBJECT_ID, oneOf, share, string,
  trackerCode, uniqueKeys, webAddress, whole } from "./rules.mjs";

const FIELDS = {
  type: oneOf(OBJECT_TYPES), x: coordinate, y: coordinate, width: length, height: length,
  z: value => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error("нужно число");
    }
    return value;
  },
  text: string(5000), color, textColor: color, textSize: whole(6, 400), bold: flag, align: oneOf(["left", "center", "right"]),
  shape: oneOf(SHAPES), style: oneOf(LINE_STYLES), dash: flag, lineWidth: whole(1, 60), fromEnd: oneOf(Object.keys(LINE_ENDS)),
  toEnd: oneOf(Object.keys(LINE_ENDS)), fromId: identifier, toId: identifier, fromSide: oneOf(SIDES), toSide: oneOf(SIDES),
    fromX: coordinate,
  fromY: coordinate, toX: coordinate, toY: coordinate, bends: numbers(60), textAt: share, points: numbers(6000),
    pen: oneOf(["pen", "marker"]),
  file: matching(/^[0-9a-f]{16,64}$/, "номер файла"), name: string(200), url: webAddress, code: trackerCode, path: string(400),
  frame: identifier, group: identifier, locked: flag, order: whole(0, 100000), item: trackerCode, thread: identifier, target: identifier,
  resolved: flag, deleted: flag,
  italic: flag, underline: flag, strike: flag, highlight: color, bullets: oneOf(["none", "dot", "number", "check"]), href: webAddress,
  font: checkFont, valign: oneOf(["top", "middle", "bottom"]), opacity: share, stroke: oneOf(Object.keys(STROKES)),
  strokeColor: color, angle: whole(-180, 180), flipX: flag, flipY: flag, crop, hidden: flag, lockedBy: string(60), jumps: flag,
  tags: list(12, matching(/^[^|\n]{1,40}\|[a-z]{3,10}$/, "важно|red")), emoji: string(16), notes: string(5000), body: string(100000),
  size: oneOf(Object.keys(FRAME_SIZES)), groups: list(8, identifier),
  rows: uniqueKeys(500), columns: uniqueKeys(60), rowHeights: list(500, whole(20, 2000)), columnWidths: list(60, whole(30, 2000)),
  header: flag, direction: oneOf(["right", "left", "both", "down", "vertical"]), scale: oneOf(["day", "week", "month", "quarter", "year"]),
    start: day,
    end: day,
  source: identifier, chart: oneOf(Object.keys(CHART_KINDS)), language: string(30), mime: string(100), seconds: whole(0, 100000),
    track: numbers(7800),
  privateOf: string(60),
};
for (const [field, { rule }] of Object.entries(BLOCK_FIELDS)) {
  // The field `points` of a block once took the place of the points of a pen, and every stroke was refused.
  if (Object.hasOwn(FIELDS, field)) {
    throw new Error(`Поле «${field}» уже есть у объектов доски. Дай полю блока другое имя`);
  }
  FIELDS[field] = rule;
}
const VOTE_FIELD = /^votes\.([a-z0-9_.-]{1,60})$/i;
const REACTION_FIELD = /^react\.([a-z0-9_.-]{1,60})$/i;
const CELL_FIELD = /^cell\.[a-z0-9]{1,12}\.[a-z0-9]{1,12}$/;
// How one place inside a widget looks (cell_looks.mjs): the same properties a sticky has, one field each.
const STYLE_FIELD = /^style\.[a-z0-9]{1,12}\.[a-z0-9]{1,12}\.([a-zA-Z]{1,12})$/;
const STYLE_RULES = {
  ...Object.fromEntries(["font", "textSize", "textColor", "highlight", "bold", "italic", "underline", "strike", "bullets", "href", "align",
    "valign", "color", "opacity", "x", "y"].map(name => [name, FIELDS[name]])),
  turn: oneOf(["up", "down"]), till: matching(/^[a-z0-9]{1,12}\.[a-z0-9]{1,12}$/, "r12ab.c34cd"),
  plate: oneOf(["none", "oval", "round", "box"]), link: string(200),
};
const PAINT_FIELD = /^paint\.[a-z0-9]{1,12}\.[a-z0-9]{1,12}$/;
export const SERVER_FIELDS = ["author", "authorName", "created"];
export const MAX_VOTES = 9;

export function isObjectId(value) {
  return typeof value === "string" && OBJECT_ID.test(value);
}

export function voterOf(field) {
  const match = field.match(VOTE_FIELD);
  return match ? match[1] : "";
}

export function reactorOf(field) {
  const match = field.match(REACTION_FIELD);
  return match ? match[1] : "";
}

function ruleOf(field) {
  if (Object.hasOwn(FIELDS, field)) {
    return FIELDS[field];
  }
  if (CELL_FIELD.test(field)) {
    return cell;
  }
  if (PAINT_FIELD.test(field)) {
    return color;
  }
  const [, property] = field.match(STYLE_FIELD) || [];
  if (property) {
    return Object.hasOwn(STYLE_RULES, property) ? STYLE_RULES[property] : null;
  }
  return voterOf(field) ? whole(0, MAX_VOTES) : reactorOf(field) && string(60);
}

// Returns a cleaned copy or throws an Error with a sentence that names the field.
export function cleanFields(set) {
  const cleaned = {};
  for (const [field, value] of Object.entries(set)) {
    if (SERVER_FIELDS.includes(field)) {
      continue;
    }
    const rule = ruleOf(field);
    if (!rule) {
      throw new Error(`нет поля «${field}». Есть: ${Object.keys(FIELDS).join(", ")}`);
    }
    if (value === null) {
      if (field === "type") {
        throw new Error("«type» нельзя убрать");
      }
      cleaned[field] = null;
      continue;
    }
    try {
      cleaned[field] = rule(value);
    } catch (error) {
      throw new Error(`поле «${field}»: ${error.message}`, { cause: error });
    }
  }
  return cleaned;
}
