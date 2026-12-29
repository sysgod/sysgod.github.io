// How the parts of a screen look: one drawer for the board, for the show, for a picture, for PDF and for a page HTML, so they never differ.
import { fillColor, lettersOn } from "./colors.mjs";
import { PALETTE } from "./names.mjs";
import { wideOf } from "./fonts.mjs";
import { cellsOf, entriesOf, letterOf } from "./proto_parts.mjs";
import { iconParts, isIcon } from "./proto_icons.mjs";
import { mix, quiet, readable } from "./proto_skins.mjs";
import { circle, roundedBox } from "./shapes.mjs";
import { clampLines, LINE_HEIGHT, measureText, wrapText } from "./text.mjs";

const GOLD = "#ffc83d";
const SHADOW = "#1b1f27";
// A button of a named colour is painted with its strong shade, the one that means something on a screen of a game.
const strongly = color => (color === "white" ? "#ffffff" : PALETTE[color]?.strong || color);

// Collects the parts of one drawing. All sizes come from the size of its letters, so a part of any screen is drawn by the same lines.
class Brush {
  constructor(object, skin) {
    Object.assign(this, { object, skin, parts: [], letter: letterOf(object) });
    this.box = { x: object.x, y: object.y, width: object.width, height: object.height };
    this.round = skin.round * this.letter / 16;
    this.own = object.color ? strongly(object.color) : "";
    this.accent = this.own || skin.accent;
    this.onAccent = lettersOn(this.accent);
    // Small words on the main colour need more than a large button does.
    this.smallOnAccent = readable(this.onAccent, this.accent);
    this.ink = object.textColor ? fillColor(object.textColor) : readable(skin.ink, skin.ground);
    this.onPlate = object.textColor ? fillColor(object.textColor) : readable(skin.ink, skin.plate);
    this.thin = Math.max(1, this.letter / 12);
  }

  plate({ x, y, width, height }, fill, { round = this.round, stroke = "", thick = this.thin, opacity } = {}) {
    if (width > 0 && height > 0) {
      this.path(roundedBox(x, y, width, height, Math.max(0, round)), { fill, ...(stroke ? { stroke, strokeWidth: thick } : {}),
        ...(opacity === undefined ? {} : { opacity }) });
    }
  }

  path(path, look) {
    this.parts.push({ path, ...look });
  }

  line(x, y, width, color = this.skin.line) {
    this.path(`M${x} ${y}h${width}`, { stroke: color, strokeWidth: this.thin });
  }

  // Words in a box: left, middle or right, in the middle of its height, never longer than the box.
  words(text, { x, y, width, height }, look = {}) {
    const { size = this.letter, color = this.ink, bold = false, align = "middle", rows = 1, valign = "middle", opacity } = look;
    if (!text || width < 4) {
      return;
    }
    const { font } = this.object.font ? this.object : this.skin;
    const wide = wideOf(font);
    let own = size;
    if (rows === 1) {
      const full = measureText(text, size, bold) * wide;
      own = full > width ? Math.max(size * 0.5, size * width / full * 0.98) : size;
    }
    const lines = clampLines(wrapText(String(text), width / wide, own, bold).lines, rows);
    const step = own * LINE_HEIGHT;
    const top = valign === "top" ? y : y + (height - lines.length * step) / 2;
    const left = { start: x, middle: x + width / 2, end: x + width }[align];
    this.parts.push({ lines: lines.map((line, index) => ({ text: line, x: left, y: top + step * (index + 0.76) })), size: own, bold, color,
      anchor: align, ...(font === "sans" ? {} : { font }), ...(opacity === undefined ? {} : { opacity }) });
  }

  icon(name, x, y, side, color = this.ink, look = {}) {
    this.parts.push(...iconParts(name, x, y, side, color, { isPlain: !!this.skin.isSketch, ...look }));
  }

  iconIn(name, { x, y, width, height }, share, color, look) {
    const side = Math.min(width, height) * share;
    this.icon(name, x + (width - side) / 2, y + (height - side) / 2, side, color, look);
  }
}

const inner = ({ x, y, width, height }, across, down = 0) => ({ x: x + across, y: y + down, width: width - across * 2, height: height - down * 2 });
const shareOf = object => Math.max(0, Math.min(100, object.partValue ?? 0)) / 100;

function fieldLook(brush, object, icon, { isTop = false } = {}) {
  const { box, letter, skin } = brush;
  brush.plate(box, skin.plate, { stroke: skin.line });
  const written = object.typed || "";
  const area = inner(box, letter * 0.9, isTop ? letter * 0.7 : 0);
  brush.words(object.piece === "password" && written ? "•".repeat(Math.min(written.length, 24)) : written || object.text,
    { ...area, width: area.width - (icon ? letter * 1.6 : 0) },
    { align: "start", color: written ? brush.onPlate : quiet(brush.onPlate, skin.plate), rows: isTop ? 20 : 1, valign: isTop ? "top" : "middle" });
  if (icon) {
    brush.icon(icon, box.x + box.width - letter * 2.1, box.y + (box.height - letter * 1.25) / 2, letter * 1.25, brush.onPlate);
  }
}

function rowsLook(brush, object, { isNumbered = false, hasArrow = false } = {}) {
  const { letter, skin } = brush;
  brush.plate(brush.box, skin.plate, { stroke: skin.line });
  cellsOf(object).forEach((cell, index) => {
    const { icon, mark, text, about } = entriesOf(object)[index];
    const row = inner(cell, letter * 0.9);
    index && brush.line(row.x, cell.y, row.width);
    const side = Math.min(cell.height * 0.6, letter * 2.4);
    let left = row.x;
    if (icon) {
      brush.icon(icon, left, cell.y + (cell.height - side) / 2, side, brush.onPlate);
      left += side + letter * 0.7;
    } else if (mark) {
      brush.words(mark, { ...cell, x: left, width: letter * 1.8 }, { bold: isNumbered, align: "start", color: brush.onPlate });
      left += letter * 2.2;
    }
    const isStacked = about && !isNumbered && !hasArrow && cell.height > letter * 3.2;
    const right = row.x + row.width - (hasArrow ? letter * 1.4 : 0);
    const room = { x: left, y: cell.y, width: right - left, height: cell.height };
    if (isStacked) {
      brush.words(text, { ...room, y: cell.y + cell.height / 2 - letter * 1.35, height: letter * 1.3 }, { align: "start", bold: true,
        color: brush.onPlate });
      brush.words(about, { ...room, y: cell.y + cell.height / 2 + letter * 0.1, height: letter * 1.2 }, { align: "start", size: letter * 0.84,
        color: quiet(brush.onPlate, skin.plate, 0.3) });
    } else {
      brush.words(text, { ...room, width: room.width * (about ? 0.58 : 1) }, { align: "start", color: brush.onPlate });
      brush.words(about, { ...room, x: room.x + room.width * 0.6, width: room.width * 0.4 - letter * 0.2 }, { align: "end", bold: isNumbered,
        color: isNumbered ? brush.onPlate : quiet(brush.onPlate, skin.plate, 0.3) });
    }
    hasArrow && brush.icon("next", right + letter * 0.3, cell.y + (cell.height - letter) / 2, letter, brush.onPlate);
  });
}

function tabsLook(brush, object, { isRaised = false } = {}) {
  const { box, letter, skin, accent } = brush;
  brush.plate(box, skin.plate, { round: 0 });
  brush.line(box.x, box.y, box.width);
  cellsOf(object).forEach((cell, index) => {
    const { icon, text } = entriesOf(object)[index];
    const isChosen = index === object.partValue;
    const lift = isRaised && isChosen ? box.height * 0.14 : 0;
    if (isRaised && isChosen) {
      brush.plate({ x: cell.x + 2, y: cell.y - lift, width: cell.width - 4, height: cell.height + lift }, accent, { round: brush.round });
    }
    const color = isRaised && isChosen ? brush.smallOnAccent : isChosen ? readable(accent, skin.plate) : brush.onPlate;
    const side = Math.min(cell.height * 0.46, cell.width * 0.6) * (isRaised && isChosen ? 1.18 : 1);
    const top = cell.y - lift + (cell.height + lift - side - (text ? letter * 1.35 : 0)) / 2;
    icon && brush.icon(icon, cell.x + (cell.width - side) / 2, top, side, color, { isPlain: true });
    brush.words(text, { x: cell.x + 2, y: icon ? top + side : cell.y, width: cell.width - 4, height: icon ? letter * 1.4 : cell.height },
      { color, bold: isChosen });
  });
}

function starsLook(brush, object, count) {
  const { box } = brush;
  const step = box.width / count;
  const side = Math.min(step * 0.94, box.height);
  for (let index = 0; index < count; index++) {
    const isOn = index < (object.partValue ?? 0);
    const lift = count === 3 && index === 1 ? box.height * 0.08 : 0;
    brush.parts.push(...iconParts("star_full", box.x + step * index + (step - side) / 2, box.y + (box.height - side) / 2 - lift, side, brush.ink,
      { isPlain: true }).map(part => ({ ...part, fill: isOn ? GOLD : brush.skin.plate, stroke: isOn ? "#8a5a00" : brush.skin.line })));
  }
}

function barLook(brush, share, { fill = brush.accent, isTall = false } = {}) {
  const { box, skin } = brush;
  const round = isTall ? brush.round : box.height / 2;
  brush.plate(box, mix(skin.plate, skin.line, 0.45), { round, stroke: skin.line });
  const edge = brush.thin * 1.5;
  const wide = Math.max(box.height - edge * 2, (box.width - edge * 2) * share);
  share > 0 && brush.plate({ x: box.x + edge, y: box.y + edge, width: Math.min(wide, box.width - edge * 2), height: box.height - edge * 2 }, fill,
    { round: round - edge });
}

const DRAW = {
  counter(brush, object) {
    const { box, skin, letter, accent } = brush;
    const side = box.height * 1.08;
    brush.plate({ x: box.x + side * 0.4, y: box.y + box.height * 0.1, width: box.width - side * 0.4, height: box.height * 0.8 }, skin.plate,
      { round: box.height, stroke: skin.line });
    const plus = object.isOn ? box.height * 0.72 : 0;
    brush.words(object.text, { x: box.x + side * 1.02, y: box.y, width: box.width - side * 1.1 - plus, height: box.height },
      { bold: true, color: brush.onPlate });
    brush.icon(object.partIcon || "coin", box.x, box.y - box.height * 0.04, side, brush.onPlate);
    if (plus) {
      const button = { x: box.x + box.width - plus - letter * 0.15, y: box.y + (box.height - plus) / 2, width: plus, height: plus };
      brush.plate(button, accent, { round: plus * 0.3 });
      brush.iconIn("plus", button, 0.8, brush.onAccent, { thick: 3 });
    }
  },
  big_button(brush, object) {
    const { box, accent } = brush;
    const step = box.height * 0.1;
    brush.plate({ ...box, y: box.y + step, height: box.height - step }, mix(accent, "#000000", 0.32));
    brush.plate({ ...box, height: box.height - step }, accent);
    brush.plate({ x: box.x + brush.round * 0.5, y: box.y + step * 0.5, width: box.width - brush.round, height: box.height * 0.3 }, "#ffffff",
      { opacity: 0.2, round: brush.round * 0.6 });
    const side = object.partIcon ? box.height * 0.5 : 0;
    const wide = side ? Math.min(box.width * 0.6, measureText(object.text || "", brush.letter, true) + brush.letter) : box.width - brush.letter;
    const left = box.x + (box.width - wide - side) / 2;
    side && brush.icon(object.partIcon, left, box.y + (box.height - step - side) / 2, side, brush.onAccent);
    brush.words(object.text, { x: left + side, y: box.y, width: wide, height: box.height - step }, { bold: true, color: brush.onAccent });
  },
  popup(brush, object) {
    const { box, skin, letter, accent } = brush;
    const [close, ...buttons] = cellsOf(object);
    const [first, ...entries] = entriesOf(object);
    brush.plate({ ...box, y: box.y + letter * 0.3 }, SHADOW, { opacity: 0.25 });
    brush.plate(box, skin.plate, { stroke: skin.line, thick: brush.thin * 2 });
    const head = { x: box.x + letter * 2.6, y: box.y + letter * 0.7, width: box.width - letter * 5.2, height: letter * 2.8 };
    brush.words(object.text, head, { bold: true, size: letter * 1.15, rows: 2, color: brush.onPlate });
    if (first?.icon || first?.text) {
      brush.plate(inner(close, letter * 0.2, letter * 0.2), mix(skin.plate, skin.line, 0.5), { round: close.width });
      brush.iconIn(first.icon || "close", close, 0.5, brush.onPlate, { thick: 2.6 });
    }
    const until = buttons[0]?.y ?? box.y + box.height;
    if (object.file) {
      brush.parts.push({ picture: object.file, x: box.x + letter, y: box.y + letter * 3.7, width: box.width - letter * 2,
        height: until - box.y - letter * 4.5, isCover: true });
    } else if (object.partIcon) {
      brush.iconIn(object.partIcon, { x: box.x, y: box.y + letter * 3.5, width: box.width, height: until - box.y - letter * 4 }, 0.72, brush.onPlate);
    }
    buttons.forEach((cell, index) => {
      const fill = index ? skin.plate : accent;
      brush.plate(cell, fill, { stroke: index ? skin.line : "", thick: brush.thin * 1.5 });
      brush.words(entries[index].text, inner(cell, letter * 0.3), { bold: true, size: letter * 0.9, color: index ? brush.onPlate : brush.onAccent });
    });
  },
  game_tabs: (brush, object) => tabsLook(brush, object, { isRaised: true }),
  bar_progress(brush, object) {
    const { box, letter } = brush;
    barLook(brush, shareOf(object), { isTall: true });
    const side = object.partIcon ? box.height * 1.3 : 0;
    brush.words(object.text, { ...box, x: box.x + side, width: box.width - side - letter * 0.5 }, { bold: true, size: Math.min(letter, box.height * 0.62),
      color: shareOf(object) > 0.55 ? brush.onAccent : brush.onPlate });
    side && brush.icon(object.partIcon, box.x - side * 0.15, box.y - box.height * 0.15, side, brush.onPlate);
  },
  reward(brush, object) {
    const { box, skin, letter } = brush;
    brush.plate(box, skin.plate, { stroke: brush.accent, thick: brush.thin * 2 });
    const room = { ...box, height: box.height - (object.text ? letter * 1.5 : 0) };
    if (object.file) {
      brush.parts.push({ picture: object.file, ...inner(room, letter * 0.4, letter * 0.4), isCover: true });
    } else {
      brush.iconIn(object.partIcon || "gift", room, 0.68, brush.onPlate);
    }
    brush.words(object.text, { ...box, y: box.y + box.height - letter * 1.75, height: letter * 1.5 }, { bold: true, color: brush.onPlate });
  },
  goods(brush, object) {
    const { skin, letter, accent } = brush;
    cellsOf(object).forEach((cell, index) => {
      const { icon, text, about } = entriesOf(object)[index];
      brush.plate(cell, skin.plate, { stroke: skin.line, thick: brush.thin * 1.5 });
      const price = { x: cell.x + letter * 0.6, y: cell.y + cell.height - letter * 2.7, width: cell.width - letter * 1.2, height: letter * 2.1 };
      brush.words(text, { x: cell.x + letter * 0.4, y: cell.y + letter * 0.4, width: cell.width - letter * 0.8, height: letter * 1.5 },
        { bold: true, color: brush.onPlate });
      brush.iconIn(icon || "gift", { x: cell.x, y: cell.y + letter * 2, width: cell.width, height: price.y - cell.y - letter * 2.3 }, 0.86,
        brush.onPlate);
      brush.plate(price, accent, { round: brush.round * 0.7 });
      brush.words(about || "Взять", price, { bold: true, color: brush.onAccent });
    });
  },
  round_button(brush, object) {
    const { box, accent } = brush;
    const side = Math.min(box.width, box.height);
    const area = { x: box.x + (box.width - side) / 2, y: box.y + (box.height - side) / 2, width: side, height: side };
    brush.path(circle(area.x + side / 2, area.y + side / 2, side / 2), { fill: accent, stroke: "#ffffff", strokeWidth: brush.thin * 2 });
    brush.iconIn(object.partIcon || "gift", area, 0.58, brush.onAccent);
  },
  timer(brush, object) {
    const { box, letter } = brush;
    brush.plate(box, brush.own || "#2b303b", { round: box.height });
    const letters = lettersOn(brush.own || "#2b303b");
    brush.icon(object.partIcon || "schedule", box.x + letter * 0.5, box.y + (box.height - letter * 1.2) / 2, letter * 1.2, letters, { isPlain: true });
    brush.words(object.text, { ...box, x: box.x + letter * 1.9, width: box.width - letter * 2.5 }, { bold: true, color: letters });
  },
  ribbon(brush, object) {
    const { accent } = brush;
    const { x, y, width, height } = brush.box;
    const [tail, drop] = [height * 0.5, height * 0.2];
    const dark = mix(accent, "#000000", 0.3);
    const end = (from, way) => `M${from} ${y + drop}h${way * tail * 1.4}v${height - drop}h${-way * tail * 1.4}l${way * tail * 0.5} ${-(height - drop) / 2}z`;
    brush.path(end(x, 1) + end(x + width, -1), { fill: dark });
    brush.plate({ x: x + tail * 0.8, y, width: width - tail * 1.6, height: height - drop }, accent, { round: brush.round * 0.3 });
    brush.words(object.text, { x: x + tail, y, width: width - tail * 2, height: height - drop }, { bold: true, color: brush.onAccent });
  },
  stars: (brush, object) => starsLook(brush, object, 3),
  level_map(brush, object) {
    const { box, skin, letter, accent } = brush;
    const count = 6;
    const reach = Math.min(box.width, box.height) * 0.085;
    const spots = Array.from({ length: count }, (_, index) => [box.x + box.width * (index % 2 ? 0.72 : 0.28),
      box.y + box.height - reach - (box.height - reach * 2) * index / (count - 1)]);
    brush.path(`M${spots.map(spot => spot.join(" ")).join("L")}`, { stroke: skin.line, strokeWidth: reach * 0.5, round: true });
    spots.forEach(([x, y], index) => {
      const isDone = index < (object.partValue ?? 0);
      const isNow = index === (object.partValue ?? 0);
      brush.path(circle(x, y, reach * (isNow ? 1.25 : 1)), { fill: isDone ? accent : isNow ? GOLD : skin.plate, stroke: skin.line,
        strokeWidth: brush.thin * 2 });
      brush.words(String(index + 1), { x: x - reach, y: y - reach, width: reach * 2, height: reach * 2 }, { bold: true, size: Math.max(letter, reach),
        color: isDone ? brush.onAccent : isNow ? SHADOW : brush.onPlate });
    });
  },
  stick(brush) {
    const { x, y, width, height } = brush.box;
    const reach = Math.min(width, height) / 2;
    const [centerX, centerY] = [x + width / 2, y + height / 2];
    brush.path(circle(centerX, centerY, reach), { fill: brush.skin.plate, opacity: 0.45, stroke: brush.skin.line, strokeWidth: brush.thin * 2 });
    brush.path(circle(centerX, centerY, reach * 0.42), { fill: brush.accent, opacity: 0.9 });
  },

  button(brush, object) {
    const { box, letter } = brush;
    brush.plate(box, brush.accent);
    const side = object.partIcon ? letter * 1.4 : 0;
    side && brush.icon(object.partIcon, box.x + letter * 0.9, box.y + (box.height - side) / 2, side, brush.onAccent, { isPlain: true });
    brush.words(object.text, inner(box, letter * 0.8 + side), { bold: true, color: brush.onAccent });
  },
  line_button(brush, object) {
    const color = readable(brush.accent, brush.skin.ground);
    brush.plate(brush.box, brush.skin.ground, { stroke: color, thick: brush.thin * 1.4 });
    brush.words(object.text, inner(brush.box, brush.letter * 0.8), { bold: true, color });
  },
  icon_button(brush, object) {
    brush.plate(brush.box, brush.own || brush.skin.plate, { stroke: brush.skin.line });
    brush.iconIn(object.partIcon || "gear", brush.box, 0.56, brush.own ? brush.onAccent : brush.onPlate);
  },
  text_button(brush, object) {
    brush.words(object.text, brush.box, { bold: true, color: readable(brush.accent, brush.skin.ground) });
  },

  field: (brush, object) => fieldLook(brush, object, object.partIcon || ""),
  password: (brush, object) => fieldLook(brush, object, "eye"),
  search: (brush, object) => fieldLook(brush, object, "search"),
  area: (brush, object) => fieldLook(brush, object, "", { isTop: true }),
  picker: (brush, object) => fieldLook(brush, object, "down"),
  date: (brush, object) => fieldLook(brush, object, "calendar"),

  check(brush, object) {
    const { box, letter, skin } = brush;
    const side = Math.min(box.height, letter * 1.5);
    const square = { x: box.x, y: box.y + (box.height - side) / 2, width: side, height: side };
    brush.plate(square, object.isOn ? brush.accent : skin.plate, { round: side * 0.22, stroke: object.isOn ? "" : skin.line, thick: brush.thin * 1.5 });
    object.isOn && brush.iconIn("check", square, 0.84, brush.onAccent, { thick: 2.6 });
    brush.words(object.text, { ...box, x: box.x + side + letter * 0.7, width: box.width - side - letter * 0.7 }, { align: "start" });
  },
  toggle(brush, object) {
    const { box, letter, skin } = brush;
    const high = Math.min(box.height, letter * 1.9);
    const wide = high * 1.75;
    const slot = { x: box.x + box.width - wide, y: box.y + (box.height - high) / 2, width: wide, height: high };
    brush.words(object.text, { ...box, width: box.width - wide - letter }, { align: "start" });
    brush.plate(slot, object.isOn ? brush.accent : mix(skin.plate, skin.line, 0.8), { round: high });
    brush.path(circle(object.isOn ? slot.x + wide - high / 2 : slot.x + high / 2, slot.y + high / 2, high * 0.4), { fill: "#ffffff" });
  },
  radio(brush, object) {
    const { letter, skin } = brush;
    cellsOf(object).forEach((cell, index) => {
      const isChosen = index === object.partValue;
      const reach = Math.min(cell.height * 0.4, letter * 0.72);
      const [x, y] = [cell.x + reach + brush.thin, cell.y + cell.height / 2];
      brush.path(circle(x, y, reach), { fill: skin.plate, stroke: isChosen ? brush.accent : skin.line, strokeWidth: brush.thin * 1.6 });
      isChosen && brush.path(circle(x, y, reach * 0.55), { fill: brush.accent });
      brush.words(entriesOf(object)[index].text, { ...cell, x: x + reach + letter * 0.7, width: cell.width - reach * 2 - letter }, { align: "start" });
    });
  },
  segments(brush, object) {
    const { box, skin, letter } = brush;
    brush.plate(box, skin.plate, { stroke: skin.line });
    cellsOf(object).forEach((cell, index) => {
      const isChosen = index === object.partValue;
      isChosen && brush.plate(inner(cell, letter * 0.2, letter * 0.2), brush.accent, { round: brush.round - letter * 0.2 });
      brush.words(entriesOf(object)[index].text, inner(cell, letter * 0.4), { bold: isChosen, color: isChosen ? brush.smallOnAccent : brush.onPlate });
    });
  },
  chips(brush, object) {
    const { skin, letter } = brush;
    cellsOf(object).forEach((cell, index) => {
      const isChosen = index === object.partValue;
      const area = { ...cell, x: cell.x + letter * 0.2, width: cell.width - letter * 0.4 };
      brush.plate(area, isChosen ? brush.accent : skin.plate, { round: cell.height, stroke: isChosen ? "" : skin.line });
      brush.words(entriesOf(object)[index].text, inner(area, letter * 0.6), { color: isChosen ? brush.smallOnAccent : brush.onPlate, bold: isChosen });
    });
  },
  slider(brush, object) {
    const { box, letter, skin } = brush;
    const share = shareOf(object);
    const hasWords = !!object.text && box.height > letter * 2.2;
    const y = hasWords ? box.y + box.height - letter * 0.8 : box.y + box.height / 2;
    const reach = letter * 0.7;
    const wide = box.width - reach * 2;
    if (hasWords) {
      brush.words(object.text, { ...box, height: letter * 1.4, width: box.width * 0.75 }, { align: "start" });
      brush.words(String(Math.round(share * 100)), { ...box, height: letter * 1.4 }, { align: "end", bold: true });
    }
    brush.plate({ x: box.x + reach, y: y - letter * 0.18, width: wide, height: letter * 0.36 }, mix(skin.plate, skin.line, 0.8), { round: letter });
    brush.plate({ x: box.x + reach, y: y - letter * 0.18, width: wide * share, height: letter * 0.36 }, brush.accent, { round: letter });
    brush.path(circle(box.x + reach + wide * share, y, reach), { fill: brush.accent, stroke: "#ffffff", strokeWidth: brush.thin * 2 });
  },
  stepper(brush, object) {
    const { box, skin } = brush;
    const side = Math.min(box.height, box.width / 3);
    brush.plate(box, skin.plate, { stroke: skin.line });
    brush.iconIn("minus", { ...box, width: side }, 0.5, brush.onPlate);
    brush.iconIn("plus", { ...box, x: box.x + box.width - side, width: side }, 0.5, brush.onPlate);
    brush.words(String(object.partValue ?? 0), inner(box, side), { bold: true, color: brush.onPlate });
  },
  rating: (brush, object) => starsLook(brush, object, 5),

  top_bar(brush, object) {
    const { box, skin } = brush;
    const fill = brush.own || skin.ground;
    const color = brush.own ? brush.onAccent : brush.ink;
    brush.plate(box, fill, { round: 0 });
    brush.line(box.x, box.y + box.height, box.width);
    const cells = cellsOf(object);
    cells.forEach((cell, index) => {
      const { icon } = entriesOf(object)[index];
      icon && brush.iconIn(icon, cell, 0.46, color);
    });
    const [first, second] = [cells[0]?.width || 0, cells.length > 1 ? cells[0].width * (cells.length - 1) : 0];
    const side = Math.max(first, second);
    brush.words(object.text, { ...box, x: box.x + side, width: box.width - side * 2 }, { bold: true, color });
  },
  tab_bar: (brush, object) => tabsLook(brush, object),
  tabs(brush, object) {
    const { box, letter } = brush;
    brush.line(box.x, box.y + box.height, box.width);
    cellsOf(object).forEach((cell, index) => {
      const isChosen = index === object.partValue;
      const color = isChosen ? readable(brush.accent, brush.skin.ground) : brush.ink;
      brush.words(entriesOf(object)[index].text, inner(cell, letter * 0.3), { color, bold: isChosen });
      isChosen && brush.plate({ x: cell.x + letter * 0.4, y: cell.y + cell.height - letter * 0.2, width: cell.width - letter * 0.8,
        height: letter * 0.2 }, color, { round: letter });
    });
  },
  side_menu(brush, object) {
    const { box, letter, skin } = brush;
    brush.plate(box, skin.plate, { round: 0, stroke: skin.line });
    brush.words(object.text, { x: box.x + letter, y: box.y + letter * 0.8, width: box.width - letter * 2, height: letter * 2.2 },
      { bold: true, align: "start", size: letter * 1.2, color: brush.onPlate });
    cellsOf(object).forEach((cell, index) => {
      if (cell.y + cell.height > box.y + box.height) {
        return;
      }
      const { icon, text } = entriesOf(object)[index];
      const isChosen = index === object.partValue;
      const area = inner(cell, letter * 0.5, letter * 0.15);
      isChosen && brush.plate(area, brush.accent, { round: brush.round * 0.7 });
      const color = isChosen ? brush.smallOnAccent : brush.onPlate;
      icon && brush.icon(icon, area.x + letter * 0.5, cell.y + (cell.height - letter * 1.3) / 2, letter * 1.3, color, { isPlain: true });
      const left = icon ? letter * 2.4 : letter * 0.6;
      brush.words(text, { ...area, x: area.x + left, width: area.width - left - letter * 0.4 }, { align: "start", color });
    });
  },
  menu: (brush, object) => rowsLook(brush, object),
  dots(brush, object) {
    cellsOf(object).forEach((cell, index) => brush.path(circle(cell.x + cell.width / 2, cell.y + cell.height / 2, Math.min(cell.width, cell.height) * 0.26),
      { fill: index === (object.partValue ?? 0) ? brush.accent : brush.skin.line }));
  },

  list: (brush, object) => rowsLook(brush, object),
  settings: (brush, object) => rowsLook(brush, object, { hasArrow: true }),
  table: (brush, object) => rowsLook(brush, object, { isNumbered: true }),
  card(brush, object) {
    const { box, letter, skin } = brush;
    brush.plate(box, skin.plate, { stroke: skin.line });
    const face = { x: box.x + letter * 0.6, y: box.y + letter * 0.6, width: box.width - letter * 1.2, height: box.height - letter * 5 };
    pictureLook(brush, object, face);
    brush.words(object.text, { x: box.x + letter, y: box.y + box.height - letter * 4, width: box.width - letter * 2, height: letter * 1.6 },
      { bold: true, align: "start", color: brush.onPlate });
    brush.words(entriesOf(object)[0]?.text, { x: box.x + letter, y: box.y + box.height - letter * 2.3, width: box.width - letter * 2,
      height: letter * 1.4 }, { align: "start", size: letter * 0.88, color: quiet(brush.onPlate, skin.plate, 0.25) });
  },
  message(brush, object) {
    const fill = brush.own || brush.skin.plate;
    brush.plate(brush.box, fill, { round: brush.letter * 1.1, stroke: brush.own ? "" : brush.skin.line });
    brush.words(object.text, inner(brush.box, brush.letter * 0.9, brush.letter * 0.4), { align: "start", rows: 12,
      color: brush.own ? brush.onAccent : brush.onPlate });
  },

  title: (brush, object) => brush.words(object.text, brush.box, { bold: true, rows: Math.max(1, Math.floor(brush.box.height / (brush.letter * 1.25))),
    align: { center: "middle", right: "end" }[object.align] || "start" }),
  text: (brush, object) => brush.words(object.text, brush.box, { rows: Math.max(1, Math.floor(brush.box.height / (brush.letter * 1.25))), valign: "top",
    align: { center: "middle", right: "end" }[object.align] || "start" }),
  badge(brush, object) {
    brush.plate(brush.box, brush.accent, { round: brush.box.height });
    brush.words(object.text, inner(brush.box, brush.letter * 0.5), { bold: true, color: brush.onAccent });
  },
  divider: brush => brush.line(brush.box.x, brush.box.y + brush.box.height / 2, brush.box.width, brush.own || brush.skin.line),

  picture: (brush, object) => pictureLook(brush, object, brush.box),
  icon: (brush, object) => brush.iconIn(object.partIcon || "star", brush.box, 1, brush.own || brush.ink),
  avatar(brush, object) {
    const { x, y, width, height } = brush.box;
    const reach = Math.min(width, height) / 2;
    const [centerX, centerY] = [x + width / 2, y + height / 2];
    const outline = circle(centerX, centerY, reach);
    brush.path(outline, { fill: brush.own || brush.skin.plate, stroke: brush.skin.line, strokeWidth: brush.thin * 1.5 });
    if (object.file) {
      brush.parts.push({ picture: object.file, x: centerX - reach, y: centerY - reach, width: reach * 2, height: reach * 2, isCover: true, clip: outline });
    } else {
      brush.icon("user", centerX - reach * 0.62, centerY - reach * 0.62, reach * 1.24, brush.own ? brush.onAccent : brush.onPlate);
    }
  },
  video(brush, object) {
    pictureLook(brush, object, brush.box);
    const reach = Math.min(brush.box.width, brush.box.height) * 0.16;
    const [x, y] = [brush.box.x + brush.box.width / 2, brush.box.y + brush.box.height / 2];
    brush.path(circle(x, y, reach), { fill: SHADOW, opacity: 0.75 });
    brush.path(`M${x - reach * 0.35} ${y - reach * 0.5}l${reach * 0.9} ${reach * 0.5}l${-reach * 0.9} ${reach * 0.5}z`, { fill: "#ffffff" });
  },
  map(brush) {
    const { x, y, width, height } = brush.box;
    brush.plate(brush.box, mix(brush.skin.plate, "#8ce99a", 0.35), { stroke: brush.skin.line });
    brush.path(`M${x} ${y + height * 0.7}L${x + width * 0.55} ${y + height * 0.35}L${x + width} ${y + height * 0.5}`
      + `M${x + width * 0.3} ${y}L${x + width * 0.55} ${y + height * 0.35}L${x + width * 0.62} ${y + height}`,
    { stroke: "#ffffff", strokeWidth: Math.min(width, height) * 0.05 });
    const side = Math.min(width, height) * 0.24;
    brush.icon("pin", x + width * 0.55 - side / 2, y + height * 0.35 - side, side, "#c92a2a", { thick: 2.6 });
  },
  box: brush => brush.plate(brush.box, brush.own || brush.skin.plate, { stroke: brush.skin.line }),
  shade: brush => brush.plate(brush.box, brush.own || "#0d1017", { round: 0, opacity: 0.6 }),

  progress: (brush, object) => barLook(brush, shareOf(object)),
  spinner(brush) {
    const { x, y, width, height } = brush.box;
    const reach = Math.min(width, height) * 0.4;
    const [centerX, centerY] = [x + width / 2, y + height / 2];
    brush.path(circle(centerX, centerY, reach), { stroke: brush.skin.line, strokeWidth: reach * 0.26 });
    brush.path(`M${centerX} ${centerY - reach}a${reach} ${reach} 0 0 1 ${reach} ${reach}`, { stroke: brush.accent, strokeWidth: reach * 0.26, round: true });
  },
  toast(brush, object) {
    const { box, letter } = brush;
    const fill = brush.own || "#2b303b";
    const color = lettersOn(fill);
    brush.plate(box, fill);
    isIcon(object.partIcon) && brush.icon(object.partIcon, box.x + letter * 0.9, box.y + (box.height - letter * 1.3) / 2, letter * 1.3, color, { isPlain: true });
    const left = object.partIcon ? letter * 2.8 : letter;
    brush.words(object.text, { ...box, x: box.x + left, width: box.width - left - letter }, { align: "start", color, rows: 2 });
  },
};

// A picture of the board, or the place of one: a grey field with the sign of a picture.
function pictureLook(brush, object, area) {
  const outline = roundedBox(area.x, area.y, area.width, area.height, Math.min(brush.round, area.width / 2, area.height / 2));
  brush.path(outline, { fill: brush.own || mix(brush.skin.plate, brush.skin.line, 0.45), stroke: brush.skin.line, strokeWidth: brush.thin });
  if (object.file) {
    brush.parts.push({ picture: object.file, ...area, isCover: true, clip: outline });
  } else {
    brush.iconIn("picture", area, 0.36, brush.onPlate);
  }
}

export const DRAWN_PARTS = Object.keys(DRAW);
export function drawPart(object, skin) {
  const brush = new Brush(object, skin);
  (DRAW[object.piece] || DRAW.box)(brush, object);
  return brush.parts;
}
