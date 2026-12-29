// What a scheme written as text means: things, lines between them, groups around them. Every reader (Mermaid, PlantUML, SQL, clouds, files
// of other programs) fills one GraphModel, graph_layout.mjs finds the places, graph_build.mjs makes objects of the board out of it.
// A thing, a line and a group remember their row in the text, so an edit on the board changes exactly that row (graph_patch.mjs).
export const GRAPH_LIMITS = { nodes: 600, edges: 1500, groups: 120, rows: 60, text: 200000 };

export class GraphModel {
  constructor(kind, language = "mermaid") {
    this.kind = kind;
    this.language = language;
    this.title = "";
    this.way = "";
    this.nodes = new Map();
    this.edges = [];
    this.groups = new Map();
    this.problems = [];
    this.counts = new Map();
  }

  // Said again, a thing keeps what is known and takes what is new. A thing is at home in the row that told the most about it.
  node(key, fields = {}, line = 0) {
    const known = this.nodes.get(key);
    const given = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    if (known) {
      const isTold = Object.keys(given).some(field => field !== "group");
      Object.assign(known, given, isTold && !known.isTold ? { line, isTold } : {}, { group: known.group || given.group || "" });
      return known;
    }
    if (this.nodes.size >= GRAPH_LIMITS.nodes) {
      throw new Error(`В схеме больше ${GRAPH_LIMITS.nodes} фигур: разделите её на части`);
    }
    const node = { key, text: key, shape: "", line, isTold: Object.keys(given).some(field => field !== "group"), ...given,
      own: [], group: given.group || "" };
    this.nodes.set(key, node);
    return node;
  }

  edge(from, to, fields = {}, line = 0) {
    if (this.edges.length >= GRAPH_LIMITS.edges) {
      throw new Error(`В схеме больше ${GRAPH_LIMITS.edges} связей: разделите её на части`);
    }
    const pair = `${from}>${to}`;
    const count = (this.counts.get(pair) || 0) + 1;
    this.counts.set(pair, count);
    const edge = { key: `${pair}#${count}`, from, to, label: "", fromEnd: "none", toEnd: "arrow", stroke: "", line, ...fields };
    this.edges.push(edge);
    return edge;
  }

  group(key, fields = {}, line = 0) {
    const known = this.groups.get(key);
    if (known) {
      return Object.assign(known, fields);
    }
    if (this.groups.size >= GRAPH_LIMITS.groups) {
      throw new Error(`В схеме больше ${GRAPH_LIMITS.groups} групп: разделите её на части`);
    }
    const group = { key, text: key, parent: "", line, end: line, ...fields };
    this.groups.set(key, group);
    return group;
  }

  problem(line, text) {
    if (this.problems.length < 50) {
      this.problems.push({ line, text });
    }
  }

  // A name that is a group and a thing at once is a group: "A --> Group" leads to the group.
  settle() {
    for (const key of this.groups.keys()) {
      this.nodes.delete(key);
    }
    for (const node of this.nodes.values()) {
      if (!this.groups.has(node.group)) {
        node.group = "";
      }
    }
    for (const group of this.groups.values()) {
      const seen = new Set([group.key]);
      for (let { parent } = group; parent; parent = this.groups.get(parent)?.parent) {
        if (seen.has(parent) || !this.groups.has(parent)) {
          group.parent = "";
          break;
        }
        seen.add(parent);
      }
    }
    return this;
  }
}

// Words of a label: quotes off, <br> is a new line, entities of Mermaid (#quot; #35;) are letters.
export function cleanWords(text) {
  return String(text ?? "").trim().replace(/^"([\s\S]*)"$/, "$1").replace(/^`([\s\S]*)`$/, "$1").replace(/<br\s*\/?>/gi, "\n")
    .replace(/\\n/g, "\n").replace(/<\/?(?:b|i|u|s|strong|em|span|font|small|sub|sup|color|size)\b[^>]*>/gi, "")
    .replace(/#(\d+);/g, (_, code) => (Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : ""))
    .replace(/#quot;/g, "\"").replace(/#lt;|&lt;/g, "<").replace(/#gt;|&gt;/g, ">").replace(/#amp;|&amp;/g, "&").slice(0, 2000);
}

export const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const NAMED_COLORS = { red: "#ff6b6b", green: "#69db7c", blue: "#74c0fc", yellow: "#ffe066", orange: "#ffc078", pink: "#fcc2d7",
  purple: "#b197fc",
  violet: "#b197fc", gray: "#ced4da", grey: "#ced4da", white: "#ffffff", black: "#343a40", lightblue: "#d0ebff", lightgreen: "#d3f9d8",
  lightyellow: "#fff9db", lightgray: "#f1f3f5", lightgrey: "#f1f3f5", aqua: "#99e9f2", cyan: "#99e9f2", teal: "#63e6be", brown: "#b08968",
  gold: "#ffd43b", silver: "#dee2e6", tomato: "#ff6b6b", navy: "#364fc7", magenta: "#f783ac", lime: "#a9e34b", beige: "#f8f0e3",
  transparent: "" };

// Any colour of a foreign text as #rrggbb, or "" when it is not one.
export function plainColor(value) {
  const given = String(value ?? "").trim().toLowerCase();
  if (HEX.test(given)) {
    return given.length === 4 ? `#${[...given.slice(1)].map(letter => letter + letter).join("")}` : given;
  }
  const numbers = given.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (numbers) {
    return `#${numbers.slice(1).map(part => Math.min(255, Number(part)).toString(16).padStart(2, "0")).join("")}`;
  }
  return Object.hasOwn(NAMED_COLORS, given) ? NAMED_COLORS[given] : HEX.test(`#${given}`) && given.length === 6 ? `#${given}` : "";
}
