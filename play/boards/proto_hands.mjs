// What a hand does with a prototype on the board: puts one, adds screens and parts, leads a part to a screen, turns a sketch into a
// prototype and back.
import { cellsOf, PARTS } from "./shared/proto_parts.mjs";
import { DEVICES, lettersOf, viewOf } from "./shared/proto_devices.mjs";
import { copyScreenChanges, makePrototype, makeScreen, moveScreenChanges, removeScreenChanges, screenChanges, shapeChanges, usualPart } from "./shared/proto_make.mjs";
import { READY_SCREENS } from "./shared/proto_ready.mjs";
import { orderByLinks, partsOfScreen, screensOf, settlePrototype } from "./shared/proto_screens.mjs";
import { prototypeOf } from "./shared/proto_skins.mjs";
import { fromSketch, toSketch } from "./shared/proto_wire.mjs";
import { boardAfter } from "./shared/deck_slides.mjs";
import { boundsOf, touches, uniteBounds } from "./shared/geometry.mjs";
import { freePlace } from "./shared/layout.mjs";
import { changeFor, createObject, joinChanges, topLayer } from "./shared/objects.mjs";
import { element, openMenu, toast } from "./dom.mjs";
import { paintSlide } from "./slide_picture.mjs";

const EDGES = { top_bar: "top", tab_bar: "low", game_tabs: "low", shade: "all", tabs: "" };
const FACE_WIDTH = 220;

export const mayChange = (store, prototype) => store.canEdit && !!prototype && !prototype.locked;
export const screenOf = (store, object) => (object?.type === "screen" ? object : object?.type === "part" ? store.objects.get(object.frame) || null : null);

// ---------------------------------------------------------------- a whole prototype

export function putMade(screen, given, near = null) {
  const { store, tools, view } = screen;
  const made = makePrototype(given);
  const [x, y] = tools.freePoint("prototype", made.prototype, near);
  const [right, down] = [Math.round(x - made.prototype.width / 2), Math.round(y - made.prototype.height / 2)];
  const layer = topLayer(store.objects.values()) + 1;
  store.edit(made.objects.map(object => changeFor({ ...object, x: object.x + right, y: object.y + down, z: (object.z || 0) + layer })), { isStep: true });
  tools.setTool("select");
  tools.select([made.prototype.id], { isAlone: true });
  view.flyTo(view.cameraFor(boundsOf(store.objects.get(made.prototype.id)), { margin: 40, largest: 1 }));
  return made.prototype.id;
}

// ---------------------------------------------------------------- screens

// Small pictures of the ready screens; run(name). They are drawn by the same lines as on the board.
export function chooseReady(anchor, prototype, run) {
  return openMenu(anchor, Object.entries(READY_SCREENS).map(([name, { label }]) => {
    const canvas = element("canvas", { width: FACE_WIDTH, height: FACE_WIDTH * 2, "aria-hidden": "true" });
    const home = { ...(prototype || createObject("prototype", { skin: "game" })), hidesLinks: true };
    const { screen, parts } = makeScreen({ ready: name, device: "phone" }, { prototype: home.id });
    paintSlide(canvas, screen, new Map([home, screen, ...parts].map(object => [object.id, object])), { picture: () => null, things: parts });
    return element("button", { type: "button", class: "readyscreen", role: "menuitem", "data-ready": name, onclick: () => {
      document.querySelector(".menu")?.remove();
      run(name);
    } }, canvas, element("span", {}, label));
  }), { className: "readyscreens" });
}

export function addScreen({ store, tools }, prototype, given, after = "end") {
  try {
    const { screen, changes } = screenChanges(prototype, store.objects, given, after);
    store.edit(changes, { isStep: true });
    tools.select([screen.id], { isAlone: true });
    return screen.id;
  } catch (error) {
    toast(error.message, { isBad: true });
    return "";
  }
}

const step = ({ store }, changes) => store.edit(changes, { isStep: true });

export function copyScreen(screen, object) {
  const { store, tools } = screen;
  const made = copyScreenChanges(store.objects.get(object.frame), store.objects, object);
  step(screen, made.changes);
  tools.select([made.screen.id], { isAlone: true });
  return made.screen.id;
}

export const shapeIt = (screen, object, given) => step(screen, shapeChanges(screen.store.objects.get(object.frame), object, screen.store.objects, given));
export const moveIt = (screen, object, after) => step(screen, moveScreenChanges(screen.store.objects.get(object.frame), screen.store.objects, object, after));

export function removeIt(screen, object) {
  const { store } = screen;
  step(screen, removeScreenChanges(store.objects.get(object.frame), store.objects, object));
  const last = store.undoSteps.at(-1);
  toast("Экран убран", { action: "Вернуть", onAction: () => store.undoOnly(last) });
}

export function layOut(screen, prototype, { isFree, byLinks = false }) {
  const { objects } = screen.store;
  const first = [...(isFree === undefined ? [] : [{ id: prototype.id, set: { isFree: isFree || null } }]), ...(byLinks ? orderByLinks(prototype, objects) : [])];
  const next = boardAfter(first, objects);
  step(screen, joinChanges([...first, ...settlePrototype(next.get(prototype.id), next)]));
}

// ---------------------------------------------------------------- parts

// The screen a new part goes to: the chosen one, the one that holds the chosen part, else the one in the middle of what is seen.
export function screenForNew({ store, tools, view }) {
  const [chosen] = tools.selected;
  const own = screenOf(store, chosen);
  if (own) {
    return own;
  }
  const { x, y, width, height } = view.visibleArea;
  const all = chosen?.type === "prototype" ? screensOf(chosen, store.objects) : [...store.objects.values()].filter(object => object.type === "screen");
  const away = screen => Math.hypot(screen.x + screen.width / 2 - x - width / 2, screen.y + screen.height / 2 - y - height / 2);
  return all.filter(screen => chosen?.type === "prototype" || touches(boundsOf(screen), { x, y, width, height })).sort((first, second) =>
    away(first) - away(second))[0] || null;
}

function freeSpot(sheet, others, size, letters) {
  const step = 8 * letters;
  const x = sheet.x + (sheet.width - size.width) / 2;
  const high = Math.min(sheet.height, viewOf(sheet).height);
  for (let y = sheet.y + step * 2; y + size.height <= sheet.y + high; y += step) {
    if (!others.some(other => touches(boundsOf(other), { x, y, ...size }, step / 2))) {
      return y;
    }
  }
  return sheet.y + (high - size.height) / 2;
}

export function partFor(sheet, name, objects, point = null) {
  const letters = lettersOf(sheet);
  const usual = usualPart(name, letters);
  const edge = EDGES[name];
  const others = partsOfScreen(sheet, objects);
  const size = { width: edge === undefined ? Math.min(usual.width, sheet.width) : sheet.width, height: edge === "all" ? sheet.height : usual.height };
  const x = edge === undefined && point ? Math.max(sheet.x, Math.min(sheet.x + sheet.width - size.width, point[0] - size.width / 2))
    : sheet.x + (sheet.width - size.width) / 2;
  const y = edge === "all" ? sheet.y : point ? Math.max(sheet.y, Math.min(sheet.y + sheet.height - size.height, point[1] - size.height / 2))
    : edge === "top" ? sheet.y : edge === "low" ? sheet.y + sheet.height - size.height : freeSpot(sheet, others, size, letters);
  return createObject("part", { ...usual, ...size, x: Math.round(x), y: Math.round(y), frame: sheet.id, z: topLayer(objects.values()) + 1 });
}

export function addPart(screen, name, { point = null, more = {} } = {}) {
  const { store, tools } = screen;
  const holds = object => object.type === "screen" && point[0] >= object.x && point[1] >= object.y && point[0] <= object.x + object.width
    && point[1] <= object.y + object.height;
  const sheet = point ? [...store.objects.values()].find(holds) : screenForNew(screen);
  if (!sheet) {
    toast(point ? "Часть кладут на экран прототипа" : "Сначала выберите экран прототипа", { isBad: true });
    return "";
  }
  if (!mayChange(store, store.objects.get(sheet.frame) || sheet)) {
    toast("Прототип под замком. Сначала снимите замок", { isBad: true });
    return "";
  }
  const part = { ...partFor(sheet, name, store.objects, point), ...more };
  store.edit([changeFor(part)], { isStep: true });
  tools.setTool("select");
  tools.select([part.id], { isAlone: true });
  return part.id;
}

// ---------------------------------------------------------------- links

export function goalChanges(part, goal, index = -1) {
  if (index < 0) {
    return [{ id: part.id, set: { goTo: goal || null } }];
  }
  const items = (part.partItems || []).map((_, place) => (place === index ? goal : part.goItems?.[place] || ""));
  return [{ id: part.id, set: { goItems: items.some(Boolean) ? items : null } }];
}

// The hand of a chosen part: pulled over a screen, it leads there. An entry of a menu has a hand of its own.
const HAND_AWAY = 46;
export function linkHands(tools, part) {
  if (part.type !== "part" || !prototypeOf(part, tools.store.objects) || part.locked) {
    return [];
  }
  const { view, store } = tools;
  const { zoom } = view.camera;
  const cells = cellsOf(part);
  const spots = cells.length && PARTS[part.piece].cells !== "dots" ? cells.map((cell, index) => ({ index, x: cell.x + cell.width / 2,
    y: cell.y + cell.height, isShown: (part.partItems || [])[index] && cell.width * zoom > 26 && cell.height * zoom > 14 })).filter(spot => spot.isShown) : [];
  const [right, middle] = view.toScreen(part.x + part.width, part.y + part.height / 2);
  const whole = { x: right + HAND_AWAY, y: middle, index: -1 };
  return [whole, ...spots.map(spot => {
    const [x, y] = view.toScreen(spot.x, spot.y);
    return { x, y: y + 12, index: spot.index };
  })].map(({ x, y, index }) => ({ x, y, isLink: true, cursor: "crosshair", begin: () => {
    const goalAt = world => [...store.objects.values()].find(object => object.type === "screen" && object.id !== part.frame
      && world[0] >= object.x && world[1] >= object.y && world[0] <= object.x + object.width && world[1] <= object.y + object.height
      && prototypeOf(object, store.objects)?.id === prototypeOf(part, store.objects).id);
    return {
      move: ({ world }) => {
        tools.linkDraft = { from: view.toWorld(x, y), to: world, goal: goalAt(world) || null };
        view.invalidate();
      },
      finish: ({ world }) => {
        const goal = goalAt(world);
        tools.linkDraft = null;
        view.invalidate();
        if (goal) {
          store.edit(goalChanges(store.objects.get(part.id) || part, goal.id, index));
          toast(`Ведёт на «${goal.text || "экран"}»`, { action: "Смотреть", onAction: () => tools.screen.playPrototype?.(goal.frame, part.frame) });
        } else {
          tools.emit("hint", { text: "Отпустите над экраном, на который ведёт эта часть" });
        }
      },
      cancel: () => {
        tools.linkDraft = null;
        view.invalidate();
      },
    };
  } }));
}

// Painted over the board: the hands themselves and the line that is being pulled.
export function paintLinks(context, { tools, view, store }) {
  const [part] = tools.selected;
  const { accent } = view.theme;
  context.save();
  if (tools.linkDraft) {
    const { from, to, goal } = tools.linkDraft;
    const [[startX, startY], [endX, endY]] = [from, to].map(point => [(point[0] - view.camera.x) * view.camera.zoom, (point[1] - view.camera.y) * view.camera.zoom]);
    context.strokeStyle = accent;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(startX, startY);
    context.bezierCurveTo(startX + 60, startY, endX - 60, endY, endX, endY);
    context.stroke();
    if (goal) {
      context.lineWidth = 4;
      context.strokeRect((goal.x - view.camera.x) * view.camera.zoom, (goal.y - view.camera.y) * view.camera.zoom, goal.width * view.camera.zoom,
        goal.height * view.camera.zoom);
    }
  }
  if (tools.selection.size === 1 && part?.type === "part" && store.canEdit && !tools.editing && !tools.action) {
    for (const { x, y, isLink } of tools.handles("mouse")) {
      if (isLink) {
        const [centerX, centerY] = [x - view.left, y - view.top];
        context.fillStyle = accent;
        context.strokeStyle = "#ffffff";
        context.lineWidth = 2;
        context.beginPath();
        context.arc(centerX, centerY, 10, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        context.beginPath();
        context.moveTo(centerX - 4, centerY);
        context.lineTo(centerX + 4, centerY);
        context.moveTo(centerX + 1, centerY - 3.5);
        context.lineTo(centerX + 4.5, centerY);
        context.lineTo(centerX + 1, centerY + 3.5);
        context.stroke();
      }
    }
  }
  context.restore();
}

// ---------------------------------------------------------------- a sketch and back

function putBeside(screen, objects) {
  const { store, tools, view } = screen;
  const place = freePlace(store.objects);
  const layer = topLayer(store.objects.values()) + 1;
  const made = objects.map((object, index) => (object.type === "connector" ? { ...object, z: layer + index }
    : { ...object, x: object.x + place.x, y: object.y + place.y, z: layer + index }));
  step(screen, made.map(changeFor));
  tools.setTool("select");
  const frames = made.filter(object => object.type === "frame");
  tools.select(frames.map(frame => frame.id), { isAlone: true });
  view.flyTo(view.cameraFor(uniteBounds(frames.map(boundsOf)), { margin: 40, largest: 1 }));
}

export function sketchOut(screen, prototype) {
  const made = toSketch(prototype, screen.store.objects);
  if (!made.length) {
    toast("В прототипе ещё нет экранов");
    return;
  }
  putBeside(screen, made);
  toast("Набросок рядом, прототип остался", { action: "Убрать набросок", onAction: () => screen.store.undo() });
}

export function sketchIn(screen, chosen) {
  const read = fromSketch(chosen, screen.store.objects);
  if (!read?.screens.some(entry => entry.parts.length)) {
    toast("Здесь не из чего сделать экран: выберите рамку или телефон с фигурами", { isBad: true });
    return;
  }
  putMade(screen, { ...read, title: chosen.find(object => object.type === "frame")?.text || "Прототип", look: { skin: "plain" } });
  toast("Прототип рядом, набросок остался");
}

// What can be a sketch of screens: frames with shapes, or devices and their pieces.
export function isSketch(chosen, objects) {
  const bodies = ["phone", "tablet", "browser", "laptop", "monitor"];
  return chosen.length > 0 && chosen.every(object => ["frame", "shape", "text", "picture", "sticky"].includes(object.type))
    && (chosen.some(object => bodies.includes(object.shape)) || (chosen.every(object => object.type === "frame" && objects.get(object.frame)?.type !== "deck")
      && [...objects.values()].some(object => object.type === "shape" && chosen.some(frame => frame.id === object.frame))));
}
export const deviceList = Object.entries(DEVICES).map(([name, { label }]) => ({ name, label }));
