// Pens that do more than draw: rough strokes become clean shapes, a loop chooses what is inside it.
import { createObject, isSolid, topLayer } from "./shared/objects.mjs";
import { boundsOf, centerOf, growBounds, holdsPoint, turnedBounds } from "./shared/geometry.mjs";
import { recognise } from "./shared/recognise.mjs";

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
        && !["frame", "pen", "lanes"].includes(other.type)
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
    const find = () => this.view.layers().filter(object => object.type !== "comment" && object.type !== "connector" && !object.locked
      && isInside(points, ...centerOf(boundsOf(object)))).map(object => object.id);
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
