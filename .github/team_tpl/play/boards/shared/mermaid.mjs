// Mermaid in and out: flowcharts, mind maps, sequences. Words only become words on the board, nothing is run.
import { createObject } from "./objects.mjs";
import { buildDiagram } from "./diagram.mjs";
import { measureText } from "./text.mjs";
import { mindFromOutline, treeOf } from "./widget_mind.mjs";
import { widgetChange } from "./widgets.mjs";

const COLUMN_GAP = 90;
const HEAD_HEIGHT = 60;
const MESSAGE_STEP = 64;
const PADDING = 40;
const MESSAGE = /^(.+?)\s*(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)\s*([+-]?)\s*([^:]+?)\s*(?::\s*(.*))?$/;

const bodyOf = text => String(text).replace(/^\s*```(?:mermaid)?\s*\n/i, "").replace(/\n\s*```\s*$/, "").replace(/^---\n[\s\S]*?\n---\n/,
  "");
const linesOf = text => bodyOf(text).split(/\r?\n/).filter(line => line.trim() && !line.trim().startsWith("%%"));

// "flow", "mind", "sequence" or "" when it is not Mermaid at all.
export function kindOfMermaid(text) {
  const [first = ""] = linesOf(text);
  if (/^\s*(graph|flowchart)\s+(TD|TB|BT|LR|RL)\b/i.test(first) || /^\s*```mermaid/i.test(text)) {
    return /^\s*mindmap\b/.test(first) ? "mind" : /^\s*sequenceDiagram\b/.test(first) ? "sequence" : "flow";
  }
  return /^\s*mindmap\s*$/.test(first) ? "mind" : /^\s*sequenceDiagram\s*$/.test(first) ? "sequence" : "";
}

const nakedWords = text => text.trim().replace(/^[\p{L}\d_-]*(?:\(\((.+)\)\)|\[(.+)\]|\{\{(.+)\}\}|\)\)(.+)\(\(|\)(.+)\(|\((.+)\))$/u,
  (whole, ...found) => found.slice(0, 6).find(Boolean) || whole).replace(/^["`]+|["`]+$/g, "").replace(/<br\s*\/?>/gi, "\n");

function buildMind(text, { x, y, z }) {
  const lines = linesOf(text).slice(1).filter(line => !/^\s*(:::|::icon)/.test(line));
  const outline = lines.map(line => `${line.match(/^\s*/)[0]}${nakedWords(line).replace(/\n/g, " ")}`).join("\n");
  const empty = createObject("mindmap", { x, y, z });
  return [{ ...empty, ...widgetChange(empty, mindFromOutline(outline)) }];
}

function buildSequence(text, { x, y, z }) {
  const people = new Map();
  const remember = (key, label = key) => {
    const known = people.get(key);
    people.set(key, { key, label: known && label === key ? known.label : nakedWords(label) });
    return key;
  };
  const steps = [];
  let title = "Последовательность";
  for (const line of linesOf(text).slice(1).map(entry => entry.trim())) {
    const person = line.match(/^(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i);
    const note = line.match(/^note\s+(?:over|left of|right of)\s+([^:]+):\s*(.+)$/i);
    const block = line.match(/^(?:loop|alt|else|opt|par|and)\s+(.+)$/i);
    const message = line.match(MESSAGE);
    if (person) {
      remember(person[1], person[2]);
    } else if (/^title:?\s/i.test(line)) {
      title = line.replace(/^title:?\s+/i, "");
    } else if (note) {
      steps.push({ note: nakedWords(note[2]), at: note[1].split(",").map(name => remember(name.trim())) });
    } else if (block) {
      steps.push({ block: block[1] });
    } else if (message) {
      const [, from, arrow, , to, words = ""] = message;
      steps.push({ from: remember(from.trim()), to: remember(to.trim()), isDashed: arrow.includes("--"), words: nakedWords(words) });
    }
  }
  if (!people.size) {
    throw new Error("В последовательности нет участников. Пример строки: «Игрок->>Сервер: войти»");
  }
  const names = [...people.values()];
  const wide = Math.max(150, ...names.map(({ label }) => Math.min(240, measureText(label, 18) + 40)));
  const words = Math.max(0, ...steps.map(step => Math.min(260, measureText(step.words || "", 15) + 30)));
  const stride = Math.max(wide + COLUMN_GAP, words + 30);
  const height = PADDING * 2 + HEAD_HEIGHT + MESSAGE_STEP * (steps.length + 1);
  const frame = createObject("frame", { x, y, z, text: title, width: PADDING * 2 + stride * (names.length - 1) + wide, height });
  const objects = [frame];
  const add = (type, fields) => objects.push(createObject(type, { frame: frame.id, z: z + objects.length, ...fields }));
  const middle = key => x + PADDING + wide / 2 + names.findIndex(person => person.key === key) * stride;
  const top = y + PADDING;
  names.forEach(({ key, label }) => {
    add("shape", { shape: "rounded", color: "blue", text: label, x: Math.round(middle(key) - wide / 2), y: top, width: wide,
      height: HEAD_HEIGHT });
    add("connector", { style: "straight", fromEnd: "none", toEnd: "none", stroke: "dash", color: "gray", lineWidth: 2,
      fromX: Math.round(middle(key)), fromY: top + HEAD_HEIGHT, toX: Math.round(middle(key)), toY: y + height - PADDING });
  });
  steps.forEach((step, index) => {
    const line = top + HEAD_HEIGHT + MESSAGE_STEP * (index + 1);
    if (step.note) {
      const spots = step.at.map(middle);
      const [left, right] = [Math.min(...spots) - wide / 2, Math.max(...spots) + wide / 2];
      add("shape", { shape: "note", color: "yellow", text: step.note, textSize: 14, x: Math.round(left), y: line - 24,
        width: Math.round(right - left),
        height: 48 });
    } else if (step.block) {
      add("text", { text: step.block, bold: true, textSize: 16, color: "violet", x: x + PADDING, y: line - 12, width: 300, height: 24 });
    } else {
      const isOwn = step.from === step.to;
      const [from, to] = [Math.round(middle(step.from)), Math.round(middle(step.to))];
      add("connector", { fromEnd: "none", toEnd: "arrow", ...(step.isDashed ? { stroke: "dash" } : {}), text: step.words, fromX: from,
        fromY: line,
        ...(isOwn ? { style: "elbow", toX: from, toY: line + 24, bends: [from + 50, line, from + 50, line + 24] }
          : { style: "straight", toX: to, toY: line }) });
    }
  });
  return objects;
}

// Text -> ready objects at x, y: a frame with a scheme, a mind map or a sequence.
export function fromMermaid(text, place) {
  const kind = kindOfMermaid(text);
  if (kind === "mind") {
    return { kind, objects: buildMind(text, place) };
  }
  if (kind === "sequence") {
    return { kind, objects: buildSequence(text, place) };
  }
  return { kind: "flow", ...buildDiagram({ text: bodyOf(text), ...place }) };
}

// ---------------------------------------------------------------- out

const quoted = text => `"${String(text || " ").replace(/"/g, "'").replace(/\n/g, "<br/>")}"`;
const FORM = { diamond: ["{", "}"], ellipse: ["([", "])"], pill: ["([", "])"], cylinder: ["[(", ")]"], rounded: ["(", ")"],
  hexagon: ["{{", "}}"] };
const wordsOf = object => object.text || object.code || object.path || object.url || object.name || "";

function mindOut(object) {
  const write = node => [`${"  ".repeat(node.depth + 1)}${node.depth ? `[${quoted(node.text)}]` : `root((${quoted(node.text)}))`}`,
    ...node.children.flatMap(write)];
  return ["mindmap", ...write(treeOf(object))].join("\n");
}

// Things joined by lines -> a flowchart; one mind map -> a mind map. Throws when there is nothing to write.
export function toMermaid(objects) {
  const [mind] = objects.filter(object => object.type === "mindmap");
  const lines = objects.filter(object => object.type === "connector" && object.fromId && object.toId);
  if (mind && !lines.length) {
    return mindOut(mind);
  }
  const byId = new Map(objects.map(object => [object.id, object]));
  const joined = new Set(lines.flatMap(line => [line.fromId, line.toId]).filter(id => byId.has(id)));
  if (!joined.size) {
    throw new Error("здесь нет объектов, соединённых линиями, и нет карты мыслей");
  }
  const names = new Map([...joined].map((id, index) => [id, `n${index + 1}`]));
  const nodes = [...joined].map(id => {
    const object = byId.get(id);
    const [open, close] = FORM[object.shape] || ["[", "]"];
    return `  ${names.get(id)}${open}${quoted(wordsOf(object))}${close}`;
  });
  const arrows = lines.filter(line => names.has(line.fromId) && names.has(line.toId)).map(line => {
    const isPlain = (line.toEnd ?? "arrow") === "none";
    const isBoth = (line.fromEnd ?? "none") !== "none" && !isPlain;
    const isDotted = ["dash", "dot"].includes(line.stroke) || line.dash;
    const arrow = isBoth ? "<-->" : isDotted ? (isPlain ? "-.-" : "-.->") : isPlain ? "---" : "-->";
    return `  ${names.get(line.fromId)} ${arrow}${line.text ? `|${quoted(line.text)}|` : ""} ${names.get(line.toId)}`;
  });
  const across = lines.filter(line => byId.has(line.fromId) && byId.has(line.toId)).reduce((sum, line) => {
    const [from, to] = [byId.get(line.fromId), byId.get(line.toId)];
    return sum + Math.abs(to.x - from.x) - Math.abs(to.y - from.y);
  }, 0);
  return [`flowchart ${across > 0 ? "LR" : "TD"}`, ...nodes, ...arrows].join("\n");
}
