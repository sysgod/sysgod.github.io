// All shapes to choose from: a search by name, the kits a person has chosen to see, own kits (spec BD-03 §21). Rare kits stay out of sight
// until somebody asks for them; the search always looks through all of them.
import { SHAPE_KITS } from "./shared/objects.mjs";
import { findShapes, lookOfShape } from "./shared/shape_names.mjs";
import { svgFromShape } from "./shared/svg_shape.mjs";
import { call, isGuest } from "./api.mjs";
import { element, iconButton } from "./dom.mjs";

const KEY = "boards.shapekits";
const FOUND_MOST = 120;
export const NO_OUTLINE = { outline: null, outlineLines: null, outlineMarks: null };
// For a tool nothing is said about an outline instead of taking it away.
export const toolLook = look => Object.fromEntries(Object.entries(look).map(([name, value]) => [name, value ?? undefined]));
const isUsual = kit => !SHAPE_KITS[kit].isRare;
export const listedKits = () => Object.entries(SHAPE_KITS).filter(([, kit]) => !kit.isHidden);

export function shownKits() {
  let chosen = {};
  try {
    chosen = JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    // A private window: the usual kits are shown.
  }
  return new Set(listedKits().map(([name]) => name).filter(name => chosen[name] ?? isUsual(name)));
}

export function showKit(name, isOn) {
  const shown = shownKits();
  const all = Object.fromEntries(listedKits().map(([kit]) => [kit, kit === name ? isOn : shown.has(kit)]));
  localStorage.setItem(KEY, JSON.stringify(all));
}

// ---------------------------------------------------------------- own kits, read once and again after a change

let ownKits = null;
export const forgetKits = () => {
  ownKits = null;
};

export async function readOwnKits() {
  if (!ownKits) {
    const { kits } = await call("kits", { kind: "shapes" });
    ownKits = await Promise.all(kits.map(async kit => ({ ...kit, shapes: (await call("kit", { kit: kit.id })).shapes })));
  }
  return ownKits;
}

// An outline is a checked list of path steps (svg_shape.mjs), shown as a picture, so nothing of a foreign file gets into the page.
export function ownFace(shape, side = 28) {
  const scale = side / Math.max(shape.width, shape.height);
  const svg = svgFromShape({ ...shape, width: Math.max(4, shape.width * scale), height: Math.max(4, shape.height * scale) });
  return element("img", { class: "ownface", alt: "", src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` });
}

const ownFields = ({ name: _, ...drawn }) => ({ shape: "own", ...NO_OUTLINE, ...drawn });

// ---------------------------------------------------------------- the panel

// run(shape, fields): what is chosen and the fields it needs. face(name) draws a ready shape, title(words) heads a kit.
export function shapeShelf(current, run, { face, title }) {
  const tile = (shape, name) => element("button", { type: "button", class: "tool", title: name, "aria-label": name, "data-shape": shape,
    "aria-pressed": String(shape === current), onclick: () => run(shape, { ...NO_OUTLINE, ...lookOfShape(shape) }) }, face(shape));
  const ownTile = shape => element("button", { type: "button", class: "tool", title: shape.name, "aria-label": shape.name,
    "data-ownshape": shape.name,
    onclick: () => run("own", ownFields(shape)) }, ownFace(shape));
  const list = element("div", { class: "shapelist" });
  const words = element("input", { type: "search", placeholder: "Найти: база, шлюз, Lambda", "aria-label": "Найти фигуру",
    "data-action": "shape-search",
    oninput: () => fill() });
  let isChoosing = false;
  const kitsButton = iconButton("rows", "Какие наборы показывать", () => {
    isChoosing = !isChoosing;
    kitsButton.setAttribute("aria-pressed", String(isChoosing));
    fill();
  }, { "data-action": "shape-kits", "aria-pressed": "false" });
  const chooser = () => {
    const shown = shownKits();
    return [title("Какие наборы показывать"), ...listedKits().map(([name, { label, shapes }]) => {
      const input = element("input", { type: "checkbox", checked: shown.has(name), "data-kit": name, onchange: () => showKit(name,
        input.checked) });
      return element("label", { class: "check" }, input, element("span", {}, `${label}: ${Object.keys(shapes).length}`));
    })];
  };
  const kits = () => {
    const shown = shownKits();
    return listedKits().filter(([name]) => shown.has(name)).flatMap(([name, { label, shapes }]) => [title(label),
      element("div", { class: "lookrow", "data-kitrow": name }, Object.entries(shapes).map(([shape, words_]) => tile(shape, words_)))]);
  };
  const own = element("div", { "data-part": "own-shapes" });
  const fillOwn = async query => {
    try {
      const mine = isGuest() ? [] : await readOwnKits();
      const fits = shape => query.every(word => shape.name.toLowerCase().includes(word));
      own.replaceChildren(...mine.map(kit => ({ ...kit, shapes: kit.shapes.filter(fits) })).filter(kit => kit.shapes.length)
        .flatMap(kit => [title(kit.name), element("div", { class: "lookrow" }, kit.shapes.map(ownTile))]));
    } catch {
      own.replaceChildren();
    }
  };
  const fill = () => {
    const query = words.value.trim();
    if (isChoosing) {
      list.replaceChildren(...chooser());
      return;
    }
    const found = query ? findShapes(query, { limit: FOUND_MOST }) : [];
    list.replaceChildren(...(!query ? kits() : found.length
      ? [element("div", { class: "lookrow" }, found.map(({ shape, name }) => tile(shape, name)))]
      : [element("p", { class: "empty" }, "Среди готовых такой нет")]), own);
    fillOwn(query.toLowerCase().split(/\s+/).filter(Boolean));
  };
  fill();
  return [element("div", { class: "shapehead" }, words, kitsButton), list];
}
