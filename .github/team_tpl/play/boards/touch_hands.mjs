// Fingers and a pen on the same glass (spec BD-03): the palm that lies on the screen does nothing, with a pen in the hand fingers only
// move the board, a double tap that goes on as a drag zooms, a long press begins a box.
import { preferences } from "./preferences.mjs";

const PALM_SIDE = 60;
const PEN_REST_MS = 600;
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_REACH = 24;
const ZOOM_PIXELS = 160;
const MOVES_ONLY = ["select", "hand"];

export const withTouchHands = Base => class extends Base {
  // true = this touch is a hand that rests on the glass.
  isPalm(event) {
    if (event.pointerType !== "touch" || !this.penAt) {
      return false;
    }
    return this.isPenDown || performance.now() - this.penAt < PEN_REST_MS || Math.max(event.width || 0, event.height || 0) > PALM_SIDE;
  }

  // The palm comes down before the pen as a rule, so what it began is dropped when the pen arrives.
  takePen(event) {
    if (event.pointerType !== "pen") {
      return;
    }
    if (preferences.get("fingersMove") === null) {
      preferences.set("fingersMove", true);
      this.emit("firstpen");
    }
    this.isPenDown = true;
    this.penAt = performance.now();
    if (this.pointers.size) {
      this.cancelAll();
    }
  }

  releasePen(event) {
    if (event.pointerType === "pen") {
      this.isPenDown = false;
      this.penAt = performance.now();
    }
  }

  // With a pen at hand a finger never draws or puts things on the board.
  isFingerForMoving(event) {
    return event.pointerType === "touch" && !!preferences.get("fingersMove") && !MOVES_ONLY.includes(this.tool);
  }

  // The second tap of a double tap is still on the glass: up and down it zooms around that place, let go it is a usual double tap.
  zoomingTap(start) {
    const last = this.lastTap;
    if (start.kind !== "touch" || this.tool !== "select" || !last || performance.now() - last.at > DOUBLE_TAP_MS
      || Math.hypot(start.x - last.x, start.y - last.y) > DOUBLE_TAP_REACH
      || (this.store.canEdit && this.view.objectAt(...start.world))) {
      return null;
    }
    let before = start.y;
    return {
      move: point => {
        this.view.zoomAt(start.x, start.y, Math.exp((point.y - before) / ZOOM_PIXELS));
        before = point.y;
        this.lastTap = null;
      },
      click: point => this.tap(point, start),
    };
  }

  // A long press and then a drag: a box that chooses several things, the same as with a mouse.
  boxAfterPress(start, isOnObject) {
    navigator.vibrate?.(15);
    const box = this.beginMarquee(start, { before: isOnObject ? [...this.selection] : [] });
    return { ...box, click: isOnObject ? null : point => this.tap(point, start) };
  }
};
