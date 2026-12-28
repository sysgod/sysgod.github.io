// Colours of the board in the light and in the dark, and which letters can be read on them.
import { PALETTE } from "./names.mjs";

export const THEMES = {
  light: { board: "#f4f5f7", dot: "#d3d7dd", ink: "#1f2329", muted: "#667080", sheet: "#ffffff", sheetLine: "#cfd4db", card: "#ffffff",
    accent: "#257de0" },
  dark: { board: "#17181b", dot: "#2f3238", ink: "#eceef1", muted: "#a0a7b1", sheet: "#1f2125", sheetLine: "#3a3e46", card: "#26292e",
    accent: "#4c9ff0" },
};
export const DARK_LETTERS = "#1f2329";
export const LIGHT_LETTERS = "#ffffff";

export function fillColor(name) {
  return PALETTE[name] ? PALETTE[name].fill : name;
}

export function strongColor(name, theme) {
  const isLight = theme === THEMES.light;
  if (!name || (name === "black" && !isLight) || (name === "white" && isLight)) {
    return theme.ink;
  }
  return PALETTE[name] ? PALETTE[name].strong : name;
}

export function lettersOn(color) {
  const [red, green, blue] = [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16));
  return red * 0.299 + green * 0.587 + blue * 0.114 > 140 ? DARK_LETTERS : LIGHT_LETTERS;
}

export function borderOf(color) {
  const parts = [1, 3, 5].map(start => Math.round(parseInt(color.slice(start, start + 2), 16) * 0.62));
  return `#${parts.map(part => part.toString(16).padStart(2, "0")).join("")}`;
}
