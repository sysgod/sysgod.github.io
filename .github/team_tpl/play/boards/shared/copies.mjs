// Copies of things with numbers of their own: lines, frames and groups between them stay between them. Used by the page and the service.
import { layerOf, layersOf, reorderChanges } from "./board_layers.mjs";
import { shiftChanges } from "./layout.mjs";
import { linksAfter } from "./proto_links.mjs";
import { changeFor, isThing, newObjectId, reactorOf, topLayer, voterOf } from "./objects.mjs";

// A copy is a new thing: nobody has voted for it yet, nobody has closed it, it is no record of the tracker.
const LEFT_BEHIND = ["author", "authorName", "created", "item", "locked", "lockedBy", "inCell"];

// objects: what lies on the board now; the copies lie over it. named: Map old id -> new id, filled for the caller.
export function copiesOf(originals, { x: shiftX, y: shiftY }, objects, named = new Map()) {
  originals.forEach(object => named.set(object.id, newObjectId()));
  const groups = new Map();
  const layer = topLayer(objects.values()) + 1;
  const copies = originals.map((original, index) => {
    const copy = Object.fromEntries(Object.entries(original)
      .filter(([name]) => !voterOf(name) && !reactorOf(name) && !LEFT_BEHIND.includes(name)));
    copy.id = named.get(original.id);
    copy.z = layer + index;
    for (const link of ["fromId", "toId", "frame", "pinnedTo"]) {
      if (copy[link]) {
        const known = named.get(copy[link]);
        if (known) {
          copy[link] = known;
        } else {
          delete copy[link];
        }
      }
    }
    // A link of a prototype stays where it led, unless the screen it leads to is copied along.
    Object.assign(copy, linksAfter(copy, named));
    if (copy.group) {
      groups.set(copy.group, groups.get(copy.group) || newObjectId());
      copy.group = groups.get(copy.group);
    }
    if (copy.groups) {
      copy.groups = copy.groups.map(group => groups.get(group) || groups.set(group, newObjectId()).get(group));
    }
    return copy;
  }).filter(copy => copy.type !== "connector" || ((copy.fromId || Number.isFinite(copy.fromX))
    && (copy.toId || Number.isFinite(copy.toX))));
  const map = new Map(copies.map(copy => [copy.id, copy]));
  shiftChanges(new Set(map.keys()), shiftX, shiftY, map).forEach(({ id, set }) => map.set(id, { ...map.get(id), ...set }));
  return [...map.values()];
}

// A layer right over another one with copies of its things. Returns { layer, changes, copies } or null when there is nothing on it.
// make(things) -> the copies, with numbers of their own.
export function copyLayerChanges(objects, id, layer, make) {
  const list = layersOf(objects);
  const source = list.find(entry => entry.id === id);
  const things = [...objects.values()].filter(object => isThing(object) && layerOf(object, objects).id === id)
    .sort((first, second) => (first.z || 0) - (second.z || 0));
  if (!source || !things.length) {
    return null;
  }
  const pile = list.map(entry => entry.id);
  pile.splice(pile.indexOf(id) + 1, 0, layer.id);
  const next = new Map(objects).set(layer.id, layer);
  const places = new Map(reorderChanges(next, pile).map(change => [change.id, change.set]));
  const copies = make(things).map(copy => ({ ...copy, layer: layer.id }));
  return { copies, changes: [changeFor({ ...layer, ...places.get(layer.id) }),
    ...[...places].filter(([entry]) => entry !== layer.id).map(([entry, set]) => ({ id: entry, set })), ...copies.map(changeFor)] };
}
