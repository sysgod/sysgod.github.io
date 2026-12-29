// The chart of a table: its numbers, colours, legend, hints, and the rows behind every mark. The picture itself is drawn by chartdraw.js.
// grid is the open table (tableview.js).
import { button, iconButton, make, openDialog, openMenu } from "./dom.js";
import { imageDialog } from "./chartimage.js";
import { drawBars, drawLines, drawRing, short } from "./chartdraw.js";
import { numberText } from "./numbers.js";
import { CHART_KINDS, PALETTES } from "./viewkinds.js";
import { groupColumn } from "./tablebody.js";
import { chartNumbers, groupRows, groupTests, rowTitle } from "./tabledata.js";

const MOST_GROUPS = { line: 400, donut: 400, column: 40, bar: 40 };
const MOST_COLOURS = 8;
const RAMP_STEPS = 7;
const OTHERS = "Остальные";
const FIRST_WIDTH = 720;
const REDRAW_PX = 8;
const MOST_ROWS = 200;

const wordsOf = (grid, value) => {
  const measure = groupColumn(grid.table, grid.view.count);
  return numberText(Math.round(value * 100) / 100, measure?.type === "number" && measure.detail || "comma");
};

const percentText = share => `${String(Math.round(share * 1000) / 10).replace(".", ",")} %`;

// A name keeps its colour whatever the filter hides: its place is counted over all rows of the table.
function colourPlaces(grid, name, by) {
  const labels = groupRows(grid.table, grid.table.rows, name, grid.read, by).map(group => group.label);
  return new Map(labels.map((label, index) => [label, index]));
}

function markOf(view, index, count) {
  if (view.palette && Object.hasOwn(PALETTES, view.palette) && view.palette !== "mix") {
    const spread = count > 1 ? Math.round(index * (RAMP_STEPS - 1) / (count - 1)) : Math.floor(RAMP_STEPS / 2);
    return `ramp-${RAMP_STEPS - Math.min(RAMP_STEPS - 1, spread)}`;
  }
  return `series-${index % MOST_COLOURS + 1}`;
}

// Only eight colours can be told apart: the smaller parts beyond them become one.
function foldNames(sums, places) {
  const names = [...sums.keys()];
  if (names.length <= MOST_COLOURS) {
    const isKnown = names.every(name => (places.get(name) ?? MOST_COLOURS) < MOST_COLOURS);
    return { kept: names, isFolded: false, indexOf: name => (isKnown ? places.get(name) : names.indexOf(name)) };
  }
  const kept = names.filter(name => name).sort((first, second) => sums.get(second) - sums.get(first)).slice(0, MOST_COLOURS - 1);
  const order = names.filter(name => kept.includes(name));
  return { kept: order, isFolded: true, indexOf: name => (order.includes(name) ? order.indexOf(name) : MOST_COLOURS - 1) };
}

// -> { kind, numbers (with marks), names: [{ label, mark, value }], all (how many groups there are) }
function readChart(grid, quiet) {
  const { table, rows, view, read } = grid;
  const kind = Object.hasOwn(CHART_KINDS, view.chart) ? view.chart : "column";
  const all = chartNumbers(table, rows, { ...view, chart: kind, sub: kind === "donut" ? "" : view.sub }, read);
  const present = all.filter(group => group.value || group.key).slice(0, MOST_GROUPS[kind]);
  if (kind === "donut") {
    const sums = new Map(present.map(group => [group.label, group.value]));
    const { kept, isFolded, indexOf } = foldNames(sums, colourPlaces(grid, view.group, view.by));
    const rest = isFolded ? present.filter(group => !kept.includes(group.label)) : [];
    const shown = [...present.filter(group => kept.includes(group.label)), ...(rest.length ? [{ key: OTHERS, label: OTHERS, parts: [],
      isRest: true,
      value: rest.reduce((sum, group) => sum + group.value, 0), rows: rest.flatMap(group => group.rows) }] : [])]
      .map(group => ({ ...group, mark: markOf(view, indexOf(group.label), kept.length + (isFolded ? 1 : 0)) }));
    return { kind, all, names: shown.map(({ label, mark, value }) => ({ label, mark, value })),
      numbers: shown.filter(group => !quiet.has(group.label)) };
  }
  const sums = new Map();
  // A part that is zero everywhere has no mark, so it needs no colour.
  present.forEach(group => group.parts.filter(part => part.value).forEach(part => sums.set(part.label, (sums.get(part.label) || 0)
    + Math.abs(part.value))));
  const { kept, isFolded, indexOf } = foldNames(sums, sums.size ? colourPlaces(grid, view.sub, view.subby) : new Map());
  const count = kept.length + (isFolded ? 1 : 0);
  const names = [...kept, ...(isFolded ? [OTHERS] : [])].map(label => ({ label, mark: markOf(view, indexOf(label), count) }));
  const values = present.map(group => group.value);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const heatOf = value => `ramp-${1 + Math.round((high > low ? (value - low) / (high - low) : 1) * (RAMP_STEPS - 1))}`;
  const numbers = present.map(group => {
    const joined = new Map();
    for (const part of group.parts) {
      const label = kept.includes(part.label) || !isFolded ? part.label : OTHERS;
      const old = joined.get(label) || { key: part.key, label, value: 0, rows: [], isRest: label === OTHERS && isFolded };
      joined.set(label, { ...old, value: old.value + part.value, rows: [...old.rows, ...part.rows] });
    }
    const parts = names.filter(name => joined.has(name.label) && !quiet.has(name.label)).map(name => ({ ...joined.get(name.label),
      mark: name.mark }));
    return { ...group, parts, value: quiet.size && group.parts.length ? parts.reduce((sum, part) => sum + part.value, 0) : group.value,
      mark: view.heat ? heatOf(group.value) : markOf(view, 0, 1) };
  });
  return { kind, all, names, numbers, range: view.heat && !names.length ? { low, high } : null };
}

const readGoal = text => {
  const [, number, name] = String(text || "").match(/^\s*(-?[\d\s\u00a0]*\d(?:[.,]\d+)?)\s*(.*)$/) || [];
  return number ? { value: Number(number.replace(/[\s\u00a0]/g, "").replace(",", ".")), name: name.trim() } : null;
};

function drawPicture(chart, view, width, fit) {
  const look = { width, height: view.height || "", isAcross: chart.kind === "bar", stack: view.stack, goal: readGoal(view.goal),
    xname: view.xname, yname: view.yname,
    gridlines: view.gridlines, labels: view.labels || "", fit, isSmooth: view.smooth, isArea: view.area, center: view.center };
  if (chart.kind === "donut") {
    return drawRing(chart.numbers, look);
  }
  if (chart.kind === "line") {
    const shown = chart.names.filter(name => chart.numbers.some(group => group.parts.some(part => part.label === name.label)));
    const series = chart.names.length ? shown.map(({ label, mark }) => ({ name: label, mark, values: chart.numbers.map(group =>
      group.parts.find(part => part.label === label)?.value || 0) })) : [{ name: "", mark: chart.numbers[0].mark,
        values: chart.numbers.map(group => group.value) }];
    return series.length ? drawLines(chart.numbers, series, look) : make("p", { class: "empty", text: "Все части спрятаны" });
  }
  return drawBars(chart.numbers, look);
}

// ---------------- rows behind a mark ----------------
export function rowsDialog(grid, title, rows, tests) {
  const { table, view } = grid;
  const words = grid.hasMine() ? "Учтены ваши фильтры" : "";
  const save = () => {
    const name = grid.freeViewName(title);
    if (grid.replaceView(name, { name, kind: "table", filters: [...view.filters, ...tests.filters], sorts: [...view.sorts],
      where: [view.where, tests.where].filter(Boolean).map((text, _, list) => (list.length > 1 ? `(${text})` : text)).join(" and "),
        nested: view.nested })) {
      opened.close();
    }
  };
  const opened = openDialog(`${title}: ${rows.length}`, make("div", { class: "dialog-body chart-rows" }, words ? make("p", { class: "soft",
    text: words }) : null,
    rows.slice(0, MOST_ROWS).map(row => make("button", { type: "button", class: "result", data: { row: row.row }, onclick: () => {
      opened.close();
      grid.openRow(row);
    } }, make("b", { text: rowTitle(row) || "Без названия" }))), rows.length > MOST_ROWS ? make("p", { class: "soft",
      text: `Показаны первые ${MOST_ROWS}` }) : null,
    grid.canShape && tests ? make("div", { class: "actions" }, button("Сохранить как вид", save, { data: { role: "save-rows" } })) : null));
  return opened;
}

function openRows(grid, chart, group, part) {
  const { table, view, read } = grid;
  const own = part || group;
  const tests = [[view.group, view.by, group], ...(part ? [[view.sub, view.subby, part]] : [])].map(([name, by, entry]) =>
    (!name || entry.isRest ? null : groupTests(table, name, by, entry, read)));
  const isWhole = tests.every(Boolean) && !(view.cumulative && part);
  rowsDialog(grid, [group.label, part?.label].filter(Boolean).join(", "), [...new Set(own.rows)], isWhole
    ? { filters: tests.flatMap(test => test.filters),
    where: tests.map(test => test.where).filter(Boolean).map((text, _, list) => (list.length > 1 ? `(${text})` : text)).join(" and ") }
      : null);
}

function numbersDialog(grid, chart) {
  const head = ["", ...(chart.kind === "donut" ? [] : chart.names.map(name => name.label)), "Всего"];
  openDialog(grid.view.name, make("div", { class: "dialog-body table-scroll" }, make("table", { class: "chart-numbers" }, make("thead", {},
    make("tr", {},
    head.map(text => make("th", { text })))), make("tbody", {}, chart.numbers.map(group => make("tr", {}, make("th", { text: group.label }),
    (chart.kind === "donut" ? [] : chart.names).map(name => make("td", { text: wordsOf(grid,
      group.parts.find(part => part.label === name.label)?.value || 0) })),
    make("td", { text: wordsOf(grid, group.value) })))))), { wide: true });
}

// ---------------- the pointer ----------------
function followPointer(grid, figure, chart, open) {
  const svg = figure.querySelector("svg.chart");
  const hint = make("div", { class: "chart-hint", hidden: true, role: "status" });
  figure.append(hint);
  const total = chart.numbers.reduce((sum, group) => sum + Math.max(0, group.value), 0);
  const goal = readGoal(grid.view.goal);
  const show = (event, mark) => {
    const group = chart.numbers[Number(mark.dataset.group)];
    const percent = chart.kind === "donut" ? ` · ${percentText(group.value / total)}` : "";
    hint.replaceChildren(make("strong", { text: group.label }), ...(group.parts.length ? group.parts.filter(part => part.value).map(part =>
      make("span", { class: part.label === mark.dataset.part ? "is-chosen" : "" }, make("i", { class: `swatch ${part.mark}` }), make("b",
        { text: wordsOf(grid, part.value) }),
        ` ${part.label}`)) : [make("span", {}, make("b", { text: `${wordsOf(grid, group.value)}${percent}` }))]),
    ...(goal && chart.kind !== "donut" ? [make("small", { text: `${goal.name || "Цель"}: ${wordsOf(grid, goal.value)}` })] : []));
    hint.hidden = false;
    const [box, own] = [figure.getBoundingClientRect(), mark.getBoundingClientRect()];
    const [x, y] = event.clientX || event.clientY ? [event.clientX, event.clientY] : [own.left + own.width / 2, own.top + own.height / 2];
    const shift = x - box.left > box.width / 2 ? -hint.offsetWidth - 14 : 14;
    hint.style.left = `${Math.max(0, Math.min(box.width - hint.offsetWidth, x - box.left + shift))}px`;
    hint.style.top = `${Math.max(0, y - box.top - hint.offsetHeight - 8)}px`;
    svg.querySelectorAll(".is-near").forEach(entry => entry.classList.remove("is-near"));
    svg.querySelectorAll(`.chart-dot[data-group="${mark.dataset.group}"]`).forEach(entry => entry.classList.add("is-near"));
    const cross = svg.querySelector(".chart-cross");
    const dot = svg.querySelector(`.chart-band[data-group="${mark.dataset.group}"]`);
    if (cross && dot) {
      const place = Number(dot.getAttribute("x")) + Number(dot.getAttribute("width")) / 2;
      cross.setAttribute("x1", place);
      cross.setAttribute("x2", place);
      cross.setAttribute("visibility", "visible");
    }
  };
  const hide = () => {
    hint.hidden = true;
    svg.querySelector(".chart-cross")?.setAttribute("visibility", "hidden");
    svg.querySelectorAll(".is-near").forEach(entry => entry.classList.remove("is-near"));
  };
  const press = mark => {
    hide();
    const group = chart.numbers[Number(mark.dataset.group)];
    open(group, mark.dataset.part ? group.parts.find(part => part.label === mark.dataset.part) : null);
  };
  svg.addEventListener("pointermove", event => {
    const mark = event.target.closest("[data-group]");
    mark ? show(event, mark) : hide();
  });
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("focusin", event => event.target.matches(":focus-visible") && show(event, event.target.closest("[data-group]")));
  svg.addEventListener("focusout", hide);
  svg.addEventListener("click", event => {
    const mark = event.target.closest("[data-group]");
    if (mark) {
      press(mark);
    }
  });
  svg.addEventListener("keydown", event => {
    if (["Enter", " "].includes(event.key) && event.target.dataset.group) {
      event.preventDefault();
      press(event.target);
    }
  });
}

// What a widget leaves for the picture under its title and over its legend.
const LEGEND_ROOM = 42;
const LEAST_PICTURE = 90;
const fitOf = (grid, chart) => (grid.options.room ? Math.max(LEAST_PICTURE, grid.options.room - (chart.range || (chart.names.length
  && grid.view.legend !== "off") ? LEGEND_ROOM : 6)) : 0);

function drawLegend(grid, chart, quiet, redraw) {
  const { view } = grid;
  if (chart.range) {
    return make("figcaption", { class: "heat-legend" }, make("span", { text: wordsOf(grid, chart.range.low) }), make("i",
      { class: "heat-strip" }),
      make("span", { text: wordsOf(grid, chart.range.high) }));
  }
  if (view.legend === "off" || !chart.names.length) {
    return null;
  }
  const total = chart.names.reduce((sum, name) => sum + Math.max(0, name.value || 0), 0);
  const numberOf = name => {
    const percent = percentText(name.value / (total || 1));
    return { none: "", name: "", percent, all: `${wordsOf(grid, name.value)} · ${percent}` }[view.labels] ?? wordsOf(grid, name.value);
  };
  return make("figcaption", {}, chart.names.map(name => make("button", { type: "button", class: "legend-entry",
    "aria-pressed": String(!quiet.has(name.label)),
    title: quiet.has(name.label) ? "Показать" : "Спрятать", onclick: () => {
      quiet.delete(name.label) || quiet.add(name.label);
      redraw();
    } }, make("i", { class: `swatch ${name.mark}` }), make("span", { text: name.label }),
  name.value === undefined || !numberOf(name) ? null : make("b", { text: numberOf(name) }))));
}

export function drawChart(grid) {
  const { table, view, memory } = grid;
  const kind = Object.hasOwn(CHART_KINDS, view.chart) ? view.chart : "column";
  if (!view.group && kind !== "number") {
    return make("p", { class: "empty", text: "Графику нужна колонка для групп. Нажмите на название вида и выберите её." });
  }
  const measure = groupColumn(table, view.count);
  if (kind === "number") {
    const [{ value, rows }] = chartNumbers(table, grid.rows, { ...view, chart: kind }, grid.read);
    return make("button", { type: "button", class: "chart-number", title: "Показать строки", onclick: () => rowsDialog(grid, view.name,
      rows, null) },
      make("b", { text: wordsOf(grid, value) }), make("span", { text: measure ? measure.name : "строк" }));
  }
  memory.quiet ||= new Map();
  const quiet = memory.quiet.get(view.name) || memory.quiet.set(view.name, new Set()).get(view.name);
  const palette = view.palette && Object.hasOwn(PALETTES, view.palette) ? view.palette : "mix";
  const figure = make("figure", { class: `chart-box palette-${palette}` });
  let width = Math.round(grid.box.clientWidth) || FIRST_WIDTH;
  const redraw = () => {
    const chart = readChart(grid, quiet);
    if (!chart.names.length && !chart.numbers.length) {
      figure.replaceChildren(make("p", { class: "empty", text: "Данных для графика пока нет" }));
      return;
    }
    const picture = chart.numbers.length ? drawPicture(chart, view, width, fitOf(grid, chart)) : make("p", { class: "empty",
      text: "Все части спрятаны" });
    picture.setAttribute("aria-label", chart.numbers.map(group => `${group.label}: ${short(group.value)}`).join(", "));
    const most = MOST_GROUPS[kind];
    const tools = iconButton("more", "Картинка и числа графика", event => openMenu(event.currentTarget, [
      { label: "Показать числа", icon: "table", run: () => numbersDialog(grid, chart) },
      ...(picture.tagName === "svg" ? [{ label: "Картинка графика", icon: "download", run: () => imageDialog(figure,
        `${table.name}: ${view.name}`) }] : []),
    ]), { class: "chart-tools" });
    figure.replaceChildren(...[tools, picture, drawLegend(grid, chart, quiet, redraw), chart.all.length > most ? make("small",
      { class: "soft",
      text: `Показаны первые ${most} групп из ${chart.all.length}` }) : null].filter(Boolean));
    if (picture.tagName === "svg") {
      followPointer(grid, figure, chart, (group, part) => openRows(grid, chart, group, part));
    }
  };
  redraw();
  // The picture is drawn in the dots of the screen: letters keep their size on a phone and in a narrow widget.
  new ResizeObserver(([entry]) => {
    const next = Math.round(entry.contentRect.width);
    if (figure.isConnected && next && Math.abs(next - width) > REDRAW_PX) {
      width = next;
      redraw();
    }
  }).observe(figure);
  return figure;
}
