// A board for people who see badly or do not see: what an object is called aloud, and what on the board stands in their way.
// One source for the page (panel "Проверка доски") and for the agents (operation accessibility).
import { framesInOrder, isSolid, isThing, isWidget, PALETTE, shortText, TYPE_LABEL, votesOf } from "./objects.mjs";
import { boundsOf, centerOf, holdsPoint, routeConnector } from "./geometry.mjs";
import { borderOf, fillColor, strongColor, THEMES } from "./colors.mjs";
import { partsOf } from "./draw.mjs";

export const CONTRAST = { text: 4.5, large: 3, thing: 3 };
export const LEVELS = { error: "Мешает", warning: "Стоит поправить" };
const LARGE_LETTERS = 24;
const LARGE_BOLD = 18.66;
const SMALLEST_LETTERS = 10;
const NEEDS_NAME = ["table", "kanban", "timeline", "chart", "mindmap", "lanes", "grid", "dates", "people"];
const USUAL_FRAME_NAMES = ["", "рамка", "frame"];
const ROW = 80;

// ---------------------------------------------------------------- contrast (WCAG 2.2, 1.4.3 and 1.4.11)

function brightness(color) {
  const [red, green, blue] = [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16) / 255)
    .map(part => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

export function contrastOf(first, second) {
  const [light, dark] = [brightness(first), brightness(second)].sort((one, other) => other - one);
  return Math.round((light + 0.05) / (dark + 0.05) * 100) / 100;
}

// ---------------------------------------------------------------- names

const plural = (count, one, few, many) => {
  const lastTwo = count % 100;
  const last = count % 10;
  const word = lastTwo > 10 && lastTwo < 20 ? many : last === 1 ? one : last > 1 && last < 5 ? few : many;
  return `${count} ${word}`;
};

// What it is called, without the look: «Стикер: Идея для уровня».
export function nameAloud(object, objects) {
  const kind = TYPE_LABEL[object.type] || object.type;
  const title = kind[0].toUpperCase() + kind.slice(1);
  if (object.type === "connector") {
    const end = id => (objects.has(id) ? `«${shortText(objects.get(id), 40)}»` : "свободный конец");
    return `${title} от ${end(object.fromId)} к ${end(object.toId)}${object.text ? `: ${object.text}` : ""}`;
  }
  const words = object.alt || object.text || object.code || object.path || object.name || object.url || object.emoji || "";
  return words ? `${title}: ${words.replace(/\s+/g, " ").trim()}` : `${title} без текста`;
}

// Everything that matters about one object, in one sentence.
export function describeAloud(object, objects) {
  const all = [...objects.values()];
  const lines = all.filter(other => other.type === "connector" && (other.fromId === object.id || other.toId === object.id)).length;
  const inside = object.type === "frame" ? all.filter(other => other.frame === object.id && isSolid(other)).length : 0;
  const votes = votesOf(object);
  const comments = all.filter(other => other.type === "comment" && other.target === object.id && !other.resolved).length;
  const color = object.color && PALETTE[object.color]?.label.toLowerCase();
  return [nameAloud(object, objects), color && `цвет ${color}`, objects.has(object.frame)
    && `в рамке «${shortText(objects.get(object.frame), 40)}»`,
    object.type === "frame" && `внутри ${plural(inside, "объект", "объекта", "объектов")}`,
    object.group && "в группе", lines > 0 && plural(lines, "связь", "связи", "связей"), votes > 0
      && plural(votes, "голос", "голоса", "голосов"),
    comments > 0 && plural(comments, "открытый вопрос", "открытых вопроса", "открытых вопросов"), object.locked && "закреплён замком",
    object.hidden && "скрыт"].filter(Boolean).join(", ");
}

const inReadingOrder = list => [...list].sort((first, second) => Math.round((first.y - second.y) / ROW) || first.x - second.x);

// The board as a list: frames with what lies in them, then the rest, then the lines. [{ frame, title, objects }]
export function listAloud(objects) {
  const all = [...objects.values()].filter(object => !object.hidden);
  const solid = all.filter(object => isSolid(object) && object.type !== "frame");
  const groups = framesInOrder(all).map(frame => ({ frame, title: shortText(frame, 80),
    objects: inReadingOrder(solid.filter(object => object.frame === frame.id)) }));
  const shown = new Set(groups.map(group => group.frame.id));
  const loose = inReadingOrder(solid.filter(object => !shown.has(object.frame)));
  const lines = all.filter(object => object.type === "connector" && (object.fromId || object.toId || object.text));
  return [...groups, ...(loose.length ? [{ frame: null, title: "Вне рамок", objects: loose }] : []),
    ...(lines.length ? [{ frame: null, title: "Связи", objects: lines }] : [])];
}

export function summaryAloud(objects, title) {
  const all = [...objects.values()].filter(isThing);
  const kinds = new Map();
  all.forEach(object => kinds.set(object.type, (kinds.get(object.type) || 0) + 1));
  const counted = [...kinds].sort((first, second) => second[1] - first[1]).map(([type, count]) => `${TYPE_LABEL[type] || type}: ${count}`);
  const open = [...objects.values()].filter(object => object.type === "comment" && !object.resolved).length;
  return [`Доска «${title}», ${plural(all.length, "объект", "объекта", "объектов")}`, ...counted,
    open ? plural(open, "открытый вопрос", "открытых вопроса", "открытых вопросов") : ""].filter(Boolean).join(". ");
}

// ---------------------------------------------------------------- the check

// The colour an object lies on: the topmost filled thing under its middle, or the board itself.
function groundUnder(object, objects, theme) {
  const point = object.type === "connector" ? routeConnector(object, objects)?.points[0] : centerOf(boundsOf(object));
  if (!point) {
    return theme.board;
  }
  const under = [...objects.values()].filter(other => other.id !== object.id && ["frame", "shape", "sticky"].includes(other.type)
    && (other.type === "frame" || (other.z || 0) < (object.z || 0)) && holdsPoint(boundsOf(other), ...point))
    .sort((first, second) => (first.type === "frame") - (second.type === "frame") || (second.z || 0) - (first.z || 0));
  const ground = under.find(other => object.type !== "connector" || (other.id !== object.fromId && other.id !== object.toId));
  if (!ground) {
    return theme.board;
  }
  return ground.type === "frame" ? (ground.color ? fillColor(ground.color) : theme.sheet)
    : fillColor(ground.color || (ground.type === "sticky" ? "yellow" : "white"));
}

const isHex = color => /^#[0-9a-f]{6}$/i.test(color || "");

function wordsOf(object, objects, theme) {
  const parts = partsOf(object, { objects, theme, hidesAuthors: true }).filter(part => part.lines?.some(line => line.text.trim()));
  const [largest] = parts.sort((first, second) => second.size - first.size);
  return largest || null;
}

// The worse of the two themes: the same board is read in the light and in the dark.
function worst(measure) {
  return Object.entries(THEMES).map(([name, theme]) => ({ name, ...measure(theme) })).filter(entry => entry.ratio)
    .sort((first, second) => first.ratio / first.needed - second.ratio / second.needed)[0];
}

function textIssue(object, objects) {
  if (!["sticky", "shape", "text"].includes(object.type) || !object.text?.trim()) {
    return null;
  }
  const found = worst(theme => {
    const words = wordsOf(object, objects, theme);
    const ground = object.highlight ? fillColor(object.highlight) : object.type === "text" ? groundUnder(object, objects, theme)
      : fillColor(object.color || (object.type === "sticky" ? "yellow" : "white"));
    if (!words || !isHex(words.color) || !isHex(ground)) {
      return {};
    }
    const isLarge = words.size >= LARGE_LETTERS || (words.bold && words.size >= LARGE_BOLD);
    return { ratio: contrastOf(words.color, ground), needed: isLarge ? CONTRAST.large : CONTRAST.text };
  });
  if (!found || found.ratio >= found.needed) {
    return null;
  }
  return { rule: "contrast-text", level: "error", ratio: found.ratio, needed: found.needed,
    text: `Буквы сливаются с фоном: ${found.ratio}:1, нужно ${found.needed}:1${found.name === "dark" ? " (в тёмной теме)" : ""}`,
    fix: object.type === "text" ? { color: "black" } : { textColor: null } };
}

function thingIssue(object, objects) {
  const isDrawn = object.type === "connector" || object.type === "pen";
  if (!isDrawn && !(object.type === "shape" && !object.text?.trim())) {
    return null;
  }
  const found = worst(theme => {
    const ground = groundUnder(object, objects, theme);
    const own = isDrawn ? [strongColor(object.color, theme)] : [fillColor(object.color || "white"),
      ...(object.stroke === "none" ? [] : [object.strokeColor ? strongColor(object.strokeColor, theme)
        : borderOf(fillColor(object.color || "white"))])];
    const known = own.filter(isHex);
    return isHex(ground) && known.length ? { ratio: Math.max(...known.map(color => contrastOf(color, ground))), needed: CONTRAST.thing }
      : {};
  });
  if (!found || found.ratio >= found.needed) {
    return null;
  }
  return { rule: "contrast-thing", level: "warning", ratio: found.ratio, needed: found.needed,
    text: `Плохо видно на фоне: ${found.ratio}:1, нужно ${found.needed}:1${found.name === "dark" ? " (в тёмной теме)" : ""}`,
    fix: isDrawn ? { color: "black" } : { strokeColor: "black", stroke: "solid" } };
}

function nameIssue(object) {
  const { type, alt, text, name } = object;
  if (type === "picture" && !alt?.trim()) {
    return { rule: "alt-picture", level: "error", text: "У картинки нет описания", needsAlt: true };
  }
  if (type === "frame" && !alt?.trim() && USUAL_FRAME_NAMES.includes((text || "").trim().toLowerCase())) {
    return { rule: "name-frame", level: "error", text: "У рамки нет названия", needsText: true };
  }
  if (NEEDS_NAME.includes(type) && !alt?.trim() && !text?.trim()) {
    return { rule: "name-table", level: "error", text: `${TYPE_LABEL[type]}: нет названия`, needsAlt: true };
  }
  if (["media", "embed"].includes(type) && !alt?.trim() && !text?.trim() && !name?.trim()) {
    return { rule: "alt-file", level: "warning", text: "Неясно, что это за файл: нет ни подписи, ни описания", needsAlt: true };
  }
  if (type === "link" && !alt?.trim() && !text?.trim()) {
    return { rule: "name-link", level: "warning", text: "У ссылки нет подписи, вслух прочтут весь адрес", needsText: true };
  }
  return null;
}

function sizeIssue(object) {
  return ["sticky", "shape", "text"].includes(object.type) && object.text?.trim() && object.textSize && object.textSize < SMALLEST_LETTERS
    ? { rule: "small-text", level: "warning", text: `Мелкие буквы: ${object.textSize}`, fix: { textSize: 14 } } : null;
}

// [{ id, rule, level, text, name, fix?: fields that mend it, needsAlt?, needsText? }], the worst first, then in reading order.
export function checkBoard(objects) {
  const shown = inReadingOrder([...objects.values()].filter(object => !object.hidden && isThing(object)
    && (isSolid(object) || object.type === "connector" || isWidget(object))));
  const found = shown.flatMap(object => [nameIssue(object), textIssue(object, objects), thingIssue(object, objects), sizeIssue(object)]
    .filter(Boolean).map(issue => ({ id: object.id, name: shortText(object, 60), ...issue })));
  return [...found.filter(issue => issue.level === "error"), ...found.filter(issue => issue.level === "warning")];
}
