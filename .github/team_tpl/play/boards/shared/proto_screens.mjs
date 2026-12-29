// Screens of a prototype: objects "screen" that lie in it (`frame` = the prototype) and hold their parts (`frame` = the screen). In order the
// places are counted from `screenAt`, so everybody sees the same and nothing overlaps; laid out freely, a screen stands where it was put.
import { lettersOf, viewOf } from "./proto_devices.mjs";
import { boardAfter } from "./deck_slides.mjs";
import { carriedWith, shiftChanges } from "./layout.mjs";
import { joinChanges } from "./objects.mjs";

export const PROTOTYPE = { screens: 60, parts: 200, inRow: 6 };
const SHEET = { pad: 56, title: 120, gap: 150, rowGap: 150, low: 64 };

const number = (value, usual) => (Number.isFinite(value) ? value : usual);
export const isScreenOf = (object, prototype) => object.type === "screen" && object.frame === prototype.id;

export const screensOf = (prototype, objects) => [...objects.values()].filter(object => isScreenOf(object, prototype)).sort((first, second) =>
  number(first.screenAt, 1e6) - number(second.screenAt, 1e6) || first.x - second.x || (first.id < second.id ? -1 : 1));

export const partsOfScreen = (screen, objects) => [...objects.values()].filter(object => object.frame === screen.id && object.type !== "comment")
  .sort((first, second) => (first.z || 0) - (second.z || 0) || (first.id < second.id ? -1 : 1));

// What a show of the prototype needs: the screens that are not hidden and what lies on them.
export const shownThings = (prototype, objects) => screensOf(prototype, objects).filter(screen => !screen.hidden)
  .flatMap(screen => [screen, ...partsOfScreen(screen, objects)]);

export function firstScreen(prototype, objects) {
  const screens = screensOf(prototype, objects);
  return screens.find(screen => screen.id === prototype.startScreen) || screens[0] || null;
}

// A sheet with screens of 1080 by 1920 has a title one can read beside them.
export const scaleOf = screens => Math.max(1, ...screens.map(lettersOf));

// Where every screen stands and how big the sheet is: { screens: [{ screen, x, y }], x, y, width, height, scale }.
export function placeScreens(prototype, objects) {
  const screens = screensOf(prototype, objects);
  const scale = scaleOf(screens);
  const [pad, title, gap, rowGap, low] = Object.values(SHEET).map(value => Math.round(value * scale));
  const { x, y } = prototype;
  const usual = { x, y, width: viewOf().width + pad * 2, height: title + viewOf().height + low, scale };
  if (!screens.length) {
    return { ...usual, screens: [] };
  }
  if (prototype.isFree) {
    const [left, top] = [Math.min(x, ...screens.map(screen => screen.x - pad)), Math.min(y, ...screens.map(screen => screen.y - title))];
    const right = Math.max(x + usual.width, ...screens.map(screen => screen.x + screen.width + pad));
    const bottom = Math.max(y + usual.height, ...screens.map(screen => screen.y + screen.height + low));
    return { screens: screens.map(screen => ({ screen, x: screen.x, y: screen.y })), x: left, y: top, width: right - left, height: bottom - top, scale };
  }
  const placed = [];
  let [down, width] = [y + title, usual.width];
  for (let start = 0; start < screens.length; start += PROTOTYPE.inRow) {
    const row = screens.slice(start, start + PROTOTYPE.inRow);
    let across = x + pad;
    for (const screen of row) {
      placed.push({ screen, x: across, y: down });
      across += screen.width + gap;
    }
    width = Math.max(width, across - gap + pad - x);
    down += Math.max(...row.map(screen => screen.height)) + rowGap;
  }
  return { screens: placed, x, y, width: Math.round(width), height: Math.round(down - rowGap + low - y), scale };
}

const differing = (object, wanted) => Object.fromEntries(Object.entries(wanted).filter(([field, value]) => (object[field] ?? null) !== value));

// Changes that bring every screen to its place with all that lies on it, and the sheet to its size. Asked twice, there is nothing to do.
export function settlePrototype(prototype, given) {
  const { screens, x, y, width, height } = placeScreens(prototype, given);
  let objects = given;
  const changes = [];
  for (const place of screens) {
    const { screen } = place;
    if (screen.x !== place.x || screen.y !== place.y) {
      const more = shiftChanges(carriedWith([screen.id], objects), place.x - screen.x, place.y - screen.y, objects);
      changes.push(...more);
      objects = boardAfter(more, objects);
    }
  }
  const size = differing(prototype, { x, y, width, height });
  return joinChanges([...changes, ...(Object.keys(size).length ? [{ id: prototype.id, set: size }] : [])]);
}

// The number in the order for a screen after this one ("start", "end" or a screen). Between two neighbours there is always one more.
export function orderAfter(prototype, objects, after = "end", moved = new Set()) {
  const screens = screensOf(prototype, objects).filter(screen => !moved.has(screen.id));
  const index = after === "start" ? -1 : after === "end" ? screens.length - 1 : screens.findIndex(screen => screen.id === (after.id || after));
  const [before, behind] = [screens[index], screens[index + 1]].map(screen => screen && number(screen.screenAt, 0));
  return before === undefined ? (behind === undefined ? 0 : behind - 1) : behind === undefined ? before + 1 : (before + behind) / 2;
}

// Where in the order a screen stands that was let go with its middle here.
function orderAt(prototype, objects, [x, y], id) {
  const { screens } = placeScreens(prototype, objects);
  const others = screens.filter(place => place.screen.id !== id);
  const row = others.filter(place => y >= place.y - 200 && y <= place.y + place.screen.height + 200);
  const line = row.length ? row : others;
  const left = line.filter(place => x > place.x + place.screen.width / 2).at(-1);
  const first = line[0] && others.indexOf(line[0]) - 1;
  return orderAfter(prototype, objects, left ? left.screen : first >= 0 ? others[first].screen : "start", new Set([id]));
}

const middleOf = object => [object.x + object.width / 2, object.y + object.height / 2];
const holds = (box, [x, y]) => x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height;

function homeOf(screen, objects) {
  const prototypes = [...objects.values()].filter(object => object.type === "prototype" && !object.locked);
  const middle = middleOf(screen);
  return prototypes.find(prototype => holds(prototype, middle)) || prototypes.find(prototype => prototype.id === screen.frame) || null;
}

// What an edit means for the prototypes: a screen let go takes its place in the order, a prototype in the trash takes its screens along, a
// screen its parts, and links to a screen that is gone are gone. isHand: the edit comes from a hand, not from an operation.
export function followPrototypes(changes, objects, { isHand = true } = {}) {
  const isNew = changes.some(({ set }) => set.type === "prototype" || set.type === "screen");
  if (!isNew && ![...objects.values()].some(object => object.type === "prototype" || object.type === "screen")) {
    return [];
  }
  const sets = new Map(joinChanges(changes).map(({ id, set }) => [id, set]));
  let next = boardAfter(changes, objects);
  const answer = [];
  const add = more => {
    answer.push(...more);
    next = boardAfter(more, next);
  };
  const affected = new Set();
  const gone = new Set();
  for (const [id, set] of sets) {
    const before = objects.get(id);
    const type = before?.type || set.type;
    if (type !== "prototype" && type !== "screen") {
      continue;
    }
    if (set.deleted && before) {
      add([...carriedWith([id], objects)].filter(inside => inside !== id && !sets.get(inside)?.deleted && next.has(inside))
        .map(inside => ({ id: inside, set: { deleted: true } })));
      type === "screen" && gone.add(id);
      before.frame && affected.add(before.frame);
      continue;
    }
    const after = next.get(id);
    if (!after || type === "prototype") {
      affected.add(id);
      continue;
    }
    const isPut = isHand && !sets.has(after.frame) && ("x" in set || "y" in set || !after.frame) && !("screenAt" in set && set.frame);
    const home = isPut ? homeOf(after, next) : next.get(after.frame);
    if (isPut && home) {
      const screenAt = home.isFree ? after.screenAt ?? orderAfter(home, next, "end", new Set([id]))
        : orderAt(home, new Map(next).set(id, before?.frame === home.id ? before : { ...after, frame: null }), middleOf(after), id);
      const wanted = differing(after, { frame: home.id, screenAt });
      Object.keys(wanted).length && add([{ id, set: wanted }]);
    }
    [before?.frame, home?.id].filter(holder => holder && next.get(holder)?.type === "prototype").forEach(holder => affected.add(holder));
  }
  if (gone.size) {
    add(withoutLinksTo(gone, next));
  }
  affected.forEach(id => next.get(id)?.type === "prototype" && add(settlePrototype(next.get(id), next)));
  return joinChanges(answer);
}

export function withoutLinksTo(gone, objects) {
  return [...objects.values()].flatMap(object => {
    const set = { ...(gone.has(object.goTo) ? { goTo: null } : {}),
      ...(object.goItems?.some(id => gone.has(id)) ? { goItems: object.goItems.map(id => (gone.has(id) ? "" : id)) } : {}),
      ...(gone.has(object.startScreen) ? { startScreen: null } : {}) };
    return Object.keys(set).length ? [{ id: object.id, set }] : [];
  });
}

// ---------------------------------------------------------------- links

// Every link of the prototype: { part, index (of an entry, -1 = the whole part), from, to }. "back" is no line, only a press.
export function linksOf(prototype, objects) {
  const screens = new Map(screensOf(prototype, objects).map(screen => [screen.id, screen]));
  const links = [];
  for (const part of objects.values()) {
    const from = part.type === "part" && screens.get(part.frame);
    if (from) {
      const add = (goal, index) => screens.has(goal) && links.push({ part, index, from, to: screens.get(goal) });
      add(part.goTo, -1);
      (part.goItems || []).forEach(add);
    }
  }
  return links;
}

// The order in which a person meets the screens: from the first one along the links, then what nobody leads to.
export function orderByLinks(prototype, objects) {
  const screens = screensOf(prototype, objects);
  const links = linksOf(prototype, objects);
  const met = [];
  const queue = [firstScreen(prototype, objects), ...screens].filter(Boolean);
  while (queue.length) {
    const screen = queue.shift();
    if (!met.includes(screen)) {
      met.push(screen);
      const next = links.filter(link => link.from.id === screen.id).sort((first, second) => first.part.y - second.part.y || first.index - second.index)
        .map(link => link.to);
      queue.unshift(...next.filter(goal => !met.includes(goal)));
    }
  }
  return met.map((screen, index) => ({ id: screen.id, set: { screenAt: index } }));
}
