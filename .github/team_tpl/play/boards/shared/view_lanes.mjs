// Kanban, matrix and path are one thing: columns by one choice, lanes by another, cards in the crossings. The path has stages over the
// columns and a curve of feeling; the matrix has equal squares.

import { fillColor, lettersOn, strongColor } from "./colors.mjs";
import { calculate, groupsOf, isFoldedIn, isHiddenIn } from "./records_query.mjs";
import { nameOfRecord, readSet, showNumber, valueOf } from "./records.mjs";
import { roundedBox } from "./shapes.mjs";
import { wrapClamped } from "./text.mjs";
import { cardFields, cardSize, drawCard, lineBox, oneLine, tintOf, wordsAt } from "./view_parts.mjs";
import { groupKey } from "./view_table.mjs";

const TOP = 40;
const STAGE = 34;
const LANE_TITLE = 130;
const FOLDED = 44;
const GAP = 8;
const MOOD = 110;
const ADD = 34;
const COLUMN = { kanban: 240, matrix: 200, journey: 210 };
const FACES = ["😣", "🙁", "😐", "🙂", "😄"];

const choices = set => readSet(set).fields.filter(field => ["select", "person", "multi", "check"].includes(field.kind));

// The fields a view of this kind stands on: chosen ones, else the first choices of the set.
export function crossFields(view, set) {
  const { byKey } = readSet(set);
  const list = choices(set);
  const column = byKey.get(view.columnBy) || list.find(field => field.kind === "select") || null;
  const lane = view.laneBy === "none" ? null : byKey.get(view.laneBy)
    || (view.view === "kanban" ? null : list.find(field => field.kind === "select" && field !== column)) || null;
  return { column, lane };
}

// Stages stand over the columns: an option names its stage. Without stages there is no such row.
export function stagesOf(columns, set) {
  const { stages, optionByKey } = readSet(set);
  const byKey = new Map(stages.map(stage => [stage.key, stage]));
  const runs = [];
  for (const column of columns) {
    const stage = byKey.get(optionByKey.get(column.key)?.stage);
    const last = runs[runs.length - 1];
    if (last && last.stage === stage) {
      last.columns.push(column);
    } else {
      runs.push({ stage, columns: [column] });
    }
  }
  return stages.length ? runs : [];
}

const stagePlace = (column, set) => {
  const { stages, optionByKey } = readSet(set);
  const index = stages.findIndex(stage => stage.key === optionByKey.get(column.key)?.stage);
  return index < 0 ? stages.length : index;
};

export function layoutLanesView(view, answer, area, { scrollX = 0, scrollY = 0, isFocus = false } = {}) {
  const { set, shown, all } = answer;
  const kind = view.view;
  const { column: columnField, lane: laneField } = crossFields(view, set);
  if (!columnField) {
    return { kind: "lanes", spots: [], area, problem: "Для этого вида нужно поле «Выбор»", columns: [], lanes: [], contentWidth: area.width,
      contentHeight: area.height };
  }
  const groupsWith = (records, field) => groupsOf(records, field, set, { withEmpty: true });
  let columns = groupsWith(shown, columnField).filter(group => !isHiddenIn(view, groupKey(group)));
  const hidden = groupsWith(shown, columnField).length - columns.length;
  if (kind === "journey" && readSet(set).stages.length) {
    columns = columns.map((column, index) => ({ column, index })).sort((first, second) => stagePlace(first.column, set)
      - stagePlace(second.column, set) || first.index - second.index).map(({ column }) => column);
  }
  const lanes = laneField ? groupsWith(shown, laneField).filter(group => !isHiddenIn(view, groupKey(group)))
    : [{ key: "all", title: "", color: "", records: shown }];
  const titleWidth = laneField ? (area.width < 560 ? 104 : LANE_TITLE) : 0;
  const isColumnFolded = column => isFoldedIn(view, groupKey(column));
  const open = columns.filter(column => !isColumnFolded(column)).length || 1;
  const free = area.width - titleWidth - (columns.length - open) * FOLDED - GAP * (columns.length + 1);
  const usual = Math.max(COLUMN[kind], kind === "matrix" ? free / open : Math.min(320, free / open));
  // On the board nothing scrolls, so the columns become narrower before one of them is left out.
  const wide = isFocus ? usual : Math.max(120, Math.min(usual, free / open));
  let left = titleWidth + GAP;
  const placed = columns.map(column => {
    const width = isColumnFolded(column) ? FOLDED : wide;
    left += width + GAP;
    return { ...column, id: groupKey(column), left: left - width - GAP, width, isFolded: isColumnFolded(column) };
  });
  const contentWidth = left + (isFocus && columnField.kind === "select" ? 150 : 0);
  const stages = kind === "journey" ? stagesOf(placed, set) : [];
  const top = (stages.length ? STAGE : 0) + TOP;
  const mood = kind === "journey" && readSet(set).byKey.get(view.moodBy);
  const fields = cardFields(view, set);
  const hasCover = view.cardLook !== "plain";
  const isIn = (records, group, field) => {
    const own = new Set(group.records);
    return field ? records.filter(record => own.has(record)) : records;
  };
  let height = mood ? MOOD : 0;
  const rows = lanes.map(lane => {
    const id = groupKey(lane);
    const isFolded = !!laneField && isFoldedIn(view, id);
    const cells = placed.map(column => {
      const records = isIn(column.records, lane, laneField);
      let used = GAP;
      const cards = column.isFolded || isFolded ? [] : records.map(record => {
        const card = cardSize(record, column.width - GAP * 2, { fields, set, hasCover });
        used += card.height + GAP;
        return { record, card, top: used - card.height - GAP };
      });
      return { column, records, cards, height: used + ADD };
    });
    const least = kind === "matrix" ? Math.max(120, (area.height - top) / lanes.length - 1) : laneField ? 92 : isFocus ? area.height - top
      : 92;
    const tall = isFolded ? FOLDED : Math.max(least, ...cells.map(cell => cell.height));
    height += tall;
    return { ...lane, id, isFolded, cells, top: height - tall, height: tall };
  });
  const bodyTop = area.y + top;
  const bodyHeight = area.height - top;
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const xOf = column => area.x + column.left - scrollX;
  const seenColumns = placed.filter(column => xOf(column) + column.width > area.x + titleWidth - 1 && xOf(column) < right - 30);
  const spots = [];
  let cut = 0;
  for (const row of rows) {
    const y = bodyTop + row.top - scrollY;
    const tall = isFocus ? row.height : Math.min(row.height, bottom - y);
    if (y > bottom - 30 || y + row.height < bodyTop) {
      cut += isFocus ? 0 : row.records.length;
      continue;
    }
    for (const column of seenColumns) {
      const cell = row.cells[placed.indexOf(column)];
      const x = xOf(column);
      const width = isFocus ? column.width : Math.min(column.width, right - x);
      spots.push({ kind: "square", key: `${row.id}|${column.id}`, column, lane: row, x, y, width, height: tall, count: cell.records.length,
        text: `${column.title}${row.title ? `, ${row.title}` : ""}` });
      let missed = 0;
      for (const { record, card, top: at } of cell.cards) {
        const cardTop = y + at;
        if (isFocus ? cardTop > bottom || cardTop + card.height < bodyTop : cardTop + card.height > y + tall - ADD) {
          missed += 1;
          continue;
        }
        spots.push({ kind: "card", key: record.id, name: column.id, record, column, lane: row, card, tint: tintOf(record, view, set),
          x: x + GAP, y: cardTop, width: width - GAP * 2, height: card.height, text: nameOfRecord(record) });
      }
      if (!column.isFolded && !row.isFolded) {
        const isMore = !isFocus && missed > 0;
        spots.push({ kind: isMore ? "more" : "newcard", key: `${row.id}|${column.id}`, column, lane: row, x: x + GAP, y: isFocus
          ? y + row.height - ADD : y + tall - ADD, width: width - GAP * 2, height: ADD - 4, text: isMore ? `Ещё ${missed}: открыть`
          : "+ Карточка" });
      }
    }
  }
  const heads = seenColumns.map(column => ({ kind: "column", key: column.id, column, field: null, load: loadOf(column, view, set),
    x: xOf(column), y: bodyTop - TOP,
    width: isFocus ? column.width : Math.min(column.width, right - xOf(column)), height: TOP - 6, text: column.title,
    count: column.records.length }));
  for (const run of stages) {
    const x = xOf(run.columns[0]);
    const last = run.columns[run.columns.length - 1];
    const width = Math.min(xOf(last) + last.width, right) - x;
    if (width > 20) {
      heads.push({ kind: "stage", key: run.stage?.key || "none", stage: run.stage, x, y: area.y, width, height: STAGE - 6,
        text: String(run.stage?.title ?? "Без этапа") });
    }
  }
  if (isFocus && columnField.kind === "select") {
    heads.push({ kind: "newcolumn", key: "newcolumn", x: area.x + left - scrollX, y: bodyTop - TOP, width: 140, height: TOP - 6,
      text: kind === "journey" ? "+ Шаг" : "+ Столбец" });
  }
  const names = !laneField ? [] : rows.filter(row => bodyTop + row.top - scrollY < bottom - 30).map(row => ({ kind: "lane", key: row.id,
    lane: row, x: area.x, y: bodyTop + row.top - scrollY, width: titleWidth, height: isFocus ? row.height
      : Math.min(row.height, bottom - (bodyTop + row.top - scrollY)), text: row.title, count: row.records.length }));
  if (isFocus && laneField?.kind === "select") {
    names.push({ kind: "newlane", key: "newlane", x: area.x, y: bodyTop + height - scrollY, width: Math.max(titleWidth, 130), height: 40,
      text: kind === "journey" && !stages.length ? "+ Полоса" : "+ Строка" });
  }
  const curve = mood ? moodCurve(placed, mood, { set, xOf, y: bodyTop - scrollY, all }) : null;
  return { kind: "lanes", spots: [...spots, ...names, ...heads], area, columns: placed, lanes: rows, stages, bodyTop, bodyHeight,
    titleWidth,
    curve, cut, hidden, columnField, laneField, contentWidth, contentHeight: top + height + (isFocus && laneField ? 48 : 0) };
}

// How much stands in a column by a field of numbers and how much fits there (`cap` of the option: the capacity of a sprint).
export function loadOf(column, view, set) {
  const { byKey, optionByKey } = readSet(set);
  const field = byKey.get(view.loadBy);
  if (!field) {
    return null;
  }
  const values = column.records.map(record => valueOf(record, field, set)).filter(value => typeof value === "number");
  const sum = Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;
  const cap = Number(optionByKey.get(column.key)?.cap) || 0;
  const { unit } = field;
  return { sum, cap, isOver: cap > 0 && sum > cap, unset: column.records.length - values.length,
    words: cap ? `${showNumber(sum)} / ${showNumber(cap, { unit })}` : showNumber(sum, { unit }) };
}

function loadBar({ x, y, width, height, load }, theme) {
  const full = width - 20;
  const share = Math.min(1, load.sum / load.cap);
  const bar = (length, more) => ({ path: roundedBox(x + 10, y + height - 7, Math.max(4, length), 4, 2), ...more });
  return [bar(full, { fill: theme.card, opacity: 0.6 }), ...(share ? [bar(full * share, { fill: strongColor(load.isOver ? "red" : "green",
    theme) })] : [])];
}

// The feeling at every step: the middle of a number field over the cards of the step, on its own scale from least to most.
function moodCurve(columns, field, { set, xOf, y, all }) {
  const values = all.map(record => valueOf(record, field, set)).filter(value => typeof value === "number");
  const low = typeof field.min === "number" ? field.min : Math.min(...values, 0);
  const high = typeof field.max === "number" ? field.max : Math.max(...values, low + 1);
  const points = [];
  for (const column of columns) {
    const own = column.records.map(record => valueOf(record, field, set)).filter(value => typeof value === "number");
    if (own.length) {
      const share = Math.max(0, Math.min(1, (own.reduce((sum, value) => sum + value, 0) / own.length - low) / (high - low || 1)));
      points.push({ x: xOf(column) + column.width / 2, y: y + MOOD - 24 - share * (MOOD - 48), face: FACES[Math.min(4,
        Math.floor(share * 5))], words: calculate("avg", column.records, field, set) });
    }
  }
  return { points, title: field.title, top: y };
}

function smooth(points) {
  return points.map((point, index) => {
    if (!index) {
      return `M${point.x} ${point.y}`;
    }
    const before = points[index - 1];
    const middle = (before.x + point.x) / 2;
    return `C${middle} ${before.y} ${middle} ${point.y} ${point.x} ${point.y}`;
  }).join("");
}

export function drawLanesView(view, context, layout) {
  const { theme, answer } = context;
  const { area, spots, bodyTop, titleWidth, curve } = layout;
  const parts = [];
  const put = (layer, list) => list.forEach(part => parts.push({ ...part, layer }));
  if (layout.problem) {
    put("left", [wordsAt(oneLine(layout.problem, area.width - 30), area.x + area.width / 2, area.y + 60, { color: theme.muted,
      anchor: "middle" })]);
    return { parts, windows: {} };
  }
  const inner = { set: answer.set, records: answer.all, theme, facts: context.facts, byId: answer.byId, talk: context.talk };
  const isJourney = view.view === "journey";
  const byStage = view.pathColor === "stage" && new Map(layout.stages.flatMap(run => run.columns.map(column => [column.id,
    run.stage?.color])));
  for (const spot of spots) {
    const { x, y, width, height } = spot;
    const middle = y + height / 2;
    if (spot.kind === "square") {
      const tint = isJourney ? (byStage ? byStage.get(spot.column.id) : spot.lane.color) : view.view === "matrix" ? "" : spot.column.color;
      put("body", [{ path: roundedBox(x, y + 2, width, Math.max(4, height - 4), 8), fill: tint ? fillColor(tint) : theme.sheetLine,
        opacity: tint ? 0.28 : 0.35 }]);
      if (spot.column.isFolded || spot.lane.isFolded) {
        put("body", [wordsAt(String(spot.count), x + width / 2, y + Math.min(28, height - 10), { bold: true, color: theme.muted,
          anchor: "middle" })]);
      }
    } else if (spot.kind === "card") {
      put("body", drawCard(spot, inner));
    } else if (spot.kind === "newcard" || spot.kind === "more") {
      put("body", [wordsAt(oneLine(spot.text, width - 12), x + 8, middle + 5, { color: theme.muted, bold: spot.kind === "more" })]);
    } else if (spot.kind === "column") {
      const fill = spot.column.color ? fillColor(spot.column.color) : theme.sheetLine;
      put("head", [{ path: roundedBox(x, y, width, height, 8), fill }]);
      const color = spot.column.color ? lettersOn(fill) : theme.ink;
      const { load } = spot;
      const count = load ? `${spot.count} · ${load.words}` : String(spot.count);
      const line = load?.cap ? middle + 2 : middle + 5;
      put("head", spot.column.isFolded ? [{ path: `M${x + width / 2 - 3} ${middle - 5}l6 5l-6 5`, stroke: color, strokeWidth: 2,
        round: true }] : [wordsAt(oneLine(spot.text || "Без названия", width - 30 - count.length * 8, 14, true), x + 10, line,
        { bold: true, color }), wordsAt(load?.isOver ? `⚠ ${count}` : count, x + width - 10, line, { size: 13, bold: load?.isOver, color,
        anchor: "end" }), ...(load?.cap ? loadBar(spot, theme) : [])]);
    } else if (spot.kind === "stage") {
      const fill = fillColor(spot.stage?.color || "gray");
      put("head", [{ path: roundedBox(x, y, width, height, 8), fill }, wordsAt(oneLine(spot.text, width - 16, 14, true), x + width / 2,
        middle + 5, { bold: true, color: lettersOn(fill), anchor: "middle" })]);
    } else if (spot.kind === "newcolumn" || spot.kind === "newlane") {
      put(spot.kind === "newcolumn" ? "head" : "left", [wordsAt(spot.text, x + 10, middle + 5, { color: theme.muted, bold: true })]);
    } else if (spot.kind === "lane") {
      const fill = spot.lane.color ? fillColor(spot.lane.color) : theme.sheetLine;
      put("left", [{ path: lineBox(x, y, width, height), fill: theme.board }, { path: roundedBox(x + 2, y + 2, width - 4,
        Math.max(4, height - 4), 8), fill }]);
      const lines = wrapClamped(spot.text || "Без названия", width - 34, 14, Math.max(1, Math.floor((height - 14) / 18)), true);
      const color = spot.lane.color ? lettersOn(fill) : theme.ink;
      put("left", [{ path: spot.lane.isFolded ? `M${x + 11} ${y + 14}l6 5l-6 5` : `M${x + 9} ${y + 16}l5 6l5 -6`, stroke: color,
        strokeWidth: 2, round: true }, { lines: lines.map((text, index) => ({ text, x: x + 26, y: y + 24 + index * 18 })), size: 14,
        bold: true, color, anchor: "start" }]);
    }
  }
  if (curve) {
    const color = strongColor("violet", theme);
    put("left", titleWidth ? [{ path: lineBox(area.x, curve.top, titleWidth, MOOD), fill: theme.board },
      wordsAt(oneLine(curve.title, titleWidth - 12, 13, true), area.x + 8, curve.top + 24, { size: 13, bold: true, color: theme.muted })]
        : []);
    put("body", [...(curve.points.length > 1 ? [{ path: smooth(curve.points), stroke: color, strokeWidth: 3, round: true }] : []),
      ...curve.points.flatMap(point => [{ path: roundedBox(point.x - 15, point.y - 15, 30, 30, 15), fill: theme.card, stroke: color,
        strokeWidth: 2 }, wordsAt(point.face, point.x, point.y + 6.5, { size: 18, color: theme.ink, anchor: "middle" }),
        wordsAt(point.words, point.x, point.y + (point.y > curve.top + MOOD / 2 ? -20 : 29), { size: 12, bold: true, color: theme.muted,
          anchor: "middle" })])]);
  }
  if (layout.cut) {
    put("left", [wordsAt(`Ещё ${layout.cut}: открыть`, area.x + area.width / 2, area.y + area.height - 8, { size: 13, bold: true,
      color: theme.muted, anchor: "middle" })]);
  }
  const windows = {
    body: { x: area.x + titleWidth, y: bodyTop, width: area.width - titleWidth, height: layout.bodyHeight },
    left: { x: area.x, y: bodyTop, width: area.width, height: layout.bodyHeight },
    head: { x: area.x + titleWidth, y: area.y, width: area.width - titleWidth, height: bodyTop - area.y },
  };
  return { parts, windows };
}

