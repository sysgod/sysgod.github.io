// What may lie in a field: small rules that return a cleaned value or throw an Error with a sentence. Fields of the blocks use them too.
import { PALETTE } from "./names.mjs";

const COORDINATE_LIMIT = 1000000;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
export const OBJECT_ID = /^o_[0-9a-f]{12}$/;

export const whole = (minimum, maximum) => value => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("нужно число");
  }
  return Math.round(Math.min(maximum, Math.max(minimum, value)));
};
export const coordinate = whole(-COORDINATE_LIMIT, COORDINATE_LIMIT);
export const length = whole(1, 50000);
export const string = maximum => value => {
  if (typeof value !== "string") {
    throw new Error("нужна строка");
  }
  return value.slice(0, maximum);
};
export const matching = (pattern, sample) => value => {
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`нужно вида ${sample}`);
  }
  return value;
};
export const oneOf = names => value => {
  if (!names.includes(value)) {
    throw new Error(`одно из: ${names.join(", ")}`);
  }
  return value;
};
export const flag = value => {
  if (typeof value !== "boolean") {
    throw new Error("нужно true или false");
  }
  return value;
};
export const numbers = maximum => value => {
  if (!Array.isArray(value) || value.length > maximum || value.length % 2 || !value.every(Number.isFinite)) {
    throw new Error(`нужен список пар чисел, не больше ${maximum}`);
  }
  return value.map(Math.round);
};
export const color = value => {
  if (!Object.hasOwn(PALETTE, value) && !(typeof value === "string" && HEX_COLOR.test(value))) {
    throw new Error(`${Object.keys(PALETTE).join(", ")} или #rrggbb`);
  }
  return value;
};
export const webAddress = value => {
  if (typeof value !== "string" || !/^https?:\/\/[^\s]+$/i.test(value) || value.length > 2000) {
    throw new Error("нужен адрес http:// или https://");
  }
  return value;
};
export const identifier = matching(OBJECT_ID, "o_12ab34cd56ef");
export const trackerCode = matching(/^[A-Z]-\d+(\.\d+)?$/, "B-12");

export const share = value => {
  if (typeof value !== "number" || !(value >= 0 && value <= 1)) {
    throw new Error("нужно число от 0 до 1");
  }
  return Math.round(value * 10000) / 10000;
};

export const list = (maximum, rule) => value => {
  if (!Array.isArray(value) || value.length > maximum) {
    throw new Error(`нужен список, не больше ${maximum}`);
  }
  return value.map(rule);
};
export const key = matching(/^[a-z0-9]{1,12}$/, "a1");
export const uniqueKeys = maximum => value => [...new Set(list(maximum, key)(value))];
export const day = matching(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "2026-12-31");
export const crop = value => {
  const [left, top, width, height] = list(4, share)(value);
  if (!(width > 0.01 && height > 0.01 && left + width <= 1.001 && top + height <= 1.001)) {
    throw new Error("нужно [слева, сверху, ширина, высота] долями от 0 до 1");
  }
  return [left, top, width, height];
};
// A cell of a widget: words, a number or nothing. Rows, cards, bars and nodes are kept this way, so two people can edit one widget at once.
export const cell = value => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value * 1000) / 1000;
  }
  return string(20000)(value);
};
