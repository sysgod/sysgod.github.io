// Prototypes made of plain words: a prototype, a screen, a part. The page, the operations for agents, the import of HTML and of a sketch all
// come through here, so a screen from anywhere is the same screen. A given screen:
//   { title, device, turned, height, color, ready, parts: [{ key, part, text, items, icon, value, on, color, text_color, text_size, align,
//     x, y, width, height, row, file, go, go_items, go_by }] }
// x, y, sizes: in points of the screen, counted from its corner; a screen of a game counts as 390 wide when `points` is "phone".
import { carriedWith, shiftChanges } from "./layout.mjs";
import { freshCopy } from "./fresh_copy.mjs";
import { boardAfter } from "./deck_slides.mjs";
import { DEVICES, lettersOf, placesAfter, TALLEST, viewOf } from "./proto_devices.mjs";
import { changeFor, createObject, joinChanges } from "./objects.mjs";
import { isIcon } from "./proto_icons.mjs";
import { PARTS, USUAL_LETTERS } from "./proto_parts.mjs";
import { READY_SCREENS } from "./proto_ready.mjs";
import { orderAfter, PROTOTYPE, screensOf, settlePrototype, withoutLinksTo } from "./proto_screens.mjs";

const LOW = ["tab_bar", "game_tabs"];
const EDGE = ["top_bar", "tab_bar", "game_tabs", "shade", "tabs"];
const STEP = 14;
const isNumber = value => typeof value === "number" && Number.isFinite(value);
const text = (value, most) => String(value).slice(0, most);

// Fields of a part out of its words; only what was given is there, so the same serves an edit.
export function partSet(given) {
  const set = {};
  if (given.part !== undefined) {
    if (!Object.hasOwn(PARTS, given.part)) {
      throw new Error(`part: ${Object.keys(PARTS).join(", ")}`);
    }
    set.piece = given.part;
  }
  const take = (name, field, clean) => {
    if (given[name] !== undefined) {
      set[field] = given[name] === null || given[name] === "" ? null : clean(given[name]);
    }
  };
  take("text", "text", value => text(value, 2000));
  take("items", "partItems", value => [].concat(value).slice(0, 24).map(entry => text(entry, 200)));
  take("icon", "partIcon", value => (isIcon(value) ? value : "star"));
  take("value", "partValue", value => Math.max(0, Math.round(Number(value) || 0)));
  take("color", "color", String);
  take("text_color", "textColor", String);
  take("text_size", "textSize", value => Math.max(6, Math.round(Number(value) || USUAL_LETTERS)));
  take("align", "align", String);
  take("file", "file", String);
  take("go_by", "goBy", String);
  if (given.on !== undefined) {
    set.isOn = !!given.on;
  }
  return set;
}

export const usualPart = (name, letters = 1) => {
  const { width, height, set } = PARTS[name];
  return { ...set, piece: name, width: Math.round(width * letters), height: Math.round(height * letters),
    ...(letters !== 1 || set.textSize ? { textSize: Math.round((set.textSize || USUAL_LETTERS) * letters) } : {}) };
};

// Places for the parts that came without them: one under another, those of one `row` side by side, bars at their edges.
function flowPlaces(screen, parts) {
  const letters = lettersOf(screen);
  const view = viewOf(screen);
  const gap = STEP * letters;
  let down = gap;
  const rows = new Map();
  parts.forEach((entry, index) => {
    const key = entry.row === undefined ? `own${index}` : `row${entry.row}`;
    rows.set(key, [...(rows.get(key) || []), entry]);
  });
  for (const row of rows.values()) {
    const free = row.filter(entry => !isNumber(entry.x));
    const wide = (view.width - gap * 2 - gap * (row.length - 1)) / row.length;
    let across = gap;
    let tallest = 0;
    for (const entry of row) {
      if (entry.isEdge) {
        entry.width = view.width;
      } else if (row.length > 1 && !entry.hasWidth) {
        entry.width = wide;
      }
      entry.width = Math.min(entry.width, view.width);
      if (!isNumber(entry.x)) {
        entry.x = entry.isEdge ? 0 : free.length > 1 ? across : (view.width - entry.width) / 2;
      }
      across = entry.x + entry.width + gap;
      if (!isNumber(entry.y)) {
        entry.y = LOW.includes(entry.set.piece) ? screen.height - entry.height : entry.set.piece === "top_bar" ? 0 : entry.set.piece === "shade" ? 0 : down;
      }
      if (!LOW.includes(entry.set.piece) && entry.set.piece !== "shade") {
        tallest = Math.max(tallest, entry.y + entry.height);
      }
    }
    down = tallest ? Math.max(down, tallest + gap) : down;
  }
  return down;
}

// { screen, parts, goals } -> goals: Map part id -> { go, items } still in words (see resolveGoals).
export function makeScreen(given = {}, { prototype = "", screenAt = 0, x = 0, y = 0, z = 0 } = {}) {
  const ready = given.ready ? READY_SCREENS[given.ready] : null;
  if (given.ready && !ready) {
    throw new Error(`ready: ${Object.keys(READY_SCREENS).join(", ")}`);
  }
  const device = given.device || (ready?.isGame ? "game" : "phone");
  if (!Object.hasOwn(DEVICES, device)) {
    throw new Error(`device: ${Object.keys(DEVICES).join(", ")}`);
  }
  const list = given.parts || ready?.parts || [];
  if (!Array.isArray(list) || list.length > PROTOTYPE.parts) {
    throw new Error(`parts: список, до ${PROTOTYPE.parts} частей на экране`);
  }
  const isTurned = !!given.turned;
  const view = viewOf({ device, isTurned });
  const screen = createObject("screen", { text: text(given.title ?? ready?.label ?? "Экран", 300), device, ...(isTurned ? { isTurned } : {}), ...view,
    x, y, z, screenAt, ...(prototype ? { frame: prototype } : {}), ...(given.color ? { color: given.color } : {}), ...(given.file ? { file: given.file } : {}) });
  if (isNumber(given.height)) {
    screen.height = heightFor(screen, given.height);
  }
  const letters = lettersOf(screen);
  const scale = given.parts && given.points !== "phone" ? 1 : letters;
  const made = list.map(entry => {
    const name = entry?.part || "text";
    const set = partSet({ ...entry, part: name });
    const usual = usualPart(name, letters);
    const isEdge = EDGE.includes(name) && !isNumber(entry.width);
    const size = side => (isNumber(entry[side]) ? Math.max(4, entry[side] * scale) : side === "height" && name === "shade" ? screen.height : usual[side]);
    return { given: entry, set: { ...usual, ...set, ...(set.textSize && scale !== 1 ? { textSize: Math.round(set.textSize * scale) } : {}) }, isEdge,
      hasWidth: isNumber(entry.width), width: size("width"), height: size("height"), x: isNumber(entry.x) ? entry.x * scale : null,
      y: isNumber(entry.y) ? entry.y * scale : null, row: entry.row };
  });
  const bottom = flowPlaces(screen, made);
  if (!isNumber(given.height) && bottom > screen.height && !made.some(entry => LOW.includes(entry.set.piece))) {
    screen.height = heightFor(screen, bottom);
  }
  const goals = new Map();
  const parts = made.map((entry, index) => {
    const part = createObject("part", { ...Object.fromEntries(Object.entries(entry.set).filter(([, value]) => value !== null)), frame: screen.id,
      z: z + 1 + index, x: Math.round(x + entry.x), y: Math.round(y + entry.y), width: Math.round(entry.width), height: Math.round(entry.height) });
    const { go, go_items: items } = entry.given || {};
    if (go || items) {
      goals.set(part.id, { go, items });
    }
    return part;
  });
  return { screen, parts, goals };
}

export function heightFor(screen, height) {
  const { height: least } = viewOf(screen);
  return Math.round(Math.max(least, Math.min(least * TALLEST, height)));
}

const plain = value => String(value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
// A screen by its number on the board, its name or its place by order; "back" stays a word. "" when there is none.
export function screenNamed(screens, wanted) {
  const words = plain(wanted);
  if (!words) {
    return "";
  }
  if (["back", "назад"].includes(words) && !screens.some(screen => plain(screen.text) === words)) {
    return "back";
  }
  return (screens.find(screen => screen.id === wanted) || screens.find(screen => plain(screen.text) === words)
    || (/^\d+$/.test(words) ? screens[Number(words) - 1] : null) || screens.find(screen => plain(screen.text).includes(words)))?.id || "";
}

// Links in words become numbers of screens; what leads nowhere is told of. -> { set, lost: [words] }
export function goalSet({ go, items }, screens) {
  const lost = [];
  const find = wanted => {
    const id = screenNamed(screens, wanted);
    wanted && !id && lost.push(String(wanted));
    return id;
  };
  return { set: { ...(go === undefined ? {} : { goTo: find(go) || null }),
    ...(items === undefined ? {} : { goItems: items ? [].concat(items).slice(0, 24).map(find) : null }) }, lost };
}

// ---------------------------------------------------------------- a whole prototype

// -> { prototype, objects: [everything], lost }
export function makePrototype({ title = "Прототип", screens = [], links = [], look = {}, x = 0, y = 0, z = 0 } = {}) {
  if (!Array.isArray(screens) || screens.length > PROTOTYPE.screens) {
    throw new Error(`screens: список, до ${PROTOTYPE.screens} экранов`);
  }
  const prototype = createObject("prototype", { text: text(title, 300), x, y, z, ...look });
  let layer = z + 1;
  const made = screens.map((given, index) => {
    const one = makeScreen(given, { prototype: prototype.id, screenAt: index, x, y, z: layer });
    layer += one.parts.length + 1;
    return one;
  });
  const objects = new Map([prototype, ...made.flatMap(one => [one.screen, ...one.parts])].map(object => [object.id, object]));
  const list = made.map(one => one.screen);
  const lost = [];
  const point = (part, given) => {
    const { set, lost: gone } = goalSet(given, list);
    lost.push(...gone);
    objects.set(part, { ...objects.get(part), ...Object.fromEntries(Object.entries(set).filter(([, value]) => value !== null)) });
  };
  made.forEach(one => one.goals.forEach((given, part) => point(part, given)));
  for (const { from, part: words, to } of links) {
    const screen = made.find(one => one.screen.id === screenNamed(list, from));
    const part = screen?.parts.find(entry => plain(entry.text) === plain(words)) || screen?.parts.find(entry => plain(entry.text).includes(plain(words)));
    if (part) {
      point(part.id, { go: to });
    } else {
      lost.push(`${from}: ${words}`);
    }
  }
  settlePrototype(prototype, objects).forEach(({ id, set }) => objects.set(id, { ...objects.get(id), ...set }));
  return { prototype: objects.get(prototype.id), objects: [...objects.values()], lost };
}

// The first look of a new prototype: two screens of a game, one leads to the other.
export const FIRST_PROTOTYPE = { screens: [{ ready: "lobby", title: "Лобби" }, { ready: "reward", title: "Награда" }],
  links: [{ from: "Лобби", part: "Играть", to: "Награда" }], look: { skin: "game" } };
export const startPrototype = (given = {}) => makePrototype({ ...FIRST_PROTOTYPE, ...given });

// ---------------------------------------------------------------- one screen

const settled = (prototype, objects, changes) => {
  const next = boardAfter(changes, objects);
  return joinChanges([...changes, ...settlePrototype(next.get(prototype.id), next)]);
};

const topOf = objects => Math.max(0, ...[...objects.values()].map(object => object.z || 0).filter(value => value < 1e12));

// A finished screen goes into the prototype. after: a screen, "start" or "end". -> { screen, changes, lost }
export function screenChanges(prototype, objects, given, after = "end") {
  const screens = screensOf(prototype, objects);
  if (screens.length >= PROTOTYPE.screens) {
    throw new Error(`В прототипе помещается ${PROTOTYPE.screens} экранов`);
  }
  const last = screens.at(-1);
  const free = prototype.isFree && last ? { x: Math.max(...screens.map(screen => screen.x + screen.width)) + 150 * lettersOf(last), y: last.y }
    : { x: prototype.x, y: prototype.y };
  const usual = { device: (after.id ? after : last)?.device, turned: (after.id ? after : last)?.isTurned };
  const { screen, parts, goals } = makeScreen({ ...(given.ready || !last ? {} : usual), ...(last && !given.device ? usual : {}), ...given },
    { prototype: prototype.id, screenAt: orderAfter(prototype, objects, after), z: topOf(objects) + 1, ...free });
  const list = [...screens, screen];
  const lost = [];
  const ready = parts.map(part => {
    const { set, lost: gone } = goals.has(part.id) ? goalSet(goals.get(part.id), list) : { set: {}, lost: [] };
    lost.push(...gone);
    return { ...part, ...Object.fromEntries(Object.entries(set).filter(([, value]) => value !== null)) };
  });
  return { screen, lost, changes: settled(prototype, objects, [screen, ...ready].map(changeFor)) };
}

export function copyScreenChanges(prototype, objects, source) {
  const ids = carriedWith([source.id], objects);
  const things = [...ids].map(id => objects.get(id)).filter(object => object && object.type !== "comment");
  const layer = topOf(objects) + 1;
  const copies = freshCopy(things).map((copy, index) => ({ ...copy, z: layer + index }));
  const screen = copies[things.indexOf(source)];
  Object.assign(screen, { frame: prototype.id, screenAt: orderAfter(prototype, objects, source), text: `${source.text || "Экран"}, копия` });
  if (prototype.isFree) {
    const next = new Map(copies.map(copy => [copy.id, copy]));
    const moved = shiftChanges(new Set(next.keys()), 0, source.height + 120 * lettersOf(source), next);
    moved.forEach(({ id, set }) => Object.assign(next.get(id), set));
  }
  return { screen, changes: settled(prototype, objects, copies.map(changeFor)) };
}

// Another device, on its side, another height: the parts find their places on the new sheet.
export function shapeScreen(screen, objects, { device = screen.device, turned = !!screen.isTurned, height } = {}) {
  if (!Object.hasOwn(DEVICES, device)) {
    throw new Error(`device: ${Object.keys(DEVICES).join(", ")}`);
  }
  const view = viewOf({ device, isTurned: turned });
  const isSame = device === screen.device && turned === !!screen.isTurned;
  const next = { ...screen, device, isTurned: turned, width: view.width, height: isSame ? screen.height : view.height };
  next.height = heightFor(next, isNumber(height) ? height : next.height);
  const set = { device, isTurned: turned || null, width: next.width, height: next.height };
  const things = [...objects.values()].filter(object => object.frame === screen.id && isNumber(object.width));
  if (isSame) {
    // Only longer or shorter: what stands at the very bottom goes with the edge.
    const grown = next.height - screen.height;
    const low = things.filter(object => LOW.includes(object.piece) && object.y + object.height > screen.y + screen.height - 20);
    return [{ id: screen.id, set }, ...low.map(object => ({ id: object.id, set: { y: object.y + grown } }))];
  }
  const { height: needed, sets } = placesAfter(things, screen, next);
  return [{ id: screen.id, set: { ...set, height: Math.min(needed, view.height * TALLEST) } }, ...sets.filter(({ id }) => !objects.get(id).locked)];
}

export const shapeChanges = (prototype, screen, objects, given) => {
  const changes = shapeScreen(screen, objects, given);
  return prototype ? settled(prototype, objects, changes) : changes;
};

export function removeScreenChanges(prototype, objects, screen) {
  const ids = [...carriedWith([screen.id], objects)];
  return settled(prototype, objects, joinChanges([...withoutLinksTo(new Set([screen.id]), objects), ...ids.map(id => ({ id, set: { deleted: true } }))]));
}

export const moveScreenChanges = (prototype, objects, screen, after) => settled(prototype, objects,
  [{ id: screen.id, set: { screenAt: orderAfter(prototype, objects, after, new Set([screen.id])) } }]);

// The same in words, as an agent reads it and may send back.
export function tellPart(part, screen) {
  const { text: words, partItems: items, partIcon: icon, partValue: value, isOn: on, color, textColor, textSize, align, file, goTo: go, goItems, goBy } = part;
  const told = { id: part.id, part: part.piece, text: words, items, icon, value, on, color, text_color: textColor, text_size: textSize, align, file, go,
    go_items: goItems, go_by: goBy, x: part.x - screen.x, y: part.y - screen.y, width: part.width, height: part.height };
  return Object.fromEntries(Object.entries(told).filter(([, entry]) => entry !== undefined));
}
export const tellScreen = (screen, parts) => ({ id: screen.id, title: screen.text || "", device: screen.device, ...(screen.isTurned ? { turned: true } : {}),
  height: screen.height, ...(screen.color ? { color: screen.color } : {}), parts: parts.map(part => tellPart(part, screen)) });
