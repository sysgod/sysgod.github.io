// New objects: by a press, by a drag, by a stroke of the pen; uploaded pictures; free room near a point.
import { BOARD_RULES, changeFor, createObject, DEFAULTS, isSolid, topLayer } from "./shared/objects.mjs";
import { boundsOf, holds, simplifyStroke, touches } from "./shared/geometry.mjs";
import { frameAt } from "./shared/layout.mjs";
import { layPictures } from "./pictures.mjs";
import { HANDLE_REACH } from "./tool_handles.mjs";
import { EDITABLE } from "./tool_text.mjs";

const SMALLEST_SIDE = 20;
const STROKE_NUMBERS = 6000;
const FREE_RINGS = 40;
const EVEN_PRESSURE = 6;   // a pen without a sensor says the same number all the way
export const boxBetween = (x, y, toX, toY) => (
  { x: Math.min(x, toX), y: Math.min(y, toY), width: Math.abs(toX - x), height: Math.abs(toY - y) });
export const rounded = bounds => Object.fromEntries(Object.entries(bounds).map(([name, value]) => [name, Math.round(value)]));

export const withCreation = Base => class extends Base {
  create(type, [x, y], fields = {}, { isTyped = true } = {}) {
    if (!this.store.canEdit) {
      return null;
    }
    const scale = type === "text" ? 1 : 0;
    const known = this.options[type] || {};
    const size = { width: fields.width || known.width || DEFAULTS[type].width,
      height: fields.height || known.height || DEFAULTS[type].height };
    const object = createObject(type, {
      ...known, ...fields, ...size, x: Math.round(x - (scale ? 0 : size.width / 2)), y: Math.round(y - size.height / 2),
        z: topLayer(this.store.objects.values()) + 1,
    });
    this.place(object);
    this.setTool("select");
    this.select([object.id]);
    if (isTyped && EDITABLE.includes(type)) {
      this.edit(object.id, { isNew: true });
    }
    return object;
  }

  // Uploaded pictures appear together: one undo takes all of them back. Several look for free room near the point.
  addPictures(pictures, point = null) {
    if (!this.store.canEdit || !pictures.length) {
      return;
    }
    const { places, ...block } = layPictures(pictures, BOARD_RULES.gap);
    const [middleX, middleY] = point && pictures.length === 1 ? point : this.freePoint("picture", block, point);
    const layer = topLayer(this.store.objects.values());
    const objects = pictures.map(({ file, name, url, credit }, index) => {
      const { x, y, width, height } = places[index];
      const object = createObject("picture", { file, name, ...(url ? { url } : {}), ...(credit ? { credit } : {}), width, height, z: layer + index + 1,
        x: Math.round(middleX - block.width / 2 + x), y: Math.round(middleY - block.height / 2 + y) });
      const frame = frameAt(boundsOf(object), this.store.objects);
      return frame ? { ...object, frame: frame.id } : object;
    });
    this.store.add(objects);
    this.setTool("select");
    this.select(objects.map(object => object.id), { isAlone: true });
  }

  place(object) {
    const next = new Map(this.store.objects).set(object.id, object);
    if (object.type === "frame") {
      object.order = Math.max(0, ...[...this.store.objects.values()].filter(other => other.type === "frame").map(frame => frame.order || 0))
        + 1;
      const inside = this.membership([...this.store.objects.keys()], next).filter(change => change.set.frame === object.id);
      this.store.edit([changeFor(object), ...inside]);
      return;
    }
    const frame = frameAt(boundsOf(object), this.store.objects, { type: object.type });
    this.store.add([frame ? { ...object, frame: frame.id } : object]);
  }

  beginCreate(start) {
    const { tool } = this;
    const { width: usualWidth = 1, height: usualHeight = 1, size: preset = "free" } = this.options[tool] || {};
    const ratio = tool === "sticky" || (tool === "frame" && preset !== "free") ? usualWidth / usualHeight : 0;
    let box = null;
    return {
      move: ({ world, event }) => {
        box = boxBetween(...start.world, ...world);
        if (event.shiftKey || ratio) {
          const width = Math.max(box.width, box.height * (ratio || 1));
          const height = width / (ratio || 1);
          box = { x: world[0] < start.world[0] ? start.world[0] - width : start.world[0], y: world[1] < start.world[1]
            ? start.world[1] - height : start.world[1], width, height };
        }
        this.marquee = box;
        this.view.invalidate();
      },
      finish: () => {
        const size = rounded(box);
        if (size.width < SMALLEST_SIDE || (size.height < SMALLEST_SIDE && tool !== "text")) {
          this.create(tool, start.world);
          return;
        }
        const height = tool === "text" ? DEFAULTS.text.height : size.height;
        this.create(tool, [tool === "text" ? size.x : size.x + size.width / 2, size.y + height / 2], { width: size.width, height });
      },
      click: ({ world }) => this.create(tool, world),
    };
  }

  beginStroke(start) {
    const { tool, options } = this;
    const { color, lineWidth } = options[tool];
    // Only a pen knows how hard it is pressed; a mouse always says one half. The third number of a point is that pressure.
    const isPen = start.kind === "pen" && tool === "pen";
    const pointOf = event => [...this.view.toWorld(event.clientX, event.clientY), ...(isPen ? [Math.round(event.pressure * 100)] : [])];
    const points = [pointOf(start.event)];
    this.stroke = { points, color, tool, lineWidth };
    const finish = () => {
      this.stroke = null;
      const { zoom } = this.view.camera;
      let tolerance = 0.7 / zoom;
      let kept = simplifyStroke(points, tolerance);
      while (kept.length * 2 > STROKE_NUMBERS) {
        tolerance *= 2;
        kept = simplifyStroke(kept, tolerance);
      }
      const left = Math.min(...kept.map(point => point[0]));
      const top = Math.min(...kept.map(point => point[1]));
      const width = Math.max(1, Math.max(...kept.map(point => point[0])) - left);
      const height = Math.max(1, Math.max(...kept.map(point => point[1])) - top);
      const pressure = kept.map(point => point[2] ?? 50);
      const isPressed = isPen && Math.max(...pressure) - Math.min(...pressure) > EVEN_PRESSURE;
      this.place(createObject("pen", {
        ...rounded({ x: left, y: top, width, height }), pen: tool, color,
          lineWidth: Math.max(1, Math.min(60, Math.round(lineWidth / zoom))),
        points: kept.flatMap(point => [Math.round(point[0] - left), Math.round(point[1] - top)]), ...(isPressed ? { pressure } : {}),
          z: topLayer(this.store.objects.values()) + 1,
      }));
    };
    return {
      move: ({ event }) => {
        const samples = event.getCoalescedEvents?.() || [];
        (samples.length ? samples : [event]).forEach(sample => points.push(pointOf(sample)));
        this.view.invalidate();
      },
      finish, click: finish,
      cancel: () => {
        this.stroke = null;
      },
    };
  }

  // The eraser takes whole strokes of pen and marker and nothing else.
  beginErase(start) {
    const erased = new Set();
    const wipe = world => {
      const stroke = this.view.objectAt(...world, { tolerance: HANDLE_REACH[start.kind], accepts: object => object.type === "pen"
        && !object.locked });
      if (stroke) {
        erased.add(stroke.id);
        this.store.preview([...erased].map(id => ({ id, set: { deleted: true } })));
      }
    };
    const finish = () => {
      this.store.dropPreview();
      this.store.edit([...erased].map(id => ({ id, set: { deleted: true } })));
    };
    return {
      move: ({ world }) => wipe(world), finish,
      click: ({ world }) => {
        wipe(world);
        finish();
      },
      cancel: () => this.store.dropPreview(),
    };
  }

  // The place nearest to the middle of the screen where a thing of this size covers nothing.
  freePoint(type, { width, height } = DEFAULTS[type], near = null) {
    const view = this.view.visibleArea;
    const middle = near || [view.x + view.width / 2, view.y + view.height / 2];
    const taken = [...this.store.objects.values()].filter(object => isSolid(object) && object.type !== "frame").map(boundsOf);
    // Inside a frame or outside of it, but never across its edge or over its title.
    const frames = [...this.store.objects.values()].filter(object => object.type === "frame")
      .map(frame => ({ inside: boundsOf(frame), whole: { ...boundsOf(frame), y: frame.y - 40, height: frame.height + 40 } }));
    const isClear = box => !taken.some(other => touches(other, box, BOARD_RULES.grid / 2))
      && frames.every(({ inside, whole }) => holds(inside, box) || !touches(whole, box));
    const step = BOARD_RULES.grid * 2;
    for (let ring = 0; ring < FREE_RINGS; ring++) {
      for (let across = -ring; across <= ring; across++) {
        for (let down = -ring; down <= ring; down += Math.abs(across) === ring ? 1 : Math.max(1, ring * 2)) {
          const [x, y] = [middle[0] + across * step, middle[1] + down * step];
          if (isClear({ x: x - width / 2, y: y - height / 2, width, height })) {
            return [x, y];
          }
        }
      }
    }
    return middle;
  }
};
