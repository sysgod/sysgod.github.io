// Mind map: a tree of short words that lays itself out. A node knows its parent and its place among brothers.
import { byPlace, cellField, cellsOf, newKey, paintField, paintOf, placeBetween, withoutKeys } from "./cells.mjs";
import { lettersOn, strongColor } from "./colors.mjs";
import { PALETTE } from "./names.mjs";
import { circle, roundedBox } from "./shapes.mjs";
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
  const nodes = new Map([...cellsOf(object)].map(([key, node]) => [key, { key, ...node, children: [] }]));
  const root = nodes.get("root") || { key: "root", text: "", children: [] };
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
  node.size = SIZES[Math.min(node.depth, SIZES.length - 1)];
  node.bold = node.depth < 2;
  node.lines = wrapText(String(node.text ?? "") || " ", WIDEST, node.size, node.bold).lines;
  node.width = Math.round(Math.max(36, ...node.lines.map(line => measureText(line, node.size, node.bold))) + MARGIN * 2);
  node.height = Math.round(node.lines.length * node.size * LINE_HEIGHT + (node.depth ? 14 : 24));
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

export function layoutMind(object) {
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
    height: node.height, text: String(node.text ?? ""), size: node.size, bold: node.bold, align: "center", color: node.color, node }));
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

export function drawMind(object, { theme }, { nodes, isDown }) {
  const lines = [];
  const plates = [];
  const byKey = new Map(nodes.map(node => [node.key, node]));
  for (const node of nodes) {
    const parent = node.depth && byKey.get(node.parent);
    const color = node.color ? strongColor(node.color, theme) : theme.accent;
    if (parent) {
      const [fromX, fromY] = isDown ? [parent.x + parent.width / 2, parent.y + parent.height]
        : [node.side < 0 ? parent.x : parent.x + parent.width, parent.y + parent.height / 2];
      const [toX, toY] = isDown ? [node.x + node.width / 2, node.y]
        : [node.side < 0 ? node.x + node.width : node.x, node.y + node.height / 2];
      const curve = isDown ? `C${fromX} ${(fromY + toY) / 2} ${toX} ${(fromY + toY) / 2}`
        : `C${(fromX + toX) / 2} ${fromY} ${(fromX + toX) / 2} ${toY}`;
      lines.push({ path: `M${fromX} ${fromY}${curve} ${toX} ${toY}`, stroke: color, strokeWidth: node.depth === 1 ? 3 : 2, round: true });
    }
    const isBranch = node.depth === 1;
    const fill = node.depth === 0 ? theme.accent : isBranch ? PALETTE[node.color]?.strong || node.color : theme.card;
    plates.push({ path: roundedBox(node.x, node.y, node.width, node.height, node.depth ? 8 : 14), fill,
      ...(node.depth > 1 ? { stroke: color, strokeWidth: 1.5 } : {}) });
    const top = node.y + (node.height - node.lines.length * node.size * LINE_HEIGHT) / 2;
    plates.push({ lines: node.lines.map((text, index) => ({ text, x: node.x + node.width / 2,
      y: top + node.size * LINE_HEIGHT * (index + 0.78) })), size: node.size, bold: node.bold,
    color: node.depth > 1 ? theme.ink : lettersOn(fill), anchor: "middle" });
    if (node.depth && node.children.length) {
      const [x, y] = foldPlace(node, isDown);
      plates.push({ path: circle(x, y, node.folded ? FOLD + 2 : 5), fill: node.folded ? color : theme.card, stroke: color,
        strokeWidth: 1.5 });
      if (node.folded) {
        const letters = /^#/.test(color) ? lettersOn(color) : theme.ink;
        plates.push({ lines: [{ text: String(countBelow(node)), x, y: y + 4 }], size: 11, bold: true, color: letters, anchor: "middle" });
      }
    }
  }
  return [...lines, ...plates];
}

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
  return { key, set: { ...more, ...(parent.folded ? { [cellField(parent.key, "folded")]: null } : {}),
    [cellField(key, "parent")]: parent.key,
    [cellField(key, "order")]: order, [cellField(key, "text")]: text } };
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

const keysBelow = node => node.children.flatMap(child => [child.key, ...keysBelow(child)]);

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
