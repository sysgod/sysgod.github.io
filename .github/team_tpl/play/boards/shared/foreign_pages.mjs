// Files of other programs (draw.io, Visio, OmniGraffle, BPMN) in and out. Every reader gives the same thing: pages = [{ title, nodes, edges
// }].
// node = { key, parent, x, y, width, height, angle, shape, text, color, strokeColor, textColor, lineWidth, stroke, textSize, isHolder,
// picture, kept }; edge = { key, parent, from, to, points, text, fromEnd, toEnd, style, color, lineWidth, stroke, kept }.
// A foreign file is not trusted: counts and sizes are limited here, every field passes the rules of the board, no address is ever asked.
import { borderOf, fillColor, strongColor, THEMES } from "./colors.mjs";
import { SHAPE_FORMS } from "./shapes.mjs";
import "./drawers.mjs";
import { routeConnector } from "./geometry.mjs";
import { applySet, cleanFields, createObject, newObjectId, SERVER_FIELDS, SHAPE_LABEL } from "./objects.mjs";
import { poolFields } from "./widget_pool.mjs";
import { OUTLINE_LIMITS, shapeFromPaths, shapeFromSvg } from "./svg_shape.mjs";

export const FILE_LIMITS = { bytes: 20 * 1024 * 1024, letters: 30 * 1024 * 1024, pages: 60, things: 4000, whole: 8000, side: 40000,
  kept: 60000 };
export const REFERENCE_FIELDS = ["frame", "group", "thread", "target", "source", "tailTo", "fromId", "toId", "under", "record", "inDoc"];
const PICTURE_DATA = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/;
const PLACE = ["x", "y", "width", "height"];

// ---------------------------------------------------------------- what our things look like in words of every program

// The colours as they are seen, so another program shows the same picture.
export function seenLook(object) {
  const theme = THEMES.light;
  const isShape = object.type === "shape";
  const isPlain = object.type === "text";
  const color = object.color || (isShape ? "white" : object.type === "sticky" ? "yellow" : "");
  return {
    text: wordsOfThing(object), color: isPlain ? "" : color ? fillColor(color) : "#ffffff",
    strokeColor: object.type === "connector" ? (object.color ? strongColor(object.color, theme) : theme.ink) : isPlain
      || object.type === "sticky" ? ""
      : object.strokeColor ? strongColor(object.strokeColor, theme) : borderOf(color || "white"),
    textColor: object.textColor ? strongColor(object.textColor, theme) : "",
  };
}

// The words of a thing that another program does not know: the title and the cells of a widget, one under another.
export function wordsOfThing(object) {
  const isWidget = !["shape", "sticky", "text", "frame", "connector", "diagram", "pool"].includes(object.type);
  if (typeof object.text === "string" && object.text && !isWidget) {
    return object.text;
  }
  const cells = Object.entries(object).filter(([field, value]) => /^cell\..+\.(?:text|a|b|c)$/.test(field) && typeof value === "string"
    && value);
  return (cells.length ? [object.text, ...cells.map(([, value]) => value)].filter(Boolean).join("\n") : object.text
    || String(object.body || object.path || object.url || object.name || object.code || object.emoji
    || "")).slice(0, 2000);
}

export const formOf = object => (SHAPE_FORMS[object.type === "shape" ? object.shape : "rectangle"] || SHAPE_FORMS.rectangle)(
  0, 0, object.width || 100, object.height || 100, object);

// All fields of our thing travel with the file, so our own file read again gives the same board. References are keys of the file.
export function keptOf(object) {
  const kept = Object.fromEntries(Object.entries(object).filter(([field]) => field !== "id" && !SERVER_FIELDS.includes(field)));
  const text = JSON.stringify(kept);
  return text.length <= FILE_LIMITS.kept ? text : "";
}

export function readKept(text) {
  if (typeof text !== "string" || !text || text.length > FILE_LIMITS.kept * 2) {
    return null;
  }
  try {
    const kept = JSON.parse(text);
    return kept && typeof kept === "object" && !Array.isArray(kept) && typeof kept.type === "string" ? kept : null;
  } catch {
    return null;
  }
}

// Which objects go on which page: one frame = one page, everything else one more page. isWhole keeps all on one page.
export function pagesOf(objects, { title = "Доска", isWhole = false } = {}) {
  const all = [...objects].filter(object => !["comment", "reply"].includes(object.type)).sort((first, second) => (first.z || 0) - (second.z
    || 0));
  const frames = isWhole ? [] : all.filter(object => object.type === "frame");
  if (frames.length < 2) {
    return [{ title, objects: all }];
  }
  const homes = new Map(frames.map(frame => [frame.id, frame.id]));
  for (let known = -1; known !== homes.size;) {
    known = homes.size;
    all.filter(object => object.frame && homes.has(object.frame)).forEach(object => homes.set(object.id, homes.get(object.frame)));
  }
  all.filter(object => object.type === "connector" && homes.has(object.fromId) && homes.get(object.fromId) === homes.get(object.toId))
    .forEach(object => homes.set(object.id, homes.get(object.fromId)));
  const loose = all.filter(object => !homes.has(object.id));
  return [...frames.map(frame => ({ title: frame.text || "Рамка", objects: all.filter(object => homes.get(object.id) === frame.id) })),
    ...(loose.length ? [{ title, objects: loose }] : [])].slice(0, FILE_LIMITS.pages);
}

export function pointsOfLine(connector, objects) {
  try {
    const { points } = routeConnector(connector, objects);
    return points.every(point => point.every(Number.isFinite)) ? points : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- foreign pages -> objects of the board

const finite = (value, usual) => (Number.isFinite(value) ? Math.max(-90000, Math.min(90000, value)) : usual);

// Only fields that pass their rules stay; a bad one never throws the whole file away.
function safeFields(given) {
  const fields = {};
  for (const [field, value] of Object.entries(given)) {
    if (value === undefined || value === null || value === "" || SERVER_FIELDS.includes(field) || field === "deleted"
      || field === "lockedBy" || /^(?:vote|reaction)/.test(field)) {
      continue;
    }
    try {
      Object.assign(fields, cleanFields({ [field]: value }));
    } catch {
      // The rule of the field has refused it.
    }
  }
  return fields;
}

const SHAPE_LOOKS = ["text", "color", "strokeColor", "textColor"];
const LINE_FIELDS = ["text", "fromEnd", "toEnd", "color", "lineWidth", "stroke", "style"];

function thingFields(node) {
  const { kept } = node;
  const place = { x: Math.round(finite(node.x, 0)), y: Math.round(finite(node.y, 0)),
    width: Math.max(4, Math.min(FILE_LIMITS.side, Math.round(finite(node.width, 120)))),
    height: Math.max(4, Math.min(FILE_LIMITS.side, Math.round(finite(node.height, 80)))) };
  const turn = Number.isFinite(node.angle) && Math.round(node.angle) % 360 ? { angle: ((Math.round(node.angle) % 360) + 360) % 360 } : {};
  if (kept && kept.type !== "connector") {
    const seen = seenLook(kept);
    const changed = Object.fromEntries(SHAPE_LOOKS.filter(field => node[field] !== undefined && node[field] !== seen[field]
      && !(field === "text" && String(node.text).trim() === seen.text.trim()) && !(field === "textColor" && !seen[field]))
      .map(field => [field, node[field]]));
    if (changed.text !== undefined && typeof kept.text !== "string") {
      delete changed.text;
    }
    return { ...kept, ...place, ...turn, ...(kept.angle && !turn.angle ? { angle: undefined } : {}), ...changed,
      ...(node.shape && node.isOtherShape && kept.type === "shape" ? { shape: node.shape } : {}) };
  }
  if (node.picture && !/^data:image\/svg/.test(node.picture)) {
    return { type: "shape", shape: "image_box", ...place, ...turn, text: node.text };
  }
  if (node.pool) {
    return { ...poolFields({ title: node.text, lanes: node.pool.lanes.length ? node.pool.lanes : [""], direction: node.pool.direction }),
      type: "pool", ...place };
  }
  let own = null;
  if (node.picture || node.paths) {
    try {
      const drawn = node.paths ? shapeFromPaths(node.paths) : shapeFromSvg(svgOf(node.picture));
      own = { shape: "own", outline: drawn.outline, outlineLines: drawn.outlineLines, outlineMarks: drawn.outlineMarks };
    } catch {
      own = null;
    }
  }
  if (node.isHolder) {
    return { type: "diagram", ...place, text: node.text, color: node.color, strokeColor: node.strokeColor, textColor: node.textColor };
  }
  if (node.isText) {
    return { type: "text", ...place, ...turn, text: node.text || " ", textColor: node.textColor, textSize: node.textSize, align: node.align,
      bold: node.bold, href: node.href };
  }
  return { type: "shape", shape: node.shape && SHAPE_LABEL[node.shape] ? node.shape : "rectangle", ...own, ...place, ...turn,
    text: node.text,
    color: node.color || "white", strokeColor: node.strokeColor, textColor: node.textColor, lineWidth: node.lineWidth, stroke: node.stroke,
    textSize: node.textSize, bold: node.bold, align: node.align, valign: node.valign, href: node.href, opacity: node.opacity };
}

function svgOf(picture) {
  const [head, body = ""] = [picture.slice(0, picture.indexOf(",")), picture.slice(picture.indexOf(",") + 1)];
  if (body.length > OUTLINE_LIMITS.bytes * 1.4) {
    throw new Error("Слишком большой рисунок");
  }
  return /;base64/i.test(head) ? new TextDecoder().decode(Uint8Array.from(atob(body), letter => letter.charCodeAt(0)))
    : decodeURIComponent(body);
}

function lineFields(edge, idOf) {
  const [from, to] = [edge.from && idOf(edge.from), edge.to && idOf(edge.to)];
  const points = (edge.points || []).filter(point => point.every(Number.isFinite)).slice(0, 60);
  const [first, last] = [points[0], points[points.length - 1]];
  if ((!from && !first) || (!to && (!last || (points.length < 2 && !from)))) {
    return null;
  }
  const kept = edge.kept?.type === "connector" ? edge.kept : null;
  if (kept) {
    const seen = { ...kept, ...seenLook(kept) };
    const changed = Object.fromEntries(["text"].filter(field => edge[field] !== undefined && edge[field] !== seen[field])
      .map(field => [field, edge[field]]));
    return { ...kept, ...changed, fromId: from || undefined, toId: to || undefined };
  }
  const ends = { ...(from ? {} : { fromX: Math.round(first[0]), fromY: Math.round(first[1]) }),
    ...(to ? {} : { toX: Math.round(last[0]), toY: Math.round(last[1]) }) };
  const middle = (from ? points : points.slice(1)).slice(0, to ? undefined : -1);
  return { type: "connector", ...Object.fromEntries(LINE_FIELDS.map(field => [field, edge[field]])), style: edge.style || "elbow",
    fromEnd: edge.fromEnd || "none",
    toEnd: edge.toEnd || "none", fromSide: edge.fromSide, toSide: edge.toSide, ...ends, fromId: from || undefined, toId: to || undefined,
    ...(middle.length && edge.hasBends ? { bends: middle.flat().map(Math.round) } : {}) };
}

// -> { objects, problems, pictures: [{ id, data }] }: pictures are given to the page, which puts them into the files of the board.
export function objectsOfPages(pages, { x = 0, y = 0, z = 0, isFramed = pages.length > 1, makeId = newObjectId } = {}) {
  const problems = [];
  const objects = [];
  const pictures = [];
  if (pages.length > FILE_LIMITS.pages) {
    problems.push(`Страниц ${pages.length}, взяты первые ${FILE_LIMITS.pages}`);
  }
  let left = x;
  let layer = z;
  for (const page of pages.slice(0, FILE_LIMITS.pages)) {
    const room = Math.min(FILE_LIMITS.things, FILE_LIMITS.whole - objects.length);
    const nodes = page.nodes.slice(0, room);
    const edges = page.edges.slice(0, Math.max(0, room - nodes.length));
    const lost = page.nodes.length + page.edges.length - nodes.length - edges.length;
    if (lost > 0) {
      problems.push(`«${page.title}»: ${lost} частей не вошло, предел ${FILE_LIMITS.things} на страницу`);
    }
    if (!nodes.length && !edges.length) {
      problems.push(`«${page.title}»: страница пуста`);
      continue;
    }
    const ids = new Map(nodes.map(node => [node.key, makeId()]));
    edges.forEach(edge => ids.set(edge.key, makeId()));
    const idOf = key => ids.get(key);
    const made = [];
    for (const node of nodes) {
      const fields = safeFields(withReferences(thingFields(node), idOf));
      const holder = node.parent && idOf(node.parent);
      made.push({ id: idOf(node.key), ...(node.kept ? {} : { ...createObject(fields.type, {}), id: idOf(node.key) }), ...fields,
        ...(holder ? { frame: holder } : {}) });
      if (node.picture && PICTURE_DATA.test(node.picture)) {
        pictures.push({ id: idOf(node.key), data: node.picture.replace(/\s/g, ""), name: `${node.text || "картинка"}`.slice(0, 80) });
      }
    }
    for (const edge of edges) {
      const fields = lineFields(edge, idOf);
      if (!fields) {
        problems.push(`«${page.title}»: у связи «${String(edge.text || edge.key).slice(0, 30)}» нет концов`);
        continue;
      }
      made.push({ id: idOf(edge.key), ...safeFields(withReferences(fields, idOf)), ...(edge.kept?.frame && idOf(edge.kept.frame)
        ? { frame: idOf(edge.kept.frame) } : {}) });
    }
    left = settle(made, { page, left, top: y, isFramed, makeId, layer, objects }) + 120;
    layer = objects.reduce((most, object) => Math.max(most, object.z || 0), layer);
  }
  return { objects, problems, pictures };
}

// "record" and the like name things of the file; what is not in the file is let go. A field that was empty stays empty.
function withReferences(fields, idOf) {
  const next = { ...fields };
  for (const field of REFERENCE_FIELDS.filter(name => typeof next[name] === "string")) {
    if (["fromId", "toId"].includes(field) && fields.type === "connector") {
      continue;
    }
    next[field] = idOf(next[field]);
  }
  return next;
}

// Moves a page to its place on the board, into a frame when there are several.
function settle(made, { page, left, top, isFramed, makeId, layer, objects }) {
  const placed = made.filter(object => Number.isFinite(object.x) && object.type !== "connector");
  const xs = [...placed.map(object => object.x), ...made.flatMap(object => [object.fromX, object.toX]).filter(Number.isFinite)];
  const ys = [...placed.map(object => object.y), ...made.flatMap(object => [object.fromY, object.toY]).filter(Number.isFinite)];
  const [startX, startY] = [Math.min(...xs, Infinity), Math.min(...ys, Infinity)].map(value => (Number.isFinite(value) ? value : 0));
  const right = Math.max(startX, ...placed.map(object => object.x + object.width), ...xs);
  const bottom = Math.max(startY, ...placed.map(object => object.y + object.height), ...ys);
  const hasFrame = isFramed && !(placed.filter(object => object.type === "frame").length === 1
    && placed.find(object => object.type === "frame" && !object.frame));
  const margin = hasFrame ? 60 : 0;
  const [shiftX, shiftY] = [left + margin - startX, top + margin - startY].map(Math.round);
  const frame = hasFrame ? { ...createObject("frame", { x: Math.round(left), y: Math.round(top),
    width: Math.round(right - startX + margin * 2),
    height: Math.round(bottom - startY + margin * 2), text: String(page.title || "Страница").slice(0, 200) }), id: makeId(), z: layer
      + 1 } : null;
  if (frame) {
    objects.push(frame);
  }
  const order = made.map((object, index) => ({ object, index })).sort((first, second) => (first.object.z ?? first.index) - (second.object.z
    ?? second.index));
  order.forEach(({ object }, index) => {
    const moved = { ...object, z: layer + 2 + index };
    for (const field of ["x", "fromX", "toX"].filter(name => Number.isFinite(moved[name]))) {
      moved[field] += shiftX;
    }
    for (const field of ["y", "fromY", "toY"].filter(name => Number.isFinite(moved[name]))) {
      moved[field] += shiftY;
    }
    if (Array.isArray(moved.bends)) {
      moved.bends = moved.bends.map((value, place) => value + (place % 2 ? shiftY : shiftX));
    }
    if (frame && !moved.frame && moved.type !== "connector") {
      moved.frame = frame.id;
    }
    objects.push(applySet({ id: moved.id }, Object.fromEntries(Object.entries(moved).filter(([field, value]) => field !== "id"
      && value !== undefined))));
  });
  return left + right - startX + margin * 2;
}
