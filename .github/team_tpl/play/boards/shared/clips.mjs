// What other board programs put into the clipboard and into their own files: Miro, FigJam, Mural, Jamboard (spec BD-03 §22). Everything
// here
// is untrusted: letters are taken as plain words, colours and places pass the rules of our fields later (foreign_pages.mjs), pictures by a
// foreign address are never asked for. None of these forms is described by its maker, so a reader takes what it knows and says what it
// left.
import { readFig } from "./fig_kiwi.mjs";
import { FILE_LIMITS } from "./foreign_pages.mjs";
import { readPdfBoard } from "./pdf_board.mjs";
import { unzip } from "./zip.mjs";

const LONGEST = 30 * 1024 * 1024;
const MIRO = /\(miro-data-v1\)([A-Za-z0-9+/=\s]+?)\(\/miro-data-v1\)/;
const MIRO_SHIFT = 59;
const FIGMA = /\(figma\)([A-Za-z0-9+/=\s]+?)\(\/figma\)/;
const DEEPEST = 40;
const MOST_LOOKED = 400000;
const NOTE = 200;
const GAP = 24;
const NAMED = { "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&apos;": "'", "&nbsp;": " ", "&amp;": "&" };

const bytesOf = letters => Uint8Array.from(atob(letters.replace(/\s/g, "")), letter => letter.charCodeAt(0));
const unquoted = text => text.replace(/&(?:lt|gt|quot|#39|apos|nbsp|amp);/g, name => NAMED[name]);

// Words with the marks of a page -> plain words. The result is only ever drawn as text.
export function plainWords(text) {
  return unquoted(String(text ?? "").slice(0, 60000).replace(/<br[^>]*>|<\/(?:p|div|li|h\d)>/gi, "\n").replace(/<[^>]*>/g, ""))
    .replace(/\n{3,}/g, "\n\n").trim().slice(0, 5000);
}

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const twoLetters = value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
// A colour as a number (0xffcc00), as words or as parts from 0 to 1. -> "#rrggbb" or undefined
export function colorOf(value) {
  if (Number.isInteger(value) && value >= 0 && value <= 0xffffff) {
    return `#${value.toString(16).padStart(6, "0")}`;
  }
  if (value && Number.isFinite(value.r)) {
    const scale = Math.max(value.r, value.g, value.b) > 1 ? 1 : 255;
    return `#${[value.r, value.g, value.b].map(part => twoLetters(part * scale)).join("")}`;
  }
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  const parts = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(text);
  return parts ? `#${parts.slice(1, 4).map(part => twoLetters(Number(part))).join("")}`
    : /^#[0-9a-f]{6}/.test(text) ? text.slice(0, 7) : /^#[0-9a-f]{3}$/.test(text)
      ? `#${[...text.slice(1)].map(letter => letter + letter).join("")}`
      : undefined;
}

const numberIn = (...values) => values.map(value => (typeof value === "string" && value.trim() ? Number.parseFloat(value) : value))
  .find(Number.isFinite);
const sticky = (place, text, color) => ({ ...place, kept: { type: "sticky", text, ...(color ? { color } : {}) } });

// ---------------------------------------------------------------- Miro

const MIRO_SHAPES = { 3: "rectangle", 4: "ellipse", 5: "triangle", 6: "speech", 7: "rounded", 8: "diamond", circle: "ellipse",
  rectangle: "rectangle",
  rounded_rectangle: "rounded", round_rectangle: "rounded", ellipse: "ellipse", triangle: "triangle", rhombus: "diamond" };

function miroNode(entry, index) {
  const { type = "", json = {} } = entry.widgetData || entry.widget || entry;
  const style = typeof json.style === "string" ? readJson(json.style) || {} : json.style || {};
  const offset = json._position?.offsetPx || json.position || json._position || {};
  const [x, y] = [numberIn(offset.x, json.x, 0), numberIn(offset.y, json.y, 0)];
  const scale = numberIn(json.scale?.scale, json.scale, 1) || 1;
  const usual = /stick/.test(type) ? [199, 228] : /text/.test(type) ? [300, 40] : [160, 100];
  const [width, height] = [numberIn(json.size?.width, json.width, json.crop?.width, usual[0]) * scale,
    numberIn(json.size?.height, json.height, json.crop?.height, usual[1]) * scale].map(value => Math.max(8, value));
  const key = String(entry.initialId ?? entry.id ?? json.id ?? index);
  return { key, type, json, style, scale, parent: String(json._parent?.id ?? json.parentId ?? ""),
    place: { key, x: x - width / 2, y: y - height / 2, width, height, angle: numberIn(json.rotation?.rotation, json.rotation) } };
}

const cornerOf = point => (Number.isFinite(point?.x) && Number.isFinite(point?.y) ? [point.x, point.y] : null);

function miroPage(objects) {
  const known = objects.slice(0, FILE_LIMITS.whole).map(miroNode);
  const byKey = new Map(known.map(entry => [entry.key, entry]));
  const page = { title: "Из Miro", nodes: [], edges: [] };
  const lost = new Map();
  for (const entry of known) {
    const { key, type, json, style, scale, place } = entry;
    const holder = byKey.get(entry.parent);
    if (holder && /frame/.test(holder.type) && !/line|connector/.test(type)) {
      // Things of a frame are told from the middle of the frame.
      place.x += holder.place.x + holder.place.width / 2;
      place.y += holder.place.y + holder.place.height / 2;
      place.parent = holder.key;
    }
    const text = plainWords(json.text ?? json.title ?? json.content);
    const color = colorOf(style.bc ?? style.backgroundColor ?? style.stickerBackgroundColor ?? style.fillColor);
    const textSize = numberIn(style.fs, style.fontSize) * scale || undefined;
    if (/line|connector/.test(type)) {
      const [first, last] = [json.primary || json.start || {}, json.secondary || json.end || {}];
      const endOf = side => String(side.widgetIndex !== undefined ? known[side.widgetIndex]?.key ?? "" : side.widgetId ?? side.objectId
        ?? side.id ?? "");
      const [from, to] = [endOf(first), endOf(last)].map(end => (byKey.has(end) ? end : ""));
      const points = [cornerOf(first.point) || cornerOf(first), ...(json.points || []).map(cornerOf), cornerOf(last.point)
        || cornerOf(last)]
        .filter(Boolean);
      page.edges.push({ key, from, to, points, text: plainWords(json.line?.captions?.[0]?.text ?? json.captions?.[0]?.text ?? json.text
        ?? ""),
        color: colorOf(style.lc ?? style.lineColor), style: "curve", toEnd: Number(style.a_end ?? style.lineEndStyle ?? 1) ? "arrow"
          : "none",
        fromEnd: Number(style.a_start ?? style.lineStartStyle ?? 0) ? "arrow" : "none" });
    } else if (/stick/.test(type)) {
      page.nodes.push(sticky(place, text, color));
    } else if (/frame/.test(type)) {
      page.nodes.push({ ...place, kept: { type: "frame", text: text || "Рамка" } });
    } else if (/^text/.test(type)) {
      page.nodes.push({ ...place, isText: true, text, textSize, textColor: colorOf(style.tc ?? style.color) });
    } else if (/shape|card/.test(type)) {
      page.nodes.push({ ...place, text, shape: MIRO_SHAPES[style.st ?? json.shape ?? json.shapeType] || "rectangle", color: color
        || "#ffffff",
        strokeColor: colorOf(style.brc ?? style.borderColor), textColor: colorOf(style.tc), textSize });
    } else if (/paint|pen|draw/.test(type) && Array.isArray(json.points) && json.points.length > 1) {
      const points = json.points.slice(0, 900).map(cornerOf).filter(Boolean);
      const [left, top] = [Math.min(...points.map(point => point[0])), Math.min(...points.map(point => point[1]))];
      page.nodes.push({ ...place, kept: { type: "pen", pen: "pen", color: colorOf(style.lc) || "#1f2329", lineWidth: 4,
        points: points.flatMap(([pointX, pointY]) => [Math.round((pointX - left) * scale), Math.round((pointY - top) * scale)]) } });
    } else {
      const name = /image|picture/.test(type) ? "картинки (вставьте их файлами или PDF)" : `«${String(type || "без вида").slice(0, 30)}»`;
      lost.set(name, (lost.get(name) || 0) + 1);
    }
  }
  return { name: "Miro", pages: [page], problems: [...lost].map(([name, count]) => `не перенеслось: ${name}, ${count}`) };
}

function readMiro(letters) {
  const bytes = bytesOf(letters).map(byte => byte - MIRO_SHIFT);
  const given = readJson(new TextDecoder().decode(bytes));
  if (!given) {
    throw new Error("Miro поменял вид своего буфера. Сохраните доску как PDF и загрузите его");
  }
  if (given.isProtected) {
    throw new Error("владелец доски в Miro запретил копировать с неё");
  }
  return miroPage(given.data?.objects || given.objects || []);
}

// ---------------------------------------------------------------- FigJam

const FIG_SHAPES = { ELLIPSE: "ellipse", DIAMOND: "diamond", TRIANGLE_UP: "triangle", ROUNDED_RECTANGLE: "rounded", SQUARE: "rectangle",
  ENG_DATABASE: "cylinder", PARALLELOGRAM_RIGHT: "parallelogram", HEXAGON: "hexagon", STAR: "star" };
const guid = value => (value ? `${value.sessionID}:${value.localID}` : "");
const paintOf = paints => {
  const paint = (paints || []).find(entry => entry.type === "SOLID" && entry.visible !== false && entry.color);
  return paint && colorOf(paint.color);
};

export function figPage(message) {
  const changes = (message.nodeChanges || []).slice(0, FILE_LIMITS.whole);
  const byKey = new Map(changes.map(node => [guid(node.guid), node]));
  const inner = node => (node.nodeGenerationData?.overrides || []).map(entry => entry.textData?.characters).find(Boolean) || "";
  const wordsOf = node => plainWords(node.textData?.characters || inner(node)
    || changes.find(child => child.type === "TEXT" && guid(child.parentIndex?.guid) === guid(node.guid))?.textData?.characters || "");
  const placeOf = (node, depth = 0) => {
    const [x, y] = [numberIn(node.transform?.m02, 0), numberIn(node.transform?.m12, 0)];
    const parent = byKey.get(guid(node.parentIndex?.guid));
    const isInner = parent && !["DOCUMENT", "CANVAS"].includes(parent.type) && depth < DEEPEST;
    const [left, top] = isInner ? placeOf(parent, depth + 1) : [0, 0];
    return [x + left, y + top];
  };
  const page = { title: "Из FigJam", nodes: [], edges: [] };
  const lost = new Map();
  for (const node of changes) {
    const key = guid(node.guid);
    const parent = byKey.get(guid(node.parentIndex?.guid));
    if (["DOCUMENT", "CANVAS"].includes(node.type) || node.phase === "REMOVED" || ["STICKY", "SHAPE_WITH_TEXT"].includes(parent?.type)) {
      continue;
    }
    const [x, y] = placeOf(node);
    const place = { key, x, y, width: numberIn(node.size?.x, 200), height: numberIn(node.size?.y, 100),
      ...(parent?.type === "SECTION" ? { parent: guid(parent.guid) } : {}) };
    const [color, strokeColor] = [paintOf(node.fillPaints), paintOf(node.strokePaints)];
    if (node.type === "STICKY") {
      page.nodes.push(sticky(place, wordsOf(node), color));
    } else if (node.type === "SECTION" || node.type === "FRAME") {
      page.nodes.push({ ...place, kept: { type: "frame", text: plainWords(node.name) || "Рамка" } });
    } else if (node.type === "CONNECTOR") {
      const [from, to] = [node.connectorStart, node.connectorEnd].map(end => guid(end?.endpointNodeID))
        .map(end => (byKey.has(end) ? end : ""));
      const at = end => [x + numberIn(end?.position?.x, 0), y + numberIn(end?.position?.y, 0)];
      page.edges.push({ key, from, to, points: [at(node.connectorStart), at(node.connectorEnd)], text: wordsOf(node), color: strokeColor,
        style: node.connectorLineStyle === "STRAIGHT" ? "straight" : "elbow", lineWidth: Math.round(numberIn(node.strokeWeight, 2)),
        fromEnd: /ARROW|TRIANGLE/.test(node.connectorStartCap || "") ? "arrow" : "none",
        toEnd: node.connectorEndCap === "NONE" ? "none" : "arrow" });
    } else if (node.type === "TEXT") {
      page.nodes.push({ ...place, isText: true, text: wordsOf(node), textSize: numberIn(node.fontSize), textColor: color });
    } else if (["SHAPE_WITH_TEXT", "ELLIPSE", "RECTANGLE", "ROUNDED_RECTANGLE", "REGULAR_POLYGON", "STAR"].includes(node.type)) {
      page.nodes.push({ ...place, text: wordsOf(node), shape: FIG_SHAPES[node.shapeWithTextType || node.type] || "rectangle", color: color
        || "#ffffff",
        strokeColor });
    } else {
      lost.set(node.type, (lost.get(node.type) || 0) + 1);
    }
  }
  return { name: "FigJam", pages: [page], problems: [...lost].map(([type, count]) => `не перенеслось: ${plainWords(type)}, ${count}`) };
}

// ---------------------------------------------------------------- any other program: things with a place, wherever they lie

const wordsIn = entry => plainWords([entry.text, entry.htmlText, entry.title, entry.content, entry.label, entry.name]
  .find(value => typeof value === "string" && value.trim()) || "");

export function looseNodes(whole) {
  const nodes = [];
  let looked = 0;
  const walk = (value, depth) => {
    looked += 1;
    if (!value || typeof value !== "object" || depth > DEEPEST || looked > MOST_LOOKED || nodes.length >= FILE_LIMITS.things) {
      return;
    }
    if (!Array.isArray(value)) {
      const [spot, size] = [value.position || value.location || value.bounds || value, value.size || value.dimensions || value.bounds
        || value];
      const [x, y] = [numberIn(spot.x, spot.left), numberIn(spot.y, spot.top)];
      const [width, height] = [numberIn(size.width, size.w), numberIn(size.height, size.h)];
      const text = wordsIn(value);
      if ([x, y].every(Number.isFinite) && (text || [width, height].every(Number.isFinite))) {
        const style = value.style || value.properties || {};
        const color = colorOf(value.color ?? value.backgroundColor ?? style.backgroundColor ?? style.background ?? value.fill);
        const place = { key: `n${nodes.length}`, x, y, width: width || NOTE, height: height || NOTE };
        const kind = String(value.type || value.kind || value.className || "");
        if (text || color) {
          nodes.push(/text|title/i.test(kind) && !/sticky|note/i.test(kind) ? { ...place, isText: true, text }
            : /shape|rect|ellipse/i.test(kind) ? { ...place, text, color: color || "#ffffff" } : sticky(place, text, color));
        }
      }
    }
    Object.values(value).forEach(inner => walk(inner, depth + 1));
  };
  walk(whole, 0);
  return nodes;
}

const styleIn = (style, name) => new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i").exec(style)?.[1];

// Boxes of a page with their places in style="left: …".
function placedBoxes(html) {
  const nodes = [];
  for (const [, , attributes, inside] of html.matchAll(/<(div|p|span|li|td)\b([^>]*)>([^<]*(?:<(?:br|b|i|strong|em|span|p)\b[^>]*>[^<]*|<\/(?:b|i|strong|em|span|p)>[^<]*)*)/gi)) {
    const style = unquoted(/style\s*=\s*"([^"]*)"/i.exec(attributes)?.[1] || "");
    const [x, y] = [numberIn(styleIn(style, "left")), numberIn(styleIn(style, "top"))];
    const text = plainWords(inside);
    if (text && [x, y].every(Number.isFinite) && nodes.length < FILE_LIMITS.things) {
      nodes.push(sticky({ key: `h${nodes.length}`, x, y, width: numberIn(styleIn(style, "width"), NOTE),
        height: numberIn(styleIn(style, "height"), NOTE) },
        text, colorOf(styleIn(style, "background-color") || styleIn(style, "background"))));
    }
  }
  return nodes;
}

function readMural(html, text) {
  const hidden = [...html.matchAll(/data-[a-z-]+\s*=\s*"([^"]{2,})"/gi)].slice(0, 200).map(([, value]) => readJson(unquoted(value))
    ?? (/^[A-Za-z0-9+/=]{40,}$/.test(value) ? readJson(decoded(value)) : null)).filter(value => value && typeof value === "object");
  const nodes = looseNodes([...hidden, readJson(text)]);
  const found = nodes.length ? nodes : placedBoxes(html);
  const words = found.length ? [] : plainWords(html || text).split(/\n+/).map(line => line.trim()).filter(Boolean);
  return { name: "Mural", problems: words.length ? ["места в буфере нет, стикеры стоят рядами"] : [],
    pages: [{ title: "Из Mural", edges: [], nodes: words.length ? notesOf([words]) : found }] };
}

function decoded(letters) {
  try {
    return new TextDecoder().decode(bytesOf(letters));
  } catch {
    return "";
  }
}

// Rows of words -> stickies: every row of a file of Miro is a row of the board; one long row is folded.
export function notesOf(rows) {
  const isOne = rows.length === 1;
  const across = isOne ? Math.ceil(Math.sqrt(rows[0].length)) : Infinity;
  return rows.flatMap((row, down) => row.map((text, place) => ({ text: plainWords(text), column: isOne ? place % across : place,
    line: isOne ? Math.floor(place / across) : down }))).filter(({ text }) => text).slice(0, FILE_LIMITS.things)
    .map(({ text, column, line }, index) => sticky({ key: `c${index}`, x: column * (NOTE + GAP), y: line * (NOTE + GAP), width: NOTE,
      height: NOTE }, text));
}

// ---------------------------------------------------------------- the ways in

export const isBoardClip = (html, text = "") => html.length < LONGEST && (MIRO.test(html) || FIGMA.test(html)
  || (/\bmural\b/i.test(html.slice(0, 20000)) && /data-|mural\.co/i.test(html)) || (/"murally|"mural/i.test(text.slice(0, 2000))
    && !!readJson(text)));

// -> { name, pages, problems } or null when these are not things of another board.
export async function readClip(html, text = "") {
  if (!isBoardClip(html, text)) {
    return null;
  }
  const [miro, fig] = [MIRO.exec(html), FIGMA.exec(html)];
  const read = miro ? readMiro(miro[1]) : fig ? figPage(await readFig(bytesOf(fig[1]))) : readMural(html, text);
  if (!read.pages.some(page => page.nodes.length || page.edges.length)) {
    throw new Error(`в буфере ${read.name} нет вещей, которые мы читаем. Сохраните доску как PDF и загрузите его`);
  }
  return read;
}

// A .jam: of FigJam (its own data inside) or of Google Jamboard (its form is not described anywhere: pages, places and words are looked
// for).
export async function readJam(bytes) {
  if (String.fromCharCode(...bytes.subarray(0, 4)) === "fig-") {
    return figPage(await readFig(bytes));
  }
  if (bytes[0] === 0x7b) {
    const link = readJson(new TextDecoder().decode(bytes.subarray(0, 100000)));
    if (link?.url || link?.doc_id) {
      throw new Error("это только ярлык на доску Google. Скачайте её как PDF и загрузите его");
    }
  }
  const entries = await unzip(bytes);
  const own = [...entries.keys()].find(name => /\.fig$/i.test(name));
  if (own) {
    return figPage(await readFig(await entries.get(own).bytes()));
  }
  const inner = [...entries.keys()].find(name => /\.pdf$/i.test(name));
  if (inner) {
    const { pages, missed } = await readPdfBoard(await entries.get(inner).bytes());
    return { name: "Jamboard", pages, problems: missed.map(name => `не перенеслось: ${name}`) };
  }
  const pages = [];
  for (const name of [...entries.keys()].filter(entry => /\.json$/i.test(entry)).sort().slice(0, FILE_LIMITS.pages)) {
    const nodes = looseNodes(readJson(await entries.get(name).text()));
    if (nodes.length) {
      pages.push({ title: `Страница ${pages.length + 1}`, nodes, edges: [] });
    }
  }
  if (!pages.length) {
    throw new Error("в файле .jam не нашлось ни страниц, ни стикеров. Скачайте доску как PDF и загрузите его");
  }
  return { name: "Jamboard", pages, problems: [] };
}
