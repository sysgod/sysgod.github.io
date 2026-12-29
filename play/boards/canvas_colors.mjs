// Colours beyond the eleven named ones in every panel of colours: 24 for stickies, five shades of each, the own colours of the board that
// everybody on it sees. A leaf: look_menus.mjs imports it.
import { dropColor, isOwnColor, keepColor, ownColors } from "./shared/board_settings.mjs";
import { MORE_STICKIES, SHADES } from "./shared/shades.mjs";
import { element } from "./dom.mjs";

let store = null;
const opened = new Set();   // names of the rows whose shades stand open
const MOST_ROWS = 8;
let shown = [];             // a panel may have several rows: a colour gone from one goes from all

export const useStore = next => {
  store = next;
};

const isGiven = color => Object.hasOwn(MORE_STICKIES, color) || SHADES.some(({ shades }) => shades.some(shade => shade.color === color));

// Colours that are always in the panel are not kept once more. Remembering is no step of its own to undo.
export function rememberColor(color) {
  const change = store?.canEdit && isOwnColor(color) && !isGiven(String(color).toLowerCase())
    && keepColor(store.objects, color, Date.now());
  change && store.edit([change], { isUndoable: false });
}

const swatch = (color, label, current, name, run) => element("button", { type: "button", class: "swatch", title: label, "aria-label": label,
  "aria-pressed": String(color === current), [`data-${name}`]: color, style: `--swatch: ${color}`, onclick: () => run(color) });

// The row under the usual colours. isSticky: the 24 of the stickies stand open.
export function moreColors({ current = "", name = "color", isSticky = false, run }) {
  const box = element("div", { class: "morecolors" });
  const fill = () => {
    const isOpen = opened.has(name);
    const own = store ? ownColors(store.objects) : [];
    const drop = color => {
      const change = dropColor(store.objects, color);
      change && store.edit([change]);
      shown = shown.filter(row => row.box.isConnected);
      shown.forEach(row => row.fill());
    };
    box.replaceChildren(...[
      isSticky ? element("div", { class: "swatches", role: "group", "aria-label": "Ещё цвета стикеров" },
        Object.entries(MORE_STICKIES).map(([color, label]) => swatch(color, label, current, name, run))) : null,
      own.length ? element("div", { class: "swatches ownrow", role: "group", "aria-label": "Свои цвета доски" }, own.map(({ color }) =>
        element("span", { class: "ownswatch" }, swatch(color, `Свой цвет ${color}`, current, name, run),
          store.canEdit ? element("button", { type: "button", class: "dropcolor", title: `Убрать ${color} из палитры`,
            "aria-label": `Убрать ${color} из палитры`, "data-drop": color, onclick: () => drop(color) }, "×") : null))) : null,
      element("button", { type: "button", class: "ghost small", "aria-expanded": String(isOpen), "data-look": `${name}_shades`,
        onclick: () => {
          isOpen ? opened.delete(name) : opened.add(name);
          fill();
        } }, isOpen ? "Спрятать оттенки" : "Оттенки"),
      isOpen ? element("div", { class: "shades", role: "group", "aria-label": "Оттенки" }, SHADES.flatMap(({ shades }) =>
        shades.map(shade => swatch(shade.color, shade.label, current, name, run)))) : null,
    ].filter(Boolean));
  };
  shown = [...shown.slice(1 - MOST_ROWS), { box, fill }];
  fill();
  return box;
}
