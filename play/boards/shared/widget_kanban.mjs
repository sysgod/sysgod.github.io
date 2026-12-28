// Kanban: columns with cards. A card knows its column and its place, so moving it is one small change.
import { byPlace, cellField, cellsOf, linesOf, newKey, paintField, paintOf, placeBetween, withoutKeys } from "./cells.mjs";
import { fillColor, lettersOn } from "./colors.mjs";
import { roundedBox } from "./shapes.mjs";
import { clampLines, LINE_HEIGHT, measureText, wrapText } from "./text.mjs";

const TEXT = 15;
const COLUMN = 250;
const GAP = 12;
const HEAD = 46;
const FOOT = 44;
const MARGIN = 12;
const LONGEST_CARD = 8;
const SMALLEST_STEP = 0.01;

const columnsIn = object => linesOf(object, "columns");

// A card whose column somebody has just removed goes to the first one.
export function cardsIn(object, column) {
  const columns = columnsIn(object);
  const isHere = card => card.column === column || (column === columns[0] && !columns.includes(card.column));
  return [...cellsOf(object)].filter(([, card]) => card.column && isHere(card)).map(([key, card]) => ({ key, ...card })).sort(byPlace);
}

export function layoutKanban(object) {
  const spots = [];
  const columns = columnsIn(object).map((key, index) => {
    const x = object.x + GAP + index * (COLUMN + GAP);
    const cards = cardsIn(object, key);
    let top = object.y + GAP + HEAD;
    const title = String(cellsOf(object).get(key)?.text ?? "");
    spots.push({ kind: "column", key, field: cellField(key, "text"), x, y: object.y + GAP, width: COLUMN, height: HEAD, text: title,
      lines: clampLines(wrapText(title, COLUMN - 60, 16, true).lines, 1), size: 16, bold: true, align: "left", count: cards.length,
      color: paintOf(object, key) });
    for (const card of cards) {
      const text = String(card.text ?? "");
      const lines = clampLines(wrapText(text, COLUMN - GAP * 2 - MARGIN * 2, TEXT).lines, LONGEST_CARD);
      const height = Math.round(lines.length * TEXT * LINE_HEIGHT + MARGIN * 2 + (card.item || card.person ? 22 : 0));
      spots.push({ kind: "card", key: card.key, column: key, field: cellField(card.key, "text"), x: x + GAP / 2, y: top,
        width: COLUMN - GAP,
        height, text, lines, size: TEXT, align: "left", item: card.item, person: card.person, color: paintOf(object, card.key) });
      top += height + 8;
    }
    return { key, x, y: object.y + GAP, width: COLUMN, bottom: top };
  });
  const bottom = Math.max(object.y + 180, ...columns.map(column => column.bottom + FOOT)) + GAP;
  for (const column of columns) {
    spots.push({ kind: "add", key: column.key, what: "card", x: column.x + GAP / 2, y: column.bottom, width: COLUMN - GAP,
      height: FOOT - 8 });
    column.height = bottom - GAP - column.y;
  }
  return { width: Math.max(COLUMN, GAP + columns.length * (COLUMN + GAP)), height: Math.round(bottom - object.y), spots, columns };
}

export function drawKanban(object, { theme }, { width, height, spots, columns }) {
  const parts = [{ path: roundedBox(object.x, object.y, width, height, 12), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 }];
  for (const column of columns) {
    parts.push({ path: roundedBox(column.x, column.y, column.width, column.height, 8), fill: theme.board });
  }
  for (const spot of spots) {
    const text = (color, left, top) => parts.push({ lines: spot.lines.map((line, index) =>
      ({ text: line, x: left, y: top + spot.size * LINE_HEIGHT * (index + 0.78) })), size: spot.size, bold: spot.bold, color,
        anchor: "start" });
    if (spot.kind === "column") {
      parts.push({ path: roundedBox(spot.x + 12, spot.y + 15, 14, 14, 7), fill: fillColor(spot.color || "gray") });
      text(theme.ink, spot.x + 34, spot.y + 12);
      parts.push({ lines: [{ text: String(spot.count), x: spot.x + spot.width - 14, y: spot.y + 28 }], size: 14, color: theme.muted,
        anchor: "end" });
    } else if (spot.kind === "card") {
      const fill = spot.color ? fillColor(spot.color) : theme.card;
      const letters = spot.color ? lettersOn(fill) : theme.ink;
      parts.push({ path: roundedBox(spot.x, spot.y, spot.width, spot.height, 8), fill, stroke: theme.sheetLine, strokeWidth: 1 });
      text(letters, spot.x + MARGIN, spot.y + MARGIN);
      const about = [spot.item, spot.person].filter(Boolean).join(" · ");
      if (about) {
        parts.push({ lines: [{ text: about, x: spot.x + MARGIN, y: spot.y + spot.height - 11 }], size: 13, bold: true, color: letters,
          opacity: 0.65, anchor: "start" });
      }
    } else {
      const middle = spot.x + spot.width / 2;
      const word = "+ Карточка";
      parts.push({ lines: [{ text: word, x: middle - measureText(word, 14) / 2, y: spot.y + 23 }], size: 14, color: theme.muted,
        anchor: "start" });
    }
  }
  return parts;
}

// ---------------------------------------------------------------- edits

// The place of a card at this index of a column. When halves get too small for the stored precision, the column is numbered anew.
function placeAt(object, column, index, movedKey = "") {
  const cards = cardsIn(object, column).filter(card => card.key !== movedKey);
  const place = Math.max(0, Math.min(index, cards.length));
  const [before, after] = [cards[place - 1]?.order, cards[place]?.order];
  if (before !== undefined && after !== undefined && after - before < SMALLEST_STEP * 2) {
    const more = Object.fromEntries(cards.map((card, position) => [cellField(card.key, "order"), position + (position >= place ? 1 : 0)]));
    return { order: place, more };
  }
  return { order: placeBetween(before, after), more: {} };
}

export function addCard(object, column, text, { index = Infinity, item = "", person = "", color = "" } = {}) {
  const key = newKey("k");
  const { order, more } = placeAt(object, column, index);
  return { key, set: { ...more, [cellField(key, "column")]: column, [cellField(key, "order")]: order, [cellField(key, "text")]: text,
    ...(item ? { [cellField(key, "item")]: item } : {}), ...(person ? { [cellField(key, "person")]: person } : {}),
    ...(color ? { [paintField(key)]: color } : {}) } };
}

export function moveCard(object, key, column, index) {
  const { order, more } = placeAt(object, column, index, key);
  return { ...more, [cellField(key, "column")]: column, [cellField(key, "order")]: order };
}

export function addColumn(object, title, index = Infinity) {
  const key = newKey("c");
  const columns = [...columnsIn(object)];
  columns.splice(Math.min(index, columns.length), 0, key);
  return { key, set: { columns, [cellField(key, "text")]: title } };
}

export function removeColumn(object, column) {
  if (columnsIn(object).length < 2) {
    return {};
  }
  return { ...withoutKeys(object, [column, ...cardsIn(object, column).map(card => card.key)]),
    columns: columnsIn(object).filter(key => key !== column) };
}

// given: [{ title, cards: [text | { text, item, person, color }] }]
export function kanbanFromColumns(given) {
  let object = { columns: [] };
  const colors = ["gray", "blue", "yellow", "green", "violet", "teal", "orange", "pink"];
  const take = set => {
    object = { ...object, ...set };
  };
  given.forEach(({ title, cards = [] }, index) => {
    const { key, set } = addColumn(object, title);
    take({ ...set, [paintField(key)]: colors[index % colors.length] });
    for (const card of cards) {
      const known = typeof card === "string" ? { text: card } : card;
      take(addCard(object, key, known.text, known).set);
    }
  });
  return object;
}

export function columnsOf(object) {
  return columnsIn(object).map(key => ({ key, title: String(cellsOf(object).get(key)?.text ?? ""), cards: cardsIn(object, key) }));
}
