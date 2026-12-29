// A chart of a table on the same board, which stays the place of the numbers, or of the chart's own numbers (its cells, as in a table).
// Colours: a fixed order proved for colour-blind eyes on both backgrounds (skill dataviz, slots 1-8); a ninth series goes to «Остальное».
import { linesOf } from "./cells.mjs";
import { THEMES } from "./colors.mjs";
import { circle, roundedBox } from "./shapes.mjs";
import { measureText, wrapClamped } from "./text.mjs";
import { rowsOf } from "./widget_table.mjs";

export const SERIES_COLORS = {
  light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
};
const MOST_SERIES = 8;
const MOST_SLICES = 6;
const THICKEST_BAR = 24;
const LABEL = 12;

export function numberFrom(text) {
  const clean = String(text).replace(/[\s\u00a0%$€₽]/g, "").replace(/,(?=\d+$)/, ".").replace(/[^\d.+-]/g, "");
  return clean && Number.isFinite(Number(clean)) ? Number(clean) : null;
}

export function shortNumber(value) {
  const size = Math.abs(value);
  const [scale, sign] = size >= 1e6 ? [1e6, "M"] : size >= 1e4 ? [1e3, "K"] : [1, ""];
  return `${String(Math.round(value / scale * 100) / 100).replace(".", ",")}${sign}`;
}

// The first column is the names, every other one with numbers is a series. The first row names the series.
export function dataOf(table) {
  const rows = table ? rowsOf(table) : [];
  if (rows.length < 2) {
    return { names: [], series: [] };
  }
  const isNamed = table.header !== false;
  const body = (isNamed ? rows.slice(1) : rows).filter(row => row.some(text => text.trim()));
  const series = rows[0].slice(1).map((title, index) => ({ title: isNamed ? title || `Ряд ${index + 1}` : `Ряд ${index + 1}`,
    values: body.map(row => numberFrom(row[index + 1])) })).filter(entry => entry.values.some(value => value !== null));
  const kept = series.slice(0, series.length > MOST_SERIES ? MOST_SERIES - 1 : MOST_SERIES);
  if (kept.length < series.length) {
    kept.push({ title: "Остальное", values: body.map((_, row) => series.slice(MOST_SERIES - 1)
      .reduce((sum, entry) => sum + (entry.values[row] || 0), 0)) });
  }
  return { names: body.map(row => row[0]), series: kept };
}

function niceScale(low, high) {
  const span = high - low || 1;
  const rough = span / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map(share => share * power).find(value => value >= rough);
  const ticks = [];
  for (let value = Math.floor(low / step) * step; value < high + step * 0.999; value += step) {
    ticks.push(Math.round(value / step) * step);
  }
  return ticks;
}

export const isRound = ({ chart }) => chart === "pie" || chart === "ring";
export const hasOwnNumbers = object => !object.source && linesOf(object, "rows").length > 0;

// Where the numbers of a chart lie: in a table of the board or in the chart itself.
export function numbersOf(object, objects) {
  if (hasOwnNumbers(object)) {
    return object;
  }
  const table = object.source && objects?.get(object.source);
  return table?.type === "table" ? table : null;
}

export function layoutChart(object, objects) {
  const table = numbersOf(object, objects);
  const data = dataOf(table);
  const { x, y, width, height } = object;
  const hasLegend = !object.noLegend && (isRound(object) || data.series.length > 1);
  const area = { left: x + 56, top: y + (object.noTitle ? 28 : 52), right: x + width - 20, bottom: y + height - (hasLegend ? 66 : 38) };
  return { width, height, data, area, hasLegend, isLost: !table, spots: [], marks: isRound(object) ? sliceMarks(data, area, object)
    : axisMarks(object, data, area) };
}

function axisMarks(object, { names, series }, area) {
  const values = series.flatMap(entry => entry.values).filter(value => value !== null);
  if (!values.length) {
    return { ticks: [], items: [] };
  }
  const isLine = object.chart === "line";
  const isPoint = isLine || object.chart === "area";
  const isStacked = object.chart === "stacked";
  // Parts of one column: what is above zero goes up, what is below goes down.
  const heaps = names.map(() => ({ up: 0, down: 0 }));
  const pile = (row, value) => {
    const side = value < 0 ? "down" : "up";
    const from = heaps[row][side];
    heaps[row][side] += value;
    return from;
  };
  if (isStacked) {
    series.forEach(entry => entry.values.forEach((value, row) => pile(row, value || 0)));
  }
  const low = isStacked ? Math.min(...heaps.map(heap => heap.down)) : Math.min(...values);
  const high = isStacked ? Math.max(...heaps.map(heap => heap.up)) : Math.max(...values);
  const totals = heaps.map(heap => ({ ...heap }));
  heaps.forEach(heap => Object.assign(heap, { up: 0, down: 0 }));
  // Only a line may start above zero: everything filled is measured from zero.
  const ticks = niceScale(isLine && low > 0 && low > high * 0.5 ? low : Math.min(0, low), Math.max(0, high));
  const [first, last] = [ticks[0], ticks[ticks.length - 1]];
  const down = value => area.bottom - (value - first) / (last - first) * (area.bottom - area.top);
  const band = (area.right - area.left) / names.length;
  const bar = isStacked ? Math.min(THICKEST_BAR * 1.6, Math.max(2, band * 0.6))
    : Math.min(THICKEST_BAR, Math.max(2, (band * 0.76) / series.length - 2));
  const items = [];
  series.forEach((entry, index) => entry.values.forEach((value, row) => {
    if (value === null) {
      return;
    }
    const middle = area.left + band * (row + 0.5);
    const tip = `${names[row]} · ${series.length > 1 ? `${entry.title} · ` : ""}${shortNumber(value)}`;
    if (isPoint) {
      items.push({ index, row, x: middle, y: down(value), tip, value });
    } else if (isStacked) {
      const from = pile(row, value);
      const top = Math.min(down(from), down(from + value));
      const isEnd = from + value === totals[row][value < 0 ? "down" : "up"];
      // Two pixels of the ground lie between the parts of a column.
      const gap = from === 0 ? 0 : 2;
      const height = Math.max(0.5, Math.abs(down(from + value) - down(from)) - gap);
      items.push({ index, row, x: middle - bar / 2, y: value < 0 ? top + gap : top, width: bar, height, tip, value, isInner: !isEnd,
        total: isEnd ? totals[row][value < 0 ? "down" : "up"] : null });
    } else {
      const left = middle - (series.length * (bar + 2) - 2) / 2 + index * (bar + 2);
      items.push({ index, row, x: left, y: Math.min(down(value), down(0)), width: bar, height: Math.abs(down(value) - down(0)), tip,
        value });
    }
  }));
  return { ticks: ticks.map(value => ({ value, y: down(value) })), items, band, zero: down(Math.max(first, 0)) };
}

function sliceMarks({ names, series }, area, object) {
  const values = (series[0]?.values || []).map((value, index) => ({ name: names[index], value: Math.max(0, value || 0) }))
    .filter(slice => slice.value > 0);
  const largest = values.length > MOST_SLICES ? values.slice(0, MOST_SLICES - 1) : values;
  if (largest.length < values.length) {
    largest.push({ name: "Остальное", value: values.slice(MOST_SLICES - 1).reduce((sum, slice) => sum + slice.value, 0) });
  }
  const total = largest.reduce((sum, slice) => sum + slice.value, 0);
  const radius = Math.max(20, Math.min(area.right - object.x, area.bottom - area.top + 10) / 2 - 4);
  let angle = -Math.PI / 2;
  const items = largest.map((slice, index) => {
    const turn = slice.value / total * Math.PI * 2;
    angle += turn;
    return { index, from: angle - turn, to: angle, share: slice.value / total, name: slice.name,
      tip: `${slice.name} · ${shortNumber(slice.value)} · ${Math.round(slice.value / total * 100)} %` };
  });
  return { items, ticks: [], centerX: object.x + object.width / 2, centerY: (area.top + area.bottom) / 2 - 4, radius, total,
    hole: object.chart === "ring" ? radius * 0.6 : 0 };
}

function slicePath({ centerX, centerY, radius, hole }, { from, to }) {
  const point = (angle, away) => `${centerX + Math.cos(angle) * away} ${centerY + Math.sin(angle) * away}`;
  if (hole) {
    // A whole ring is drawn as an almost whole one: the ends meet under the line between them.
    const end = Math.min(to, from + Math.PI * 1.9999);
    const isLarge = end - from > Math.PI ? 1 : 0;
    return `M${point(from, radius)}A${radius} ${radius} 0 ${isLarge} 1 ${point(end, radius)}L${point(end, hole)}`
      + `A${hole} ${hole} 0 ${isLarge} 0 ${point(from, hole)}z`;
  }
  if (to - from > Math.PI * 1.9999) {
    return circle(centerX, centerY, radius);
  }
  const at = angle => point(angle, radius);
  return `M${centerX} ${centerY}L${at(from)}A${radius} ${radius} 0 ${to - from > Math.PI ? 1 : 0} 1 ${at(to)}z`;
}

function legendParts(titles, object, colors, theme) {
  const y = object.y + object.height - 20;
  const room = object.width - 40;
  const widths = titles.map(title => Math.min(150, measureText(title, 13) + 26));
  const whole = widths.reduce((sum, width) => sum + width, 0);
  const scale = Math.min(1, room / whole);
  let x = object.x + (object.width - Math.min(whole, room)) / 2;
  return titles.flatMap((title, index) => {
    const parts = [{ path: circle(x + 6, y - 4, 5), fill: colors[index] },
      { lines: [{ text: wrapClamped(title, widths[index] * scale - 22, 13, 1)[0], x: x + 15, y }], size: 13, color: theme.muted,
        anchor: "start" }];
    x += widths[index] * scale;
    return parts;
  });
}

// A data end with round corners, the foot stays square on the line of zero.
function barPath({ x, y, width, height, value, isInner = false }) {
  const corner = isInner ? 0 : Math.min(4, width / 2, height);
  return value >= 0
    ? `M${x} ${y + height}V${y + corner}q0 ${-corner} ${corner} ${-corner}`
      + `h${width - corner * 2}q${corner} 0 ${corner} ${corner}V${y + height}z`
    : `M${x} ${y}V${y + height - corner}q0 ${corner} ${corner} ${corner}h${width - corner * 2}q${corner} 0 ${corner} ${-corner}V${y}z`;
}

// Numbers beside the marks. By themselves they stand on a chart with one series; a number that has no room is left out.
function valueParts(object, { data, marks }, theme) {
  const isPoint = ["line", "area"].includes(object.chart);
  const isShown = object.chartLabels ? object.chartLabels === "on" : data.series.length === 1 && marks.items.length <= 12;
  const taken = [];
  const lines = !isShown ? [] : marks.items.filter(item => object.chart !== "stacked" || !item.isInner).flatMap(item => {
    const text = shortNumber(item.total ?? item.value);
    const wide = measureText(text, LABEL) + 4;
    const x = isPoint ? item.x : item.x + item.width / 2;
    const y = item.value < 0 ? item.y + (item.height || 0) + 14 : item.y - 8;
    if (taken.some(other => Math.abs(other.x - x) < (other.wide + wide) / 2 && Math.abs(other.y - y) < LABEL + 1)) {
      return [];
    }
    taken.push({ x, y, wide });
    return [{ text, x, y }];
  });
  return lines.length ? [{ lines, size: LABEL, color: theme.ink, anchor: "middle" }] : [];
}

export function drawChart(object, { theme }, { data, area, hasLegend, isLost, marks }) {
  const { x, y, width, height } = object;
  const colors = theme === THEMES.dark ? SERIES_COLORS.dark : SERIES_COLORS.light;
  const ground = theme === THEMES.dark ? "#191919" : "#ffffff";
  const grid = theme === THEMES.dark ? "#303030" : "#e7e7e7";
  const parts = [{ path: roundedBox(x, y, width, height, 10), fill: ground, stroke: theme.sheetLine, strokeWidth: 1.5 }];
  const say = (text, left, top, size, color, anchor = "start",
    bold = false) => parts.push({ lines: [{ text, x: left, y: top }], size, color,
    anchor, bold });
  if (!object.noTitle) {
    const title = object.text || (data.series.length === 1 ? data.series[0].title : "График");
    say(wrapClamped(title, width - 40, 17, 1, true)[0], x + 20, y + 30, 17, theme.ink, "start", true);
  }
  if (!marks.items.length) {
    say(isLost ? "Таблицы с числами больше нет" : hasOwnNumbers(object) ? "Впишите числа: кнопка «Числа графика»" : "В таблице нет чисел", x
      + width / 2, y + height / 2, 15, theme.muted, "middle");
    return parts;
  }
  if (isRound(object)) {
    for (const slice of marks.items) {
      parts.push({ path: slicePath(marks, slice), fill: colors[slice.index], stroke: ground, strokeWidth: 2 });
      if (slice.share >= 0.08 && object.chartLabels !== "off") {
        const middle = (slice.from + slice.to) / 2;
        const away = marks.radius * (marks.hole ? 0.8 : 0.66);
        say(`${Math.round(slice.share * 100)} %`, marks.centerX + Math.cos(middle) * away, marks.centerY + Math.sin(middle) * away + 5,
          marks.hole ? 12 : 14, slice.index === 3 ? "#0b0b0b" : "#ffffff", "middle", true);
      }
    }
    if (marks.hole > 26) {
      say(shortNumber(marks.total), marks.centerX, marks.centerY + 8, 24, theme.ink, "middle", true);
    }
    return hasLegend ? [...parts, ...legendParts(marks.items.map(slice => slice.name), object, colors, theme)] : parts;
  }
  parts.push({ path: marks.ticks.map(tick => `M${area.left} ${tick.y}h${area.right - area.left}`).join(""), stroke: grid, strokeWidth: 1 });
  parts.push({ lines: marks.ticks.map(tick => ({ text: shortNumber(tick.value), x: area.left - 8, y: tick.y + 4 })), size: LABEL,
    color: theme.muted, anchor: "end" });
  const every = Math.ceil(56 / marks.band);
  parts.push({ lines: data.names.map((name, index) => ({ text: wrapClamped(name, marks.band * every - 6, LABEL, 1)[0],
    x: area.left + marks.band * (index + 0.5), y: area.bottom + 18 })).filter((_, index) => index % every === 0), size: LABEL,
  color: theme.muted, anchor: "middle" });
  if (["line", "area"].includes(object.chart)) {
    data.series.forEach((_, index) => {
      const points = marks.items.filter(item => item.index === index);
      if (!points.length) {
        return;
      }
      if (object.chart === "area") {
        parts.push({ path: `M${points[0].x} ${marks.zero}L${points.map(item => `${item.x} ${item.y}`).join("L")}L${
          points[points.length - 1].x} ${marks.zero}z`, fill: colors[index], opacity: data.series.length > 1 ? 0.16 : 0.24 });
      }
      parts.push({ path: `M${points.map(item => `${item.x} ${item.y}`).join("L")}`, stroke: colors[index], strokeWidth: 2, round: true });
      for (const item of points.length <= 24 ? points : points.slice(-1)) {
        parts.push({ path: circle(item.x, item.y, 4), fill: colors[index], stroke: ground, strokeWidth: 2 });
      }
    });
  } else {
    marks.items.forEach(item => parts.push({ path: barPath(item), fill: colors[item.index] }));
    parts.push({ path: `M${area.left} ${marks.zero}h${area.right - area.left}`, stroke: theme.sheetLine, strokeWidth: 1 });
  }
  parts.push(...valueParts(object, { data, marks }, theme));
  return hasLegend ? [...parts, ...legendParts(data.series.map(entry => entry.title), object, colors, theme)] : parts;
}

// What stands under the pointer: the words of the nearest mark.
export function chartTip({ marks }, x, y) {
  if (marks.radius) {
    const away = Math.hypot(x - marks.centerX, y - marks.centerY);
    if (away > marks.radius || away < marks.hole) {
      return "";
    }
    const angle = Math.atan2(y - marks.centerY, x - marks.centerX);
    const turned = angle < -Math.PI / 2 ? angle + Math.PI * 2 : angle;
    return marks.items.find(slice => turned >= slice.from && turned <= slice.to)?.tip || "";
  }
  const middle = item => item.x + (item.width || 0) / 2;
  const near = marks.items.filter(item => Math.abs(middle(item) - x) < Math.max(16, (item.width || 0) / 2 + 2));
  const inside = near.find(item => item.height && x >= item.x && x <= item.x + item.width && y >= item.y && y <= item.y + item.height);
  return (inside || near.sort((first, second) => Math.abs(first.y - y) - Math.abs(second.y - y))[0])?.tip || "";
}
