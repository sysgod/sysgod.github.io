// Charts of the tracker (TR-03, TR-06): one drawing for every kind. The numbers of a chart always stand under it as a table; a column opens
// the
// records it is made of (own_charts.js).
import { addDays, html, icon, markdown, shortDate } from "tracker/base";
import { canEdit, isGuest, vocabulary } from "tracker/api";
import { TYPE_PLURAL } from "tracker/views";
import { colorsOf, GROUP_LABEL, KIND_LABEL, measureName, MEASURE_LABEL, nameOf, tickText, tickUnit, valueText } from "tracker/chart_words";
import { plot, plotTable } from "tracker/plots";

export { GROUP_LABEL, KIND_LABEL, MEASURE_LABEL };
export const typesOption = () => Object.keys(vocabulary().types).map(type => [type, TYPE_PLURAL[type]]);

const MOST_BARS = 12;
const MOST_COLUMNS = 24;
const MOST_PARTS = 6;
const FLOWS = ["burnup", "burndown"];
const isTime = group => /_(day|week|month)$|^due_date$/.test(group || "");
const isFlow = chart => FLOWS.includes(chart.kind);
const isSummed = query => (query.about || "items") !== "stages" && /^(count|sum|estimate|spent)/.test(query.measure || "count");
const unitOf = chart => chart.units?.[0] || "count";
const nextMonth = day => `${addDays(`${day.slice(0, 8)}28`, 5).slice(0, 8)}01`;

// Days, weeks and months without records are zero, not a gap.
function filledTime(rows, group) {
  const step = { week: day => addDays(day, 7), month: nextMonth }[group.split("_")[1]] || (day => addDays(day, 1));
  const known = new Map(rows.filter(row => row.name).map(row => [row.name, row]));
  const names = [...known.keys()].sort();
  const filled = [];
  for (let day = names[0]; day && day <= names.at(-1) && filled.length < 400; day = step(day)) {
    filled.push(known.get(day) || { name: day, value: 0, parts: {}, values: [] });
  }
  return filled;
}

function addRows(rows) {
  const parts = {};
  rows.forEach(row => Object.entries(row.parts || {}).forEach(([name, value]) => {
    parts[name] = (parts[name] || 0) + value;
  }));
  return { value: rows.reduce((sum, row) => sum + (row.value || 0), 0), parts };
}

// The long tail becomes one column only when its numbers may be added; otherwise the chart says how many are left out.
function shortened(chart, limit) {
  const { query } = chart;
  const rows = isTime(query.group) ? filledTime(chart.rows, query.group) : chart.rows.filter(row => row.value || row.values?.some(Boolean));
  if (isTime(query.group) || rows.length <= limit) {
    return { rows, left: 0 };
  }
  const rest = rows.slice(limit - 1);
  return isSummed(query) && !query.measures?.length
    ? { rows: [...rows.slice(0, limit - 1), { name: null, title: `Остальные (${rest.length})`, ...addRows(rest) }], left: 0 }
    : { rows: rows.slice(0, limit), left: rows.length - limit };
}

const titleOf = (chart, row) => row.title || nameOf(chart.query, row.name);

// ---------------------------------------------------------------- what is drawn: rows with values, series with colours

export function seriesOf(chart) {
  const { query, kind } = chart;
  if (isFlow(chart)) {
    const series = kind === "burnup" ? [{ title: "Заведено" }, { title: "Закрыто" }]
      : [{ title: "Осталось" }, { title: "Если ровно", isDashed: true }];
    return { series, rows: chart.rows.map(row =>
      ({ name: row.name, title: shortDate(row.name), values: [row.value, kind === "burnup" ? row.closed : row.ideal] })) };
  }
  const { rows, left } = shortened(chart, kind === "donut" ? MOST_PARTS : kind === "bar" ? MOST_BARS : MOST_COLUMNS);
  const named = rows.map(row => ({ ...row, title: titleOf(chart, row) }));
  if (chart.splits) {
    const shown = chart.splits.length > MOST_PARTS ? chart.splits.slice(0, MOST_PARTS - 1) : chart.splits;
    const others = chart.splits.slice(shown.length);
    const split = { ...query, group: query.split };
    const colors = colorsOf(split, shown);
    const series = shown.map(name => ({ name, title: nameOf(split, name), color: colors.get(name) }));
    const sumOf = row => others.reduce((sum, name) => sum + (row.parts?.[name] || 0), 0);
    return { left, series: [...series, ...(others.length ? [{ name: null, title: `Остальные (${others.length})`, color: 6 }] : [])],
      rows: named.map(row => ({ ...row,
        values: [...shown.map(name => row.parts?.[name] || 0), ...(others.length ? [sumOf(row)] : [])] })) };
  }
  if (query.measures?.length > 1) {
    return { left, series: query.measures.map((measure, index) =>
      ({ title: measureName(query, measure), color: query.colors?.[measure] || index + 1 })),
      rows: named.map(row => ({ ...row, values: query.measures.map((_, index) => row.values?.[index] || 0) })) };
  }
  return { left, series: [{ title: measureName(query, query.measure), color: query.colors?.[""] || 1 }],
    rows: named.map(row => ({ ...row, values: [row.value], color: query.colors?.[row.name] })) };
}

function barChart(chart, { series, rows }) {
  const unit = unitOf(chart);
  const { mark, colors = {} } = chart.query;
  // A share is seen against the whole hundred, other numbers against the greatest one.
  const most = Math.max(unit === "percent" ? 100 : 1e-9, mark?.value || 0, ...rows.map(row => row.value || 0));
  return html`<div class="hbars ${mark ? "marked"
    : ""}">${rows.map(row => html`<button type="button" class="hbar" data-act="chart-part" data-chart="${chart.id}"
      data-name="${row.name ?? ""}" ${row.name === null ? "disabled"
        : ""} title="${row.title}: ${valueText(unit, row.value)}"><span>${row.title}</span>
    <i><b class="c${colors[row.name] || series[0].color}" style="width:${Math.max(1, (row.value || 0) / most * 100)}%"></b>${mark
    ? html`<u style="left:${mark.value / most * 100}%"></u>` : ""}</i><em>${valueText(unit, row.value)}</em></button>`)}</div>
    ${mark ? html`<p class="marknote"><u></u>${mark.title || "Цель"}: ${valueText(unit, mark.value)}</p>` : ""}`;
}

function donutChart(chart, { rows }) {
  const unit = unitOf(chart);
  const total = rows.reduce((sum, row) => sum + row.value, 0) || 1;
  const colors = colorsOf(chart.query, rows.map(row => row.name ?? "…"));
  const colorOf = row => colors.get(row.name ?? "…");
  const radius = 60;
  const around = 2 * Math.PI * radius;
  let before = 0;
  const slices = rows.map(row => {
    const length = row.value / total * around;
    const slice = html`<circle class="slice c${colorOf(row)}" r="${radius}" cx="80" cy="80" data-act="chart-part" data-chart="${chart.id}"
      data-name="${row.name ?? ""}"
      stroke-dasharray="${Math.max(1, length - (rows.length > 1 ? 2 : 0))} ${around}" stroke-dashoffset="${-before}"><title>${row.title}:
        ${valueText(unit, row.value)}</title></circle>`;
    before += length;
    return slice;
  });
  return html`<div class="donut"><svg viewBox="0 0 160 160" role="img" aria-label="${chart.title}"><g
    transform="rotate(-90 80 80)">${slices}</g>
    <text x="80" y="87" text-anchor="middle" class="middle">${valueText(unit, total)}</text></svg>
    <div class="legend tall">${rows.map(row =>
      html`<button type="button" class="slicename" data-act="chart-part" data-chart="${chart.id}" data-name="${row.name ?? ""}"
      ${row.name === null ? "disabled" : ""}><i class="c${colorOf(row)}"></i>${row.title} <b>${valueText(unit, row.value)}</b>
      <span class="muted">${Math.round(row.value / total * 100)} %</span></button>`)}</div></div>`;
}

function numberChart(chart) {
  const unit = unitOf(chart);
  const { mark } = chart.query;
  const value = chart.rows[0]?.value;
  return html`<button type="button" class="bignumber" data-act="chart-part" data-chart="${chart.id}" data-name="">${valueText(unit,
    value)}</button>
    <p class="muted">${measureName(chart.query, chart.query.measure)}${mark
      ? html` · ${mark.title || "цель"}: ${valueText(unit, mark.value)}` : ""}</p>`;
}

function uprightChart(chart, { series, rows }, { isWide }) {
  const unit = unitOf(chart);
  const { mark } = chart.query;
  const isLine = chart.kind === "line" || isFlow(chart);
  if (isLine && rows.length < 2) {
    return barChart(chart, { series, rows });
  }
  const step = tickUnit(unit);
  return plot({ title: chart.title, rows, series, kind: isLine ? "line" : chart.kind === "column" ? "stack" : chart.kind,
    isWide: isWide || chart.width === 6,
    isTall: isWide || chart.height === 2, format: value => valueText(unit, value), tick: value => tickText(unit, value), tickSize: step,
    limit: mark ? { value: mark.value, title: mark.title || "Цель" } : null, act: "chart-part", more: chart.id });
}

const DRAWERS = { bar: barChart, donut: donutChart, number: numberChart };

const partsName = chart => ({ tag: "Метка" })[chart.query.group] || (isTime(chart.query.group) || isFlow(chart) ? "День" : "Что");

// A chart without its frame: on a page, on the whole screen.
export function chartBody(chart, options = {}) {
  if (chart.kind === "text") {
    return html`<div class="text">${markdown(chart.query.text || "")}</div>`;
  }
  if (chart.problem) {
    return html`<p class="late">${chart.problem}</p>`;
  }
  if (!chart.rows.some(row => row.value || row.closed || row.values?.some(Boolean)) && chart.kind !== "number") {
    return html`<p class="muted">Пока нет данных.</p>`;
  }
  const drawn = seriesOf(chart);
  const unit = unitOf(chart);
  const left = (drawn.left || 0) + (chart.more || 0);
  return html`${(DRAWERS[chart.kind] || uprightChart)(chart, drawn, options)}${left
    ? html`<p class="muted">Показаны самые большие, ещё ${left}.</p>` : ""}
    ${chart.kind === "number" ? ""
      : plotTable({ rows: drawn.rows, series: drawn.series, format: value => valueText(unit, value), head: partsName(chart) })}`;
}

export function chartView(chart, isReadOnly = false) {
  const isText = chart.kind === "text";
  const mayMove = chart.id > 0 && canEdit() && !isReadOnly;
  return html`<section class="panelbox chart w${chart.width || 3} h${chart.height || 1} ${isText ? "words" : ""}" data-chart="${chart.id}">
    <header ${mayMove ? html`data-chart-move="${chart.id}"` : ""}><h3>${chart.title}</h3>${isGuest() ? ""
      : html`<button type="button" class="ghost icon small chartmenu"
      data-act="chart-menu" data-id="${chart.id}" aria-label="Что сделать с графиком «${chart.title}»"
        title="Что сделать с графиком">⋯</button>`}</header>
    ${chartBody(chart)}${mayMove ? html`<i class="chartedge" data-chart-size="${chart.id}" title="Потяни, чтобы растянуть"></i>`
      : ""}</section>`;
}

export function chartsView({ charts, own, sheet }) {
  const isReadOnly = sheet?.level === "view";
  return html`<div class="chartgrid">${charts.map(chart => chartView(chart, isReadOnly))}</div>
    ${canEdit() && !isReadOnly ? html`<p class="chartadd"><button type="button" class="primary" data-act="chart-new">${icon("plus", 16)}
      Новый график</button>
      <button type="button" class="ghost" data-act="chart-gallery">Готовые</button><button type="button" class="ghost"
        data-act="chart-text">Текст</button>
    ${own || sheet?.id ? "" : html`<span class="muted">Это готовые графики. Свой график заменит их.</span>`}</p>` : ""}`;
}
