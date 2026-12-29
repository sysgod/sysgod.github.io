// An object becomes a few simple parts: { path } | { lines } | { picture }. The canvas of the page and the SVG of the server draw the same
// parts.
import { PALETTE, reactionsOf, TYPE_LABEL, votesOf } from "./objects.mjs";
import { BLOCK_DRAWERS } from "./drawers.mjs";
import { statePlate } from "./formats.mjs";
import { badges, bulleted, lookOf, strokeOf, TEXT_MARGIN, textBlock } from "./parts.mjs";
import { pointAlong, roundedPath, routeConnector, strokePoints } from "./geometry.mjs";
import { borderOf, fillColor, lettersOn, LIGHT_LETTERS, strongColor, THEMES } from "./colors.mjs";
import { closedParts, cornersOf, creditParts, leadSign, wordsAlong } from "./draw_canvas.mjs";
import { artParts, isLive } from "./sticker_art.mjs";
import { cutOf } from "./picture_cut.mjs";
import { tailed } from "./draw_diagrams.mjs";
import { jumpsOver, labelsOf, lineEnd, ONE_LINE } from "./lines.mjs";
import { hasMath, mathBlock } from "./math_words.mjs";
import { dependLook } from "./dependencies.mjs";
import { signPath } from "./marks.mjs";
import { pressedPath } from "./pen_shape.mjs";
import { roundedBox, SHAPE_FORMS } from "./shapes.mjs";
import { labelPlate, LINE_HEIGHT, measureText, wrapClamped, wrapText } from "./text.mjs";
import { wideOf } from "./fonts.mjs";
import { hasList, richHeight } from "./word_looks.mjs";
import { layoutOf, WIDGET_DRAWERS } from "./widgets.mjs";

export { borderOf, fillColor, lettersOn, strokeOf, strongColor, THEMES };

export const FRAME_TITLE_SIZE = 22;
const PRIORITY_COLOR = { blocker: "#e03131", high: "#e8590c", normal: "#1c7ed6", low: "#868e96" };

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

function drawSticky(object, { theme, hidesAuthors: hidesAll = false, marksColors = false }) {
  const hidesAuthors = hidesAll || object.isNameless;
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
  const sign = marksColors && signPath(object.color || "yellow", object.x + object.width - 18, object.y + 6);
  if (sign) {
    parts.push({ path: sign, fill: letters, opacity: 0.7 });
  }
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

function drawShape(object, { theme, objects }) {
  const color = fillColor(object.color || "white");
  const form = (SHAPE_FORMS[object.shape] || SHAPE_FORMS.rectangle)(object.x, object.y, object.width, object.height,
    tailed(object, objects));
  let [left, top] = form.inner;
  const [, , wide, high] = form.inner;
  // Turned over, the outline is a mirror picture, and the words stay readable in the mirrored place.
  left = object.flipX ? 1 - left - wide : left;
  top = object.flipY ? 1 - top - high : top;
  const margin = Math.min(TEXT_MARGIN, object.width * 0.1, object.height * 0.1);
  const tags = object.tags?.length ? tagRow(object, object.y + object.height - 6) : { parts: [], height: 0 };
  const box = {
    x: object.x + object.width * left + margin, y: object.y + object.height * top + margin,
    width: Math.max(10, object.width * wide - margin * 2), height: Math.max(10, object.height * high - margin * 2 - tags.height),
  };
  const border = object.strokeColor ? strongColor(object.strokeColor, theme) : borderOf(color);
  const style = strokeOf(object, form.dash || "solid");
  const width = (object.lineWidth || 2) * (form.thick || 1);
  const line = style ? { stroke: border, strokeWidth: width, dash: style, round: style === "dot" } : {};
  const thin = { stroke: border, strokeWidth: object.lineWidth || 2, round: true };
  const parts = [];
  form.path = cornersOf(object) || form.path;
  if (form.behind) {
    parts.push({ path: form.behind, fill: color, ...line });
  }
  if (form.path) {
    parts.push({ path: form.path, fill: form.isBare ? border : color, ...(form.isBare ? { opacity: 0.35 } : form.isOpen ? {} : line),
      ...(form.isHollow ? { fill: color, opacity: 0.55 } : {}), ...(form.isGlass ? { opacity: 0.3 } : {}) });
    if ((form.isHollow || form.isGlass) && style) {
      parts.push({ path: form.path, ...line });
    }
  }
  if (form.extra) {
    parts.push({ path: form.extra, ...thin, ...(form.isSign ? { stroke: lettersOn(color), strokeWidth: Math.max(1.5, object.width / 32) } : {}) });
  }
  if (form.dashed) {
    parts.push({ path: form.dashed, ...thin, dash: "dash" });
  }
  if (form.marks) {
    parts.push({ path: form.marks, fill: border });
  }
  (form.words || []).forEach(({ size, ...line }) => parts.push({ lines: [line], size, bold: true, color: lettersOn(color),
    anchor: "middle" }));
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
      parts.push(...(hasMath(object.text) ? mathBlock : textBlock)(object.text, box, { ...look, align: look.align || form.anchor || "center",
        valign: look.valign || form.valign || "middle", color: letters, largest: form.valign === "top" ? 18 : 24 }));
    }
  }
  return [...parts, ...tags.parts, ...badges(object)];
}

export function textHeight(object) {
  const size = object.textSize || 24;
  const width = object.width / wideOf(object.font);
  if (object.looks || hasList(object.text)) {
    return richHeight(object.text, object.looks, width, size, object);
  }
  return Math.ceil(wrapText(bulleted(object.text || " ", object.bullets), width, size,
    object.bold).lines.length * size * LINE_HEIGHT);
}

function plate(text, [x, y], size, theme, longest, { textColor, bold, italic, isPlain } = {}) {
  const { lines, width, height } = labelPlate(text, size, longest);
  const top = y - height / 2;
  return [
    ...(isPlain ? [] : [{ path: roundedBox(x - width / 2, top, width, height, 6), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1 }]),
    { lines: lines.map((line, index) => ({ text: line, x, y: top + 2 + size * LINE_HEIGHT * (index + 0.78) })), size,
      color: textColor ? strongColor(textColor, theme) : theme.ink, bold, italic, anchor: "middle" },
  ];
}

function drawConnector(connector, { objects, theme }) {
  const object = connector.depend ? { ...connector, ...dependLook(connector, objects) } : connector;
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
  labelsOf(object, route.points).forEach(({ text, share, size }) => parts.push(...(object.textAlong
    ? wordsAlong(text, route.points, share, { size, bold: object.bold, color: object.textColor ? strongColor(object.textColor, theme) : theme.ink })
      .parts : plate(text, pointAlong(route.points, share), size, theme, object.oneLine ? ONE_LINE : undefined, object))));
  return parts;
}

function drawPen(object, { theme }) {
  const points = strokePoints(object);
  if (!points.length) {
    return [];
  }
  const path = points.length === 1 ? `M${points[0][0]} ${points[0][1]}l0.1 0` : roundedPath(points, 6);
  const opacity = object.pen === "marker" ? 0.4 : 1;
  if (object.pressure?.length === points.length && object.pen !== "marker") {
    return [{ path: pressedPath(points, object.pressure, object.lineWidth || 4), fill: strongColor(object.color, theme), opacity }];
  }
  return [{ path, stroke: strongColor(object.color, theme), strokeWidth: object.lineWidth || 4, round: true, opacity }];
}

// A line around the picture, along the outline it is cut to.
function edgeOf(object, theme) {
  const style = object.lineWidth || object.strokeColor ? strokeOf(object, "solid") : "";
  return style ? [{ path: cutOf(object) || roundedBox(object.x, object.y, object.width, object.height, 0), dash: style, round: style === "dot",
    stroke: strongColor(object.strokeColor, theme), strokeWidth: object.lineWidth || 2 }] : [];
}

function drawPicture(object, { theme }) {
  return [
    // Only until the picture is here: under a sign with a clear ground nothing may lie.
    { path: cutOf(object) || roundedBox(object.x, object.y, object.width, object.height, 2), fill: theme.sheetLine, until: object.file },
    { picture: object.file, x: object.x, y: object.y, width: object.width, height: object.height, crop: object.crop, flipX: object.flipX,
      flipY: object.flipY, clip: cutOf(object) },
    ...edgeOf(object, theme),
    ...badges(object),
    ...creditParts(object, theme),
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
    dash: strokeOf(object, "") }, ...statePlate(object, object.x + object.width, object.y - 30).parts,
  ...(object.isClosed ? closedParts(object, theme) : [])];
}

function drawSticker(object, { theme }) {
  if (object.art) {
    return [...artParts(object, theme, votesOf(object)), ...(isLive(object) ? [] : badges(object))];
  }
  const size = Math.min(object.width, object.height) * 0.82;
  return [{ lines: [{ text: object.emoji || "👍", x: object.x + object.width / 2, y: object.y + object.height / 2 + size * 0.36 }], size,
    color: theme.ink, anchor: "middle" }];
}

// A file or a page of another site: the canvas shows its card, the page opens the real thing over it when asked (embeds.mjs).
const lengthOf = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

// A video shows its still and its length; a place kept for one says what belongs here.
function drawFilm(object, theme) {
  const { x, y, width, height } = object;
  const side = Math.min(72, width / 4, height / 3);
  const [middleX, middleY] = [x + width / 2, y + height / 2];
  const sign = { path: `M${middleX - side * 0.14} ${middleY - side * 0.2}v${side * 0.4}l${side * 0.36} ${-side * 0.2}z`, fill: LIGHT_LETTERS };
  const plate = { path: roundedBox(middleX - side / 2, middleY - side / 2, side, side, side * 0.28), fill: object.file ? theme.accent : theme.muted };
  const name = wrapClamped(object.text || object.name || "Место под видео", width - 110, 16, 1, true)[0];
  if (!object.file) {
    return [{ path: roundedBox(x, y, width, height, 10), fill: theme.card, stroke: theme.muted, strokeWidth: 2, dash: "dash" }, plate, sign,
      { lines: [{ text: name, x: middleX, y: middleY + side / 2 + 26 }], size: 16, bold: true, color: theme.muted, anchor: "middle" }];
  }
  const label = [object.described ? "с описанием" : "", object.seconds ? lengthOf(object.seconds) : ""].filter(Boolean).join(" · ");
  return [{ path: roundedBox(x, y, width, height, 10), fill: "#111418", stroke: theme.sheetLine, strokeWidth: 1.5 },
    { picture: object.still, x: x + 2, y: y + 2, width: width - 4, height: height - 38, isCover: true }, plate, sign,
    { lines: [{ text: name, x: x + 12, y: y + height - 12 }], size: 16, bold: true, color: LIGHT_LETTERS, anchor: "start" },
    ...(label ? [{ lines: [{ text: label, x: x + width - 12, y: y + height - 12 }], size: 13, color: LIGHT_LETTERS, anchor: "end" }] : [])];
}

// A document shows its first page; the ending of its name says which program it comes from.
function drawPaper(object, theme) {
  const { x, y, width, height } = object;
  const name = object.text || object.name || TYPE_LABEL.media;
  const [, ending = ""] = /\.(\w{1,5})$/.exec(object.name || "") || [];
  const room = ending ? ending.length * 10 + 22 : 0;
  return [{ path: roundedBox(x, y, width, height, 10), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 },
    { picture: object.still, x: x + 2, y: y + 2, width: width - 4, height: Math.max(8, height - 40), isCover: true },
    { path: `M${x} ${y + height - 38}h${width}`, stroke: theme.sheetLine, strokeWidth: 1 },
    { lines: [{ text: wrapClamped(name, width - room - 28, 15, 1, true)[0], x: x + 12, y: y + height - 14 }], size: 15, bold: true, color: theme.ink, anchor: "start" },
    ...(ending ? [{ path: roundedBox(x + width - room - 4, y + height - 30, room - 4, 22, 6), fill: theme.accent },
      { lines: [{ text: ending.toUpperCase(), x: x + width - room / 2 - 6, y: y + height - 14 }], size: 12, bold: true, color: LIGHT_LETTERS, anchor: "middle" }] : [])];
}

function drawOutside(object, { theme }) {
  if (object.type === "media" && !object.track && (object.still || (!object.file && /^video/.test(object.mime || "")))) {
    return /^video/.test(object.mime || "") ? drawFilm(object, theme) : drawPaper(object, theme);
  }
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
    object.seconds ? lengthOf(object.seconds) : ""].filter(Boolean).join(" · ");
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
for (const [type, { draw, layout }] of Object.entries(BLOCK_DRAWERS)) {
  // partsOf goes along: a document draws the things that lie in it.
  DRAWERS[type] = !draw ? DRAWERS[type] : (object, context) => draw(object, { ...context, partsOf }, layout && layoutOf(object, context.objects));
}

// context = { objects: Map, theme, facts? }
export function partsOf(object, context) {
  const parts = (DRAWERS[object.type] || drawUnknown)(object, context);
  return Number.isFinite(object.x) && object.type !== "comment" ? [...parts, ...reactionBadges(object, context.theme),
    ...(object.leadsTo ? leadSign(object, context.theme) : [])] : parts;
}
