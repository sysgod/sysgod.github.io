// Hands of the pictures, stickers and videos of a board (block "canvas", "media").
import { goesRound, isLive } from "./shared/sticker_art.mjs";
import { isSolid, MAX_VOTES } from "./shared/objects.mjs";

export const withMedia = Base => class extends Base {
  // A sticker that lives is pressed like a button, by everybody who may discuss; a drag moves it as ever, Shift and Ctrl choose.
  handleAt(x, y, kind) {
    const handle = super.handleAt(x, y, kind);
    if (handle || this.tool !== "select" || !this.store.canDiscuss) {
      return handle;
    }
    const object = this.view.objectAt(...this.view.toWorld(x, y));
    return isLive(object) ? { x, y, cursor: "pointer", begin: start => this.beginLive(start, object) } : null;
  }

  beginLive(start, object) {
    const { shiftKey, ctrlKey, metaKey } = start.event;
    const moves = this.store.canEdit && !object.locked && (start.kind === "mouse" || this.selection.has(object.id));
    const action = moves ? this.beginDrag(start, object) : this.beginPan(start);
    return { ...action, click: point => {
      if (!shiftKey && !ctrlKey && !metaKey) {
        this.pressLive(object.id);
      }
      this.tap(point, start);
    } };
  }

  pressLive(id) {
    const object = this.store.objects.get(id);
    const name = `votes.${this.store.me.id}`;
    const mine = (object?.[name] || 0) + 1;
    if (object && (mine <= MAX_VOTES || goesRound(object))) {
      this.store.edit([{ id, set: { [name]: mine > MAX_VOTES ? null : mine } }], { isUndoable: false });
    }
  }

  // One width or one height for all chosen things; a picture keeps its sides.
  makeSame(side) {
    const things = this.selected.filter(object => isSolid(object) && !object.locked);
    const size = things[0]?.[side];
    const other = side === "width" ? "height" : "width";
    this.store.edit(things.slice(1).filter(object => object[side] !== size).map(object => ({ id: object.id, set: { [side]: size,
      ...(["picture", "sign", "sticker"].includes(object.type)
        ? { [other]: Math.max(1, Math.round(object[other] * size / object[side])) } : {}) } })));
  }
};
