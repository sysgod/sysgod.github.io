// A chart of a table on the same board: columns, lines or a circle. The table stays the place of the numbers, the chart follows it.
// Colours: a fixed order proved for colour-blind eyes on both backgrounds (skill dataviz, slots 1-8); a ninth series goes to «Остальное».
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

export function layoutChart(object, objects) {
  const table = object.source && objects?.get(object.source);
  const data = dataOf(table?.type === "table" ? table : null);
  const { x, y, width, height } = object;
  const hasLegend = object.chart === "pie" || data.series.length > 1;
  const area = { left: x + 56, top: y + 52, right: x + width - 20, bottom: y + height - (hasLegend ? 66 : 38) };
  return { width, height, data, area, hasLegend, isLost: !table, spots: [], marks: object.chart === "pie" ? sliceMarks(data, area, object)
    : axisMarks(object, data, area) };
}

function axisMarks(object, { names, series }, area) {
  const values = series.flatMap(entry => entry.values).filter(value => value !== null);
  if (!values.length) {
    return { ticks: [], items: [] };
  }
  const isLine = object.chart === "line";
  const low = Math.min(...values);
  const ticks = niceScale(isLine && low > 0 && low > Math.max(...values) * 0.5 ? low : Math.min(0, low), Math.max(0, ...values));
  const [first, last] = [ticks[0], ticks[ticks.length - 1]];
  const down = value => area.bottom - (value - first) / (last - first) * (area.bottom - area.top);
  const band = (area.right - area.left) / names.length;
  const bar = Math.min(THICKEST_BAR, Math.max(2, (band * 0.76) / series.length - 2));
  const items = [];
  series.forEach((entry, index) => entry.values.forEach((value, row) => {
    if (value === null) {
      return;
    }
    const middle = area.left + band * (row + 0.5);
    const tip = `${names[row]} · ${series.length > 1 ? `${entry.title} · ` : ""}${shortNumber(value)}`;
    if (isLine) {
      items.push({ index, row, x: middle, y: down(value), tip, value });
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
  return { items, ticks: [], centerX: object.x + object.width / 2, centerY: (area.top + area.bottom) / 2 - 4, radius };
}

function slicePath({ centerX, centerY, radius }, { from, to }) {
  if (to - from > Math.PI * 1.9999) {
    return circle(centerX, centerY, radius);
  }
  const at = angle => `${centerX + Math.cos(angle) * radius} ${centerY + Math.sin(angle) * radius}`;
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
function barPath({ x, y, width, height, value }) {
  const corner = Math.min(4, width / 2, height);
  return value >= 0
    ? `M${x} ${y + height}V${y + corner}q0 ${-corner} ${corner} ${-corner}`
      + `h${width - corner * 2}q${corner} 0 ${corner} ${corner}V${y + height}z`
    : `M${x} ${y}V${y + height - corner}q0 ${corner} ${corner} ${corner}h${width - corner * 2}q${corner} 0 ${corner} ${-corner}V${y}z`;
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
  const title = object.text || (data.series.length === 1 ? data.series[0].title : "График");
  say(wrapClamped(title, width - 40, 17, 1, true)[0], x + 20, y + 30, 17, theme.ink, "start", true);
  if (!marks.items.length) {
    say(isLost ? "Таблицы с числами больше нет" : "В таблице нет чисел", x + width / 2, y + height / 2, 15, theme.muted, "middle");
    return parts;
  }
  if (object.chart === "pie") {
    for (const slice of marks.items) {
      parts.push({ path: slicePath(marks, slice), fill: colors[slice.index], stroke: ground, strokeWidth: 2 });
      if (slice.share >= 0.08) {
        const middle = (slice.from + slice.to) / 2;
        say(`${Math.round(slice.share * 100)} %`, marks.centerX + Math.cos(middle) * marks.radius * 0.66,
          marks.centerY + Math.sin(middle) * marks.radius * 0.66 + 5, 14, slice.index === 3 ? "#0b0b0b" : "#ffffff", "middle", true);
      }
    }
    return [...parts, ...legendParts(marks.items.map(slice => slice.name), object, colors, theme)];
  }
  parts.push({ path: marks.ticks.map(tick => `M${area.left} ${tick.y}h${area.right - area.left}`).join(""), stroke: grid, strokeWidth: 1 });
  parts.push({ lines: marks.ticks.map(tick => ({ text: shortNumber(tick.value), x: area.left - 8, y: tick.y + 4 })), size: LABEL,
    color: theme.muted, anchor: "end" });
  const every = Math.ceil(56 / marks.band);
  parts.push({ lines: data.names.map((name, index) => ({ text: wrapClamped(name, marks.band * every - 6, LABEL, 1)[0],
    x: area.left + marks.band * (index + 0.5), y: area.bottom + 18 })).filter((_, index) => index % every === 0), size: LABEL,
  color: theme.muted, anchor: "middle" });
  if (object.chart === "line") {
    data.series.forEach((_, index) => {
      const points = marks.items.filter(item => item.index === index);
      parts.push({ path: `M${points.map(item => `${item.x} ${item.y}`).join("L")}`, stroke: colors[index], strokeWidth: 2, round: true });
      for (const item of points.length <= 24 ? points : points.slice(-1)) {
        parts.push({ path: circle(item.x, item.y, 4), fill: colors[index], stroke: ground, strokeWidth: 2 });
      }
    });
  } else {
    marks.items.forEach(item => parts.push({ path: barPath(item), fill: colors[item.index] }));
    parts.push({ path: `M${area.left} ${marks.zero}h${area.right - area.left}`, stroke: theme.sheetLine, strokeWidth: 1 });
  }
  if (data.series.length === 1 && marks.items.length <= 12) {
    marks.items.forEach(item => say(shortNumber(item.value), object.chart === "line" ? item.x : item.x + item.width / 2,
      (item.value < 0 ? item.y + (item.height || 0) + 14 : item.y - 8), LABEL, theme.ink, "middle"));
  }
  return hasLegend ? [...parts, ...legendParts(data.series.map(entry => entry.title), object, colors, theme)] : parts;
}

// What stands under the pointer: the words of the nearest mark.
export function chartTip({ marks }, x, y) {
  if (marks.radius) {
    if (Math.hypot(x - marks.centerX, y - marks.centerY) > marks.radius) {
      return "";
    }
    const angle = Math.atan2(y - marks.centerY, x - marks.centerX);
    const turned = angle < -Math.PI / 2 ? angle + Math.PI * 2 : angle;
    return marks.items.find(slice => turned >= slice.from && turned <= slice.to)?.tip || "";
  }
  const middle = item => item.x + (item.width || 0) / 2;
  const near = marks.items.filter(item => Math.abs(middle(item) - x) < Math.max(16, (item.width || 0) / 2 + 2));
  return near.sort((first, second) => Math.abs(first.y - y) - Math.abs(second.y - y))[0]?.tip || "";
}
