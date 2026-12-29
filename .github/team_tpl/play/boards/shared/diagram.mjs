// Diagrams from text: words become shapes in layers, lines run between them and never lie on each other.
import { BOARD_RULES, createObject } from "./objects.mjs";
import { LINE_HEIGHT, labelPlate, measureText, wrapText } from "./text.mjs";

const { gap: GAP, framePadding: PADDING } = BOARD_RULES;
const NODE_TEXT = 18;
const NODE_TEXT_WIDTH = 190;
const LAYER_GAP = 90;
const LANE = 26;
const TRACK = 16;        // between two lines that run side by side in one gap
const SHAPE_MARGIN = 30; // from a shape to the nearest line across: room for the turn and the head of the arrow
const LABEL_MARGIN = 14; // the same for the words of a line
const SWEEPS = 10;
const SHAPE_ROOM = { diamond: 1.75, ellipse: 1.35, cloud: 1.5, triangle: 2, cylinder: 1.25 };
const ARROW = /\s*(<-->|<->|-->|->|→|---|--)\s*/;


const NODE_FORMS = [
  [/^\[\((.+)\)\]$/, "cylinder"], [/^\(\((.+)\)\)$/, "ellipse"], [/^\(\[(.+)\]\)$/, "ellipse"], [/^\{\{?(.+?)\}?\}$/, "diamond"],
  [/^\[(.+)\]$/, "rectangle"], [/^\((.+)\)$/, "ellipse"],
];

function readNode(text) {
  const named = text.match(/^([\p{L}\d_]+)([[({].*[\])}])$/u);
  const body = named ? named[2] : text;
  for (const [pattern, shape] of NODE_FORMS) {
    const match = body.match(pattern);
    if (match) {
      const label = match[1].replace(/^"(.*)"$/, "$1").trim();
      return { key: (named ? named[1] : label).toLowerCase(), text: label, shape };
    }
  }
  return { key: text.toLowerCase(), text, shape: "" };
}

// Other ways of Mermaid to write the same: words inside an arrow, thick and dotted arrows, looks and groups that a board does not need.
function plainFlow(source) {
  const isMermaid = /^\s*(?:graph|flowchart)\s+(?:TD|TB|BT|LR|RL)\b/im.test(source);
  return !isMermaid ? source : source.split(/\r?\n/)
    .filter(line => !/^\s*(?:subgraph|end|classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/.test(line))
    .map(line => line.replace(/:::[\w-]+/g, "").replace(/-\.\s*([^.>|-][^.]*?)\s*\.->/g, "-->|$1|").replace(/-\.+->/g,
      "-->").replace(/-\.+-/g, "---")
      .replace(/(?:--|==)\s+([^->=|][^->=|]*?)\s+(?:-->|==>)/g, "-->|$1|").replace(/={2,}>/g, "-->").replace(/={3,}/g, "---")
      .replace(/-{3,}>/g, "-->").replace(/--[xo](?=\s)/g, "-->").replace(/<br\s*\/?>/gi, " ").replace(/\|"([^"|]*)"\|/g,
        "|$1|")).join("\n");
}

// "A -> B: label", "A -- B", "A <-> B", "A -> B -> C", "{Question?}", "[Box]", "(Oval)", "# Title"; simple Mermaid flowcharts are
// understood too.
export function parseDiagram(source) {
  const nodes = new Map();
  const edges = [];
  let title = "";
  let direction = "";
  function remember(text) {
    const node = readNode(text.trim());
    const known = nodes.get(node.key);
    if (!known) {
      nodes.set(node.key, { ...node, shape: node.shape || "rounded" });
    } else if (node.shape) {
      Object.assign(known, { text: node.text, shape: node.shape });
    }
    return node.key;
  }
  for (const rawLine of plainFlow(String(source)).split(/\r?\n|;\s*(?=\S)/)) {
    const line = rawLine.trim().replace(/;$/, "");
    const heading = line.match(/^#+\s*(.*)$/);
    const mermaid = line.match(/^(?:graph|flowchart)\s+(TD|TB|LR)\b/i);
    if (!line || line.startsWith("%%") || line.startsWith("```")) {
      continue;
    }
    if (heading) {
      title = title || heading[1];
      continue;
    }
    if (mermaid) {
      direction = mermaid[1].toUpperCase() === "LR" ? "right" : "down";
      continue;
    }
    const parts = line.split(ARROW);
    if (parts.length === 1) {
      remember(line);
      continue;
    }
    const last = parts.length - 1;
    const tail = parts[last].match(/^(.*?):\s+(.*)$/) || parts[last].match(/^(.*?):(.+)$/);
    const commonLabel = tail ? tail[2].trim() : "";
    if (tail) {
      parts[last] = tail[1];
    }
    let from = parts[0].trim();
    for (let i = 1; i < parts.length; i += 2) {
      const piped = parts[i + 1].match(/^\|([^|]*)\|\s*(.*)$/);
      const target = (piped ? piped[2] : parts[i + 1]).trim();
      if (from && target) {
        edges.push({ from: remember(from), to: remember(target), arrow: parts[i], label: piped
          ? piped[1].trim() : (i === last - 1 ? commonLabel : "") });
      }
      from = target;
    }
  }
  return { nodes: [...nodes.values()], edges, title, direction };
}

function nodeSize({ text, shape }) {
  const { lines } = wrapText(text, NODE_TEXT_WIDTH, NODE_TEXT);
  const room = SHAPE_ROOM[shape] || 1;
  const textWidth = Math.max(...lines.map(line => measureText(line, NODE_TEXT)));
  const even = value => Math.ceil(value / 2) * 2;
  return { width: even(Math.max(150, (textWidth + 44) * room)),
    height: even(Math.max(70, (lines.length * NODE_TEXT * LINE_HEIGHT + 40) * room)) };
}

// Back edges are turned round for the layering, so cycles are allowed.
function backEdges(nodes, edges) {
  const outgoing = new Map(nodes.map(node => [node.key, []]));
  edges.forEach((edge, index) => outgoing.get(edge.from).push({ index, to: edge.to }));
  const state = new Map();
  const back = new Set();
  for (const root of nodes) {
    if (state.has(root.key)) {
      continue;
    }
    const stack = [{ key: root.key, next: 0 }];
    state.set(root.key, "open");
    while (stack.length) {
      const top = stack[stack.length - 1];
      const step = outgoing.get(top.key)[top.next];
      top.next += 1;
      if (!step) {
        state.set(top.key, "done");
        stack.pop();
      } else if (state.get(step.to) === "open") {
        back.add(step.index);
      } else if (!state.has(step.to)) {
        state.set(step.to, "open");
        stack.push({ key: step.to, next: 0 });
      }
    }
  }
  return back;
}

function longestLayers(nodes, arcs) {
  const layer = new Map(nodes.map(node => [node.key, 0]));
  const waiting = new Map(nodes.map(node => [node.key, 0]));
  arcs.forEach(arc => waiting.set(arc.to, waiting.get(arc.to) + 1));
  const ready = nodes.filter(node => !waiting.get(node.key)).map(node => node.key);
  while (ready.length) {
    const key = ready.shift();
    for (const arc of arcs.filter(entry => entry.from === key)) {
      layer.set(arc.to, Math.max(layer.get(arc.to), layer.get(key) + 1));
      waiting.set(arc.to, waiting.get(arc.to) - 1);
      if (!waiting.get(arc.to)) {
        ready.push(arc.to);
      }
    }
  }
  return layer;
}

const average = values => values.reduce((sum, value) => sum + value, 0) / values.length;

const distanceBetween = (first, second) => (first.room + second.room) / 2 + (first.isLane || second.isLane ? LANE : GAP * 2);

// Wishes become places with the needed distance between neighbours: the mean of "pushed right" and "pushed left" keeps every distance.
function separate(row, wishes) {
  const distance = index => distanceBetween(row[index - 1], row[index]);
  const right = [];
  const left = [];
  row.forEach((_, index) => {
    right[index] = index ? Math.max(wishes[index], right[index - 1] + distance(index)) : wishes[index];
  });
  for (let index = row.length - 1; index >= 0; index--) {
    left[index] = index < row.length - 1 ? Math.min(wishes[index], left[index + 1] - distance(index + 1)) : wishes[index];
  }
  row.forEach((entry, index) => {
    entry.center = (right[index] + left[index]) / 2;
  });
}

// Which of two groups of lines in one gap goes above the other. A line that comes down at some place must turn before a stranger that
// leaves
// downwards at the same place, otherwise both lie on each other. Returns the number of tracks; every group gets its `track`.
function assignTracks(groups) {
  const near = (first, second) => first.some(value => second.some(other => Math.abs(value - other) < TRACK / 2));
  const before = new Map(groups.map(group => [group, groups.filter(other => other !== group && near(other.comesDown, group.goesDown))]));
  const tracks = [];
  const waiting = [...groups].sort((first, second) => first.left - second.left);
  while (waiting.length) {
    const free = waiting.findIndex(group => !before.get(group).some(other => waiting.includes(other)));
    const [group] = waiting.splice(Math.max(0, free), 1);
    let track = Math.max(0, ...before.get(group).filter(other => other.track !== undefined).map(other => other.track + 1));
    while ((tracks[track] || []).some(other => other.left < group.right + TRACK && group.left < other.right + TRACK)) {
      track += 1;
    }
    tracks[track] = [...(tracks[track] || []), group];
    group.track = track;
  }
  return tracks.length;
}

// Where on a way made of straight pieces a point lies, 0 to 1.
function shareOf(points, [x, y]) {
  let length = 0;
  let best = { distance: Infinity, at: 0 };
  for (let i = 1; i < points.length; i++) {
    const [startX, startY] = points[i - 1];
    const step = Math.hypot(points[i][0] - startX, points[i][1] - startY);
    const along = step ? Math.min(1, Math.max(0, ((x - startX) * (points[i][0] - startX)
      + (y - startY) * (points[i][1] - startY)) / step ** 2)) : 0;
    const distance = Math.hypot(startX + (points[i][0] - startX) * along - x, startY + (points[i][1] - startY) * along - y);
    if (distance < best.distance - 0.01) {
      best = { distance, at: length + step * along };
    }
    length += step;
  }
  return length ? best.at / length : 0.5;
}

// nodes: [{ key, width, height }], edges: [{ id, from, to, label }].
// Returns places relative to 0, 0, the way of every edge ({ bends, sides, textAt }) and the size with the outer tracks.
// Nothing lies on anything: the words of an edge stand in a row of their own between the layers, lines turn only in the gaps between rows,
// and lines of different origin have different tracks there (2026-12-28: every line ran through the middle, the words covered each other).
export function layerNodes(nodes, edges, direction, { layerGap = LAYER_GAP, plateOf = labelPlate } = {}) {
  const sideways = direction === "right";
  const across = size => (sideways ? size.height : size.width);
  const along = size => (sideways ? size.width : size.height);
  const plates = new Map(edges.filter(edge => edge.label).map(edge => [edge.id, plateOf(edge.label)]));
  const acrossOf = edge => (plates.has(edge.id) ? across(plates.get(edge.id)) : 0);
  // Lines from a shape to itself stand beside it, one outside of the other; loopSide = how far from the shape.
  const loops = new Map();
  const loopSide = new Map();
  for (const edge of edges.filter(entry => entry.from === entry.to)) {
    const reached = loops.get(edge.from) || 0;
    const half = acrossOf(edge) / 2;
    loopSide.set(edge.id, reached + Math.max(LANE, half + 10));
    loops.set(edge.from, loopSide.get(edge.id) + half);
  }
  const real = edges.filter(edge => edge.from !== edge.to);
  const back = backEdges(nodes, real);
  const arcs = real.map((edge, index) => {
    const isBack = back.has(index);
    return { from: isBack ? edge.to : edge.from, to: isBack ? edge.from : edge.to, edge, isBack };
  });
  const layerOf = longestLayers(nodes, arcs);

  // Shapes stand in the even rows, words in the odd ones; an odd row without words does not exist.
  const wordsIn = new Map();
  for (const arc of arcs.filter(entry => !entry.isBack && plates.has(entry.edge.id))) {
    const [first, last] = [layerOf.get(arc.from) * 2 + 1, layerOf.get(arc.to) * 2 - 1];
    const cost = row => (wordsIn.get(row) || 0) * 10 + Math.abs(row - (first + last) / 2);
    arc.wordsRow = first;
    for (let row = first + 2; row <= last; row += 2) {
      arc.wordsRow = cost(row) < cost(arc.wordsRow) ? row : arc.wordsRow;
    }
    wordsIn.set(arc.wordsRow, (wordsIn.get(arc.wordsRow) || 0) + 1);
  }
  const numbers = [...new Set([...[...layerOf.values()].map(layer => layer * 2), ...wordsIn.keys()])].sort((first,
    second) => first - second);
  const rowNumber = new Map(numbers.map((number, index) => [number, index]));
  const rows = numbers.map(() => []);
  const entries = new Map();
  const enter = (entry, row) => {
    const full = { room: entry.across, ...entry, above: [], below: [], row };
    rows[row].push(full);
    entries.set(entry.key, full);
  };
  for (const node of nodes) {
    const room = across(node) + 2 * (loops.get(node.key) || 0);
    enter({ key: node.key, across: across(node), along: along(node), room }, rowNumber.get(layerOf.get(node.key) * 2));
  }
  arcs.forEach((arc, index) => {
    arc.chain = [arc.from];
    const [first, last] = [rowNumber.get(layerOf.get(arc.from) * 2), rowNumber.get(layerOf.get(arc.to) * 2)];
    for (let row = first + 1; row < last && !arc.isBack; row++) {
      const isWords = arc.wordsRow !== undefined && rowNumber.get(arc.wordsRow) === row;
      const plate = isWords && plates.get(arc.edge.id);
      const key = `lane ${index} ${row}`;
      enter({ key, across: isWords ? across(plate) : 4, along: isWords ? along(plate) : 0, isLane: true, isWords }, row);
      arc.chain.push(key);
      arc.wordsKey = isWords ? key : arc.wordsKey;
    }
    arc.chain.push(arc.to);
    if (!arc.isBack || last === first + 1) {
      for (let i = 1; i < arc.chain.length; i++) {
        entries.get(arc.chain[i - 1]).below.push(arc.chain[i]);
        entries.get(arc.chain[i]).above.push(arc.chain[i - 1]);
      }
    }
  });
  orderRows(rows, entries);
  const everything = rows.flat();
  const leftmost = Math.min(...everything.map(entry => entry.center - entry.room / 2));
  everything.forEach(entry => {
    entry.center = Math.round(entry.center - leftmost - entry.across / 2) + entry.across / 2;
  });

  // A way back goes round the outside on its own track: straight out when nothing stands beside the shape, otherwise through the gap.
  const widest = Math.max(...everything.map(entry => entry.center + entry.room / 2));
  const returning = arcs.filter(arc => arc.isBack)
    .sort((first, second) => (layerOf.get(first.to) - layerOf.get(first.from)) - (layerOf.get(second.to) - layerOf.get(second.from)));
  const usedSides = new Set(loops.keys());
  const leavesAside = entry => {
    const isFree = rows[entry.row][rows[entry.row].length - 1] === entry && !usedSides.has(entry.key);
    usedSides.add(entry.key);
    return isFree;
  };
  let outside = widest;
  for (const arc of returning) {
    const half = acrossOf(arc.edge) / 2;
    arc.outer = outside + LANE + half;
    outside = arc.outer + half;
    arc.source = entries.get(arc.edge.from);
    arc.target = entries.get(arc.edge.to);
    arc.isSourceAside = leavesAside(arc.source);
    arc.isTargetAside = leavesAside(arc.target);
  }

  // Everything that runs across in a gap. Gap 0 lies above the first row. Lines of one origin share a track, like a trunk with branches.
  const gaps = Array.from({ length: rows.length + 1 }, () => new Map());
  const run = (gap, name, start, end, comesDown, goesDown) => {
    const group = gaps[gap].get(name) || { left: Infinity, right: -Infinity, comesDown: [], goesDown: [] };
    group.left = Math.min(group.left, start, end);
    group.right = Math.max(group.right, start, end);
    group.comesDown.push(...comesDown);
    group.goesDown.push(...goesDown);
    gaps[gap].set(name, group);
    return group;
  };
  for (const arc of arcs.filter(entry => !entry.isBack)) {
    arc.runs = arc.chain.slice(1).map((key, index) => {
      const [before, after] = [entries.get(arc.chain[index]), entries.get(key)];
      return Math.abs(before.center - after.center) <= 0.5 ? null
        : { before, after, group: run(after.row, before.key, before.center, after.center, [before.center], [after.center]) };
    }).filter(Boolean);
  }
  returning.forEach((arc, index) => {
    arc.leaving = arc.isSourceAside ? null : run(arc.source.row + 1, `back ${index}`, arc.source.center, arc.outer, [arc.source.center],
      []);
    arc.arriving = arc.isTargetAside ? null : run(arc.target.row, `return ${index}`, arc.target.center, arc.outer, [], [arc.target.center]);
  });

  // Now the heights: a gap is as high as its tracks need.
  const isWordsRow = row => numbers[row] % 2 === 1;
  const marginOf = row => (isWordsRow(row) ? LABEL_MARGIN : SHAPE_MARGIN);
  let line = 0;
  gaps.forEach((groups, index) => {
    const count = assignTracks([...groups.values()]);
    const [isFirst, isLast] = [index === 0, index === rows.length];
    const above = isFirst ? 0 : marginOf(index - 1);
    const below = isLast ? 0 : marginOf(index);
    const needed = count ? above + below + (count - 1) * TRACK : 0;
    const least = isFirst || isLast ? 0 : (isWordsRow(index - 1) || isWordsRow(index) ? SHAPE_MARGIN + LABEL_MARGIN : layerGap);
    const height = Math.max(needed, least);
    groups.forEach(group => {
      group.line = Math.round(line + above + (height - needed) / 2 + group.track * TRACK);
    });
    line += height;
    if (!isLast) {
      const thickness = Math.max(...rows[index].map(entry => entry.along));
      rows[index].forEach(entry => {
        entry.middle = Math.round(line + thickness / 2);
      });
      line += thickness;
    }
  });

  const point = (acrossLine, alongLine) => (sideways ? [alongLine, acrossLine] : [acrossLine, alongLine]);
  const places = new Map(nodes.map(node => {
    const entry = entries.get(node.key);
    const [x, y] = point(entry.center - entry.across / 2, Math.round(entry.middle - entry.along / 2));
    return [node.key, { x, y }];
  }));
  const [exit, entrance, outer] = sideways ? ["right", "left", "bottom"] : ["bottom", "top", "right"];
  const ending = (entry, side) => ({ [exit]: point(entry.center, entry.middle + entry.along / 2),
    [entrance]: point(entry.center, entry.middle - entry.along / 2), [outer]: point(entry.center + entry.across / 2, entry.middle) }[side]);
  const routes = new Map();
  const settle = (edge, corners, sides, words) => {
    const way = [ending(entries.get(edge.from), sides[0]), ...corners, ending(entries.get(edge.to), sides[1])];
    routes.set(edge.id, { bends: corners.length ? corners.flat().map(Math.round) : null, sides,
      textAt: plates.has(edge.id) && words ? shareOf(way, words) : null });
  };
  for (const arc of arcs.filter(entry => !entry.isBack)) {
    const corners = arc.runs.flatMap(({ before, after, group }) => [point(before.center, group.line), point(after.center, group.line)]);
    const words = entries.get(arc.wordsKey);
    settle(arc.edge, corners, [exit, entrance], words && point(words.center, words.middle));
  }
  const lineOf = (group, entry) => (group ? group.line : entry.middle);
  returning.forEach((arc, index) => {
    const [start, end] = [lineOf(arc.leaving, arc.source), lineOf(arc.arriving, arc.target)];
    const corners = [...(arc.leaving ? [point(arc.source.center, start)] : []), point(arc.outer, start), point(arc.outer, end),
      ...(arc.arriving ? [point(arc.target.center, end)] : [])];
    // The lines of the outer neighbours pass this track: the words stand where none of them does.
    const passing = returning.slice(index + 1).flatMap(other => [lineOf(other.leaving, other.source),
      lineOf(other.arriving, other.target)]);
    const half = plates.has(arc.edge.id) ? along(plates.get(arc.edge.id)) / 2 + 6 : 0;
    const isClear = value => passing.every(other => Math.abs(other - value) > half);
    const candidates = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82].map(share => start + (end - start) * share);
    const middle = candidates.find(isClear) || candidates[0];
    settle(arc.edge, corners, [arc.isSourceAside ? outer : exit, arc.isTargetAside ? outer : entrance], point(arc.outer, middle));
  });
  for (const edge of edges.filter(entry => entry.from === entry.to)) {
    const entry = entries.get(edge.from);
    const side = entry.center + entry.across / 2 + loopSide.get(edge.id);
    const top = entry.middle - entry.along / 2 - 20;
    // Long words must not stick out into the gap, other lines run there.
    const half = plates.has(edge.id) ? along(plates.get(edge.id)) / 2 : 0;
    const middle = Math.min(entry.middle, Math.max((entry.middle + top) / 2, top + 6 + half));
    settle(edge, [point(side, entry.middle), point(side, top), point(entry.center, top)], [outer, entrance], point(side, middle));
  }
  const [width, height] = point(outside, line);
  return { places, routes, width: Math.ceil(width), height: Math.ceil(height) };
}

function orderRows(rows, entries) {
  const neighboursOf = (entry, down) => (down ? entry.above : entry.below).map(key => entries.get(key));
  rows.forEach(row => row.forEach((entry, index) => {
    entry.order = index;
  }));
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    const down = sweep % 2 === 0;
    for (const row of down ? rows : [...rows].reverse()) {
      const weights = new Map(row.map(entry => {
        const neighbours = neighboursOf(entry, down);
        return [entry, neighbours.length ? average(neighbours.map(other => other.order)) : entry.order];
      }));
      row.sort((first, second) => weights.get(first) - weights.get(second) || first.order - second.order);
      row.forEach((entry, index) => {
        entry.order = index;
      });
    }
  }
  rows.forEach(row => separate(row, row.map(() => 0)));
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    const down = sweep % 2 === 0;
    for (const row of down ? rows : [...rows].reverse()) {
      separate(row, row.map(entry => {
        const neighbours = neighboursOf(entry, down);
        return neighbours.length ? average(neighbours.map(other => other.center)) : entry.center;
      }));
    }
  }
  // Small steps in a line look like a mistake: what has one neighbour stands exactly under or over it, when there is room.
  const straighten = (row, down) => row.forEach((entry, index) => {
    const neighbours = neighboursOf(entry, down);
    if (neighbours.length !== 1) {
      return;
    }
    const [previous, next] = [row[index - 1], row[index + 1]];
    const lowest = previous ? previous.center + distanceBetween(previous, entry) : -Infinity;
    const highest = next ? next.center - distanceBetween(entry, next) : Infinity;
    entry.center = Math.min(highest, Math.max(lowest, neighbours[0].center));
  });
  for (let sweep = 0; sweep < 4; sweep++) {
    rows.forEach(row => straighten(row, true));
    [...rows].reverse().forEach(row => straighten(row, false));
  }
  rows.forEach(row => straighten(row, true));
}

// Text -> a frame with shapes and connectors, ready to be added at x, y.
export function buildDiagram({ text, title = "", direction = "", x = 0, y = 0, z = 0 }) {
  const parsed = parseDiagram(text);
  if (!parsed.nodes.length) {
    throw new Error("В схеме нет ни одного узла. Пример: «Меню -> Игра: старт» и «Игра -> {Победа?}», каждая связь с новой строки");
  }
  const way = direction || parsed.direction || "down";
  const sized = parsed.nodes.map(node => ({ ...node, ...nodeSize(node) }));
  const edges = parsed.edges.map((edge, index) => ({ ...edge, id: index }));
  const { places, routes, width, height } = layerNodes(sized, edges, way);
  const frame = createObject("frame", {
    x, y, z, text: title || parsed.title || "Схема", width: width + PADDING * 2, height: height + PADDING * 2,
  });
  const shapes = new Map(sized.map((node, index) => [node.key, createObject("shape", {
    ...places.get(node.key), x: places.get(node.key).x + x + PADDING, y: places.get(node.key).y + y + PADDING, width: node.width,
      height: node.height,
    text: node.text, shape: node.shape, color: { diamond: "yellow", ellipse: "green", cylinder: "blue" }[node.shape] || "white",
      frame: frame.id, z: z + index + 1,
  })]));
  const connectors = edges.map((edge, index) => {
    const { bends, sides, textAt } = routes.get(edge.id);
    const connector = createObject("connector", {
      fromId: shapes.get(edge.from).id, toId: shapes.get(edge.to).id, fromSide: sides[0], toSide: sides[1], style: "elbow",
      fromEnd: edge.arrow.startsWith("<") ? "arrow" : "none", toEnd: ["--", "---"].includes(edge.arrow) ? "none" : "arrow",
        z: z + sized.length + index + 1,
    });
    if (edge.label) {
      connector.text = edge.label;
      connector.textAt = textAt;
    }
    if (bends) {
      connector.bends = bends.map((value, position) => value + (position % 2 ? y : x) + PADDING);
    }
    return connector;
  });
  const names = Object.fromEntries([...shapes.values()].map(shape => [shape.text, shape.id]));
  return { frame, names, connectors, objects: [frame, ...shapes.values(), ...connectors] };
}
