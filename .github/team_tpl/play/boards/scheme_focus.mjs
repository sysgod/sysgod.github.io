// A scheme on the whole screen: the board itself with its tools, showing one frame and what is on it. What is drawn here belongs to the
// frame wherever it lands, and the frame grows around it, so nothing drawn here can get lost on the board (spec BD-03).
import { idsInside } from "./shared/format_part.mjs";
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { freePlace, resizeFrame, shiftChanges } from "./shared/layout.mjs";
import { isSolid } from "./shared/objects.mjs";
import { iconButton } from "./dom.mjs";

const PADDING = 40;
const PLACED = ["x", "y", "width", "height", "frame"];

// Companion of the store: (changes, objects) -> what belongs to the same step, so one undo takes everything back.
export const keepInside = id => (changes, objects) => {
  const frame = objects.get(id);
  const placed = changes.filter(({ set }) => (set.type && !set.deleted) || (!set.deleted && PLACED.some(field => field in set)));
  if (!frame || frame.locked || frame.deleted || !placed.length || placed.some(change => change.id === id)) {
    return [];
  }
  const next = new Map(objects);
  placed.forEach(change => next.set(change.id, { id: change.id, ...next.get(change.id), ...change.set }));
  const inside = idsInside(frame, objects);
  const fresh = placed.filter(({ id: thing, set }) => set.type && !objects.has(thing)).map(change => change.id);
  const more = [];
  const add = list => list.forEach(change => {
    more.push(change);
    next.set(change.id, { ...next.get(change.id), ...change.set });
  });
  // Something made far from here, on the free side of the whole board, comes to the free side of the scheme.
  const news = uniteBounds(fresh.map(thing => next.get(thing)).filter(isSolid).map(boundsOf));
  if (news && !touchesFrame(news, frame)) {
    const things = new Map([...inside].filter(thing => thing !== id).map(thing => [thing, objects.get(thing)]));
    const place = things.size ? freePlace(things) : { x: frame.x + PADDING, y: frame.y + PADDING };
    add(shiftChanges(new Set(fresh), place.x - news.x, place.y - news.y, next));
  }
  const loose = placed.map(change => next.get(change.id)).filter(object => isSolid(object) && object.type !== "comment"
    && (inside.has(object.id) || fresh.includes(object.id)) && !next.has(object.frame));
  add(loose.map(object => ({ id: object.id, set: { frame: id } })));
  const all = uniteBounds(placed.map(change => next.get(change.id)).filter(object => isSolid(object) && object.frame === id).map(boundsOf));
  if (all) {
    const [left, top] = [Math.min(frame.x, Math.round(all.x - PADDING)), Math.min(frame.y, Math.round(all.y - PADDING))];
    const [right, bottom] = [Math.max(frame.x + frame.width, Math.round(all.x + all.width + PADDING)),
      Math.max(frame.y + frame.height, Math.round(all.y + all.height + PADDING))];
    const isTight = holds(frame, all);
    if (!isTight) {
      const moved = { ...frame, x: left, y: top, width: frame.x + frame.width - left, height: frame.y + frame.height - top };
      add([{ id, set: { x: left, y: top, width: moved.width, height: moved.height } }]);
      add(resizeFrame(moved, right - left, bottom - top, next).filter(change => !inside.has(change.id) || change.id === id));
    }
  }
  return more;
};

const touchesFrame = (box, frame) => box.x < frame.x + frame.width + PADDING * 4 && box.x + box.width > frame.x - PADDING * 4
  && box.y < frame.y + frame.height + PADDING * 4 && box.y + box.height > frame.y - PADDING * 4;
const holds = (frame, box) => box.x >= frame.x && box.y >= frame.y && box.x + box.width <= frame.x + frame.width
  && box.y + box.height <= frame.y + frame.height;

export function schemeFocus(host) {
  const { screen, store, id } = host;
  const { view, tools } = screen;
  const before = view.camera;
  const keep = keepInside(id);
  store.companions.push(keep);
  tools.select([]);
  view.showOnly(id);
  const fit = () => view.flyTo(view.cameraFor(boundsOf(host.object), { margin: view.width < 700 ? 16 : 40, largest: 1 }));
  fit();
  const step = (name, label, run) => iconButton(name, label, run, { "data-action": `scheme-${name}` });
  if (store.canEdit) {
    host.tools.append(step("undo", "Отменить своё (Ctrl+Z)", () => store.undo()), step("redo", "Вернуть (Ctrl+Shift+Z)",
      () => store.redo()));
  }
  return {
    // The board under the bar is the scheme itself: its keys, tools and menus stay as they are.
    isBoard: true,
    isBusy: () => tools.selected.length > 0 || !!tools.editing || !["select", "hand"].includes(tools.tool),
    menu: () => [{ name: "scheme-fit", icon: "fit", label: "Показать всю схему", run: fit }],
    close() {
      store.companions.splice(store.companions.indexOf(keep), 1);
      view.showOnly("");
      if (!screen.stop.signal.aborted) {
        view.flyTo(before);
      }
    },
  };
}
