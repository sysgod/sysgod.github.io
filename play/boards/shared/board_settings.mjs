// What a whole board keeps for everybody: its ground, its own colours. One object without a place, so it is saved, undone, copied and told
// to the others like any other object. A leaf: rules, view and panels may import it.
import { PALETTE } from "./names.mjs";

// The same number on every board: two people who set something at the same moment write into one object.
export const SETTINGS_ID = "o_5e7700000001";
export const MOST_OWN_COLORS = 40;
const OWN_COLOR = /^cell\.(k[0-9a-f]{6})\.color$/;
const NOTHING = Object.freeze({});
const memory = new WeakMap();

// Counted once for every state of the board: the map of objects says how often it has changed. isRare: it hangs only on layers and
// settings,
// and an open page tells their changes apart (store.mjs), so a drag on a large board does not look through all of it in every frame.
export function remembered(kind, objects, count, { isRare = false } = {}) {
  const isTold = isRare && objects.rareRevision !== undefined;
  const [revision, size] = isTold ? [objects.rareRevision, 0] : [objects.revision, objects.size];
  const kinds = memory.get(objects) || memory.set(objects, new Map()).get(objects);
  const known = kinds.get(kind);
  if (known && known.revision === revision && known.size === size) {
    return known.value;
  }
  const value = count();
  kinds.set(kind, { revision, size, value });
  return value;
}

export function settingsOf(objects) {
  const usual = objects.get(SETTINGS_ID);
  // A board put together from a template has other numbers.
  return usual || remembered("settings", objects, () => [...objects.values()].find(object => object.type === "settings"), { isRare: true })
    || NOTHING;
}

// set: fields of the settings. Returns the change that writes them, whether the board had settings or not.
export function settingsChange(objects, set) {
  const known = settingsOf(objects);
  return known.id ? { id: known.id, set } : { id: SETTINGS_ID, set: { type: "settings", ...set } };
}

// Own colours of the board, the newest last. Each is a field of its own, so two people add two colours.
export const ownColors = objects => Object.entries(settingsOf(objects)).filter(([field, value]) => OWN_COLOR.test(field) && value)
  .map(([field, value]) => ({ field, color: value, at: settingsOf(objects)[field.replace(/color$/, "at")] || 0 }))
  .sort((first, second) => first.at - second.at);

export const isOwnColor = color => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) && !Object.hasOwn(PALETTE, color);

// The change that remembers a colour; null when it is there already or there is no more room.
export function keepColor(objects, color, now) {
  const code = String(color).toLowerCase();
  const known = ownColors(objects);
  if (!isOwnColor(code) || known.some(entry => entry.color === code)) {
    return null;
  }
  const oldest = known.length >= MOST_OWN_COLORS ? { [known[0].field]: null, [known[0].field.replace(/color$/, "at")]: null } : {};
  const key = `k${code.slice(1)}`;
  return settingsChange(objects, { ...oldest, [`cell.${key}.color`]: code, [`cell.${key}.at`]: now });
}

export const dropColor = (objects, color) => {
  const known = ownColors(objects).find(entry => entry.color === String(color).toLowerCase());
  return known ? settingsChange(objects, { [known.field]: null, [known.field.replace(/color$/, "at")]: null }) : null;
};
