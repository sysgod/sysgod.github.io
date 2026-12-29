// Frames beyond a sheet with things: a frame on a frame, the order by place, the next date in the name of a copy, closed frames.
// Used by the page and the service.
import { boundsOf, holds } from "./geometry.mjs";
import { settingsOf } from "./board_settings.mjs";
import { sortedFrames } from "./frame_order.mjs";
import { TRACK } from "./track.mjs";

const DEEPEST = 12;
const LINKS = ["frame", "fromId", "toId", "target", "thread", "inDoc", "pinnedTo"];   // countClosed of the service reads the same fields
const DAY_MS = 86400000;
const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

// ---------------------------------------------------------------- a frame on a frame

// The smallest other frame that holds this one whole and is larger than it.
export function frameUnder(frame, objects) {
  const bounds = boundsOf(frame);
  let found = null;
  for (const other of objects.values()) {
    if (other.type === "frame" && other.id !== frame.id && other.width * other.height > bounds.width * bounds.height
      && holds(boundsOf(other), bounds) && (!found || other.width * other.height < found.width * found.height)) {
      found = other;
    }
  }
  return found;
}

// Changes that put frames on the frames under them. A frame lies over the one that holds it.
export function nestChanges(ids, objects) {
  return ids.map(id => objects.get(id)).filter(object => object?.type === "frame" && objects.get(object.frame)?.type !== "deck")
    .flatMap(frame => {
      const under = frameUnder(frame, objects);
      const wanted = under ? under.id : null;
      const isUnderneath = under && (frame.z || 0) <= (under.z || 0);
      return wanted === (frame.frame ?? null) && !isUnderneath ? []
        : [{ id: frame.id, set: { frame: wanted, ...(isUnderneath ? { z: (under.z || 0) + 1 } : {}) } }];
    });
}

export const isNested = (frame, objects) => objects.get(frame.frame)?.type === "frame";

// ---------------------------------------------------------------- order

export const isAutoOrder = objects => !!settingsOf(objects).isFramesAuto;

// Frames of the list and of the show: a frame on another one is a part of it.
export function topFrames(objects) {
  const frames = [...objects.values()].filter(object => object.type === "frame" && !isNested(object, objects));
  return sortedFrames(frames, isAutoOrder(objects));
}

// ---------------------------------------------------------------- dates in names

const twoDigits = number => String(number).padStart(2, "0");

// How a date may be written in a name, and how it is written back. day() gives a UTC moment or NaN.
const DATES = [
  { pattern: /(\d{4})-(\d{2})-(\d{2})/, day: ([, year, month, day]) => [year, month - 1, day],
    text: moment => `${moment.getUTCFullYear()}-${twoDigits(moment.getUTCMonth() + 1)}-${twoDigits(moment.getUTCDate())}` },
  { pattern: /(\d{1,2})\.(\d{1,2})\.(\d{4})/, day: ([, day, month, year]) => [year, month - 1, day],
    text: moment => `${twoDigits(moment.getUTCDate())}.${twoDigits(moment.getUTCMonth() + 1)}.${moment.getUTCFullYear()}` },
  { pattern: new RegExp(`(\\d{1,2}) (${MONTHS.join("|")})(?: (\\d{4}))?`, "i"),
    day: ([, day, month, year], now) => [year || now.getUTCFullYear(), MONTHS.indexOf(month.toLowerCase()), day],
    text: (moment, [, , , year]) => `${moment.getUTCDate()} ${MONTHS[moment.getUTCMonth()]}${year ? ` ${moment.getUTCFullYear()}` : ""}` },
  { pattern: /(?<![\d.])(\d{1,2})\.(\d{2})(?![\d.])/, day: ([, day, month], now) => [now.getUTCFullYear(), month - 1, day],
    text: moment => `${twoDigits(moment.getUTCDate())}.${twoDigits(moment.getUTCMonth() + 1)}` },
];

function dateIn(name, now) {
  for (const way of DATES) {
    const found = way.pattern.exec(name);
    if (found) {
      const [year, month, day] = way.day(found, now).map(Number);
      const moment = new Date(Date.UTC(year, month, day));
      if (moment.getUTCMonth() === month && moment.getUTCDate() === day) {
        return { way, found, moment, rest: name.replace(way.pattern, "\n") };
      }
    }
  }
  return null;
}

// «Планёрка 29.12.2026» -> «Планёрка 30.12.2026». Names of the same row tell the step: every week stays every week.
export function nextDatedName(name, others = [], now = new Date()) {
  const here = dateIn(name || "", now);
  if (!here) {
    return name;
  }
  const days = others.map(other => dateIn(other || "", now)).filter(other => other && other.rest === here.rest)
    .map(({ moment }) => moment.getTime() / DAY_MS);
  const known = [...new Set([...days, here.moment.getTime() / DAY_MS])].sort((first, second) => second - first);
  const step = known.length > 1 ? known[0] - known[1] : 1;
  return name.replace(here.way.pattern, here.way.text(new Date((known[0] + step) * DAY_MS), here.found));
}

// ---------------------------------------------------------------- closed frames

// Rows of data have no place on the board: they are inside when every table and card that shows them is inside.
function takeData(inside, rows) {
  const sets = rows.filter(row => row.type === "records" && !inside.has(row.id));
  for (const { id } of sets) {
    const own = rows.filter(row => row.type === "record" && row.source === id);
    const ids = new Set(own.map(row => row.id));
    const shown = rows.filter(row => !row.deleted && row.type !== "record" && (row.source === id || ids.has(row.record)));
    if (shown.length && shown.every(row => inside.has(row.id))) {
      [id, ...ids].forEach(taken => inside.add(taken));
    }
  }
}

// Everything inside of these frames: things, frames on them, lines that hold on to them, talk about them, what lies in their documents,
// what
// is drawn on their things, the data that only they show.
export function idsInFrames(frames, rows) {
  const inside = new Set(frames);
  for (let known = -1, depth = 0; known < inside.size && depth < DEEPEST; depth++) {
    known = inside.size;
    for (const row of rows) {
      if (LINKS.some(link => inside.has(row[link]))) {
        inside.add(row.id);
      }
    }
    takeData(inside, rows);
  }
  frames.forEach(frame => inside.delete(frame));
  return inside;
}

// ---------------------------------------------------------------- what leaves the board for other people

const isShut = object => object.type === "frame" && !!(object.isClosed || object.isStub);
// A story told by voice that walked into a frame tells of it: the middle of the screen or the pointer was there.
const wentInto = ({ track }, { x, y, width, height }) => {
  const isIn = (left, top) => left >= x && left <= x + width && top >= y && top <= y + height;
  for (let at = 0; at + TRACK.fields <= track.length; at += TRACK.fields) {
    if (isIn(track[at + 1], track[at + 2]) || isIn(track[at + 4], track[at + 5])) {
      return true;
    }
  }
  return false;
};

// Closed frames of these things: { closed: those this person sees inside of, unseen: how many are closed from them too }.
export function closedAmong(objects) {
  const shut = [...objects.values()].filter(isShut);
  const outerOf = frame => shut.find(other => other.id === frame.frame);
  return { closed: shut.filter(frame => !frame.isStub).map(frame => ({ id: frame.id, title: frame.text || "Рамка",
    ...(outerOf(frame) ? { inside: outerOf(frame).text || "Рамка" } : {}) })),
    unseen: shut.filter(frame => frame.isStub).length };
}

// A copy, a template, a file for others: without closed frames and all that hangs on them. opened: frames a person has let out by an own
// tick; one closed inside of another stays in until it is let out as well. -> { objects, out: frames left behind, stories: how many }
export function leavingOf(objects, opened = []) {
  const out = [...objects.values()].filter(object => isShut(object) && (object.isStub || !opened.includes(object.id)));
  if (!out.length) {
    return { objects, out, stories: 0 };
  }
  const gone = idsInFrames(out.map(({ id }) => id), [...objects.values()]);
  out.forEach(({ id }) => gone.add(id));
  const stories = [...objects.values()].filter(object => !gone.has(object.id) && object.track?.length
    && out.some(frame => wentInto(object, frame)));
  stories.forEach(({ id }) => gone.add(id));
  return { objects: new Map([...objects].filter(([id]) => !gone.has(id))), out, stories: stories.length };
}

const STUB_FIELDS = ["id", "type", "x", "y", "width", "height", "z", "order", "text", "color", "frame", "layer", "hidden", "isClosed",
  "locked",
  "author", "authorName", "created"];

// What a person who may not look inside gets instead of a closed frame.
export const stubOf = frame => ({ ...Object.fromEntries(STUB_FIELDS.filter(field => frame[field] !== undefined)
  .map(field => [field, frame[field]])), isStub: true });
