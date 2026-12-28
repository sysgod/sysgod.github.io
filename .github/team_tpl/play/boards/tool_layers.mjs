// Order, hiding, locks, groups in groups, turning and turning over, sticking to neighbours while something is dragged.
import { BOARD_RULES, byLayer, FRAME_SIZES, isSolid, newObjectId } from "./shared/objects.mjs";
import { boundsOf, centerOf, snapBounds, touches, turnedBounds } from "./shared/geometry.mjs";
import { resizeFrame } from "./shared/layout.mjs";
import { snapGaps } from "./shared/snapping.mjs";

export const TURNED = ["sticky", "shape", "text", "picture", "sticker"];
const TURN_STEP = 15;
const TURN_REACH = 4;
const MOST_LEVELS = 8;
const GAP_NEIGHBOURS = 300;

export const withLayers = Base => class extends Base {
  // One step up or down: past the nearest thing that really lies over (or under) the chosen ones, as seen by the eye.
  orderStep(direction) {
    const chosen = new Set(this.selection);
    const layers = [...this.store.objects.values()].filter(object => !["comment", "reply"].includes(object.type)).sort(byLayer);
    const inOrder = direction > 0 ? layers : [...layers].reverse();
    const mine = inOrder.filter(object => chosen.has(object.id));
    const last = inOrder.lastIndexOf(mine[mine.length - 1]);
    const areas = mine.filter(isSolid).map(turnedBounds);
    const index = inOrder.findIndex((object, place) => place > last && !chosen.has(object.id)
      && (!isSolid(object) || !areas.length || areas.some(area => touches(area, turnedBounds(object)))));
    if (index < 0) {
      return;
    }
    const [near, beyond] = [inOrder[index].z || 0, inOrder[index + 1]?.z ?? (inOrder[index].z || 0) + direction * 2];
    const room = beyond === near ? direction : beyond - near;
    const steps = mine.map((object, place) => ({ id: object.id, set: { z: near + room * (place + 1) / (mine.length + 1) } }));
    this.store.edit(steps);
  }

  hide() {
    const isHidden = this.selected.every(object => object.hidden);
    const ids = this.selected.filter(object => this.mayUnlock(object)).map(object => object.id);
    this.store.edit(ids.map(id => ({ id, set: { hidden: isHidden ? null : true } })));
    if (!isHidden) {
      this.select([]);
      this.emit("hidden", { count: ids.length });
    }
  }

  // A sheet of a known size; whoever stands in the way of a growing frame moves aside.
  resizeFrameTo(frame, size) {
    const { width, height } = FRAME_SIZES[size];
    const changes = resizeFrame(frame, width, height, this.store.objects);
    const next = new Map(this.store.objects);
    [{ id: frame.id, set: { size, width, height } }, ...changes].forEach(({ id, set }) => next.set(id, { ...next.get(id), ...set }));
    const inside = this.membership([...next.keys()], next).filter(change => change.set.frame === frame.id
      || next.get(change.id).frame === frame.id);
    this.store.edit([{ id: frame.id, set: { size, width, height } }, ...changes, ...inside]);
  }

  // ---------------------------------------------------------------- locks

  mayUnlock(object) {
    const { me } = this.store;
    return !object.lockedBy || object.lockedBy === me.id || me.level === "manage";
  }

  // isMine: nobody but me (and those who manage the board) can take this lock off.
  lock({ isMine = false } = {}) {
    const chosen = this.selected.filter(object => this.mayUnlock(object));
    if (!chosen.length) {
      this.emit("hint", { text: "Этот замок снимает только тот, кто его поставил, или хозяин доски" });
      return;
    }
    const isLocked = !isMine && chosen.every(object => object.locked);
    this.store.edit(chosen.map(object => ({ id: object.id, set: { locked: isLocked ? null : true,
      lockedBy: isLocked || !isMine ? null : this.store.me.id } })));
  }

  // ---------------------------------------------------------------- groups in groups

  // The whole group is chosen: it falls apart into the groups it was made of. Otherwise the chosen ones become one group.
  group() {
    const chosen = this.selected;
    if (chosen.length < 2) {
      return;
    }
    const isGrouped = chosen[0].group && chosen.every(object => object.group === chosen[0].group);
    const id = newObjectId();
    this.store.edit(chosen.map(object => {
      const inner = object.groups || [];
      const [group = null, ...rest] = inner;
      const outer = [object.group, ...inner].filter(Boolean).slice(0, MOST_LEVELS);
      return { id: object.id, set: isGrouped ? { group, groups: rest.length ? rest : null }
        : { group: id, groups: outer.length ? outer : null } };
    }));
  }

  // ---------------------------------------------------------------- turning

  beginTurn(start, object) {
    const [middleX, middleY] = centerOf(boundsOf(object));
    const angleAt = world => Math.atan2(world[1] - middleY, world[0] - middleX) * 180 / Math.PI;
    const from = angleAt(start.world);
    let angle = object.angle || 0;
    return {
      move: ({ world, event }) => {
        const raw = (object.angle || 0) + angleAt(world) - from;
        const step = Math.round(raw / TURN_STEP) * TURN_STEP;
        const settled = event.shiftKey || Math.abs(raw - step) < TURN_REACH ? step : raw;
        angle = Math.round(((settled + 540) % 360) - 180);
        this.store.preview([{ id: object.id, set: { angle } }]);
        this.emit("hint", { text: `${angle}°` });
      },
      finish: () => {
        this.store.dropPreview();
        this.store.edit([{ id: object.id, set: { angle: angle || null } }]);
      },
      cancel: () => this.store.dropPreview(),
      click: point => this.tap(point, start),
    };
  }

  turnBy(degrees) {
    this.store.edit(this.selected.filter(object => TURNED.includes(object.type) && !object.locked)
      .map(object => ({ id: object.id, set: { angle: (((object.angle || 0) + degrees + 540) % 360) - 180 || null } })));
  }

  turnOver(field) {
    this.store.edit(this.selected.filter(object => ["picture", "shape"].includes(object.type) && !object.locked)
      .map(object => ({ id: object.id, set: { [field]: object[field] ? null : true } })));
  }

  // ---------------------------------------------------------------- sticking

  // The shift corrected to the grid, to the edges of the neighbours and to equal gaps between them; the guides are drawn while it is held.
  stick(bounds, others, shiftX, shiftY) {
    const tolerance = BOARD_RULES.snapPixels / this.view.camera.zoom;
    const moving = { ...bounds, x: bounds.x + shiftX, y: bounds.y + shiftY };
    const { toThings, toGrid } = this.sticks;
    const edges = toThings ? snapBounds(moving, others, tolerance) : { shiftX: 0, shiftY: 0, guides: [] };
    const settled = { ...moving, x: moving.x + edges.shiftX, y: moving.y + edges.shiftY };
    const isOnEdge = { x: edges.guides.some(guide => guide[0] === guide[2]), y: edges.guides.some(guide => guide[1] === guide[3]) };
    const gaps = toThings && others.length < GAP_NEIGHBOURS ? snapGaps(settled, others, tolerance, isOnEdge)
      : { shiftX: 0, shiftY: 0, guides: [] };
    this.guides = [...edges.guides, ...gaps.guides];
    const next = [shiftX + edges.shiftX + gaps.shiftX, shiftY + edges.shiftY + gaps.shiftY];
    if (!toGrid) {
      return next;
    }
    const step = BOARD_RULES.grid;
    const isFree = { x: !isOnEdge.x && !gaps.shiftX, y: !isOnEdge.y && !gaps.shiftY };
    return [isFree.x ? Math.round((bounds.x + next[0]) / step) * step - bounds.x : next[0],
      isFree.y ? Math.round((bounds.y + next[1]) / step) * step - bounds.y : next[1]];
  }
};
