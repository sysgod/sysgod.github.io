// Dragging a bar over the columns of the load or of the plan of people: the whole bar, one of its ends, or down onto the row of somebody else.
// A mouse drags at once, a finger after a short hold. The arrows move the chosen bar by a day, with Shift they move its end.
import { redraw } from "tracker/hooks";
import { addDays, dayNumber, shortDate } from "tracker/base";
import { attempt } from "tracker/api";
import { dayAt, placeOf } from "tracker/scale_parts";

const HOLD_MS = 350;
const SLIP_POINTS = 5;
const savers = {};

let held = null;

export const onStripMoved = (kind, save) => {
  savers[kind] = save;
};
export const isMovingStrip = () => !!held?.isMoved;

const columnsOf = strip => JSON.parse(strip.closest(".strips").dataset.columns);

function datesOf({ strip, side, steps }) {
  const { start, end } = strip.dataset;
  const first = side === "last" ? start : addDays(start, steps);
  const last = side === "first" ? end : addDays(end, steps);
  return first <= last ? { start: first, end: last } : side === "first" ? { start: last, end: last } : { start: first, end: first };
}

function release() {
  const finished = held;
  held = null;
  clearTimeout(finished?.timer);
  finished?.row?.classList.remove("over");
  finished?.label?.remove();
  finished?.strip.classList.remove("held");
  document.body.classList.remove("dragging");
  return finished;
}

document.addEventListener("pointerdown", event => {
  const strip = event.target.closest?.("[data-strip-kind]");
  if (!strip?.dataset.stripKind || event.button !== 0 || held) {
    return;
  }
  const isFinger = event.pointerType === "touch";
  held = { strip, side: event.target.dataset.side || "", x: event.clientX, y: event.clientY, pointer: event.pointerId, isReady: !isFinger, isMoved: false, steps: 0,
    from: strip.closest("[data-strip-row]") };
  if (isFinger) {
    const waiting = held;
    held.timer = setTimeout(() => {
      waiting.isReady = true;
      strip.classList.add("held");
      navigator.vibrate?.(15);
    }, HOLD_MS);
  }
});

document.addEventListener("touchmove", event => {
  if (held?.isReady && event.cancelable) {
    event.preventDefault();
  }
}, { passive: false });

document.addEventListener("pointermove", event => {
  if (!held || event.pointerId !== held.pointer) {
    return;
  }
  const isFar = Math.hypot(event.clientX - held.x, event.clientY - held.y) > SLIP_POINTS;
  if (!held.isReady) {
    if (isFar) {
      release();
    }
    return;
  }
  if (!held.isMoved && !isFar) {
    return;
  }
  held.isMoved = true;
  document.body.classList.add("dragging");
  const { strip, side } = held;
  const columns = columnsOf(strip);
  const box = strip.closest(".strips").getBoundingClientRect();
  const shareAt = clientX => (clientX - box.left) / box.width;
  held.steps = dayAt(columns, shareAt(event.clientX)) - dayAt(columns, shareAt(held.x));
  const { start, end } = datesOf(held);
  const [from, to] = [placeOf(columns, start), placeOf(columns, addDays(end, 1))];
  strip.style.left = `${from}%`;
  strip.style.width = `${Math.max(1, to - from)}%`;
  const row = side ? null : document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest("[data-strip-row]")).find(Boolean);
  held.row?.classList.remove("over");
  held.row = row && row.dataset.stripRow !== held.from?.dataset.stripRow ? row : null;
  held.row?.classList.add("over");
  if (!held.label) {
    held.label = Object.assign(document.createElement("div"), { className: "charttip" });
    document.body.append(held.label);
  }
  held.label.textContent = `${shortDate(start)} – ${shortDate(end)}`;
  held.label.style.left = `${Math.min(innerWidth - 150, event.clientX + 14)}px`;
  held.label.style.top = `${event.clientY + 16}px`;
});

function save(strip, change) {
  // Refused or lost: the bar goes back to where the server has it.
  return attempt(async () => {
    try {
      await savers[strip.dataset.stripKind](strip.dataset.strip, change);
    } catch (error) {
      redraw();
      throw error;
    }
  });
}

document.addEventListener("pointerup", event => {
  if (!held || event.pointerId !== held.pointer) {
    return;
  }
  const { strip, isMoved, steps, row, side, ...rest } = release();
  if (!isMoved) {
    return;
  }
  // The click that ends a drag is not a tap on the bar.
  const swallow = click => {
    click.preventDefault();
    click.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 50);
  if (steps || row) {
    save(strip, { ...datesOf({ strip, side, steps, ...rest }), steps, isDated: steps !== 0, ...(row ? { row: row.dataset.stripRow } : {}) });
  }
});
document.addEventListener("pointercancel", release);

document.addEventListener("keydown", event => {
  const strip = event.target.closest?.("[data-strip-kind]");
  const steps = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  if (!strip?.dataset.stripKind || !steps) {
    return;
  }
  event.preventDefault();
  const dates = datesOf({ strip, side: event.shiftKey ? "last" : "", steps });
  if (dayNumber(dates.end) >= dayNumber(dates.start)) {
    save(strip, { ...dates, steps, isDated: true });
  }
});
