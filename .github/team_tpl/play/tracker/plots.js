// Drawing of charts with an upright scale: stacks, groups, lines, stems. One scale always; the numbers stand in a table under the picture.
// The marks follow the skill `dataviz`: bars up to 24 points, a gap of 2, lines of 2, a legend from two series on, words never in the colour of data.
import { html, raw } from "tracker/base";

const PHONE_WIDTH = 860;
const PHONE_PLOT = 340;
const HALF_PLOT = 460;
const WIDE_PLOT = 950;
const TALL_PLOT = 400;
const EDGE = { left: 44, right: 14, top: 14, bottom: 24 };
const THICKEST_BAR = 24;
const GAP = 2;
const ROUNDING = 4;
const LETTER_WIDTH = 6.6;
const STEPS = [1, 2, 2.5, 5, 10];

// About as wide as the place it stands in: the letters keep their size.
const plotWidth = isWide => innerWidth < PHONE_WIDTH ? PHONE_PLOT : isWide ? WIDE_PLOT : HALF_PLOT;
const usualNumber = value => new Intl.NumberFormat("ru", { maximumFractionDigits: value < 10 ? 2 : 1 }).format(value);

// Clean numbers from zero up to the greatest value.
export function ticksUpTo(most) {
  if (most <= 0) {
    return [0, 1];
  }
  const power = 10 ** Math.floor(Math.log10(most / 2));
  const step = STEPS.map(share => share * power).find(size => size * 3 >= most) || power * 10;
  return Array.from({ length: Math.ceil(most / step - 1e-9) + 1 }, (_, index) => Math.round(index * step * 1e6) / 1e6);
}

// A bar is square on the ground and round at its free end.
function barPath({ x, y, width, height, isTop }) {
  const round = isTop ? Math.min(ROUNDING, width / 2, height) : 0;
  return `M${x},${y + height}V${y + round}q0,${-round} ${round},${-round}h${width - 2 * round}q${round},0 ${round},${round}V${y + height}z`;
}

function columnMarks({ row, center, slot, series, kind, down, ground }) {
  if (kind === "lollipop") {
    const value = row.values[0] || 0;
    return html`<line class="stem c${row.color || 1}" x1="${center}" x2="${center}" y1="${ground}" y2="${down(value)}"/><circle class="dot c${row.color || 1}" cx="${center}" cy="${down(value)}" r="5"/>`;
  }
  if (kind === "group") {
    const width = Math.max(2, Math.min(THICKEST_BAR, (slot * 0.8) / series.length - GAP));
    const first = center - (width + GAP) * series.length / 2;
    return row.values.map((value, index) => value ? html`<path class="fill c${series[index].color}" d="${barPath({ x: first + index * (width + GAP), y: down(value), width, height: ground - down(value), isTop: true })}"/>` : "");
  }
  const width = Math.max(2, Math.min(THICKEST_BAR, slot * 0.7));
  const last = row.values.findLastIndex(Boolean);
  let below = 0;
  return row.values.map((value, index) => {
    if (!value) {
      return "";
    }
    const [top, bottom] = [down(below + value), down(below) - (below ? GAP : 0)];
    below += value;
    return html`<path class="fill c${row.color || series[index].color}" d="${barPath({ x: center - width / 2, y: Math.min(top, bottom - 0.5), width, height: Math.max(0.5, bottom - top), isTop: index === last })}"/>`;
  });
}

export const legendOf = series => series.length > 1 ? html`<div class="legend">${series.map(entry => html`<span><i class="c${entry.color}"></i>${entry.title}</span>`)}</div>` : "";

// rows: [{name, title, values}], one value per series, null = nothing known yet. limit: {value, title}, a dashed line across.
// `act`: the name of the action of a tap on a column; it gets data-name of the row and `more` as data-chart.
export function plot({ title, rows, series, kind = "stack", format = usualNumber, tick = usualNumber, tickSize = 1, limit = null, act = "", more = "",
  isWide = false, isTall = false }) {
  const named = series.map((entry, index) => ({ color: index + 1, ...entry }));
  const width = plotWidth(isWide);
  const height = isTall ? TALL_PLOT : 200;
  const heights = rows.map(row => kind === "stack" ? row.values.reduce((sum, value) => sum + (value || 0), 0) : Math.max(0, ...row.values.map(value => value || 0)));
  const ticks = ticksUpTo(Math.max(...heights, limit?.value || 0) / tickSize).map(value => value * tickSize);
  const ground = height - EDGE.bottom;
  const down = value => EDGE.top + (1 - value / ticks.at(-1)) * (ground - EDGE.top);
  const inner = width - EDGE.left - EDGE.right;
  const slot = inner / rows.length;
  const isLine = kind === "line";
  const across = index => isLine && rows.length > 1 ? EDGE.left + index / (rows.length - 1) * inner : EDGE.left + (index + 0.5) * slot;
  const longest = Math.max(...rows.map(row => row.title.length)) * LETTER_WIDTH + 10;
  const every = Math.max(1, Math.ceil(longest / (isLine ? inner / Math.max(1, rows.length - 1) : slot)));
  const line = index => rows.map((row, place) => row.values[index] === null || row.values[index] === undefined ? null : `${across(place).toFixed(1)},${down(row.values[index]).toFixed(1)}`)
    .filter(Boolean).join(" ");
  const tips = rows.map(row => ({ title: row.title, lines: [...row.values.map((value, index) => value === null || value === undefined ? null : `${series.length > 1 ? `${series[index].title}: ` : ""}${format(value)}`)
    .filter(Boolean), ...(limit ? [`${limit.title}: ${format(limit.value)}`] : [])] }));
  const lastOf = index => rows.findLastIndex(row => row.values[index] !== null && row.values[index] !== undefined);
  return html`${legendOf(named)}<svg class="plot kind-${kind}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}" data-tips="${JSON.stringify({ tips, isLine, left: EDGE.left, right: EDGE.right, width })}">
    ${ticks.map(value => html`<line class="grid" x1="${EDGE.left}" x2="${width - EDGE.right}" y1="${down(value)}" y2="${down(value)}"/><text x="${EDGE.left - 6}" y="${down(value) + 4}" text-anchor="end">${tick(value)}</text>`)}
    ${isLine ? "" : rows.map((row, index) => columnMarks({ row, center: across(index), slot, series: named, kind, down, ground }))}
    ${limit ? html`<line class="limitline" x1="${EDGE.left}" x2="${width - EDGE.right}" y1="${down(limit.value)}" y2="${down(limit.value)}"/><text class="limitname" x="${width - EDGE.right}" y="${down(limit.value) < 26
      ? down(limit.value) + 13 : down(limit.value) - 5}" text-anchor="end">${limit.title}: ${format(limit.value)}</text>` : ""}
    ${isLine ? named.map((entry, index) => html`<polyline class="line c${entry.color} ${entry.isDashed ? "dashed" : ""}" points="${line(index)}"/>${lastOf(index) >= 0 && !entry.isDashed
      ? html`<circle class="dot c${entry.color}" cx="${across(lastOf(index))}" cy="${down(rows[lastOf(index)].values[index])}" r="4"/>` : ""}`) : ""}
    <line class="cross" y1="${EDGE.top}" y2="${ground}" x1="-9" x2="-9"/>
    ${rows.map((row, index) => index % every || (index && rows.length - 1 - index < every && index !== rows.length - 1) ? "" : html`<text x="${across(index)}" y="${height - 6}" text-anchor="${isLine ? index === 0 ? "start"
      : index === rows.length - 1 ? "end" : "middle" : "middle"}">${row.title}</text>`)}
    ${act ? rows.map((row, index) => html`<rect class="hit" x="${across(index) - slot / 2}" y="0" width="${slot}" height="${height}" data-act="${act}" data-name="${row.name}" ${more === "" ? "" : raw(`data-chart="${Number(more)}"`)}/>`) : ""}</svg>`;
}

// The same numbers as a table: for a reader of the screen, for the keyboard, for copying.
export const plotTable = ({ rows, series, format = usualNumber, head = "" }) => html`<details class="numberstable"><summary>Числа</summary><table class="table"><thead><tr><th>${head}</th>
  ${series.map(entry => html`<th>${entry.title}</th>`)}</tr></thead><tbody>${rows.map(row => html`<tr><td>${row.title}</td>${row.values.map(value => html`<td>${value === null || value === undefined ? "–"
  : format(value)}</td>`)}</tr>`)}</tbody></table></details>`;

// ---------------------------------------------------------------- the line under the pointer and its numbers

const tip = Object.assign(document.createElement("div"), { className: "charttip", hidden: true });
document.body.append(tip);

function hideCross() {
  document.querySelectorAll("[data-tips] .cross").forEach(cross => {
    cross.setAttribute("x1", -9);
    cross.setAttribute("x2", -9);
  });
}

document.addEventListener("pointermove", event => {
  const drawn = event.target.closest?.("[data-tips]");
  tip.hidden = !drawn;
  hideCross();
  if (!drawn) {
    return;
  }
  const { tips, isLine, left, right, width } = JSON.parse(drawn.dataset.tips);
  const box = drawn.getBoundingClientRect();
  const share = ((event.clientX - box.left) / box.width * width - left) / (width - left - right);
  const index = Math.min(tips.length - 1, Math.max(0, isLine ? Math.round(share * (tips.length - 1)) : Math.floor(share * tips.length)));
  const place = left + (isLine ? index / Math.max(1, tips.length - 1) : (index + 0.5) / tips.length) * (width - left - right);
  const cross = drawn.querySelector(".cross");
  if (isLine) {
    cross.setAttribute("x1", place);
    cross.setAttribute("x2", place);
  }
  tip.innerHTML = html`<b>${tips[index].title}</b>${tips[index].lines.map(text => html`<span>${text}</span>`)}`.text;
  tip.style.left = `${Math.min(innerWidth - 220, event.clientX + 14)}px`;
  tip.style.top = `${Math.min(innerHeight - 90, event.clientY + 14)}px`;
});
