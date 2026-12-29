// Frames under the hands: a frame around the chosen, a frame on a frame, copies with the next date, the same place in other frames.
import { boundsOf, growBounds, uniteBounds } from "./shared/geometry.mjs";
import { carriedWith } from "./shared/layout.mjs";
import { createObject, isSolid } from "./shared/objects.mjs";
import { settingsChange } from "./shared/board_settings.mjs";
import { isAutoOrder, nestChanges, nextDatedName } from "./shared/frames.mjs";

const AROUND = 40;

export const withFrames = Base => class extends Base {
  // A part of `membership` of the hands themselves (tools.mjs).
  nested(ids, objects) {
    return nestChanges(ids, objects);
  }

  place(object) {
    if (object.type !== "frame") {
      super.place(object);
      return;
    }
    const [own] = nestChanges([object.id], new Map(this.store.objects).set(object.id, object));
    super.place(own ? { ...object, ...own.set } : object);
  }

  // The frame goes to the front together with the frames that lie on it.
  order(direction) {
    const frames = this.selected.filter(object => object.type === "frame");
    super.order(direction);
    const { objects } = this.store;
    const inner = frames.flatMap(frame => [...carriedWith([frame.id], objects)]).filter(id => !this.selection.has(id));
    const changes = nestChanges(inner, objects);
    changes.length && this.store.edit(changes);
  }

  frameAround() {
    const chosen = this.selected.filter(isSolid);
    if (!chosen.length || !this.store.canEdit) {
      return;
    }
    const bounds = growBounds(uniteBounds(chosen.map(boundsOf)), AROUND);
    const count = [...this.store.objects.values()].filter(object => object.type === "frame").length + 1;
    const frame = createObject("frame", { x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width),
      height: Math.round(bounds.height), text: `Рамка ${count}`, z: Math.min(...chosen.map(object => object.z || 0)) });
    this.place(frame);
    this.select([frame.id], { isAlone: true });
  }

  insert(originals, shift) {
    const names = [...this.store.objects.values()].filter(object => object.type === "frame").map(object => object.text);
    const copies = this.copiesOf(originals, shift).map(copy => (copy.type === "frame"
      ? { ...copy, text: nextDatedName(copy.text, names) } : copy));
    this.store.add(copies);
    this.select(copies.map(copy => copy.id), { isAlone: true });
    return copies;
  }

  // ---------------------------------------------------------------- the same place in other frames

  gatherForCopy() {
    const objects = this.gather();
    const taken = new Set(objects.map(object => object.id));
    return objects.map(object => {
      const frame = this.store.objects.get(object.frame);
      return frame?.type === "frame" && !taken.has(frame.id) && isSolid(object)
        ? { ...object, inFrame: [object.x - frame.x, object.y - frame.y] } : object;
    });
  }

  // Frames are chosen: what was copied out of a frame lands in each of them where it lay in its own one.
  placedInFrames(objects) {
    const targets = this.selected.filter(object => object.type === "frame" && !object.isStub);
    const free = objects.filter(object => isSolid(object) && !objects.some(other => other.id === object.frame));
    if (!targets.length || targets.length !== this.selection.size || !free.length || !free.every(object => object.inFrame)) {
      return false;
    }
    const plain = objects.map(({ inFrame: _, ...object }) => object);
    const [{ x, y, inFrame: [across, down] }] = free;
    const copies = targets.flatMap(frame => {
      const shift = { x: frame.x + across - x, y: frame.y + down - y };
      return this.copiesOf(plain, shift).map(copy => (isSolid(copy) && !plain.some(object => object.frame && object.id === copy.frame)
        && !copy.frame ? { ...copy, frame: frame.id } : copy));
    });
    this.store.add(copies);
    this.select(copies.map(copy => copy.id), { isAlone: true });
    return true;
  }

  pasteObjects(json) {
    let objects = null;
    try {
      objects = JSON.parse(json);
    } catch (error) {
      return;
    }
    if (!Array.isArray(objects) || !this.placedInFrames(objects)) {
      super.pasteObjects(JSON.stringify(objects.map(({ inFrame: _, ...object }) => object)));
    }
  }

  // ---------------------------------------------------------------- many frames at once

  setAutoOrder(isOn) {
    this.store.edit([settingsChange(this.store.objects, { isFramesAuto: isOn || null })]);
  }

  get isAutoOrder() {
    return isAutoOrder(this.store.objects);
  }

  closeFrames(ids, isClosed) {
    this.store.edit(ids.map(id => ({ id, set: { isClosed: isClosed || null } })));
  }

  // Frames go with everything that lies on them. The usual way of the board (the frame goes, its things stay) is in its menu.
  removeFrames(ids) {
    this.select(ids.filter(id => this.store.objects.has(id)), { isAlone: true });
    this.select([...carriedWith(ids, this.store.objects)], { isAlone: true });
    this.remove();
  }
};
