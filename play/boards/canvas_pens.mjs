// Pens that remember their looks, an eraser that takes a part of a stroke, a smart pen that knows a sticky and a scribble.
import { boundsOf, growBounds, holdsPoint, routeConnector } from "./shared/geometry.mjs";
import { isContainer, isSolid } from "./shared/objects.mjs";
import { cutChanges, cutStroke, hostOf, pinChanges } from "./shared/pinned_strokes.mjs";
import { isScribble, isStickySign } from "./shared/recognise.mjs";
import { STICKY_SIZES } from "./tool_look.mjs";
import { element, iconButton, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { strongColor } from "./shared/colors.mjs";

const KEY = "boards.pens";
const SLOTS = 3;
const PEN_NAMES = { pen: "карандаша", marker: "маркера", smart: "умного карандаша" };
const STEP_OF_WIPE = 4;     // pixels between two places of the eraser, so a fast hand leaves no islands

// ---------------------------------------------------------------- remembered looks, of this person on this computer

function readPens() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}

const savePens = (tool, looks) => localStorage.setItem(KEY, JSON.stringify({ ...readPens(), [tool]: looks }));

export function penPresets(screen) {
  const { tools, view } = screen;
  const { tool } = tools;
  const looks = (readPens()[tool] || []).slice(0, SLOTS);
  const now = tools.options[tool];
  const show = () => screen.showTool();
  const isNow = look => look.color === now.color && look.lineWidth === now.lineWidth;
  const forget = index => {
    savePens(tool, looks.filter((_, place) => place !== index));
    show();
  };
  const slot = (look, index) => element("span", { class: "ownswatch penslot" }, element("button", { type: "button", class: "tool",
    "data-preset": index, title: `Взять ${index + 1}-й вид ${PEN_NAMES[tool]}`, "aria-label": `Взять ${index + 1}-й вид ${PEN_NAMES[tool]}`,
    "aria-pressed": String(isNow(look)), onclick: event =>
      (isNow(look) ? openMenu(event.currentTarget, [{ name: "preset_drop", icon: "trash",
      label: "Забыть этот вид", run: () => forget(index) }]) : tools.setTool(tool, look)) },
  element("span", { class: "stroke", style: `height:${Math.min(16, Math.max(2, look.lineWidth))}px;background:${strongColor(look.color, view.theme)}` })),
  element("button", { type: "button", class: "dropcolor", title: "Забыть этот вид", "aria-label": `Забыть ${index + 1}-й вид`,
    "data-preset-drop": index,
    onclick: () => forget(index) }, "×"));
  return element("div", { class: "penslots", role: "group", "aria-label": `Запомненные виды ${PEN_NAMES[tool]}` }, looks.map(slot),
    looks.length < SLOTS ? iconButton("plus", "Запомнить этот цвет и толщину", () => {
      savePens(tool, [...looks, { color: now.color, lineWidth: now.lineWidth }]);
      show();
    }, { class: "tool", "data-preset": "add" }) : null);
}

const WIPES = [[0, "Стирать штрих целиком"], [6, "Стирать часть: тонко"], [14, "Стирать часть: средне"], [30, "Стирать часть: широко"]];

export const eraserSizes = tools => element("div", { class: "row5 wipes" },
  WIPES.map(([width, label]) => element("button", { type: "button",
  class: "tool", title: label, "aria-label": label, "data-option": `wipe_${width}`,
    "aria-pressed": String((tools.options.eraser?.width || 0) === width),
  onclick: () => tools.setTool("eraser", { width }) },
    width ? element("span", { class: "wipe", style: `width:${width}px;height:${width}px` })
    : icon("eraser", 20))));

// ---------------------------------------------------------------- the hands

export const withCanvasPens = Base => class extends Base {
  nested(ids, objects) {
    return [...super.nested(ids, objects), ...pinChanges(ids, objects)];
  }

  place(object) {
    const host = object.type === "pen" ? hostOf(object, this.store.objects) : null;
    super.place(host ? { ...object, pinnedTo: host.id } : object);
  }

  // A quick hand skips places between two moves: the way between them is walked in small steps, so no crossed stroke stays.
  wipeWhole(start) {
    const wiping = super.beginErase(start);
    let last = start.world;
    return { ...wiping, move: point => {
      const steps = Math.min(200, Math.max(1, Math.ceil(Math.hypot(point.world[0] - last[0], point.world[1] - last[1])
        * this.view.camera.zoom / STEP_OF_WIPE)));
      for (let i = 1; i <= steps; i++) {
        wiping.move({ ...point, world: last.map((from, axis) => from + (point.world[axis] - from) * i / steps) });
      }
      last = point.world;
    } };
  }

  beginErase(start) {
    const width = this.options.eraser?.width || 0;
    if (!width) {
      return this.wipeWhole(start);
    }
    const radius = width / this.view.camera.zoom;
    const places = [start.world];
    const pieces = new Map();   // id of a stroke -> the changes that leave its rest
    const wipe = world => {
      const [fromX, fromY] = places.at(-1);
      const steps = Math.max(1, Math.ceil(Math.hypot(world[0] - fromX, world[1] - fromY) * this.view.camera.zoom / STEP_OF_WIPE));
      for (let i = 1; i <= steps; i++) {
        places.push([fromX + (world[0] - fromX) * i / steps, fromY + (world[1] - fromY) * i / steps]);
      }
      const area = growBounds({ x: Math.min(...places.map(([left]) => left)), y: Math.min(...places.map(([, top]) => top)), width: 0,
        height: 0 }, radius);
      area.width = Math.max(...places.map(([left]) => left)) - area.x + radius;
      area.height = Math.max(...places.map(([, top]) => top)) - area.y + radius;
      for (const stroke of this.strokes) {
        const bounds = growBounds(boundsOf(stroke), (stroke.lineWidth || 4) / 2);
        const isNear = bounds.x <= area.x + area.width && area.x <= bounds.x + bounds.width && bounds.y <= area.y + area.height
          && area.y <= bounds.y + bounds.height;
        const rest = isNear || stroke.angle ? cutStroke(stroke, places, radius) : null;
        rest && pieces.set(stroke.id, cutChanges(stroke, rest));
      }
      this.store.preview([...pieces.values()].flat());
      this.wiper = { x: world[0], y: world[1], radius };
      this.view.invalidate();
    };
    this.strokes = [...this.store.objects.values()].filter(object => object.type === "pen" && !object.locked);
    const finish = () => {
      this.wiper = null;
      this.store.dropPreview();
      pieces.size && this.store.edit([...pieces.values()].flat());
    };
    return { move: ({ world }) => wipe(world), finish, click: ({ world }) => {
      wipe(world);
      finish();
    }, cancel: () => {
      this.wiper = null;
      this.store.dropPreview();
    } };
  }

  draw(context) {
    super.draw(context);
    if (this.wiper) {
      const { view, wiper } = this;
      const [x, y] = view.toScreen(wiper.x, wiper.y);
      context.setLineDash([]);
      context.strokeStyle = view.theme.muted;
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(x - view.left, y - view.top, wiper.radius * view.camera.zoom, 0, Math.PI * 2);
      context.stroke();
    }
  }

  // A square with a cut corner is a sticky; a scribble over things takes them away. The rest is the usual smart pen.
  beginSmart(start) {
    const action = super.beginSmart(start);
    const finish = point => {
      const { points } = this.stroke;
      const sign = isStickySign(points);
      if (sign) {
        this.stroke = null;
        const { width, height } = STICKY_SIZES.medium;
        const side = Math.max(sign.width, sign.height);
        const middle = [sign.x + sign.width / 2, sign.y + sign.height / 2];
        // As large as it was drawn, never smaller than a sticky one can read.
        this.create("sticky", middle, { width: Math.max(width * 0.6, Math.round(side)), height: Math.max(height * 0.6, Math.round(side)) });
        return;
      }
      const crossed = isScribble(points) ? this.crossedOut(points) : [];
      if (crossed.length) {
        this.stroke = null;
        this.store.edit(crossed.map(id => ({ id, set: { deleted: true } })));
        this.emit("removed", { count: crossed.length });
        return;
      }
      action.finish(point);
    };
    return { ...action, finish, click: finish };
  }

  crossedOut(points) {
    const { objects } = this.store;
    const inside = object => {
      if (object.type === "connector") {
        const route = routeConnector(object, objects);
        const [x, y] = route ? route.points[Math.floor(route.points.length / 2)] : [];
        return route && points.some(point => Math.hypot(point[0] - x, point[1] - y) < 30);
      }
      if (!isSolid(object) || isContainer(object)) {
        return false;
      }
      const bounds = boundsOf(object);
      const on = points.filter(point => holdsPoint(bounds, point[0], point[1]));
      const across = on.length ? (Math.max(...on.map(point => point[0])) - Math.min(...on.map(point => point[0]))) / Math.max(1,
        bounds.width) : 0;
      return on.length > points.length * 0.5 && across > 0.4;
    };
    return this.view.layers().filter(object => !object.locked && object.type !== "comment" && inside(object)).map(object => object.id);
  }
};

