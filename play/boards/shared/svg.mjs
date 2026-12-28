// A board or a part of it as an SVG text, made without a browser. Everything that came from a person goes through escapeXml.
import { boundsOf, growBounds, routeConnector, touches, uniteBounds } from "./geometry.mjs";
import { FRAME_TITLE_SIZE, partsOf, THEMES } from "./draw.mjs";
import { byLayer } from "./objects.mjs";
import { FONT_FAMILY, wrapClamped } from "./text.mjs";

const REPLACEMENT = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };
const CONTROL_LETTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

export function escapeXml(text) {
  return String(text).replace(CONTROL_LETTERS, "").replace(/[&<>"']/g, letter => REPLACEMENT[letter]);
}

const show = value => String(Math.round(value * 100) / 100);

function partToSvg(part, pictures) {
  const opacity = part.opacity !== undefined && part.opacity !== 1 ? ` opacity="${show(part.opacity)}"` : "";
  if (part.path) {
    const line = part.stroke ? ` stroke="${escapeXml(part.stroke)}" stroke-width="${show(part.strokeWidth)}"` : "";
    const dash = part.dash ? ` stroke-dasharray="${show(part.strokeWidth * 3)} ${show(part.strokeWidth * 2.5)}"` : "";
    const round = part.round ? " stroke-linecap=\"round\" stroke-linejoin=\"round\"" : "";
    return `<path d="${escapeXml(part.path)}" fill="${escapeXml(part.fill || "none")}"${line}${dash}${round}${opacity}/>`;
  }
  if (part.lines) {
    const weight = part.bold ? " font-weight=\"600\"" : "";
    return part.lines.filter(line => line.text).map(line =>
      `<text x="${show(line.x)}" y="${show(line.y)}" font-size="${show(part.size)}"${weight} fill="${escapeXml(part.color)}" `
      + `text-anchor="${part.anchor}"${opacity}>${escapeXml(line.text)}</text>`).join("");
  }
  const source = pictures && pictures.get(part.picture);
  if (!source) {
    return "";
  }
  return `<image x="${show(part.x)}" y="${show(part.y)}" width="${show(part.width)}" height="${show(part.height)}" `
      + `preserveAspectRatio="none" `
    + `href="${escapeXml(source)}"/>`;
}

export function boundsForDrawing(object, objects) {
  if (object.type !== "connector") {
    const bounds = boundsOf(object);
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
export function renderSvg(objects, { area = null, theme = THEMES.light, pictures = null, facts = null, padding = 40,
  comments = false } = {}) {
  const byId = new Map(objects.map(object => [object.id, object]));
  const drawn = objects.filter(object => object.type !== "reply" && (comments || object.type !== "comment"))
    .map(object => ({ object, bounds: boundsForDrawing(object, byId) })).filter(entry => entry.bounds);
  const all = area || uniteBounds(drawn.map(entry => entry.bounds)) || { x: 0, y: 0, width: 400, height: 200 };
  const view = growBounds(all, padding);
  const context = { objects: byId, theme, facts };
  const visible = drawn.filter(entry => touches(entry.bounds, view)).sort((first, second) => byLayer(first.object, second.object));
  const body = visible.map(({ object }) => {
    const parts = partsOf(object, context);
    return (object.type === "frame" ? [frameTitle(object, theme), ...parts] : parts).map(part => partToSvg(part, pictures)).join("");
  }).join("\n");
  const width = Math.round(view.width);
  const height = Math.round(view.height);
  const corner = `x="${show(view.x)}" y="${show(view.y)}" width="${width}" height="${height}"`;
  const opening = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" `
    + `viewBox="${show(view.x)} ${show(view.y)} ${width} ${height}" `
    + `font-family="${escapeXml(FONT_FAMILY)}">`;
  return { width, height, svg: `${opening}\n<rect ${corner} fill="${theme.board}"/>\n${body}\n</svg>` };
}
