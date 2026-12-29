// Files of draw.io (diagrams.net) in and out, and its libraries of shapes. Pages may be packed (deflate + base64) or plain XML.
import { shapeNamed } from "./shape_names.mjs";
import { plainColor } from "./graph_model.mjs";
import { FILE_LIMITS, formOf, keptOf, pagesOf, pointsOfLine, readKept, seenLook } from "./foreign_pages.mjs";
import { stepsOf, turned } from "./path_box.mjs";
import { shapeFromPaths, shapeFromSvg, svgFromShape } from "./svg_shape.mjs";
import { allNodes, escapeText, nodeOf, parseXml, wordsOf } from "./xml.mjs";
import { packed, unpacked } from "./zip.mjs";

const bytesOf = text => Uint8Array.from(atob(text.replace(/\s/g, "")), letter => letter.charCodeAt(0));

async function opened(text) {
  const body = text.trim();
  if (!body || body.startsWith("<")) {
    return body;
  }
  const plain = new TextDecoder().decode(await unpacked(bytesOf(body), "deflate-raw", FILE_LIMITS.letters));
  return plain.trim().startsWith("<") ? plain : decodeURIComponent(plain);
}

// A label of draw.io may be HTML: only its words are taken.
export function htmlWords(html) {
  return String(html ?? "").replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, "").replace(/\r?\n/g, " ").replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n• ").replace(/<(?:div|p|h[1-6]|tr|hr)\b[^>]*>/gi, "\n").replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#(\d+);/g, (_, code) =>
      (Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : "")).replace(/&amp;/g, "&").replace(/[ \t]+\n/g, "\n")
        .replace(/\n{2,}/g, "\n").trim();
}

const styleOf = text => Object.fromEntries(String(text || "").split(";").filter(Boolean).map(part => {
  const at = part.indexOf("=");
  return at < 0 ? [part.trim(), "1"] : [part.slice(0, at).trim(), part.slice(at + 1).trim()];
}));

// ---------------------------------------------------------------- names

const OURS = { rectangle: "", rounded: "rounded=1;", ellipse: "ellipse;", diamond: "rhombus;", triangle: "triangle;direction=north;",
  cylinder: "shape=cylinder3;boundedLbl=1;size=12;", cloud: "ellipse;shape=cloud;", pill: "rounded=1;arcSize=50;",
    hexagon: "shape=hexagon;perimeter=hexagonPerimeter2;",
  parallelogram: "shape=parallelogram;perimeter=parallelogramPerimeter;", trapezoid: "shape=trapezoid;perimeter=trapezoidPerimeter;",
    document:
    "shape=document;", chevron: "shape=step;perimeter=stepPerimeter;", note: "shape=note;size=16;",
      actor: "shape=umlActor;verticalLabelPosition=bottom;"
    + "verticalAlign=top;", package: "shape=folder;tabWidth=40;tabHeight=14;", component: "shape=component;", subprocess: "shape=process;",
  manual_input: "shape=manualInput;", delay: "shape=delay;", display: "shape=display;", storage: "shape=internalStorage;",
    stored_data: "shape=dataStorage;",
  offpage: "shape=offPageConnector;", punch_card: "shape=card;", loop_limit: "shape=loopLimit;", cross: "shape=cross;",
    uml_node: "shape=cube;",
  container: "swimlane;startSize=24;", or_junction: "shape=orEllipse;", sum_junction: "shape=sumEllipse;",
    documents: "shape=mxgraph.flowchart.multi-document;" };
const CLOUDS = [["mxgraph.aws4.", "aws"], ["mxgraph.aws3.", "aws"], ["mxgraph.azure.", "azure"], ["mxgraph.gcp2.", "gcp"],
  ["mxgraph.gcp.", "gcp"],
  ["mxgraph.kubernetes.", "k8s"], ["mxgraph.cisco19.", "net"], ["mxgraph.cisco.", "net"], ["mxgraph.salesforce.", "crm"],
    ["mxgraph.bpmn.", "bpmn"]];

function shapeOfStyle(style) {
  const { shape = "" } = style;
  const inner = style.resIcon || style.prIcon || style.grIcon || shape;
  for (const [prefix, kit] of CLOUDS) {
    if (inner.startsWith(prefix)) {
      return shapeNamed(inner.slice(prefix.length).split(".").pop(), kit) || bpmnShape(style) || "";
    }
  }
  const image = String(style.image || "");
  const azure = image.match(/img\/lib\/(azure2?|mscae|aws4|gcp2?|kubernetes)\/(?:.*\/)?([\w-]+)\.svg/);
  if (azure) {
    return shapeNamed(azure[2], { aws4: "aws", gcp: "gcp", gcp2: "gcp", kubernetes: "k8s" }[azure[1]] || "azure");
  }
  if (style.swimlane) {
    return "container";
  }
  if (shape === "cloud" || style.cloud) {
    return "cloud";
  }
  return shape ? shapeNamed(shape.split(".").pop()) : style.ellipse ? "ellipse" : style.rhombus ? "diamond" : style.triangle ? "triangle"
    : style.hexagon ? "hexagon" : style.rounded === "1" ? (Number(style.arcSize) >= 40 ? "pill" : "rounded") : "rectangle";
}

const bpmnShape = ({ shape = "", outline = "", symbol = "", gwType = "", taskMarker = "" }) => (/gateway/.test(shape)
  ? { parallel: "gateway_all",
  inclusive: "gateway_any" }[gwType] || "gateway_one" : /event/.test(shape) ? { message: "event_message", timer: "event_timer" }[symbol]
  || { end: "event_end", throwing: "event_middle", catching: "event_middle" }[outline] || "event_start" : /task/.test(shape)
  ? { user: "task_user", service: "task_service" }[taskMarker] || "bpmn_task" : "");

const ENDS = { none: "none", classic: "arrow", open: "arrow", openThin: "arrow", classicThin: "arrow", block: "triangle",
  blockThin: "triangle",
  oval: "circle", diamond: "diamond", diamondThin: "diamond", ERmany: "crow", ERoneToMany: "crow_one", ERzeroToMany: "crow_zero",
    ERmandOne: "one_only",
  ERone: "bar", ERzeroToOne: "one_zero", dash: "bar", cross: "bar" };
const HOLLOW = { triangle: "triangle_open", diamond: "diamond_open", circle: "circle_open" };
const END_NAMES = { none: "none", arrow: "open", triangle: "block", triangle_open: "block", diamond: "diamondThin",
  diamond_open: "diamondThin", circle: "oval",
  circle_open: "oval", bar: "ERone", crow: "ERmany", crow_one: "ERoneToMany", crow_zero: "ERzeroToMany", one_only: "ERmandOne",
    one_zero: "ERzeroToOne" };
const endOf = (name, isFull) => (isFull === "0" && HOLLOW[ENDS[name]]) || ENDS[name] || "arrow";

// ---------------------------------------------------------------- in

const numberOf = (value, usual = 0) => (Number.isFinite(parseFloat(value)) ? parseFloat(value) : usual);
const sideOf = (x, y) => (x === undefined || y === undefined ? undefined : Number(x) <= 0.05 ? "left" : Number(x) >= 0.95 ? "right"
  : Number(y) <= 0.05 ? "top"
  : Number(y) >= 0.95 ? "bottom" : undefined);

// A stencil of draw.io: the steps of its path, in the box it names.
async function stencilPaths(style) {
  const [, packedBody] = String(style.shape || "").match(/^stencil\(([\s\S]+)\)$/) || [];
  if (!packedBody) {
    return null;
  }
  return pathsOfStencil(parseXml(await opened(packedBody)));
}

function pathsOfStencil(root) {
  const found = [];
  for (const part of [...allNodes(root, "background"), ...allNodes(root, "foreground")]) {
    let path = "";
    for (const node of part.children.filter(child => child.name)) {
      const { attributes: at } = node;
      const [x, y, width, height] = ["x", "y", "w", "h"].map(name => numberOf(at[name]));
      if (node.name === "path") {
        path = node.children.filter(child => child.name).map(({ name, attributes: step }) =>
          ({ move: `M${step.x} ${step.y}`, line: `L${step.x} ${step.y}`,
          curve: `C${step.x1} ${step.y1} ${step.x2} ${step.y2} ${step.x3} ${step.y3}`,
            quad: `Q${step.x1} ${step.y1} ${step.x2} ${step.y2}`, close: "Z",
          arc: `A${step.rx} ${step.ry} ${step["x-axis-rotation"] || 0} ${step["large-arc-flag"] || 0} ${step["sweep-flag"] || 0} `
            + `${step.x} ${step.y}` })[name] || "").join("");
      } else if (node.name === "rect" || node.name === "roundrect") {
        path = `M${x} ${y}h${width}v${height}h${-width}z`;
      } else if (node.name === "ellipse") {
        path = `M${x} ${y + height / 2}a${width / 2} ${height / 2} 0 1 0 ${width} 0a${width / 2} ${height / 2} 0 1 0 ${-width} 0z`;
      } else if (/^(?:fillstroke|fill|stroke)$/.test(node.name) && path) {
        found.push({ path, isLine: node.name === "stroke" });
        path = "";
      }
    }
  }
  return found.length ? found : null;
}

async function pageOfModel(model, title) {
  const root = nodeOf(model, "root") || model;
  const cells = root.children.filter(child => ["mxCell", "object", "UserObject"].includes(child.name)).map(node => {
    const cell = node.name === "mxCell" ? node : { ...nodeOf(node, "mxCell"), attributes: { ...nodeOf(node, "mxCell")?.attributes,
      id: node.attributes.id,
      value: node.attributes.label } };
    return { ...cell, outer: node.name === "mxCell" ? {} : node.attributes };
  }).filter(cell => cell.attributes?.id !== undefined);
  const byId = new Map(cells.map(cell => [cell.attributes.id, cell]));
  const geometry = cell => nodeOf(cell, "mxGeometry");
  const placeOf = (cell, depth = 0) => {
    const box = geometry(cell)?.attributes || {};
    const parent = byId.get(cell.attributes.parent);
    const [left, top] = parent?.attributes.vertex === "1" && depth < 30 ? placeOf(parent, depth + 1) : [0, 0];
    return [left + numberOf(box.x), top + numberOf(box.y)];
  };
  const page = { title, nodes: [], edges: [] };
  const labels = new Map();
  for (const cell of cells) {
    const { attributes: at, outer } = cell;
    const style = styleOf(at.style);
    const kept = readKept(outer.studio);
    const words = style.html === "1" ? htmlWords(at.value) : String(at.value || "");
    const parent = byId.get(at.parent);
    if (at.vertex === "1" && parent?.attributes.edge === "1") {
      labels.set(at.parent, [...(labels.get(at.parent) || []), words].filter(Boolean));
      continue;
    }
    const color = plainColor(style.fillColor === "default" ? "" : style.fillColor);
    const strokeColor = plainColor(style.strokeColor === "default" ? "" : style.strokeColor);
    const look = { text: words, textColor: plainColor(style.fontColor) || undefined, strokeColor: strokeColor || undefined, kept,
      lineWidth: style.strokeWidth ? Math.max(1, Math.min(20, Math.round(numberOf(style.strokeWidth, 1)))) : undefined,
      stroke: style.dashed === "1" ? (/^1 /.test(style.dashPattern || "") ? "dot" : "dash") : undefined,
      textSize: style.fontSize ? Math.max(8, Math.min(200, Math.round(numberOf(style.fontSize, 12)))) : undefined };
    if (at.vertex === "1") {
      const box = geometry(cell)?.attributes || {};
      const [x, y] = placeOf(cell);
      const image = String(style.image || "").replace(/^data:image\/(\w+(?:\+xml)?),/, "data:image/$1;base64,");
      const isGroup = style.group && !words && !kept;
      if (isGroup) {
        continue;
      }
      const shape = shapeOfStyle(style);
      const parentIsThing = parent?.attributes.vertex === "1" && !styleOf(parent.attributes.style).group;
      const isParentHolder = parentIsThing && (styleOf(parent.attributes.style).swimlane || readKept(parent.outer.studio));
      const paths = shape || kept ? null : await stencilPaths(style).catch(() => null);
      page.nodes.push({ key: at.id, x, y, width: numberOf(box.width, 120), height: numberOf(box.height, 60),
        angle: numberOf(style.rotation), ...look,
        shape, isOtherShape: kept?.type === "shape" && isOtherShape(kept.shape, style, shape), color: style.fillColor === "none"
          ? undefined : color || undefined, paths,
        isText: !!style.text && !color, isHolder: !!style.swimlane, picture: image.startsWith("data:image/") ? image : "",
          bold: (numberOf(style.fontStyle) & 1) === 1
          || undefined, align: ["left", "right"].includes(style.align) ? style.align : undefined, parent: isParentHolder ? at.parent
            : "" });
    } else if (at.edge === "1") {
      const box = geometry(cell);
      const [left, top] = parent?.attributes.vertex === "1" ? placeOf(parent) : [0, 0];
      const points = (box?.children || []).filter(child => child.name === "mxPoint");
      const pointOf = role => points.filter(point => point.attributes.as === role).map(point => [numberOf(point.attributes.x) + left,
        numberOf(point.attributes.y) + top])[0];
      const between = (nodeOf(box, "Array")?.children || []).filter(child => child.name === "mxPoint")
        .map(point => [numberOf(point.attributes.x) + left,
        numberOf(point.attributes.y) + top]);
      const [from, to] = [at.source, at.target].map(id => (byId.get(id)?.attributes.vertex === "1" ? id : ""));
      page.edges.push({ key: at.id, ...look, color: strokeColor || undefined, from, to, points: [...(from ? [] : [pointOf("sourcePoint")]),
        ...between,
        ...(to ? [] : [pointOf("targetPoint")])].filter(Boolean), hasBends: between.length > 0, style: style.curved === "1" ? "curve"
        : /orthogonal|elbow|entityRelation/i.test(style.edgeStyle || "") ? "elbow" : "straight", fromEnd: endOf(style.startArrow || "none",
          style.startFill),
        toEnd: endOf(style.endArrow || "classic", style.endFill), fromSide: sideOf(style.exitX, style.exitY), toSide: sideOf(style.entryX,
          style.entryY) });
    }
  }
  const known = new Set(page.nodes.map(node => node.key));
  page.nodes.forEach(node => {
    node.parent = known.has(node.parent) ? node.parent : "";
  });
  page.edges.forEach(edge => {
    edge.from = known.has(edge.from) ? edge.from : "";
    edge.to = known.has(edge.to) ? edge.to : "";
    edge.text = edge.text || (labels.get(edge.key) || []).join(" ");
  });
  page.nodes.sort((first, second) => (first.isHolder ? 0 : 1) - (second.isHolder ? 0 : 1));
  return page;
}

// In our own file a changed style means that somebody has chosen another shape over there.
const isOtherShape = (ownShape, style, shape) => (Object.hasOwn(OURS, ownShape) ? shape !== shapeOfStyle(styleOf(OURS[ownShape]))
  : !String(style.shape || "").startsWith("stencil("));

export const isDrawio = text => /<mxfile\b|<mxGraphModel\b/.test(String(text).slice(0, 4000));

export async function readDrawio(text) {
  if (String(text).length > FILE_LIMITS.letters) {
    throw new Error("Файл draw.io слишком большой");
  }
  const root = parseXml(String(text));
  const file = nodeOf(root, "mxfile");
  const diagrams = file ? file.children.filter(child => child.name === "diagram") : [];
  if (!file) {
    const model = nodeOf(root, "mxGraphModel");
    if (!model) {
      throw new Error("Это не файл draw.io");
    }
    return [await pageOfModel(model, "Схема")];
  }
  const pages = [];
  for (const [index, diagram] of diagrams.slice(0, FILE_LIMITS.pages + 1).entries()) {
    const title = diagram.attributes.name || `Страница ${index + 1}`;
    const inner = nodeOf(diagram, "mxGraphModel") || nodeOf(parseXml(await opened(wordsOf(diagram))), "mxGraphModel");
    pages.push(inner ? await pageOfModel(inner, title) : { title, nodes: [], edges: [] });
  }
  return pages;
}

// ---------------------------------------------------------------- out

const attribute = text => escapeText(text).replace(/\n/g, "&#10;");
const show = value => String(Math.round(value * 100) / 100);

// Any of our outlines as a stencil of draw.io.
function stencilOf(object) {
  const form = formOf(object);
  const steps = path => stepsOf(path).map(([letter, ...numbers]) => (letter === "Z" ? "<close/>" : letter === "C"
    ? `<curve ${numbers.map((value, index) => `${index % 2 ? "y" : "x"}${Math.floor(index / 2) + 1}="${show(value)}"`).join(" ")}/>`
    : `<${letter === "M" ? "move" : "line"} x="${show(numbers[0])}" y="${show(numbers[1])}"/>`)).join("");
  const part = (path, end) => (path ? `<path>${steps(path)}</path><${end}/>` : "");
  return `<shape w="${show(object.width)}" h="${show(object.height)}" aspect="variable" strokewidth="inherit"><foreground>`
      + `${part(form.path, "fillstroke")}${
    part(form.extra, "stroke")}${part(form.marks, "fillstroke")}</foreground></shape>`;
}

function base64Of(given) {
  const bytes = typeof given === "string" ? new TextEncoder().encode(given) : given;
  let letters = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    letters += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(letters);
}

async function styleFor(object, pictures, packer) {
  const look = seenLook(object);
  const common = `whiteSpace=wrap;html=0;${look.color ? `fillColor=${look.color};` : "fillColor=none;"}`
    + `${look.strokeColor ? `strokeColor=${look.strokeColor};`
    : "strokeColor=none;"}${look.textColor ? `fontColor=${look.textColor};` : ""}${object.lineWidth ? `strokeWidth=${
    object.lineWidth};` : ""}${
    object.stroke === "dash" || object.stroke === "dot" ? `dashed=1;${object.stroke === "dot" ? "dashPattern=1 3;" : ""}` : ""}${
    object.angle ? `rotation=${object.angle};` : ""}${object.textSize ? `fontSize=${object.textSize};` : "fontSize=16;"}${
    object.bold ? "fontStyle=1;" : ""}`;
  if (object.type === "text") {
    return `text;align=${object.align || "left"};verticalAlign=top;${common}`;
  }
  if (["frame", "diagram", "lanes", "pool"].includes(object.type)) {
    return `swimlane;startSize=30;container=1;collapsible=0;${common}`;
  }
  if (object.type === "picture" && pictures.get(object.id)) {
    return `shape=image;imageAspect=0;aspect=fixed;image=${pictures.get(object.id).replace(";base64,", ",")};${common}`;
  }
  if (object.type !== "shape") {
    return common;
  }
  return (OURS[object.shape] ?? `shape=stencil(${await packer(stencilOf(object))});`) + common;
}

async function modelOf(objects, all, pictures, packer) {
  const present = new Map(objects.map(object => [object.id, object]));
  const isHolder = id => ["frame", "diagram", "lanes", "pool"].includes(present.get(id)?.type);
  const cells = [];
  for (const object of objects) {
    const look = seenLook(object);
    const kept = keptOf(object);
    const parent = isHolder(object.frame) ? object.frame : "1";
    if (object.type === "connector") {
      const points = pointsOfLine(object, all);
      const [from, to] = [present.has(object.fromId), present.has(object.toId)];
      const place = ([x, y], role) => `<mxPoint x="${show(x)}" y="${show(y)}"${role ? ` as="${role}"` : ""}/>`;
      const bends = (object.bends || []).flatMap((value, index, list) => (index % 2 ? [[list[index - 1], value]] : []));
      const side = { left: [0, 0.5], right: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1] };
      const sides = [["exit", object.fromSide], ["entry", object.toSide]].filter(([, name]) => side[name])
          .map(([word, name]) => `${word}X=${side[name][0]};${
        word}Y=${side[name][1]};`).join("");
      const style = `${{ elbow: "edgeStyle=orthogonalEdgeStyle;", curve: "curved=1;" }[object.style || "elbow"] || ""}html=0;strokeColor=`
          + `${look.strokeColor};strokeWidth=${
        object.lineWidth || 2};${sides}startArrow=${END_NAMES[object.fromEnd || "none"]};startFill=${
        /open/.test(object.fromEnd || "") ? 0 : 1};endArrow=${
        END_NAMES[object.toEnd || "arrow"]};endFill=${/open/.test(object.toEnd || "") ? 0 : 1};${
        object.stroke === "dash" || object.stroke === "dot" ? "dashed=1;" : ""}`;
      cells.push(`<object id="${object.id}" label="${attribute(look.text)}" studio="${attribute(kept)}"><mxCell style="`
          + `${attribute(style)}" edge="1" parent="1"${
        from ? ` source="${object.fromId}"` : ""}${to ? ` target="${object.toId}"` : ""}><mxGeometry relative="1" as="geometry">${
        from || !points.length ? ""
        : place(points[0], "sourcePoint")}${to || !points.length ? "" : place(points[points.length - 1], "targetPoint")}${bends.length
        ? `<Array as="points">${bends.map(point => place(point)).join("")}</Array>` : ""}</mxGeometry></mxCell></object>`);
      continue;
    }
    if (!Number.isFinite(object.x)) {
      continue;
    }
    const holder = parent === "1" ? { x: 0, y: 0 } : present.get(parent);
    cells.push(`<object id="${object.id}" label="${attribute(look.text)}" studio="${attribute(kept)}"><mxCell style="`
      + `${attribute(await styleFor(object, pictures, packer))}" `
      + `vertex="1" parent="${parent}"><mxGeometry x="${show(object.x - holder.x)}" y="${show(object.y - holder.y)}" width="`
          + `${show(object.width || 40)}" height="${
        show(object.height || 40)}" as="geometry"/></mxCell></object>`);
  }
  return `<mxGraphModel dx="1000" dy="800" grid="1" gridSize="10" guides="1" page="0" math="0"><root><mxCell id="0"/><mxCell id="1" `
    + `parent="0"/>${cells.join("")}</root></mxGraphModel>`;
}

// objects: those that go out; all: the whole board, so a line knows where its ends are. pictures: Map id -> data address.
export async function writeDrawio(objects, all, { title = "Доска", pictures = new Map(), isWhole = false } = {}) {
  const packer = async text => base64Of(await packed(new TextEncoder().encode(encodeURIComponent(text)), "deflate-raw"));
  const pages = [];
  for (const [index, page] of pagesOf(objects, { title, isWhole }).entries()) {
    pages.push(`<diagram id="page${index + 1}" name="${attribute(page.title)}">`
      + `${await modelOf(page.objects, all, pictures, packer)}</diagram>`);
  }
  return `<mxfile host="studio-boards" type="device">${pages.join("")}</mxfile>`;
}

// ---------------------------------------------------------------- libraries of shapes

// <mxlibrary>[{ xml | data, title, w, h }]</mxlibrary> -> [{ name, outline, ..., width, height }]
export async function readDrawioLibrary(text) {
  const [, body] = String(text).match(/<mxlibrary\b[^>]*>([\s\S]*)<\/mxlibrary>/) || [];
  if (!body || body.length > FILE_LIMITS.letters) {
    throw new Error("Это не набор фигур draw.io");
  }
  const { children: [inner] } = parseXml(`<a>${body}</a>`).children[0];
  const list = JSON.parse(typeof inner === "string" ? inner : body);
  const shapes = [];
  for (const [index, entry] of (Array.isArray(list) ? list : []).slice(0, 300).entries()) {
    const name = String(entry.title || `Фигура ${index + 1}`).slice(0, 80);
    try {
      if (/^data:image\/svg/.test(entry.data || "")) {
        const at = entry.data.indexOf(",");
        const raw = entry.data.slice(at + 1);
        shapes.push({ name, ...shapeFromSvg(/;base64/.test(entry.data.slice(0, at)) ? new TextDecoder().decode(bytesOf(raw))
          : decodeURIComponent(raw)) });
      } else if (entry.xml) {
        const page = await pageOfModel(nodeOf(parseXml(await opened(entry.xml)), "mxGraphModel"), name);
        const paths = page.nodes.flatMap(node => {
          const size = { width: node.width, height: node.height };
          const own = node.kept?.shape === "own" ? node.kept : null;
          if (own) {
            return [[own.outline, false], [own.outlineLines, true], [own.outlineMarks, false]].filter(([path]) => path)
              .map(([path, isLine]) => ({ isLine,
              path: turned(path, [size.width / 100, 0, 0, size.height / 100, node.x, node.y]) }));
          }
          const box = node.paths && shapeFromPaths(node.paths);
          const form = box ? formOf({ type: "shape", shape: "own", ...box, ...size })
            : formOf({ type: "shape", shape: node.shape || "rectangle", ...size });
          return [[form.path, false], [form.extra, true], [form.marks, false]].filter(([path]) => path).map(([path, isLine]) => ({ isLine,
            path: turned(path, [1, 0, 0, 1, node.x, node.y]) }));
        });
        shapes.push({ name, ...shapeFromPaths(paths) });
      }
    } catch {
      // One shape that cannot be read does not spoil the others.
    }
  }
  if (!shapes.length) {
    throw new Error("В наборе нет фигур, которые можно прочесть");
  }
  return shapes;
}

export function writeDrawioLibrary(shapes) {
  const list = shapes.map(({ name, ...shape }) => ({ data: `data:image/svg+xml;base64,${base64Of(svgFromShape(shape))}`, w: shape.width,
    h: shape.height, title: name,
    aspect: "fixed" }));
  return `<mxlibrary>${escapeText(JSON.stringify(list))}</mxlibrary>`;
}
