// Charts of the tracker (TR-03): bars, lines, a ring, one number. Every chart has its numbers as a table under it.
import { addDays, durationText, html, icon, shortDate } from "tracker/base";
import { canEdit, label, personName, projectTitle, vocabulary } from "tracker/api";
import { PRIORITY_LABEL, TYPE_PLURAL } from "tracker/views";

export const KIND_LABEL = { bar: "полосы", line: "линия по времени", donut: "кольцо", number: "одно число", burnup: "заведено и закрыто" };
export const GROUP_LABEL = { status: "по статусу", type: "по типу", priority: "по приоритету", assignee: "по людям", author: "кто завёл", project: "по проектам",
  section: "по разделам", version: "по версии", tag: "по меткам", created_day: "по дню создания", created_week: "по неделе создания", closed_day: "по дню закрытия",
  closed_week: "по неделе закрытия", due_date: "по сроку" };
export const MEASURE_LABEL = { count: "сколько записей", estimate: "часы по оценке", spent: "потраченные часы" };
const MOST_BARS = 12;
const MOST_SLICES = 6;
const FILTERED = { status: "status", type: "type", priority: "priority", assignee: "assignee", version: "version", tag: "tag" };

const isDay = group => /_(day|week)$|^due_date$/.test(group);

function nameOf(group, name) {
  const readers = { status: label, type: key => TYPE_PLURAL[key], priority: key => PRIORITY_LABEL[key], assignee: key => key ? personName(key) : "Никому",
    author: key => personName(key.split("@")[0]), project: key => key ? projectTitle(key) : "Без проекта" };
  const text = readers[group]?.(String(name)) || String(name ?? "");
  return text && isDay(group) ? shortDate(text) : text || { version: "Без версии", section: "Без раздела", due_date: "Без срока" }[group] || "Пусто";
}

const valueText = (measure, value) => measure === "count" || !measure ? String(value || 0) : durationText(value || 0);

function folded(rows, limit) {
  const kept = rows.filter(row => row.value);
  const rest = kept.slice(limit - 1);
  return kept.length > limit ? [...kept.slice(0, limit - 1), { name: "", title: `Остальные (${rest.length})`, value: rest.reduce((sum, row) => sum + row.value, 0) }] : kept;
}

function linkOf({ project, query }, row) {
  const name = FILTERED[query.group];
  if (!name || row.title || !row.name) {
    return "";
  }
  const place = project ? `project/${encodeURIComponent(project)}` : "all";
  return `#/${place}/list?${new URLSearchParams({ ...Object.fromEntries(Object.entries(query.filter || {}).filter(([key]) => key !== "project")), [name]: row.name })}`;
}

function barChart(chart) {
  const { group, measure } = chart.query;
  const rows = folded(chart.rows, MOST_BARS);
  const most = Math.max(1, ...rows.map(row => row.value));
  return html`<div class="hbars">${rows.map(row => {
    const title = row.title || nameOf(group, row.name);
    const link = linkOf(chart, row);
    return html`<div class="hbar" title="${title}: ${valueText(measure, row.value)}">${link ? html`<a href="${link}">${title}</a>` : html`<span>${title}</span>`}
      <i><b style="width:${Math.max(1, row.value / most * 100)}%"></b></i><em>${valueText(measure, row.value)}</em></div>`;
  })}</div>`;
}

// Days without records are zero, not a gap.
function filledDays(rows, group) {
  const step = group.endsWith("week") ? 7 : 1;
  const known = new Map(rows.filter(row => row.name).map(row => [row.name, row]));
  const names = [...known.keys()].sort();
  const filled = [];
  for (let day = names[0]; day && day <= names.at(-1) && filled.length < 400; day = addDays(day, step)) {
    filled.push(known.get(day) || { name: day, value: 0 });
  }
  return filled;
}

const PLOT = { width: 560, height: 190, left: 34, right: 12, top: 12, bottom: 24 };

function lineChart(chart) {
  const isBurnup = chart.kind === "burnup";
  const { measure } = chart.query;
  const group = isBurnup ? "created_day" : chart.query.group;
  const rows = isBurnup ? chart.rows : filledDays(chart.rows, group);
  if (rows.length < 2) {
    return barChart({ ...chart, rows });
  }
  const series = isBurnup ? [["Заведено", "value"], ["Закрыто", "closed"]] : [[MEASURE_LABEL[measure || "count"], "value"]];
  const most = Math.max(1, ...rows.flatMap(row => series.map(([, name]) => row[name] || 0)));
  const across = index => PLOT.left + index / (rows.length - 1) * (PLOT.width - PLOT.left - PLOT.right);
  const down = value => PLOT.top + (1 - value / most) * (PLOT.height - PLOT.top - PLOT.bottom);
  const ticks = [0, most / 2, most].filter(Number.isInteger);
  const points = rows.map(row => ({ title: shortDate(row.name), values: series.map(([, name]) => row[name] || 0) }));
  const tickText = value => measure && measure !== "count" ? Math.round(value / 60) : value;
  return html`${series.length > 1 ? html`<div class="legend">${series.map(([title], index) => html`<span><i class="c${index + 1}"></i>${title}</span>`)}</div>` : ""}
    <svg class="plot" viewBox="0 0 ${PLOT.width} ${PLOT.height}" role="img" aria-label="${chart.title}" data-plot="${JSON.stringify({ points, names: series.map(([title]) => title),
      measure, left: PLOT.left, right: PLOT.right, width: PLOT.width })}">
    ${ticks.map(value => html`<line class="grid" x1="${PLOT.left}" x2="${PLOT.width - PLOT.right}" y1="${down(value)}" y2="${down(value)}"/>
      <text x="${PLOT.left - 6}" y="${down(value) + 4}" text-anchor="end">${tickText(value)}</text>`)}
    <text x="${PLOT.left}" y="${PLOT.height - 6}">${shortDate(rows[0].name)}</text><text x="${PLOT.width - PLOT.right}" y="${PLOT.height - 6}" text-anchor="end">${shortDate(rows.at(-1).name)}</text>
    ${series.map(([, name], index) => html`<polyline class="line c${index + 1}" points="${rows.map((row, place) => `${across(place).toFixed(1)},${down(row[name] || 0).toFixed(1)}`).join(" ")}"/>`)}
    <line class="cross" y1="${PLOT.top}" y2="${PLOT.height - PLOT.bottom}" x1="-9" x2="-9"/></svg>`;
}

function donutChart(chart) {
  const { group, measure } = chart.query;
  const rows = folded(chart.rows, MOST_SLICES);
  const total = rows.reduce((sum, row) => sum + row.value, 0) || 1;
  const radius = 60;
  const around = 2 * Math.PI * radius;
  let before = 0;
  const slices = rows.map((row, index) => {
    const length = row.value / total * around;
    const gap = rows.length > 1 ? 2 : 0;
    const slice = html`<circle class="slice c${index + 1}" r="${radius}" cx="80" cy="80" stroke-dasharray="${Math.max(1, length - gap)} ${around}" stroke-dashoffset="${-before}">
      <title>${row.title || nameOf(group, row.name)}: ${valueText(measure, row.value)}</title></circle>`;
    before += length;
    return slice;
  });
  return html`<div class="donut"><svg viewBox="0 0 160 160" role="img" aria-label="${chart.title}"><g transform="rotate(-90 80 80)">${slices}</g>
    <text x="80" y="87" text-anchor="middle" class="middle">${valueText(measure, total)}</text></svg>
    <div class="legend tall">${rows.map((row, index) => html`<span><i class="c${index + 1}"></i>${row.title || nameOf(group, row.name)} <b>${valueText(measure, row.value)}</b></span>`)}</div></div>`;
}

const numberChart = chart => html`<p class="bignumber">${valueText(chart.query.measure, chart.rows[0]?.value)}</p>`;

function numbersTable(chart) {
  const isBurnup = chart.kind === "burnup";
  return html`<details class="numberstable"><summary>Числа</summary><table class="table"><tbody>${chart.rows.map(row => html`<tr>
    <td>${isBurnup ? shortDate(row.name) : nameOf(chart.query.group, row.name)}</td><td>${valueText(chart.query.measure, row.value)}</td>
    ${isBurnup ? html`<td>закрыто ${row.closed}</td>` : ""}</tr>`)}</tbody></table></details>`;
}

export function chartView(chart) {
  const drawers = { bar: barChart, line: lineChart, burnup: lineChart, donut: donutChart, number: numberChart };
  const hasData = chart.rows.some(row => row.value);
  return html`<section class="panelbox chart" data-chart="${chart.id}"><h3>${chart.title}</h3>
    ${chart.problem ? html`<p class="late">${chart.problem}</p>` : hasData ? drawers[chart.kind](chart) : html`<p class="muted">Пока нет данных.</p>`}
    ${hasData && chart.kind !== "number" ? numbersTable(chart) : ""}
    ${chart.id > 0 && canEdit() ? html`<footer class="actions"><button type="button" class="ghost small" data-act="chart-edit" data-id="${chart.id}">Изменить</button>
      <button type="button" class="ghost small" data-act="chart-remove" data-id="${chart.id}">Убрать</button></footer>` : ""}</section>`;
}

export function chartsView({ charts, own }) {
  return html`<div class="chartgrid">${charts.map(chartView)}</div>
    ${canEdit() ? html`<p class="chartadd"><button type="button" class="primary" data-act="chart-new">${icon("plus", 16)} Новый график</button>
    ${own ? "" : html`<span class="muted">Это готовые графики. Свой график заменит их.</span>`}</p>` : ""}`;
}

// ---------------------------------------------------------------- the line under the pointer and its numbers

const tip = Object.assign(document.createElement("div"), { className: "charttip", hidden: true });
document.body.append(tip);

document.addEventListener("pointermove", event => {
  const plot = event.target.closest?.("[data-plot]");
  tip.hidden = !plot;
  document.querySelectorAll(".plot .cross").forEach(line => {
    line.setAttribute("x1", -9);
    line.setAttribute("x2", -9);
  });
  if (!plot) {
    return;
  }
  const { points, names, measure, left, right, width } = JSON.parse(plot.dataset.plot);
  const box = plot.getBoundingClientRect();
  const inside = (event.clientX - box.left) / box.width * width;
  const index = Math.min(points.length - 1, Math.max(0, Math.round((inside - left) / (width - left - right) * (points.length - 1))));
  const place = left + index / (points.length - 1) * (width - left - right);
  const cross = plot.querySelector(".cross");
  cross.setAttribute("x1", place);
  cross.setAttribute("x2", place);
  tip.innerHTML = html`<b>${points[index].title}</b>${points[index].values.map((value, number) => html`<span>${names[number]}: ${valueText(measure, value)}</span>`)}`.text;
  tip.style.left = `${Math.min(innerWidth - 190, event.clientX + 14)}px`;
  tip.style.top = `${event.clientY + 14}px`;
});

export const typesOption = () => Object.keys(vocabulary().types).map(type => [type, TYPE_PLURAL[type]]);
