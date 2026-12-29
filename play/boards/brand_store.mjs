// What the page knows about the style of the studio: asked once when a board opens, again after a change. The colours of the main style
// join every panel of colours. A leaf: panels import it, it imports no panel.
import { call, isGuest } from "./api.mjs";
import { fillColor } from "./shared/colors.mjs";
import { element } from "./dom.mjs";

const EMPTY = { styles: [], slides: [], may_keep: false };
let brand = EMPTY;
let chosen = "";

export const knownBrand = () => brand;
export const chosenStyle = () => brand.styles.find(style => style.id === chosen) || brand.styles.find(style => style.main)
  || brand.styles[0]
  || null;
export const chooseStyle = id => {
  chosen = id;
};

export async function loadBrand() {
  // A visitor by a link sees the board and nothing of the studio around it.
  brand = isGuest() ? EMPTY : await call("brand");
  return brand;
}

// The colours of the main style as one more row under the usual ones.
export function brandSwatches({ current = "", name = "color", run }) {
  const main = brand.styles.find(style => style.main);
  return main?.colors.length ? element("div", { class: "swatches brandrow", role: "group", "aria-label": `Цвета стиля «${main.name}»` },
    main.colors.map(({ name: label, color }) => element("button", { type: "button", class: "swatch", title: `${label}, ${main.name}`,
      "aria-label": label, "aria-pressed": String(color === current), "data-brand": color, [`data-${name}`]: color,
      style: `--swatch: ${fillColor(color)}`, onclick: () => run(color) }))) : null;
}
