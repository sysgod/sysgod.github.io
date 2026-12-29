// Mind map: a tree of short words that lays itself out. A node knows its parent and its place among brothers.
import { ownStyle, styleField } from "./cell_looks.mjs";
import { byPlace, cellField, cellsOf, newKey, paintField, paintOf, placeBetween, withoutKeys } from "./cells.mjs";
import { fillColor, lettersOn, strongColor } from "./colors.mjs";
import { PALETTE } from "./names.mjs";
import { bulleted } from "./parts.mjs";
import { circle, ellipse, roundedBox } from "./shapes.mjs";
import { LINE_HEIGHT, measureText, wrapText } from "./text.mjs";

const SIZES = [22, 17, 15];
const WIDEST = 260;
const GAP_ACROSS = 46;
const GAP_DOWN = 12;
const GAP_BRANCH = 26;
const MARGIN = 14;
const FOLD = 9;
const BRANCH_COLORS = ["blue", "orange", "green", "violet", "teal", "pink", "red", "yellow"];
const DEEPEST = 40;

// The tree as it is now. A node whose parent is gone (somebody removed it at the same moment) hangs on the root: words never vanish.
export function treeOf(object) {
  const everywhere = ownStyle(object, "all");
  const nodes = new Map([...cellsOf(object)].map(([key, node]) => [key, { key, ...node, children: [],
    look: { ...everywhere, ...ownStyle(object, key) } }]));
  const root = nodes.get("root") || { key: "root", text: "", children: [], look: everywhere };
  const isUnderRoot = node => {
    let current = node;
    for (let i = 0; i < nodes.size && current; i++) {
      if (current.parent === "root") {
        return true;
      }
      current = nodes.get(current.parent);
    }
    return false;
  };
  for (const node of nodes.values()) {
    if (node !== root) {
      const parent = isUnderRoot(node) ? nodes.get(node.parent) || root : root;
      node.parent = parent.key;
      parent.children.push(node);
    }
  }
  const settle = (node, depth, color) => {
    node.depth = depth;
    node.children.sort(byPlace);
    node.color = paintOf(object, node.key) || color;
    node.children.forEach((child, index) => settle(child, depth + 1, depth ? node.color : BRANCH_COLORS[index % BRANCH_COLORS.length]));
    return node;
  };
  return settle(root, 0, "");
}

export const countBelow = node => node.children.reduce((sum, child) => sum + 1 + countBelow(child), 0);

function measure(node) {
  const { look } = node;
  node.size = look.textSize || SIZES[Math.min(node.depth, SIZES.length - 1)];
  node.bold = look.bold ?? node.depth < 2;
  node.align = look.align || (look.bullets && look.bullets !== "none" ? "left" : "center");
  node.lines = wrapText(bulleted(String(node.text ?? "") || " ", look.bullets), WIDEST * Math.max(1, node.size / SIZES[1]), node.size,
    node.bold).lines;
  // An oval needs room at its sides, or its corners would cut the words.
  const [aside, above] = look.plate === "oval" ? [MARGIN * 3.4, node.size * 0.9] : [MARGIN * 2, 0];
  node.width = Math.round(Math.max(36, ...node.lines.map(line => measureText(line, node.size, node.bold))) + aside);
  node.height = Math.round(node.lines.length * node.size * LINE_HEIGHT + (node.depth ? 14 : 24) + above);
  node.shown = node.folded && node.depth ? [] : node.children;
  node.shown.forEach(measure);
}

// across: the direction in which the branches grow; along: the direction in which brothers stand.
function spread(nodes, isDown) {
  const size = isDown ? "width" : "height";
  for (const node of nodes) {
    spread(node.shown, isDown);
    const gap = node.depth ? GAP_DOWN : GAP_BRANCH;
    node.room = Math.max(node[size], node.shown.reduce((sum, child) => sum + child.room + gap, -gap));
  }
}

function place(node, x, y, side, isDown) {
  node.x = x;
  node.y = y;
  node.side = side;
  const children = node.depth === 0 && side === 0 ? [] : node.shown;
  arrange(node, children, side, isDown);
}

function arrange(node, children, side, isDown) {
  const gap = node.depth ? GAP_DOWN : GAP_BRANCH;
  const room = children.reduce((sum, child) => sum + child.room + gap, -gap);
  let start = (isDown ? node.x + node.width / 2 : node.y + node.height / 2) - room / 2;
  for (const child of children) {
    if (isDown) {
      place(child, start + (child.room - child.width) / 2, node.y + node.height + GAP_ACROSS, side, true);
    } else {
      place(child, side < 0 ? node.x - GAP_ACROSS - child.width : node.x + node.width + GAP_ACROSS,
        start + (child.room - child.height) / 2, side, false);
    }
    start += child.room + gap;
  }
}

function flatten(node, list = []) {
  list.push(node);
  if (node.depth < DEEPEST) {
    node.shown.forEach(child => flatten(child, list));
  }
  return list;
}

// Places the hand has chosen. A thought without a place of its own stands beside its parent as it would by itself.
function placeFreely(root) {
  const settle = (node, parent, from) => {
    const itself = { x: node.x, y: node.y };
    if (parent) {
      node.x = node.look.x ?? parent.x + itself.x - from.x;
      node.y = node.look.y ?? parent.y + itself.y - from.y;
      node.side = node.x + node.width / 2 < parent.x + parent.width / 2 ? -1 : 1;
    }
    node.shown.forEach(child => settle(child, node, itself));
  };
  settle(root, null, null);
}

export function layoutMind(object, _, { isStrict = false } = {}) {
  const root = treeOf(object);
  const direction = object.direction || "right";
  const isDown = direction === "down";
  measure(root);
  spread([root], isDown);
  root.x = 0;
  root.y = 0;
  root.side = 0;
  if (direction === "both") {
    const half = Math.ceil(root.shown.length / 2);
    arrange(root, root.shown.slice(0, half), 1, false);
    arrange(root, root.shown.slice(half), -1, false);
  } else {
    arrange(root, root.shown, direction === "left" ? -1 : 1, isDown);
  }
  if (object.freeNodes && !isStrict) {
    placeFreely(root);
  }
  const nodes = flatten(root);
  const left = Math.min(...nodes.map(node => node.x)) - FOLD;
  const top = Math.min(...nodes.map(node => node.y));
  const right = Math.max(...nodes.map(node => node.x + node.width)) + FOLD;
  const bottom = Math.max(...nodes.map(node => node.y + node.height)) + (isDown ? FOLD : 0);
  for (const node of nodes) {
    node.x += object.x - left;
    node.y += object.y - top;
  }
  const spots = nodes.map(node => ({ kind: "node", key: node.key, field: cellField(node.key, "text"), x: node.x, y: node.y,
    width: node.width,
    height: node.height, text: String(node.text ?? ""), size: node.size, bold: node.bold, align: node.align, color: node.color,
      style: node.look, node }));
  for (const node of nodes.filter(entry => entry.depth && entry.children.length)) {
    const [x, y] = foldPlace(node, isDown);
    spots.push({ kind: "fold", key: node.key, x: x - 14, y: y - 14, width: 28, height: 28, isFolded: !!node.folded });
  }
  return { width: Math.round(right - left), height: Math.round(bottom - top), spots, nodes, isDown, rootX: -left, rootY: -top };
}

function foldPlace(node, isDown) {
  return isDown ? [node.x + node.width / 2, node.y + node.height]
    : [node.side < 0 ? node.x : node.x + node.width, node.y + node.height / 2];
}

const PLATES = { oval: node => ellipse(node.x, node.y, node.width, node.height),
  box: node => roundedBox(node.x, node.y, node.width, node.height, 0), round: node => roundedBox(node.x, node.y, node.width, node.height,
    100) };

// The line from a thought to its branch.
function branchPath(object, [fromX, fromY], [toX, toY], isDown) {
  if (object.mindLines === "straight") {
    return `M${fromX} ${fromY}L${toX} ${toY}`;
  }
  if (object.mindLines === "elbow") {
    return isDown ? `M${fromX} ${fromY}V${(fromY + toY) / 2}H${toX}V${toY}` : `M${fromX} ${fromY}H${(fromX + toX) / 2}V${toY}H${toX}`;
  }
  const curve = isDown ? `C${fromX} ${(fromY + toY) / 2} ${toX} ${(fromY + toY) / 2}`
    : `C${(fromX + toX) / 2} ${fromY} ${(fromX + toX) / 2} ${toY}`;
  return `M${fromX} ${fromY}${curve} ${toX} ${toY}`;
}

// Connections between thoughts of different branches: dashed, with an arrow, aside of the tree.
function crossLinks(object, byKey, theme) {
  return linksOf(object).flatMap(({ from, to, text }) => {
    const [start, end] = [byKey.get(from), byKey.get(to)];
    if (!start || !end) {
      return [];
    }
    const middle = node => [node.x + node.width / 2, node.y + node.height / 2];
    const [[startX, startY], [endX, endY]] = [middle(start), middle(end)];
    const length = Math.hypot(endX - startX, endY - startY) || 1;
    const bend = Math.min(90, length * 0.25);
    const top = [(startX + endX) / 2 - (endY - startY) / length * bend, (startY + endY) / 2 + (endX - startX) / length * bend];
    const edge = (node, [x, y]) => {
      const [centerX, centerY] = middle(node);
      const share = Math.min(1, Math.min((node.width / 2 + 4) / Math.max(1, Math.abs(x - centerX)),
        (node.height / 2 + 4) / Math.max(1, Math.abs(y - centerY))));
      return [centerX + (x - centerX) * share, centerY + (y - centerY) * share];
    };
    const [first, last] = [edge(start, top), edge(end, top)];
    const angle = Math.atan2(last[1] - top[1], last[0] - top[0]);
    const wing = turn => `${last[0] - Math.cos(angle + turn) * 11} ${last[1] - Math.sin(angle + turn) * 11}`;
    const parts = [{ path: `M${first.join(" ")}Q${top.join(" ")} ${last.join(" ")}`, stroke: theme.muted, strokeWidth: 2, dash: "dash" },
      { path: `M${wing(0.45)}L${last.join(" ")}L${wing(-0.45)}`, stroke: theme.muted, strokeWidth: 2, round: true }];
    if (text) {
      const width = measureText(text, 13) + 12;
      const [x, y] = [(startX + endX) / 4 + top[0] / 2, (startY + endY) / 4 + top[1] / 2];
      parts.push({ path: roundedBox(x - width / 2, y - 11, width, 22, 6), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1 },
        { lines: [{ text, x, y: y + 4.5 }], size: 13, color: theme.ink, anchor: "middle" });
    }
    return parts;
  });
}

// What a folded branch hides: how many thoughts, and how many open questions were asked about them.
function foldBadges(node, [x, y], { color, theme, isDown, comments }) {
  const letters = /^#/.test(color) ? lettersOn(color) : theme.ink;
  const count = String(countBelow(node));
  const wide = Math.max(FOLD * 2 + 4, measureText(count, 11, true) + 12);
  const parts = [{ path: roundedBox(x - wide / 2, y - FOLD - 2, wide, FOLD * 2 + 4, 100), fill: color, stroke: color, strokeWidth: 1.5 },
    { lines: [{ text: count, x, y: y + 4 }], size: 11, bold: true, color: letters, anchor: "middle" }];
  const hidden = new Set(keysBelow(node));
  const asked = comments.filter(comment => hidden.has(comment.part)).length;
  if (asked) {
    const width = measureText(String(asked), 11, true) + 24;
    const left = isDown || node.side > 0 ? x + wide / 2 + 4 : x - wide / 2 - 4 - width;
    parts.push({ path: roundedBox(left, y - FOLD - 2, width, FOLD * 2 + 4, 100), fill: theme.card, stroke: color, strokeWidth: 1.5 },
      { path: `M${left + 6} ${y - 5}h10v7h-5l-3 3v-3h-2z`, stroke: theme.ink, strokeWidth: 1.3, round: true },
      { lines: [{ text: String(asked), x: left + 19, y: y + 4 }], size: 11, bold: true, color: theme.ink, anchor: "start" });
  }
  return parts;
}

// The plate and the words of one thought.
function thoughtParts(node, color, theme) {
  const { look } = node;
  const isBranch = node.depth === 1;
  const usual = node.depth === 0 ? theme.accent : isBranch ? PALETTE[node.color]?.strong || node.color : theme.card;
  const own = look.color ? fillColor(look.color) : "";
  const isBare = look.plate === "none";
  const isFaint = (look.opacity ?? 1) < 0.5;
  const fill = isBare ? "" : own || usual;
  const box = PLATES[look.plate] || (() => roundedBox(node.x, node.y, node.width, node.height, node.depth ? 8 : 14));
  const isLined = !isBare && (own || node.depth > 1);
  const parts = isBare ? [] : [{ path: box(node), fill, opacity: look.opacity }];
  if (isLined) {
    parts.push({ path: box(node), stroke: color, strokeWidth: 1.5 });
  }
  const step = node.size * LINE_HEIGHT;
  const top = node.y + (node.height - node.lines.length * step) / 2;
  const share = { left: 0, center: 0.5, right: 1 }[node.align];
  const x = node.x + MARGIN + (node.width - MARGIN * 2) * share;
  const places = node.lines.map((text, index) => ({ text, x, y: top + step * (index + 0.78) }));
  if (look.highlight) {
    parts.push({ fill: fillColor(look.highlight), path: places.filter(line => line.text.trim()).map(line => {
      const width = measureText(line.text, node.size, node.bold) + 6;
      return roundedBox(line.x - width * share - 3 * (1 - share * 2), line.y - node.size * 0.92, width, step, 3);
    }).join("") || "M0 0" });
  }
  const letters = look.highlight ? lettersOn(fillColor(look.highlight)) : look.textColor ? strongColor(look.textColor, theme)
    : isBare || isFaint || fill === theme.card ? theme.ink : lettersOn(fill);
  return [...parts, { lines: places, size: node.size, bold: node.bold, color: letters, italic: look.italic, strike: look.strike,
    underline: look.underline || !!look.href, font: look.font, anchor: { left: "start", center: "middle", right: "end" }[node.align] }];
}

export function drawMind(object, { theme, objects }, { nodes, isDown }) {
  const lines = [];
  const plates = [];
  const byKey = new Map(nodes.map(node => [node.key, node]));
  const comments = nodes.some(node => node.folded) ? [...(objects?.values() || [])].filter(other => other.type === "comment"
    && other.target === object.id && other.part && !other.resolved) : [];
  for (const node of nodes) {
    const parent = node.depth && byKey.get(node.parent);
    const color = node.color ? strongColor(node.color, theme) : theme.accent;
    if (parent) {
      const [fromX, fromY] = isDown ? [parent.x + parent.width / 2, parent.y + parent.height]
        : [node.side < 0 ? parent.x : parent.x + parent.width, parent.y + parent.height / 2];
      const [toX, toY] = isDown ? [node.x + node.width / 2, node.y]
        : [node.side < 0 ? node.x + node.width : node.x, node.y + node.height / 2];
      lines.push({ path: branchPath(object, [fromX, fromY], [toX, toY], isDown), stroke: object.plainLines ? theme.muted : color,
        strokeWidth: object.lineWidth || (node.depth === 1 ? 3 : 2), round: true });
    }
    plates.push(...thoughtParts(node, color, theme));
    if (node.depth && node.children.length) {
      const [x, y] = foldPlace(node, isDown);
      plates.push(...(node.folded ? foldBadges(node, [x, y], { color, theme, isDown, comments })
        : [{ path: circle(x, y, 5), fill: theme.card, stroke: color, strokeWidth: 1.5 }]));
    }
  }
  return [...lines, ...plates, ...crossLinks(object, byKey, theme)];
}

// Connections across the tree: `style.<from>.<to>.link` = the words on it, maybe none. Both ends are keys, so the line goes
// with either of them.
export const linksOf = object => Object.entries(object).filter(([field]) => /^style\.\w+\.\w+\.link$/.test(field)).map(([field, text]) => {
  const [, from, to] = field.split(".");
  return { from, to, text };
});

// ---------------------------------------------------------------- edits

function find(node, key) {
  return node.key === key ? node : node.children.map(child => find(child, key)).find(Boolean) || null;
}

export const nodeOf = (object, key) => find(treeOf(object), key);

function placeAmong(brothers, index) {
  const place = Math.max(0, Math.min(index, brothers.length));
  const [before, after] = [brothers[place - 1]?.order ?? (place ? place - 1 : undefined), brothers[place]?.order];
  if (before !== undefined && after !== undefined && after - before < 0.02) {
    return { order: place, more: Object.fromEntries(brothers
      .map((node, position) => [cellField(node.key, "order"), position + (position >= place ? 1 : 0)])) };
  }
  return { order: placeBetween(before, after), more: {} };
}

export function addNode(object, parentKey, text = "", index = Infinity) {
  const parent = nodeOf(object, parentKey) || treeOf(object);
  const key = newKey("n");
  const { order, more } = placeAmong(parent.children, index);
  const set = { ...more, ...(parent.folded ? { [cellField(parent.key, "folded")]: null } : {}), [cellField(key, "parent")]: parent.key,
    [cellField(key, "order")]: order, [cellField(key, "text")]: text };
  return { key, set: { ...set, ...freePlaceOf({ ...object, ...set }, key) } };
}

// Where a new thought stands in a map without an order of its own: beside its parent, lower while the place is taken.
export function freePlaceOf(object, key) {
  if (!object.freeNodes) {
    return {};
  }
  const clean = Object.fromEntries(Object.entries(object).filter(([, value]) => value !== null));
  const { nodes } = layoutMind(clean);
  const root = nodes.find(node => !node.depth);
  const node = nodes.find(entry => entry.key === key);
  const others = nodes.filter(entry => entry !== node);
  let { y } = node;
  const isTaken = () => others.some(other => node.x < other.x + other.width + 6 && other.x < node.x + node.width + 6
    && y < other.y + other.height + 6 && other.y < y + node.height + 6);
  for (let i = 0; i < 400 && isTaken(); i++) {
    y += 12;
  }
  return { [styleField(key, "all", "x")]: Math.round(node.x - root.x), [styleField(key, "all", "y")]: Math.round(y - root.y) };
}

// The next brother of a node; the root has none, so it gets a child.
export function addBrother(object, key, text = "") {
  const node = nodeOf(object, key);
  if (!node || node.key === "root") {
    return addNode(object, "root", text);
  }
  const brothers = nodeOf(object, node.parent).children;
  return addNode(object, node.parent, text, brothers.findIndex(brother => brother.key === key) + 1);
}

export const keysBelow = node => node.children.flatMap(child => [child.key, ...keysBelow(child)]);

export function removeNode(object, key) {
  const node = key === "root" ? null : nodeOf(object, key);
  return node ? withoutKeys(object, [key, ...keysBelow(node)]) : {};
}

// A branch cannot hang on itself: such a move does nothing.
export function moveNode(object, key, parentKey, index = Infinity) {
  const node = key === "root" ? null : nodeOf(object, key);
  const parent = nodeOf(object, parentKey);
  if (!node || !parent || key === parentKey || keysBelow(node).includes(parentKey)) {
    return {};
  }
  const { order, more } = placeAmong(parent.children.filter(child => child.key !== key), index);
  return { ...more, [cellField(key, "parent")]: parentKey, [cellField(key, "order")]: order };
}

// A thought is out of sight while any thought above it is folded.
export function isFoldedAway(object, key) {
  const cells = cellsOf(object);
  const seen = new Set();
  for (let above = cells.get(key)?.parent; above && !seen.has(above); above = cells.get(above)?.parent) {
    if (cells.get(above)?.folded) {
      return true;
    }
    seen.add(above);
  }
  return false;
}

export const foldNode = (object, key) => ({ [cellField(key, "folded")]: cellsOf(object).get(key)?.folded ? null : 1 });
export const paintNode = (key, color) => ({ [paintField(key)]: color || null });

// Lines with spaces, tabs or dashes in front -> a tree. The first line is the middle; more lines without a parent hang on it.
export function mindFromOutline(text) {
  const lines = String(text).replace(/\r/g, "").split("\n").filter(line => line.trim());
  const set = {};
  const path = [];
  const counts = new Map();
  lines.forEach((line, index) => {
    const [, space, mark, words] = line.match(/^([ \t]*)((?:[-*+•]|\d+[.)])\s+|#+\s+)?(.*)$/);
    const depth = space.replace(/\t/g, "  ").length + (mark ? (/^#/.test(mark) ? mark.trim().length : 1) : 0);
    if (index === 0) {
      set[cellField("root", "text")] = words.trim();
      return;
    }
    while (path.length && path[path.length - 1].depth >= depth) {
      path.pop();
    }
    const parent = path.length ? path[path.length - 1].key : "root";
    const key = newKey("n");
    const order = counts.get(parent) || 0;
    counts.set(parent, order + 1);
    Object.assign(set, { [cellField(key, "parent")]: parent, [cellField(key, "order")]: order, [cellField(key, "text")]: words.trim() });
    path.push({ key, depth });
  });
  return set;
}

export function mindToOutline(object) {
  const write = node => [`${"  ".repeat(node.depth)}${node.depth ? "- " : ""}${String(node.text ?? "").replace(/\n/g, " ")}`,
    ...node.children.flatMap(write)];
  return write(treeOf(object)).join("\n");
}
