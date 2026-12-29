// A prototype drawn as a plain sketch of shapes, and a sketch that becomes a prototype. The sketch is made of the usual shapes for wireframes
// (wireframes.mjs), so it is changed as any drawing; frames are the screens, lines between them are the links.
import { boundsOf, uniteBounds } from "./geometry.mjs";
import { textHeight } from "./draw.mjs";
import { viewOf } from "./proto_devices.mjs";
import { cellsOf, entriesOf, letterOf } from "./proto_parts.mjs";
import { partsOfScreen, screensOf } from "./proto_screens.mjs";
import { createObject } from "./objects.mjs";

const PLAIN = { button: "button", line_button: "button", big_button: "button", icon_button: "image_box", field: "input", password: "input",
  search: "search", area: "text_area", picker: "dropdown", date: "date_field", check: "checkbox", toggle: "toggle", segments: "switcher",
  chips: "switcher", slider: "slider", stepper: "stepper", rating: "rating", stars: "rating", top_bar: "top_bar", tab_bar: "bottom_bar",
  game_tabs: "bottom_bar", tabs: "tabs", side_menu: "side_menu", menu: "menu_list", table: "wire_table", card: "card_box", message: "bubble",
  picture: "image_box", icon: "image_box", reward: "image_box", round_button: "avatar", avatar: "avatar", video: "video_box", map: "map_box",
  progress: "progress", bar_progress: "progress", spinner: "spinner", counter: "pill", timer: "pill", badge: "pill", toast: "rounded", box: "rounded",
  dots: "pages", ribbon: "rounded", level_map: "map_box", stick: "ellipse", shade: "rectangle" };
// What a shape of a sketch means on a screen.
const MEANS = { button: "button", input: "field", dropdown: "picker", checkbox: "check", radio: "radio", toggle: "toggle", slider: "slider",
  search: "search", image_box: "picture", avatar: "avatar", text_lines: "text", progress: "progress", top_bar: "top_bar", bottom_bar: "tab_bar",
  tabs: "tabs", side_menu: "side_menu", menu_list: "menu", window: "popup", list_item: "list", wire_table: "table", card_box: "card",
  video_box: "video", map_box: "map", date_field: "date", text_area: "area", stepper: "stepper", rating: "rating", spinner: "spinner",
  bubble: "message", switcher: "segments", pages: "dots", keyboard: "box", pill: "badge", rounded: "box", rectangle: "box", ellipse: "box" };
const BODIES = { phone: "phone", tablet: "tablet", browser: "computer", laptop: "computer", monitor: "computer" };
const NO_WORDS = ["image_box", "avatar", "text_lines", "progress", "slider", "rating", "map_box", "pages", "spinner"];
const LETTERS = "#343a40";

// ---------------------------------------------------------------- out: shapes

function shapesOf(part, frame, take) {
  const size = letterOf(part);
  const shape = (kind, box, text, more = {}) => take(createObject("shape", { shape: kind, text: text || "", frame, color: "white", textSize: size,
    textColor: LETTERS, x: Math.round(box.x), y: Math.round(box.y), width: Math.max(4, Math.round(box.width)), height: Math.max(4, Math.round(box.height)),
    ...more }), part);
  const { piece } = part;
  if (piece === "title" || piece === "text" || piece === "text_button") {
    const words = createObject("text", { text: part.text || "", frame, x: part.x, y: part.y, width: part.width, textSize: size, color: LETTERS,
      ...(piece === "text" ? {} : { bold: true }), align: part.align || (piece === "text_button" ? "center" : "left") });
    return take({ ...words, height: textHeight(words) }, part);
  }
  if (piece === "divider") {
    return shape("rectangle", { ...part, y: part.y + part.height / 2, height: 4 }, "", { color: "gray" });
  }
  if (piece === "radio") {
    return cellsOf(part).map((cell, index) => shape("radio", cell, entriesOf(part)[index].text));
  }
  if (["list", "settings"].includes(piece)) {
    return cellsOf(part).map((cell, index) => shape("list_item", cell, entriesOf(part)[index].text));
  }
  if (piece === "goods") {
    return cellsOf(part).map((cell, index) => shape("card_box", cell, [entriesOf(part)[index].text, entriesOf(part)[index].about].filter(Boolean).join(", ")));
  }
  if (piece === "popup") {
    const [, ...buttons] = cellsOf(part);
    shape("rounded", part, part.text, { valign: "top", bold: true });
    return buttons.map((cell, index) => shape("button", cell, entriesOf(part)[index + 1].text, index ? {} : { color: "blue" }));
  }
  if (piece === "picture" && part.file) {
    return take(createObject("picture", { file: part.file, frame, x: part.x, y: part.y, width: part.width, height: part.height }), part);
  }
  const entries = entriesOf(part);
  const words = part.text || entries[part.partValue || 0]?.text || "";
  return shape(PLAIN[piece] || "rounded", part, words, piece === "button" || piece === "big_button" ? { color: "blue", bold: true }
    : piece === "shade" ? { color: "gray", opacity: 0.4 } : {});
}

// -> [objects]: a frame for every screen, its shapes, lines for the links. They stand where `x, y` say, the prototype stays as it is.
export function toSketch(prototype, objects, { x = 0, y = 0, z = 0 } = {}) {
  const made = [];
  const frames = new Map();
  const standsFor = new Map();
  const screens = screensOf(prototype, objects);
  for (const screen of screens) {
    const frame = createObject("frame", { text: screen.text || "", x: screen.x - prototype.x + x, y: screen.y - prototype.y + y, width: screen.width,
      height: screen.height, z: z + made.length, color: "white" });
    frames.set(screen.id, frame);
    made.push(frame);
    const [right, down] = [frame.x - screen.x, frame.y - screen.y];
    for (const part of partsOfScreen(screen, objects).filter(object => object.type === "part")) {
      shapesOf(part, frame.id, object => {
        Object.assign(object, { x: object.x + right, y: object.y + down, z: z + made.length });
        made.push(object);
        standsFor.has(part.id) || standsFor.set(part.id, object);
        return object;
      });
    }
  }
  for (const part of objects.values()) {
    const goals = part.type === "part" ? [part.goTo, ...(part.goItems || [])] : [];
    for (const goal of new Set(goals)) {
      if (frames.has(goal) && standsFor.has(part.id)) {
        made.push(createObject("connector", { fromId: standsFor.get(part.id).id, toId: frames.get(goal).id, style: "curve", color: "blue", z: z + made.length }));
      }
    }
  }
  return made;
}

// ---------------------------------------------------------------- in: a prototype

const holds = (box, thing) => {
  const [x, y] = [thing.x + thing.width / 2, thing.y + thing.height / 2];
  return thing.id !== box.id && x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height;
};

function deviceFor({ width, height }) {
  if (height >= width) {
    return width >= 1000 ? "game" : width >= 640 ? "tablet" : "phone";
  }
  return "computer";
}

function wordsAsPart(object) {
  const size = object.textSize || 24;
  return { part: size >= 22 || object.bold ? "title" : "text", text: object.text, text_size: size, ...(object.align && object.align !== "left"
    ? { align: object.align } : {}) };
}

// Rows of a list drawn one under another are one list of the screen.
function joinRows(parts) {
  const joined = [];
  for (const part of [...parts].sort((first, second) => first.y - second.y || first.x - second.x)) {
    const before = joined.at(-1);
    if (["list", "radio"].includes(part.part) && before?.part === part.part && Math.abs(before.x - part.x) < 24
      && part.y - before.y - before.height < part.height) {
      before.height = part.y + part.height - before.y;
      before.items.push(...part.items);
      before.ids.push(...part.ids);
    } else {
      joined.push(part);
    }
  }
  return joined;
}

function partFor(object, scale, [left, top]) {
  const place = { x: Math.round((object.x - left) * scale), y: Math.round((object.y - top) * scale), width: Math.round(object.width * scale),
    height: Math.round(object.height * scale), ids: [object.id] };
  const words = (object.text || "").trim();
  if (object.type === "text") {
    return { ...wordsAsPart(object), ...place, text_size: Math.round((object.textSize || 24) * scale) };
  }
  if (object.type === "picture") {
    return { part: "picture", file: object.file, ...place };
  }
  if (object.type === "sticky") {
    return { part: "message", text: words, ...place };
  }
  const isSmall = object.height < 90 && object.width < 420;
  const part = ["rounded", "rectangle", "pill"].includes(object.shape) && words && isSmall ? "button" : MEANS[object.shape] || "box";
  const size = object.textSize ? { text_size: Math.round(object.textSize * scale) } : {};
  if (["list", "radio"].includes(part)) {
    return { part, items: [words || "Строка"], ...size, ...place };
  }
  if (part === "popup") {
    return { part, text: words, items: ["close|", "Да", "Нет"], ...size, ...place };
  }
  if (part === "box" && words) {
    return { part: "message", text: words, ...size, ...place };
  }
  return { part, ...(NO_WORDS.includes(object.shape) ? {} : { text: words }), ...size, ...place };
}

// chosen: frames, devices or their pieces as they were chosen on the board. -> { title, screens, links } for makePrototype, or null.
export function fromSketch(chosen, objects) {
  const all = [...objects.values()].filter(object => Number.isFinite(object.width) && !["comment", "connector", "prototype", "screen", "part"].includes(object.type));
  const isBody = object => object.type === "frame" || (object.type === "shape" && Object.hasOwn(BODIES, object.shape));
  const groups = new Set(chosen.map(object => object.group).filter(Boolean));
  let bodies = chosen.filter(isBody);
  // A frame that holds devices is the old kind of a prototype: its devices are the screens.
  const devices = all.filter(object => object.type === "shape" && isBody(object) && (groups.has(object.group)
    || bodies.some(body => body.type === "frame" && object.frame === body.id)));
  bodies = [...new Set([...bodies.filter(body => !devices.some(device => device.frame === body.id)), ...devices])];
  if (!bodies.length) {
    const box = uniteBounds(chosen.filter(object => Number.isFinite(object.width)).map(boundsOf));
    return box ? { title: "Прототип", links: [], screens: [screenFrom({ ...box, id: "", type: "area" }, chosen.filter(object => Number.isFinite(object.width)
      && object.type !== "comment"))] } : null;
  }
  bodies.sort((first, second) => Math.round(first.y / 400) - Math.round(second.y / 400) || first.x - second.x);
  const screens = bodies.map(body => screenFrom(body, all.filter(object => !isBody(object) && (object.frame === body.id
    || (body.group && object.group === body.group) || (!object.frame && holds(body, object)) || (body.type === "shape" && object.frame === body.frame
      && holds(body, object))))));
  const screenIndex = id => bodies.findIndex((body, index) => body.id === id || screens[index].parts.some(part => part.ids.includes(id)));
  for (const line of objects.values()) {
    const [from, to] = line.type === "connector" ? [screenIndex(line.fromId), screenIndex(line.toId)] : [-1, -1];
    if (from >= 0 && to >= 0 && from !== to) {
      const part = screens[from].parts.find(entry => entry.ids.includes(line.fromId));
      const cell = part?.ids.indexOf(line.fromId);
      if (part && ["list", "radio"].includes(part.part)) {
        part.go_items ||= part.items.map(() => "");
        part.go_items[cell] = String(to + 1);
      } else if (part) {
        part.go = String(to + 1);
      }
    }
  }
  // Two screens may have one name, so links name them by order; `ids` was only for the lines.
  screens.forEach(screen => screen.parts.forEach(part => delete part.ids));
  const numbered = screens.map((screen, index) => ({ ...screen, title: screen.title || `Экран ${index + 1}` }));
  return { title: "Прототип", screens: numbered, links: [] };
}

function screenFrom(body, things) {
  const device = body.type === "shape" ? BODIES[body.shape] : deviceFor(body);
  const view = viewOf({ device });
  const scale = view.width / body.width;
  const parts = joinRows(things.map(object => partFor(object, scale, [body.x, body.y])));
  const bar = parts.find(part => part.part === "top_bar" && part.text);
  return { title: (body.type === "frame" ? body.text : "") || bar?.text || "", device, height: Math.round(body.height * scale), parts };
}

