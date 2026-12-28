// An object becomes a few simple parts: { path } | { lines } | { picture }. The canvas of the page and the SVG of the server draw the same
// parts.
import { PALETTE, votesOf } from "./objects.mjs";
import { arrowHead, pointAlong, roundedPath, routeConnector, strokePoints } from "./geometry.mjs";
import { fitText, LINE_HEIGHT, measureText, wrapClamped, wrapText } from "./text.mjs";

export const THEMES = {
  light: { board: "#f4f5f7", dot: "#d3d7dd", ink: "#1f2329", muted: "#667080", sheet: "#ffffff", sheetLine: "#cfd4db", card: "#ffffff",
    accent: "#257de0" },
  dark: { board: "#17181b", dot: "#2f3238", ink: "#eceef1", muted: "#a0a7b1", sheet: "#1f2125", sheetLine: "#3a3e46", card: "#26292e",
    accent: "#4c9ff0" },
};
export const FRAME_TITLE_SIZE = 22;
const DARK_LETTERS = "#1f2329";
const LIGHT_LETTERS = "#ffffff";
const TEXT_MARGIN = 14;
const PRIORITY_COLOR = { blocker: "#e03131", high: "#e8590c", normal: "#1c7ed6", low: "#868e96" };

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

function lettersOn(color) {
  const [red, green, blue] = [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16));
  return red * 0.299 + green * 0.587 + blue * 0.114 > 140 ? DARK_LETTERS : LIGHT_LETTERS;
}

function borderOf(color) {
  const parts = [1, 3, 5].map(start => Math.round(parseInt(color.slice(start, start + 2), 16) * 0.62));
  return `#${parts.map(part => part.toString(16).padStart(2, "0")).join("")}`;
}

function roundedBox(x, y, width, height, radius) {
  const corner = Math.min(radius, width / 2, height / 2);
  return `M${x + corner} ${y}h${width - corner * 2}q${corner} 0 ${corner} ${corner}v${height - corner * 2}q0 ${corner} ${-corner} ${corner}`
    + `h${corner * 2 - width}q${-corner} 0 ${-corner} ${-corner}v${corner * 2 - height}q0 ${-corner} ${corner} ${-corner}z`;
}

function ellipse(x, y, width, height) {
  return `M${x} ${y + height / 2}a${width / 2} ${height / 2} 0 1 0 ${width} 0a${width / 2} ${height / 2} 0 1 0 ${-width} 0z`;
}

function cloud(x, y, width, height) {
  const at = (shareX, shareY) => `${x + width * shareX} ${y + height * shareY}`;
  return `M${at(0.22, 0.95)}C${at(-0.06, 0.95)} ${at(-0.06, 0.5)} ${at(0.12, 0.47)}C${at(0.05, 0.12)} ${at(0.33, 0.02)} ${at(0.42, 0.18)}`
    + `C${at(0.52, -0.07)} ${at(0.86, -0.02)} ${at(0.83, 0.36)}C${at(1.06, 0.4)} ${at(1.05, 0.95)} ${at(0.78, 0.95)}z`;
}

// The outline and the box in which letters fit, as shares of the size.
const SHAPE_FORMS = {
  rectangle: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 1), inner: [0, 0, 1, 1] }),
  rounded: (x, y, width, height) => ({ path: roundedBox(x, y, width, height, 18), inner: [0, 0, 1, 1] }),
  ellipse: (x, y, width, height) => ({ path: ellipse(x, y, width, height), inner: [0.13, 0.13, 0.74, 0.74] }),
  diamond: (x, y, width, height) => ({
    path: `M${x + width / 2} ${y}L${x + width} ${y + height / 2}L${x + width / 2} ${y + height}L${x} ${y + height / 2}z`,
      inner: [0.2, 0.22, 0.6, 0.56],
  }),
  triangle: (x, y, width, height) => ({ path: `M${x + width / 2} ${y}L${x + width} ${y + height}L${x} ${y + height}z`,
    inner: [0.24, 0.48, 0.52, 0.5] }),
  arrow: (x, y, width, height) => {
    const head = Math.min(width * 0.4, height * 0.7);
    return {
      path: `M${x} ${y + height * 0.2}L${x + width - head} ${y + height * 0.2}L${x + width - head} ${y}L${x + width} ${y + height / 2}`
        + `L${x + width - head} ${y + height}L${x + width - head} ${y + height * 0.8}L${x} ${y + height * 0.8}z`,
      inner: [0, 0.2, 1 - head / width / 2, 0.6],
    };
  },
  cylinder: (x, y, width, height) => {
    const lid = Math.min(height * 0.14, 24);
    return {
      path: `M${x} ${y + lid}a${width / 2} ${lid} 0 0 1 ${width} 0v${height - lid * 2}a${width / 2} ${lid} 0 0 1 ${-width} 0z`,
      extra: `M${x} ${y + lid}a${width / 2} ${lid} 0 0 0 ${width} 0`, inner: [0, 0.24, 1, 0.66],
    };
  },
  cloud: (x, y, width, height) => ({ path: cloud(x, y, width, height), inner: [0.14, 0.26, 0.72, 0.56] }),
};

function textBlock(text, box, { align = "center", color, size, bold, largest, middle = true }) {
  const fitted = size ? { size, lines: wrapText(text, box.width, size, bold).lines } : fitText(text, box.width, box.height,
    { largest, bold });
  const lineHeight = fitted.size * LINE_HEIGHT;
  const top = middle ? box.y + (box.height - fitted.lines.length * lineHeight) / 2 : box.y;
  const x = { left: box.x, center: box.x + box.width / 2, right: box.x + box.width }[align];
  return {
    lines: fitted.lines.map((line, index) => ({ text: line, x, y: top + lineHeight * (index + 0.78) })),
    size: fitted.size, bold, color, anchor: { left: "start", center: "middle", right: "end" }[align],
  };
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

function drawSticky(object) {
  const color = fillColor(object.color || "yellow");
  const letters = lettersOn(color);
  let bottom = object.authorName ? 26 : TEXT_MARGIN;
  if (votesOf(object) || object.item) {
    bottom = 38;
  }
  const box = {
    x: object.x + TEXT_MARGIN, y: object.y + TEXT_MARGIN, width: Math.max(10, object.width - TEXT_MARGIN * 2),
    height: Math.max(10, object.height - TEXT_MARGIN - bottom),
  };
  const parts = [
    { path: roundedBox(object.x + 2, object.y + 5, object.width - 4, object.height, 6), fill: "#000000", opacity: 0.13 },
    { path: roundedBox(object.x, object.y, object.width, object.height, 4), fill: color },
    textBlock(object.text || "", box, { align: object.align, color: letters, size: object.textSize, bold: object.bold, largest: 40 }),
  ];
  if (object.authorName) {
    const [name] = wrapClamped(object.authorName, object.width / 2, 12, 1);
    parts.push({ lines: [{ text: name, x: object.x + 10, y: object.y + object.height - 10 }], size: 12, color: letters, opacity: 0.6,
      anchor: "start" });
  }
  return [...parts, ...badges(object)];
}

function drawShape(object) {
  const color = fillColor(object.color || "white");
  const form = SHAPE_FORMS[object.shape || "rectangle"](object.x, object.y, object.width, object.height);
  const [left, top, wide, high] = form.inner;
  const margin = Math.min(TEXT_MARGIN, object.width * 0.1, object.height * 0.1);
  const box = {
    x: object.x + object.width * left + margin, y: object.y + object.height * top + margin,
    width: Math.max(10, object.width * wide - margin * 2), height: Math.max(10, object.height * high - margin * 2),
  };
  const line = { stroke: borderOf(color), strokeWidth: object.lineWidth || 2, dash: object.dash };
  const parts = [{ path: form.path, fill: color, ...line }];
  if (form.extra) {
    parts.push({ path: form.extra, ...line });
  }
  if (object.text) {
    parts.push(textBlock(object.text, box, { align: object.align, color: lettersOn(color), size: object.textSize, bold: object.bold,
      largest: 24 }));
  }
  return [...parts, ...badges(object)];
}

export function textHeight(object) {
  const size = object.textSize || 24;
  return Math.ceil(wrapText(object.text || " ", object.width, size, object.bold).lines.length * size * LINE_HEIGHT);
}

function drawConnector(object, { objects, theme }) {
  const route = routeConnector(object, objects);
  if (!route) {
    return [];
  }
  const width = object.lineWidth || 3;
  const line = { stroke: strongColor(object.color, theme), strokeWidth: width, round: true };
  const parts = [{ path: route.path, ...line, dash: object.dash }];
  const headSize = 9 + width * 2.4;
  if ((object.toEnd || "arrow") === "arrow") {
    parts.push({ path: arrowHead(route.points, headSize), ...line });
  }
  if (object.fromEnd === "arrow") {
    parts.push({ path: arrowHead([...route.points].reverse(), headSize), ...line });
  }
  if (object.text) {
    const size = object.textSize || 16;
    const [x, y] = pointAlong(route.points);
    const lines = wrapClamped(object.text, 200, size, 3);
    const labelWidth = Math.max(...lines.map(entry => measureText(entry, size))) + 12;
    const labelHeight = lines.length * size * LINE_HEIGHT + 4;
    const top = y - labelHeight / 2;
    parts.push({ path: roundedBox(x - labelWidth / 2, top, labelWidth, labelHeight, 6), fill: theme.card, stroke: theme.sheetLine,
      strokeWidth: 1 });
    parts.push({
      lines: lines.map((text, index) => ({ text, x, y: top + 2 + size * LINE_HEIGHT * (index + 0.78) })), size, color: theme.ink,
        anchor: "middle",
    });
  }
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
    { picture: object.file, x: object.x, y: object.y, width: object.width, height: object.height },
    ...badges(object),
  ];
}

// facts: what the services answered about a card; without them the card still says what it is.
function drawCard(object, { theme, facts }) {
  const { x, y, width, height } = object;
  const known = (facts && facts.get(`${object.type}:${object.code || object.path}`)) || {};
  const inner = Math.max(20, width - 32);
  const parts = [{ path: roundedBox(x, y, width, height, 10), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 }];
  const edge = color => parts.push({ path: roundedBox(x, y, 6, height, 3), fill: color });
  const line = (text, top, size, color, bold = false, count = 1) => {
    const lines = wrapClamped(text, inner, size, count, bold);
    parts.push({
      lines: lines.map((entry, index) => ({ text: entry, x: x + 18, y: y + top + index * size * LINE_HEIGHT })), size, color, bold,
        anchor: "start",
    });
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
    line(object.text || object.url, 32, 17, theme.ink, true, rows(32, 17));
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
  const look = { align: object.align || "left", color: strongColor(object.color, theme), size: object.textSize || 24, bold: object.bold,
    middle: false };
  return [textBlock(object.text || "", object, look), ...badges(object)];
}

function drawFrame(object, { theme }) {
  const fill = object.color ? fillColor(object.color) : theme.sheet;
  return [{ path: roundedBox(object.x, object.y, object.width, object.height, 6), fill, stroke: theme.sheetLine, strokeWidth: 2 }];
}

const DRAWERS = {
  sticky: drawSticky, shape: drawShape, connector: drawConnector, pen: drawPen, picture: drawPicture, card: drawCard, wiki: drawCard,
    link: drawCard,
  comment: drawComment, text: drawText, frame: drawFrame, reply: () => [],
};

// context = { objects: Map, theme, facts? }
export function partsOf(object, context) {
  return DRAWERS[object.type](object, context);
}
