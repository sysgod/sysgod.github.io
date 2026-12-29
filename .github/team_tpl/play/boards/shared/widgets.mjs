// All widgets under one roof: what they look like inside, what lies under a finger, how big they are now.
import { drawCode, layoutCode } from "./widget_code.mjs";
import { chartTip, dataOf, drawChart, layoutChart, numbersOf } from "./widget_chart.mjs";
import { cellsOf } from "./cells.mjs";
import { BLOCK_DRAWERS } from "./drawers.mjs";
import { columnsOf, drawKanban, layoutKanban } from "./widget_kanban.mjs";
import { drawLanes, drawTable, layoutLanes, layoutTable, rowsOf } from "./widget_table.mjs";
import { drawMind, layoutMind, mindToOutline } from "./widget_mind.mjs";
import { lineState } from "./dependencies.mjs";
import { drawTimeline, layoutTimeline, timelineToLines } from "./widget_timeline.mjs";

const WIDGETS = {
  table: { layout: layoutTable, draw: drawTable }, lanes: { layout: layoutLanes, draw: drawLanes },
  kanban: { layout: layoutKanban, draw: drawKanban }, mindmap: { layout: layoutMind, draw: drawMind },
  timeline: { layout: layoutTimeline, draw: drawTimeline },
  code: { layout: layoutCode, draw: drawCode }, chart: { layout: layoutChart, draw: drawChart },
};
const FREE_SIZE = ["chart", "lanes"];
for (const [type, look] of Object.entries(BLOCK_DRAWERS)) {
  if (look.layout) {
    WIDGETS[type] = look;
    FREE_SIZE.push(...(look.isFreeSize ? [type] : []));
  }
}
const known = new WeakMap();

// What else on the board the look of an object depends on: any value that is another one as soon as those things change.
export function dependsOn(object, objects) {
  const { depends } = BLOCK_DRAWERS[object.type] || {};
  // A folded branch tells how many comments it hides.
  if (object.type === "mindmap") {
    return [...cellsOf(object).values()].some(node => node.folded) ? objects?.revision : undefined;
  }
  // A line of a dependency shows whether the days of its two ends agree.
  if (object.type === "connector" && object.depend && objects) {
    return lineState(object, objects);
  }
  return depends && objects ? depends(object, objects) : objects?.get(object.source);
}

// An object never changes in place, so its layout is counted once. A chart also depends on its table.
export function layoutOf(object, objects) {
  const source = dependsOn(object, objects);
  const kept = known.get(object);
  if (kept && kept.source === source) {
    return kept.layout;
  }
  const layout = WIDGETS[object.type].layout(object, objects);
  known.set(object, { source, layout });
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

// Changes of the inside plus the new size. The middle of a mind map and the first person of a scheme stay where they were, whatever
// grows on their left or above.
export function widgetChange(object, set) {
  if (!WIDGETS[object.type] || FREE_SIZE.includes(object.type)) {
    return set;
  }
  const next = { ...object, ...set };
  Object.keys(next).forEach(field => next[field] === null && delete next[field]);
  const layout = WIDGETS[object.type].layout(next);
  const size = { width: Math.round(layout.width), height: Math.round(layout.height) };
  if ((object.type === "mindmap" || layout.isAnchored) && cellsOf(object).size) {
    const before = layoutOf(object);
    size.x = Math.round((next.x ?? object.x) + before.rootX - layout.rootX);
    size.y = Math.round((next.y ?? object.y) + before.rootY - layout.rootY);
  }
  return { ...set, ...Object.fromEntries(Object.entries(size).filter(([field, value]) => object[field] !== value)) };
}

export function tipAt(object, x, y, objects) {
  if (object.type === "chart") {
    return chartTip(layoutOf(object, objects), x, y);
  }
  return BLOCK_DRAWERS[object.type]?.tip?.(object, x, y, objects) || "";
}

// The same inside in words, for an agent and for the search.
export function describeWidget(object, objects) {
  const lines = {
    table: () => rowsOf(object).map(row => `| ${row.map(text => text.replace(/\n/g, " ")).join(" | ")} |`),
    kanban: () => columnsOf(object).flatMap(column => [`${column.title} (${column.cards.length})`,
      ...column.cards.map(card => `  - ${[card.text, card.item, card.person].filter(Boolean).join(" · ")} {${card.key}}`)]),
    mindmap: () => mindToOutline(object).split("\n"),
    timeline: () => timelineToLines(object).split("\n"),
    lanes: () => [(object.rows || []).map(key => cellsOf(object).get(key)?.text || "").join(" | ")],
    code: () => String(object.body || "").split("\n"),
    chart: () => {
      const { names, series } = dataOf(numbersOf(object, objects));
      return series.map(entry => `${entry.title}: ${entry.values.map((value, index) => `${names[index]} ${value ?? "нет"}`).join(", ")}`);
    },
  }[object.type];
  return lines ? lines() : BLOCK_DRAWERS[object.type]?.describe?.(object, objects) || [];
}

export const WIDGET_DRAWERS = Object.fromEntries(Object.entries(WIDGETS)
  .map(([type, { draw }]) => [type, (object, context) => draw(object, context, layoutOf(object, context.objects))]));
