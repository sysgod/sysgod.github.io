// The views of a table that stand on dates: calendar and timeline. grid is the open table (tableview.js).
import { button, iconButton, make } from "./dom.js";
import { chipClass } from "./tablecells.js";
import { followDrag, groupsOf, paintClass } from "./tablebody.js";
import { CHOICE_TYPES, relationNames } from "./table.js";
import { plainValue, rowTitle } from "./tabledata.js";

const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const DAY_MS = 86400000;
const DAY_WIDTH = { week: 72, month: 30, quarter: 12, year: 4 };
export const TIMELINE_STEPS = { week: "Неделя", month: "Месяц", quarter: "Квартал", year: "Год" };
const LINE_HEIGHT = 38;
const HEAD_HEIGHT = 46;
const LONGEST_DAYS = 1100;

export const dayKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const numberOf = key => Math.round(Date.parse(`${key}T00:00:00Z`) / DAY_MS);
const keyOf = number => new Date(number * DAY_MS).toISOString().slice(0, 10);
const byName = (table, name) => table.columns.find(column => column.name.toLowerCase() === String(name || "").toLowerCase());

// { start, end } as day keys, or null. The end stands in the same cell or in the column named by "end".
export function periodOf(grid, row) {
  const column = byName(grid.table, grid.view.date);
  const text = column ? String(plainValue(grid.read(row, column)) ?? "") : "";
  const [start, own = ""] = text.split(" → ");
  if (!/^\d{4}-\d{2}-\d{2}/.test(start)) {
    return null;
  }
  const last = byName(grid.table, grid.view.end);
  const other = last ? String(plainValue(grid.read(row, last)) ?? "") : "";
  const end = [other, own, start].find(value => /^\d{4}-\d{2}-\d{2}/.test(value)).slice(0, 10);
  return { start: start.slice(0, 10), end: end < start.slice(0, 10) ? start.slice(0, 10) : end };
}

// New cells of a row moved by some days or with a new end: times and reminders of the cell stay.
function shifted(grid, row, startShift, endShift) {
  const column = byName(grid.table, grid.view.date);
  const cell = row.cells[grid.table.columns.indexOf(column)];
  const [period, remind = ""] = cell.split(" ⏰");
  const [start, own = ""] = period.split(" → ");
  const move = (text, days) => keyOf(numberOf(text.slice(0, 10)) + days) + text.slice(10);
  const last = byName(grid.table, grid.view.end);
  const values = {};
  const next = move(start, startShift);
  if (last && row.cells[grid.table.columns.indexOf(last)]) {
    values[last.name] = move(row.cells[grid.table.columns.indexOf(last)], endShift);
  }
  const hasOwnEnd = !last && (own || endShift !== startShift);
  const end = hasOwnEnd ? move(own || start.slice(0, 10), endShift) : "";
  values[column.name] = `${next}${end && end.slice(0, 10) > next.slice(0, 10) ? ` → ${end}` : ""}${remind ? ` ⏰${remind}` : ""}`;
  return values;
}

const isMovable = grid => grid.canEdit && byName(grid.table, grid.view.date)?.type === "date";

export function drawCalendar(grid) {
  const { table, view, rows, canEdit } = grid;
  if (!byName(table, view.date)) {
    return make("p", { class: "empty", text: "Календарю нужна колонка с датой. Нажмите на название вида и выберите её." });
  }
  const dated = rows.map(row => ({ row, period: periodOf(grid, row) })).filter(entry => entry.period);
  const today = dayKey(new Date());
  const starts = dated.map(entry => entry.period.start).sort();
  const isWeek = view.by === "week";
  const known = grid.memory.day || starts.find(entry => entry.slice(0, 7) >= today.slice(0, 7)) || starts[starts.length - 1] || today;
  const [year, month, day] = (starts.some(entry => entry.slice(0, 7) === today.slice(0, 7)) && !grid.memory.day ? today : known).split("-")
    .map(Number);
  const go = date => {
    grid.memory.day = dayKey(date);
    grid.draw();
  };
  const step = shift => () => go(isWeek ? new Date(year, month - 1, day + shift * 7) : new Date(year, month - 1 + shift, 1));
  const first = isWeek ? new Date(year, month - 1, day) : new Date(year, month - 1, 1);
  const lead = (first.getDay() + 6) % 7;
  const count = isWeek ? 7 : Math.ceil((lead + new Date(year, month, 0).getDate()) / 7) * 7;
  const cells = Array.from({ length: count }, (_, position) => {
    const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + position - lead);
    const key = dayKey(date);
    const inside = dated.filter(({ period }) => period.start <= key && period.end >= key);
    const isOther = !isWeek && date.getMonth() !== month - 1;
    const className = `day ${isOther ? "is-other" : ""} ${key === today ? "is-today" : ""} ${inside.length ? "" : "is-empty"}`;
    return make("div", { class: className, data: { day: key } },
      make("span", { class: "day-number" }, make("b", { text: date.getDate() }), make("small", { text: WEEKDAYS[position % 7] })),
      inside.map(({ row, period }) => {
        const event = button(rowTitle(row) || "Без названия", () => event.dataset.dragged || grid.openRow(row),
          { class: `event ${paintClass(grid, row)} ${period.start < key ? "goes-on" : ""}`, data: { row: row.row } });
        event.addEventListener("pointerdown", start => dragEvent(grid, event, row, key, start));
        return event;
      }), canEdit && !isOther ? iconButton("plus", `Добавить на ${key}`, () => grid.newRow({ [view.date]: key }), { class: "day-add" })
        : null);
  });
  const without = rows.length - dated.length;
  return make("div", { class: "calendar" }, make("header", {}, iconButton("chevron", isWeek ? "Прошлая неделя" : "Прошлый месяц", step(-1),
    { class: "is-back" }),
    make("strong", { text: `${MONTHS[month - 1]} ${year}` }), iconButton("chevron", isWeek ? "Следующая неделя" : "Следующий месяц",
      step(1)),
    button("Сегодня", () => go(new Date()), { class: "quiet small" }), without ? make("small", { text: `без даты: ${without}` }) : null),
  make("div", { class: "weekdays" }, WEEKDAYS.map(name => make("span", { text: name }))),
  make("div", { class: `days ${isWeek ? "is-week" : ""}` }, cells));
}

function dragEvent(grid, event, row, fromDay, start) {
  if (start.pointerType !== "mouse" || start.button || !isMovable(grid)) {
    return;
  }
  let target = null;
  followDrag(start, { onMove(move) {
    event.dataset.dragged = "1";
    event.classList.add("is-dragged");
    event.style.transform = `translate(${move.clientX - start.clientX}px, ${move.clientY - start.clientY}px)`;
    target = document.elementsFromPoint(move.clientX, move.clientY).map(element => element.closest(".day")).find(Boolean);
  }, onDrop() {
    event.style.transform = "";
    event.classList.remove("is-dragged");
    setTimeout(() => delete event.dataset.dragged);
    const days = target && grid.box.contains(target) ? numberOf(target.dataset.day) - numberOf(fromDay) : 0;
    if (days) {
      grid.saveCells(row, shifted(grid, row, days, days));
    }
  } });
}

// ---------------- timeline ----------------
function drawScale(from, days, width, step) {
  const marks = [];
  for (let day = 0; day < days; day++) {
    const [year, month, date] = keyOf(from + day).split("-").map(Number);
    if (date === 1 || day === 0) {
      const mark = make("b", { text: day === 0 && date > 25 ? "" : `${MONTHS[month - 1]}${month === 1 || day === 0 ? ` ${year}` : ""}` });
      mark.style.left = `${day * width}px`;
      marks.push(mark);
    }
    const weekday = (from + day + 3) % 7;
    if (step === "week" || step === "month" ? true : step === "quarter" && weekday === 0) {
      const mark = make("span", { text: step === "week" ? `${WEEKDAYS[weekday]} ${date}` : String(date),
        class: weekday > 4 ? "is-off" : "" });
      mark.style.left = `${day * width}px`;
      mark.style.width = `${step === "quarter" ? width * 7 : width}px`;
      marks.push(mark);
    }
  }
  return marks;
}

function dragBar(grid, bar, row, width, kind, start) {
  if (start.pointerType !== "mouse" || start.button || !isMovable(grid)) {
    return;
  }
  start.stopPropagation();
  const left = parseFloat(bar.style.left);
  const size = parseFloat(bar.style.width);
  let days = 0;
  followDrag(start, { onMove(event) {
    bar.dataset.dragged = "1";
    days = Math.round((event.clientX - start.clientX) / width);
    if (kind !== "end") {
      days = kind === "start" ? Math.min(days, Math.round(size / width) - 1) : days;
      bar.style.left = `${left + days * width}px`;
    }
    if (kind !== "move") {
      days = kind === "end" ? Math.max(days, 1 - Math.round(size / width)) : days;
      bar.style.width = `${size + (kind === "end" ? days : -days) * width}px`;
    }
  }, onDrop() {
    setTimeout(() => delete bar.dataset.dragged);
    if (days) {
      grid.saveCells(row, shifted(grid, row, kind === "end" ? 0 : days, kind === "start" ? 0 : days));
    } else {
      grid.draw();
    }
  } });
}

// Lines from the end of a row to the start of the rows that wait for it (the "depends" column).
function drawArrows(grid, places, size) {
  const name = grid.table.extras.find(extra => extra.kind === "depends")?.name;
  const index = name ? grid.table.columns.findIndex(column => column.name.toLowerCase() === name.toLowerCase()) : -1;
  if (index < 0) {
    return null;
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "timeline-arrows");
  svg.setAttribute("width", size.width);
  svg.setAttribute("height", size.height);
  svg.setAttribute("aria-hidden", "true");
  for (const place of places) {
    for (const wanted of relationNames(place.row.cells[index]).map(entry => entry.toLowerCase())) {
      const source = places.find(entry => rowTitle(entry.row).toLowerCase() === wanted);
      if (source) {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        const [fromX, fromY, toX, toY] = [source.left + source.width, source.top, place.left, place.top];
        const bend = toX > fromX + 14 ? (fromX + toX) / 2 : fromX + 8;
        path.setAttribute("d", `M${fromX} ${fromY}H${bend}V${toX > fromX + 14 ? toY : (fromY + toY) / 2}${toX > fromX + 14 ? "" : `H${toX - 10}V${toY}`}H${toX - 2}`);
        path.setAttribute("class", source.last >= place.first ? "is-late" : "");
        const head = document.createElementNS("http://www.w3.org/2000/svg", "path");
        head.setAttribute("d", `M${toX - 6} ${toY - 4}L${toX} ${toY}L${toX - 6} ${toY + 4}`);
        svg.append(path, head);
      }
    }
  }
  return svg;
}

export function drawTimeline(grid) {
  const { table, view, rows, canEdit } = grid;
  if (!byName(table, view.date)) {
    return make("p", { class: "empty", text: "Шкале времени нужна колонка с датой. Нажмите на название вида и выберите её." });
  }
  const step = Object.hasOwn(DAY_WIDTH, view.size) ? view.size : "month";
  const width = DAY_WIDTH[step];
  const dated = rows.map(row => ({ row, period: periodOf(grid, row) }));
  const known = dated.filter(entry => entry.period);
  const today = numberOf(dayKey(new Date()));
  const first = Math.min(...known.map(entry => numberOf(entry.period.start)), today);
  const last = Math.max(...known.map(entry => numberOf(entry.period.end)), today);
  const spare = Math.ceil(300 / width);
  const from = Math.max(first - spare, today - LONGEST_DAYS);
  const days = Math.min(last + spare * 2, from + LONGEST_DAYS) - from + 1;
  const groups = groupsOf(grid, rows).filter(group => group.rows.length);
  const lines = groups.length ? groups.flatMap(group => [{ label: group.label, count: group.rows.length },
    ...group.rows.map(row => ({ row }))]) : rows.slice(0, grid.shown).map(row => ({ row }));
  const names = [];
  const places = [];
  const field = make("div", { class: "timeline-field" });
  const tint = table.columns.find(column => CHOICE_TYPES.includes(column.type));
  lines.forEach((entry, index) => {
    if (!entry.row) {
      names.push(make("div", { class: "timeline-group", text: `${entry.label} · ${entry.count}` }));
      return;
    }
    const { row } = entry;
    names.push(make("button", { type: "button", class: "timeline-name", onclick: () => grid.openRow(row) },
      make("span", { text: rowTitle(row) || "Без названия" })));
    const period = periodOf(grid, row);
    const top = index * LINE_HEIGHT;
    if (!period) {
      if (canEdit) {
        const lane = make("div", { class: "timeline-lane", title: "Нажмите на день, чтобы поставить дату", onclick: event => {
          const day = from + Math.floor((event.clientX - lane.getBoundingClientRect().left) / width);
          grid.saveCells(row, { [view.date]: keyOf(day) });
        } });
        lane.style.top = `${top}px`;
        field.append(lane);
      }
      return;
    }
    const place = { row, first: numberOf(period.start), last: numberOf(period.end) };
    place.left = (place.first - from) * width;
    place.width = Math.max(width, (place.last - place.first + 1) * width);
    place.top = top + LINE_HEIGHT / 2;
    places.push(place);
    const choice = tint ? [plainValue(grid.read(row, tint))].flat()[0] : "";
    const bar = make("button", { type: "button",
      class: `timeline-bar ${paintClass(grid, row) || (choice ? chipClass(choice, tint) : "colour-0")}`,
      title: `${rowTitle(row)}: ${period.start}${period.end !== period.start ? ` → ${period.end}` : ""}`, data: { row: row.row },
      onclick: () => bar.dataset.dragged || grid.openRow(row) }, canEdit ? make("i", { class: "bar-start" }) : null,
        make("span", { text: rowTitle(row) || "Без названия" }),
    canEdit ? make("i", { class: "bar-end" }) : null);
    bar.style.left = `${place.left}px`;
    bar.style.width = `${place.width}px`;
    bar.style.top = `${top + 4}px`;
    bar.addEventListener("pointerdown", event => dragBar(grid, bar, row, width,
      event.target.className === "bar-start" ? "start" : event.target.className === "bar-end" ? "end" : "move", event));
    field.append(bar);
  });
  const height = Math.max(1, lines.length) * LINE_HEIGHT;
  field.style.width = `${days * width}px`;
  field.style.height = `${height}px`;
  field.style.backgroundSize = `${step === "week" || step === "month" ? width : width * 7}px 100%`;
  const now = make("i", { class: "timeline-now" });
  now.style.left = `${(today - from + 0.5) * width}px`;
  const arrows = drawArrows(grid, places, { width: days * width, height });
  field.prepend(...[now, arrows].filter(Boolean));
  const scale = make("div", { class: "timeline-scale" }, drawScale(from, days, width, step));
  scale.style.width = `${days * width}px`;
  scale.style.height = `${HEAD_HEIGHT}px`;
  const scroller = make("div", { class: "timeline-scroll", tabindex: "0", role: "region", "aria-label": "Шкала времени" }, scale, field);
  const start = known.length ? Math.min(...known.map(entry => numberOf(entry.period.start))) : today;
  const wanted = (Math.abs(today - start) * width < 1500 ? Math.min(today, start) : start) - from;
  requestAnimationFrame(() => {
    scroller.scrollLeft = grid.memory.left ?? Math.max(0, wanted * width - 60);
    scroller.addEventListener("scroll", () => {
      grid.memory.left = scroller.scrollLeft;
    }, { passive: true });
  });
  const without = rows.length - known.length;
  const steps = make("select", { "aria-label": "Масштаб", onchange: event => {
    grid.memory.left = undefined;
    grid.changeView({ size: event.target.value });
  } }, Object.entries(TIMELINE_STEPS).map(([value, text]) => make("option", { value, text })));
  steps.value = step;
  return make("div", { class: "timeline" }, make("header", {}, steps, button("Сегодня", () => {
    scroller.scrollLeft = (today - from) * width - scroller.clientWidth / 2;
  }, { class: "quiet small" }), without ? make("small", { class: "soft", text: `без даты: ${without}` }) : null),
  make("div", { class: "timeline-body" }, make("div", { class: "timeline-names" }, names), scroller));
}

