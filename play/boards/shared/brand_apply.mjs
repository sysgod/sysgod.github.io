// The style of the studio put on things of a board: plain fields only (color, textColor, font, strokeColor), nothing of the style stays
// inside of them, so every thing may be painted by hand afterwards.
import { fillColor, strongColor, THEMES } from "./colors.mjs";
import { textHeight } from "./draw.mjs";
import { isWidget, TRAITS } from "./objects.mjs";

// colors: [{ name, color }]; the roles name what the colour is for. fonts are keys of FONTS.
export const EMPTY_LOOK = { colors: [], title: "", text: "", back: "", line: "", titleFont: "sans", textFont: "sans" };
export const ROLES = { title: "Заголовки", text: "Текст", back: "Фон рамок и слайдов", line: "Линии и границы" };
export const LARGE_LETTERS = 26;
// A thing of these colours has no colour of its own: it stays plain.
const PLAIN = ["", "white", "black", "gray", "#ffffff", "#000000"];
const INNER_COLOR = /^(paint\..+|style\..+\.color)$/;

const plainly = color => String(color || "").toLowerCase();

// Every colour of the chosen things gets its own colour of the style, in the order they are met; more colours than the style has go round.
function colorsFor(style, things) {
  const own = style.colors.map(({ color }) => plainly(color));
  const met = new Map();
  let next = 0;
  const take = color => {
    const key = plainly(color);
    if (PLAIN.includes(key) || own.includes(key) || !own.length) {
      return color;
    }
    if (!met.has(key)) {
      met.set(key, style.colors[next % own.length].color);
      next += 1;
    }
    return met.get(key);
  };
  // From the top left as a page is read: the order in which the things came from the server says nothing to anybody.
  things.filter(object => object.color && !["frame", "text", "connector"].includes(object.type))
    .sort((first, second) => (first.y || 0) - (second.y || 0) || (first.x || 0) - (second.x || 0) || (first.id < second.id ? -1 : 1))
    .forEach(object => take(object.color));
  return take;
}

const isTitle = object => (object.textSize || 0) >= LARGE_LETTERS;

function lookOf(object, style, take) {
  const set = {};
  const font = isTitle(object) ? style.titleFont : style.textFont;
  const letters = isTitle(object) ? style.title || style.text : style.text;
  if (object.type === "frame") {
    set.color = style.back || object.color;
    return set;
  }
  if (object.type === "connector" || object.type === "pen") {
    return style.line && object.type === "connector" ? { color: style.line } : {};
  }
  if (TRAITS.pictured.includes(object.type) || ["comment", "reply", "sticker"].includes(object.type)) {
    return set;
  }
  set.font = font === "sans" ? null : font;
  if (object.type === "text") {
    set.color = letters || object.color;
    set.textColor = null;
    // Other letters take another place.
    return set.font === (object.font ?? null) ? set : { ...set, height: textHeight({ ...object, font: set.font || undefined }) };
  }
  if (object.color) {
    set.color = take(object.color);
  }
  if (object.type === "shape") {
    set.strokeColor = style.line || object.strokeColor;
    // On a painted shape the letters choose themselves, dark or light, so that they can be read.
    set.textColor = PLAIN.includes(plainly(object.color)) ? letters || null : null;
  } else if (object.type === "doc") {
    set.textColor = style.text || null;
  }
  if (isWidget(object)) {
    Object.keys(object).filter(name => INNER_COLOR.test(name)).forEach(name => {
      set[name] = take(object[name]);
    });
  }
  return set;
}

// -> changes of the things that look different after it. Locked things stay as they are.
export function brandChanges(look, things) {
  const style = { ...EMPTY_LOOK, ...look };
  const free = things.filter(object => !object.locked);
  const take = colorsFor(style, free);
  return free.map(object => ({ id: object.id, set: Object.fromEntries(Object.entries(lookOf(object, style, take))
    .filter(([name, value]) => (object[name] ?? null) !== (value ?? null) && value !== undefined)) }))
    .filter(({ set }) => Object.keys(set).length);
}

// Words of this colour on this ground can be read: 3 for large letters, 4.5 for small ones (WCAG).
export function contrastOf(letters, ground) {
  const shine = color => {
    const [red, green, blue] = [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16) / 255)
      .map(value => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return red * 0.2126 + green * 0.7152 + blue * 0.0722;
  };
  const [first, second] = [shine(strongColor(letters, THEMES.light)), shine(fillColor(ground || "white"))].sort((one,
    other) => other - one);
  return (first + 0.05) / (second + 0.05);
}
