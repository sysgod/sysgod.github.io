// Block "prototypes": how its types are drawn on the board: the sheet with the screens, a screen, a part of it, a page HTML.
import { fillColor, lettersOn } from "./colors.mjs";
import { statePlate } from "./formats.mjs";
import { roundedPath } from "./geometry.mjs";
import { badges } from "./parts.mjs";
import { deviceOf, viewOf } from "./proto_devices.mjs";
import { drawPart } from "./proto_draw.mjs";
import { iconParts } from "./proto_icons.mjs";
import { cellsOf, letterOf, PARTS } from "./proto_parts.mjs";
import { firstScreen, linksOf, placeScreens, screensOf } from "./proto_screens.mjs";
import { prototypeOf, skinMark, skinOf } from "./proto_skins.mjs";
import { circle, roundedBox } from "./shapes.mjs";
import { wrapClamped } from "./text.mjs";

const countOf = count => `${count} ${count % 10 === 1 && count % 100 !== 11 ? "экран" : [2, 3, 4].includes(count % 10)
  && ![12, 13, 14].includes(count % 100) ? "экрана" : "экранов"}`;

// ---------------------------------------------------------------- the sheet

function layoutSheet(object, objects) {
  const { scale } = placeScreens(object, objects || new Map());
  return { width: object.width, height: object.height, scale, spots: [{ kind: "title", key: "title", field: "text", x: object.x + 50 * scale,
    y: object.y + 12 * scale, width: Math.min(700 * scale, object.width - 100 * scale), height: 42 * scale, text: object.text || "",
    size: 26 * scale, bold: true, align: "left" }] };
}

// Under the screens: a link is seen between them and comes out at the very height of what leads there.
function linkPath({ part, index, from, to }, number, scale) {
  const cell = index >= 0 ? cellsOf(part)[index] : null;
  const box = cell || part;
  const startY = Math.max(from.y, Math.min(from.y + from.height, box.y + box.height / 2));
  const step = (10 + number % 6 * 12) * scale;
  const goalY = Math.min(to.y + to.height * 0.5, to.y + (90 + number % 5 * 34) * scale);
  const isNear = to.x > from.x + from.width && to.x - from.x - from.width < 260 * scale && to.y < from.y + from.height && to.y + to.height > from.y;
  if (from.id === to.id) {
    return null;
  }
  if (isNear) {
    const middle = from.x + from.width + (to.x - from.x - from.width) * (0.35 + number % 4 * 0.1);
    return [[from.x + from.width, startY], [middle, startY], [middle, goalY], [to.x - 14 * scale, goalY]];
  }
  const out = from.x + from.width + 24 * scale + step * 0.5;
  const into = to.x - 34 * scale - step * 0.4;
  const low = Math.max(from.y + from.height, to.y < from.y + from.height ? to.y + to.height : 0) + 16 * scale + step * 0.45;
  return [[from.x + from.width, startY], [out, startY], [out, low], [into, low], [into, goalY], [to.x - 14 * scale, goalY]];
}

function linkParts(object, objects, theme, scale) {
  return linksOf(object, objects).flatMap((link, number) => {
    const points = linkPath(link, number, scale);
    if (!points) {
      return [];
    }
    const [x, y] = points.at(-1);
    return [{ path: roundedPath(points, 16 * scale), stroke: theme.accent, strokeWidth: 3 * scale },
      { path: circle(...points[0], 6 * scale), fill: theme.accent },
      { path: `M${x + 6 * scale} ${y}l${-16 * scale} ${-9 * scale}v${18 * scale}z`, fill: theme.accent }];
  });
}

function drawSheet(object, { theme, objects }, { scale }) {
  const { x, y, width, height } = object;
  const screens = screensOf(object, objects);
  const pad = 56 * scale;
  const plate = statePlate(object, x + width - pad, y + 18 * scale);
  const parts = [{ path: roundedBox(x, y, width, height, 18 * scale), fill: theme.sheetLine, opacity: 0.45, stroke: theme.sheetLine, strokeWidth: 2 },
    ...plate.parts];
  const title = `${object.text || "Прототип"} · ${countOf(screens.length)}`;
  parts.push({ lines: [{ text: wrapClamped(title, width - pad * 2 - plate.width, 26 * scale, 1, true)[0], x: x + pad, y: y + 44 * scale }],
    size: 26 * scale, bold: true, color: theme.ink, anchor: "start" });
  if (!object.hidesLinks) {
    parts.push(...linkParts(object, objects, theme, scale));
  }
  const start = firstScreen(object, objects);
  screens.forEach((screen, index) => {
    const { bezel, letters } = deviceOf(screen);
    const size = 20 * letters;
    parts.push({ path: roundedBox(screen.x - bezel, screen.y - bezel, screen.width + bezel * 2, screen.height + bezel * 2, bezel * 2.6),
      fill: "#23272f", stroke: theme.sheetLine, strokeWidth: 2 });
    const isStart = start?.id === screen.id && screens.length > 1;
    const left = screen.x + (isStart ? size * 1.3 : 0);
    if (isStart) {
      parts.push({ path: `M${screen.x + 2} ${screen.y - bezel - size * 1.3}l${size * 0.8} ${size * 0.45}l${-size * 0.8} ${size * 0.45}z`,
        fill: theme.accent });
    }
    parts.push({ lines: [{ text: wrapClamped(`${index + 1}. ${screen.text || "Без названия"}`, screen.width - (left - screen.x), size, 1)[0], x: left,
      y: screen.y - bezel - size * 0.6 }], size, color: theme.ink, anchor: "start" });
  });
  if (!screens.length) {
    parts.push({ lines: [{ text: "Здесь пока нет экранов.", x: x + width / 2, y: y + height / 2 }, { text: "Добавьте плюсом", x: x + width / 2,
      y: y + height / 2 + 30 }], size: 22, color: theme.muted, anchor: "middle" });
  }
  return parts;
}

const describeSheet = (object, objects) => screensOf(object, objects || new Map()).map((screen, index) => `${index + 1}. ${screen.text || "без названия"}`);

// ---------------------------------------------------------------- a screen and its parts

function drawScreen(object, { objects }) {
  const skin = skinOf(prototypeOf(object, objects));
  const ground = object.color ? fillColor(object.color) : skin.ground;
  const parts = [{ path: `M${object.x} ${object.y}h${object.width}v${object.height}h${-object.width}z`, fill: ground }];
  if (object.file) {
    parts.push({ picture: object.file, x: object.x, y: object.y, width: object.width, height: object.height, isCover: true });
  }
  const seen = viewOf(object).height;
  const thick = deviceOf(object).letters * 2;
  for (let line = seen; line < object.height - 1; line += seen) {
    parts.push({ path: `M${object.x} ${object.y + line}h${object.width}`, stroke: lettersOn(ground), strokeWidth: thick, dash: "dash", opacity: 0.35 });
  }
  return parts;
}

// What leads somewhere has a mark at its edge; where to is shown by the line under the screens.
function goalMarks(object, theme) {
  const side = Math.max(16, letterOf(object) * 1.1);
  const mark = ({ x, y, width, height }, goal) => [{ path: circle(x + width, y + height / 2, side / 2), fill: theme.accent, stroke: "#ffffff",
    strokeWidth: side / 12 }, ...iconParts(goal === "back" ? "back" : "next", x + width - side * 0.38, y + height / 2 - side * 0.38, side * 0.76, "#ffffff",
    { thick: 3 })];
  return [...(object.goTo ? mark(object, object.goTo) : []),
    ...cellsOf(object).flatMap((cell, index) => (object.goItems?.[index] ? mark(cell, object.goItems[index]) : []))];
}

function drawOnBoard(object, { objects, theme }) {
  const prototype = prototypeOf(object, objects);
  return [...drawPart(object, skinOf(prototype)), ...(prototype?.hidesLinks ? [] : goalMarks(object, theme)), ...badges(object)];
}

const describePart = object => [`${PARTS[object.piece]?.label || object.piece}${object.text ? `: ${object.text}` : ""}`,
  ...(object.partItems || []).map(entry => `- ${entry.split("|").filter(Boolean).join(", ")}`)];

// ---------------------------------------------------------------- a page HTML

const sizeWords = bytes => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1).replace(".", ",")} МБ` : `${Math.max(1, Math.round((bytes || 0) / 1024))} КБ`);

function drawPage(object, { theme }) {
  const { x, y, width, height } = object;
  const bar = Math.min(34, height * 0.25);
  const say = (text, down, size, look = {}) => ({ lines: [{ text: wrapClamped(text, width - 32, size, 1, look.bold)[0], x: x + width / 2, y: y + down }],
    size, color: theme.muted, anchor: "middle", ...look });
  const middle = bar + (height - bar) / 2;
  const side = Math.min(width, height) * 0.16;
  return [{ path: roundedBox(x, y, width, height, 10), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 },
    { path: `M${x} ${y + bar}h${width}`, stroke: theme.sheetLine, strokeWidth: 1.5 },
    { path: [0, 1, 2].map(index => circle(x + 18 + index * 16, y + bar / 2, 4.5)).join(""), fill: theme.sheetLine },
    { path: circle(x + width / 2, y + middle - side * 0.9, side), fill: theme.accent, opacity: 0.16 },
    { path: `M${x + width / 2 - side * 0.3} ${y + middle - side * 1.4}l${side * 0.85} ${side * 0.5}l${-side * 0.85} ${side * 0.5}z`, fill: theme.accent },
    say(object.text || "Страница", middle + side * 0.6 + 12, 18, { bold: true, color: theme.ink }),
    say(object.pageFrom ? `Прислал ${object.pageFrom}` : "Страница HTML", middle + side * 0.6 + 34, 14),
    say(`${sizeWords(object.pageBytes)}, откроется в закрытой рамке`, middle + side * 0.6 + 54, 13), ...badges(object)];
}

export const PROTOTYPES_LOOKS = {
  types: {
    prototype: { layout: layoutSheet, draw: drawSheet, describe: describeSheet, depends: (_, objects) => objects?.revision, isFreeSize: true },
    screen: { draw: drawScreen, depends: skinMark },
    part: { draw: drawOnBoard, depends: (object, objects) => `${skinMark(object, objects)}|${!!prototypeOf(object, objects)?.hidesLinks}`,
      describe: describePart },
    page: { draw: drawPage, describe: object => [`Страница HTML: ${object.text || "без названия"}${object.pageFrom ? `, прислал ${object.pageFrom}` : ""}`],
      tip: () => "Двойное нажатие откроет страницу здесь" },
  },
};
