// The timeline of a table: bars on a scale from hours to five years, a table at its left, arrows between rows that wait for each other
// (spec WK-03 «Шкала»). grid is the open table (tableview.js).
import { button, iconButton, make } from "./dom.js";
import { chipClass, showValue } from "./tablecells.js";
import { calcMenu, calcText, followDrag, groupColumn, groupsOf, paintClass } from "./tablebody.js";
import { CHOICE_TYPES, relationNames } from "./table.js";
import { plainValue, ROLLUPS, rowTitle } from "./tabledata.js";
import { columnBy, dayKey, isMovable, keyOf, MONTHS, numberOf, periodOf, shifted, SHORT_MONTHS, WEEKDAYS, weekdayOf,
  writeMoment } from "./tableperiods.js";
import { TIMELINE_STEPS } from "./viewkinds.js";
import { dependsOf } from "./worklinks.js";

// width: pixels of one day; snap: the smallest step of a drag in days; most: how many days fit on the scale; lines: pixels between two
// lines.
const STEPS = {
  hours: { width: 960, snap: 1 / 96, most: 45, lines: 40 }, day: { width: 240, snap: 1 / 24, most: 180, lines: 30 }, week: { width: 72,
    lines: 72 },
  biweek: { width: 48, lines: 48 }, month: { width: 30, lines: 30 }, quarter: { width: 12, lines: 84 }, year: { width: 4, lines: 28 },
  years: { width: 1, most: 3700, lines: 0 },
};
const LINE_HEIGHT = 38;
const HEAD_HEIGHT = 46;
const LONGEST_DAYS = 1100;
const SHORTEST_BAR = 20;

function drawScale(from, days, step) {
  const { width } = STEPS[step];
  const marks = [];
  const put = (tag, day, text, size, isOff = false) => {
    const mark = make(tag, { text, class: isOff ? "is-off" : "" });
    mark.style.left = `${day * width}px`;
    if (size) {
      mark.style.width = `${size}px`;
    }
    marks.push(mark);
  };
  const hasHours = ["hours", "day"].includes(step);
  for (let day = 0; day < days; day++) {
    const [year, month, date] = keyOf(from + day).split("-").map(Number);
    const weekday = weekdayOf(from + day);
    if (hasHours) {
      put("b", day, `${WEEKDAYS[weekday]}, ${date} ${SHORT_MONTHS[month - 1]}`);
      const every = step === "hours" ? 1 : 3;
      for (let hour = 0; hour < 24; hour += every) {
        put("span", day + hour / 24, step === "hours" ? `${hour}:00` : String(hour), width / 24 * every);
      }
      continue;
    }
    if (step === "years") {
      if (day === 0 || (date === 1 && month === 1)) {
        put("b", day, String(year));
      }
      if (date === 1) {
        put("span", day, SHORT_MONTHS[month - 1], 30);
      }
      continue;
    }
    if (date === 1 || day === 0) {
      put("b", day, day === 0 && date > 25 ? "" : `${MONTHS[month - 1]}${month === 1 || day === 0 ? ` ${year}` : ""}`);
    }
    if (["week", "biweek", "month"].includes(step)) {
      put("span", day, step === "month" ? String(date) : `${WEEKDAYS[weekday]} ${date}`, width, weekday > 4);
    } else if (step === "quarter" && weekday === 0) {
      put("span", day, String(date), width * 7);
    }
  }
  return marks;
}

function dragBar(grid, bar, row, step, kind, start) {
  if (start.pointerType !== "mouse" || start.button || !isMovable(grid)) {
    return;
  }
  start.stopPropagation();
  const { width, snap = 1 } = STEPS[step];
  const left = parseFloat(bar.style.left);
  const size = parseFloat(bar.style.width);
  let days = 0;
  followDrag(start, { onMove(event) {
    bar.dataset.dragged = "1";
    days = Math.round((event.clientX - start.clientX) / width / snap) * snap;
    if (kind !== "end") {
      days = kind === "start" ? Math.min(days, size / width - snap) : days;
      bar.style.left = `${left + days * width}px`;
    }
    if (kind !== "move") {
      days = kind === "end" ? Math.max(days, snap - size / width) : days;
      bar.style.width = `${size + (kind === "end" ? days : -days) * width}px`;
    }
  }, onDrop() {
    setTimeout(() => delete bar.dataset.dragged);
    days = snap === 1 ? Math.round(days) : days;
    if (days) {
      grid.saveCells(row, shifted(grid, row, kind === "end" ? 0 : days, kind === "start" ? 0 : days));
    } else {
      grid.draw();
    }
  } });
}

// A line pulled from a bar to another one: that other row waits for this one from now on.
function drawWait(grid, row, start) {
  start.stopPropagation();
  start.preventDefault();
  const from = start.target.getBoundingClientRect();
  const pull = make("i", { class: "wait-pull" });
  const bar = start.target.closest(".timeline-bar");
  let target = null;
  followDrag(start, { onMove(event) {
    bar.dataset.dragged = "1";
    document.body.append(pull);
    const [across, down] = [event.clientX - from.left, event.clientY - from.top - 5];
    pull.style.left = `${from.left}px`;
    pull.style.top = `${from.top + 5}px`;
    pull.style.width = `${Math.hypot(across, down)}px`;
    pull.style.transform = `rotate(${Math.atan2(down, across)}rad)`;
    target?.classList.remove("is-target");
    target = document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest(".timeline-bar")).find(entry => entry
      && entry !== bar) || null;
    target?.classList.add("is-target");
  }, onDrop() {
    pull.remove();
    target?.classList.remove("is-target");
    setTimeout(() => delete bar.dataset.dragged);
    const other = target && grid.box.contains(target) ? grid.table.rows[Number(target.dataset.row) - 1] : null;
    if (other) {
      const { wait } = dependsOf(grid.table);
      const names = relationNames(other.cells[grid.table.columns.indexOf(wait)]);
      grid.saveCells(other, { [wait.name]: [...names.filter(name => name !== rowTitle(row)), rowTitle(row)] });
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
        const isAhead = toX > fromX + 14;
        const back = isAhead ? "" : `H${toX - 10}V${toY}`;
        path.setAttribute("d", `M${fromX} ${fromY}H${bend}V${isAhead ? toY : (fromY + toY) / 2}${back}H${toX - 2}`);
        path.setAttribute("class", source.last >= place.first ? "is-late" : "");
        const head = document.createElementNS("http://www.w3.org/2000/svg", "path");
        head.setAttribute("d", `M${toX - 6} ${toY - 4}L${toX} ${toY}L${toX - 6} ${toY + 4}`);
        svg.append(path, head);
      }
    }
  }
  return svg;
}

// ---------------- the table at the left ----------------
function dragLine(grid, element, row, start) {
  if (start.pointerType !== "mouse" || start.button || !grid.canEdit) {
    return;
  }
  let target = null;
  followDrag(start, { onMove(event) {
    element.dataset.dragged = "1";
    element.classList.add("is-dragged");
    element.style.transform = `translateY(${event.clientY - start.clientY}px)`;
    target?.classList.remove("is-target");
    target = document.elementsFromPoint(event.clientX, event.clientY).map(entry => entry.closest(".timeline-line")).find(entry => entry
      && entry !== element) || null;
    target?.classList.add("is-target");
  }, onDrop() {
    element.style.transform = "";
    element.classList.remove("is-dragged");
    target?.classList.remove("is-target");
    setTimeout(() => delete element.dataset.dragged);
    if (target && grid.box.contains(target)) {
      grid.placeRow(row, Number(target.dataset.row));
    }
  } });
}

function drawSides(grid, lines, columns) {
  const { table, view, rows } = grid;
  const names = [table.columns[0], ...columns];
  const isCounted = names.some(column => view.calc?.[column.name]);
  const total = column => {
    const how = view.calc?.[column.name];
    const words = how ? [make("small", { text: ROLLUPS[how] }), make("b", { text: calcText(grid, rows, column, how) })] : [make("small",
      { text: "Посчитать" })];
    return grid.canEdit ? make("button", { type: "button", class: "total", "aria-label": `Итог колонки ${column.name}`,
      onclick: event => calcMenu(grid, event.currentTarget, column) }, words) : make("span", { class: "total" }, how ? words : null);
  };
  return make("div", { class: `timeline-names ${columns.length ? "has-sides" : ""}` },
    make("div", { class: "timeline-heads" }, names.map(column => make("b", { text: column.name }))),
    lines.map(({ row, label, count }) => {
      if (!row) {
        return make("div", { class: "timeline-group", text: `${label} · ${count}` });
      }
      const line = make("div", { class: "timeline-line", data: { row: row.row } }, make("button", { type: "button", class: "timeline-name",
        onclick: () => line.dataset.dragged || grid.openRow(row) }, make("span", { text: rowTitle(row) || "Без названия" })),
      columns.map(column => make("span", { class: "timeline-side", data: { field: column.name } }, showValue(grid, row, column))));
      line.addEventListener("pointerdown", start => dragLine(grid, line, row, start));
      return line;
    }), isMovable(grid) ? make("div", { class: "timeline-line is-new" }, make("span", { class: "timeline-name soft",
      text: "Новая полоса →" })) : null,
    grid.canEdit || isCounted ? make("div", { class: `timeline-totals ${isCounted ? "" : "is-quiet"}` }, names.map(total)) : null);
}

// ---------------- a bar drawn on an empty place ----------------
function drawNew(grid, lane, from, step, start) {
  if (start.button) {
    return;
  }
  const { width, snap = 1 } = STEPS[step];
  const at = event => from + Math.floor((event.clientX - lane.getBoundingClientRect().left) / width / snap) * snap;
  const first = at(start);
  const ghost = make("i", { class: "timeline-ghost" });
  let last = first;
  const write = () => {
    const ends = [first, last].sort((one, other) => one - other);
    const hasClock = snap !== 1;
    const [begin, end] = [writeMoment(ends[0], hasClock), writeMoment(ends[1] + (hasClock ? snap : 0), hasClock)];
    return ends[0] === ends[1] && !hasClock ? begin : `${begin} → ${end}`;
  };
  const show = () => {
    ghost.style.left = `${(Math.min(first, last) - from) * width}px`;
    ghost.style.width = `${(Math.abs(last - first) + snap) * width}px`;
  };
  const move = event => {
    last = at(event);
    show();
  };
  const stop = event => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", stop);
    document.removeEventListener("pointercancel", stop);
    ghost.remove();
    if (event.type === "pointerup") {
      const ending = columnBy(grid.table, grid.view.end);
      const [begin, end = ""] = write().split(" → ");
      grid.newRow(ending?.type === "date" ? { [grid.view.date]: begin, ...(end ? { [ending.name]: end } : {}) }
        : { [grid.view.date]: write() });
    }
  };
  lane.append(ghost);
  show();
  if (start.pointerType === "mouse") {
    start.preventDefault();
    document.addEventListener("pointermove", move);
  }
  document.addEventListener("pointerup", stop);
  document.addEventListener("pointercancel", stop);
}

// ---------------- bars outside of the screen ----------------
function followFar(scroller, layer, places) {
  const draw = () => {
    const [left, right] = [scroller.scrollLeft, scroller.scrollLeft + scroller.clientWidth];
    layer.replaceChildren(...places.filter(place => place.left + place.width < left || place.left > right).map(place => {
      const isBefore = place.left + place.width < left;
      const arrow = iconButton("chevron", `К полосе «${rowTitle(place.row) || "Без названия"}»`, () => {
        scroller.scrollTo({ left: Math.max(0, place.left - scroller.clientWidth / 3), behavior: "smooth" });
      }, { class: `timeline-far ${isBefore ? "is-before" : ""}`, data: { row: place.row.row } });
      arrow.style.top = `${HEAD_HEIGHT + place.top - 13}px`;
      return arrow;
    }));
  };
  let frame = 0;
  const later = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };
  scroller.addEventListener("scroll", later, { passive: true });
  new ResizeObserver(later).observe(scroller);
  return draw;
}

function drawBar(grid, place, { step, tint, fields }) {
  const { row, period } = place;
  const { canEdit, table } = grid;
  const choice = tint ? [plainValue(grid.read(row, tint))].flat()[0] : "";
  const colour = paintClass(grid, row) || (choice ? chipClass(choice, tint) : "colour-0");
  const bar = make("button", { type: "button", class: `timeline-bar ${colour}`,
    title: `${rowTitle(row)}: ${period.start}${period.end !== period.start ? ` → ${period.end}` : ""}`, data: { row: row.row },
    onclick: () => bar.dataset.dragged || grid.openRow(row) }, canEdit ? make("i", { class: "bar-start" }) : null,
  make("span", { text: rowTitle(row) || "Без названия" }), fields.map(column => make("span", { class: "bar-field", title: column.name,
    data: { field: column.name } },
    showValue(grid, row, column))), canEdit ? make("i", { class: "bar-end" }) : null, canEdit && dependsOf(table) ? make("i",
      { class: "bar-wait",
    title: "Протяните к строке, которая ждёт эту", onpointerdown: event => drawWait(grid, row, event) }) : null);
  bar.style.left = `${place.left}px`;
  bar.style.width = `${place.width}px`;
  bar.style.top = `${place.top - LINE_HEIGHT / 2 + 4}px`;
  bar.addEventListener("pointerdown", event => dragBar(grid, bar, row, step,
    event.target.className === "bar-start" ? "start" : event.target.className === "bar-end" ? "end" : "move", event));
  return bar;
}

// Which days the scale shows: all rows and today, or a piece around the nearest row when that is too long for the step.
function rangeOf(known, step) {
  const { width, most = LONGEST_DAYS } = STEPS[step];
  const today = numberOf(dayKey(new Date()));
  const first = Math.min(...known.map(entry => Math.floor(entry.period.first)), today);
  const last = Math.max(...known.map(entry => Math.ceil(entry.period.last)), today + 1);
  const spare = Math.max(1, Math.ceil(300 / width));
  const near = known.map(entry => Math.floor(entry.period.first)).reduce((best, day) => (Math.abs(day - today) < Math.abs(best - today)
    ? day : best), known.length ? Infinity : today);
  const isLong = last - first + spare * 3 > most;
  const from = isLong ? Math.max(first - spare, Math.min(near, today) - Math.floor(most / 3)) : first - spare;
  return { from, days: isLong ? most : last + spare * 2 - from, today, near: Number.isFinite(near) ? near : today };
}

export function drawTimeline(grid) {
  const { table, view, rows, memory } = grid;
  if (!columnBy(table, view.date)) {
    return make("p", { class: "empty", text: "Шкале времени нужна колонка с датой. Нажмите на название вида и выберите её." });
  }
  const step = Object.hasOwn(STEPS, view.size) ? view.size : "month";
  const { width, snap, lines: lineWidth } = STEPS[step];
  const known = rows.map(row => ({ row, period: periodOf(grid, row) })).filter(entry => entry.period);
  const { from, days, today, near } = rangeOf(known, step);
  const groups = groupsOf(grid, rows).filter(group => group.rows.length);
  const lines = groups.length ? groups.flatMap(group => [{ label: group.label, count: group.rows.length },
    ...group.rows.map(row => ({ row }))])
    : rows.slice(0, grid.shown).map(row => ({ row }));
  const fields = (view.show || []).map(name => groupColumn(table, name)).filter(column => column && column !== table.columns[0]);
  const tint = table.columns.find(column => CHOICE_TYPES.includes(column.type));
  const field = make("div", { class: "timeline-field" });
  const places = [];
  lines.forEach(({ row }, index) => {
    const period = row && known.find(entry => entry.row === row)?.period;
    const top = index * LINE_HEIGHT;
    if (row && !period && isMovable(grid)) {
      const lane = make("div", { class: "timeline-lane", title: "Нажмите на день, чтобы поставить дату", onclick: event => {
        const day = from + Math.floor((event.clientX - lane.getBoundingClientRect().left) / width);
        grid.saveCells(row, { [view.date]: keyOf(day) });
      } });
      lane.style.top = `${top}px`;
      field.append(lane);
    }
    if (period) {
      const isByHour = ["hours", "day"].includes(step);
      const [first, last] = isByHour ? [period.first, period.last] : [numberOf(period.start), numberOf(period.end) + 1];
      places.push({ row, period, first, last: last - 0.001, left: (first - from) * width, width: Math.max(SHORTEST_BAR,
        (last - first) * width), top: top + LINE_HEIGHT / 2 });
    }
  });
  field.append(...places.map(place => drawBar(grid, place, { step, tint, fields })));
  if (isMovable(grid)) {
    const lane = make("div", { class: "timeline-lane is-new", title: "Нажмите или протяните: появится новая строка",
      onpointerdown: event => drawNew(grid, lane, from, step, event) });
    lane.style.top = `${lines.length * LINE_HEIGHT}px`;
    field.append(lane);
  }
  const height = (lines.length + (isMovable(grid) ? 1 : 0) || 1) * LINE_HEIGHT;
  field.style.width = `${days * width}px`;
  field.style.height = `${height}px`;
  field.style.backgroundSize = lineWidth ? `${lineWidth}px 100%` : "0 0";
  const now = make("i", { class: "timeline-now" });
  const clock = new Date();
  const moment = today + (clock.getHours() * 60 + clock.getMinutes()) / 1440;
  now.style.left = `${(moment - from) * width}px`;
  const arrows = drawArrows(grid, places, { width: days * width, height });
  field.prepend(...[now, arrows].filter(Boolean));
  const scale = make("div", { class: "timeline-scale" }, drawScale(from, days, step));
  scale.style.width = `${days * width}px`;
  scale.style.height = `${HEAD_HEIGHT}px`;
  const scroller = make("div", { class: "timeline-scroll", tabindex: "0", role: "region", "aria-label": "Шкала времени" }, scale, field);
  const far = make("div", { class: "timeline-edge" });
  const showFar = followFar(scroller, far, places);
  const start = known.length ? Math.min(...known.map(entry => entry.period.first)) : today;
  const wanted = (start < from ? near : Math.abs(moment - start) * width < 1500 ? Math.min(snap ? moment : today, start) : start) - from;
  requestAnimationFrame(() => {
    scroller.scrollLeft = memory.left ?? Math.max(0, wanted * width - 60);
    showFar();
    scroller.addEventListener("scroll", () => {
      // The last event of a replaced scale comes after it left the page and would say 0.
      memory.left = scroller.isConnected ? scroller.scrollLeft : memory.left;
    }, { passive: true });
  });
  const steps = make("select", { "aria-label": "Масштаб", onchange: event => {
    memory.left = undefined;
    grid.changeView({ size: event.target.value });
  } }, Object.entries(TIMELINE_STEPS).map(([value, text]) => make("option", { value, text })));
  steps.value = step;
  const isClosed = memory.isSideClosed ?? !!view.nosides;
  const sides = isClosed ? null : drawSides(grid, lines, (view.side || []).map(name => groupColumn(table, name)).filter(column => column
    && column !== table.columns[0]));
  const without = rows.length - known.length;
  return make("div", { class: "timeline" }, make("header", {}, iconButton("sidebar", isClosed ? "Показать таблицу слева"
    : "Спрятать таблицу слева", () => {
    memory.isSideClosed = !isClosed;
    if (grid.canShape && !!view.nosides === isClosed) {
      grid.changeView({ nosides: !isClosed });
    } else {
      grid.draw();
    }
  }, { "aria-pressed": String(!isClosed) }), steps, button("Сегодня", () => {
    scroller.scrollLeft = (moment - from) * width - scroller.clientWidth / 2;
  }, { class: "quiet small" }), without ? make("small", { class: "soft", text: `без даты: ${without}` }) : null),
  make("div", { class: "timeline-body" }, sides, make("div", { class: "timeline-area" }, scroller, far)));
}
