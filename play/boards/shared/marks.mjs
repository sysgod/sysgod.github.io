// A small sign for every ready colour, so stickies differ not only by colour (setting "Знаки на цветах"). Drawn in a box of 12 by 12.
import { PALETTE } from "./names.mjs";

export const COLOR_SIGNS = {
  yellow: { label: "круг", path: "M1 6a5 5 0 1 0 10 0a5 5 0 1 0 -10 0z" },
  orange: { label: "треугольник", path: "M6 1l5 10h-10z" },
  red: { label: "квадрат", path: "M1.5 1.5h9v9h-9z" },
  pink: { label: "сердце", path: "M6 11c-9 -6 -4 -12 0 -7.500c4 -4.500 9 1.500 0 7.500z" },
  violet: { label: "ромб", path: "M6 0.500l5 5.500l-5 5.500l-5 -5.500z" },
  blue: { label: "капля", path: "M6 0.500c3 4 4 5.500 4 7a4 4 0 0 1 -8 0c0 -1.500 1 -3 4 -7z" },
  teal: { label: "плюс", path: "M4.500 1h3v3.500h3.500v3h-3.500v3.500h-3v-3.500h-3.500v-3h3.500z" },
  green: { label: "лист", path: "M1 11c0 -7 3 -10 10 -10c0 7 -3 10 -10 10z" },
  gray: { label: "черта", path: "M1 4.500h10v3h-10z" },
  white: { label: "кольцо", path: "M1 6a5 5 0 1 0 10 0a5 5 0 1 0 -10 0zM3.500 6a2.500 2.500 0 1 1 5 0a2.500 2.500 0 1 1 -5 0z" },
  black: { label: "звезда",
    path: "M6 0.500l1.700 3.600l3.800 .5l-2.800 2.700l.7 3.900l-3.400 -1.900l-3.400 1.900l.7 -3.900l-2.800 -2.700l3.800 -.5z" },
};

export const signOf = color => (Object.hasOwn(PALETTE, color) ? COLOR_SIGNS[color] : null);

// The same path moved to a place on the board. Every sign is written with one M per closed line and relative steps, so only M moves.
export function signPath(color, x, y) {
  const sign = signOf(color);
  return sign ? sign.path.replace(/M([\d.]+) ([\d.]+)/g, (_, left, top) => `M${x + Number(left)} ${y + Number(top)}`) : "";
}
