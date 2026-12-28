// All widgets under one roof: what they look like inside, what lies under a finger, how big they are now.
import { drawCode, drawDoc, layoutCode, layoutDoc } from "./widget_doc.mjs";
import { chartTip, dataOf, drawChart, layoutChart } from "./widget_chart.mjs";
import { cellsOf } from "./cells.mjs";
import { columnsOf, drawKanban, layoutKanban } from "./widget_kanban.mjs";
import { drawLanes, drawTable, layoutLanes, layoutTable, rowsOf } from "./widget_table.mjs";
import { drawMind, layoutMind, mindToOutline } from "./widget_mind.mjs";
import { drawTimeline, layoutTimeline, timelineToLines } from "./widget_timeline.mjs";

const WIDGETS = {
  table: { layout: layoutTable, draw: drawTable }, lanes: { layout: layoutLanes, draw: drawLanes },
  kanban: { layout: layoutKanban, draw: drawKanban }, mindmap: { layout: layoutMind, draw: drawMind },
  timeline: { layout: layoutTimeline, draw: drawTimeline }, doc: { layout: layoutDoc, draw: drawDoc },
  code: { layout: layoutCode, draw: drawCode }, chart: { layout: layoutChart, draw: drawChart },
};
const FREE_SIZE = ["chart", "lanes"];
const known = new WeakMap();

// An object never changes in place, so its layout is counted once. A chart also depends on its table.
export function layoutOf(object, objects) {
  const table = object.type === "chart" ? objects?.get(object.source) : null;
  const kept = known.get(object);
  if (kept && kept.table === table) {
    return kept.layout;
  }
  const layout = WIDGETS[object.type].layout(object, objects);
  known.set(object, { table, layout });
  return layout;
}

// What is under this point: the last one drawn wins, a fold button lies over its node.
export function spotAt(object, x, y, objects) {
  if (!WIDGETS[object.type]) {
    return null;
  }
  const { spots } = layoutOf(object, objects);
  for (let i = spots.length - 1; i >= 0; i--) {
    const spot = spots[i];
    if (x >= spot.x && y >= spot.y && x <= spot.x + spot.width && y <= spot.y + spot.height) {
      return spot;
    }
  }
  return null;
}

// Changes of the inside plus the new size. The middle of a mind map stays where it was, whatever grows on its left or above.
export function widgetChange(object, set) {
  if (!WIDGETS[object.type] || FREE_SIZE.includes(object.type)) {
    return set;
  }
  const next = { ...object, ...set };
  Object.keys(next).forEach(field => next[field] === null && delete next[field]);
  const layout = WIDGETS[object.type].layout(next);
  const size = { width: Math.round(layout.width), height: Math.round(layout.height) };
  if (object.type === "mindmap" && cellsOf(object).size) {
    const before = layoutOf(object);
    size.x = Math.round((next.x ?? object.x) + before.rootX - layout.rootX);
    size.y = Math.round((next.y ?? object.y) + before.rootY - layout.rootY);
  }
  return { ...set, ...Object.fromEntries(Object.entries(size).filter(([field, value]) => object[field] !== value)) };
}

export const tipAt = (object, x, y, objects) => (object.type === "chart" ? chartTip(layoutOf(object, objects), x, y) : "");

// The same inside in words, for an agent and for the search.
export function describeWidget(object, objects) {
  const lines = {
    table: () => rowsOf(object).map(row => `| ${row.map(text => text.replace(/\n/g, " ")).join(" | ")} |`),
    kanban: () => columnsOf(object).flatMap(column => [`${column.title} (${column.cards.length})`,
      ...column.cards.map(card => `  - ${[card.text, card.item, card.person].filter(Boolean).join(" · ")} {${card.key}}`)]),
    mindmap: () => mindToOutline(object).split("\n"),
    timeline: () => timelineToLines(object).split("\n"),
    lanes: () => [(object.rows || []).map(key => cellsOf(object).get(key)?.text || "").join(" | ")],
    doc: () => String(object.body || "").split("\n"),
    code: () => String(object.body || "").split("\n"),
    chart: () => {
      const { names, series } = dataOf(objects?.get(object.source));
      return series.map(entry => `${entry.title}: ${entry.values.map((value, index) => `${names[index]} ${value ?? "нет"}`).join(", ")}`);
    },
  }[object.type];
  return lines ? lines() : [];
}

export const WIDGET_DRAWERS = Object.fromEntries(Object.entries(WIDGETS)
  .map(([type, { draw }]) => [type, (object, context) => draw(object, context, layoutOf(object, context.objects))]));
