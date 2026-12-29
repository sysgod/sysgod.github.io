// The table view: places of columns and rows, only for what is seen. Rows are of one height, so a thousand of them cost nothing.
import { cellsOf } from "./cells.mjs";
import { fillColor, strongColor } from "./colors.mjs";
import { calculate, CALCS, fieldOf, groupsOf, isFoldedIn, isHiddenIn, ladder } from "./records_query.mjs";
import { FIELD_KINDS, NAME, nameOfRecord, readSet } from "./records.mjs";
import { roundedBox } from "./shapes.mjs";
import { measureText } from "./text.mjs";
import { chip, drawValue, kindSign, lineBox, oneLine, talkBadge, wordsAt } from "./view_parts.mjs";

export const ROW = 40;
const HEADING = 38;
const GROUP = 40;
const HANDLE = 44;
const TOTAL = 36;
const STEP = 18;
const PAD = 10;
export const WIDTHS = { name: 260, text: 180, number: 120, check: 100, date: 130, select: 150, multi: 200, person: 160, link: 180,
  updates: 220, files: 160, formula: 130, depends: 190 };
export const widthOf = (view, field) => cellsOf(view).get(field.key)?.width || WIDTHS[field.kind];

// Fields of a view in their order, hidden ones left out.
export const shownFields = (view, set) => readSet(set).fields.filter(field => !isHiddenIn(view, field.key));

export function layoutTableView(view, answer, area, { scrollX = 0, scrollY = 0, isFocus = false } = {}) {
  const { set, shown } = answer;
  const nameField = fieldOf(set, NAME);
  const field = view.groupBy && readSet(set).byKey.get(view.groupBy);
  const columns = [];
  const isNarrow = area.width < 560;
  const nameWidth = Math.min(widthOf(view, nameField), isNarrow ? area.width * 0.48 : area.width * 0.6);
  let left = HANDLE;
  for (const entry of [nameField, ...shownFields(view, set)]) {
    const width = entry.kind === "name" ? nameWidth : widthOf(view, entry);
    columns.push({ field: entry, key: entry.key, left, width });
    left += width;
  }
  const contentWidth = left + (isFocus ? 160 : 0);
  // Every line of the table with its top: groups, rows, places for a new row.
  const lines = [];
  let height = 0;
  const line = (kind, tall, more) => {
    lines.push({ kind, top: height, height: tall, ...more });
    height += tall;
  };
  const groups = groupsOf(shown, field, set, { withEmpty: true }).filter(group => !field || !isHiddenIn(view, groupKey(group)));
  for (const group of groups) {
    if (field) {
      line("group", GROUP, { group });
    }
    if (field && isFoldedIn(view, groupKey(group))) {
      continue;
    }
    ladder(group.records, view).forEach(entry => line("record", ROW, { ...entry, group }));
    line("new", ROW, { group });
  }
  const calcs = columns.filter(column => CALCS[cellsOf(view).get(column.key)?.calc]);
  const hasTotal = isFocus || calcs.length > 0;
  const bodyTop = area.y + HEADING;
  const bodyHeight = Math.max(0, area.height - HEADING - (hasTotal ? TOTAL : 0));
  const visible = lines.filter(entry => entry.top + entry.height > scrollY && entry.top < scrollY + bodyHeight);
  // On the board nothing scrolls: whole rows only, and the last line says how many more there are.
  let kept = visible;
  let more = 0;
  if (!isFocus && height > bodyHeight) {
    kept = lines.filter(entry => entry.top + entry.height <= bodyHeight - ROW);
    more = lines.filter(entry => entry.kind === "record").length - kept.filter(entry => entry.kind === "record").length;
  }
  const right = area.x + area.width;
  const seen = columns.map(column => {
    const isSticky = column.key === NAME;
    const x = area.x + column.left - (isSticky ? 0 : scrollX);
    return { ...column, x, isSticky, width: isFocus ? column.width : Math.min(column.width, right - x) };
  }).filter(column => column.x < right - 24 && column.x + column.width > area.x);
  const cut = columns.length - seen.length;
  const spots = [];
  for (const entry of kept) {
    const y = bodyTop + entry.top - scrollY;
    if (entry.kind === "group") {
      spots.push({ kind: "group", key: groupKey(entry.group), group: entry.group, x: area.x, y, width: area.width, height: entry.height,
        text: entry.group.title, isFolded: isFoldedIn(view, groupKey(entry.group)) }, groupName(entry.group, area, y));
    } else if (entry.kind === "new") {
      spots.push({ kind: "newrow", key: entry.group.key, group: entry.group, x: area.x, y, width: area.width, height: entry.height,
        text: "+ Строка" });
    } else {
      const { record, depth, count, isFolded } = entry;
      spots.push({ kind: "row", key: record.id, record, x: area.x, y, width: HANDLE, height: ROW, text: nameOfRecord(record) });
      for (const column of seen) {
        const shift = column.key === NAME ? depth * STEP + (count ? STEP + 4 : 0) : 0;
        spots.push({ kind: "cell", key: record.id, name: column.key, record, field: null, column: column.field, shift, x: column.x, y,
          width: column.width, height: ROW, text: column.key === NAME ? record.text || "" : "", isSticky: column.isSticky });
        if (column.key === NAME && column.width >= 130) {
          spots.push({ kind: "openrow", key: record.id, record, x: column.x + column.width - 30, y: y + 5, width: 30, height: 30,
            isSticky: true, text: "открыть строку" });
        }
        if (column.key === NAME && count) {
          spots.push({ kind: "fold", key: record.id, record, count, isFolded, x: column.x + depth * STEP + 2, y: y + 8, width: 24,
            height: 24, isSticky: true, text: isFolded ? "развернуть" : "свернуть" });
        }
      }
    }
  }
  const heads = seen.map(column => ({ kind: "field", key: column.key, column: column.field, x: column.x, y: area.y, width: column.width,
    height: HEADING, text: column.field.title, isSticky: column.isSticky }));
  if (isFocus) {
    heads.push({ kind: "newfield", key: "newfield", x: area.x + left - scrollX, y: area.y, width: 150, height: HEADING, text: "+ Поле" });
  }
  if (more > 0) {
    spots.push({ kind: "more", key: "more", x: area.x, y: bodyTop + bodyHeight - ROW, width: area.width, height: ROW,
      text: `Ещё ${more}${cut ? `, полей ${cut}` : ""}: открыть` });
  }
  const totals = !hasTotal ? [] : seen.map(column => {
    const calc = cellsOf(view).get(column.key)?.calc || "";
    return { kind: "calc", key: column.key, column: column.field, calc, x: column.x, y: area.y + area.height - TOTAL, width: column.width,
      height: TOTAL, isSticky: column.isSticky, text: calc ? `${CALCS[calc]}: ${calculate(calc, shown, column.field, set)}` : "Итог" };
  });
  const stickyRight = area.x + HANDLE + nameWidth;
  return { kind: "table", spots: [...spots, ...totals, ...heads], area, columns: seen, bodyTop, bodyHeight, stickyRight, hasTotal,
    contentWidth, contentHeight: height + HEADING + (hasTotal ? TOTAL : 0), lines, groupField: field, groups,
      isEmpty: !lines.some(entry => entry.kind === "record") };
}

// The plate with the name of a group: its own menu, while the rest of the line folds the group.
export const groupName = (group, area, y) => ({ kind: "groupname", key: groupKey(group), group, x: area.x + 32, y: y + 2,
  width: Math.min(320, area.width - 100, measureText(group.title, 13, true) + 24), height: GROUP - 4, text: group.title });

// Folded groups are remembered by a key that fits into the name of a cell.
export function groupKey(group) {
  if (/^[a-z0-9]{1,12}$/.test(group.key)) {
    return group.key;
  }
  let sum = 7;
  for (const letter of group.key) {
    sum = (sum * 31 + letter.charCodeAt(0)) % 2176782336;
  }
  return `h${sum.toString(36)}`;
}

// Layers: body, the standing first column, the heading, the corner. In the focus every layer is cut by its own window.
export function drawTableView(view, context, layout) {
  const { theme, answer, talk, chosen } = context;
  const { set, all } = answer;
  const { area, spots, bodyTop, bodyHeight, stickyRight, hasTotal } = layout;
  const parts = [];
  const put = (layer, list) => list.forEach(part => parts.push({ ...part, layer }));
  const inner = { set, records: all, theme, facts: context.facts, byId: answer.byId };
  for (const spot of spots) {
    const { x, y, width, height } = spot;
    const middle = y + height / 2;
    if (spot.kind === "group") {
      const { group } = spot;
      put("left", [{ path: lineBox(x, y, width, height), fill: theme.sheet }, { path: spot.isFolded ? `M${x + 16} ${middle - 5}l6 5l-6 5`
        : `M${x + 13} ${middle - 3}l5 6l5 -6`, stroke: theme.muted, strokeWidth: 2, round: true }]);
      const plate = chip(group.title, x + 34, middle, Math.min(320, width - 100), { fill: fillColor(group.color || "gray") });
      put("left", [...plate.parts, wordsAt(String(group.records.length), x + 42 + plate.width, middle + 5, { size: 13,
        color: theme.muted })]);
    } else if (spot.kind === "newrow") {
      put("left", [wordsAt(spot.text, x + 16, middle + 5, { color: theme.muted })]);
    } else if (spot.kind === "more") {
      put("left", [{ path: lineBox(x, y, width, height), fill: theme.sheet }, wordsAt(oneLine(spot.text, width - 20, 14, true),
        x + width / 2, middle + 5, { bold: true, color: theme.muted, anchor: "middle" })]);
    } else if (spot.kind === "row") {
      const isChosen = chosen?.has(spot.key);
      const said = talk?.get(spot.key);
      put("left", [{ path: lineBox(x, y, width, height), fill: isChosen ? theme.accent : theme.card, ...(isChosen ? { opacity: 0.3 }
        : {}) }]);
      put("left", said ? talkBadge(said, x + 34, middle, theme) : [{ path: roundedBox(x + 14, middle - 7, 14, 14, 3), stroke: theme.muted,
        strokeWidth: 1.4, opacity: 0.7 }, ...(isChosen ? [{ path: `M${x + 17} ${middle}l3 3l5 -6`, stroke: theme.ink, strokeWidth: 2,
        round: true }] : [])]);
      if (spot.record.itemProblem) {
        put("left", [{ path: lineBox(x, y, 4, height), fill: strongColor("red", theme) }]);
      }
    } else if (spot.kind === "fold") {
      put("left", [{ path: spot.isFolded ? `M${x + 9} ${middle - 5}l6 5l-6 5` : `M${x + 7} ${middle - 3}l5 6l5 -6`, stroke: theme.ink,
        strokeWidth: 2, round: true }]);
    } else if (spot.kind === "openrow") {
      put("left", [{ path: `M${x + 10} ${middle + 5}l9 -9M${x + 12} ${middle - 5}h8v8`, stroke: theme.muted, strokeWidth: 1.6, round: true,
        opacity: 0.8 }]);
    } else if (spot.kind === "cell") {
      const layer = spot.isSticky ? "left" : "body";
      const opener = spot.isSticky && width >= 130 ? 22 : 0;
      const box = { x: x + PAD + spot.shift, y, width: width - PAD * 2 - spot.shift - opener, height };
      const color = spot.isSticky && spot.record.color ? fillColor(spot.record.color) : "";
      put(layer, [{ path: lineBox(x, y, width, height), fill: chosen?.has(spot.key) ? theme.sheet : theme.card, stroke: theme.sheetLine,
        strokeWidth: 1 }]);
      if (color) {
        put(layer, [{ path: lineBox(x, y, 4, height), fill: color }]);
      }
      put(layer, drawValue(spot.record, spot.column, box, inner).map(part => (spot.isSticky && part.lines ? { ...part, bold: true }
        : part)));
    } else if (spot.kind === "field" || spot.kind === "newfield") {
      const layer = spot.isSticky ? "corner" : "head";
      put(layer, [{ path: lineBox(x, y, width, height), fill: theme.sheet, stroke: theme.sheetLine, strokeWidth: 1 }]);
      const sign = kindSign(spot.column?.kind, x + PAD, middle, theme);
      const shift = sign.length ? 22 : 0;
      put(layer, [...sign,
        wordsAt(oneLine(spot.text || FIELD_KINDS[spot.column?.kind], width - PAD * 2 - shift, 13, true), x + PAD + shift, middle + 4.5,
          { size: 13, bold: true, color: spot.kind === "field" ? theme.ink : theme.muted })]);
    } else if (spot.kind === "calc") {
      const layer = spot.isSticky ? "footleft" : "foot";
      put(layer, [{ path: lineBox(x, y, width, height), fill: theme.sheet, stroke: theme.sheetLine, strokeWidth: 1 },
        wordsAt(oneLine(spot.text, width - PAD * 2, 13, !!spot.calc), x + width - PAD, middle + 4.5, { size: 13, bold: !!spot.calc,
          color: spot.calc ? theme.ink : theme.muted, anchor: "end", ...(spot.calc ? {} : { opacity: 0.6 }) })]);
    }
  }
  put("corner", [{ path: lineBox(area.x, area.y, HANDLE, HEADING), fill: theme.sheet }]);
  if (hasTotal) {
    put("footleft", [{ path: lineBox(area.x, area.y + area.height - TOTAL, HANDLE, TOTAL), fill: theme.sheet }]);
  }
  if (layout.isEmpty && !answer.all.length) {
    put("left", [wordsAt(oneLine("Здесь пока нет строк. Нажмите «+ Строка» или перетащите сюда стикер", area.width - 40), area.x
      + area.width / 2, bodyTop + ROW * 2, { color: theme.muted, anchor: "middle" })]);
  } else if (layout.isEmpty) {
    put("left", [wordsAt("Под отбор ничего не подходит", area.x + area.width / 2, bodyTop + ROW * 2, { color: theme.muted,
      anchor: "middle" })]);
  }
  const windows = {
    body: { x: stickyRight, y: bodyTop, width: area.x + area.width - stickyRight, height: bodyHeight },
    left: { x: area.x, y: bodyTop, width: area.width, height: bodyHeight },
    head: { x: stickyRight, y: area.y, width: area.x + area.width - stickyRight, height: HEADING },
    corner: { x: area.x, y: area.y, width: stickyRight - area.x, height: HEADING },
    foot: { x: stickyRight, y: area.y + area.height - TOTAL, width: area.x + area.width - stickyRight, height: TOTAL },
    footleft: { x: area.x, y: area.y + area.height - TOTAL, width: stickyRight - area.x, height: TOTAL },
  };
  return { parts, windows };
}

// The table in lines of words, for an agent and for the search.
export function tellTable(view, answer) {
  const { set, shown } = answer;
  const field = view.groupBy && readSet(set).byKey.get(view.groupBy);
  return groupsOf(shown, field, set).flatMap(group => [...(field ? [`${group.title} (${group.records.length})`] : []),
    ...ladder(group.records, view).map(entry => ({ entry, depth: entry.depth }))]);
}
