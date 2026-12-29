// More kinds of diagrams (spec WK-05, block B1): terms (gantt), classes, states, data and their links, a mind map, branches of git.
// The parts every kind is made of come from mermaid.js. Each function takes the lines of the text and gives what drawDiagram expects.
import { clean, COLOURS, drawFlow, LINE_HEIGHT, shape, widthOf, words, wrapWords } from "./mermaid.js";

const DAY_MS = 86400000;
const leftWords = (text, x, y, attributes = {}) => shape("text", { x, y, "dominant-baseline": "central", ...attributes }, text);

// ---------------- states: a flowchart in other words ----------------
export function drawStates(lines) {
  const ids = new Map();
  const names = new Map();
  const flow = [`flowchart ${lines.map(line => line.match(/^direction\s+(TB|BT|LR|RL)$/)?.[1]).find(Boolean) || "TB"}`];
  const unknown = [];
  let points = 0;
  let isNote = false;
  const quoted = text => `"${clean(text).replace(/"/g, "'")}"`;
  const nodeOf = (name, isStart) => {
    if (name === "[*]") {
      return `point${points++}((${isStart ? "●" : "◉"}))`;
    }
    ids.set(name, ids.get(name) || `state${ids.size}`);
    return `${ids.get(name)}([${quoted(names.get(name) || name)}])`;
  };
  // The full names stand before the lines that use them, wherever they were written.
  lines.forEach(line => {
    const named = line.match(/^state\s+"([^"]+)"\s+as\s+(\S+)/);
    const told = line.match(/^([^\s:[\]]+)\s*:\s*(.+)$/);
    if (named) {
      names.set(named[2], named[1]);
    } else if (told && !line.includes("-->")) {
      names.set(told[1], names.has(told[1]) ? `${names.get(told[1])}<br>${told[2]}` : told[2]);
    }
  });
  for (const line of lines.slice(1)) {
    const link = line.match(/^(\S+)\s*-->\s*(\S+?)\s*(?::\s*(.*))?$/);
    const box = line.match(/^state\s+(?:"([^"]+)"\s+as\s+)?(\S+)\s*\{$/);
    const mark = line.match(/^state\s+(\S+)\s+<<(choice|fork|join)>>$/);
    if (isNote) {
      isNote = !/^end note$/.test(line);
    } else if (/^note\b/.test(line)) {
      isNote = !line.includes(":");
    } else if (link) {
      flow.push(`${nodeOf(link[1], true)} -->${link[3] ? `|${link[3].replace(/\|/g, "/")}|` : ""} ${nodeOf(link[2], false)}`);
    } else if (box) {
      flow.push(`subgraph group${flow.length} [${box[1] || names.get(box[2]) || box[2]}]`);
    } else if (line === "}") {
      flow.push("end");
    } else if (mark) {
      ids.set(mark[1], `state${ids.size}`);
      names.set(mark[1], mark[2] === "choice" ? "?" : "‖");
    } else if (/^\S+$/.test(line) && line !== "--") {
      flow.push(nodeOf(line, true));
    } else if (!/^(direction|state\s+"|[^\s:]+\s*:|--$|classDef|class)/.test(line)) {
      unknown.push(line);
    }
  }
  const drawn = drawFlow(flow);
  return { ...drawn, unknown: [...unknown, ...drawn.unknown] };
}

// ---------------- cards with lines: classes, entities ----------------
const CARD_GAP = 104;
function cardOf(entry) {
  const rows = entry.sections.flat();
  const width = Math.max(110, widthOf(entry.label) + 36, ...rows.map(row => widthOf(row) + 28));
  const height = 32 + entry.sections.filter(section => section.length).reduce((sum, section) => sum + section.length * LINE_HEIGHT + 12, 0);
  return Object.assign(entry, { width, height });
}

function drawCard(entry) {
  const [left, top] = [entry.x - entry.width / 2, entry.y - entry.height / 2];
  const parts = [shape("rect", { x: left, y: top, width: entry.width, height: entry.height, rx: 4, class: "node" }),
    words([entry.label], entry.x, top + 16, { class: "card-title" })];
  let y = top + 32;
  for (const section of entry.sections.filter(list => list.length)) {
    parts.push(shape("path", { class: "edge", d: `M${left} ${y}h${entry.width}` }));
    section.forEach((row, index) => parts.push(leftWords(row, left + 12, y + 15 + index * LINE_HEIGHT)));
    y += section.length * LINE_HEIGHT + 12;
  }
  return shape("g", {}, ...parts);
}

// Cards stand in rows by how many links lead to them; lines go between the nearest sides.
function layoutCards(cards, links) {
  const list = [...cards.values()].map(cardOf);
  const rank = new Map(list.map(entry => [entry.id, 0]));
  for (let round = 0; round < list.length; round++) {
    links.filter(link => link.from !== link.to).forEach(link => {
      if (rank.get(link.to) <= rank.get(link.from) && rank.get(link.from) + 1 < list.length) {
        rank.set(link.to, rank.get(link.from) + 1);
      }
    });
  }
  const levels = [...new Set(rank.values())].sort((first, second) => first - second);
  const place = new Map();
  let y = 0;
  levels.forEach(level => {
    const inRow = list.filter(entry => rank.get(entry.id) === level);
    const wanted = entry => {
      const above = links.filter(link => link.to === entry.id && place.has(link.from)).map(link => place.get(link.from));
      return above.length ? above.reduce((sum, at) => sum + at, 0) / above.length : Infinity;
    };
    inRow.sort((first, second) => wanted(first) - wanted(second) || 0);
    const height = Math.max(...inRow.map(entry => entry.height));
    let x = -inRow.reduce((sum, entry) => sum + entry.width + CARD_GAP, -CARD_GAP) / 2;
    inRow.forEach(entry => {
      Object.assign(entry, { x: x + entry.width / 2, y: y + entry.height / 2 });
      place.set(entry.id, entry.x);
      x += entry.width + CARD_GAP;
    });
    y += height + CARD_GAP;
  });
  return list;
}

function sideOf(entry, goal) {
  const [dx, dy] = [goal.x - entry.x, goal.y - entry.y];
  const isUpright = Math.abs(dy) * entry.width > Math.abs(dx) * entry.height;
  const share = isUpright ? entry.height / 2 / Math.abs(dy || 1) : entry.width / 2 / Math.abs(dx || 1);
  return { x: entry.x + dx * share, y: entry.y + dy * share };
}

// ends: what stands at the start and at the end: a shape by name, or words.
const END_SHAPES = {
  triangle: () => shape("path", { d: "M0 0L-14 -8L-14 8Z", class: "node end-hollow" }),
  diamond: () => shape("path", { d: "M0 0L-9 -6L-18 0L-9 6Z", class: "arrow-head" }),
  hollow: () => shape("path", { d: "M0 0L-9 -6L-18 0L-9 6Z", class: "node end-hollow" }),
  arrow: () => shape("path", { d: "M0 0L-10 -5M0 0L-10 5", class: "edge" }),
  one: () => shape("path", { d: "M-7 -6V6M-12 -6V6", class: "edge" }),
  zeroOne: () => shape("path", { d: "M-7 -6V6M-20 0a5 5 0 1 0 10 0a5 5 0 1 0 -10 0", class: "edge" }),
  many: () => shape("path", { d: "M0 -7L-12 0L0 7M-15 -6V6", class: "edge" }),
  zeroMany: () => shape("path", { d: "M0 -7L-12 0L0 7M-24 0a5 5 0 1 0 10 0a5 5 0 1 0 -10 0", class: "edge" }),
};

function drawLinks(links, cards) {
  return links.flatMap((link, index) => {
    const [from, to] = [cards.get(link.from), cards.get(link.to)];
    const [start, end] = from === to ? [{ x: from.x + from.width / 2, y: from.y - 14 }, { x: from.x + from.width / 2, y: from.y + 14 }]
      : [sideOf(from, to), sideOf(to, from)];
    const twin = links.slice(0, index).filter(other => [other.from, other.to].sort().join() === [link.from, link.to].sort().join()).length;
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const shift = { x: -Math.sin(angle) * twin * 26, y: Math.cos(angle) * twin * 26 };
    const path = from === to ? `M${start.x} ${start.y}h30v28h-30`
      : `M${start.x + shift.x} ${start.y + shift.y}L${end.x + shift.x} ${end.y + shift.y}`;
    const turn = angle * 180 / Math.PI;
    const put = (name, point, degrees) => {
      const part = END_SHAPES[name]?.();
      part?.setAttribute(
        "transform", `translate(${Math.round(point.x + shift.x)} ${Math.round(point.y + shift.y)}) rotate(${Math.round(degrees)})`);
      return part || "";
    };
    const middle = { x: (start.x + end.x) / 2 + shift.x + (from === to ? 40 : 0), y: (start.y + end.y) / 2 + shift.y };
    const width = widthOf(link.label || "") + 10;
    const near = (point, sign) => ({ x: point.x + shift.x + Math.cos(angle) * 22 * sign + 14,
      y: point.y + shift.y + Math.sin(angle) * 22 * sign });
    const count = (text, point) => (text ? words([text], point.x, point.y, { class: "label" }) : "");
    return [shape("path", { class: `edge ${link.isDashed ? "is-dashed" : ""}`, d: path }),
      put(link.startShape, start, from === to ? 180 : turn + 180),
      put(link.endShape, end, from === to ? 180 : turn),
      ...(link.label ? [shape("rect", { x: middle.x - width / 2, y: middle.y - 11, width, height: 22, rx: 4, class: "label-ground" }),
        words([link.label], middle.x, middle.y, { class: "label" })] : []),
      count(link.startCount, near(start, 1)), count(link.endCount, near(end, -1))];
  });
}

function drawCards(cards, links, unknown) {
  const list = layoutCards(cards, links);
  return { parts: [...drawLinks(links, cards), ...list.map(drawCard)], unknown,
    left: Math.min(...list.map(entry => entry.x - entry.width / 2)), top: 0,
    right: Math.max(...list.map(entry => entry.x + entry.width / 2)) + (links.some(link => link.from === link.to) ? 80 : 0),
    bottom: Math.max(...list.map(entry => entry.y + entry.height / 2)) };
}

const CLASS_LINK = /^(\S+)\s*(?:"([^"]*)"\s*)?(<\||[*o<])?(--|\.\.)(\|>|[*o>])?\s*(?:"([^"]*)"\s*)?([^\s:]+)\s*(?::\s*(.*))?$/;
const CLASS_ENDS = { "<|": "triangle", "|>": "triangle", "*": "diamond", o: "hollow", "<": "arrow", ">": "arrow" };
const typeWords = text => text.replace(/~([^~]*)~/g, "<$1>").trim();

export function drawClasses(lines) {
  const cards = new Map();
  const links = [];
  const unknown = [];
  let open = null;
  const cardFor = name => {
    const [, id, label] = name.match(/^([^\s["~]+)(?:~[^~]*~)?(?:\["([^"]*)"\])?/) || [null, name];
    if (!cards.has(id)) {
      cards.set(id, { id, label: typeWords(label || name), sections: [[], []] });
    }
    return cards.get(id);
  };
  const addMember = (card, text) => {
    const mark = text.match(/^<<(.+)>>$/);
    if (mark) {
      card.label = `«${mark[1]}» ${card.label}`;
    } else {
      card.sections[text.includes("(") ? 1 : 0].push(typeWords(text));
    }
  };
  for (const line of lines.slice(1)) {
    const start = line.match(/^class\s+(.+?)\s*(\{)?\s*(\})?$/);
    const link = line.match(CLASS_LINK);
    const member = line.match(/^([^\s:]+)\s*:\s*(.+)$/);
    const mark = line.match(/^(<<.+>>)\s+(\S+)$/);
    if (open) {
      open = line === "}" ? null : open;
      if (open) {
        addMember(open, line);
      }
    } else if (start) {
      const card = cardFor(start[1]);
      open = start[2] && !start[3] ? card : null;
    } else if (link) {
      links.push({ from: cardFor(link[1]).id, to: cardFor(link[7]).id, startCount: link[2], endCount: link[6], label: link[8] || "",
        startShape: CLASS_ENDS[link[3]], endShape: CLASS_ENDS[link[5]], isDashed: link[4] === ".." });
    } else if (mark) {
      addMember(cardFor(mark[2]), mark[1]);
    } else if (member) {
      addMember(cardFor(member[1]), member[2]);
    } else if (!/^(direction|note|style|classDef|cssClass|click|link|callback|namespace|\})/.test(line)) {
      unknown.push(line);
    }
  }
  return drawCards(cards, links, unknown);
}

const ENTITY_LINK = /^("[^"]+"|\S+)\s+([|}o{]{2})(--|\.\.)([|}o{]{2})\s+("[^"]+"|\S+)\s*:\s*(.*)$/;
const ENTITY_ENDS = { "||": "one", "|o": "zeroOne", "o|": "zeroOne", "}|": "many", "|{": "many", "}o": "zeroMany", "o{": "zeroMany" };

export function drawEntities(lines) {
  const cards = new Map();
  const links = [];
  const unknown = [];
  let open = null;
  const cardFor = name => {
    const [, id, label] = name.match(/^"?([^"[]+)"?(?:\["?([^"\]]*)"?\])?$/) || [null, name];
    if (!cards.has(id)) {
      cards.set(id, { id, label: label || id, sections: [[]] });
    }
    return cards.get(id);
  };
  for (const line of lines.slice(1)) {
    const link = line.match(ENTITY_LINK);
    const start = line.match(/^("[^"]+"|[^\s{]+)\s*(\{)?$/);
    if (open) {
      const field = line.match(/^(\S+)\s+(\S+)\s*((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*)?\s*(?:"([^"]*)")?$/);
      if (line === "}") {
        open = null;
      } else if (field) {
        open.sections[0].push(`${field[2]}: ${field[1]}${field[3] ? ` · ${field[3]}` : ""}${field[4] ? ` (${field[4]})` : ""}`);
      } else {
        unknown.push(line);
      }
    } else if (link) {
      links.push({ from: cardFor(link[1]).id, to: cardFor(link[5]).id, startShape: ENTITY_ENDS[link[2]], endShape: ENTITY_ENDS[link[4]],
        isDashed: link[3] === "..", label: clean(link[6]) });
    } else if (start) {
      open = start[2] ? cardFor(start[1]) : (cardFor(start[1]), null);
    } else if (!/^(direction|style|classDef|title)/.test(line)) {
      unknown.push(line);
    }
  }
  return drawCards(cards, links, unknown);
}

// ---------------- terms ----------------
const UNITS = { d: DAY_MS, h: 3600000, w: 7 * DAY_MS, m: 60000 };
const dayOf = text => {
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/);
  return match ? Date.UTC(match[1], match[2] - 1, match[3], match[4] || 0, match[5] || 0) : NaN;
};
const spanOf = text => { const match = text.match(/^(\d+(?:\.\d+)?)([dhwm])$/); return match ? Number(match[1]) * UNITS[match[2]] : NaN; };

export function drawTerms(lines) {
  const tasks = [];
  const known = new Map();
  const unknown = [];
  let section = "";
  let title = "";
  for (const line of lines.slice(1)) {
    const setting = line.match(/^(title|section|dateFormat|axisFormat|excludes|todayMarker|tickInterval|weekday)\b\s*(.*)$/);
    const task = line.match(/^(.+?)\s*:\s*(.+)$/);
    if (setting) {
      section = setting[1] === "section" ? setting[2] : section;
      title = setting[1] === "title" ? setting[2] : title;
    } else if (task) {
      const parts = task[2].split(",").map(part => part.trim());
      const marks = [];
      while (["done", "active", "crit", "milestone"].includes(parts[0])) {
        marks.push(parts.shift());
      }
      const isTime = part => !Number.isNaN(dayOf(part)) || !Number.isNaN(spanOf(part)) || part.startsWith("after ");
      const id = parts.length && !isTime(parts[0]) ? parts.shift() : "";
      const [first = "", second] = parts;
      const [from, to] = second === undefined ? ["", first] : [first, second];
      const before = tasks[tasks.length - 1];
      const start = from.startsWith("after ") ? Math.max(...from.slice(6).split(/\s+/).map(name => known.get(name)?.end ?? NaN))
        : from ? dayOf(from) : Number.isNaN(dayOf(to)) || !before ? before?.end : before.end;
      const end = Number.isNaN(spanOf(to)) ? dayOf(to) : start + spanOf(to);
      if (Number.isFinite(start) && Number.isFinite(end)) {
        const entry = { label: task[1], section, start, end: Math.max(end, start), marks };
        tasks.push(entry);
        known.set(id, entry);
      } else {
        unknown.push(line);
      }
    } else {
      unknown.push(line);
    }
  }
  if (!tasks.length) {
    throw new Error("В схеме сроков пока нет дел. Пример: Рисунки :a1, 2026-12-01, 5d");
  }
  const [from, to] = [Math.min(...tasks.map(task => task.start)), Math.max(...tasks.map(task => task.end))];
  const left = Math.min(220, Math.max(...tasks.flatMap(task => [widthOf(task.label), widthOf(task.section)])) + 24);
  const width = 560;
  const span = Math.max(to - from, UNITS.h);
  const xOf = time => left + (time - from) / span * width;
  const step = [UNITS.h, 6 * UNITS.h, DAY_MS, 2 * DAY_MS, 7 * DAY_MS, 14 * DAY_MS, 30 * DAY_MS, 91 * DAY_MS, 365 * DAY_MS].find(
    size => span / size <= 8) || span;
  const label = time => new Date(time).toLocaleString("ru-RU", { timeZone: "UTC", ...(step < DAY_MS ? { hour: "2-digit", minute: "2-digit" }
    : { day: "numeric", month: "short", ...(step > 60 * DAY_MS ? { year: "2-digit" } : {}) }) });
  let y = title ? 58 : 34;
  const head = y;
  const parts = [];
  let last = null;
  tasks.forEach(task => {
    if (task.section !== last && task.section) {
      parts.push(leftWords(task.section, 0, y + 12, { class: "card-title" }));
      y += 26;
    }
    last = task.section;
    const kind = task.marks.includes("done") ? "gray" : task.marks.includes("crit") ? "red" : task.marks.includes("active")
      ? "blue" : "green";
    const x = xOf(task.start);
    parts.push(leftWords(task.label.length > 28 ? `${task.label.slice(0, 27)}…` : task.label, 0, y + 12),
      task.marks.includes("milestone") ? shape("path", { class: `node fill-${kind}`, d: `M${x} ${y + 2}l10 10l-10 10l-10 -10z` })
        : shape("rect", { x, y: y + 2, width: Math.max(4, xOf(task.end) - x), height: 20, rx: 4, class: `node fill-${kind}` }));
    y += 28;
  });
  const ticks = [];
  for (let time = Math.ceil(from / step) * step; time <= to; time += step) {
    ticks.push(shape("path", { class: "life", d: `M${xOf(time)} ${head - 4}V${y}` }),
      words([label(time)], xOf(time), head - 14, { class: "label" }));
  }
  return { parts: [title ? words([title], (left + width) / 2, 10, { class: "title" }) : "", ...ticks, ...parts], unknown,
    left: 0, top: 0, right: left + width + 30, bottom: y };
}

// ---------------- a mind map ----------------
export function drawMindMap(lines, rawLines) {
  const root = { children: [], depth: -1, indent: -1 };
  const stack = [root];
  for (const raw of rawLines.slice(1)) {
    const text = raw.trim();
    if (!text || text.startsWith("::") || text.startsWith("%%")) {
      continue;
    }
    const indent = raw.match(/^\s*/)[0].replace(/\t/g, "    ").length;
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    const label = clean(text.match(/^[^\s([{)]*(?:\(\((.*)\)\)|\(\[(.*)\]\)|\{\{(.*)\}\}|\[(.*)\]|\((.*)\)|\)(.*)\()$/)?.slice(1).find(
      Boolean) || text);
    const entry = { label, indent, children: [], depth: stack.length - 1 };
    stack[stack.length - 1].children.push(entry);
    stack.push(entry);
  }
  const [top] = root.children;
  if (!top) {
    throw new Error("Карта мыслей пока пустая. Первая строка под словом mindmap будет в середине");
  }
  top.children.push(...root.children.slice(1));
  const size = entry => {
    entry.lines = wrapWords(entry.label);
    entry.width = Math.max(...entry.lines.map(widthOf)) + 24;
    entry.height = entry.lines.length * LINE_HEIGHT + 12;
    entry.children.forEach(size);
    entry.tall = Math.max(entry.height, entry.children.reduce((sum, child) => sum + child.tall + 12, -12));
  };
  size(top);
  const half = top.children.reduce((sum, child) => sum + child.tall + 12, 0) / 2;
  const sides = { right: [], left: [] };
  let filled = 0;
  top.children.forEach(child => {
    sides[filled < half ? "right" : "left"].push(child);
    filled += child.tall + 12;
  });
  Object.assign(top, { x: 0, y: 0 });
  const parts = [];
  const all = [top];
  const place = (children, parent, sign, colour) => {
    let y = parent.y - children.reduce((sum, child) => sum + child.tall + 12, -12) / 2;
    children.forEach((child, index) => {
      child.x = parent.x + sign * (parent.width / 2 + 46 + child.width / 2);
      child.y = y + child.tall / 2;
      y += child.tall + 12;
      child.colour = colour || COLOURS[(all.length + index) % COLOURS.length];
      const [from, to] = [parent.x + sign * parent.width / 2, child.x - sign * child.width / 2];
      parts.push(shape(
        "path", { class: "edge",
        d: `M${from} ${parent.y}C${(from + to) / 2} ${parent.y} ${(from + to) / 2} ${child.y} ${to} ${child.y}` }));
      all.push(child);
      place(child.children, child, sign, child.colour);
    });
  };
  place(sides.right, top, 1);
  place(sides.left, top, -1);
  all.forEach(entry => parts.push(shape("rect", { x: entry.x - entry.width / 2, y: entry.y - entry.height / 2, width: entry.width,
    height: entry.height, rx: entry.height / 2 > 20 ? 14 : entry.height / 2, class: `node ${entry.colour ? `fill-${entry.colour}` : ""}` }),
  words(entry.lines, entry.x, entry.y, entry === top ? { class: "card-title" } : {})));
  return { parts, unknown: [], left: Math.min(...all.map(entry => entry.x - entry.width / 2)),
    right: Math.max(...all.map(entry => entry.x + entry.width / 2)),
    top: Math.min(...all.map(entry => entry.y - entry.height / 2)), bottom: Math.max(...all.map(entry => entry.y + entry.height / 2)) };
}

// ---------------- branches of git ----------------
export function drawBranches(lines) {
  const branches = new Map([["main", { row: 0, last: null }]]);
  const commits = [];
  const unknown = [];
  let now = "main";
  const add = (given, from) => {
    const branch = branches.get(now);
    const entry = { x: 110 + commits.length * 62, row: branch.row, parents: [branch.last, from].filter(Boolean),
      label: given.match(/id:\s*"([^"]*)"/)?.[1] || "", tag: given.match(/tag:\s*"([^"]*)"/)?.[1]
      || "", kind: given.match(/type:\s*(\w+)/)?.[1] || "",
      isMerge: !!from };
    commits.push(entry);
    branch.last = entry;
  };
  for (const line of lines.slice(1)) {
    const [word, name = ""] = line.match(/^(commit|branch|checkout|switch|merge|cherry-pick)\b\s*("[^"]+"|[^\s:]+(?!:))?/)?.slice(1) || [];
    const id = name.replace(/"/g, "");
    if (word === "commit") {
      add(line, null);
    } else if (word === "branch" && id) {
      branches.set(id, { row: branches.size, last: branches.get(now).last });
      now = id;
    } else if ((word === "checkout" || word === "switch") && branches.has(id)) {
      now = id;
    } else if (word === "merge" && branches.get(id)?.last) {
      add(line, branches.get(id).last);
    } else if (word === "cherry-pick") {
      add(line, commits.find(entry => entry.label === line.match(/id:\s*"([^"]*)"/)?.[1]) || null);
    } else {
      unknown.push(line);
    }
  }
  const yOf = row => 24 + row * 54;
  const colourOf = row => COLOURS[row % COLOURS.length];
  const right = 110 + Math.max(1, commits.length) * 62;
  const parts = [...branches].flatMap(([name, branch]) => [shape("path", { class: "life", d: `M90 ${yOf(branch.row)}H${right - 30}` }),
    shape("rect", { x: 0, y: yOf(branch.row) - 12, width: Math.min(84, widthOf(name) + 18), height: 24, rx: 6,
    class: `node fill-${colourOf(branch.row)}` }),
    leftWords(name.length > 11 ? `${name.slice(0, 10)}…` : name, 9, yOf(branch.row))]);
  commits.forEach(entry => entry.parents.forEach(parent => {
    const [y, from] = [yOf(entry.row), yOf(parent.row)];
    parts.push(shape(
      "path", { class: "edge", d: y === from
      ? `M${parent.x} ${from}H${entry.x}` : `M${parent.x} ${from}C${parent.x + 30} ${from} ${entry.x - 40} ${y} ${entry.x} ${y}` }));
  }));
  commits.forEach(entry => parts.push(shape("circle", { cx: entry.x, cy: yOf(entry.row), r: entry.isMerge ? 6 : 9,
    class: `node fill-${entry.kind === "REVERSE" ? "red" : entry.kind === "HIGHLIGHT" ? "yellow" : colourOf(entry.row)}` }),
  entry.label ? words([entry.label], entry.x, yOf(entry.row) + 20, { class: "label" }) : "",
  entry.tag ? words([entry.tag], entry.x, yOf(entry.row) - 18, { class: "label" }) : ""));
  return { parts, unknown, left: 0, top: 0, right, bottom: yOf(branches.size - 1) + 34 };
}
