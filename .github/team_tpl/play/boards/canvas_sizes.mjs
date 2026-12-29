// Exact work with places and sizes: a window with numbers, the size beside a thing while it is stretched, distances while Alt is held.
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { isSolid } from "./shared/objects.mjs";
import { FONT_FAMILY } from "./shared/text.mjs";
import { element, field, formDialog } from "./dom.mjs";

const SMALLEST = 1;
const LARGEST = 50000;
const LABEL_SIZE = 12;

const number = (name, value, more = {}) => element("input", { type: "number", inputmode: "numeric", name, value: String(Math.round(value)),
  step: 1, ...more });

// One thing: place and size. Several: the size each of them gets; an empty field leaves its side as it is.
export function openSizes(screen) {
  const { tools } = screen;
  const chosen = tools.selected.filter(object => isSolid(object) && !object.locked);
  const [first] = chosen;
  if (!first) {
    return;
  }
  const isOne = chosen.length === 1;
  const same = name => chosen.every(object => object[name] === first[name]);
  const value = name => (same(name) ? first[name] : NaN);
  const side = (name, label) => {
    const input = number(name, 0, { min: SMALLEST, max: LARGEST });
    input.value = Number.isFinite(value(name)) ? String(Math.round(value(name))) : "";
    input.placeholder = "разные";
    return field(label, input);
  };
  const keeps = element("input", { type: "checkbox", name: "keeps", checked: first.type === "picture" });
  formDialog(isOne ? "Размер и место" : `Размер, вещей: ${chosen.length}`, [
    element("div", { class: "sizefields" }, side("width", "Ширина"), side("height", "Высота"),
      isOne ? [field("Слева", number("x", first.x)), field("Сверху", number("y", first.y))] : null),
    element("label", { class: "check" }, keeps, "Не искажать: вторая сторона сама"),
  ], "Поставить", given => tools.setSizes(chosen.map(object => object.id), given, keeps.checked));
}

// given: { width, height, x, y } as typed. Returns what to write for one object.
export function sizeSet(object, given, isKept) {
  const read = name => (given[name] === undefined || String(given[name]).trim() === "" ? null : Math.round(Number(given[name])));
  const limited = value => Math.min(LARGEST, Math.max(SMALLEST, value));
  const set = {};
  for (const name of ["x", "y"]) {
    const value = read(name);
    if (Number.isFinite(value) && value !== null) {
      set[name] = value;
    }
  }
  const [width, height] = [read("width"), read("height")];
  if (width !== null && Number.isFinite(width)) {
    set.width = limited(width);
  }
  if (height !== null && Number.isFinite(height)) {
    set.height = limited(height);
  }
  if (isKept) {
    const ratio = object.width / object.height;
    const isByWidth = set.width !== undefined && set.width !== Math.round(object.width);
    if (isByWidth) {
      set.height = limited(Math.round(set.width / ratio));
    } else if (set.height !== undefined) {
      set.width = limited(Math.round(set.height * ratio));
    }
  }
  return set;
}

// ---------------------------------------------------------------- numbers over the board

export function paintLabel(context, text, x, y, color) {
  context.font = `600 ${LABEL_SIZE}px ${FONT_FAMILY}`;
  const width = context.measureText(text).width + 12;
  context.fillStyle = color;
  context.beginPath();
  context.roundRect(x - width / 2, y - 10, width, 20, 5);
  context.fill();
  context.fillStyle = "#ffffff";
  context.textAlign = "center";
  context.fillText(text, x, y + 4);
}

const overlap = (first, second, start, size) => [Math.max(first[start], second[start]),
  Math.min(first[start] + first[size], second[start] + second[size])];

// Lines [x1, y1, x2, y2, distance] between two boxes: sideways, up and down; when one holds the other, to all four edges.
export function distancesBetween(box, other) {
  const lines = [];
  const [right, bottom] = [box.x + box.width, box.y + box.height];
  const [otherRight, otherBottom] = [other.x + other.width, other.y + other.height];
  const middle = (start, size) => {
    const [from, until] = overlap(box, other, start, size);
    return until > from ? (from + until) / 2 : box[start] + box[size] / 2;
  };
  const [level, upright] = [middle("y", "height"), middle("x", "width")];
  const across = (from, to) => lines.push([from, level, to, level, Math.round(Math.abs(to - from))]);
  const down = (from, to) => lines.push([upright, from, upright, to, Math.round(Math.abs(to - from))]);
  if (otherRight <= box.x) {
    across(otherRight, box.x);
  } else if (other.x >= right) {
    across(right, other.x);
  } else {
    across(box.x, other.x);
    across(right, otherRight);
  }
  if (otherBottom <= box.y) {
    down(otherBottom, box.y);
  } else if (other.y >= bottom) {
    down(bottom, other.y);
  } else {
    down(box.y, other.y);
    down(bottom, otherBottom);
  }
  return lines.filter(line => line[4] > 0);
}

// The nearest thing on every side: what the ruler measures to when nothing lies under the mouse.
export function nearestAround(box, others) {
  const found = {};
  for (const other of others) {
    const [left, right] = overlap(box, other, "x", "width");
    const [top, bottom] = overlap(box, other, "y", "height");
    const offer = (side, distance) => {
      if (distance >= 0 && (!found[side] || distance < found[side].distance)) {
        found[side] = { distance, other };
      }
    };
    if (bottom > top) {
      offer("left", box.x - other.x - other.width);
      offer("right", other.x - box.x - box.width);
    }
    if (right > left) {
      offer("top", box.y - other.y - other.height);
      offer("bottom", other.y - box.y - box.height);
    }
  }
  return Object.entries(found).map(([side, { other }]) => ({ side, other }));
}

export function rulerLines(tools) {
  const { store, view } = tools;
  const chosen = tools.selected.filter(isSolid);
  const box = uniteBounds(chosen.map(boundsOf));
  if (!box) {
    return [];
  }
  const ids = new Set(chosen.map(object => object.id));
  const under = store.cursor && view.objectAt(...store.cursor, { accepts: object => isSolid(object) && !ids.has(object.id) });
  if (under) {
    return distancesBetween(box, boundsOf(under));
  }
  const area = view.visibleArea;
  const others = view.objectsIn(area).filter(object => isSolid(object) && object.type !== "frame" && !ids.has(object.id)).map(boundsOf);
  return nearestAround(box, others).flatMap(({ side, other }) => distancesBetween(box, other)
    .filter(line => (["left", "right"].includes(side) ? line[1] === line[3] : line[0] === line[2])));
}
