// An object becomes a few simple parts: { path } | { lines } | { picture }. The canvas of the page and the SVG of the server draw the same
// parts.
import { PALETTE, reactionsOf, TYPE_LABEL, votesOf } from "./objects.mjs";
import { pointAlong, roundedPath, routeConnector, strokePoints } from "./geometry.mjs";
import { borderOf, fillColor, lettersOn, LIGHT_LETTERS, strongColor, THEMES } from "./colors.mjs";
import { jumpsOver, labelsOf, lineEnd } from "./lines.mjs";
import { roundedBox, SHAPE_FORMS } from "./shapes.mjs";
import { fitText, labelPlate, LINE_HEIGHT, measureText, wrapClamped, wrapText } from "./text.mjs";
import { WIDGET_DRAWERS } from "./widgets.mjs";

export { borderOf, fillColor, lettersOn, strongColor, THEMES };

export const FRAME_TITLE_SIZE = 22;
const TEXT_MARGIN = 14;
const PRIORITY_COLOR = { blocker: "#e03131", high: "#e8590c", normal: "#1c7ed6", low: "#868e96" };

const BULLETS = { dot: () => "•  ", number: index => `${index + 1}.  `, check: () => "☐  " };

function bulleted(text, bullets) {
  const mark = BULLETS[bullets];
  return mark ? text.split("\n").map((line, index) => (line.trim() ? mark(index) + line : line)).join("\n") : text;
}

// How the words of an object look. The same fields work for a sticky, a shape and a text.
const lookOf = object => ({ align: object.align, valign: object.valign, size: object.textSize, bold: object.bold, italic: object.italic,
  underline: object.underline || !!object.href, strike: object.strike, font: object.font, bullets: object.bullets,
  highlight: object.highlight });

function textBlock(given, box, { align = "center", valign = "middle", color, size, bold, largest, bullets, highlight, ...style }) {
  const text = bulleted(given, bullets);
  const fitted = size ? { size, lines: wrapText(text, box.width, size, bold).lines } : fitText(text, box.width, box.height,
    { largest, bold });
  const lineHeight = fitted.size * LINE_HEIGHT;
  const free = box.height - fitted.lines.length * lineHeight;
  const top = box.y + { top: 0, middle: free / 2, bottom: free }[valign];
  const x = { left: box.x, center: box.x + box.width / 2, right: box.x + box.width }[align];
  const block = {
    lines: fitted.lines.map((line, index) => ({ text: line, x, y: top + lineHeight * (index + 0.78) })),
    size: fitted.size, bold, color, anchor: { left: "start", center: "middle", right: "end" }[align], ...style,
  };
  if (!highlight) {
    return [block];
  }
  const share = { left: 0, center: 0.5, right: 1 }[align];
  const marks = block.lines.filter(line => line.text.trim()).map(line => {
    const width = measureText(line.text, fitted.size, bold) + 6;
    return roundedBox(line.x - width * share - 3 * (1 - share * 2), line.y - fitted.size * 0.92, width, lineHeight, 3);
  });
  return [{ path: marks.join(""), fill: fillColor(highlight) }, { ...block, color: lettersOn(fillColor(highlight)) }];
}

function badges(object) {
  const parts = [];
  const votes = votesOf(object);
  const line = object.y + object.height;
  let right = object.x + object.width - 8;
  const badge = (text, fill) => {
    const width = Math.max(24, measureText(text, 13, true) + 14);
    parts.push({ path: roundedBox(right - width, line - 32, width, 24, 12), fill });
    parts.push({ lines: [{ text, x: right - width / 2, y: line - 15 }], size: 13, bold: true, color: LIGHT_LETTERS, anchor: "middle" });
    right -= width + 6;
  };
  if (votes) {
    badge(String(votes), "#7048e8");
  }
  if (object.item) {
    badge(object.item, "#1f2329");
  }
  return parts;
}

// Emoji reactions stand on the lower edge of any object, the way they do in a chat.
export function reactionBadges(object, theme) {
  const parts = [];
  let left = object.x + 6;
  for (const [emoji, people] of reactionsOf(object).slice(0, 8)) {
    const count = people.length > 1 ? String(people.length) : "";
    const width = 30 + (count ? measureText(count, 13, true) + 6 : 0);
    const top = object.y + object.height - 5;
    parts.push({ path: roundedBox(left, top, width, 26, 13), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 });
    parts.push({ lines: [{ text: emoji, x: left + 15, y: top + 18.5 }], size: 15, color: theme.ink, anchor: "middle" });
    if (count) {
      parts.push({ lines: [{ text: count, x: left + width - 8, y: top + 18 }], size: 13, bold: true, color: theme.ink, anchor: "end" });
    }
    left += width + 4;
  }
  return parts;
}

export const TAG_SIZE = 12;
const TAG_HEIGHT = 20;

// Tags of a sticky: coloured plates in rows, from the bottom up. Returns their parts and the height they take.
function tagRow(object, bottom) {
  const inner = object.width - 16;
  const rows = [[]];
  let used = 0;
  for (const tag of object.tags || []) {
    const [name, color] = tag.split("|");
    const [text] = wrapClamped(name, Math.max(30, inner - 14), TAG_SIZE, 1, true);
    const width = Math.min(inner, measureText(text, TAG_SIZE, true) + 14);
    if (used && used + width > inner) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1].push({ text, color, left: used, width });
    used += width + 4;
  }
  const height = object.tags?.length ? rows.length * (TAG_HEIGHT + 4) : 0;
  const parts = rows.flatMap((row, index) => row.flatMap(({ text, color, left, width }) => {
    const x = object.x + 8 + left;
    const y = bottom - height + index * (TAG_HEIGHT + 4);
    const fill = PALETTE[color]?.strong || PALETTE.gray.strong;
    return [{ path: roundedBox(x, y, width, TAG_HEIGHT, 6), fill },
      { lines: [{ text, x: x + 7, y: y + 14.5 }], size: TAG_SIZE, bold: true, color: lettersOn(fill), anchor: "start" }];
  }));
  return { parts, height };
}

function drawSticky(object, { theme, hidesAuthors = false }) {
  const color = fillColor(object.color || "yellow");
  const letters = object.textColor ? strongColor(object.textColor, theme) : lettersOn(color);
  let bottom = object.authorName && !hidesAuthors ? 26 : TEXT_MARGIN;
  if (votesOf(object) || object.item) {
    bottom = 38;
  }
  const tags = tagRow(object, object.y + object.height - bottom);
  const box = {
    x: object.x + TEXT_MARGIN, y: object.y + TEXT_MARGIN, width: Math.max(10, object.width - TEXT_MARGIN * 2),
    height: Math.max(10, object.height - TEXT_MARGIN - bottom - tags.height),
  };
  const parts = [
    { path: roundedBox(object.x + 2, object.y + 5, object.width - 4, object.height, 6), fill: "#000000", opacity: 0.13 },
    { path: roundedBox(object.x, object.y, object.width, object.height, 4), fill: color },
  ];
  if (object.privateOf && !object.text) {
    const line = width => roundedBox(object.x + (object.width - width) / 2, object.y + object.height / 2, width, 12, 6);
    parts.push({ path: line(object.width * 0.6), fill: letters, opacity: 0.25 });
  }
  parts.push(...textBlock(object.text || "", box, { ...lookOf(object), color: letters, largest: 40 }), ...tags.parts);
  if (object.authorName && !hidesAuthors) {
    const [name] = wrapClamped(object.authorName, object.width / 2, 12, 1);
    parts.push({ lines: [{ text: name, x: object.x + 10, y: object.y + object.height - 10 }], size: 12, color: letters, opacity: 0.6,
      anchor: "start" });
  }
  return [...parts, ...badges(object)];
}

// A class: words between lines of dashes go into sections one under another, the first one is the name.
function classSections(object, letters, line) {
  const sections = object.text.split(/\n\s*-{2,}\s*(?:\n|$)/);
  const size = object.textSize || 15;
  const parts = [];
  let top = object.y;
  sections.forEach((text, index) => {
    const { lines } = wrapText(text, object.width - 20, size, index === 0);
    const height = lines.length * size * LINE_HEIGHT + 14;
    if (index) {
      parts.push({ path: `M${object.x} ${top}h${object.width}`, ...line });
    }
    const x = index ? object.x + 10 : object.x + object.width / 2;
    parts.push({ lines: lines.map((entry, row) => ({ text: entry, x, y: top + 7 + size * LINE_HEIGHT * (row + 0.78) })), size,
      bold: index === 0, color: letters, anchor: index ? "start" : "middle" });
    top += height;
  });
  return parts.filter(part => !part.lines || part.lines[0].y < object.y + object.height);
}

export const strokeOf = (object, usual) => (object.stroke ? { none: "" }[object.stroke] ?? object.stroke : object.dash ? "dash" : usual);

function drawShape(object, { theme }) {
  const color = fillColor(object.color || "white");
  const form = (SHAPE_FORMS[object.shape] || SHAPE_FORMS.rectangle)(object.x, object.y, object.width, object.height);
  let [left, top] = form.inner;
  const [, , wide, high] = form.inner;
  // Turned over, the outline is a mirror picture, and the words stay readable in the mirrored place.
  left = object.flipX ? 1 - left - wide : left;
  top = object.flipY ? 1 - top - high : top;
  const margin = Math.min(TEXT_MARGIN, object.width * 0.1, object.height * 0.1);
  const box = {
    x: object.x + object.width * left + margin, y: object.y + object.height * top + margin,
    width: Math.max(10, object.width * wide - margin * 2), height: Math.max(10, object.height * high - margin * 2),
  };
  const border = object.strokeColor ? strongColor(object.strokeColor, theme) : borderOf(color);
  const style = strokeOf(object, "solid");
  const width = (object.lineWidth || 2) * (form.thick || 1);
  const line = style ? { stroke: border, strokeWidth: width, dash: style, round: style === "dot" } : {};
  const thin = { stroke: border, strokeWidth: object.lineWidth || 2, round: true };
  const parts = [];
  if (form.behind) {
    parts.push({ path: form.behind, fill: color, ...line });
  }
  if (form.path) {
    parts.push({ path: form.path, fill: form.isBare ? border : color, ...(form.isBare ? { opacity: 0.35 } : line),
      ...(form.isHollow ? { fill: color, opacity: 0.55 } : {}) });
    if (form.isHollow && style) {
      parts.push({ path: form.path, ...line });
    }
  }
  if (form.extra) {
    parts.push({ path: form.extra, ...thin });
  }
  if (form.dashed) {
    parts.push({ path: form.dashed, ...thin, dash: "dash" });
  }
  if (form.marks) {
    parts.push({ path: form.marks, fill: border });
  }
  if (object.flipX || object.flipY) {
    // a b c d e f of a matrix: the outline is turned over around the middle of its box.
    const [across, down] = [object.flipX ? -1 : 1, object.flipY ? -1 : 1];
    const mirror = [across, 0, 0, down, object.flipX ? object.x * 2 + object.width : 0, object.flipY ? object.y * 2 + object.height : 0];
    parts.forEach(part => Object.assign(part, { mirror }));
  }
  if (object.text) {
    const isOnBoard = form.isPlainText || form.below || !form.path;
    const letters = object.textColor ? strongColor(object.textColor, theme) : isOnBoard ? theme.ink : lettersOn(color);
    if (form.isSections) {
      parts.push(...classSections(object, letters, thin));
    } else if (form.below) {
      const size = object.textSize || 15;
      const lines = wrapClamped(object.text, Math.max(object.width, 120), size, 3, object.bold);
      parts.push({ lines: lines.map((text, index) => ({ text, x: object.x + object.width / 2,
        y: object.y + object.height + 4 + size * LINE_HEIGHT * (index + 0.78) })), size, bold: object.bold, color: letters,
          anchor: "middle" });
    } else {
      const look = lookOf(object);
      parts.push(...textBlock(object.text, box, { ...look, align: look.align || form.anchor || "center",
        valign: look.valign || form.valign || "middle", color: letters, largest: form.valign === "top" ? 18 : 24 }));
    }
  }
  return [...parts, ...badges(object)];
}

export function textHeight(object) {
  const size = object.textSize || 24;
  return Math.ceil(wrapText(bulleted(object.text || " ", object.bullets), object.width, size,
    object.bold).lines.length * size * LINE_HEIGHT);
}

function plate(text, [x, y], size, theme) {
  const { lines, width, height } = labelPlate(text, size);
  const top = y - height / 2;
  return [
    { path: roundedBox(x - width / 2, top, width, height, 6), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1 },
    { lines: lines.map((line, index) => ({ text: line, x, y: top + 2 + size * LINE_HEIGHT * (index + 0.78) })), size, color: theme.ink,
      anchor: "middle" },
  ];
}

function drawConnector(object, { objects, theme }) {
  const route = routeConnector(object, objects);
  if (!route) {
    return [];
  }
  const width = object.lineWidth || 3;
  const line = { stroke: strongColor(object.color, theme), strokeWidth: width, round: true };
  const path = object.jumps && object.style !== "curve" ? jumpsOver(object, route.points, objects) : route.path;
  const parts = [{ path, ...line, dash: strokeOf(object, "") }];
  const headSize = 9 + width * 2.4;
  for (const [kind, points] of [[object.toEnd || "arrow", route.points], [object.fromEnd || "none", [...route.points].reverse()]]) {
    const end = lineEnd(kind, points, headSize);
    if (end.hollow) {
      parts.push({ path: end.hollow, ...line, fill: theme.board });
    }
    if (end.fill) {
      parts.push({ path: end.fill, ...line, strokeWidth: 1, fill: line.stroke });
    }
    if (end.stroke) {
      parts.push({ path: end.stroke, ...line });
    }
  }
  labelsOf(object, route.points).forEach(({ text, share, size }) => parts.push(...plate(text, pointAlong(route.points, share), size,
    theme)));
  return parts;
}

function drawPen(object, { theme }) {
  const points = strokePoints(object);
  if (!points.length) {
    return [];
  }
  const path = points.length === 1 ? `M${points[0][0]} ${points[0][1]}l0.1 0` : roundedPath(points, 6);
  const opacity = object.pen === "marker" ? 0.4 : 1;
  return [{ path, stroke: strongColor(object.color, theme), strokeWidth: object.lineWidth || 4, round: true, opacity }];
}

function drawPicture(object, { theme }) {
  return [
    { path: roundedBox(object.x, object.y, object.width, object.height, 2), fill: theme.sheetLine },
    { picture: object.file, x: object.x, y: object.y, width: object.width, height: object.height, crop: object.crop, flipX: object.flipX,
      flipY: object.flipY },
    ...badges(object),
  ];
}

// facts: what the services answered about a card; without them the card still says what it is.
function drawCard(object, { theme, facts }) {
  const { x, y, width, height } = object;
  const known = (facts && facts.get(`${object.type}:${object.code || object.path}`)) || {};
  let inner = Math.max(20, width - 32);
  const parts = [{ path: roundedBox(x, y, width, height, 10), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 }];
  const edge = color => parts.push({ path: roundedBox(x, y, 6, height, 3), fill: color });
  const line = (text, top, size, color, bold = false, count = 1) => {
    const lines = wrapClamped(text, inner, size, count, bold);
    parts.push({
      lines: lines.map((entry, index) => ({ text: entry, x: x + 18, y: y + top + index * size * LINE_HEIGHT })), size, color, bold,
        anchor: "start",
    });
    return lines.length;
  };
  const rows = (top, size) => Math.max(1, Math.floor((height - top - 30) / (size * LINE_HEIGHT)) + 1);
  if (object.type === "card") {
    edge(PRIORITY_COLOR[known.priority] || PRIORITY_COLOR.low);
    line(`${object.code}${known.status ? ` · ${known.status}` : ""}`, 26, 14, known.closed ? "#2f9e44" : theme.muted, true);
    line(known.title || known.problem || "Запись трекера", 50, 17, theme.ink, true, rows(50, 17));
    line([known.priorityLabel, known.person].filter(Boolean).join(" · "), height - 14, 13, theme.muted);
  } else if (object.type === "wiki") {
    edge("#0c8599");
    line(known.title || object.path.split("/").pop(), 32, 17, theme.ink, true, rows(32, 17));
    line(known.problem || `Вики · ${object.path}`, height - 14, 13, theme.muted);
  } else {
    edge("#1c7ed6");
    const cover = object.file ? Math.round(Math.min(width * 0.36, height * 1.5)) : 0;
    if (cover) {
      parts.push({ picture: object.file, x: x + width - cover - 8, y: y + 8, width: cover, height: height - 16, isCover: true });
      inner -= cover;
    }
    const count = line(object.text || object.url, 32, 17, theme.ink, true, object.notes ? Math.min(2, rows(32, 17)) : rows(32, 17));
    const top = 32 + count * 17 * LINE_HEIGHT;
    if (object.notes && height - top > 34) {
      line(object.notes, top, 13, theme.muted, false, Math.floor((height - top - 34) / (13 * LINE_HEIGHT)) + 1);
    }
    line(object.url.replace(/^https?:\/\//, ""), height - 14, 13, theme.accent);
  }
  return [...parts, ...badges({ ...object, item: "" })];
}

function drawComment(object, { theme }) {
  const { x, y } = object;
  const fill = object.resolved ? "#868e96" : theme.accent;
  const letter = object.resolved ? "✓" : (object.authorName || "?").slice(0, 1).toUpperCase();
  return [
    { path: `M${x} ${y + 36}v-18a18 18 0 1 1 18 18z`, fill, stroke: theme.sheet, strokeWidth: 2 },
    { lines: [{ text: letter, x: x + 18, y: y + 24 }], size: 16, bold: true, color: LIGHT_LETTERS, anchor: "middle" },
  ];
}

function drawText(object, { theme }) {
  const look = { ...lookOf(object), align: object.align || "left", valign: "top", color: strongColor(object.color, theme),
    size: object.textSize || 24 };
  return [...textBlock(object.text || "", object, look), ...badges(object)];
}

function drawFrame(object, { theme }) {
  const fill = object.color ? fillColor(object.color) : theme.sheet;
  const stroke = object.strokeColor ? strongColor(object.strokeColor, theme) : theme.sheetLine;
  return [{ path: roundedBox(object.x, object.y, object.width, object.height, 6), fill, stroke, strokeWidth: object.lineWidth || 2,
    dash: strokeOf(object, "") }];
}

function drawSticker(object, { theme }) {
  const size = Math.min(object.width, object.height) * 0.82;
  return [{ lines: [{ text: object.emoji || "👍", x: object.x + object.width / 2, y: object.y + object.height / 2 + size * 0.36 }], size,
    color: theme.ink, anchor: "middle" }];
}

// A file or a page of another site: the canvas shows its card, the page opens the real thing over it when asked (embeds.mjs).
function drawOutside(object, { theme }) {
  const { x, y, width, height } = object;
  const isEmbed = object.type === "embed";
  const side = Math.min(48, height - 24, width / 4);
  const middle = isEmbed ? [x + width / 2, y + height / 2] : [x + 14 + side / 2, y + height / 2];
  const sign = isEmbed || /^(audio|video)\//.test(object.mime || "")
    ? `M${middle[0] - side * 0.14} ${middle[1] - side * 0.2}v${side * 0.4}l${side * 0.36} ${-side * 0.2}z`
    : `M${middle[0] - side * 0.17} ${middle[1] - side * 0.24}h${side * 0.22}l${side * 0.12} ${side * 0.12}v${side * 0.36}h${-side * 0.34}z`;
  const name = object.text || object.name || object.url || TYPE_LABEL[object.type];
  const parts = [{ path: roundedBox(x, y, width, height, 10), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 },
    ...(isEmbed && object.file ? [{ picture: object.file, x: x + 2, y: y + 2, width: width - 4, height: height - 42, isCover: true }] : []),
    { path: roundedBox(middle[0] - side / 2, middle[1] - side / 2, side, side, side * 0.28), fill: theme.accent },
    { path: sign, fill: LIGHT_LETTERS }];
  if (isEmbed) {
    parts.push({ lines: [{ text: wrapClamped(name, width - 28, 16, 1, true)[0], x: x + 14, y: y + height - 16 }], size: 16, bold: true,
      color: theme.ink, anchor: "start" });
    return parts;
  }
  const lines = wrapClamped(name, width - side - 42, 16, 2, true);
  parts.push({ lines: lines.map((text, index) => ({ text, x: x + side + 28, y: y + height / 2 - 4 + (index - (lines.length - 1)) * 20 })),
    size: 16, bold: true, color: theme.ink, anchor: "start" });
  const ending = /\.(\w{2,5})$/.exec(object.name || "")?.[1].toUpperCase() || "";
  const about = [object.track ? "Рассказ по доске" : /pdf/.test(object.mime || "") ? "PDF" : ending,
    object.seconds ? `${Math.floor(object.seconds / 60)}:${String(object.seconds % 60).padStart(2, "0")}` : ""].filter(Boolean).join(" · ");
  parts.push({ lines: [{ text: about, x: x + side + 28, y: y + height / 2 + 20 }], size: 13, color: theme.muted, anchor: "start" });
  return parts;
}

// A type this page does not know yet (it was written by a newer page): a grey plate instead of a broken board.
function drawUnknown(object, { theme }) {
  if (![object.x, object.y, object.width, object.height].every(Number.isFinite)) {
    return [];
  }
  return [{ path: roundedBox(object.x, object.y, object.width, object.height, 8), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 2,
    dash: "dash" }, ...textBlock(`Обновите страницу: здесь «${object.type}»`, object, { color: theme.muted, largest: 16 })];
}

const DRAWERS = {
  sticky: drawSticky, shape: drawShape, connector: drawConnector, pen: drawPen, picture: drawPicture, card: drawCard, wiki: drawCard,
  link: drawCard, comment: drawComment, text: drawText, frame: drawFrame, reply: () => [], sticker: drawSticker, media: drawOutside,
  embed: drawOutside, ...WIDGET_DRAWERS,
};

// context = { objects: Map, theme, facts? }
export function partsOf(object, context) {
  const parts = (DRAWERS[object.type] || drawUnknown)(object, context);
  return Number.isFinite(object.x) && object.type !== "comment" ? [...parts, ...reactionBadges(object, context.theme)] : parts;
}
