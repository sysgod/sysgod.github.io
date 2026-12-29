// Files of OmniGraffle: a property list (XML or binary), packed by gzip, or a ZIP with "data.plist" inside.
import { shapeNamed } from "./shape_names.mjs";
import { FILE_LIMITS } from "./foreign_pages.mjs";
import { nodeOf, parseXml, wordsOf } from "./xml.mjs";
import { unpacked, unzip } from "./zip.mjs";

const decoder = new TextDecoder();

function valueOf(node, depth = 0) {
  if (depth > 60) {
    throw new Error("Файл устроен слишком сложно");
  }
  const inner = node.children.filter(child => child.name);
  switch (node.name) {
    case "dict": {
      const pairs = [];
      for (let i = 0; i + 1 < inner.length; i += 2) {
        pairs.push([wordsOf(inner[i]), valueOf(inner[i + 1], depth + 1)]);
      }
      return new Map(pairs);
    }
    case "array": return inner.map(child => valueOf(child, depth + 1));
    case "integer": case "real": return Number(wordsOf(node));
    case "true": return true;
    case "false": return false;
    default: return wordsOf(node);
  }
}

// The binary property list of Apple.
function readBinary(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 32;
  const [offsetSize, referenceSize] = [bytes[end + 6], bytes[end + 7]];
  const [count, top, table] = [8, 16, 24].map(at => Number(view.getBigUint64(end + at)));
  const numberAt = (at, size) => {
    let value = 0;
    for (let i = 0; i < size; i++) {
      value = value * 256 + bytes[at + i];
    }
    return value;
  };
  if (!(count > 0 && count < 2000000) || table + count * offsetSize > bytes.length) {
    throw new Error("Файл OmniGraffle повреждён");
  }
  let read = 0;
  const objectAt = (index, depth) => {
    read += 1;
    if (depth > 60 || read > 3000000 || index >= count) {
      throw new Error("Файл устроен слишком сложно");
    }
    const at = numberAt(table + index * offsetSize, offsetSize);
    const [kind, low] = [bytes[at] >> 4, bytes[at] & 15];
    if (kind === 0) {
      return low === 9;
    }
    if (kind === 1) {
      return numberAt(at + 1, 2 ** low);
    }
    if (kind === 2) {
      return low === 2 ? view.getFloat32(at + 1) : view.getFloat64(at + 1);
    }
    if (kind === 3) {
      return view.getFloat64(at + 1);
    }
    const isLong = low === 15;
    const lengthSize = isLong ? 2 ** (bytes[at + 1] & 15) : 0;
    const size = isLong ? numberAt(at + 2, lengthSize) : low;
    const start = at + 1 + (isLong ? 1 + lengthSize : 0);
    if (size > bytes.length) {
      throw new Error("Файл OmniGraffle повреждён");
    }
    if (kind === 5) {
      return decoder.decode(bytes.subarray(start, start + size));
    }
    if (kind === 6) {
      return Array.from({ length: size }, (_, place) => String.fromCharCode(view.getUint16(start + place * 2))).join("");
    }
    const child = place => objectAt(numberAt(start + place * referenceSize, referenceSize), depth + 1);
    if (kind === 10) {
      return Array.from({ length: size }, (_, place) => child(place));
    }
    if (kind === 13) {
      return new Map(Array.from({ length: size }, (_, place) => [child(place), child(size + place)]));
    }
    return "";
  };
  return objectAt(top, 0);
}

async function listOf(given) {
  let bytes = given instanceof Uint8Array ? given : new Uint8Array(given);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const files = unzip(bytes);
    const name = [...files.keys()].find(entry => /(?:^|\/)data\.plist$/.test(entry));
    if (!name) {
      throw new Error("В файле OmniGraffle нет data.plist");
    }
    bytes = await files.get(name).bytes();
  }
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    bytes = await unpacked(bytes, "gzip", FILE_LIMITS.letters);
  }
  if (decoder.decode(bytes.subarray(0, 8)).startsWith("bplist")) {
    return readBinary(bytes);
  }
  const dict = nodeOf(parseXml(decoder.decode(bytes)), "plist", "dict");
  if (!dict) {
    throw new Error("Это не файл OmniGraffle");
  }
  return valueOf(dict);
}

const numbersOf = text => (String(text ?? "").match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
const dig = (map, ...path) => path.reduce((at, name) => (at instanceof Map ? at.get(name) : undefined), map);

function colorOf(style) {
  const color = dig(style, "Color");
  if (!(color instanceof Map)) {
    return undefined;
  }
  const part = name => Math.round(Math.max(0, Math.min(1, Number(color.get(name)) || 0)) * 255).toString(16).padStart(2, "0");
  if (color.has("w")) {
    return `#${part("w").repeat(3)}`;
  }
  return color.has("r") ? `#${part("r")}${part("g")}${part("b")}` : undefined;
}

// Words of RTF: signs and marks go away, letters in \u and \'xx are read.
export function rtfWords(text) {
  if (!String(text).startsWith("{\\rtf")) {
    return String(text ?? "");
  }
  const page = new TextDecoder(/\\ansicpg1251/.test(text) ? "windows-1251" : "windows-1252");
  return String(text).replace(/\{\\(?:fonttbl|colortbl|stylesheet|\*)(?:[^{}]|\{[^{}]*\})*\}/g, "").replace(/\\u(-?\d+) ?\??/g, (_, code) =>
    String.fromCharCode((Number(code) + 65536) % 65536)).replace(/(?:\\'[0-9a-f]{2})+/gi,
      found => page.decode(Uint8Array.from(found.match(/[0-9a-f]{2}/gi)
    .map(pair => parseInt(pair, 16))))).replace(/\\(?:par|line)\b ?|\\\n/g, "\n").replace(/\\[a-z]+-?\d* ?/gi, "").replace(/\\([{}\\])/g,
      "$1").replace(/(?<!\\)[{}]/g, "")
    .trim();
}

const ENDS = { FilledArrow: "triangle", StickArrow: "arrow", Arrow: "arrow", SharpArrow: "arrow", FilledBall: "circle",
  Ball: "circle_open", FilledDiamond: "diamond",
  Diamond: "diamond_open", CrowBall: "crow_zero", CrowBar: "crow_one", Crow: "crow", Bar: "bar", DoubleBar: "one_only", BarBall: "one_zero",
  UMLInheritance: "triangle_open", NegativeControlled: "circle_open", 0: "none", "": "none" };
const SHAPES = { AndGate: "el_and", OrGate: "el_or", Bezier: "", Cloud: "cloud", Cylinder: "cylinder", NoteShape: "note",
  ParallelLines: "rectangle", RoundRect: "rounded",
  Diamond: "diamond", Circle: "ellipse", Rectangle: "rectangle", Hexagon: "hexagon", Octagon: "octagon", Cross: "cross", Star: "star",
    VerticalTriangle: "triangle",
  AdjustableArrow: "arrow", AdjustableDoubleArrow: "arrow_both", Trapazoid: "trapezoid", Parallelogram: "parallelogram",
    FlattenedRectangle: "pill" };

export async function readGraffle(bytes) {
  const file = await listOf(bytes);
  const sheets = Array.isArray(file.get("Sheets")) ? file.get("Sheets") : [file];
  return sheets.slice(0, FILE_LIMITS.pages + 1).map((sheet, index) => {
    const page = { title: String(sheet.get("SheetTitle") || `Лист ${index + 1}`), nodes: [], edges: [] };
    const visit = (list, depth) => {
      for (const graphic of (Array.isArray(list) ? list : []).filter(entry => entry instanceof Map)) {
        if (page.nodes.length + page.edges.length > FILE_LIMITS.things * 2 || depth > 20) {
          return;
        }
        const kind = graphic.get("Class");
        const id = String(graphic.get("ID") ?? `${page.nodes.length}x${page.edges.length}`);
        const style = graphic.get("Style");
        if (kind === "LineGraphic") {
          const pattern = Number(dig(style, "stroke", "Pattern")) || 0;
          page.edges.push({ key: id, from: String(dig(graphic, "Tail", "ID") ?? ""), to: String(dig(graphic, "Head", "ID") ?? ""),
            points: (graphic.get("Points") || []).map(point => numbersOf(point).slice(0, 2)), hasBends: false, style: dig(style, "stroke",
              "LineType") === 1 ? "curve"
              : dig(style, "stroke", "LineType") === 2 ? "elbow" : "straight", stroke: pattern ? "dash" : undefined,
                color: colorOf(dig(style, "stroke")),
            lineWidth: Math.max(1, Math.min(20, Math.round(Number(dig(style, "stroke", "Width")) || 2))), text: "",
            fromEnd: ENDS[dig(style, "stroke", "TailArrow") ?? ""] || "arrow", toEnd: ENDS[dig(style, "stroke", "HeadArrow") ?? ""]
              || "arrow" });
          continue;
        }
        if (Array.isArray(graphic.get("Graphics"))) {
          visit(graphic.get("Graphics"), depth + 1);
          if (kind !== "TableGroup" && kind !== "Subgraph") {
            continue;
          }
        }
        const [x, y, width, height] = numbersOf(graphic.get("Bounds"));
        const text = rtfWords(dig(graphic, "Text", "Text") ?? "");
        const line = dig(graphic, "Line", "ID");
        if (line !== undefined) {
          page.labels = [...(page.labels || []), [String(line), text]];
          continue;
        }
        if (Number.isFinite(height) && !Array.isArray(graphic.get("Graphics"))) {
          const name = String(graphic.get("Shape") || "Rectangle");
          const isBare = dig(style, "fill", "Draws") === "NO" && dig(style, "stroke", "Draws") === "NO";
          page.nodes.push({ key: id, x, y, width, height, text, angle: Number(graphic.get("Rotation")) || 0, isText: isBare && !!text,
            shape: SHAPES[name] || shapeNamed(name),
            color: dig(style, "fill", "Draws") === "NO" ? undefined : colorOf(dig(style, "fill")),
              strokeColor: colorOf(dig(style, "stroke")) });
        }
      }
    };
    // The list of OmniGraffle begins with what lies on top.
    visit([...(sheet.get("GraphicsList") || [])].reverse(), 0);
    const known = new Set(page.nodes.map(node => node.key));
    const words = new Map(page.labels || []);
    page.edges.forEach(edge => {
      edge.from = known.has(edge.from) ? edge.from : "";
      edge.to = known.has(edge.to) ? edge.to : "";
      edge.text = words.get(edge.key) || "";
    });
    return page;
  });
}
