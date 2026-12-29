// A picture of lines (SVG) of a person becomes the outline of an ordinary shape: it takes a colour, words and lines like any other.
// Only steps of a path are taken out of the file. Scripts, pictures, styles, links and letters of the file are never read.
import { boxOfPath, joined, turned } from "./path_box.mjs";
import { ellipse } from "./shapes.mjs";
import { parseXml } from "./xml.mjs";

export const OUTLINE_LIMITS = { bytes: 512 * 1024, letters: 20000, parts: 400, depth: 24 };
const PLAIN = /^[MLCZ\d .-]*$/;
const SAME = [1, 0, 0, 1, 0, 0];

export function outline(value) {
  if (typeof value !== "string" || value.length > OUTLINE_LIMITS.letters || !PLAIN.test(value)) {
    throw new Error("нужен контур из шагов M, L, C и Z");
  }
  return value;
}

const number = (value, usual = 0) => (Number.isFinite(parseFloat(value)) ? parseFloat(value) : usual);
const numbersIn = text => (String(text || "").match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number);

function matrixOf(text) {
  let matrix = SAME;
  for (const [, name, inner] of String(text || "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const given = numbersIn(inner);
    const angle = (given[0] || 0) * Math.PI / 180;
    const [cosine, sine] = [Math.cos(angle), Math.sin(angle)];
    const [middleX = 0, middleY = 0] = given.slice(1);
    const step = { translate: [1, 0, 0, 1, given[0] || 0, given[1] || 0], scale: [given[0] ?? 1, 0, 0, given[1] ?? given[0] ?? 1, 0, 0],
      rotate: [cosine, sine, -sine, cosine, middleX - cosine * middleX + sine * middleY, middleY - sine * middleX - cosine * middleY],
      matrix: given.length === 6 ? given : SAME, skewX: [1, 0, Math.tan(angle), 1, 0, 0], skewY: [1, Math.tan(angle), 0, 1, 0, 0] }[name]
        || SAME;
    matrix = joined(matrix, step);
  }
  return matrix;
}

function pathOf({ name, attributes: given }) {
  const at = (field, usual) => number(given[field], usual);
  if (name === "path") {
    return given.d || "";
  }
  if (name === "rect") {
    const [x, y, width, height] = [at("x"), at("y"), at("width"), at("height")];
    const radius = Math.min(at("rx", at("ry")), width / 2, height / 2);
    return radius > 0 ? `M${x + radius} ${y}H${x + width - radius}Q${x + width} ${y} ${x + width} ${y + radius}V${y + height - radius}Q`
        + `${x + width} ${
      y + height} ${x + width - radius} ${y + height}H${x + radius}Q${x} ${y + height} ${x} ${y + height - radius}V${y + radius}Q${
      x} ${y} ${
      x + radius} ${y}z` : `M${x} ${y}h${width}v${height}h${-width}z`;
  }
  if (name === "circle" || name === "ellipse") {
    const [across, down] = name === "circle" ? [at("r"), at("r")] : [at("rx"), at("ry")];
    return ellipse(at("cx") - across, at("cy") - down, across * 2, down * 2);
  }
  if (name === "line") {
    return `M${at("x1")} ${at("y1")}L${at("x2")} ${at("y2")}`;
  }
  const points = numbersIn(given.points);
  const steps = points.slice(0, points.length - points.length % 2).map((value, index) => (index % 2 ? `${value}`
    : `${index ? "L" : "M"}${value} `)).join("");
  return name === "polygon" && steps ? `${steps}z` : steps;
}

const DRAWN = ["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"];
const HOLDERS = ["svg", "g", "a", "symbol", "switch"];

// Text of a file -> { outline, outlineLines, outlineMarks, width, height } in a box of 100 by 100; width and height tell its proportions.
export function shapeFromSvg(text) {
  if (String(text).length > OUTLINE_LIMITS.bytes) {
    throw new Error("Файл SVG больше 512 КБ");
  }
  const root = parseXml(String(text));
  const found = [];
  const visit = (node, matrix, look, depth) => {
    if (depth > OUTLINE_LIMITS.depth || typeof node === "string" || found.length >= OUTLINE_LIMITS.parts) {
      return;
    }
    const given = node.attributes || {};
    const style = Object.fromEntries(String(given.style || "").split(";").map(pair => pair.split(":").map(part => part.trim())));
    const next = { fill: style.fill || given.fill || look.fill, stroke: style.stroke || given.stroke || look.stroke };
    const own = joined(matrix, matrixOf(given.transform));
    if (DRAWN.includes(node.name)) {
      const path = turned(pathOf(node), own);
      const isLine = next.fill === "none" || node.name === "line";
      if (path && !(isLine && (!next.stroke || next.stroke === "none")) && given.display !== "none") {
        found.push({ path, isLine });
      }
    } else if (HOLDERS.includes(node.name) || !node.name) {
      (node.children || []).forEach(child => visit(child, own, next, depth + 1));
    }
  };
  visit(root, SAME, { fill: "", stroke: "" }, 0);
  return shapeFromPaths(found);
}

export function shapeFromPaths(found) {
  const boxes = found.map(entry => ({ ...entry, box: boxOfPath(entry.path) })).filter(entry => entry.box);
  if (!boxes.length) {
    throw new Error("В файле нет ни одного контура: нужен рисунок линиями, а не картинка");
  }
  const left = Math.min(...boxes.map(({ box }) => box.x));
  const top = Math.min(...boxes.map(({ box }) => box.y));
  const width = Math.max(...boxes.map(({ box }) => box.x + box.width)) - left || 1;
  const height = Math.max(...boxes.map(({ box }) => box.y + box.height)) - top || 1;
  const filled = boxes.filter(entry => !entry.isLine);
  const body = filled.reduce((most, entry) => (!most || entry.box.width * entry.box.height > most.box.width * most.box.height ? entry
    : most), null);
  const into = list => list.map(({ path }) => turned(path, [100 / width, 0, 0, 100 / height, -left * 100 / width, -top * 100 / height]))
    .join("");
  const kept = { outline: into(body ? [body] : []), outlineMarks: into(filled.filter(entry => entry !== body)),
    outlineLines: into(boxes.filter(entry => entry.isLine)) };
  const long = Object.values(kept).some(path => path.length > OUTLINE_LIMITS.letters);
  if (long) {
    throw new Error("Рисунок слишком подробный: упростите контур");
  }
  const scale = 160 / Math.max(width, height);
  return { ...Object.fromEntries(Object.entries(kept).filter(([, path]) => path)), width: Math.max(16, Math.round(width * scale)),
    height: Math.max(16, Math.round(height * scale)) };
}

const show = value => String(Math.round(value * 100) / 100);

export function svgFromShape({ outline: body = "", outlineLines = "", outlineMarks = "", width = 100, height = 100 }) {
  const path = (steps, look) => (steps ? `<path d="${turned(steps, [width / 100, 0, 0, height / 100, 0, 0])}" ${look}/>` : "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${show(width)}" height="${show(height)}" viewBox="0 0 ${show(width)} `
    + `${show(height)}">`
    + path(body, "fill=\"#ffffff\" stroke=\"#1f2329\" stroke-width=\"2\"") + path(outlineMarks, "fill=\"#1f2329\"")
    + path(outlineLines, "fill=\"none\" stroke=\"#1f2329\" stroke-width=\"2\"") + "</svg>";
}

export const ownForm = (x, y, width, height, object = {}) => {
  const put = path => (path ? turned(path, [width / 100, 0, 0, height / 100, x, y]) : undefined);
  return { path: put(object.outline) || "", extra: put(object.outlineLines), marks: put(object.outlineMarks), inner: [0, 0, 1, 1],
    below: !object.outline };
};
