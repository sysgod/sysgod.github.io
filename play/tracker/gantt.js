// «Сроки»: bars on a time scale. A mouse, or a finger after a short hold, drags a bar, its ends and the arrow to another bar; whoever waits moves by itself (operation reschedule).
import { addDays, dayNumber, fromIso, html, isoDate, plural, raw, shortDate, toast } from "tracker/base";
import { api, attempt, canEdit, isClosed } from "tracker/api";
import { empty } from "tracker/views";

const LINE_HEIGHT = 34;
const SCALE_KEY = "tracker_scale";
const SCALES = { days: ["Дни", 28], weeks: ["Недели", 11], months: ["Месяцы", 4] };
const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

const scaleName = () => SCALES[localStorage.getItem(SCALE_KEY)] ? localStorage.getItem(SCALE_KEY) : "days";
export const setScale = name => localStorage.setItem(SCALE_KEY, name);

function headOf(days, width, today) {
  const isShown = (day, index) => width > 20 || (width > 8 ? fromIso(day).getDay() === 1 : day.endsWith("-01")) || (index === 0 && width > 20);
  return days.map((day, index) => {
    const isMonth = day.endsWith("-01") || index === 0;
    const number = isShown(day, index) && width > 8 ? Number(day.slice(8)) : "";
    return isMonth || number !== "" ? html`<span class="${day === today ? "today" : ""} ${width > 20 && [0, 6].includes(fromIso(day).getDay()) ? "weekend" : ""}"
      style="left:${index * width}px;width:${Math.max(width, 18)}px">${isMonth ? html`<b>${MONTHS[Number(day.slice(5, 7)) - 1]}${width < 20 ? ` ${day.slice(2, 4)}` : ""}</b>` : ""}${number}</span>` : "";
  });
}

export function timelineView(items) {
  const dated = items.filter(item => item.due_date || item.start_date).map(item => ({ ...item, from: item.start_date || item.due_date,
    to: item.due_date && item.due_date >= (item.start_date || "") ? item.due_date : item.start_date }))
    .sort((left, right) => left.from.localeCompare(right.from) || left.to.localeCompare(right.to));
  if (!dated.length) {
    return empty("Нет записей со сроками", "Поставь в карточке «Начало» и «Срок»: запись появится полосой на этой шкале.");
  }
  const scale = scaleName();
  const [, width] = SCALES[scale];
  const today = isoDate(new Date());
  const begin = addDays([today, ...dated.map(item => item.from)].sort()[0], -3);
  const end = addDays([today, ...dated.map(item => item.to)].sort().at(-1), Math.round(400 / width));
  const count = Math.min(Math.max(dayNumber(end) - dayNumber(begin) + 1, Math.ceil(innerWidth / width)), 1100);
  const left = day => (dayNumber(day) - dayNumber(begin)) * width;
  const place = new Map(dated.map((item, index) => [item.code, { index, start: left(item.from), stop: left(item.to) + width }]));
  const arrows = dated.flatMap(item => (item.waits_for || []).filter(code => place.has(code)).map(code => {
    const [source, target] = [place.get(code), place.get(item.code)];
    const startY = source.index * LINE_HEIGHT + LINE_HEIGHT / 2;
    const stopY = target.index * LINE_HEIGHT + LINE_HEIGHT / 2;
    return `<path d="M${source.stop} ${startY} h8 V${stopY} H${target.start - 2}" marker-end="url(#arrow)" class="${source.stop > target.start ? "bad" : ""}"/>`;
  }));
  const days = Array.from({ length: count }, (_, index) => addDays(begin, index));
  const canDrag = item => canEdit() && !isClosed(item.status);
  const height = dated.length * LINE_HEIGHT + 20;
  return html`<div class="scalebar">${Object.entries(SCALES).map(([name, [title]]) => html`<button type="button" class="chipbutton ${name === scale ? "on" : ""}" data-act="scale"
      data-scale="${name}">${title}</button>`)}<span class="muted finehint">${canEdit() ? "Тяни полосу или её край мышью. Кружок справа: протяни к записи, которая ждёт эту."
      : ""}</span><span class="muted fingerhint">${canEdit() ? "Подержи полосу или её край и веди пальцем." : ""}</span></div>
    <div class="timeline" data-today="${left(today)}" data-day-width="${width}"><div class="timebody" style="width:${count * width}px"><div class="timehead">${headOf(days, width, today)}</div>
    <div class="timelines" style="height:${height}px"><i class="now" style="left:${left(today) + width / 2}px"></i>
      <svg width="${count * width}" height="${height}" aria-hidden="true"><defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
        <path d="M0 0L8 4L0 8z"/></marker></defs>${raw(arrows.join(""))}</svg>
      ${dated.map((item, index) => html`<a class="bar t-${item.type} ${isClosed(item.status) ? "closed" : ""} ${item.subtype === "milestone" ? "milestone" : ""}" href="#/item/${item.code}"
        title="${item.title}: ${shortDate(item.from)} – ${shortDate(item.to)}" ${canDrag(item) ? raw(`data-bar="${item.code}" data-from="${item.from}" data-to="${item.to}"
        data-started="${item.start_date ? 1 : ""}"`) : ""} style="top:${index * LINE_HEIGHT + 4}px;left:${left(item.from)}px;width:${Math.max(6, left(item.to) - left(item.from) + width - 2)}px">
        <span>${item.title}</span>${canDrag(item) && item.subtype !== "milestone" ? html`<i class="edge first" data-edge="first"></i><i class="edge last" data-edge="last"></i>` : ""}
        ${canDrag(item) ? html`<i class="joint" data-edge="joint"></i>` : ""}</a>`)}</div></div></div>`;
}

// ---------------------------------------------------------------- drag: a mouse at once, a finger after a hold, so scrolling stays free

const HOLD_MS = 350;
const FINGER_SLIP = 8;
let held = null;

function release() {
  clearTimeout(held?.timer);
  held?.bar.classList.remove("held");
  held?.hint?.remove();
  held?.target?.classList.remove("over");
  const finished = held;
  held = null;
  document.body.classList.remove("dragging");
  return finished;
}

document.addEventListener("pointerdown", event => {
  const bar = event.target.closest?.("[data-bar]");
  if (!bar || event.button !== 0 || held) {
    return;
  }
  const isFinger = event.pointerType === "touch";
  if (!isFinger) {
    event.preventDefault();
  }
  const edge = event.target.dataset.edge || "";
  held = { bar, edge, x: event.clientX, days: 0, width: Number(bar.closest(".timeline").dataset.dayWidth), from: bar.dataset.from, to: bar.dataset.to, isMoved: false,
    left: bar.offsetLeft, size: bar.offsetWidth, y: event.clientY, pointer: event.pointerId, isReady: !isFinger };
  if (isFinger) {
    const waiting = held;
    held.timer = setTimeout(() => {
      waiting.isReady = true;
      bar.classList.add("held");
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
  if (held && event.target.closest?.("[data-bar]") && !held.isMoved && held.timer) {
    event.preventDefault();
  }
});

function datesOf({ edge, from, to, days }) {
  const first = edge === "last" ? from : addDays(from, days);
  const last = edge === "first" ? to : addDays(to, days);
  return first > last ? { from: edge === "first" ? last : first, to: edge === "first" ? last : first } : { from: first, to: last };
}

document.addEventListener("pointermove", event => {
  if (!held || event.pointerId !== held.pointer) {
    return;
  }
  const distance = event.clientX - held.x;
  if (!held.isReady) {
    if (Math.hypot(distance, event.clientY - held.y) > FINGER_SLIP) {
      release();
    }
    return;
  }
  if (!held.isMoved && Math.abs(distance) < 5 && held.edge !== "joint") {
    return;
  }
  if (!held.isMoved) {
    held.isMoved = true;
    held.hint = Object.assign(document.createElement("div"), { className: "charttip" });
    document.body.append(held.hint);
    document.body.classList.add("dragging");
  }
  held.hint.style.left = `${event.clientX + 14}px`;
  held.hint.style.top = `${event.clientY + 16}px`;
  if (held.edge === "joint") {
    held.target?.classList.remove("over");
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-bar]");
    held.target = under && under !== held.bar ? under : null;
    held.target?.classList.add("over");
    held.hint.textContent = held.target ? `${held.target.dataset.bar} будет ждать ${held.bar.dataset.bar}` : "Протяни к записи, которая ждёт эту";
    return;
  }
  held.days = Math.round(distance / held.width);
  const dates = datesOf(held);
  held.bar.style.left = `${held.left + (dayNumber(dates.from) - dayNumber(held.from)) * held.width}px`;
  held.bar.style.width = `${Math.max(6, held.size + (dayNumber(dates.to) - dayNumber(dates.from) - dayNumber(held.to) + dayNumber(held.from)) * held.width)}px`;
  held.hint.textContent = dates.from === dates.to ? shortDate(dates.to) : `${shortDate(dates.from)} – ${shortDate(dates.to)}`;
});

async function join(blocker, blocked) {
  const { item } = await api("show", { code: blocked });
  await api("set", { code: blocked, changes: { blocked_by: [...new Set([...(item.blocked_by || []), blocker])] } });
  toast(`${blocked} ждёт ${blocker}`);
}

async function move({ bar, edge, from, to }, dates) {
  const code = bar.dataset.bar;
  const hasStart = bar.dataset.started || edge === "first" || dates.from !== dates.to;
  const { moved } = await api("reschedule", { code, due_date: dates.to, ...(hasStart ? { start_date: dates.from } : {}) });
  toast(moved.length ? `${code} перенесена, за ней сдвинуто: ${plural(moved.length, "запись", "записи", "записей")}` : `${code}: срок ${shortDate(dates.to)}`, { action: "Вернуть", onAction: async () => {
    await attempt(() => api("set", { code, changes: { due_date: to, ...(hasStart ? { start_date: bar.dataset.started ? from : "" } : {}) } }));
    for (const item of moved) {
      await attempt(() => api("set", { code: item.code, changes: item.before }));
    }
    window.dispatchEvent(new CustomEvent("tracker:changed"));
  } });
}

document.addEventListener("pointerup", async () => {
  const finished = release();
  if (!finished?.isMoved) {
    return;
  }
  const swallow = click => {
    click.preventDefault();
    click.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 50);
  if (finished.edge === "joint") {
    if (finished.target) {
      await attempt(() => join(finished.bar.dataset.bar, finished.target.dataset.bar));
    }
  } else if (finished.days) {
    await attempt(() => move(finished, datesOf(finished)));
  }
  window.dispatchEvent(new CustomEvent("tracker:changed"));
});
document.addEventListener("pointercancel", release);

export const isMovingBar = () => !!held?.isMoved;

// ---------------------------------------------------------------- a calendar file for Google Calendar, Outlook and phones

const icsText = text => String(text).replace(/[\\;,]/g, sign => `\\${sign}`).replace(/\r?\n/g, "\\n");

export function icsOf(items) {
  const stamp = `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const day = text => text.replaceAll("-", "");
  const events = items.filter(item => item.due_date).flatMap(item => {
    const first = item.start_date && item.start_date <= item.due_date ? item.start_date : item.due_date;
    const time = item.due_time ? [`DTSTART:${day(item.due_date)}T${item.due_time.replace(":", "")}00`, `DTEND:${day(item.due_date)}T${item.due_time.replace(":", "")}00`]
      : [`DTSTART;VALUE=DATE:${day(first)}`, `DTEND;VALUE=DATE:${day(addDays(item.due_date, 1))}`];
    return ["BEGIN:VEVENT", `UID:${item.code}@studio-tracker`, `DTSTAMP:${stamp}`, ...time, `SUMMARY:${icsText(`${item.code} ${item.title}`)}`, "END:VEVENT"];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Studio tracker//RU", ...events, "END:VCALENDAR", ""].join("\r\n");
}
