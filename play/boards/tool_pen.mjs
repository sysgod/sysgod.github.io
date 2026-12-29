// Pens that do more than draw: rough strokes become clean shapes, a loop chooses what is inside it.
import { createObject, isContainer, isSolid, topLayer } from "./shared/objects.mjs";
import { boundsOf, centerOf, growBounds, holdsPoint, turnedBounds } from "./shared/geometry.mjs";
import { recognise } from "./shared/recognise.mjs";
import { preferences } from "./preferences.mjs";

const LOOP_STEPS = 10;
const PRECISE_SHARE = 0.9;
const END_REACH = 24;   // a hand stops a little short of the thing it draws a line to
export const PEN_TOOLS = ["pen", "marker", "smart", "eraser", "lasso"];

function isInside(points, x, y) {
  let isIn = false;
  for (let i = 0, before = points.length - 1; i < points.length; before = i++) {
    const [fromX, fromY] = points[i];
    const [toX, toY] = points[before];
    if ((fromY > y) !== (toY > y) && x < (toX - fromX) * (y - fromY) / (toY - fromY) + fromX) {
      isIn = !isIn;
    }
  }
  return isIn;
}

// How much of a box lies inside the loop, by a grid of points.
function shareInside(points, { x, y, width, height }) {
  let inside = 0;
  for (let i = 0; i < LOOP_STEPS; i++) {
    for (let j = 0; j < LOOP_STEPS; j++) {
      inside += isInside(points, x + width * (i + 0.5) / LOOP_STEPS, y + height * (j + 0.5) / LOOP_STEPS) ? 1 : 0;
    }
  }
  return inside / LOOP_STEPS ** 2;
}

export const withPens = Base => class extends Base {
  // What cannot be understood stays the drawing it is, so nothing drawn is ever lost.
  beginSmart(start) {
    const action = this.beginStroke(start);
    const finish = () => {
      const { points, color, lineWidth } = this.stroke;
      const found = recognise(points);
      if (!found) {
        this.stroke.tool = "pen";
        action.finish();
        return;
      }
      this.stroke = null;
      const z = topLayer(this.store.objects.values()) + 1;
      if (found.kind === "shape") {
        const { kind: _, ...place } = found;
        const box = Object.fromEntries(Object.entries(place).map(([name, value]) => [name, name === "shape" ? value : Math.round(value)]));
        this.place(createObject("shape", { ...box, color: "white", strokeColor: color, lineWidth: Math.min(12, lineWidth), z }));
        return;
      }
      this.store.add([this.lineBetween(found, { color, lineWidth, z })]);
    };
    return { ...action, finish, click: finish };
  }

  // The ends of a drawn line take hold of the things they reach.
  lineBetween({ kind, from, to }, look) {
    const end = (name, point, except) => {
      const reach = END_REACH / this.view.camera.zoom;
      const object = this.view.layers().filter(other => isSolid(other) && other.id !== except
        && other.type !== "pen" && !isContainer(other)
        && holdsPoint(growBounds(turnedBounds(other), reach), ...point)).pop();
      return object ? { [`${name}Id`]: object.id }
        : { [`${name}X`]: Math.round(point[0]), [`${name}Y`]: Math.round(point[1]) };
    };
    const first = end("from", from, "");
    return createObject("connector", { ...look, style: "straight", toEnd: kind === "arrow" ? "arrow" : "none", fromEnd: "none", ...first,
      ...end("to", to, first.fromId || "") });
  }

  beginLasso(start) {
    const points = [start.world];
    const isCaught = object => (preferences.get("isPrecise") ? shareInside(points, boundsOf(object)) >= PRECISE_SHARE
      : isInside(points, ...centerOf(boundsOf(object))));
    const find = () => this.view.layers().filter(object => object.type !== "comment" && object.type !== "connector" && !object.locked
      && isCaught(object)).map(object => object.id);
    return {
      move: ({ world }) => {
        points.push(world);
        this.stroke = { points: [...points, points[0]], color: "blue", tool: "marker", lineWidth: 2 };
        this.view.invalidate();
      },
      finish: () => {
        this.stroke = null;
        const ids = find();
        this.setTool("select");
        this.select(ids);
        if (!ids.length) {
          this.emit("hint", { text: "В петлю ничего не попало" });
        }
      },
      cancel: () => {
        this.stroke = null;
      },
    };
  }
};
