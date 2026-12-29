// A board or a part of it as an SVG text, made without a browser. Everything that came from a person goes through escapeXml.
import { boundsOf, centerOf, growBounds, routeConnector, touches, turnedBounds, uniteBounds } from "./geometry.mjs";
import { layerOrder } from "./board_layers.mjs";
import { settingsOf } from "./board_settings.mjs";
import { fillColor } from "./colors.mjs";
import { isInDeck } from "./deck_slides.mjs";
import { withTail } from "./draw_diagrams.mjs";
import { FRAME_TITLE_SIZE, partsOf, THEMES } from "./draw.mjs";
import { dashOf } from "./lines.mjs";
import { byLayer, isHidden, isPlaceless } from "./objects.mjs";
import { stackOf } from "./fonts.mjs";
import { FONT_FAMILY, wrapClamped } from "./text.mjs";

const REPLACEMENT = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };
const CONTROL_LETTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

export function escapeXml(text) {
  return String(text).replace(CONTROL_LETTERS, "").replace(/[&<>"']/g, letter => REPLACEMENT[letter]);
}

const show = value => String(Math.round(value * 100) / 100);
let clipNumber = 0;

function wordsToSvg(part, opacity) {
  const lines = [part.underline && "underline", part.strike && "line-through"].filter(Boolean).join(" ");
  const look = [part.bold && "font-weight=\"600\"", part.italic && "font-style=\"italic\"", lines && `text-decoration="${lines}"`,
    part.font && `font-family="${escapeXml(stackOf(part.font))}"`].filter(Boolean)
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

export function partToSvg(part, pictures) {
  if (part.until && pictures?.get(part.until)) {
    return "";
  }
  if (part.turn) {
    const [degrees, x, y] = part.turn;
    return `<g transform="translate(${show(x)} ${show(y)}) rotate(${degrees})">${partToSvg({ ...part, turn: null }, pictures)}</g>`;
  }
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
  // The outline a picture is cut to (a circle, round corners): it becomes a mask of its own number.
  const cut = part.clip ? `clip${(clipNumber = (clipNumber + 1) % 1e9)}` : "";
  return !source ? "" : !cut ? pictureToSvg(part, source) : `<clipPath id="${cut}"><path d="${escapeXml(part.clip)}"/></clipPath>`
    + `<g clip-path="url(#${cut})">${pictureToSvg(part, source)}</g>`;
}

export function boundsForDrawing(object, objects) {
  if (object.type !== "connector") {
    const bounds = withTail(turnedBounds(object), object, objects);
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
  const drawn = objects.filter(object => !isPlaceless(object) && !isHidden(object, byId) && (comments || object.type !== "comment"))
    .map(object => ({ object, bounds: boundsForDrawing(object, byId) })).filter(entry => entry.bounds);
  const all = area || uniteBounds(drawn.map(entry => entry.bounds)) || { x: 0, y: 0, width: 400, height: 200 };
  const view = growBounds(all, padding);
  const context = { objects: byId, theme, facts, today };
  const inOrder = layerOrder(byId, byLayer);
  const ground = settingsOf(byId).color;
  const visible = drawn.filter(entry => touches(entry.bounds, view)).sort((first, second) => inOrder(first.object, second.object));
  const body = visible.map(({ object }) => {
    // A picture is always looked at closely: what is drawn only for a look from afar stays out.
    const parts = partsOf(object, context).filter(part => part.far === undefined);
    const drawing = (object.type === "frame" && !isInDeck(object, byId) ? [frameTitle(object, theme), ...parts]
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
  return { width, height, svg: `${opening}\n${isClear ? "" : `<rect ${corner} fill="${ground ? fillColor(ground) : theme.board}"/>\n`}${body}\n</svg>` };
}
