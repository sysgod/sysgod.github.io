// Layers of a board: sheets that lie one over another, each with a name; a sheet can be hidden or closed for changes for everybody.
// A layer is an object without a place. Things without the field `layer` lie on the main one, whose place in the pile is 0.
import { remembered } from "./board_settings.mjs";

export const MAIN = "";
export const MOST_LAYERS = 50;
export const MAIN_NAME = "Основной";

// Bottom first. The main layer is always there; it gets an object of its own only when somebody hides, closes or renames it.
export function layersOf(objects) {
  return remembered("layers", objects, () => {
    const made = [];
    let main = null;
    for (const object of objects.values()) {
      if (object.type === "layer") {
        if (object.isMain) {
          main = main && main.id < object.id ? main : object;
        } else {
          made.push(object);
        }
      }
    }
    const list = made.map(({ id, text, place = 1, hidden, locked }) => ({ id, name: text || "Слой", place, isHidden: !!hidden,
      isLocked: !!locked }));
    list.push({ id: MAIN, own: main?.id || "", name: main?.text || MAIN_NAME, place: 0, isHidden: !!main?.hidden,
      isLocked: !!main?.locked });
    return list.sort((first, second) => first.place - second.place || (first.id < second.id ? -1 : 1));
  }, { isRare: true });
}

const statesOf = objects => remembered("layer states", objects, () => {
  const list = layersOf(objects);
  return { isPlain: list.length === 1 && !list[0].isHidden && !list[0].isLocked, main: list.find(layer => layer.id === MAIN),
    ranks: new Map(list.map((layer, index) => [layer.id, { ...layer, rank: index }])) };
}, { isRare: true });

// The layer an object lies on. The layer may be gone while the thing is still here: then it lies on the main one.
export function layerOf(object, objects) {
  const { ranks, main } = statesOf(objects);
  return ranks.get(object.layer || MAIN) || main;
}

const isOutOfLayers = object => object.type === "layer" || object.type === "settings" || object.type === "comment"
  || object.type === "reply";

export function isLayerHidden(object, objects) {
  return !statesOf(objects).isPlain && !isOutOfLayers(object) && layerOf(object, objects).isHidden;
}

export function isLayerLocked(object, objects) {
  return !statesOf(objects).isPlain && !isOutOfLayers(object) && layerOf(object, objects).isLocked;
}

// The order in which things are painted: first by layers, inside of one layer as always.
export function layerOrder(objects, usual) {
  const { ranks, isPlain } = statesOf(objects);
  if (isPlain || ranks.size === 1) {
    return usual;
  }
  const { rank: middle } = ranks.get(MAIN);
  const rankOf = object => (ranks.get(object.layer || MAIN)?.rank ?? middle);
  return (first, second) => rankOf(first) - rankOf(second) || usual(first, second);
}

// The pile in a new order (ids, bottom first): the main layer keeps the place 0, the others stand around it.
export function reorderChanges(objects, ids) {
  const middle = ids.indexOf(MAIN);
  return ids.map((id, index) => ({ id, set: { place: index - middle } }))
    .filter(({ id, set }) => id !== MAIN && layersOf(objects).find(layer => layer.id === id)?.place !== set.place);
}
