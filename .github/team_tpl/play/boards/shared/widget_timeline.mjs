// Timeline: rows, bars from a day to a day, arrows «this after that». Days are plain text (2026-12-31), so no time zone can move a bar.
import { cellField, cellsOf, linesOf, newKey, paintField, paintOf, withoutKeys } from "./cells.mjs";
import { fillColor, lettersOn } from "./colors.mjs";
import { roundedBox } from "./shapes.mjs";
import { clampLines, LINE_HEIGHT, measureText, wrapClamped, wrapText } from "./text.mjs";

const TITLE = 170;
const HEAD = 54;
const BAR = 34;
const ROW_MARGIN = 8;
const DAY_MS = 86400000;
const DAY_WIDTH = { day: 34, week: 13, month: 4, quarter: 1.7, year: 0.7 };
const WIDEST = 3600;
const SMALLEST_SPAN = { day: 14, week: 42, month: 120, quarter: 365, year: 1095 };
const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

export const dayNumber = text => Math.round(Date.parse(`${text}T00:00:00Z`) / DAY_MS);
export const dayText = number => new Date(number * DAY_MS).toISOString().slice(0, 10);
export const isDay = text => /^\d{4}-\d{2}-\d{2}$/.test(text) && Number.isFinite(dayNumber(text)) && dayText(dayNumber(text)) === text;

export function barsOf(object) {
  const rows = linesOf(object, "rows");
  return [...cellsOf(object)].filter(([, bar]) => isDay(bar.start || "")).map(([key, bar]) => {
    const start = dayNumber(bar.start);
    return { key, ...bar, row: rows.includes(bar.row) ? bar.row : rows[0], start,
      end: Math.max(start, isDay(bar.end || "") ? dayNumber(bar.end) : start),
      after: String(bar.after || "").split(",").filter(Boolean) };
  }).sort((first, second) => first.start - second.start || (first.key < second.key ? -1 : 1));
}

function spanOf(object, bars) {
  const scale = object.scale || "week";
  const first = object.start ? dayNumber(object.start) : Math.min(...bars.map(bar => bar.start), Infinity) - 2;
  const from = Number.isFinite(first) ? first : dayNumber("2026-01-01");
  const last = object.end ? dayNumber(object.end) : Math.max(...bars.map(bar => bar.end), -Infinity) + 3;
  const until = Math.max(from + SMALLEST_SPAN[scale] - 1, Number.isFinite(last) ? last : from);
  return { scale, from, until, dayWidth: Math.min(DAY_WIDTH[scale], WIDEST / (until - from + 1)) };
}

export function layoutTimeline(object) {
  const bars = barsOf(object);
  const span = spanOf(object, bars);
  const left = object.x + TITLE;
  const spots = [];
  let top = object.y + HEAD;
  const rows = linesOf(object, "rows").map(key => {
    // Bars that meet in time stand one under another.
    const ends = [];
    const own = bars.filter(bar => bar.row === key).map(bar => {
      const free = ends.findIndex(end => end < bar.start);
      const line = free < 0 ? ends.length : free;
      ends[line] = bar.end;
      return { bar, line };
    });
    const height = Math.max(1, ends.length) * (BAR + 6) + ROW_MARGIN * 2 - 6;
    const title = String(cellsOf(object).get(key)?.text ?? "");
    spots.push({ kind: "row", key, field: cellField(key, "text"), x: object.x, y: top, width: TITLE, height, text: title, size: 15,
      bold: true,
      align: "left", lines: clampLines(wrapText(title, TITLE - 24, 15, true).lines, Math.max(1, Math.floor((height - 8) / 20))) });
    for (const { bar, line } of own) {
      const from = Math.max(bar.start, span.from);
      const until = Math.min(bar.end, span.until);
      if (from <= until) {
        spots.push({ kind: "bar", key: bar.key, row: key, field: cellField(bar.key, "text"), x: left + (from - span.from) * span.dayWidth,
          y: top + ROW_MARGIN + line * (BAR + 6), width: Math.max(8, (until - from + 1) * span.dayWidth), height: BAR,
          text: String(bar.text ?? ""), size: 14, align: "left", bar, color: paintOf(object, bar.key) });
      }
    }
    top += height;
    return { key, y: top - height, height };
  });
  const days = span.until - span.from + 1;
  return { width: Math.round(TITLE + days * span.dayWidth), height: Math.round(Math.max(HEAD + 40, top - object.y)), spots, rows, span,
    left };
}

const partsOfDay = number => {
  const date = new Date(number * DAY_MS);
  return { day: date.getUTCDate(), month: date.getUTCMonth(), year: date.getUTCFullYear(), weekday: (date.getUTCDay() + 6) % 7 };
};

function headParts(object, { span, left, width, height }, theme) {
  const parts = [];
  const line = [];
  const months = [];
  const marks = [];
  for (let day = span.from; day <= span.until; day++) {
    const { day: number, month, year, weekday } = partsOfDay(day);
    const x = left + (day - span.from) * span.dayWidth;
    // Far away a month is narrower than its name: then the years are named above and the months or quarters below.
    const isLong = span.scale === "quarter" || span.scale === "year";
    if (day === span.from || (number === 1 && (!isLong || month === 0))) {
      months.push({ text: isLong ? String(year) : `${MONTHS[month]} ${year}`, x: x + 6, y: object.y + 20, day });
      line.push(`M${x} ${object.y}v${height}`);
    }
    if (isLong && number === 1 && (span.scale === "quarter" || month % 3 === 0)) {
      marks.push({ text: span.scale === "quarter" ? MONTHS[month] : `${month / 3 + 1} кв`, x: x + 4, y: object.y + 44 });
      line.push(`M${x} ${object.y + 28}v${height - 28}`);
    }
    const isMark = span.scale === "day" || (span.scale === "week" && weekday === 0) || (span.scale === "month" && [1, 15].includes(number));
    if (isMark) {
      marks.push({ text: String(number), x: x + (span.scale === "day" ? span.dayWidth / 2 : 4), y: object.y + 44 });
      line.push(`M${x} ${object.y + 28}v${height - 28}`);
    }
  }
  // The words of a month that begins a few days before the next one would lie on each other.
  const shown = months.filter((month, index) => !months[index + 1] || (months[index + 1].day - month.day) * span.dayWidth > 70);
  parts.push({ path: line.join(""), stroke: theme.sheetLine, strokeWidth: 1, opacity: 0.7 });
  parts.push({ lines: shown.filter(month => month.x + 66 < object.x + width), size: 13, bold: true, color: theme.ink, anchor: "start" });
  parts.push({ lines: marks.filter(mark => mark.x + 14 < object.x + width), size: 12, color: theme.muted,
    anchor: span.scale === "day" ? "middle" : "start" });
  return parts;
}

export function drawTimeline(object, { theme, today }, layout) {
  const { x, y } = object;
  const { width, height, spots, rows, span, left } = layout;
  const parts = [{ path: roundedBox(x, y, width, height, 8), fill: theme.card }, ...headParts(object, layout, theme)];
  const lines = [`M${left} ${y}v${height}`, ...rows.map(row => `M${x} ${row.y}h${width}`)];
  parts.push({ path: lines.join(""), stroke: theme.sheetLine, strokeWidth: 1.5 });
  const now = today ? dayNumber(today) : 0;
  if (now >= span.from && now <= span.until) {
    parts.push({ path: `M${left + (now - span.from + 0.5) * span.dayWidth} ${y + 28}v${height - 28}`, stroke: "#e03131", strokeWidth: 2 });
  }
  const bars = new Map(spots.filter(spot => spot.kind === "bar").map(spot => [spot.key, spot]));
  for (const spot of spots) {
    if (spot.kind === "row") {
      const top = spot.y + (spot.height - spot.lines.length * 15 * LINE_HEIGHT) / 2;
      parts.push({ lines: spot.lines.map((text, index) => ({ text, x: x + 12, y: top + 15 * LINE_HEIGHT * (index + 0.78) })), size: 15,
        bold: true, color: theme.ink, anchor: "start" });
      continue;
    }
    const fill = fillColor(spot.color || "blue");
    parts.push({ path: roundedBox(spot.x, spot.y, spot.width, spot.height, 6), fill });
    const isInside = measureText(spot.text, 14) + 16 <= spot.width;
    const [text] = isInside ? [spot.text] : wrapClamped(spot.text, 220, 14, 1);
    if (text && isInside) {
      parts.push({ lines: [{ text, x: spot.x + 8, y: spot.y + 22 }], size: 14, color: lettersOn(fill), anchor: "start" });
    } else if (text) {
      const isRoomRight = spot.x + spot.width + measureText(text, 14) + 10 < x + width;
      parts.push({ lines: [{ text, x: isRoomRight ? spot.x + spot.width + 6 : spot.x - 6, y: spot.y + 22 }], size: 14, color: theme.ink,
        anchor: isRoomRight ? "start" : "end" });
    }
  }
  for (const spot of bars.values()) {
    for (const before of spot.bar.after.map(key => bars.get(key)).filter(Boolean)) {
      const [fromX, fromY] = [before.x + before.width, before.y + BAR / 2];
      const [toX, toY] = [spot.x, spot.y + BAR / 2];
      const isLate = toX < fromX;
      const middle = isLate ? fromX + 8 : Math.max(fromX + 6, Math.min(fromX + 12, toX - 6));
      const way = isLate ? `H${middle}V${(fromY + toY) / 2}H${toX - 12}V${toY}H${toX}` : `H${middle}V${toY}H${toX}`;
      parts.push({ path: `M${fromX} ${fromY}${way}M${toX - 6} ${toY - 4}L${toX} ${toY}L${toX - 6} ${toY + 4}`,
        stroke: isLate ? "#e03131" : theme.muted, strokeWidth: 1.8, round: true });
    }
  }
  parts.push({ path: roundedBox(x, y, width, height, 8), stroke: theme.sheetLine, strokeWidth: 1.5 });
  return parts;
}

// ---------------------------------------------------------------- edits

export function addTimelineRow(object, title, index = Infinity) {
  const key = newKey("r");
  const rows = [...linesOf(object, "rows")];
  rows.splice(Math.min(index, rows.length), 0, key);
  return { key, set: { rows, [cellField(key, "text")]: title } };
}

export function addBar(object, row, { text, start, end = start, after = [], color = "" }) {
  const key = newKey("b");
  return { key, set: { [cellField(key, "row")]: row, [cellField(key, "text")]: text, [cellField(key, "start")]: start,
    [cellField(key, "end")]: end,
    ...(after.length ? { [cellField(key, "after")]: after.join(",") } : {}), ...(color ? { [paintField(key)]: color } : {}) } };
}

export function moveBar(object, key, { start, end, row }) {
  const set = { [cellField(key, "start")]: dayText(Math.min(start, end)), [cellField(key, "end")]: dayText(Math.max(start, end)) };
  return row ? { ...set, [cellField(key, "row")]: row } : set;
}

// A second time takes the arrow away. An arrow back to one that already waits for this bar would be a circle.
export function linkBars(object, beforeKey, afterKey) {
  const bars = new Map(barsOf(object).map(bar => [bar.key, bar]));
  const waitsFor = (key, wanted, seen = new Set()) => key === wanted
    || (!seen.has(key) && seen.add(key) && (bars.get(key)?.after || []).some(next => waitsFor(next, wanted, seen)));
  const own = bars.get(afterKey)?.after || [];
  if (own.includes(beforeKey)) {
    return { [cellField(afterKey, "after")]: own.filter(key => key !== beforeKey).join(",") || null };
  }
  return waitsFor(beforeKey, afterKey) ? {} : { [cellField(afterKey, "after")]: [...own, beforeKey].join(",") };
}

export function removeTimelineRow(object, row) {
  if (linesOf(object, "rows").length < 2) {
    return {};
  }
  const bars = barsOf(object).filter(bar => bar.row === row).map(bar => bar.key);
  return { ...withoutKeys(object, [row, ...bars]), rows: linesOf(object, "rows").filter(key => key !== row) };
}

const DATED = /^\s*(?:[-*]\s+)?(\d{4}-\d{2}-\d{2})(?:\s*(?:\.\.|—|–|-|\s)\s*(\d{4}-\d{2}-\d{2}))?\s*:?\s*(.*)$/;

// Lines: «Row», then «2026-12-28..2027-01-10 Words [after: Words of another] [#green]». A line without a date begins a new row.
export function timelineFromLines(text) {
  let object = { rows: [] };
  const byName = new Map();
  let row = "";
  const take = ({ key, set }) => {
    object = { ...object, ...set };
    return key;
  };
  const problems = [];
  for (const line of String(text).replace(/\r/g, "").split("\n").filter(entry => entry.trim())) {
    const dated = line.match(DATED);
    if (!dated) {
      row = take(addTimelineRow(object, line.replace(/^\s*(#+|[-*])\s+/, "").replace(/:\s*$/, "").trim()));
      continue;
    }
    const [, start, end = start, rest] = dated;
    if (!isDay(start) || !isDay(end)) {
      problems.push(`нет такого дня: ${line.trim()}`);
      continue;
    }
    row = row || take(addTimelineRow(object, "План"));
    const after = [...rest.matchAll(/\[(?:after|после):\s*([^\]]+)\]/gi)].map(match => match[1].trim());
    const color = rest.match(/\[#(\w+)\]/)?.[1] || "";
    const words = rest.replace(/\s*\[[^\]]*\]/g, "").trim();
    const missing = after.filter(name => !byName.has(name));
    if (missing.length) {
      problems.push(`«${words}» ждёт того, чего нет выше: ${missing.join(", ")}`);
    }
    byName.set(words, take(addBar(object, row, { text: words, start, end, color,
      after: after.map(name => byName.get(name)).filter(Boolean) })));
  }
  const { rows, ...cells } = object;
  return { set: { rows, ...cells }, problems };
}

export function timelineToLines(object) {
  const bars = barsOf(object);
  const names = new Map(bars.map(bar => [bar.key, bar.text]));
  return linesOf(object, "rows").flatMap(row => [String(cellsOf(object).get(row)?.text ?? ""),
    ...bars.filter(bar => bar.row === row).map(bar => `  ${dayText(bar.start)}..${dayText(bar.end)} ${bar.text}${
      bar.after.map(key => (names.has(key) ? ` [after: ${names.get(key)}]` : "")).join("")}`)]).join("\n");
}
