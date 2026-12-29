// Block "diagrams": how its types and shapes are drawn.
import { fillColor, lettersOn, strongColor } from "./colors.mjs";
import { sidePoint, uniteBounds } from "./geometry.mjs";
import { scriptOf } from "./graph_script.mjs";
import { KIT_FORMS, TAIL } from "./kit_forms.mjs";
import { roundedBox } from "./shapes.mjs";
import { ownForm } from "./svg_shape.mjs";
import { wrapClamped } from "./text.mjs";
import { describeEntity, drawEntity, layoutEntity } from "./widget_entity.mjs";
import { describePool, drawPool, layoutPool } from "./widget_pool.mjs";
import { strokeOf } from "./parts.mjs";

const TITLE = 18;

function layoutDiagram(object) {
  const isInner = !!object.node;
  const height = isInner ? 32 : 44;
  const size = isInner ? 16 : TITLE;
  return { width: object.width, height: object.height, spots: [{ kind: "title", key: "title", field: "text", x: object.x + 14,
    y: object.y + 6,
    width: Math.max(20, object.width - 28), height, text: object.text || "", size, bold: true, align: "left",
    lines: wrapClamped(object.text || "", Math.max(20, object.width - 28), size, 1, true) }] };
}

function drawDiagram(object, { theme }, { spots: [title] }) {
  const fill = object.color ? fillColor(object.color) : object.node ? theme.sheet : theme.card;
  const stroke = object.strokeColor ? strongColor(object.strokeColor, theme) : theme.sheetLine;
  const letters = object.textColor ? strongColor(object.textColor, theme) : object.color ? lettersOn(fill) : theme.ink;
  return [{ path: roundedBox(object.x, object.y, object.width, object.height, 10), fill, stroke, strokeWidth: object.lineWidth || 2,
    dash: strokeOf(object, "") },
  { lines: title.lines.map(text => ({ text, x: title.x, y: title.y + title.height / 2 + title.size * 0.36 })), size: title.size, bold: true,
    color: letters, anchor: "start", font: object.font }];
}

// A callout that looks at a thing follows it: the tail ends at the side that is nearer.
export function tailed(object, objects) {
  const target = object.tailTo && objects?.get(object.tailTo);
  if (!target || target.type === "connector" || !Number.isFinite(target.x)) {
    return object;
  }
  const middle = [object.x + object.width / 2, object.y + object.height / 2];
  const away = side => {
    const [x, y] = sidePoint(target, side);
    return Math.hypot(x - middle[0], y - middle[1]);
  };
  const [side] = ["top", "right", "bottom", "left"].sort((first, second) => away(first) - away(second));
  const [x, y] = sidePoint(target, side);
  return { ...object, tailX: x - object.x, tailY: y - object.y };
}

// The tail is a part of the picture: without it a callout would be cut off at its box.
export function withTail(bounds, object, objects) {
  if (!isCallout(object.shape)) {
    return bounds;
  }
  const { tailX, tailY } = tailed(object, objects);
  const [x, y] = Number.isFinite(tailX) && Number.isFinite(tailY) ? [object.x + tailX, object.y + tailY]
    : [object.x + object.width * TAIL[0], object.y + object.height * TAIL[1]];
  return uniteBounds([bounds, { x, y, width: 0, height: 0 }]);
}

export const isCallout = shape => /^callout/.test(shape || "");

const describeDiagram = object => (scriptOf(object) ? scriptOf(object).split("\n") : []);

export const DIAGRAMS_LOOKS = {
  shapes: { ...KIT_FORMS, own: ownForm },
  types: {
    diagram: { layout: layoutDiagram, draw: drawDiagram, describe: describeDiagram, isFreeSize: true },
    entity: { layout: layoutEntity, draw: drawEntity, describe: describeEntity },
    // A callout is drawn anew when the thing it looks at moves.
    shape: { depends: (object, objects) => (object.tailTo ? objects.get(object.tailTo) : undefined) },
    pool: { layout: layoutPool, draw: drawPool, describe: describePool, isFreeSize: true },
  },
};
