// Studio Boards: what an object on a board is. One source for the page and the server (spec BD-01 §4).
// An object is a flat list of fields. A change is { id, set: { field: value } }; null removes the field.

export const BOARD_RULES = {
  pollTogetherMs: 1500, pollAloneMs: 6000, pollHiddenMs: 30000, grid: 20, snapPixels: 7, zoomMin: 0.03, zoomMax: 4, pictureSide: 1600,
  pictureQuality: 0.85, partBytes: 900 * 1024, gap: 24, framePadding: 40, noteSize: 200, undoSteps: 200, sendObjects: 400,
};

export const OBJECT_TYPES = ["sticky", "text", "shape", "frame", "connector", "picture", "pen", "card", "wiki", "link", "comment", "reply"];
export const TYPE_LABEL = {
  sticky: "стикер", text: "текст", shape: "фигура", frame: "рамка", connector: "связь", picture: "картинка", pen: "рисунок",
    card: "карточка трекера",
  wiki: "страница вики", link: "ссылка", comment: "комментарий", reply: "ответ",
};
export const SHAPES = ["rectangle", "rounded", "ellipse", "diamond", "triangle", "arrow", "cylinder", "cloud"];
export const SHAPE_LABEL = {
  rectangle: "Прямоугольник", rounded: "Скруглённый", ellipse: "Эллипс", diamond: "Ромб", triangle: "Треугольник", arrow: "Стрелка",
  cylinder: "Цилиндр", cloud: "Облако",
};
export const SIDES = ["top", "right", "bottom", "left"];
export const LINE_STYLES = ["straight", "elbow", "curve"];

// fill: the body of a sticky or a shape. strong: lines, pen and coloured text. Names, not values, are stored, so a theme can differ.
export const PALETTE = {
  yellow: { label: "Жёлтый", fill: "#ffe066", strong: "#e8a200" },
  orange: { label: "Оранжевый", fill: "#ffc078", strong: "#e8590c" },
  red: { label: "Красный", fill: "#ffa8a8", strong: "#e03131" },
  pink: { label: "Розовый", fill: "#fcc2d7", strong: "#d6336c" },
  violet: { label: "Фиолетовый", fill: "#d0bfff", strong: "#7048e8" },
  blue: { label: "Голубой", fill: "#a5d8ff", strong: "#1c7ed6" },
  teal: { label: "Бирюзовый", fill: "#99e9f2", strong: "#0c8599" },
  green: { label: "Зелёный", fill: "#b2f2bb", strong: "#2f9e44" },
  gray: { label: "Серый", fill: "#dee2e6", strong: "#868e96" },
  white: { label: "Белый", fill: "#ffffff", strong: "#ced4da" },
  black: { label: "Чёрный", fill: "#343a40", strong: "#212529" },
};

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

const FIELDS = {
  type: oneOf(OBJECT_TYPES), x: coordinate, y: coordinate, width: length, height: length,
  z: value => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error("нужно число");
    }
    return value;
  },
  text: string(5000), color, textColor: color, textSize: whole(6, 400), bold: flag, align: oneOf(["left", "center", "right"]),
  shape: oneOf(SHAPES), style: oneOf(LINE_STYLES), dash: flag, lineWidth: whole(1, 60), fromEnd: oneOf(["none", "arrow"]),
  toEnd: oneOf(["none", "arrow"]), fromId: identifier, toId: identifier, fromSide: oneOf(SIDES), toSide: oneOf(SIDES), fromX: coordinate,
  fromY: coordinate, toX: coordinate, toY: coordinate, bends: numbers(60), textAt: share, points: numbers(6000), pen: oneOf(["pen", "marker"]),
  file: matching(/^[0-9a-f]{16,64}$/, "номер файла"), name: string(200), url: webAddress, code: trackerCode, path: string(400),
    frame: identifier,
  group: identifier, locked: flag, order: whole(0, 100000), item: trackerCode, thread: identifier, target: identifier, resolved: flag,
    deleted: flag,
};
const VOTE_FIELD = /^votes\.([a-z0-9_.-]{1,60})$/i;
export const SERVER_FIELDS = ["author", "authorName", "created"];
export const MAX_VOTES = 9;

export function isObjectId(value) {
  return typeof value === "string" && OBJECT_ID.test(value);
}

export function voterOf(field) {
  const match = field.match(VOTE_FIELD);
  return match ? match[1] : "";
}

// Returns a cleaned copy or throws an Error with a sentence that names the field.
export function cleanFields(set) {
  const cleaned = {};
  for (const [field, value] of Object.entries(set)) {
    if (SERVER_FIELDS.includes(field)) {
      continue;
    }
    const rule = Object.hasOwn(FIELDS, field) ? FIELDS[field] : voterOf(field) && whole(0, MAX_VOTES);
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
      throw new Error(`поле «${field}»: ${error.message}`);
    }
  }
  return cleaned;
}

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

export function isSolid(object) {
  return !["connector", "comment", "reply"].includes(object.type);
}

// Frames lie under everything else: a frame is a sheet of paper, not a thing on it.
export function byLayer(first, second) {
  const firstFrame = first.type === "frame" ? 0 : 1;
  const secondFrame = second.type === "frame" ? 0 : 1;
  return firstFrame - secondFrame || (first.z || 0) - (second.z || 0) || (first.id < second.id ? -1 : 1);
}

export function topLayer(objects) {
  let top = 0;
  for (const object of objects) {
    top = Math.max(top, object.z || 0);
  }
  return top;
}

export function framesInOrder(objects) {
  return objects.filter(object => object.type === "frame")
    .sort((first, second) => (first.order ?? 100001) - (second.order ?? 100001) || first.y - second.y || first.x - second.x);
}

export function shortText(object, limit = 60) {
  const said = object.type === "picture" ? object.text || object.name : object.text;
  const text = String(said || object.code || object.path || object.url || object.name || TYPE_LABEL[object.type])
    .replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}
