// A slide drawn small or large on a canvas of its own: the strip of slides, the show by a link, one slide as a picture.
import { thingsOfSlide } from "./shared/deck_slides.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { partsOf, THEMES } from "./shared/draw.mjs";
import { paintParts } from "./paint.mjs";

const REPAINT_MS = 350;

function paintTurned(context, object, run) {
  if (!object.angle) {
    run();
    return;
  }
  const { x, y, width, height } = boundsOf(object);
  context.save();
  context.translate(x + width / 2, y + height / 2);
  context.rotate(object.angle * Math.PI / 180);
  context.translate(-x - width / 2, -y - height / 2);
  run();
  context.restore();
}

// picture(id) -> image or null while it is on its way. A slide is always light: people outside see what the author saw.
// isBare: `slide` is only the area to show, everything to paint is in things.
export function paintSlide(canvas, slide, objects, { picture, theme = THEMES.light, isBare = false, things = thingsOfSlide(slide, objects) }) {
  const context = canvas.getContext("2d");
  const scale = canvas.width / slide.width;
  let isWaiting = false;
  const pictures = id => {
    const image = picture(id);
    isWaiting ||= !image;
    return image;
  };
  const parts = object => partsOf(object, { objects, theme });
  const zoom = Math.max(0.2, scale);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = theme.card;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.setTransform(scale, 0, 0, scale, -slide.x * scale, -slide.y * scale);
  isBare || paintParts(context, parts(slide), { zoom, pictures, smallest: 0 });
  things.forEach(object => paintTurned(context, object, () => paintParts(context, parts(object), { zoom, pictures, smallest: 0,
    alpha: object.opacity ?? 1 })));
  return isWaiting;
}

// Paints again until all pictures are there.
export function keepPainted(canvas, slide, objects, look) {
  const isWaiting = paintSlide(canvas, slide, objects, look);
  const { isWanted = () => canvas.isConnected, onPainted } = look;
  onPainted?.();
  clearTimeout(canvas.repaint);
  if (isWaiting) {
    canvas.repaint = setTimeout(() => isWanted() && keepPainted(canvas, slide, objects, look), REPAINT_MS);
  }
}
