// A bundle: things under one name that go as one block. What lies in it stands in rows by itself; the width says how many stand in a row.
// The things keep the number of the bundle in `frame`, as the things on a frame do. Used by the page and the service.
import { BOARD_RULES, createObject, topLayer } from "./objects.mjs";
import { boundsOf, uniteBounds } from "./geometry.mjs";

export const HELD = ["sticky", "shape", "text", "picture", "sticker", "card", "link", "wiki"];
export const BUNDLE_HEAD = 56;
export const BUNDLE_PADDING = 20;
const EMPTY = 180;
const MOST_ACROSS = 6;

const { gap: GAP } = BOARD_RULES;
export const mayLieInBundle = object => HELD.includes(object.type);
export const membersOf = (bundle, objects) => [...objects.values()].filter(object => object.frame === bundle.id && mayLieInBundle(object)
  && !object.deleted);

const cellOf = members => ({ width: Math.max(EMPTY, ...members.map(member => member.width)),
  height: Math.max(EMPTY / 3, ...members.map(member => member.height)) });
const widthFor = (across, cell) => across * (cell.width + GAP) - GAP + BUNDLE_PADDING * 2;

// By rows, as people read. A thing let go over another one stands before it or after it, by the side it was let go on.
function inOrder(members, bundle, cell) {
  const top = bundle.y + BUNDLE_HEAD;
  const places = members.map(member => ({ member, row: Math.floor((member.y + member.height / 2 - top) / (cell.height + GAP)),
    x: member.x + member.width / 2 }));
  return places.sort((first, second) => first.row - second.row || first.x - second.x || (first.member.id < second.member.id ? -1 : 1))
    .map(({ member }) => member);
}

// The changes that put everything in its place. across: how many in a row; without it the width of the bundle tells.
export function packBundle(bundle, members, { across = 0 } = {}) {
  const cell = cellOf(members);
  const room = Math.floor((bundle.width - BUNDLE_PADDING * 2 + GAP) / (cell.width + GAP));
  const columns = Math.max(1, across || room);
  const changes = inOrder(members, bundle, cell).map((member, index) => ({ id: member.id, set: {
    x: Math.round(bundle.x + BUNDLE_PADDING + (index % columns) * (cell.width + GAP)),
    y: Math.round(bundle.y + BUNDLE_HEAD + Math.floor(index / columns) * (cell.height + GAP)) } }))
    .filter(({ id, set }) => members.some(member => member.id === id && (member.x !== set.x || member.y !== set.y)));
  const rows = Math.max(1, Math.ceil(members.length / columns));
  const width = Math.max(across ? 0 : bundle.width, widthFor(across || 1, cell));
  const height = BUNDLE_HEAD + rows * (cell.height + GAP) - GAP + BUNDLE_PADDING;
  return { changes, size: { width: Math.round(width), height: Math.round(height) } };
}

const sizeChange = (bundle, { width, height }) => (bundle.width === width && bundle.height === height ? []
  : [{ id: bundle.id, set: { width, height } }]);

// A bundle around these things: { bundle, changes }. The new bundle itself is in `bundle`, not in the changes.
export function newBundle(title, members, objects, { x, y, across = 0, frame = "", color } = {}) {
  const around = uniteBounds(members.map(boundsOf)) || { x: x ?? 0, y: y ?? 0 };
  const corner = { x: Math.round(x ?? around.x - BUNDLE_PADDING), y: Math.round(y ?? around.y - BUNDLE_HEAD) };
  const columns = across || Math.min(MOST_ACROSS, Math.max(1, Math.ceil(Math.sqrt(members.length))));
  const bundle = createObject("bundle", { text: title, ...corner, z: topLayer(objects.values()) + 1, ...(frame ? { frame } : {}),
    ...(color ? { color } : {}) });
  const { changes, size } = packBundle({ ...bundle, ...corner }, members, { across: columns });
  const placed = new Map(changes.map(({ id, set }) => [id, set]));
  return { bundle: { ...bundle, ...size },
    changes: members.map(({ id }) => ({ id, set: { frame: bundle.id, ...(placed.get(id) || {}) } })) };
}

// Sorted groups (cluster.mjs) as bundles side by side: { bundles, changes, width, height }.
export function bundlesOf(groups, objects, { x, y, frame = "" }) {
  const made = [];
  let left = x;
  for (const [title, notes] of groups) {
    const one = newBundle(title, notes, objects, { x: left, y, across: Math.min(3, Math.ceil(notes.length / 4)), frame });
    one.bundle.z += made.length;
    made.push(one);
    left += one.bundle.width + GAP * 2;
  }
  return { bundles: made.map(({ bundle }) => bundle), changes: made.flatMap(({ changes }) => changes), width: left - x - GAP * 2,
    height: Math.max(0, ...made.map(({ bundle }) => bundle.height)) };
}

const MATTERS = ["frame", "x", "y", "width", "height", "deleted"];

// More changes of the same step: something came, went, moved inside or grew, or the bundle got another width.
export function followBundles(changes, objects) {
  const touched = new Map();
  const typeOf = id => objects.get(id)?.type;
  const isBundle = id => typeOf(id) === "bundle";
  for (const { id, set } of changes) {
    if (!MATTERS.some(field => field in set)) {
      continue;
    }
    if (isBundle(id) && !set.deleted) {
      touched.set(id, { ...touched.get(id), ...set });
    }
    for (const holder of [objects.get(id)?.frame, set.frame]) {
      if (holder && isBundle(holder) && !touched.has(holder)) {
        touched.set(holder, {});
      }
    }
  }
  if (!touched.size) {
    return [];
  }
  const next = new Map(objects);
  changes.forEach(({ id, set }) => next.set(id, { ...next.get(id), id, ...set }));
  return [...touched].filter(([id]) => !next.get(id).deleted).flatMap(([id, set]) => {
    const [bundle, before] = [next.get(id), objects.get(id)];
    const members = membersOf(bundle, next);
    // Made taller and not wider: as many in a row as this height needs.
    const isTaller = set.height !== undefined && set.height !== before.height && (set.width === undefined || set.width === before.width);
    const rows = isTaller ? Math.max(1, Math.round((bundle.height - BUNDLE_HEAD) / (cellOf(members).height + GAP))) : 0;
    const { changes: places, size } = packBundle(bundle, members, { across: rows ? Math.max(1, Math.ceil(members.length / rows)) : 0 });
    return [...places, ...sizeChange(bundle, size)];
  });
}
