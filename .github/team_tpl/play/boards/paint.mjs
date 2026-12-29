// Puts the parts of shared/draw.mjs on a canvas: outlines, words, pictures.
import { dashOf } from "./shared/lines.mjs";
import { stackOf } from "./shared/fonts.mjs";
import { showFont } from "./own_fonts.mjs";

const ALIGNMENTS = { start: "left", middle: "center", end: "right" };
export const SMALLEST_LETTERS = 3.2;
const ANCHOR_SHARE = { start: 0, middle: 0.5, end: 1 };

function paintWords(context, part, alpha) {
  part.font && showFont(part.font);
  context.globalAlpha = (part.opacity ?? 1) * alpha;
  context.fillStyle = part.color;
  context.font = `${part.italic ? "italic " : ""}${part.bold ? "600 " : ""}${part.size}px ${stackOf(part.font)}`;
  context.textAlign = ALIGNMENTS[part.anchor];
  if (part.spacing) {
    context.letterSpacing = `${part.size * part.spacing - context.measureText("0").width}px`;
  } else if (part.fit) {
    // Words of different looks stand side by side: each takes exactly the width the layout gave it.
    const [{ text }] = part.lines;
    context.letterSpacing = `${(part.fit - context.measureText(text).width) / text.length}px`;
  }
  for (const line of part.lines) {
    context.fillText(line.text, line.x, line.y);
    if (part.underline || part.strike) {
      const { width } = context.measureText(line.text);
      const left = line.x - width * ANCHOR_SHARE[part.anchor];
      const thick = Math.max(1, part.size / 14);
      if (part.underline) {
        context.fillRect(left, line.y + part.size * 0.12, width, thick);
      }
      if (part.strike) {
        context.fillRect(left, line.y - part.size * 0.3, width, thick);
      }
    }
  }
  if (part.spacing || part.fit) {
    context.letterSpacing = "0px";
  }
}

// The middle of the picture that fills the whole box.
function coverOf(part, image) {
  const scale = Math.max(part.width / image.width, part.height / image.height);
  const [wide, high] = [part.width / scale / image.width, part.height / scale / image.height];
  return [(1 - wide) / 2, (1 - high) / 2, wide, high];
}

function paintImage(context, part, image) {
  const [left, top, wide, high] = part.isCover ? coverOf(part, image) : part.crop || [0, 0, 1, 1];
  const source = [left * image.width, top * image.height, wide * image.width, high * image.height];
  if (!part.flipX && !part.flipY) {
    context.drawImage(image, ...source, part.x, part.y, part.width, part.height);
    return;
  }
  context.save();
  context.translate(part.x + part.width / 2, part.y + part.height / 2);
  context.scale(part.flipX ? -1 : 1, part.flipY ? -1 : 1);
  context.drawImage(image, ...source, -part.width / 2, -part.height / 2, part.width, part.height);
  context.restore();
}

function shapeOf(part) {
  const shape = new Path2D(part.path);
  if (!part.mirror) {
    return shape;
  }
  const mirrored = new Path2D();
  mirrored.addPath(shape, new DOMMatrix(part.mirror));
  return mirrored;
}

// Paints the parts of one object. zoom only decides what is too small to be seen. alpha: the object itself may be see-through.
export function paintParts(context, parts, { zoom, pictures, smallest = SMALLEST_LETTERS, alpha = 1 }) {
  for (const part of parts) {
    // near: only when the board is that close, far: only when it is farther away.
    if (zoom < part.near || zoom >= part.far) {
      continue;
    }
    if (part.turn) {
      // Upright words of a cell: the same part around a corner. turn = [degrees, x, y], the part itself counts from that corner.
      const [degrees, x, y] = part.turn;
      context.save();
      context.translate(x, y);
      context.rotate(degrees * Math.PI / 180);
      paintParts(context, [{ ...part, turn: null }], { zoom, pictures, smallest, alpha });
      context.restore();
      continue;
    }
    if (part.path) {
      if (part.until && pictures(part.until)) {
        continue;
      }
      if (part.opacity === 0.13 && zoom < 0.35) {
        continue;
      }
      part.shape = part.shape || shapeOf(part);
      context.globalAlpha = (part.opacity ?? 1) * alpha;
      if (part.fill) {
        context.fillStyle = part.fill;
        context.fill(part.shape);
      }
      if (part.stroke) {
        context.strokeStyle = part.stroke;
        context.lineWidth = Math.max(part.strokeWidth, 0.7 / zoom);
        context.lineCap = part.round ? "round" : "butt";
        context.lineJoin = part.round ? "round" : "miter";
        context.setLineDash(dashOf(part));
        context.stroke(part.shape);
      }
    } else if (part.lines) {
      if (part.size * zoom >= smallest) {
        paintWords(context, part, alpha);
      }
    } else {
      const image = pictures(part.picture);
      if (image) {
        context.globalAlpha = alpha;
        if (part.clip) {
          context.save();
          context.clip(part.cut = part.cut || new Path2D(part.clip));
          paintImage(context, part, image);
          context.restore();
        } else {
          paintImage(context, part, image);
        }
      }
    }
  }
  context.globalAlpha = 1;
}
