// The outline a picture is cut to. The file stays whole: only what is seen changes, so a cut can be taken off at any time.
import { roundedBox, SHAPE_FORMS } from "./shapes.mjs";

export const CUTS = { ellipse: "Круг", heart: "Сердце", diamond: "Ромб", triangle: "Треугольник", pentagon: "Пятиугольник",
  hexagon: "Шестиугольник", octagon: "Восьмиугольник", star: "Звезда", cloud: "Облако", pill: "Капсула", speech: "Реплика",
  arrow: "Стрелка" };

function heart(x, y, width, height) {
  const at = (partX, partY) => `${x + width * partX} ${y + height * partY}`;
  return `M${at(0.5, 1)}C${at(0.1, 0.72)} ${at(0, 0.5)} ${at(0, 0.3)}C${at(0, 0.1)} ${at(0.14, 0)} ${at(0.28, 0)}`
    + `C${at(0.38, 0)} ${at(0.46, 0.06)} ${at(0.5, 0.16)}C${at(0.54, 0.06)} ${at(0.62, 0)} ${at(0.72, 0)}`
    + `C${at(0.86, 0)} ${at(1, 0.1)} ${at(1, 0.3)}C${at(1, 0.5)} ${at(0.9, 0.72)} ${at(0.5, 1)}z`;
}

export const cutPath = (cut, x, y, width, height) => (cut === "heart" ? heart(x, y, width, height)
  : SHAPE_FORMS[cut](x, y, width, height).path);

// The largest middle part of a picture that has the sides of the box: [left, top, wide, high] as shares, or null = the whole picture.
export function middleCrop({ width, height }, picture) {
  const [box, own] = [width / height, picture.width / picture.height];
  const [wide, high] = own > box ? [box / own, 1] : [1, own / box];
  return Math.min(wide, high) > 0.995 ? null : [(1 - wide) / 2, (1 - high) / 2, wide, high];
}

export function cutOf({ cut, radius, x, y, width, height }) {
  if (cut) {
    return cutPath(cut, x, y, width, height);
  }
  return radius ? roundedBox(x, y, width, height, Math.min(radius, width / 2, height / 2)) : undefined;
}
