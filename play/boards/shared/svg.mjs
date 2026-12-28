// A board or a part of it as an SVG text, made without a browser. Everything that came from a person goes through escapeXml.
import { boundsOf, centerOf, growBounds, routeConnector, touches, turnedBounds, uniteBounds } from "./geometry.mjs";
import { FRAME_TITLE_SIZE, partsOf, THEMES } from "./draw.mjs";
import { dashOf } from "./lines.mjs";
import { byLayer, isHidden } from "./objects.mjs";
import { FONT_FAMILY, FONT_STACKS, wrapClamped } from "./text.mjs";

const REPLACEMENT = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };
const CONTROL_LETTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

export function escapeXml(text) {
  return String(text).replace(CONTROL_LETTERS, "").replace(/[&<>"']/g, letter => REPLACEMENT[letter]);
}

const show = value => String(Math.round(value * 100) / 100);

function wordsToSvg(part, opacity) {
  const lines = [part.underline && "underline", part.strike && "line-through"].filter(Boolean).join(" ");
  const look = [part.bold && "font-weight=\"600\"", part.italic && "font-style=\"italic\"", lines && `text-decoration="${lines}"`,
    part.font && FONT_STACKS[part.font] && `font-family="${escapeXml(FONT_STACKS[part.font])}"`].filter(Boolean)
    .map(entry => ` ${entry}`).join("");
  return part.lines.filter(line => line.text).map(line => {
    const width = part.fit || (part.spacing && [...line.text].length * part.size * part.spacing);
    const step = width ? ` textLength="${show(width)}"` : "";
    return `<text x="${show(line.x)}" y="${show(line.y)}" font-size="${show(part.size)}"${look}${step} fill="${escapeXml(part.color)}" `
      + `xml:space="preserve" text-anchor="${part.anchor}"${opacity}>${escapeXml(line.text)}</text>`;
  }).join("");
}

function pictureToSvg(part, source) {
  const [left, top, wide, high] = part.crop || [0, 0, 1, 1];
  const middle = [part.x + part.width / 2, part.y + part.height / 2];
  const flip = part.flipX || part.flipY ? ` transform="translate(${show(middle[0])} ${show(middle[1])}) `
    + `scale(${part.flipX ? -1 : 1} ${part.flipY ? -1 : 1}) translate(${show(-middle[0])} ${show(-middle[1])})"` : "";
  const image = (x, y, width, height) => `<image x="${show(x)}" y="${show(y)}" width="${show(width)}" height="${show(height)}" `
    + `preserveAspectRatio="none" href="${escapeXml(source)}"/>`;
  if (part.isCover) {
    return image(part.x, part.y, part.width, part.height).replace("\"none\"", "\"xMidYMid slice\"");
  }
  if (!part.crop) {
    return flip ? `<g${flip}>${image(part.x, part.y, part.width, part.height)}</g>` : image(part.x, part.y, part.width, part.height);
  }
  const box = `x="${show(part.x)}" y="${show(part.y)}" width="${show(part.width)}" height="${show(part.height)}"`;
  const view = `viewBox="${left * 1000} ${top * 1000} ${wide * 1000} ${high * 1000}" preserveAspectRatio="none"`;
  return `<g${flip}><svg ${box} ${view}>${image(0, 0, 1000, 1000)}</svg></g>`;
}

function partToSvg(part, pictures) {
  const opacity = part.opacity !== undefined && part.opacity !== 1 ? ` opacity="${show(part.opacity)}"` : "";
  if (part.path) {
    const line = part.stroke ? ` stroke="${escapeXml(part.stroke)}" stroke-width="${show(part.strokeWidth)}"` : "";
    const steps = part.dash ? dashOf(part) : [];
    const dash = steps.length ? ` stroke-dasharray="${steps.map(show).join(" ")}"` : "";
    const round = part.round ? " stroke-linecap=\"round\" stroke-linejoin=\"round\"" : "";
    const mirror = part.mirror ? ` transform="matrix(${part.mirror.map(show).join(" ")})"` : "";
    return `<path${mirror} d="${escapeXml(part.path)}" fill="${escapeXml(part.fill || "none")}"${line}${dash}${round}${opacity}/>`;
  }
  if (part.lines) {
    return wordsToSvg(part, opacity);
  }
  const source = pictures && pictures.get(part.picture);
  return source ? pictureToSvg(part, source) : "";
}

export function boundsForDrawing(object, objects) {
  if (object.type !== "connector") {
    const bounds = turnedBounds(object);
    return object.type === "frame" ? { ...bounds, y: bounds.y - 40, height: bounds.height + 40 } : bounds;
  }
  const route = routeConnector(object, objects);
  return route && uniteBounds(route.points.map(point => ({ x: point[0], y: point[1], width: 0, height: 0 })));
}

function frameTitle(object, theme) {
  const [text] = wrapClamped(object.text || "", object.width, FRAME_TITLE_SIZE, 1, true);
  return { lines: [{ text, x: object.x + 2, y: object.y - 10 }], size: FRAME_TITLE_SIZE, bold: true, color: theme.muted, anchor: "start" };
}

// objects: list. area: bounds to show, by default everything. pictures: Map file id -> data: address.
export function renderSvg(objects, { area = null, theme = THEMES.light, pictures = null, facts = null, padding = 40, comments = false,
  isClear = false, today = "" } = {}) {
  const byId = new Map(objects.map(object => [object.id, object]));
  const drawn = objects.filter(object => object.type !== "reply" && !isHidden(object, byId) && (comments || object.type !== "comment"))
    .map(object => ({ object, bounds: boundsForDrawing(object, byId) })).filter(entry => entry.bounds);
  const all = area || uniteBounds(drawn.map(entry => entry.bounds)) || { x: 0, y: 0, width: 400, height: 200 };
  const view = growBounds(all, padding);
  const context = { objects: byId, theme, facts, today };
  const visible = drawn.filter(entry => touches(entry.bounds, view)).sort((first, second) => byLayer(first.object, second.object));
  const body = visible.map(({ object }) => {
    const parts = partsOf(object, context);
    const drawing = (object.type === "frame" ? [frameTitle(object, theme), ...parts]
      : parts).map(part => partToSvg(part, pictures)).join("");
    const turn = object.angle ? ` transform="rotate(${object.angle} ${centerOf(boundsOf(object)).map(show).join(" ")})"` : "";
    const opacity = (object.opacity ?? 1) < 1 ? ` opacity="${show(object.opacity)}"` : "";
    return turn || opacity ? `<g${turn}${opacity}>${drawing}</g>` : drawing;
  }).join("\n");
  const width = Math.round(view.width);
  const height = Math.round(view.height);
  const corner = `x="${show(view.x)}" y="${show(view.y)}" width="${width}" height="${height}"`;
  const opening = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" `
    + `viewBox="${show(view.x)} ${show(view.y)} ${width} ${height}" `
    + `font-family="${escapeXml(FONT_FAMILY)}">`;
  return { width, height, svg: `${opening}\n${isClear ? "" : `<rect ${corner} fill="${theme.board}"/>\n`}${body}\n</svg>` };
}
