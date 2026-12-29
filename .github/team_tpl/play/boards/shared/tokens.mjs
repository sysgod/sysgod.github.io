// Tokens of the trays (catalogue "widget-people", "widget-dot-voting", "widget-story-points", "widget-tshirt"): one is put on a thing, goes
// with
// it, and says something about it: who does it, how big it is. The token keeps the thing in `pinnedTo`. The page and the service count
// alike.
import { boundsOf, holdsPoint } from "./geometry.mjs";
import { isContainer, isSolid } from "./objects.mjs";
import { ESTIMATE_SCALES } from "./activity_rules.mjs";
import { setValue, valueOf } from "./records.mjs";
import { taskTarget } from "./task_card.mjs";

export const TOKEN_KINDS = {
  dot: { label: "Точки", about: "Перетащите точку на стикер: это голос", width: 32, height: 32, values: ["red", "blue", "green", "yellow",
    "violet"] },
  person: { label: "Люди", about: "Перетащите человека на карточку: он за неё отвечает", width: 40, height: 40, values: [] },
  points: { label: "Оценки", about: "Перетащите число на карточку: это её оценка", width: 52, height: 36,
    values: ESTIMATE_SCALES.fibonacci.values },
  size: { label: "Размеры", about: "Перетащите размер на карточку: это её оценка", width: 52, height: 36,
    values: ESTIMATE_SCALES.sizes.values },
};
const ONE_ON_A_THING = ["points", "size"];
const NOT_HOSTS = ["token", "tray", "frame", "comment", "pen", "divider", "slide", "deck", "activity", "wheel"];
const EDGE = 6;
const PLACES = ["x", "y", "width", "height"];
const POINT_FIELD = /оцен|балл|пойнт|поинт|points?|\bsp\b|estimate|размер|size/i;

export const isMark = kind => ONE_ON_A_THING.includes(kind);
export const mayHold = object => !!object && isSolid(object) && !isContainer(object) && !NOT_HOSTS.includes(object.type);
export const middleOf = object => [object.x + object.width / 2, object.y + object.height / 2];

// value: a colour, "id|name" or the words of an estimate.
export function tokenOf(kind, value) {
  const { width, height } = TOKEN_KINDS[kind];
  const [id, name] = String(value).split("|");
  return { token: kind, width, height, ...{ dot: () => ({ tokenColor: value, text: "" }), person: () => ({ tokenPerson: id, text: name
    || id }) }[kind]?.()
    ?? { text: String(value).slice(0, 20) } };
}

export function hostAt([x, y], objects, { without = "" } = {}) {
  let host = null;
  for (const object of objects.values()) {
    if (object.id !== without && mayHold(object) && holdsPoint(boundsOf(object), x, y) && (!host || (object.z || 0) > (host.z || 0))) {
      host = object;
    }
  }
  return host;
}
export const tokensOn = (host, objects) => [...objects.values()].filter(object => object.type === "token" && object.pinnedTo === host);

// A free place on the upper edge of the thing, from the right: for a token that nobody has put by hand.
export function placeOn(host, { width, height }, objects) {
  const taken = tokensOn(host.id, objects).map(boundsOf);
  for (let index = 0; index < 60; index++) {
    const place = { x: Math.round(host.x + host.width - (width + EDGE) * (index % 6 + 1)),
      y: Math.round(host.y - height / 2 + Math.floor(index / 6)
      * (height + EDGE)), width, height };
    if (!taken.some(other => other.x < place.x + width && place.x < other.x + other.width && other.y < place.y + height && place.y < other.y
      + other.height)) {
      return { x: place.x, y: place.y };
    }
  }
  return { x: Math.round(host.x), y: Math.round(host.y) };
}

// ---------------------------------------------------------------- what a token says about its thing

function personSet(host, token, objects, isGone) {
  const target = host.type === "task" ? taskTarget(host, objects) : null;
  const field = target?.shown.find(entry => entry.kind === "person");
  if (!field) {
    return [];
  }
  const before = valueOf(target.record, field, target.set).filter(person => person.id !== token.tokenPerson);
  const people = isGone ? before : [...before, { id: token.tokenPerson, name: token.text }];
  return [{ id: target.record.id, set: setValue(target.record, field, people) }];
}

// The estimate stands on the thing itself (`estimate`) and, for a row of data, in its own field: a number, words or a choice.
export function pointsSet(host, words, objects) {
  const changes = [{ id: host.id, set: { estimate: words || null } }];
  const target = host.type === "task" && host.record ? taskTarget(host, objects) : null;
  const field = target?.shown.find(entry => ["number", "select", "text"].includes(entry.kind) && POINT_FIELD.test(entry.title));
  if (field) {
    const option = field.kind === "select"
      && field.options.find(entry => String(entry.title).trim().toLowerCase() === String(words).toLowerCase());
    const value = !words ? "" : field.kind === "number" ? (Number.isFinite(Number(words)) ? Number(words) : null) : field.kind === "select"
      ? option?.key ?? null : words;
    value !== null && changes.push({ id: target.record.id, set: setValue(target.record, field, value) });
  }
  return changes;
}

export function tokenSays(host, token, objects, { isGone = false } = {}) {
  if (!host) {
    return [];
  }
  return token.token === "person" ? personSet(host, token, objects, isGone) : isMark(token.token)
    ? (isGone && host.estimate !== token.text ? [] : pointsSet(host, isGone ? "" : token.text, objects)) : [];
}

// An estimate has one place on a thing: the new one takes the place of the old one.
const olderMarks = (host, token, objects) => (isMark(token.token) ? tokensOn(host.id, objects).filter(other => other.id !== token.id
  && isMark(other.token)).map(other => ({ id: other.id, set: { deleted: true } })) : []);

export const pinChange = (host, token, objects) => [{ id: token.id, set: { pinnedTo: host.id } }, ...olderMarks(host, token, objects),
  ...tokenSays(host, token, objects)];

// More changes of the same step: a token was put on a thing, taken off it or removed; its thing was stretched or removed.
export function followTokens(changes, objects) {
  const changed = new Map(changes.map(({ id, set }) => [id, set]));
  const more = [];
  const now = new Map(objects);
  const take = list => list.forEach(change => {
    more.push(change);
    now.set(change.id, { ...now.get(change.id), id: change.id, ...change.set });
  });
  changes.forEach(({ id, set }) => (set.deleted ? now.delete(id) : now.set(id, { ...objects.get(id), id, ...set })));
  for (const [id, set] of changed) {
    const before = objects.get(id);
    const token = now.get(id) || before;
    if (token?.type !== "token") {
      continue;
    }
    const host = before?.pinnedTo && now.get(before.pinnedTo);
    if (set.deleted) {
      take(tokenSays(host, before, now, { isGone: true }));
      continue;
    }
    // Carried by its thing: both move by the same step, nothing new is said.
    const isCarried = before?.pinnedTo && changed.has(before.pinnedTo) && ("x" in set || "y" in set);
    const named = !before && set.pinnedTo ? now.get(set.pinnedTo) : null;
    if (isCarried || !["x", "y", "type"].some(field => field in set) || ("pinnedTo" in set && !named)) {
      continue;
    }
    const wanted = named || hostAt(middleOf(token), now, { without: id });
    if ((wanted?.id || "") !== (before?.pinnedTo || "")) {
      before?.pinnedTo && take(tokenSays(host, before, now, { isGone: true }));
      take(wanted ? pinChange(wanted, token, now) : [{ id, set: { pinnedTo: null } }]);
    }
  }
  return changes.some(({ set }) => set.deleted || PLACES.some(field => field in set)) ? [...more, ...followStretched(changed, objects)]
    : more;
}

// The thing was stretched or removed, or moved by somebody who carries nothing along (an agent).
export function followStretched(changed, objects) {
  const more = [];
  for (const token of objects.values()) {
    const set = token.type === "token" && token.pinnedTo && !changed.has(token.id) && changed.get(token.pinnedTo);
    const host = set && objects.get(token.pinnedTo);
    if (!host || (!set.deleted && !PLACES.some(field => field in set))) {
      continue;
    }
    if (set.deleted) {
      more.push({ id: token.id, set: { deleted: true } });
      continue;
    }
    const after = { ...boundsOf(host), ...Object.fromEntries(PLACES.filter(field => field in set).map(field => [field, set[field]])) };
    const [middleX, middleY] = middleOf(token);
    more.push({ id: token.id, set: { x: Math.round(after.x + (middleX - host.x) / host.width * after.width - token.width / 2),
      y: Math.round(after.y + (middleY - host.y) / host.height * after.height - token.height / 2) } });
  }
  return more;
}
