// Diagrams from text: flowchart / graph, sequenceDiagram and pie, the other kinds stand in mermaid_more.js. The drawing is our
// own; a kind or a line that is not known here is named, and the text stays readable.
import { drawBranches, drawClasses, drawEntities, drawMindMap, drawStates, drawTerms } from "./mermaid_more.js";

const SVG = "http://www.w3.org/2000/svg";
export const LINE_HEIGHT = 19;
const LONGEST_LINE = 26;
const NODE_LIMIT = 200;
const RANK_GAP = 56;
const SIDE_GAP = 28;
export const COLOURS = ["blue", "green", "yellow", "pink", "purple", "gray", "orange", "red", "brown"];

export function shape(name, attributes = {}, ...children) {
  const element = document.createElementNS(SVG, name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key,
    typeof value === "number" ? Math.round(value * 10) / 10 : value));
  element.append(...children);
  return element;
}

let ruler = null;
export function widthOf(text) {
  ruler ||= document.createElement("canvas").getContext("2d");
  ruler.font = "14px \"Segoe UI\", system-ui, sans-serif";
  return ruler.measureText(text).width;
}

export function wrapWords(text) {
  return text.replace(/<br\s*\/?>/gi, "\n").split("\n").flatMap(part => {
    const lines = [""];
    for (const word of part.trim().split(/\s+/)) {
      const last = lines[lines.length - 1];
      if (last && last.length + word.length > LONGEST_LINE) {
        lines.push(word);
      } else {
        lines[lines.length - 1] = last ? `${last} ${word}` : word;
      }
    }
    return lines;
  });
}

export function words(lines, x, y, attributes = {}) {
  const first = y - (lines.length - 1) * LINE_HEIGHT / 2;
  return shape("text", { x, y: first, "text-anchor": "middle", "dominant-baseline": "central", ...attributes },
    ...lines.map((line, index) => shape("tspan", { x, y: first + index * LINE_HEIGHT }, line)));
}

const arrowHead = (x, y, angle, colour = "") => shape("path", { d: "M0 0L-9 -4.500L-9 4.500Z", class: `arrow-head ${colour}`,
  transform: `translate(${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}) rotate(${Math.round(angle)})` });

// ---------------- flowchart ----------------
const SHAPES = [["([", "])", "pill"], ["[[", "]]", "box"], ["[(", ")]", "store"], ["((", "))", "circle"], ["{{", "}}", "hexagon"],
  ["[/", "/]", "box"],
  ["[", "]", "box"], ["(", ")", "round"], ["{", "}", "rhombus"], [">", "]", "box"]];
const EDGE = /^\s*(<)?(--|==|-\.)(?:\s*([^-=.|>][^|>]*?)\s*(?:--|==|\.-|-\.))?(-*|=*|\.*-?)([>xo])?(?:\s*\|([^|]*)\|)?\s*/;
export const clean = text => text.trim().replace(/^"([\s\S]*)"$/, "$1").replace(/#quot;/g, "\"");

function readNode(text, chart) {
  const name = text.match(/^\s*([\p{L}\p{N}_][\p{L}\p{N}_.-]*?)(?=\s|$|[[({>&;]|--|==|-\.|:::)/u);
  if (!name) {
    return null;
  }
  let rest = text.slice(name[0].length);
  const known = chart.nodes.get(name[1]) || { id: name[1], label: name[1], form: "box", group: chart.group };
  for (const [open, close, form] of SHAPES) {
    if (rest.startsWith(open)) {
      const isQuoted = rest[open.length] === "\"";
      const end = isQuoted ? rest.indexOf(`"${close}`, open.length + 1) + 1 : rest.indexOf(close, open.length);
      if (end > 0) {
        Object.assign(known, { label: clean(rest.slice(open.length, end)), form });
        rest = rest.slice(end + close.length);
        break;
      }
    }
  }
  chart.nodes.set(known.id, known);
  return { id: known.id, rest: rest.replace(/^:::[\w-]+/, "") };
}

function readGroup(text, chart) {
  const ids = [];
  let rest = text;
  for (;;) {
    const found = readNode(rest, chart);
    if (!found) {
      return ids.length ? { ids, rest } : null;
    }
    ids.push(found.id);
    rest = found.rest;
    if (!/^\s*&/.test(rest)) {
      return { ids, rest };
    }
    rest = rest.replace(/^\s*&/, "");
  }
}

function readFlow(lines) {
  const chart = { nodes: new Map(), edges: [], groups: [], group: "", direction: lines[0].match(/\b(TB|TD|BT|LR|RL)\b/)?.[1] || "TB",
    unknown: [] };
  for (const line of lines.slice(1)) {
    const group = line.match(/^subgraph\s+(?:([\w-]+)\s*\[(.*)\]|(.*))$/);
    if (group) {
      const id = group[1] || group[3].trim();
      chart.groups.push({ id, label: clean(group[2] || group[3] || id) });
      chart.group = id;
    } else if (/^end$/.test(line)) {
      chart.group = "";
    } else if (!/^(classDef|class|style|linkStyle|click|direction)\b/.test(line)) {
      let from = readGroup(line, chart);
      if (!from) {
        chart.unknown.push(line);
        continue;
      }
      while (from.rest.trim()) {
        const link = from.rest.match(EDGE);
        const to = link ? readGroup(from.rest.slice(link[0].length), chart) : null;
        if (!to) {
          chart.unknown.push(line);
          break;
        }
        for (const start of from.ids) {
          to.ids.forEach(end => chart.edges.push({ from: start, to: end, label: clean(link[6] || link[3] || ""),
            hasArrow: link[5] !== undefined,
            isBoth: !!link[1], style: link[2] === "==" ? "is-thick" : link[2] === "-." ? "is-dashed" : "" }));
        }
        from = to;
      }
    }
  }
  return chart;
}

// Each node stands one row lower than everything that leads to it; edges that would make a circle are turned for the count.
function rankNodes(nodes, edges) {
  const next = new Map(nodes.map(entry => [entry.id, []]));
  edges.forEach(edge => edge.from !== edge.to && next.get(edge.from).push(edge));
  const state = new Map();
  const order = [];
  const visit = start => {
    const stack = [[start, 0]];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const edge = next.get(top[0])[top[1]++];
      if (!edge) {
        state.set(top[0], 2);
        order.unshift(stack.pop()[0]);
      } else if (state.get(edge.to) === 1) {
        edge.isBack = true;
      } else if (!state.has(edge.to)) {
        state.set(edge.to, 1);
        stack.push([edge.to, 0]);
      }
    }
  };
  nodes.forEach(entry => !state.has(entry.id) && visit(entry.id));
  const rank = new Map(nodes.map(entry => [entry.id, 0]));
  order.forEach(id => next.get(id).filter(edge => !edge.isBack).forEach(edge =>
    rank.set(edge.to, Math.max(rank.get(edge.to), rank.get(id) + 1))));
  return rank;
}

function sizeNode(entry) {
  entry.lines = wrapWords(entry.label);
  const width = Math.max(...entry.lines.map(widthOf));
  const height = entry.lines.length * LINE_HEIGHT;
  const [addWidth, addHeight] = { rhombus: [width * 0.6 + 40, height + 26], circle: [30, 30], hexagon: [48, 18],
    store: [32, 30] }[entry.form] || [30, 20];
  entry.width = Math.max(48, width + addWidth);
  entry.height = height + addHeight;
  if (entry.form === "circle") {
    entry.width = Math.max(entry.width, entry.height);
    entry.height = entry.width;
  }
}

function layoutFlow(chart) {
  const nodes = [...chart.nodes.values()];
  nodes.forEach(sizeNode);
  const isWide = ["LR", "RL"].includes(chart.direction);
  const rank = rankNodes(nodes, chart.edges);
  const ranks = [];
  nodes.forEach(entry => (ranks[rank.get(entry.id)] ||= []).push(entry));
  const near = new Map(nodes.map(entry => [entry.id, []]));
  chart.edges.forEach(edge => {
    near.get(edge.from).push(edge.to);
    near.get(edge.to).push(edge.from);
  });
  const place = new Map();
  const across = entry => (isWide ? entry.height : entry.width);
  const along = entry => (isWide ? entry.width : entry.height);
  const middle = id => place.get(id).at + across(chart.nodes.get(id)) / 2;
  const settle = (list, wanted) => {
    const sorted = wanted ? [...list].sort((first, second) => wanted.get(first.id) - wanted.get(second.id)) : list;
    let at = 0;
    sorted.forEach(entry => {
      place.set(entry.id, { at });
      at += across(entry) + SIDE_GAP;
    });
    if (wanted) {
      const shift = sorted.reduce((sum, entry) => sum + wanted.get(entry.id) - middle(entry.id), 0) / sorted.length;
      sorted.forEach(entry => {
        place.get(entry.id).at += shift;
      });
    }
    return sorted;
  };
  ranks.forEach((list, index) => {
    ranks[index] = settle(list, null);
  });
  for (let round = 0; round < 8; round++) {
    const order = ranks.map((_, index) => index);
    (round % 2 ? order.reverse() : order).forEach(index => {
      const wanted = new Map(ranks[index].map(entry => {
        const others = near.get(entry.id).filter(id => rank.get(id) !== index);
        return [entry.id, others.length ? others.reduce((sum, id) => sum + middle(id), 0) / others.length : middle(entry.id)];
      }));
      ranks[index] = settle(ranks[index], wanted);
    });
  }
  const longestLabel = Math.max(0, ...chart.edges.filter(edge => edge.label).map(edge => (isWide ? widthOf(edge.label) + 24 : 14)));
  let depth = 0;
  ranks.forEach(list => {
    const thick = Math.max(...list.map(along));
    list.forEach(entry => {
      const { at } = place.get(entry.id);
      entry.x = isWide ? depth + thick / 2 : at + entry.width / 2;
      entry.y = isWide ? at + entry.height / 2 : depth + thick / 2;
    });
    depth += thick + RANK_GAP + longestLabel;
  });
  if (["BT", "RL"].includes(chart.direction)) {
    nodes.forEach(entry => {
      entry[isWide ? "x" : "y"] *= -1;
    });
  }
  return { nodes, isWide };
}

function drawNode({ x, y, width, height, form, lines }) {
  const left = x - width / 2;
  const top = y - height / 2;
  const points = { rhombus: [[x, top], [left + width, y], [x, top + height], [left, y]],
    hexagon: [[left + 14, top], [left + width - 14, top], [left + width, y], [left + width - 14, top + height], [left + 14, top + height],
      [left, y]] }[form];
  const outline = points ? shape("polygon", { points: points.map(point => point.map(Math.round).join()).join(" "), class: "node" })
    : form === "circle" ? shape("circle", { cx: x, cy: y, r: width / 2, class: "node" })
      : form === "store" ? shape("path", { class: "node",
        d: `M${left} ${top + 8}a${width / 2} 8 0 0 1 ${width} 0v${height - 16}a${width / 2} 8 0 0 1 ${-width} 0z`
        + `M${left} ${top + 8}a${width / 2} 8 0 0 0 ${width} 0` })
        : shape("rect", { x: left, y: top, width, height, rx: form === "pill" ? height / 2 : form === "round" ? 12 : 4, class: "node" });
  return shape("g", {}, outline, words(lines, x, y));
}

function drawEdge(edge, chart, isWide) {
  const [from, to] = [chart.nodes.get(edge.from), chart.nodes.get(edge.to)];
  if (from === to) {
    const right = from.x + from.width / 2;
    return [shape("path", { class: "edge",
      d: `M${right} ${from.y - 8}C${right + 36} ${from.y - 26} ${right + 36} ${from.y + 26} ${right} ${from.y + 8}` }),
      arrowHead(right, from.y + 8, 190)];
  }
  const isForward = isWide ? to.x > from.x : to.y > from.y;
  const isSide = isWide ? Math.abs(to.x - from.x) < 2 : Math.abs(to.y - from.y) < 2;
  const alongX = isWide !== isSide;
  const sign = isSide ? (alongX ? to.x > from.x : to.y > from.y) ? 1 : -1 : isForward ? 1 : -1;
  const start = alongX ? { x: from.x + sign * from.width / 2, y: from.y } : { x: from.x, y: from.y + sign * from.height / 2 };
  const end = alongX ? { x: to.x - sign * to.width / 2, y: to.y } : { x: to.x, y: to.y - sign * to.height / 2 };
  // An edge that goes back bends to the side, so it does not lie on the one that goes forward.
  const bow = edge.isBack ? 40 : 0;
  const reach = Math.max(24, (alongX ? Math.abs(end.x - start.x) : Math.abs(end.y - start.y)) / 2);
  const first = alongX ? { x: start.x + sign * reach, y: start.y + bow } : { x: start.x + bow, y: start.y + sign * reach };
  const second = alongX ? { x: end.x - sign * reach, y: end.y + bow } : { x: end.x + bow, y: end.y - sign * reach };
  const angle = alongX ? (sign > 0 ? 0 : 180) : sign > 0 ? 90 : -90;
  const at = (share, name) => (1 - share) ** 3 * start[name] + 3 * (1 - share) ** 2 * share * first[name]
    + 3 * (1 - share) * share ** 2 * second[name] + share ** 3 * end[name];
  const parts = [shape("path", { class: `edge ${edge.style}`,
    d: `M${[start, first, second, end].map(point => `${Math.round(point.x)} ${Math.round(point.y)}`).join(" ").replace(/^(\S+ \S+) /, "$1C")}` })];
  if (edge.hasArrow) {
    parts.push(arrowHead(end.x, end.y, angle));
  }
  if (edge.isBoth) {
    parts.push(arrowHead(start.x, start.y, angle + 180));
  }
  if (edge.label) {
    const width = widthOf(edge.label) + 10;
    const [x, y] = [at(0.5, "x"), at(0.5, "y")];
    parts.push(shape("rect", { x: x - width / 2, y: y - 11, width, height: 22, rx: 4, class: "label-ground" }),
      words([edge.label], x, y, { class: "label" }));
  }
  return parts;
}

export function drawFlow(lines) {
  const chart = readFlow(lines);
  if (chart.nodes.size > NODE_LIMIT) {
    throw new Error(`На схеме больше ${NODE_LIMIT} узлов`);
  }
  const { nodes, isWide } = layoutFlow(chart);
  const groups = chart.groups.map(group => {
    const inside = nodes.filter(entry => entry.group === group.id);
    if (!inside.length) {
      return null;
    }
    const left = Math.min(...inside.map(entry => entry.x - entry.width / 2)) - 14;
    const top = Math.min(...inside.map(entry => entry.y - entry.height / 2)) - 32;
    const right = Math.max(...inside.map(entry => entry.x + entry.width / 2)) + 14;
    const bottom = Math.max(...inside.map(entry => entry.y + entry.height / 2)) + 14;
    return { left, top, right, bottom, part: shape("g", {}, shape("rect",
      { x: left, y: top, width: right - left, height: bottom - top, rx: 8, class: "group" }),
      words([group.label], (left + right) / 2, top + 15, { class: "label" })) };
  }).filter(Boolean);
  const boxes = [...groups, ...nodes.map(entry => ({ left: entry.x - entry.width / 2, right: entry.x + entry.width / 2,
    top: entry.y - entry.height / 2,
    bottom: entry.y + entry.height / 2 }))];
  const sides = chart.edges.some(edge => edge.isBack || edge.from === edge.to) ? 44 : 0;
  return { parts: [...groups.map(group => group.part), ...chart.edges.flatMap(edge => drawEdge(edge, chart, isWide)),
    ...nodes.map(drawNode)],
    left: Math.min(...boxes.map(box => box.left)), top: Math.min(...boxes.map(box => box.top)),
    right: Math.max(...boxes.map(box => box.right)) + (isWide ? 0 : sides),
    bottom: Math.max(...boxes.map(box => box.bottom)) + (isWide ? sides : 0),
    unknown: chart.unknown };
}

// ---------------- sequence ----------------
const MESSAGE = /^(.+?)\s*(-?-)(>>|>|x|\))\s*([+-])?(.+?)\s*:\s*(.*)$/;

function drawSequence(lines) {
  const people = new Map();
  const steps = [];
  const unknown = [];
  const person = id => {
    if (!people.has(id)) {
      people.set(id, { id, label: id });
    }
    return people.get(id);
  };
  let number = 0;
  const isNumbered = lines.some(line => /^autonumber/.test(line));
  for (const line of lines.slice(1)) {
    const named = line.match(/^(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/);
    const note = line.match(/^note\s+(over|left of|right of)\s+([^:,]+)(?:,\s*([^:]+))?\s*:\s*(.*)$/i);
    const frame = line.match(/^(loop|alt|opt|par|else|and|critical|break)\b\s*(.*)$/);
    const message = line.match(MESSAGE);
    if (named) {
      person(named[1]).label = clean(named[2] || named[1]);
    } else if (note) {
      steps.push({ kind: "note", side: note[1].toLowerCase(), from: person(note[2].trim()), to: person((note[3] || note[2]).trim()),
        lines: wrapWords(note[4]) });
    } else if (/^end$/.test(line)) {
      steps.push({ kind: "end" });
    } else if (frame) {
      steps.push({ kind: ["else", "and"].includes(frame[1]) ? "part" : "frame", word: frame[1], text: frame[2] });
    } else if (message) {
      number++;
      steps.push({ kind: "message", from: person(message[1].trim()), to: person(message[5].trim()), isDashed: message[2] === "--",
        end: message[3],
        text: `${isNumbered ? `${number}. ` : ""}${message[6]}` });
    } else if (!/^(autonumber|activate|deactivate|title)/.test(line)) {
      unknown.push(line);
    }
  }
  const list = [...people.values()];
  const index = new Map(list.map((entry, at) => [entry.id, at]));
  const gaps = list.map(() => 150);
  steps.filter(step => step.kind === "message" && step.from !== step.to).forEach(step => {
    const [low, high] = [index.get(step.from.id), index.get(step.to.id)].sort((first, second) => first - second);
    const wanted = (widthOf(step.text) + 40) / (high - low);
    for (let at = low; at < high; at++) {
      gaps[at] = Math.max(gaps[at], wanted);
    }
  });
  let x = 80;
  list.forEach((entry, at) => {
    entry.x = x;
    entry.width = Math.max(90, widthOf(entry.label) + 28);
    x += Math.max(gaps[at], (entry.width + widthOf(list[at + 1]?.label || "") + 28) / 2 + 20);
  });
  const right = Math.max(...list.map(entry => entry.x + entry.width / 2), 200);
  let y = 62;
  const parts = [];
  const frames = [];
  for (const step of steps) {
    if (step.kind === "message") {
      y += 36;
      const { from, to } = step;
      const isSelf = from === to;
      const sign = to.x >= from.x ? 1 : -1;
      parts.push(isSelf ? shape("path", { class: `edge ${step.isDashed ? "is-dashed" : ""}`, d: `M${from.x} ${y}h34v18h-34` })
        : shape("path", { class: `edge ${step.isDashed ? "is-dashed" : ""}`, d: `M${from.x} ${y}H${to.x}` }),
      ...(step.end === ">" ? [] : [arrowHead(isSelf ? from.x : to.x, isSelf ? y + 18 : y, isSelf || sign < 0 ? 180 : 0)]),
      words([step.text], isSelf ? from.x + 44 + widthOf(step.text) / 2 : (from.x + to.x) / 2, y - 11, { class: "label" }));
      y += isSelf ? 18 : 0;
    } else if (step.kind === "note") {
      const width = Math.max(...step.lines.map(widthOf)) + 20;
      const height = step.lines.length * LINE_HEIGHT + 10;
      const middle = (step.from.x + step.to.x) / 2 + (step.side === "left of" ? -width / 2 - 10 : step.side === "right of" ? width / 2 + 10
        : 0);
      const wide = Math.max(width, step.side === "over" ? Math.abs(step.to.x - step.from.x) + 40 : 0);
      y += 16;
      parts.push(shape("rect", { x: middle - wide / 2, y, width: wide, height, rx: 4, class: "note" }),
        words(step.lines, middle, y + height / 2));
      y += height;
    } else if (step.kind === "frame") {
      y += 20;
      frames.push({ top: y, depth: frames.length });
      parts.push(words([`${step.word} ${step.text}`.trim()], 20 + widthOf(`${step.word} ${step.text}`) / 2 + frames.length * 8, y + 12,
        { class: "label" }));
      y += 18;
    } else if (step.kind === "part") {
      y += 20;
      parts.push(shape("path", { class: "edge is-dashed", d: `M${10 + frames.length * 8} ${y}H${right}` }),
        words([step.text], (right + 10) / 2, y + 12, { class: "label" }));
      y += 18;
    } else if (frames.length) {
      const frame = frames.pop();
      y += 16;
      parts.unshift(shape("rect", { x: 10 + frame.depth * 8, y: frame.top, width: right - frame.depth * 16, height: y - frame.top, rx: 6,
        class: "group" }));
    }
  }
  y += 26;
  const heads = list.flatMap(entry => [shape("path", { class: "life", d: `M${entry.x} 40V${y}` }),
    shape("rect", { x: entry.x - entry.width / 2, y: 6, width: entry.width, height: 34, rx: 6, class: "node" }),
    words([entry.label], entry.x, 23)]);
  return { parts: [...heads, ...parts], left: Math.min(0, ...list.map(entry => entry.x - entry.width / 2)), top: 0, right: right + 20,
    bottom: y, unknown };
}

function drawPie(lines) {
  const slices = lines.map(line => line.match(/^"([^"]+)"\s*:\s*([\d.]+)$/)).filter(Boolean)
    .map(match => ({ label: match[1], value: Number(match[2]) }));
  const total = slices.reduce((sum, slice) => sum + slice.value, 0) || 1;
  const title = lines.map(line => line.match(/title\s+(.+)$/)?.[1]).find(Boolean) || "";
  let angle = -Math.PI / 2;
  const parts = slices.flatMap((slice, index) => {
    const end = angle + slice.value / total * Math.PI * 2 - (slices.length === 1 ? 0.0001 : 0);
    const point = value => `${100 + 86 * Math.cos(value)} ${120 + 86 * Math.sin(value)}`;
    const path = shape("path", { class: `slice fill-${COLOURS[index % COLOURS.length]}`,
      d: `M100 120L${point(angle)}A86 86 0 ${end - angle > Math.PI ? 1 : 0} 1 ${point(end)}Z` });
    angle = end;
    const y = 52 + index * 24;
    return [path, shape("rect", { x: 210, y: y - 7, width: 14, height: 14, rx: 3, class: `fill-${COLOURS[index % COLOURS.length]}` }),
      shape("text", { x: 232, y, "dominant-baseline": "central" },
        `${slice.label}: ${slice.value} (${Math.round(slice.value / total * 100)} %)`)];
  });
  const width = 240 + Math.max(...slices.map(slice => widthOf(`${slice.label}: ${slice.value} (100 %)`)), 40);
  return { parts: [title ? words([title], width / 2, 14, { class: "title" }) : "", ...parts], left: 0, top: 0, right: width,
    bottom: Math.max(214, 60 + slices.length * 24), unknown: [] };
}

const KINDS = [[/^(flowchart|graph)\b/, drawFlow], [/^sequenceDiagram/, drawSequence], [/^pie\b/, drawPie], [/^gantt\b/, drawTerms],
  [/^classDiagram/, drawClasses], [/^stateDiagram/, drawStates], [/^erDiagram/, drawEntities], [/^mindmap\b/, drawMindMap], [/^gitGraph/, drawBranches]];

// Returns { svg, unknown: [lines that were not understood] }, throws with words for a person when nothing can be drawn.
export function drawDiagram(text) {
  const rawLines = text.split("\n").map(line => line.replace(/%%.*$/, "").trimEnd().replace(/;$/, "")).filter(line => line.trim());
  const lines = rawLines.map(line => line.trim());
  const draw = KINDS.find(([rule]) => rule.test(lines[0] || ""))?.[1];
  if (!draw) {
    throw new Error("Умею рисовать flowchart, sequenceDiagram, pie, gantt, classDiagram, stateDiagram, erDiagram, mindmap и gitGraph. "
      + "Этот вид схемы показан текстом.");
  }
  const { parts, left, top, right, bottom, unknown } = draw(lines, rawLines);
  if (!parts.length || !Number.isFinite(left)) {
    throw new Error("На схеме пока ничего нет. Пример: A[Начало] --> B[Конец]");
  }
  const width = right - left + 20;
  const height = bottom - top + 20;
  const svg = shape("svg", { viewBox: [left - 10, top - 10, width, height].map(Math.round).join(" "), width, height, class: "diagram",
    role: "img",
    "aria-label": "Схема" }, ...parts);
  return { svg, unknown };
}
