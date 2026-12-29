// The calendar of a table: a month or a week, rows on their days, the rows without a date beside it. On a phone the month is small and a
// press on a day shows what stands on it (spec WK-03 «Календарь»). grid is the open table (tableview.js).
import { button, iconButton, make } from "./dom.js";
import { isPhone } from "./state.js";
import { settings } from "./settings.js";
import { followDrag, paintClass } from "./tablebody.js";
import { rowTitle } from "./tabledata.js";
import { columnBy, dayKey, isMovable, keyOf, MONTHS, numberOf, periodOf, shifted, WEEKDAYS } from "./tableperiods.js";
import { childrenOf } from "./worklinks.js";

const MOST_DOTS = 3;
const MOST_WITHOUT = 100;

// The day a calendar opens on: the one the reader left, else today's month when it has rows, else the nearest one that has.
function openDay(grid, starts, today) {
  if (grid.memory.day) {
    return grid.memory.day;
  }
  const hasThisMonth = starts.some(entry => entry.slice(0, 7) === today.slice(0, 7));
  return hasThisMonth ? today : starts.find(entry => entry > today) || starts[starts.length - 1] || today;
}

function drawEvent(grid, { row, period }, key) {
  const { table, view } = grid;
  const inner = view.nested === "flat" ? 0 : childrenOf(table, row).length;
  const isLast = period.end === key;
  const event = make("button", { type: "button", class: `event ${paintClass(grid, row)} ${period.start < key ? "goes-on" : ""}`,
    data: { row: row.row },
    onclick: () => event.dataset.dragged || grid.openRow(row) },
  make("span", {}, period.clock && period.start === key ? make("small", { text: `${period.clock} ` }) : null,
    `${rowTitle(row) || "Без названия"}${inner ? ` · ${inner}` : ""}`), isLast && isMovable(grid) ? make("i", { class: "event-end",
      title: "Потяните, чтобы продлить" }) : null);
  event.addEventListener("pointerdown", start => dragEvent(grid, event, row, key, start));
  return event;
}

const dayAt = event => document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest(".day")).find(Boolean);

function dragEvent(grid, event, row, fromDay, start) {
  if (start.pointerType !== "mouse" || start.button || !isMovable(grid)) {
    return;
  }
  const isEnd = start.target.className === "event-end";
  let target = null;
  followDrag(start, { onMove(move) {
    event.dataset.dragged = "1";
    target = dayAt(move);
    if (isEnd) {
      grid.box.querySelectorAll(".day").forEach(day => day.classList.toggle("is-stretched", !!target && day.dataset.day > fromDay
        && day.dataset.day <= target.dataset.day));
      return;
    }
    event.classList.add("is-dragged");
    event.style.transform = `translate(${move.clientX - start.clientX}px, ${move.clientY - start.clientY}px)`;
  }, onDrop() {
    event.style.transform = "";
    event.classList.remove("is-dragged");
    grid.box.querySelectorAll(".is-stretched").forEach(day => day.classList.remove("is-stretched"));
    setTimeout(() => delete event.dataset.dragged);
    const days = target && grid.box.contains(target) ? numberOf(target.dataset.day) - numberOf(fromDay) : 0;
    const { start: first, end } = periodOf(grid, row);
    const shift = isEnd ? Math.max(days, numberOf(first) - numberOf(end)) : days;
    if (shift) {
      grid.saveCells(row, shifted(grid, row, isEnd ? 0 : shift, shift));
    }
  } });
}

// Rows without a date: a list beside the calendar, a row is dragged from it to its day.
function drawWithout(grid, rows) {
  return make("aside", { class: "no-date", "aria-label": "Строки без даты" }, make("strong", { text: "Без даты" }), rows.slice(0,
    MOST_WITHOUT).map(row => {
    const entry = make("button", { type: "button", class: `event ${paintClass(grid, row)}`, data: { row: row.row },
      onclick: () => entry.dataset.dragged || grid.openRow(row) }, make("span", { text: rowTitle(row) || "Без названия" }));
    entry.addEventListener("pointerdown", start => {
      if (start.pointerType !== "mouse" || start.button || !isMovable(grid)) {
        return;
      }
      let target = null;
      followDrag(start, { onMove(move) {
        entry.dataset.dragged = "1";
        entry.classList.add("is-dragged");
        entry.style.transform = `translate(${move.clientX - start.clientX}px, ${move.clientY - start.clientY}px)`;
        target = dayAt(move);
      }, onDrop() {
        entry.style.transform = "";
        entry.classList.remove("is-dragged");
        setTimeout(() => delete entry.dataset.dragged);
        if (target && grid.box.contains(target)) {
          grid.saveCells(row, { [grid.view.date]: target.dataset.day });
        }
      } });
    });
    return entry;
  }), rows.length > MOST_WITHOUT ? make("small", { class: "soft", text: `и ещё ${rows.length - MOST_WITHOUT}` }) : null);
}

export function drawCalendar(grid) {
  const { table, view, rows, memory } = grid;
  if (!columnBy(table, view.date)) {
    return make("p", { class: "empty", text: "Календарю нужна колонка с датой. Нажмите на название вида и выберите её." });
  }
  const dated = rows.map(row => ({ row, period: periodOf(grid, row) }));
  const known = dated.filter(entry => entry.period);
  const without = dated.filter(entry => !entry.period).map(entry => entry.row);
  const today = dayKey(new Date());
  const isWeek = view.by === "week";
  const open = openDay(grid, known.map(entry => entry.period.start).sort(), today);
  const [year, month, day] = open.split("-").map(Number);
  const go = date => {
    memory.day = dayKey(date);
    grid.remember();
    grid.draw();
  };
  const step = shift => () => go(isWeek ? new Date(year, month - 1, day + shift * 7) : new Date(year, month - 1 + shift, 1));
  const first = isWeek ? new Date(year, month - 1, day) : new Date(year, month - 1, 1);
  const weekStart = view.weekstart ? (view.weekstart === "sunday" ? 6 : 0) : settings.own.week || 0;
  const lead = ((first.getDay() + 6) % 7 - weekStart + 7) % 7;
  const count = isWeek ? 7 : Math.ceil((lead + new Date(year, month, 0).getDate()) / 7) * 7;
  const from = numberOf(dayKey(first)) - lead;
  const weekdays = Array.from({ length: 7 }, (_, index) => (index + weekStart) % 7).filter(weekday => !view.noweekends || weekday < 5);
  const keys = Array.from({ length: count }, (_, index) => ({ key: keyOf(from + index), weekday: (index + weekStart) % 7 }))
    .filter(({ weekday }) => !view.noweekends || weekday < 5);
  const onDay = key => known.filter(({ period }) => period.start <= key && period.end >= key);
  const add = key => iconButton("plus", `Добавить на ${key}`, () => grid.newRow({ [view.date]: key }), { class: "day-add" });
  const isSmall = isPhone() && !isWeek;
  const chosen = !isSmall ? "" : memory.phoneDay?.slice(0, 7) === open.slice(0, 7) ? memory.phoneDay : onDay(open).length || open === today
    ? open
    : keys.find(({ key }) => key.slice(0, 7) === open.slice(0, 7) && onDay(key).length)?.key || open;
  const cells = keys.map(({ key, weekday }) => {
    const inside = onDay(key);
    const isOther = !isWeek && Number(key.slice(5, 7)) !== month;
    const names = ["day", isOther ? "is-other" : "", key === today ? "is-today" : "", inside.length ? "" : "is-empty", key === chosen
      ? "is-chosen" : "",
      weekday > 4 ? "is-off" : ""].join(" ");
    const number = make("span", { class: "day-number" }, make("b", { text: Number(key.slice(8)) }), make("small",
      { text: WEEKDAYS[weekday] }));
    if (isSmall) {
      return make("button", { type: "button", class: names, "aria-label": `${key}: ${inside.length}`, data: { day: key }, onclick: () => {
        memory.phoneDay = key;
        grid.draw();
      } }, number, make("span", { class: "day-dots" }, inside.slice(0, MOST_DOTS).map(() => make("i"))));
    }
    return make("div", { class: names, data: { day: key } }, number, inside.map(entry => drawEvent(grid, entry, key)), isMovable(grid)
      && !isOther ? add(key) : null);
  });
  const noDates = without.length ? button(`Без даты: ${without.length}`, () => {
    memory.isListOpen = !memory.isListOpen;
    grid.draw();
  }, { class: "quiet small no-date-toggle", "aria-expanded": String(!!memory.isListOpen) }) : null;
  const days = make("div", { class: `days ${isWeek ? "is-week" : ""} ${isSmall ? "is-small" : ""} ${view.noweekends ? "is-short" : ""}` },
    cells);
  return make("div", { class: "calendar" }, make("header", {}, iconButton("chevron", isWeek ? "Прошлая неделя" : "Прошлый месяц", step(-1),
    { class: "is-back" }), make("strong", { text: `${MONTHS[month - 1]} ${year}` }), iconButton("chevron", isWeek ? "Следующая неделя"
      : "Следующий месяц",
    step(1)), button("Сегодня", () => {
    memory.phoneDay = today;
    go(new Date());
  }, { class: "quiet small" }), noDates),
  make("div", { class: "calendar-body" }, make("div", { class: "calendar-days" },
    make("div", { class: `weekdays ${isSmall ? "is-small" : ""} ${view.noweekends ? "is-short" : ""}` },
      weekdays.map(weekday => make("span", { text: WEEKDAYS[weekday] }))), days,
    isSmall ? make("section", { class: "day-list", data: { list: chosen } }, make("header", {}, make("strong",
      { text: `${Number(chosen.slice(8))} ${MONTHS[month - 1].toLowerCase()
      .replace(/[ьй]$/, "я").replace(/т$/, "та")}` }), isMovable(grid) ? add(chosen) : null),
    onDay(chosen).length ? onDay(chosen).map(entry => drawEvent(grid, entry, chosen)) : make("p", { class: "soft",
      text: "На этот день записей нет" })) : null),
  memory.isListOpen && without.length ? drawWithout(grid, without) : null));
}
