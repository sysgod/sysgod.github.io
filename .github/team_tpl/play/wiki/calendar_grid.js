// The grid of hours: one day to two weeks side by side, the band of whole days above it (spec WK-04 «Сетка»).
// Pulled over an empty place: a new meeting. A meeting is carried by its body and stretched by its lower edge; on glass both begin after a
// short hold, so that a finger can still scroll. Everything snaps to a quarter of an hour.
import { icon, make } from "./dom.js";
import { allEntries, cal, canMove, clockWords, colourOf, dateNumber, dayName, isNarrow, moveEntry, nameOfEntry, nowPlace, personName,
  shownDays, zoneCity } from "./calendar_state.js";
import * as time from "./calendar_time.js";

const DAY_MINUTES = 1440;
const SNAP = 15;
const HOLD_MS = 320;
const MOVED_PX = 5;
const SWIPE_PX = 60;
const SHORTEST_PX = 20;

const minutesOf = wall => time.minuteOf(wall.slice(11));
const isLong = entry => entry.all_day || time.dayNumber(entry.end) - time.dayNumber(entry.start) > 1;
const hourHeight = () => cal.data.settings.hour_height;
const pixels = minutes => (minutes * hourHeight()) / 60;

// Meetings that touch each other share the width of the day.
export function layoutDay(pieces) {
  const placed = [];
  let group = [];
  let groupEnd = -1;
  const close = () => {
    const columns = Math.max(0, ...group.map(piece => piece.column + 1));
    group.forEach(piece => {
      piece.columns = columns;
    });
    group = [];
  };
  for (const piece of [...pieces].sort((first, second) => first.from - second.from || second.to - first.to)) {
    if (piece.from >= groupEnd) {
      close();
    }
    const taken = new Set(group.filter(other => other.to > piece.from).map(other => other.column));
    piece.column = 0;
    while (taken.has(piece.column)) {
      piece.column++;
    }
    group.push(piece);
    groupEnd = Math.max(groupEnd, piece.to);
    placed.push(piece);
  }
  close();
  return placed;
}

function classesOf(entry) {
  return ["cal-event", `tone-${colourOf(entry)}`, entry.person ? "is-other" : "", entry.source === "busy" || entry.title === "Занят"
    ? "is-busy" : "", entry.is_free ? "is-free" : "",
    entry.answer === "" && entry.organiser !== cal.data.me ? "is-asked" : "", entry.answer === "no" ? "is-declined" : "", entry.is_done
      || entry.status === "done" ? "is-done" : "",
    entry.source === "row" || entry.source === "task" ? "is-work" : "", cal.chosen.has(nameOfEntry(entry)) ? "is-chosen" : "", cal.open
      && nameOfEntry(entry) && nameOfEntry(cal.open) === nameOfEntry(entry) ? "is-open" : "",
    entry.isDraft ? "is-draft" : "", cal.data.settings.dims_past && entry.end < nowWall() && !entry.isDraft ? "is-past"
      : ""].filter(Boolean).join(" ");
}
const nowWall = () => {
  const { day, minute } = nowPlace();
  return time.wallText(day, minute);
};

const titleWords = entry => (entry.person ? `${personName(entry.person)}: ${entry.title}` : entry.title);
const labelOf = entry => `${titleWords(entry)}, ${entry.start}${entry.all_day ? "" : ` - ${entry.end.slice(11)}`}`;

export function entryChip(entry, options = {}) {
  const chip = make("div", { class: `${classesOf(entry)} ${options.class || ""}`, role: "button", tabindex: "0",
    "aria-label": labelOf(entry), title: labelOf(entry),
    data: { entry: nameOfEntry(entry), title: entry.title } });
  const isTimed = !entry.all_day && options.hasTime;
  chip.append(...[entry.source === "task" ? icon("check") : entry.source === "row" ? icon("table") : entry.is_locked ? icon("lock") : null,
    isTimed ? make("time", { text: clockWords(entry.start.slice(11)) }) : null,
    make("b", { text: titleWords(entry) || "Без названия" })].filter(Boolean));
  chip.entry = entry;
  return chip;
}

// ---------------- the band of whole days ----------------
function placeInRows(entries, days) {
  const rows = [];
  const first = days[0];
  const last = days[days.length - 1];
  const shown = entries.filter(isLong).filter(entry => time.dayNumber(entry.start) <= last && time.dayNumber(entry.end) >= first);
  for (const entry of shown.sort((one, other) => (one.start < other.start ? -1 : one.start > other.start ? 1 : other.end < one.end ? -1
    : 1))) {
    const from = days.findIndex(day => day >= time.dayNumber(entry.start));
    const to = days.findLastIndex(day => day <= time.dayNumber(entry.end));
    if (from < 0 || to < from) {
      continue;
    }
    let row = rows.findIndex(taken => taken <= from);
    if (row < 0) {
      row = rows.length;
      rows.push(0);
    }
    rows[row] = to + 1;
    entry.band = { from, to, row };
  }
  return { shown: shown.filter(entry => entry.band), count: rows.length };
}

function drawBand(entries, days) {
  const isFolded = localStorage.getItem("cal_band") === "folded";
  const { shown, count } = placeInRows(entries, days);
  const most = isFolded ? 2 : 100;
  const band = make("div", { class: "cal-band", data: { role: "band" } });
  band.style.gridTemplateColumns = `repeat(${days.length}, minmax(0, 1fr))`;
  band.style.setProperty("--rows", Math.max(1, Math.min(count, most)));
  days.forEach((day, index) => {
    const cell = make("div", { class: "cal-band-day", data: { day: String(day) } });
    cell.style.gridArea = `1 / ${index + 1} / span ${Math.max(1, Math.min(count, most)) + 1}`;
    band.append(cell);
  });
  shown.filter(entry => entry.band.row < most).forEach(entry => {
    const chip = entryChip(entry, { class: "in-band", hasTime: true });
    chip.style.gridArea = `${entry.band.row + 1} / ${entry.band.from + 1} / auto / ${entry.band.to + 2}`;
    if (canMove(entry) && entry.all_day && entry.source !== "task") {
      chip.append(make("i", { class: "cal-stretch-day", data: { role: "stretch-day" } }));
    }
    band.append(chip);
  });
  const fold = make("button", { type: "button", class: "cal-fold", data: { role: "fold" }, "aria-label": isFolded
    ? "Показать все события на весь день" : "Свернуть события на весь день",
    text: count > 2 ? (isFolded ? `ещё ${count - 2}` : "свернуть") : "весь день", disabled: count <= 2, onclick: () => {
      localStorage.setItem("cal_band", isFolded ? "" : "folded");
      cal.redraw();
    } });
  return { band, fold };
}

// ---------------- hours of the zones ----------------
function drawHours(days, openZones) {
  const zones = [{ zone: cal.zone }, ...(cal.peek ? [] : cal.data.settings.zones.slice(1))].slice(0, isNarrow() ? 2 : 8);
  const names = make("button", { type: "button", class: "cal-zones", "aria-label": "Часовые пояса", data: { role: "zones" },
    onclick: event => openZones(event.currentTarget) },
    [...zones].reverse().map(({ zone, name }) => make("span",
      { title: `${zone}, ${time.offsetText(zone, time.toMoment(cal.zone, days[0], 720))}`, text: name || (zones.length > 1
      ? zoneCity(zone).slice(0, 9) : time.offsetText(zone, time.toMoment(cal.zone, days[0], 720))) })));
  const hours = make("div", { class: "cal-hours" });
  hours.style.gridTemplateColumns = `repeat(${zones.length}, 1fr)`;
  for (let hour = 1; hour < 24; hour++) {
    [...zones].reverse().forEach(({ zone }, index) => {
      const text = zone === cal.zone ? time.clockText(hour * 60) : time.wallOf(zone, time.toMoment(cal.zone, days[0], hour * 60)).slice(11);
      const label = make("span", { class: zone === cal.zone ? "is-main" : "", text: clockWords(text) });
      label.style.top = `${pixels(hour * 60)}px`;
      // A cell without its far side would reach over every zone after it.
      label.style.gridColumn = `${index + 1} / ${index + 2}`;
      hours.append(label);
    });
  }
  names.style.gridTemplateColumns = `repeat(${zones.length}, 1fr)`;
  return { names, hours, count: zones.length };
}

// Hours outside one's own working time are a little darker; days away are striped.
function shadeOf(day) {
  const { hours, away } = cal.data;
  const isAway = away.some(period => day >= time.dayNumber(period.start) && day <= time.dayNumber(period.end));
  if (isAway || !hours.days.includes(time.weekdayOf(day) + 1)) {
    return [make("div", { class: `cal-shade ${isAway ? "is-away" : ""}`, title: isAway ? "Вас нет" : "Выходной" })];
  }
  const [from, to] = [time.minuteOf(hours.from), time.minuteOf(hours.to)];
  return to <= from ? [] : [[0, from], [to, DAY_MINUTES]].map(([start, end]) => {
    const shade = make("div", { class: "cal-shade" });
    shade.style.top = `${pixels(start)}px`;
    shade.style.height = `${pixels(end - start)}px`;
    return shade;
  });
}

function piecesOf(entries, day) {
  return entries.filter(entry => !isLong(entry) && time.dayNumber(entry.start) <= day && time.dayNumber(entry.end) >= day).map(entry => {
    const from = time.dayNumber(entry.start) < day ? 0 : minutesOf(entry.start);
    const to = time.dayNumber(entry.end) > day ? DAY_MINUTES : minutesOf(entry.end);
    return { entry, from, to: Math.max(to, from + 15), isFirst: time.dayNumber(entry.start) === day,
      isLast: time.dayNumber(entry.end) === day };
  }).filter(piece => piece.to > piece.from && !(piece.isLast && !piece.isFirst && minutesOf(piece.entry.end) === 0));
}

function drawDay(entries, day) {
  const column = make("div", { class: `cal-day ${day === nowPlace().day ? "is-today" : ""}`, data: { day: String(day) } }, shadeOf(day));
  for (const piece of layoutDay(piecesOf(entries, day))) {
    const { entry, from, to } = piece;
    const chip = entryChip(entry, { class: to - from <= 30 ? "is-short" : pixels(to - from) < 62 ? "is-low" : "" });
    chip.style.top = `${pixels(from)}px`;
    chip.style.height = `${Math.max(SHORTEST_PX, pixels(to - from) - 2)}px`;
    chip.style.insetInlineStart = `${(piece.column / piece.columns) * 100}%`;
    chip.style.width = `calc(${100 / piece.columns}% - 3px)`;
    // A line that has no room is not begun: half a line reads as a fault.
    if (pixels(to - from) >= 44) {
      chip.append(make("time", { text: `${clockWords(entry.start.slice(11))} - ${clockWords(entry.end.slice(11))}` }));
    }
    if (pixels(to - from) >= 62 && entry.place) {
      chip.append(make("small", { text: entry.place }));
    }
    if (canMove(entry) && piece.isLast && entry.source !== "task") {
      chip.append(make("i", { class: "cal-stretch", data: { role: "stretch" } }));
    }
    column.append(chip);
  }
  return column;
}

// ---------------- the pointer ----------------
const snap = minute => Math.max(0, Math.min(DAY_MINUTES, Math.round(minute / SNAP) * SNAP));

// Where the pointer is: { day, minute } over the hours, { day, minute: null } over the band.
export function placeUnder(x, y) {
  const holder = document.elementsFromPoint(x, y).find(element => element.matches?.(".cal-day, .cal-band-day, .cal-month-day"));
  if (!holder) {
    return null;
  }
  const day = Number(holder.dataset.day);
  return holder.classList.contains("cal-day") ? { day, minute: ((y - holder.getBoundingClientRect().top) * 60) / hourHeight() }
    : { day, minute: null };
}

export function placeAfterDrop(entry, target, grab) {
  const [startDay, endDay] = [time.dayNumber(entry.start), time.dayNumber(entry.end)];
  if (target.minute === null) {
    const shift = target.day - grab.day;
    return entry.all_day ? { all_day: true, start: time.dayText(startDay + shift), end: time.dayText(endDay + shift) } : grab.isMonth
      ? { all_day: false, start: time.dayText(startDay + shift) + entry.start.slice(10), end: time.dayText(endDay + shift)
        + entry.end.slice(10) }
      : { all_day: true, start: time.dayText(target.day), end: time.dayText(target.day) };
  }
  if (entry.all_day) {
    const start = time.wallText(target.day, Math.min(DAY_MINUTES - 60, snap(target.minute - 15)));
    return { all_day: false, start, end: time.addMinutes(start, 60) };
  }
  const length = (endDay - startDay) * DAY_MINUTES + minutesOf(entry.end) - minutesOf(entry.start);
  const begin = Math.min(DAY_MINUTES - SNAP, snap(target.minute - grab.offset));
  const start = time.wallText(target.day, begin);
  return { all_day: false, start, end: time.addMinutes(start, length) };
}

function newPlace(from, to) {
  if (from.minute === null) {
    const [first, last] = [from.day, to.day].sort((one, other) => one - other);
    return { all_day: true, start: time.dayText(first), end: time.dayText(last) };
  }
  if (to.minute !== null && to.day !== from.day) {
    // Pulled over several days: a meeting that lasts from the first to the last of them.
    const [first, last] = [from.day, to.day].sort((one, other) => one - other);
    return { all_day: true, start: time.dayText(first), end: time.dayText(last) };
  }
  const second = to.minute === null ? 0 : to.minute;
  const [low, high] = [from.minute, second].sort((one, other) => one - other);
  const start = Math.floor(low / SNAP) * SNAP;
  return { all_day: false, start: time.wallText(from.day, start), end: time.wallText(from.day,
    Math.min(DAY_MINUTES - 1, Math.max(start + SNAP, snap(high)))) };
}

function previewOf(entry, place) {
  const ghost = document.querySelector(".cal-ghost") || document.body.appendChild(make("div", { class: "cal-ghost" }));
  const day = time.dayNumber(place.start);
  const column = document.querySelector(place.all_day ? `.cal-band-day[data-day="${day}"], .cal-month-day[data-day="${day}"]`
    : `.cal-day[data-day="${day}"], .cal-month-day[data-day="${day}"]`);
  if (!column) {
    return;
  }
  const area = column.getBoundingClientRect();
  const isTimed = !place.all_day && column.classList.contains("cal-day");
  const length = place.all_day ? 0 : (time.dayNumber(place.end) - day) * DAY_MINUTES + minutesOf(place.end) - minutesOf(place.start);
  const top = isTimed ? area.top + pixels(minutesOf(place.start)) : area.top + 2;
  const last = place.all_day
    ? document.querySelector(`.cal-band-day[data-day="${time.dayNumber(place.end)}"], .cal-month-day[data-day="${time.dayNumber(place.end)}"]`) : null;
  Object.assign(ghost.style, { left: `${area.left + 2}px`, top: `${top}px`,
    height: `${isTimed ? Math.max(SHORTEST_PX, pixels(length)) : 24}px`,
    width: `${(last && last.getBoundingClientRect().top === area.top ? last.getBoundingClientRect().right - area.left : area.width) - 4}px` });
  ghost.className = `cal-ghost tone-${entry ? colourOf(entry) : "blue"}`;
  ghost.replaceChildren(make("b", { text: entry?.title || "Новая встреча" }),
    make("time", { text: place.all_day ? "весь день" : `${clockWords(place.start.slice(11))} - ${clockWords(place.end.slice(11))}` }));
}
const dropPreview = () => document.querySelector(".cal-ghost")?.remove();

// One listener for the grid and the month. onSwipe(direction) for a finger that goes sideways over an empty place.
export function addPointer(surface, { onSwipe, isMonth = false }) {
  let isFingerHeld = false;
  surface.addEventListener("touchmove", touched => {
    if (isFingerHeld && touched.cancelable) {
      touched.preventDefault();
    }
  }, { passive: false });
  surface.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.target.closest("button, .cal-hours, input, a")) {
      return;
    }
    const chip = event.target.closest(".cal-event");
    const entry = chip?.entry;
    const start = placeUnder(event.clientX, event.clientY);
    if (!start) {
      return;
    }
    const isTouch = event.pointerType !== "mouse";
    const stretch = event.target.dataset.role;
    const mode = !entry ? "new" : ["stretch", "stretch-day"].includes(stretch) ? "stretch" : "move";
    const grab = { day: isMonth || entry?.all_day ? start.day : entry ? time.dayNumber(entry.start) : start.day, isMonth,
      offset: entry && !entry.all_day && start.minute !== null
        ? start.minute - minutesOf(entry.start) - (time.dayNumber(entry.start) - start.day) * DAY_MINUTES : 0 };
    let isHeld = !isTouch;
    let isMoving = false;
    let place = null;
    let isSwipe = false;
    const hold = isTouch ? setTimeout(() => {
      isHeld = true;
      isFingerHeld = true;
      chip?.classList.add("is-held");
      navigator.vibrate?.(10);
    }, HOLD_MS) : 0;

    const onMove = moved => {
      const [dx, dy] = [moved.clientX - event.clientX, moved.clientY - event.clientY];
      if (!isMoving && Math.hypot(dx, dy) < MOVED_PX) {
        return;
      }
      if (!isHeld) {
        clearTimeout(hold);
        isSwipe ||= Math.abs(dx) > Math.abs(dy) * 1.5;
        return;
      }
      isMoving = true;
      cal.isPulled = true;
      const target = placeUnder(moved.clientX, moved.clientY);
      if (!target || (entry && !canMove(entry))) {
        return;
      }
      if (mode === "new") {
        place = isMonth ? newPlace({ day: start.day, minute: null }, { day: target.day, minute: null }) : newPlace(start, target);
      } else if (mode === "move") {
        place = placeAfterDrop(entry, target, grab);
      } else if (entry.all_day) {
        place = { all_day: true, isResized: true, start: entry.start,
          end: time.dayText(Math.max(time.dayNumber(entry.start), target.day)) };
      } else if (target.minute !== null) {
        const end = time.wallText(target.day, 0);
        const wall = time.addMinutes(end, snap(target.minute));
        place = wall > time.addMinutes(entry.start, SNAP) ? { all_day: false, isResized: true, start: entry.start, end: wall }
          : { all_day: false, isResized: true, start: entry.start, end: time.addMinutes(entry.start, SNAP) };
      }
      if (place) {
        previewOf(entry, place);
      }
    };
    const finish = async ended => {
      clearTimeout(hold);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", finish);
      removeEventListener("pointercancel", finish);
      isFingerHeld = false;
      cal.isPulled = false;
      chip?.classList.remove("is-held");
      dropPreview();
      if (ended.type === "pointercancel") {
        return;
      }
      const dx = ended.clientX - event.clientX;
      if (isTouch && !isHeld && isSwipe && Math.abs(dx) > SWIPE_PX) {
        onSwipe?.(dx < 0 ? 1 : -1);
        return;
      }
      if (isMoving && place) {
        await (mode === "new" ? cal.startDraft(place) : place.start === entry.start && place.end === entry.end
          && place.all_day === entry.all_day ? null : moveEntry(entry, place));
      } else if (!isMoving && !isSwipe && Math.hypot(dx, ended.clientY - event.clientY) < MOVED_PX * 2) {
        if (entry) {
          cal.openEntry(entry, { isAdding: ended.shiftKey, isMany: ended.ctrlKey || ended.metaKey });
        } else {
          const from = start.minute === null ? null : Math.floor(start.minute / 30) * 30;
          await cal.startDraft(from === null ? { all_day: true, start: time.dayText(start.day), end: time.dayText(start.day) }
            : { all_day: false, start: time.wallText(start.day, from), end: time.addMinutes(time.wallText(start.day, from),
              cal.data.settings.length) });
        }
      }
    };
    addEventListener("pointermove", onMove);
    addEventListener("pointerup", finish);
    addEventListener("pointercancel", finish);
  });
  surface.addEventListener("keydown", event => {
    const { entry } = event.target;
    if (entry && ["Enter", " "].includes(event.key)) {
      event.preventDefault();
      cal.openEntry(entry, { isAdding: event.shiftKey });
    }
  });
}

// ---------------- the whole ----------------
export function drawGrid({ openZones, onSwipe }) {
  const days = shownDays();
  const entries = [...allEntries(), ...(cal.draft ? [cal.draft] : [])];
  const { names, hours, count } = drawHours(days, openZones);
  const { band, fold } = drawBand(entries, days);
  const today = nowPlace();
  const heads = make("div", { class: "cal-heads" },
    days.map(day => make("button", { type: "button", class: `cal-head ${day === today.day ? "is-today" : ""}`, data: { day: String(day) },
    "aria-label": `Открыть день ${time.dayText(day)}`, onclick: () => cal.show("day", day) }, make("span", { text: dayName(day) }),
      make("b", { text: String(dateNumber(day)) }))));
  heads.style.gridTemplateColumns = `repeat(${days.length}, minmax(0, 1fr))`;
  const columns = make("div", { class: "cal-days", data: { role: "days" } }, days.map((day, index) => {
    // Named by hand: a cell taken by the line of "now" would push the days after it to the right.
    const column = drawDay(entries, day);
    column.style.gridColumn = index + 1;
    return column;
  }));
  columns.style.gridTemplateColumns = `repeat(${days.length}, minmax(0, 1fr))`;
  columns.style.height = `${pixels(DAY_MINUTES)}px`;
  columns.style.setProperty("--hour", `${hourHeight()}px`);
  if (days.includes(today.day)) {
    const line = make("div", { class: "cal-now", data: { role: "now" } });
    line.style.top = `${pixels(today.minute)}px`;
    line.style.gridColumn = days.indexOf(today.day) + 1;
    columns.append(line);
  }
  const body = make("div", { class: "cal-body" }, hours, columns);
  const grid = make("div", { class: "cal-grid", data: { role: "grid" } }, make("div", { class: "cal-top" }, names, heads, fold, band),
    body);
  grid.style.setProperty("--hours-width", `${Math.max(56, count * 52)}px`);
  addPointer(grid, { onSwipe });
  return grid;
}

export function scrollToHour(grid) {
  const { hours } = cal.data;
  const today = nowPlace();
  const hour = shownDays().includes(today.day) ? Math.max(0, Math.min(today.minute / 60 - 2, 23)) : time.minuteOf(hours.from) / 60 - 1;
  grid.scrollTop = pixels(hour * 60);
}
