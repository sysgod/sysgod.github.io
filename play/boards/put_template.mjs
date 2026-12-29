// Puts a template or a small piece on an open board (spec BD-03 §8a). What is ready lies in the page, so it goes the usual way of the
// board and is undone with Ctrl + Z; a template of a person comes from the service.
import { call } from "./api.mjs";
import { toast } from "./dom.mjs";
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { freePlace, shiftChanges, topBlocks } from "./shared/layout.mjs";
import { changeFor, topLayer } from "./shared/objects.mjs";
import { buildPiece, buildTemplate } from "./shared/templates.mjs";

const EDGE = 24;

function put(screen, objects, frame = null) {
  const { store, view } = screen;
  const built = new Map(objects.map(object => [object.id, object]));
  const bounds = uniteBounds(topBlocks(built).map(block => block.bounds));
  const inside = frame && [...store.objects.values()].filter(object => object.frame === frame.id && object.type !== "connector");
  const low = inside?.length ? Math.max(...inside.map(object => boundsOf(object)).map(box => box.y + box.height)) : null;
  const place = frame ? { x: frame.x + EDGE, y: low === null ? frame.y + EDGE : low + EDGE } : freePlace(store.objects);
  shiftChanges(new Set(built.keys()), place.x - bounds.x, place.y - bounds.y,
    built).forEach(({ id, set }) => built.set(id, { ...built.get(id), ...set }));
  const isIn = frame && objects.every(object => object.type !== "frame");
  const changes = [...built.values()].map(object => changeFor(isIn ? { ...object, frame: frame.id } : object));
  if (isIn) {
    // The frame grows for what came into it, it never lets it hang outside.
    const [width, height] = [place.x + bounds.width + EDGE - frame.x, place.y + bounds.height + EDGE - frame.y];
    (width > frame.width || height > frame.height)
      && changes.push({ id: frame.id, set: { width: Math.max(width, frame.width), height: Math.max(height, frame.height) } });
  }
  store.edit(changes);
  view.flyTo(view.cameraFor(uniteBounds(topBlocks(built).map(block => block.bounds)), { margin: view.width < 700 ? 16 : 40, largest: 1 }));
  screen.tools.select(topBlocks(built).map(block => block.id).filter(Boolean));
}

export function putPiece(screen, id) {
  const [first] = screen.tools.selected;
  const frame = screen.tools.selected.length === 1 && first.type === "frame" ? first : null;
  put(screen, buildPiece(id, { z: topLayer(screen.store.objects.values()) + 1 }), frame);
}

export async function putTemplate(screen, template, { filled = false } = {}) {
  const { store, view } = screen;
  if (!template.own) {
    put(screen, buildTemplate(template.id, { z: topLayer(store.objects.values()) + 1, filled }));
    return;
  }
  const { bounds, ids } = await call("template_insert", { board: screen.boardId, template: template.id });
  store.hurry();
  view.flyTo(view.cameraFor(bounds, { margin: view.width < 700 ? 16 : 40 }));
  toast("Шаблон на доске", { action: "Убрать", onAction: () => {
    const here = new Set(ids);
    screen.tools.select([...store.objects.keys()].filter(id => here.has(id)));
    screen.tools.remove();
  } });
}
