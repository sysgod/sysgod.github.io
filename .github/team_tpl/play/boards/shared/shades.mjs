// More colours than the eleven named ones: stickies of 24 colours and five shades of every named colour. A shade is written as its number
// (#rrggbb), so older boards and programs need to know nothing about it.
import { PALETTE } from "./names.mjs";

// Together with the eleven of the palette they make 24.
export const MORE_STICKIES = { "#fff3bf": "Лимонный", "#ffd43b": "Подсолнечный", "#ffd8a8": "Персиковый", "#ff922b": "Мандариновый",
  "#ff8787": "Коралловый", "#f783ac": "Малиновый", "#eebefa": "Сиреневый", "#b197fc": "Лавандовый", "#91a7ff": "Васильковый",
  "#4dabf7": "Небесный", "#63e6be": "Мятный", "#69db7c": "Травяной", "#d8f5a2": "Салатовый" };

const LEVELS = [["очень светлый", 0.72], ["светлый", 0.4], ["обычный", 0], ["тёмный", -0.28], ["очень тёмный", -0.55]];
const channels = color => [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16));
const hex = parts => `#${parts.map(part => Math.round(part).toString(16).padStart(2, "0")).join("")}`;

// share > 0 goes to white, share < 0 to black.
export const shaded = (color, share) => hex(channels(color).map(part => (share > 0 ? part + (255 - part) * share : part * (1 + share))));

// Rows of five for each named colour that has shades; white and black are the ends of the gray row.
export const SHADES = Object.entries(PALETTE).filter(([name]) => !["white", "black"].includes(name)).map(([name, { label, strong }]) => ({
  name, label, shades: LEVELS.map(([words, share]) => ({ color: shaded(strong, share), label: `${label}, ${words}` })) }));
