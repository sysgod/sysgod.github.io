// More for a mind map (widget_mind.mjs draws it): free places, a thought between two, connections across the tree, a branch in the
// clipboard, the map as a list and as CSV.
import { ownStyle, styleField } from "./cell_looks.mjs";
import { cellField, cellsOf, newKey, paintField, paintOf } from "./cells.mjs";
import { addNode, keysBelow, layoutMind, linksOf, mindFromOutline, nodeOf, treeOf } from "./widget_mind.mjs";

const MOST_COPIED = 1000;
const acrossField = key => styleField(key, "all", "x");
const downField = key => styleField(key, "all", "y");
const live = object => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== null));

// ---------------------------------------------------------------- free places

const placesIn = ({ nodes }) => {
  const root = nodes.find(node => !node.depth);
  return Object.fromEntries(nodes.filter(node => node !== root).flatMap(node => [[acrossField(node.key), Math.round(node.x - root.x)],
    [downField(node.key), Math.round(node.y - root.y)]]));
};

// Free: every thought keeps the place where it stands now. Back in order: the places are forgotten.
export function turnFree(object) {
  if (!object.freeNodes) {
    return { freeNodes: true, ...placesIn(layoutMind(object)) };
  }
  const known = Object.keys(object).filter(field => /^style\.\w+\.all\.[xy]$/.test(field));
  return { freeNodes: null, ...Object.fromEntries(known.map(field => [field, null])) };
}

// The order by request: a free map stays free, its thoughts stand even again.
export const alignFree = object => placesIn(layoutMind(object, null, { isStrict: true }));

// A thought goes where the hand let it go, its branch goes along.
export function shiftNode(object, key, shiftX, shiftY) {
  const { nodes } = layoutMind(object);
  const root = nodes.find(node => !node.depth);
  const node = nodeOf(object, key);
  const moved = new Set([key, ...keysBelow(node)]);
  const seen = nodes.filter(entry => moved.has(entry.key)).flatMap(entry => [[acrossField(entry.key), Math.round(entry.x - root.x
    + shiftX)],
    [downField(entry.key), Math.round(entry.y - root.y + shiftY)]]);
  return Object.fromEntries(seen);
}

// ---------------------------------------------------------------- between two thoughts, across the tree

export function insertBetween(object, key, text = "") {
  const node = key === "root" ? null : nodeOf(object, key);
  if (!node) {
    return null;
  }
  const fresh = newKey("n");
  const set = { [cellField(fresh, "parent")]: node.parent, [cellField(fresh, "order")]: node.order ?? 0, [cellField(fresh, "text")]: text,
    [cellField(key, "parent")]: fresh, [cellField(key, "order")]: 0,
    ...(paintOf(object, key) ? { [paintField(fresh)]: paintOf(object, key) } : {}) };
  if (object.freeNodes) {
    // The branch steps aside so the new thought has room between the two.
    const sideways = object.direction === "down" ? [0, 90] : [(layoutMind(object).nodes.find(entry => entry.key === key)?.side || 1) * 180,
      0];
    const { [acrossField(key)]: x, [downField(key)]: y, ...rest } = shiftNode(object, key, ...sideways);
    Object.assign(set, { [acrossField(fresh)]: x - sideways[0], [downField(fresh)]: y - sideways[1], [acrossField(key)]: x,
      [downField(key)]: y, ...rest });
  }
  return { key: fresh, set };
}

export function linkNodes(object, from, to, text = "") {
  if (from === to || !cellsOf(object).has(from) || !cellsOf(object).has(to)) {
    return {};
  }
  const back = linksOf(object).some(link => link.from === to && link.to === from) ? { [styleField(to, from, "link")]: null } : {};
  return { ...back, [styleField(from, to, "link")]: text };
}

export const unlinkNodes = (from, to) => ({ [styleField(from, to, "link")]: null });
export const linksFrom = (object, key) => linksOf(object).filter(link => link.from === key || link.to === key)
  .map(link => ({ ...link, other: link.from === key ? link.to : link.from }));

// ---------------------------------------------------------------- a branch in the clipboard

const LOOK_LEFT = ["x", "y", "link", "till"];

// A branch as plain data: words, looks, colours and folds, without keys, so it fits into any map.
export function branchOf(object, key) {
  const pack = node => ({ text: String(node.text ?? ""), ...(node.folded ? { folded: 1 } : {}),
    ...(paintOf(object, node.key) ? { paint: paintOf(object, node.key) } : {}),
    look: Object.fromEntries(Object.entries(ownStyle(object, node.key)).filter(([name]) => !LOOK_LEFT.includes(name))),
    children: node.children.map(pack) });
  const node = nodeOf(object, key);
  return node && pack(node);
}

export function addBranch(object, parentKey, branch) {
  let next = object;
  let count = 0;
  let first = "";
  const set = {};
  const take = more => {
    Object.assign(set, more);
    next = live({ ...next, ...more });
  };
  const put = (parent, { text = "", folded, paint, look = {}, children = [] }) => {
    if (count >= MOST_COPIED) {
      return;
    }
    count += 1;
    const { key, set: made } = addNode(next, parent, String(text));
    first = first || key;
    take({ ...made, ...(paint ? { [paintField(key)]: paint } : {}),
      ...Object.fromEntries(Object.entries(look).map(([name, value]) => [styleField(key, "all", name), value])) });
    children.forEach(child => put(key, child));
    if (folded) {
      take({ [cellField(key, "folded")]: 1 });
    }
  };
  put(parentKey, branch);
  return { key: first, set };
}

export const mindFromBranch = branch => {
  const root = { type: "mindmap", [cellField("root", "text")]: branch.text };
  return (branch.children || []).reduce((map, child) => live({ ...map, ...addBranch(map, "root", child).set }), root);
};

// Lines with indents become branches of a thought.
export function addOutline(object, parentKey, text) {
  const added = mindFromOutline(`-\n${text}`);
  return treeOf(added).children.reduce((sum, child) => {
    const { set, key } = addBranch(live({ ...object, ...sum.set }), parentKey, branchOf(added, child.key));
    return { key: sum.key || key, set: { ...sum.set, ...set } };
  }, { key: "", set: {} });
}

export function branchToOutline({ text, children }, depth = 0) {
  return [`${"  ".repeat(depth)}${depth ? "- " : ""}${text.replace(/\n/g, " ")}`,
    ...children.map(child => branchToOutline(child, depth + 1))].join("\n");
}

// ---------------------------------------------------------------- the map as rows: a thought stands in the column of its level

export function mindToRows(object) {
  const rows = [];
  const write = (node, depth) => {
    rows.push([...Array.from({ length: depth }, () => ""), String(node.text ?? "").replace(/\n/g, " ")]);
    node.children.forEach(child => write(child, depth + 1));
  };
  write(treeOf(object), 0);
  const wide = Math.max(...rows.map(row => row.length));
  return [Array.from({ length: wide }, (_, index) => `Уровень ${index + 1}`), ...rows.map(row => [...row,
    ...Array.from({ length: wide - row.length }, () => "")])];
}

