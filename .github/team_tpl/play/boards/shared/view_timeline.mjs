// The time line of records: rows with bars from day to day, marks of dates, today, arrows of «Зависит от». Bars, that have no day or end
// before they begin, are never hidden: they say what is wrong and one press mends them.
import { fillColor, lettersOn, strongColor } from "./colors.mjs";

import { daysOf, groupsOf, isFoldedIn, isHiddenIn, ladder, spanFields } from "./records_query.mjs";
import { dayNumber, nameOfRecord, readSet, textOfValue, valueOf } from "./records.mjs";
import { roundedBox } from "./shapes.mjs";
import { measureText } from "./text.mjs";
import { chip, fieldOf, lineBox, NAME, oneLine, talkBadge, tintOf, wordsAt } from "./view_parts.mjs";
import { groupKey, groupName } from "./view_table.mjs";

export const DAY_WIDTHS = { day: 36, week: 15, month: 5.2, quarter: 2.1, year: 0.75 };
export const SCALE_NAMES = { day: "День", week: "Неделя", month: "Месяц", quarter: "Квартал", year: "Год" };
const HEADING = 52;
const ROW = 42;
const GROUP = 38;
const BAR = 26;
const STEP = 16;
const MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const WEEKDAYS = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];

const partsOfDay = number => {
  const date = new Date(number * 86400000);
  return { day: date.getUTCDate(), month: date.getUTCMonth(), year: date.getUTCFullYear(), weekday: (date.getUTCDay() + 6) % 7 };
};

// All days of the shown rows and the marks: what «Вместить всё» shows.
export function wholeSpan(answer, view, today) {
  const { set, shown } = answer;
  const fields = spanFields(view, set);
  const days = shown.map(record => daysOf(record, fields, set)).filter(days => days.from !== undefined);
  const marks = readSet(set).marks.map(mark => dayNumber(mark.date));
  const now = dayNumber(today);
  return days.length || marks.length ? { from: Math.min(...days.map(entry => entry.from), ...marks), until: Math.max(...days
    .map(entry => entry.until), ...marks) } : { from: now, until: now + 27 };
}

export function layoutTimelineView(view, answer, area, { scrollX = 0, scrollY = 0, isFocus = false, today } = {}) {
  const { set, shown } = answer;
  const fields = spanFields(view, set);
  if (!fields.start) {
    return { kind: "timeline", spots: [], area, problem: "Для ленты нужно поле «Дата»", contentWidth: area.width,
      contentHeight: area.height };
  }
  const { byKey } = readSet(set);
  const names = Math.round(Math.min(area.width * 0.4, 220));
  const room = area.width - names;
  const whole = wholeSpan(answer, view, today);
  const scale = DAY_WIDTHS[view.scale] ? view.scale : "week";
  const isRange = !!(view.start && view.end && view.end >= view.start);
  const from = view.start ? dayNumber(view.start) : whole.from - Math.ceil(24 / DAY_WIDTHS[scale]);
  const least = Math.ceil(room / DAY_WIDTHS[scale]);
  const until = isRange ? dayNumber(view.end) : Math.max(whole.until + Math.ceil(60 / DAY_WIDTHS[scale]), from + least);
  const dayWidth = isRange ? Math.max(0.2, room / (until - from + 1)) : DAY_WIDTHS[scale];
  const left = area.x + names;
  const xOf = day => left + (day - from) * dayWidth - scrollX;
  const lines = [];
  let height = 0;
  const groupField = view.groupBy && byKey.get(view.groupBy);
  const groups = groupsOf(shown, groupField, set, { withEmpty: true }).filter(group => !groupField || !isHiddenIn(view, groupKey(group)));
  for (const group of groups) {
    if (groupField) {
      lines.push({ kind: "group", group, top: height, height: GROUP });
      height += GROUP;
      if (isFoldedIn(view, groupKey(group))) {
        continue;
      }
    }
    for (const entry of ladder(group.records, view)) {
      lines.push({ kind: "record", ...entry, group, top: height, height: ROW });
      height += ROW;
    }
    if (isFocus || !groupField) {
      lines.push({ kind: "new", group, top: height, height: ROW });
      height += ROW;
    }
  }
  const bodyTop = area.y + HEADING;
  const bodyHeight = area.height - HEADING;
  const right = area.x + area.width;
  let kept = lines.filter(line => line.top + line.height > scrollY && line.top < scrollY + bodyHeight);
  let more = 0;
  if (!isFocus && height > bodyHeight) {
    kept = lines.filter(line => line.top + line.height <= bodyHeight - ROW);
    more = lines.filter(line => line.kind === "record").length - kept.filter(line => line.kind === "record").length;
  }
  const spots = [];
  const textField = view.barText ? fieldOf(set, view.barText) : fieldOf(set, NAME);
  for (const line of kept) {
    const y = bodyTop + line.top - scrollY;
    if (line.kind === "group") {
      spots.push({ kind: "group", key: groupKey(line.group), group: line.group, isFolded: isFoldedIn(view, groupKey(line.group)), x: area.x,
        y,
        width: area.width, height: GROUP, text: line.group.title }, groupName(line.group, area, y));
      continue;
    }
    if (line.kind === "new") {
      spots.push({ kind: "newrow", key: line.group.key, group: line.group, x: area.x, y, width: area.width, height: ROW,
        text: "+ Полоса" });
      continue;
    }
    const { record, depth, count, isFolded } = line;
    const days = daysOf(record, fields, set);
    spots.push({ kind: "line", key: record.id, record, x: left, y, width: room, height: ROW, text: nameOfRecord(record) });
    if (days.from !== undefined) {
      const barLeft = xOf(days.from);
      const barRight = xOf(days.until + 1);
      if (barRight > left + 4 && barLeft < right - 4) {
        const x = isFocus ? barLeft : Math.max(barLeft, left);
        const width = Math.max(8, (isFocus ? barRight : Math.min(barRight, right)) - x);
        spots.push({ kind: "link", key: record.id, record, x: x + width - 2, y: y + 8, width: 18, height: BAR, text: "Связь" });
        spots.push({ kind: "bar", key: record.id, record, days, x, y: y + (ROW - BAR) / 2, width, height: BAR, tint: tintOf(record, view,
          set),
          text: textField ? textOfValue(valueOf(record, textField, set), textField, set, answer.byId) || "" : nameOfRecord(record) });
      } else {
        const isBefore = barRight <= left + 4;
        spots.push({ kind: "goto", key: record.id, record, days, isBefore, x: isBefore ? left + 4 : right - 30, y: y + 8, width: 26,
          height: BAR, text: isBefore ? "Полоса раньше" : "Полоса позже" });
      }
    }
    if (days.problem) {
      const words = `! ${days.problem}: исправить`;
      const width = measureText(words, 13, true) + 18;
      const at = days.from === undefined ? left + 8 : Math.max(left + 8, Math.min(right - width - 8, xOf(days.until + 1) + 22));
      spots.push({ kind: "mend", key: record.id, record, x: at, y: y + 8, width, height: BAR, text: words });
    }
    spots.push({ kind: "rowname", key: record.id, record, depth, x: area.x, y, width: names, height: ROW, text: nameOfRecord(record),
      shift: depth * STEP + (count ? 24 : 0) });
    if (count) {
      spots.push({ kind: "fold", key: record.id, record, count, isFolded, x: area.x + 4 + depth * STEP, y: y + 9, width: 24, height: 24,
        text: isFolded ? "развернуть" : "свернуть" });
    }
  }
  if (more > 0) {
    spots.push({ kind: "more", key: "more", x: area.x, y: area.y + area.height - ROW, width: area.width, height: ROW,
      text: `Ещё ${more}: открыть` });
  }
  for (const mark of readSet(set).marks) {
    const x = xOf(dayNumber(mark.date) + 0.5);
    if (x > left && x < right) {
      spots.push({ kind: "mark", key: mark.key, mark, x: x - 9, y: area.y + HEADING - 20, width: 18, height: 18, text: String(mark.title
        ?? "") });
    }
  }
  spots.push({ kind: "days", key: "days", x: left, y: area.y, width: room, height: HEADING - 20, text: "Отрезок" });
  return { kind: "timeline", spots, area, left, names, from, until, dayWidth, scale, xOf, bodyTop, bodyHeight, fields, lines,
    contentWidth: names + (until - from + 1) * dayWidth, contentHeight: HEADING + height, right };
}

// Names of years, months, weeks or days, as many as can be read.
function calendar({ from, until, dayWidth, xOf, left, right, area }, theme) {
  const upper = [];
  const lower = [];
  const grid = [];
  const weekend = [];
  const isYears = dayWidth < 3;
  let lastLower = -Infinity;
  for (let day = Math.max(from, Math.floor(from + (left - xOf(from)) / dayWidth)); day <= until && xOf(day) < right; day++) {
    const { day: number, month, year, weekday } = partsOfDay(day);
    const x = Math.max(left, xOf(day));
    const isFirst = upper.length === 0;
    if (isFirst || (number === 1 && (!isYears || month === 0))) {
      upper.push({ text: isYears ? String(year) : `${MONTHS[month]} ${year}`, x: x + 6, y: area.y + 19 });
      grid.push(`M${x} ${area.y}V${area.y + area.height}`);
    }
    const isShown = dayWidth >= 26 || (dayWidth >= 3 ? weekday === 0 : dayWidth >= 1.2 ? number === 1 : number === 1 && month % 3 === 0);
    const words = dayWidth >= 26 ? `${number} ${WEEKDAYS[weekday]}` : dayWidth >= 3 ? String(number) : dayWidth >= 1.2 ? MONTHS[month]
      : `${month / 3 + 1} кв`;
    if (isShown && x - lastLower > measureText(words, 12) + 4 && x + measureText(words, 12) < right) {
      lower.push({ text: words, x: x + 4, y: area.y + 43 });
      lastLower = x;
      grid.push(`M${x} ${area.y + 28}V${area.y + area.height}`);
    }
    if (dayWidth >= 9 && weekday > 4) {
      weekend.push(lineBox(x, area.y + HEADING, Math.min(dayWidth, right - x), area.height - HEADING));
    }
  }
  const shown = upper.filter((entry, index) => !upper[index + 1] || upper[index + 1].x - entry.x > measureText(entry.text, 13, true) + 6)
    .filter(entry => entry.x + measureText(entry.text, 13, true) < right);
  return { back: [{ path: weekend.join("") || "M0 0", fill: theme.sheetLine, opacity: 0.25 }, { path: grid.join(""),
    stroke: theme.sheetLine, strokeWidth: 1 }], names: [{ lines: shown, size: 13, bold: true, color: theme.ink, anchor: "start" },
    { lines: lower, size: 12, color: theme.muted, anchor: "start" }] };
}

function arrows({ spots, dayWidth }, answer, theme) {
  const field = readSet(answer.set).fields.find(entry => entry.kind === "depends");
  const bars = new Map(spots.filter(spot => spot.kind === "bar").map(spot => [spot.key, spot]));
  const parts = [];
  for (const bar of field ? bars.values() : []) {
    for (const id of valueOf(bar.record, field, answer.set)) {
      const before = bars.get(id);
      if (before) {
        const isLate = before.days.until >= bar.days.from;
        const startX = before.x + before.width;
        const startY = before.y + before.height / 2;
        const endY = bar.y + bar.height / 2;
        const side = Math.max(startX + 10, Math.min(bar.x - 10, startX + Math.max(10, dayWidth)));
        const path = bar.x - 10 >= side ? `M${startX} ${startY}H${side}V${endY}H${bar.x - 2}`
          : `M${startX} ${startY}H${side}V${(startY + endY) / 2}H${bar.x - 12}V${endY}H${bar.x - 2}`;
        const color = isLate ? strongColor("red", theme) : theme.muted;
        parts.push({ path, stroke: color, strokeWidth: 1.8, round: true }, { path: `M${bar.x - 7} ${endY - 4}l6 4l-6 4`, stroke: color,
          strokeWidth: 1.8, round: true });
      }
    }
  }
  return parts;
}

export function drawTimelineView(view, context, layout) {
  const { theme, answer, talk, chosen, facts } = context;
  const { area, spots, left, right, bodyTop, bodyHeight, xOf } = layout;
  const parts = [];
  const put = (layer, list) => list.forEach(part => parts.push({ ...part, layer }));
  if (layout.problem) {
    put("left", [wordsAt(oneLine(layout.problem, area.width - 30), area.x + area.width / 2, area.y + 60, { color: theme.muted,
      anchor: "middle" })]);
    return { parts, windows: {} };
  }
  const { back, names } = calendar(layout, theme);
  put("body", back);
  put("head", [{ path: lineBox(left, area.y, right - left, HEADING), fill: theme.sheet }, ...names]);
  put("body", arrows(layout, answer, theme));
  const now = xOf(dayNumber(facts.today) + 0.5);
  if (now > left && now < right) {
    put("body", [{ path: `M${now} ${bodyTop}V${bodyTop + bodyHeight}`, stroke: "#e03131", strokeWidth: 2 }]);
    put("head", [{ path: roundedBox(now - 26, area.y + HEADING - 19, 52, 17, 6), fill: "#c92a2a" }, wordsAt("сегодня", now, area.y
      + HEADING - 6.5, { size: 11, bold: true, color: "#ffffff", anchor: "middle" })]);
  }
  for (const spot of spots) {
    const { x, y, width, height } = spot;
    const middle = y + height / 2;
    if (spot.kind === "bar") {
      const fill = fillColor(spot.tint || "blue");
      const words = spot.text;
      const isInside = measureText(words, 13, true) + 14 <= width;
      put("body", [{ path: roundedBox(x, y, width, height, 6), fill, ...(spot.days.problem ? { stroke: strongColor("red", theme),
        strokeWidth: 2, dash: "dash" } : chosen?.has(spot.key) ? { stroke: theme.accent, strokeWidth: 3 } : {}) }]);
      const free = right - x - width - 22;
      if (words && (isInside || free < 40)) {
        put("body", [wordsAt(oneLine(words, width - 12, 13, true), x + 7, middle + 4.5, { size: 13, bold: true, color: lettersOn(fill) })]);
      } else if (words && !spot.days.problem) {
        put("body", [wordsAt(oneLine(words, Math.min(240, free), 13, true), x + width + 18, middle + 4.5, { size: 13, bold: true,
          color: theme.ink })]);
      }
    } else if (spot.kind === "link") {
      put("body", [{ path: roundedBox(x + 5, middle - 4.5, 9, 9, 4.5), fill: theme.card, stroke: theme.muted, strokeWidth: 1.6 }]);
    } else if (spot.kind === "goto") {
      put("body", [{ path: roundedBox(x, y, width, height, 6), fill: theme.sheet, stroke: theme.sheetLine, strokeWidth: 1.5 },
        { path: spot.isBefore ? `M${x + 16} ${middle - 5}l-6 5l6 5` : `M${x + 10} ${middle - 5}l6 5l-6 5`, stroke: theme.ink,
          strokeWidth: 2, round: true }]);
    } else if (spot.kind === "mend") {
      put("body", [{ path: roundedBox(x, y, width, height, 6), fill: "#c92a2a" }, wordsAt(spot.text, x + 9, middle + 4.5, { size: 13,
        bold: true, color: "#ffffff" })]);
    } else if (spot.kind === "rowname") {
      put("left", [{ path: lineBox(x, y, width, height), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1 }]);
      const said = talk?.get(spot.key);
      put("left", [wordsAt(oneLine(spot.text, width - 20 - spot.shift - (said ? 26 : 0), 14, true), x + 10 + spot.shift, middle + 5,
        { bold: true, color: spot.record.text ? theme.ink : theme.muted }), ...(said ? talkBadge(said, x + width - 6, middle, theme)
          : [])]);
    } else if (spot.kind === "line") {
      put("body", [{ path: `M${x} ${y + height}h${width}`, stroke: theme.sheetLine, strokeWidth: 1 }]);
    } else if (spot.kind === "fold") {
      const at = y + 12;
      put("left", [{ path: spot.isFolded ? `M${x + 9} ${at - 5}l6 5l-6 5` : `M${x + 7} ${at - 3}l5 6l5 -6`, stroke: theme.ink,
        strokeWidth: 2, round: true }]);
    } else if (spot.kind === "group") {
      const plate = chip(spot.group.title, x + 34, middle, 300, { fill: fillColor(spot.group.color || "gray") });
      put("left", [{ path: lineBox(x, y, width, height), fill: theme.sheet }, { path: spot.isFolded ? `M${x + 16} ${middle - 5}l6 5l-6 5`
        : `M${x + 13} ${middle - 3}l5 6l5 -6`, stroke: theme.muted, strokeWidth: 2, round: true }, ...plate.parts,
        wordsAt(String(spot.group.records.length), x + 42 + plate.width, middle + 5, { size: 13, color: theme.muted })]);
    } else if (spot.kind === "newrow" || spot.kind === "more") {
      put("left", [...(spot.kind === "more" ? [{ path: lineBox(x, y, width, height), fill: theme.sheet }] : []), wordsAt(spot.text,
        spot.kind === "more" ? x + width / 2 : x + 12, middle + 5, { bold: spot.kind === "more", color: theme.muted,
          anchor: spot.kind === "more" ? "middle" : "start" })]);
    } else if (spot.kind === "mark") {
      const color = strongColor(spot.mark.color || "violet", theme);
      const at = x + width / 2;
      put("body", [{ path: `M${at} ${bodyTop}V${bodyTop + bodyHeight}`, stroke: color, strokeWidth: 1.6, dash: "dash" }]);
      put("head", [{ path: `M${at} ${y}l9 9l-9 9l-9 -9z`, fill: color }]);
      const room = Math.min(150, right - at - 14);
      put("body", room > 30 ? [wordsAt(oneLine(spot.text, room, 12, true), at + 5, bodyTop + 13, { size: 12, bold: true, color })] : []);
    }
  }
  put("corner", [{ path: lineBox(area.x, area.y, left - area.x, HEADING), fill: theme.sheet, stroke: theme.sheetLine, strokeWidth: 1 },
    wordsAt(oneLine(readSet(answer.set).name, left - area.x - 20, 13, true), area.x + 10, area.y + 31, { size: 13, bold: true,
      color: theme.muted })]);
  return { parts, windows: {
    body: { x: left, y: bodyTop, width: right - left, height: bodyHeight }, left: { x: area.x, y: bodyTop, width: area.width,
      height: bodyHeight },
    head: { x: left, y: area.y, width: right - left, height: HEADING }, corner: { x: area.x, y: area.y, width: left - area.x,
      height: HEADING },
  } };
}

export const dayAt = (layout, x) => Math.floor(layout.from + (x - layout.xOf(layout.from)) / layout.dayWidth);
