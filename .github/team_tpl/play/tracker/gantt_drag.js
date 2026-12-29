// Dragging on «Сроки»: a bar, its ends, a link from a circle to another bar, a new record on an empty place, a record without dates from
// the tray.
// A mouse drags at once, a finger after a short hold, so scrolling stays free. What was dragged is sent by gantt_tools.js.
import { changed } from "tracker/hooks";
import { addDays, dayNumber, shortDate } from "tracker/base";
import { attempt, state } from "tracker/api";
import { openNewItem } from "tracker/dialogs";
import { myZone, shiftHours } from "tracker/clock";
import { lineHeight, shownPlan } from "tracker/gantt";
import { linkMade, moveRecord } from "tracker/gantt_tools";

const HOLD_MS = 350;
const FINGER_SLIP = 8;
const STEP_HOURS = 0.5;
// Near the edge of the scale the scale itself moves, but only for whoever waits there.
const EDGE_POINTS = 26;
const EDGE_WAIT_MS = 450;
const EDGE_SPEED = 9;

let held = null;

export const isMovingBar = () => !!held?.isMoved;

const inHours = item => shownPlan.scale === "hours" && !!(item.due_time || item.start_time);
const barOf = code => document.querySelector(`[data-bar="${CSS.escape(code)}"]`);

function release() {
  const finished = held;
  held = null;
  clearTimeout(finished?.timer);
  cancelAnimationFrame(finished?.frame);
  finished?.source.classList.remove("held");
  finished?.target?.classList.remove("over");
  finished?.marks?.forEach(mark => mark.remove());
  document.body.classList.remove("dragging");
  return finished;
}

// ---------------------------------------------------------------- what is taken

function takeBar(bar, edge) {
  const item = shownPlan.items.get(bar.dataset.bar);
  const isMany = !edge && state.selected.has(item.code);
  const others = isMany ? [...state.selected].filter(code => code !== item.code).map(barOf).filter(Boolean) : [];
  return { kind: edge === "joint" ? "joint" : "bar", edge, item, source: bar, width: inHours(item) ? shownPlan.width * STEP_HOURS / 24
    : shownPlan.width,
    left: bar.offsetLeft, size: bar.offsetWidth, others: others.map(other => ({ bar: other, left: other.offsetLeft })) };
}

function takeOf(target) {
  const bar = target.closest?.("[data-bar]");
  if (bar) {
    return takeBar(bar, target.dataset.edge || "");
  }
  const waiting = target.closest?.("[data-tray]");
  if (waiting) {
    return { kind: "tray", source: waiting, item: shownPlan.items.get(waiting.dataset.tray) };
  }
  const canvas = target.closest?.("[data-canvas]");
  return canvas && !target.closest("[data-link], a, button, input") ? { kind: "draw", source: canvas } : null;
}

document.addEventListener("pointerdown", event => {
  const taken = held || event.button !== 0 || event.ctrlKey || event.metaKey ? null : takeOf(event.target);
  if (!taken) {
    return;
  }
  const isFinger = event.pointerType === "touch";
  if (!isFinger) {
    event.preventDefault();
    document.activeElement?.blur?.();
  }
  const timeline = document.querySelector(".timeline");
  held = { ...taken, x: event.clientX, y: event.clientY, nowX: event.clientX, nowY: event.clientY, pointer: event.pointerId,
    isReady: !isFinger, isMoved: false, steps: 0,
    timeline, scrolled: timeline?.scrollLeft || 0, joint: event.target.dataset.fromEnd };
  if (isFinger) {
    const waiting = held;
    held.timer = setTimeout(() => {
      waiting.isReady = true;
      waiting.source.classList.add("held");
      navigator.vibrate?.(15);
    }, HOLD_MS);
  }
});

// Until the hold is over the finger scrolls; after it the page stands still.
document.addEventListener("touchmove", event => {
  if (held?.isReady && event.cancelable) {
    event.preventDefault();
  }
}, { passive: false });

document.addEventListener("contextmenu", event => {
  if (held?.timer && !held.isMoved) {
    event.preventDefault();
  }
});

// ---------------------------------------------------------------- where it goes

function hoursOf({ item, edge, steps }) {
  // A side without an hour goes by whole days only.
  const shifted = (day, time, hours) => time ? shiftHours(day, time, hours) : { day: addDays(day, Math.round(hours / 24)), time: "" };
  const hours = steps * STEP_HOURS;
  const due = item.due_date ? shifted(item.due_date, item.due_time, edge === "first" ? 0 : hours) : null;
  const wasStart = item.start_date ? [item.start_date, item.start_time] : null;
  const from = wasStart || (edge === "first" && due?.time ? Object.values(shiftHours(due.day, due.time, -1)) : null);
  const start = from ? shifted(...from, edge === "last" ? 0 : hours) : null;
  const isTurned = start && due && `${start.day}${start.time}` >= `${due.day}${due.time}`;
  const [first, last] = isTurned ? edge === "first" ? [shiftHours(due.day, due.time, -STEP_HOURS), due] : [start, shiftHours(start.day,
    start.time, STEP_HOURS)] : [start, due];
  return { ...(first ? { start_date: first.day, ...(item.start_time || !wasStart ? { start_time: first.time } : {}) } : {}),
    ...(last ? { due_date: last.day, ...(item.due_time ? { due_time: last.time } : {}) } : {}) };
}

function datesOf(taken) {
  const { item, edge, steps } = taken;
  if (inHours(item)) {
    return hoursOf(taken);
  }
  const [from, to] = [item.start_date || item.due_date, item.due_date || item.start_date];
  const first = edge === "last" ? from : addDays(from, steps);
  const last = edge === "first" ? to : addDays(to, steps);
  const [start, due] = first <= last ? [first, last] : edge === "first" ? [last, last] : [first, first];
  return { due_date: due, ...(item.start_date || start !== due ? { start_date: start } : {}) };
}

const wordsOf = ({ start_date: start, start_time: startTime, due_date: due, due_time: dueTime }) => [start && start !== due
  ? `${shortDate(start)} ${startTime || ""}` : startTime
  || "", due ? `${shortDate(due)} ${dueTime || ""}` : ""].map(text => text.trim()).filter(Boolean).join(" – ");

// The place on the scale under the pointer: a number of days since 1970, with its hours.
function dayUnder(clientX) {
  const lines = document.querySelector(".timelines");
  return dayNumber(shownPlan.begin) + (clientX - lines.getBoundingClientRect().left) / shownPlan.width;
}
const dayText = number => addDays(shownPlan.begin, Math.floor(number) - dayNumber(shownPlan.begin));

function drawnDates({ firstDay, lastDay }) {
  const [from, to] = [Math.min(firstDay, lastDay), Math.max(firstDay, lastDay)];
  if (shownPlan.scale !== "hours") {
    return { start_date: dayText(from), due_date: dayText(to) };
  }
  const step = STEP_HOURS / 24;
  const at = number => shiftHours(dayText(number), "00:00", Math.round((number - Math.floor(number)) * 24 / STEP_HOURS) * STEP_HOURS);
  const [start, due] = [at(Math.floor(from / step) * step), at(Math.max(Math.ceil(to / step), Math.floor(from / step) + 1) * step)];
  return { start_date: start.day, start_time: start.time, due_date: due.day, due_time: due.time, time_zone: myZone() };
}

const KIND_OF = { "end start": "fs", "start start": "ss", "end end": "ff", "start end": "sf" };
export const KIND_WORDS = { fs: "начнётся, когда кончится", ss: "начнётся вместе с", ff: "кончится вместе с",
  sf: "кончится, когда начнётся" };

function linkUnder(taken) {
  const under = document.elementFromPoint(taken.nowX, taken.nowY)?.closest("[data-bar]");
  if (!under || under === taken.source) {
    return null;
  }
  const box = under.getBoundingClientRect();
  const isMilestone = under.classList.contains("milestone");
  const isEnd = !isMilestone && box.width > 40 && taken.nowX > box.left + box.width / 2;
  return { target: under, kind: KIND_OF[`${taken.joint === "" ? "start" : "end"} ${isEnd ? "end" : "start"}`] };
}

// ---------------------------------------------------------------- on the way

function mark(className, parent = document.body) {
  const element = Object.assign(document.createElement("div"), { className });
  parent.append(element);
  held.marks.push(element);
  return element;
}

const ON_THE_WAY = {
  bar() {
    const distance = held.nowX - held.x + held.timeline.scrollLeft - held.scrolled;
    held.steps = Math.round(distance / held.width);
    const moved = held.steps * held.width;
    held.source.style.left = `${held.left + (held.edge === "last" ? 0 : moved)}px`;
    held.source.style.width = `${Math.max(6, held.size + (held.edge === "last" ? moved : held.edge === "first" ? -moved : 0))}px`;
    held.others.forEach(other => {
      other.bar.style.left = `${other.left + moved}px`;
    });
    return `${wordsOf(datesOf(held))}${held.others.length ? `, вместе: ${held.others.length + 1}` : ""}`;
  },
  joint() {
    held.target?.classList.remove("over");
    const link = linkUnder(held);
    Object.assign(held, { target: link?.target || null, linkKind: link?.kind });
    held.target?.classList.add("over");
    return link ? `${held.target.dataset.bar} ${KIND_WORDS[link.kind]} ${held.item.code}` : "Протяни к записи, которая ждёт эту";
  },
  draw() {
    const lines = held.source.getBoundingClientRect();
    held.firstDay ??= dayUnder(held.x);
    held.lastDay = dayUnder(held.nowX);
    held.shape ??= mark("drawn", held.source);
    const dates = drawnDates(held);
    const isHours = shownPlan.scale === "hours";
    const left = isHours ? Math.min(held.firstDay, held.lastDay) : dayNumber(dates.start_date);
    const size = isHours ? Math.abs(held.lastDay - held.firstDay) : dayNumber(dates.due_date) - dayNumber(dates.start_date) + 1;
    Object.assign(held.shape.style, { left: `${(left - dayNumber(shownPlan.begin)) * shownPlan.width}px`,
      width: `${size * shownPlan.width}px`, top: `${held.y - lines.top - 13}px` });
    return `Новая запись: ${wordsOf(dates)}`;
  },
  tray() {
    const lines = document.elementFromPoint(held.nowX, held.nowY)?.closest(".timelines");
    held.dropDay = lines ? dayText(dayUnder(held.nowX)) : "";
    if (!lines) {
      return held.item.title;
    }
    held.shape ??= mark("dropday", lines);
    Object.assign(held.shape.style, { left: `${(dayNumber(held.dropDay) - dayNumber(shownPlan.begin)) * shownPlan.width}px`,
      width: `${Math.max(2, shownPlan.width)}px` });
    return `${held.item.code} с ${shortDate(held.dropDay)}`;
  },
};

function showWay() {
  held.hint.textContent = ON_THE_WAY[held.kind]();
  held.hint.style.left = `${Math.max(4, Math.min(held.nowX + 14, innerWidth - held.hint.offsetWidth - 4))}px`;
  held.hint.style.top = `${Math.min(held.nowY + 16, innerHeight - held.hint.offsetHeight - 4)}px`;
}

function followEdge() {
  if (!held?.isMoved || !held.timeline) {
    return;
  }
  const box = held.timeline.getBoundingClientRect();
  const start = box.left + (held.timeline.querySelector(".planlist")?.offsetWidth || 0);
  const side = held.nowX > box.right - EDGE_POINTS ? 1 : held.nowX < start + EDGE_POINTS && held.nowX > start - EDGE_POINTS ? -1 : 0;
  held.edgeSince = side && held.kind !== "joint" ? held.edgeSince || performance.now() : 0;
  if (held.edgeSince && performance.now() - held.edgeSince > EDGE_WAIT_MS) {
    held.timeline.scrollLeft += side * EDGE_SPEED;
    showWay();
  }
  held.frame = requestAnimationFrame(followEdge);
}

document.addEventListener("pointermove", event => {
  if (!held || event.pointerId !== held.pointer) {
    return;
  }
  const slip = Math.hypot(event.clientX - held.x, event.clientY - held.y);
  if (!held.isReady) {
    if (slip > FINGER_SLIP) {
      release();
    }
    return;
  }
  if (!held.isMoved && slip < 5) {
    return;
  }
  Object.assign(held, { nowX: event.clientX, nowY: event.clientY });
  if (!held.isMoved) {
    Object.assign(held, { isMoved: true, marks: [] });
    held.hint = mark("charttip");
    document.body.classList.add("dragging");
    followEdge();
  }
  showWay();
});

// ---------------------------------------------------------------- let go

// A new record gets what its row says: the section, the person, the status or an own field.
function laneOf({ y, source }) {
  const { lines, view } = shownPlan;
  const index = Math.min(lines.length - 1, Math.floor((y - source.getBoundingClientRect().top) / lineHeight()));
  const lane = lines.slice(0, index + 1).findLast(line => line.group !== undefined);
  if (!lane || lane.value === "") {
    return {};
  }
  return view.rows.startsWith("custom:") ? { custom: { [view.rows.slice(7)]: lane.value } } : { [view.rows]: lane.value };
}

const LET_GO = {
  bar: taken => taken.steps && moveRecord(taken.item, datesOf(taken), { with: taken.others.map(other => other.bar.dataset.bar) }),
  joint: taken => taken.target && linkMade(taken.item.code, taken.target.dataset.bar, taken.linkKind),
  tray: taken => taken.dropDay && moveRecord(taken.item, { start_date: taken.dropDay }, { keep_length: true }),
};

function swallowClick() {
  const swallow = click => {
    click.preventDefault();
    click.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 50);
}

document.addEventListener("pointerup", async event => {
  if (!held || event.pointerId !== held.pointer) {
    return;
  }
  // The row is read before the drawing is taken away.
  const lane = held.kind === "draw" && held.isMoved ? laneOf(held) : {};
  const finished = release();
  if (!finished.isMoved) {
    return;
  }
  swallowClick();
  if (finished.kind === "draw") {
    openNewItem({ type: "task", ...(shownPlan.project ? { project: shownPlan.project } : {}), ...lane, ...drawnDates(finished) });
    return;
  }
  await attempt(async () => LET_GO[finished.kind](finished));
  changed();
});

document.addEventListener("pointercancel", () => {
  const isMoved = held?.isMoved;
  release();
  if (isMoved) {
    changed();
  }
});

// Ctrl+click on a bar chooses it, as the box in the list does.
export function chooseBar(event) {
  const bar = (event.ctrlKey || event.metaKey) && event.target.closest("[data-bar]");
  if (!bar) {
    return false;
  }
  event.preventDefault();
  const { bar: code } = bar.dataset;
  state.selected[state.selected.has(code) ? "delete" : "add"](code);
  window.dispatchEvent(new CustomEvent("tracker:render"));
  return true;
}
