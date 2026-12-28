// Which fields an object may have and what may lie in them. One gate for the page, the server and every agent.
import { CHART_KINDS, FONTS, FRAME_SIZES, LINE_ENDS, LINE_STYLES, OBJECT_TYPES, PALETTE, SHAPES, SIDES, STROKES } from "./names.mjs";

const COORDINATE_LIMIT = 1000000;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const OBJECT_ID = /^o_[0-9a-f]{12}$/;

const whole = (minimum, maximum) => value => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("нужно число");
  }
  return Math.round(Math.min(maximum, Math.max(minimum, value)));
};
const coordinate = whole(-COORDINATE_LIMIT, COORDINATE_LIMIT);
const length = whole(1, 50000);
const string = maximum => value => {
  if (typeof value !== "string") {
    throw new Error("нужна строка");
  }
  return value.slice(0, maximum);
};
const matching = (pattern, sample) => value => {
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`нужно вида ${sample}`);
  }
  return value;
};
const oneOf = names => value => {
  if (!names.includes(value)) {
    throw new Error(`одно из: ${names.join(", ")}`);
  }
  return value;
};
const flag = value => {
  if (typeof value !== "boolean") {
    throw new Error("нужно true или false");
  }
  return value;
};
const numbers = maximum => value => {
  if (!Array.isArray(value) || value.length > maximum || value.length % 2 || !value.every(Number.isFinite)) {
    throw new Error(`нужен список пар чисел, не больше ${maximum}`);
  }
  return value.map(Math.round);
};
const color = value => {
  if (!Object.hasOwn(PALETTE, value) && !(typeof value === "string" && HEX_COLOR.test(value))) {
    throw new Error(`${Object.keys(PALETTE).join(", ")} или #rrggbb`);
  }
  return value;
};
const webAddress = value => {
  if (typeof value !== "string" || !/^https?:\/\/[^\s]+$/i.test(value) || value.length > 2000) {
    throw new Error("нужен адрес http:// или https://");
  }
  return value;
};
const identifier = matching(OBJECT_ID, "o_12ab34cd56ef");
const trackerCode = matching(/^[A-Z]-\d+(\.\d+)?$/, "B-12");

const share = value => {
  if (typeof value !== "number" || !(value >= 0 && value <= 1)) {
    throw new Error("нужно число от 0 до 1");
  }
  return Math.round(value * 10000) / 10000;
};

const list = (maximum, rule) => value => {
  if (!Array.isArray(value) || value.length > maximum) {
    throw new Error(`нужен список, не больше ${maximum}`);
  }
  return value.map(rule);
};
const key = matching(/^[a-z0-9]{1,12}$/, "a1");
const uniqueKeys = maximum => value => [...new Set(list(maximum, key)(value))];
const day = matching(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "2026-12-31");
const crop = value => {
  const [left, top, width, height] = list(4, share)(value);
  if (!(width > 0.01 && height > 0.01 && left + width <= 1.001 && top + height <= 1.001)) {
    throw new Error("нужно [слева, сверху, ширина, высота] долями от 0 до 1");
  }
  return [left, top, width, height];
};
// A cell of a widget: words, a number or nothing. Rows, cards, bars and nodes are kept this way, so two people can edit one widget at once.
const cell = value => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value * 1000) / 1000;
  }
  return string(2000)(value);
};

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
  font: oneOf(Object.keys(FONTS)), valign: oneOf(["top", "middle", "bottom"]), opacity: share, stroke: oneOf(Object.keys(STROKES)),
  strokeColor: color, angle: whole(-180, 180), flipX: flag, flipY: flag, crop, hidden: flag, lockedBy: string(60), jumps: flag,
  tags: list(12, matching(/^[^|\n]{1,40}\|[a-z]{3,10}$/, "важно|red")), emoji: string(16), notes: string(5000), body: string(100000),
  size: oneOf(Object.keys(FRAME_SIZES)), groups: list(8, identifier),
  rows: uniqueKeys(500), columns: uniqueKeys(60), rowHeights: list(500, whole(20, 2000)), columnWidths: list(60, whole(30, 2000)),
  header: flag, direction: oneOf(["right", "left", "both", "down", "vertical"]), scale: oneOf(["day", "week", "month"]), start: day,
    end: day,
  source: identifier, chart: oneOf(Object.keys(CHART_KINDS)), language: string(30), mime: string(100), seconds: whole(0, 100000),
    track: numbers(7800),
  privateOf: string(60),
};
const VOTE_FIELD = /^votes\.([a-z0-9_.-]{1,60})$/i;
const REACTION_FIELD = /^react\.([a-z0-9_.-]{1,60})$/i;
const CELL_FIELD = /^cell\.[a-z0-9]{1,12}\.[a-z0-9]{1,12}$/;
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
