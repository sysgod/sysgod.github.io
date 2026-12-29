// Places of a whole scheme: groups in groups, four directions, own gaps, sizes by the text or all alike. A group is laid out first and then
// stands among its neighbours as one large thing. A line between things of one group goes the way layerNodes found, any other one is led
// round everything by route_around.mjs. Nothing covers anything and no line is lost (test/diagrams_gate.mjs proves it on random schemes).
import { layerNodes } from "./diagram.mjs";
import { pointAlong, touches } from "./geometry.mjs";
import { StreetMap } from "./route_around.mjs";
import { labelPlate, LINE_HEIGHT, measureText, wrapText } from "./text.mjs";

export const LAYOUT_LIMITS = { nodeGap: [16, 300], layerGap: [40, 400] };
export const USUAL_LAYOUT = { way: "down", nodeGap: 48, layerGap: 90, sameWidth: false, oneLine: false };
const GROUP_PADDING = 30;
const GROUP_TITLE = 34;
const TITLE_SIZE = 18;
const TEXT_SIZE = 18;
const TEXT_WIDTH = 190;
const LONGEST_LINE = 520;
const FORM_ROOM = { diamond: 1.75, ellipse: 1.35, dfd_many: 1.45, cloud: 1.5, triangle: 2, cylinder: 1.25, hexagon: 1.3,
  parallelogram: 1.35,
  trapezoid: 1.4, manual: 1.4, uml_usecase: 1.35, uml_signal_receive: 1.25 };
const even = value => Math.ceil(value / 2) * 2;

// The size of a thing by its words. isBelow: the words stand under the picture and need their own room there.
export function sizeOfNode({ text = "", shape = "", width, height, textSize = TEXT_SIZE, sections = false }) {
  if (width && height) {
    return { width: even(width), height: even(height) };
  }
  if (sections || shape === "uml_class") {
    const parts = String(text).split(/\n\s*-{2,}\s*(?:\n|$)/);
    const rows = parts.flatMap(part => part.split("\n"));
    const wide = Math.min(420, Math.max(160, ...rows.map(row => measureText(row, 15, true) + 28)));
    const high = parts.reduce((sum, part, index) => sum + wrapText(part, wide - 20, 15, index === 0).lines.length * 15 * LINE_HEIGHT
      + 14, 0);
    return { width: even(wide), height: even(Math.max(50, high + 4)) };
  }
  const { lines } = wrapText(text, TEXT_WIDTH, textSize);
  const room = FORM_ROOM[shape] || 1;
  const wide = Math.max(...lines.map(line => measureText(line, textSize)));
  const isRound = ["ellipse", "dfd_many"].includes(shape);
  const size = { width: even(Math.max(isRound ? 90 : 130, (wide + 44) * room)),
    height: even(Math.max(64, (lines.length * textSize * LINE_HEIGHT + 36) * room)) };
  return isRound && size.width < 160 ? { width: Math.max(size.width, size.height), height: Math.max(size.width, size.height) } : size;
}

export const platesOf = isOneLine => (isOneLine ? text => labelPlate(text, undefined, LONGEST_LINE) : text => labelPlate(text));

const FLIP = { up: ["down", "top", "bottom"], left: ["right", "left", "right"] };

// "up" is "down" in a mirror, "left" is "right" in a mirror.
function mirrored(plan, way, sizes) {
  const [, first, second] = FLIP[way];
  const isUp = way === "up";
  const swap = side => ({ [first]: second, [second]: first }[side] || side);
  const places = new Map([...plan.places].map(([key, place]) => {
    const { width, height } = sizes.get(key);
    return [key, isUp ? { x: place.x, y: plan.height - place.y - height } : { x: plan.width - place.x - width, y: place.y }];
  }));
  const routes = new Map([...plan.routes].map(([id, route]) => [id, { ...route, sides: route.sides.map(swap),
    bends: route.bends && route.bends.map((value, index) => ((index % 2 === 1) === isUp ? (isUp ? plan.height : plan.width) - value
      : value)) }]));
  return { ...plan, places, routes };
}

// Things of one level. The asked gap between neighbours is made by a wider or a narrower thing for the time of the counting.
function layLevel(nodes, edges, { way, nodeGap, layerGap, oneLine }) {
  const base = FLIP[way]?.[0] || way;
  const extra = nodeGap - USUAL_LAYOUT.nodeGap;
  const side = base === "right" ? "height" : "width";
  const wide = nodes.map(node => ({ ...node, [side]: Math.max(4, node[side] + extra) }));
  const plan = layerNodes(wide, edges, base, { layerGap, plateOf: platesOf(oneLine) });
  const shift = new Map(nodes.map((node, index) => [node.key, (wide[index][side] - node[side]) / 2]));
  for (const [key, place] of plan.places) {
    place[side === "width" ? "x" : "y"] += shift.get(key);
  }
  const sizes = new Map(nodes.map(node => [node.key, node]));
  return FLIP[way] ? mirrored(plan, way, sizes) : plan;
}

// Things without lines between them, and blocks with a given number of columns, stand in rows like a table.
function gridLevel(nodes, columns, { nodeGap }) {
  const across = columns || Math.max(1, Math.ceil(Math.sqrt(nodes.length * 1.4)));
  const places = new Map();
  const widths = Array.from({ length: Math.min(across, nodes.length) },
    (_, index) => Math.max(...nodes.filter((__, at) => at % across === index)
    .map(node => node.width)));
  let top = 0;
  for (let first = 0; first < nodes.length; first += across) {
    const row = nodes.slice(first, first + across);
    let left = 0;
    row.forEach((node, index) => {
      places.set(node.key, { x: Math.round(left + (widths[index] - node.width) / 2), y: top });
      left += widths[index] + nodeGap;
    });
    top += Math.max(...row.map(node => node.height)) + nodeGap;
  }
  return { places, routes: new Map(), width: widths.reduce((sum, width) => sum + width + nodeGap, -nodeGap), height: top - nodeGap };
}

// model: GraphModel; sizes: Map key -> { width, height }. Returns { boxes: Map key -> box of a thing or a group, routes: Map edge.key ->
// { bends, sides, textAt }, width, height }.
export function layGraph(model, sizes, given = {}) {
  const options = { ...USUAL_LAYOUT, ...given };
  const parentOf = key => (model.nodes.get(key)?.group ?? model.groups.get(key)?.parent) || "";
  const exists = key => model.nodes.has(key) || model.groups.has(key);
  const members = new Map([["", []]]);
  model.groups.forEach((_, key) => members.set(key, []));
  model.nodes.forEach((node, key) => members.get(node.group).push(key));
  model.groups.forEach((group, key) => members.get(group.parent).push(key));
  const pathOf = key => {
    const path = [key];
    while (path[0] && parentOf(path[0])) {
      path.unshift(parentOf(path[0]));
    }
    return ["", ...path];
  };
  const levels = new Map([...members.keys()].map(key => [key, []]));
  const direct = new Set();
  const edges = model.edges.filter(edge => exists(edge.from) && exists(edge.to));
  for (const edge of edges) {
    const [first, second] = [pathOf(edge.from), pathOf(edge.to)];
    let depth = 0;
    while (first[depth + 1] !== undefined && first[depth + 1] === second[depth + 1]) {
      depth += 1;
    }
    // A line from a group to a thing in it, or to itself.
    const isInner = first[depth + 1] === undefined || second[depth + 1] === undefined;
    if (isInner && edge.from !== edge.to) {
      continue;
    }
    const level = isInner ? parentOf(edge.from) : first[depth];
    const ends = isInner ? [edge.from, edge.to] : [first[depth + 1], second[depth + 1]];
    // A line that comes out of the left or the upper side leads back: its end stands first.
    const isBack = ["left", "top"].includes(edge.sides?.[0]);
    levels.get(level).push({ id: edge.key, from: ends[isBack ? 1 : 0], to: ends[isBack ? 0 : 1], label: edge.label });
    if (ends[0] === edge.from && ends[1] === edge.to && !edge.sides) {
      direct.add(edge.key);
    }
  }
  const plans = new Map();
  const layGroup = key => {
    const list = members.get(key);
    const nodes = list.map(member => ({ key: member, ...(model.groups.has(member) ? layGroup(member) : sizes.get(member)) }));
    if (!nodes.length) {
      return { width: 200, height: 90 };
    }
    const own = model.groups.get(key);
    const isGrid = !!model.columns || (!levels.get(key).length && nodes.length > 4);
    const plan = isGrid ? gridLevel(nodes, model.columns || 0, options)
      : layLevel(nodes, levels.get(key), { ...options, way: own?.way || options.way });
    plans.set(key, plan);
    const title = own ? Math.min(LONGEST_LINE, measureText(own.text || "", TITLE_SIZE, true) + 40) : 0;
    return { width: even(Math.max(plan.width + GROUP_PADDING * 2, title)), height: even(plan.height + GROUP_PADDING * 2 + GROUP_TITLE) };
  };
  layGroup("");
  const whole = plans.get("") || { width: 0, height: 0 };
  const boxes = new Map();
  const routes = new Map();
  const settle = (key, x, y) => {
    const plan = plans.get(key);
    if (!plan) {
      return;
    }
    for (const [member, place] of plan.places) {
      const isGroup = model.groups.has(member);
      const size = isGroup ? null : sizes.get(member);
      const inner = plans.get(member);
      const box = { x: Math.round(x + place.x), y: Math.round(y + place.y), ...(size || (inner ? {
        width: even(Math.max(inner.width + GROUP_PADDING * 2, Math.min(LONGEST_LINE, measureText(model.groups.get(member).text || "",
          TITLE_SIZE,
          true) + 40))), height: even(inner.height + GROUP_PADDING * 2 + GROUP_TITLE) } : { width: 200, height: 90 })) };
      boxes.set(member, { x: box.x, y: box.y, width: box.width, height: box.height });
      if (isGroup) {
        settle(member, box.x + GROUP_PADDING, box.y + GROUP_PADDING + GROUP_TITLE);
      }
    }
    for (const [id, route] of plan.routes) {
      if (direct.has(id)) {
        routes.set(id, { ...route, bends: route.bends && route.bends.map((value, index) => Math.round(value + (index % 2 ? y : x))) });
      }
    }
  };
  settle("", 0, 0);
  leadRest(model, edges.filter(edge => !routes.has(edge.key)), boxes, routes, options);
  return { boxes, routes, width: Math.ceil(whole.width), height: Math.ceil(whole.height), ...reachOf(boxes, routes, whole) };
}

// A line that goes round everything may leave the sheet: the sheet becomes larger.
function reachOf(boxes, routes, whole) {
  const points = [...routes.values()].flatMap(({ bends }) => (bends || []).reduce((pairs, value, index) => {
    pairs[index % 2].push(value);
    return pairs;
  }, [[], []]).map((values, axis) => ({ axis, values })));
  const all = axis => points.filter(entry => entry.axis === axis).flatMap(entry => entry.values);
  const [xs, ys] = [all(0), all(1)];
  const least = values => values.reduce((found, value) => Math.min(found, value), 0);
  const most = (values, start) => values.reduce((found, value) => Math.max(found, value), start);
  return { left: least(xs), top: least(ys), right: most(xs, whole.width), bottom: most(ys, whole.height) };
}

export function leadRest(model, edges, boxes, routes, { oneLine = false } = {}) {
  if (!edges.length) {
    return;
  }
  const things = new Map([...boxes].filter(([key]) => !model.groups.has(key)));
  const plateOf = platesOf(oneLine);
  const plates = [];
  const streets = new StreetMap(things);
  for (const edge of edges) {
    const isGroupEnd = model.groups.has(edge.from) || model.groups.has(edge.to);
    // A group is no wall, but its own line starts at its edge.
    const map = isGroupEnd ? new StreetMap(new Map([...things].filter(([key]) => !isInside(model, key, edge))
      .concat([edge.from, edge.to].filter(key => model.groups.has(key)).map(key => [key, boxes.get(key)])))) : streets;
    const found = edge.from === edge.to ? null : map.route(edge.from, edge.to, edge.sides || []);
    if (!found) {
      routes.set(edge.key, { bends: null, sides: edge.sides || [], textAt: edge.label ? 0.5 : null });
      continue;
    }
    const textAt = edge.label ? placeForWords(found.points, plateOf(edge.label), [...things.values()], plates) : null;
    routes.set(edge.key, { bends: found.points.length > 2 ? found.points.slice(1, -1).flat() : null, sides: found.sides, textAt });
  }
}

function isInside(model, key, { from, to }) {
  for (let at = model.nodes.get(key)?.group; at; at = model.groups.get(at)?.parent) {
    if (at === from || at === to) {
      return true;
    }
  }
  return false;
}

// Where on the line the words cover neither a shape nor other words; the middle when there is no such place.
function placeForWords(points, plate, things, plates) {
  const boxAt = share => {
    const [x, y] = pointAlong(points, share);
    return { x: x - plate.width / 2, y: y - plate.height / 2, width: plate.width, height: plate.height };
  };
  const shares = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9];
  const isFree = box => !things.some(thing => touches(thing, box, 2)) && !plates.some(other => touches(other, box, 2));
  const found = shares.find(share => isFree(boxAt(share))) ?? 0.5;
  plates.push(boxAt(found));
  return found;
}
