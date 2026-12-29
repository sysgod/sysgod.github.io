// Pieces of every view of records: a value in a box, a card, the head of the widget. All give parts for the canvas and for SVG alike.
import { fillColor, lettersOn, strongColor, THEMES } from "./colors.mjs";
import { statePlate } from "./formats.mjs";
import { fieldOf, filtersOf, groupsOf, ruleColor, shareOf, sortsOf } from "./records_query.mjs";
import { cellsOf } from "./cells.mjs";
import { NAME, nameOfRecord, readSet, textOfValue, valueOf, VIEW_KINDS } from "./records.mjs";
import { roundedBox } from "./shapes.mjs";
import { LINE_HEIGHT, measureText, wrapClamped } from "./text.mjs";

export const TEXT = 14;
export const HEAD = 44;
const CHIP = 22;
const PERSON_COLORS = ["#e8590c", "#2f9e44", "#7048e8", "#d6336c", "#0c8599", "#1c7ed6", "#e03131"];

export const oneLine = (text, width, size = TEXT, bold = false) => (width < size ? "" : wrapClamped(String(text).replace(/\s+/g, " "),
  width, size, 1, bold)[0]);

export const wordsAt = (text, x, y, { size = TEXT, bold = false, color, anchor = "start", ...more }) =>
  ({ lines: [{ text, x, y }], size, bold, color, anchor, ...more });

export const personTint = name => PERSON_COLORS[[...String(name)].reduce((sum, letter) => sum + letter.charCodeAt(0), 0)
  % PERSON_COLORS.length];

// A plate with words. Returns the parts and how wide it came out; nothing when there is no room for two letters.
export function chip(text, x, middle, width, { fill, color = lettersOn(fill), size = 13 }) {
  const shown = oneLine(text, width - 16, size, true);
  if (!shown) {
    return { width: 0, parts: [] };
  }
  const wide = Math.min(width, measureText(shown, size, true) + 16);
  return { width: wide, parts: [{ path: roundedBox(x, middle - CHIP / 2, wide, CHIP, 6), fill },
    wordsAt(shown, x + 8, middle + size * 0.35, { size, bold: true, color })] };
}

function chips(entries, box, middle) {
  const parts = [];
  let left = box.x;
  for (const [index, { text, fill }] of entries.entries()) {
    const rest = entries.length - index;
    const free = box.x + box.width - left;
    const isLast = rest === 1;
    if (free < (isLast ? 30 : 64)) {
      parts.push(wordsAt(`+${rest}`, left, middle + 4.5, { size: 13, bold: true, color: box.theme.muted }));
      break;
    }
    const made = chip(text, left, middle, free - (isLast ? 0 : 28), { fill });
    parts.push(...made.parts);
    left += made.width + 4;
  }
  return parts;
}

function avatar(person, x, middle, side = 24) {
  return [{ path: roundedBox(x, middle - side / 2, side, side, side / 2), fill: personTint(person.name) },
    wordsAt(person.name.slice(0, 1).toUpperCase(), x + side / 2, middle + side * 0.19, { size: side * 0.54, bold: true, color: "#ffffff",
      anchor: "middle" })];
}

function drawCheck(isOn, x, middle, theme) {
  const box = { path: roundedBox(x, middle - 9, 18, 18, 4), fill: isOn ? "#1f6fc9" : theme.card, stroke: isOn ? "#1f6fc9" : theme.muted,
    strokeWidth: 1.5 };
  return isOn ? [box, { path: `M${x + 4} ${middle}l4 4l7 -8`, stroke: "#ffffff", strokeWidth: 2.2, round: true }] : [box];
}

// What kind of field it is, as a little drawing 14 by 14: an own letter would look different on every computer.
const KIND_LINES = {
  text: "M1 2.500h12M7 2.500V12", number: "M4.500 1L3 13M10.500 1L9 13M1 4.500h12M0.500 9.500h12",
    check: "M1 1.500h11.500v11h-11.500zM4 7l2.200 2.200L10 5",
  date: "M1 2.500h12v10.500h-12zM1 6h12M4 0.500v3M10 0.500v3", select: "M1 7a6 6 0 1 0 12 0a6 6 0 1 0 -12 0M4.500 6l2.500 2.500L9.500 6",
  multi: "M1 3h1M4.500 3h8.500M1 7h1M4.500 7h8.500M1 11h1M4.500 11h8.500",
    person: "M4.200 4a2.800 2.800 0 1 0 5.600 0a2.800 2.800 0 1 0 -5.600 0M1.500 13c0 -6 11 -6 11 0",
  link: "M6 8.500a3 3 0 0 0 4 0l2 -2a2.800 2.800 0 0 0 -4 -4l-1 1M8 5.500a3 3 0 0 0 -4 0l-2 2a2.800 2.800 0 0 0 4 4l1 -1",
  updates: "M1 2h12v8.500h-7l-3 2.500v-2.500h-2z", files: "M2.500 0.500h6l3.500 3.500v9.500h-9.500zM8.500 0.500v3.500h3.500",
    formula: "M11 1.500h-8l4 5.500l-4 5.500h8",
  depends: "M1 4h11M9.500 1.500l2.500 2.500l-2.500 2.500M13 10h-11M4.500 7.500l-2.500 2.500l2.500 2.500",
};
const moved = (path, x, y) => path.replace(/([MVL])([^a-zA-Z]*)/g, (whole, letter, numbers) => {
  const [first, second] = numbers.trim().split(/[\s,]+/).map(Number);
  return letter === "V" ? `V${first + y}` : `${letter}${first + x} ${second + y}`;
});
export const kindSign = (kind, x, middle, theme) => (KIND_LINES[kind] ? [{ path: moved(KIND_LINES[kind], x, middle - 7),
  stroke: theme.muted,
  strokeWidth: 1.4, round: true }] : []);

// A number as a bar inside of its own borders, the number itself stays readable at its right.
function drawBar(value, field, box, middle, { records, set, tint, theme }) {
  const words = textOfValue(value, field, set);
  // At least a letter high and wide: narrower room draws no words at all (oneLine), and a bar of 3 would stand without its number.
  const room = Math.max(TEXT + 2, Math.min(box.width * 0.5, measureText(words, TEXT) + 6));
  const track = Math.max(20, box.width - room - 6);
  const share = shareOf(value, field, records, set) ?? 0;
  return [{ path: roundedBox(box.x, middle - 5, track, 10, 5), fill: theme.sheetLine, opacity: 0.7 },
    ...(share > 0 ? [{ path: roundedBox(box.x, middle - 5, Math.max(10, track * share), 10, 5), fill: strongColor(tint, theme) }] : []),
    wordsAt(oneLine(words, room), box.x + box.width, middle + 5, { color: theme.ink, anchor: "end" })];
}

// The value of a field in a box one line high. context = { set, records, theme, facts, byId }.
export function drawValue(record, field, box, context) {
  const { set, theme, facts, byId } = context;
  const value = valueOf(record, field, set);
  const middle = box.y + box.height / 2;
  const { optionByKey } = readSet(set);
  const option = key => ({ text: String(optionByKey.get(key)?.title ?? ""), fill: fillColor(optionByKey.get(key)?.color || "gray") });
  const words = (text, more = {}) => {
    const shown = oneLine(text, box.width, TEXT, more.bold);
    return shown ? [wordsAt(shown, box.x, middle + 5, { color: theme.ink, ...more })] : [];
  };
  if (value?.problem) {
    return words(`! ${value.problem}`, { color: strongColor("red", theme) });
  }
  const tint = ruleColor(value, field, set, facts);
  const isNumber = typeof value === "number" && ["number", "formula"].includes(field.kind);
  if (isNumber && field.look === "bar") {
    return drawBar(value, field, box, middle, { ...context, tint: tint || field.tint || "blue" });
  }
  if (tint) {
    const fill = fillColor(tint);
    const made = chip(textOfValue(value, field, set), box.x, middle, box.width, { fill });
    return made.parts;
  }
  if (isNumber) {
    const shown = oneLine(textOfValue(value, field, set), box.width);
    return shown ? [wordsAt(shown, box.x + box.width, middle + 5, { color: theme.ink, anchor: "end" })] : [];
  }
  switch (field.kind) {
    case "check": return drawCheck(value, box.x, middle, theme);
    case "select": return value ? chips([option(value)], { ...box, theme }, middle) : [];
    case "multi": return chips(value.map(option), { ...box, theme }, middle);
    case "person": {
      const shown = value.slice(0, Math.max(1, Math.floor(box.width / 20)));
      const parts = shown.flatMap((person, index) => avatar(person, box.x + index * 18, middle));
      const room = box.width - 32;
      return value.length === 1 && room > 30 ? [...parts, wordsAt(oneLine(value[0].name, room), box.x + 30, middle + 5,
        { color: theme.ink })] : parts;
    }
    case "link": return value ? words(textOfValue(value, field, set), { color: theme === THEMES.dark ? "#7ab8f5" : "#1f6fc9",
      underline: true }) : [];
    case "files": return value.length ? words(`${value.length} · ${textOfValue(value, field, set)}`) : [];
    case "depends": return words(textOfValue(value, field, set, byId));
    default: return words(textOfValue(value, field, set, byId));
  }
}

// On a card there is no heading over the value: a bare «9» or a day says nothing, so those kinds bring the name of their field.
const NAMED = ["number", "formula", "date", "check", "depends", "text"];
export function drawNamedValue(record, field, box, context) {
  if (!NAMED.includes(field.kind) || !field.title) {
    return drawValue(record, field, box, context);
  }
  const { theme } = context;
  const label = oneLine(`${field.title}:`, box.width * 0.5, 13);
  const shift = Math.ceil(measureText(label, 13)) + 8;
  const parts = drawValue(record, field, { ...box, x: box.x + shift, width: box.width - shift }, context);
  const isPlainNumber = parts.length === 1 && parts[0].anchor === "end";
  return [wordsAt(label, box.x, box.y + box.height / 2 + 4.5, { size: 13, color: theme.muted }), ...(isPlainNumber
    ? [{ ...parts[0], anchor: "start", lines: [{ ...parts[0].lines[0], x: box.x + shift }] }] : parts)];
}

// Whose fields a card shows: those the person marked, else the first choice, person and date.
export function cardFields(view, set) {
  const { fields } = readSet(set);
  const marked = fields.filter(field => cellsOf(view).get(field.key)?.card);
  if (marked.length || view.cardLook === "plain") {
    return marked;
  }
  const used = [view.columnBy, view.laneBy];
  const first = kind => fields.find(field => field.kind === kind && !used.includes(field.key));
  return ["person", "date"].map(first).filter(Boolean);
}

export function coverOfRecord(record, set) {
  const field = readSet(set).fields.find(entry => entry.kind === "files");
  return field ? valueOf(record, field, set).find(file => String(file.mime || "").startsWith("image/"))?.file || "" : "";
}

const CARD = { pad: 10, line: 18, value: 26, cover: 96 };

export function cardSize(record, width, { fields, set, hasCover }) {
  const lines = wrapClamped(nameOfRecord(record), width - CARD.pad * 2 - 4, TEXT, 3, true);
  const filled = fields.filter(field => {
    const value = valueOf(record, field, set);
    return !(value === "" || value === false || value === undefined || (Array.isArray(value) && !value.length));
  });
  const cover = hasCover ? coverOfRecord(record, set) : "";
  return { lines, filled, cover, height: CARD.pad * 2 + lines.length * CARD.line + filled.length * CARD.value
    + (cover ? CARD.cover + 4 : 0) };
}

export function drawCard(spot, context) {
  const { record, x, y, width, height, card, tint } = spot;
  const { theme, talk } = context;
  const parts = [{ path: roundedBox(x, y, width, height, 8), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 }];
  if (tint) {
    parts.push({ path: roundedBox(x, y, 5, height, 2.5), fill: strongColor(tint, theme) });
  }
  let top = y + CARD.pad;
  if (card.cover) {
    parts.push({ picture: card.cover, x: x + 8, y: top, width: width - 14, height: CARD.cover - 6, isCover: true });
    top += CARD.cover + 4;
  }
  parts.push({ lines: card.lines.map((text, index) => ({ text, x: x + CARD.pad + 4, y: top + CARD.line * (index + 0.75) })), size: TEXT,
    bold: true, color: record.text ? theme.ink : theme.muted, anchor: "start" });
  top += card.lines.length * CARD.line;
  for (const field of card.filled) {
    parts.push(...drawNamedValue(record, field, { x: x + CARD.pad + 4, y: top, width: width - CARD.pad * 2 - 4, height: CARD.value },
      context));
    top += CARD.value;
  }
  const said = talk?.get(record.id);
  if (said) {
    parts.push(...talkBadge(said, x + width - 8, y + 14, theme));
  }
  return parts;
}

export function talkBadge(count, right, middle, theme) {
  const width = measureText(String(count), 12, true) + 12;
  return [{ path: `${roundedBox(right - width, middle - 9, width, 17, 6)}M${right - width + 5} ${middle + 7}l0 6l7 -6z`,
    fill: theme === THEMES.dark ? "#7ab8f5" : "#1f6fc9" }, wordsAt(String(count), right - width / 2, middle + 4, { size: 12, bold: true,
    color: theme === THEMES.dark ? "#14212e" : "#ffffff", anchor: "middle" })];
}

// The colour of a card or a bar: by a choice field the person named, else the row's own.
export function tintOf(record, view, set) {
  const field = view.colorBy && readSet(set).byKey.get(view.colorBy);
  if (field) {
    return readSet(set).optionByKey.get([].concat(valueOf(record, field, set))[0])?.color || "";
  }
  return record.color || "";
}

export const settingsCount = view => filtersOf(view).length + sortsOf(view).length;
export const countRows = count => `${count} ${count % 10 === 1 && count % 100 !== 11 ? "строка" : [2, 3, 4].includes(count % 10)
  && ![12, 13, 14].includes(count % 100) ? "строки" : "строк"}`;

// The head of the widget on the board: name, what the view is, how many rows are filtered away, the way to the whole screen.
export function layoutHead(view, answer) {
  const { x, y, width } = view;
  const spots = [];
  let right = x + width - 10;
  const button = (kind, text, more = {}) => {
    const wide = measureText(text, 13, true) + 22;
    right -= wide;
    spots.push({ kind, key: kind, x: right, y: y + 8, width: wide, height: 28, text, ...more });
    right -= 6;
  };
  button("open", "Открыть");
  button("views", `${VIEW_KINDS[view.view || "table"]} ▾`);
  if (answer.isFiltered) {
    button("filters", `Отбор: ${answer.shown.length} из ${answer.all.length}`);
  }
  const plate = statePlate(view, right, y + 11);
  spots.unshift({ kind: "head", key: "head", x, y, width: Math.max(20, right - plate.width - x), height: HEAD, text: view.text || "" });
  return { spots, plate };
}

export function drawHead(view, { theme }, { spots, plate }) {
  const [head, ...buttons] = spots;
  return [wordsAt(oneLine(view.text || "Таблица", head.width - 24, 17, true), view.x + 14, view.y + 28, { size: 17, bold: true,
    color: theme.ink }), ...plate.parts, ...buttons.flatMap(spot => [{ path: roundedBox(spot.x, spot.y, spot.width, spot.height, 8),
    fill: spot.kind === "filters" ? "#1f6fc9" : theme.sheet, stroke: spot.kind === "filters" ? "#1f6fc9" : theme.sheetLine,
    strokeWidth: 1.5 }, wordsAt(spot.text, spot.x + spot.width / 2, spot.y + 18.5, { size: 13, bold: true,
    color: spot.kind === "filters" ? "#ffffff" : theme.ink, anchor: "middle" })])];
}

// Far away the rows are only noise: a big name, the kind and the number of rows are what can still be read.
export function drawFar(view, { theme }, answer) {
  const { x, y, width, height } = view;
  const size = Math.max(18, Math.min(width / 9, height / 5));
  const kind = VIEW_KINDS[view.view || "table"];
  return [{ path: roundedBox(x, y, width, height, 10), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 3 },
    wordsAt(oneLine(view.text || kind, width - size, size, true), x + width / 2, y + height / 2, { size, bold: true, color: theme.ink,
      anchor: "middle" }),
    wordsAt(oneLine(`${kind} · ${countRows(answer.shown.length)}`, width - size, size * 0.62), x + width / 2, y + height / 2 + size,
      { size: size * 0.62, color: theme.muted, anchor: "middle" })];
}

export const lineBox = (x, y, width, height) => `M${x} ${y}h${width}v${height}h${-width}z`;
export const lineTop = (box, size, count) => box.y + (box.height - count * size * LINE_HEIGHT) / 2;
export { fieldOf, groupsOf, NAME };
