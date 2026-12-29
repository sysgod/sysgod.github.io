// Block "records": how views of data and cards of tasks are drawn on the board. The whole screen draws with the same functions and scrolls.
import { fillColor, lettersOn, strongColor } from "./colors.mjs";
import { cellsOf } from "./cells.mjs";
import { dataOf, nameOfRecord, readSet, textOfValue, valueOf, VIEW_KINDS } from "./records.mjs";
import { groupsOf, ladder, queryView } from "./records_query.mjs";
import { roundedBox } from "./shapes.mjs";
import { taskTarget } from "./task_card.mjs";
import { measureText, wrapClamped } from "./text.mjs";
import { countRows, drawFar, drawHead, drawNamedValue, HEAD, layoutHead, oneLine, talkBadge, wordsAt } from "./view_parts.mjs";
import { drawLanesView, layoutLanesView } from "./view_lanes.mjs";
import { drawTableView, layoutTableView } from "./view_table.mjs";
import { drawTimelineView, layoutTimelineView } from "./view_timeline.mjs";

const EDGE = 8;
const LAYERS = ["body", "left", "head", "corner", "foot", "footleft"];
export const FAR_ZOOM = 0.28;
// Boards where rows of foreign tables live: "loading", "open", "closed" (home_data.mjs of the page). The service knows none.
export const homeState = new Map();

// Who looks at the board: only the page knows, the service draws for nobody in particular.
let viewer = "";
export const setViewer = id => {
  viewer = id;
};
export function dayNow() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
export const factsNow = () => ({ today: dayNow(), me: viewer });

// Whoever only looks is not offered «+ Строка» and the like. The page says who that is: test(view).
const OFFERS = ["newrow", "newcard", "newfield", "newcolumn", "newlane", "link"];
let mayWrite = () => true;
export const setWriter = test => {
  mayWrite = test;
};

export function layoutBody(view, answer, area, options) {
  const layout = layoutKind(view, answer, area, options);
  return mayWrite(view) ? layout : { ...layout, spots: layout.spots.filter(spot => !OFFERS.includes(spot.kind)) };
}

function layoutKind(view, answer, area, options) {
  return view.view === "timeline" ? layoutTimelineView(view, answer, area, { today: dayNow(), ...options })
    : ["kanban", "matrix", "journey"].includes(view.view) ? layoutLanesView(view, answer, area, options)
      : layoutTableView(view, answer, area, options);
}
export function drawBody(view, context, layout) {
  return ({ timeline: drawTimelineView, lanes: drawLanesView }[layout.kind] || drawTableView)(view, context, layout);
}

// How many words were said about each row. Counted once for a state of the board.
const talks = new WeakMap();
export function talkOf(objects) {
  const known = talks.get(objects);
  if (known && objects.revision !== undefined && known.revision === objects.revision) {
    return known.counts;
  }
  const counts = new Map();
  const threads = new Map();
  for (const object of objects.values()) {
    if (object.type === "comment" && object.target && !object.resolved) {
      threads.set(object.id, object.target);
      counts.set(object.target, (counts.get(object.target) || 0) + 1);
    }
  }
  for (const object of objects.values()) {
    const target = object.type === "reply" && threads.get(object.thread);
    if (target) {
      counts.set(target, counts.get(target) + 1);
    }
  }
  talks.set(objects, { revision: objects.revision, counts });
  return counts;
}

function layoutView(view, objects = new Map()) {
  const { x, y, width, height } = view;
  const answer = queryView(view, objects, factsNow());
  if (answer.isMissing) {
    return { width, height, answer, spots: homeState.get(view.home) !== "closed" ? [] : [{ kind: "ask", key: "ask", x: x + width / 2 - 110,
      y: y + height / 2 + 16, width: 220,
      height: 40, text: "Попросить доступ" }] };
  }
  const head = layoutHead(view, answer);
  const area = { x: x + EDGE, y: y + HEAD, width: Math.max(40, width - EDGE * 2), height: Math.max(40, height - HEAD - EDGE) };
  const body = layoutBody(view, answer, area);
  return { width, height, answer, head, body, spots: [...body.spots, ...head.spots] };
}

function drawView(view, { theme, objects }, { answer, head, body }) {
  const { x, y, width, height } = view;
  const sheet = { path: roundedBox(x, y, width, height, 10), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 };
  if (answer.isMissing) {
    const state = homeState.get(view.home);
    const [head, story] = !view.home ? ["Данных больше нет", "Строки этой таблицы убрали. Их можно вернуть из корзины доски"]
      : state === "closed" ? ["Нет доступа к данным", "Строки лежат на доске, которая вам не открыта, или её убрали"]
        : state === "loading" ? ["Читаю строки", "Они лежат на другой доске"] : ["Данные на другой доске",
          "Строки видны, когда доска открыта"];
    const lines = wrapClamped(story, width - 40, 16, 3, false);
    const words = [sheet, wordsAt(head, x + width / 2, y + height / 2 - 18 - lines.length * 20, { size: 20, bold: true,
      color: theme.ink, anchor: "middle" }), { lines: lines.map((text, index) => ({ text, x: x + width / 2, y: y + height / 2 + 6
      - (lines.length - index) * 20 })), size: 16, color: theme.muted, anchor: "middle" }];
    return state !== "closed" ? words : [...words, { path: roundedBox(x + width / 2 - 110, y + height / 2 + 16, 220, 40, 8),
      fill: "#1f6fc9" }, wordsAt("Попросить доступ", x + width / 2,
      y + height / 2 + 41, { size: 15, bold: true, color: "#ffffff", anchor: "middle" })];
  }
  const { parts } = drawBody(view, { theme, answer, talk: talkOf(objects), facts: factsNow() }, body);
  const near = LAYERS.flatMap(layer => parts.filter(part => part.layer === layer));
  // The same widget twice: rows for the one who stands near, a big name for the one who looks from afar.
  return [sheet, ...[...near, ...drawHead(view, { theme }, head)].map(part => ({ ...part, near: FAR_ZOOM })),
    ...drawFar(view, { theme }, answer).map(part => ({ ...part, far: FAR_ZOOM }))];
}

function describeView(view, objects) {
  const answer = queryView(view, objects || new Map(), factsNow());
  if (answer.isMissing) {
    return [view.home ? `строки лежат на другой доске (${view.home}): data_read` : "данных больше нет"];
  }
  const { set, fields, shown, byId } = answer;
  const field = view.groupBy && readSet(set).byKey.get(view.groupBy);
  const line = ({ record, depth }) => `${"  ".repeat(depth)}- ${nameOfRecord(record)} {${record.id}}${fields.map(entry => {
    const words = textOfValue(valueOf(record, entry, set), entry, set, byId);
    return words ? ` · ${entry.title}: ${words.replace(/\n/g, " ")}` : "";
  }).join("")}`;
  return [`${VIEW_KINDS[view.view]}, ${countRows(shown.length)}`, ...groupsOf(shown, field, set).flatMap(group => [...(field
    ? [`${group.title} (${group.records.length})`] : []), ...ladder(group.records, view).map(line)])];
}

// ---------------------------------------------------------------- the card of a task

const STATUS_HEIGHT = 26;
const TAG_HEIGHT = 20;

// Labels in one line above the state; those that do not fit are told as a number.
function placeTags(object, top) {
  const spots = [];
  let left = object.x + 14;
  const right = object.x + object.width - 14;
  const tags = object.tags || [];
  for (const [index, tag] of tags.entries()) {
    const [name, color] = tag.split("|");
    const width = Math.min(140, Math.ceil(measureText(name, 13)) + 18);
    if (left + width > right - (index < tags.length - 1 ? 34 : 0)) {
      spots.push({ kind: "tag", key: "more", x: left, y: top, width: 30, height: TAG_HEIGHT, text: `+${tags.length - index}`,
        color: "gray" });
      break;
    }
    spots.push({ kind: "tag", key: name, x: left, y: top, width, height: TAG_HEIGHT, text: name, color: color || "gray" });
    left += width + 6;
  }
  return spots;
}

function layoutTask(object, objects = new Map()) {
  const { x, y, width, height } = object;
  const target = taskTarget(object, objects);
  if (!target) {
    return { width, height, target, spots: [] };
  }
  const { record, set } = target;
  const foot = y + height - STATUS_HEIGHT - 8;
  const lines = wrapClamped(nameOfRecord(record), width - 28, 16, Math.max(1, Math.min(4, Math.floor((height - 60) / 21))), true);
  const spots = [{ kind: "title", key: "title", field: target.isLinked ? undefined : "text", x: x + 14, y: y + 10, width: width - 28,
    height: lines.length * 21 + 4, text: record.text || "", size: 16, bold: true, align: "left" }];
  const tags = placeTags(object, y + height - STATUS_HEIGHT - 8 - TAG_HEIGHT - 6);
  spots.push(...tags);
  const bottom = y + height - STATUS_HEIGHT - 8 - (tags.length ? TAG_HEIGHT + 6 : 0);
  const entries = target.shown.filter(field => {
    const value = valueOf(record, field, set);
    return field.kind !== "updates" && !(value === "" || value === false || (Array.isArray(value) && !value.length));
  });
  let top = y + 14 + lines.length * 21 + 2;
  for (const field of entries) {
    if (field.key === target.statusKey || top + 26 > bottom) {
      continue;
    }
    spots.push({ kind: "value", key: field.key, column: field, x: x + 14, y: top, width: width - 28, height: 26,
      text: textOfValue(valueOf(record, field, set), field, set) });
    top += 26;
  }
  const status = readSet(set).byKey.get(target.statusKey);
  if (status) {
    const option = readSet(set).optionByKey.get(valueOf(record, status, set));
    spots.push({ kind: "status", key: status.key, column: status, x: x + 14, y: foot, width: Math.min(150, width * 0.55),
      height: STATUS_HEIGHT, text: String(option?.title ?? "Без состояния"), color: option?.color || "gray" });
  }
  spots.push({ kind: "open", key: "open", x: x + width - 34, y: foot, width: 26, height: 26, text: "Открыть карточку" });
  return { width, height, target, lines, spots };
}

function drawTask(object, { theme, objects }, { target, lines, spots }) {
  const { x, y, width, height } = object;
  const sheet = { path: roundedBox(x, y, width, height, 10), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 1.5 };
  if (!target) {
    return [sheet, wordsAt(oneLine("Строки больше нет", width - 28, 15, true), x + 14, y + 30, { size: 15, bold: true,
      color: theme.muted }),
      wordsAt(oneLine("Её убрали из данных или она не открыта вам", width - 28), x + 14, y + 54, { color: theme.muted })];
  }
  const { record, set } = target;
  const color = object.color || record.color;
  const parts = [sheet, ...(color ? [{ path: `M${x + 3} ${y + 1}h${width - 6}a8 8 0 0 1 2 2v3h${2 - width}v-3a8 8 0 0 1 2 -2z`,
    fill: strongColor(color, theme) }] : []), { lines: lines.map((text, index) => ({ text, x: x + 14, y: y + 28 + index * 21 })),
    size: 16, bold: true, color: record.text ? theme.ink : theme.muted, anchor: "start" }];
  const context = { set, records: [record], theme, facts: factsNow(), byId: target.byId };
  for (const spot of spots) {
    if (spot.kind === "value") {
      parts.push(...drawNamedValue(record, spot.column, spot, context));
    } else if (spot.kind === "status") {
      parts.push({ path: roundedBox(spot.x, spot.y, spot.width, spot.height, 13), fill: strongColor(spot.color, theme), opacity: 0.16 },
        { path: roundedBox(spot.x + 10, spot.y + 8.5, 9, 9, 4.5), fill: strongColor(spot.color, theme) },
        wordsAt(oneLine(spot.text, spot.width - 34, 13, true), spot.x + 26, spot.y + 17.5, { size: 13, bold: true, color: theme.ink }));
    } else if (spot.kind === "tag") {
      const fill = fillColor(spot.color);
      parts.push({ path: roundedBox(spot.x, spot.y, spot.width, spot.height, 5), fill }, wordsAt(oneLine(spot.text, spot.width - 14, 13),
        spot.x + 9, spot.y + 14.5, { size: 13, color: lettersOn(fill) }));
    } else if (spot.kind === "open") {
      parts.push({ path: `M${spot.x + 8} ${spot.y + 18}l10 -10M${spot.x + 11} ${spot.y + 8}h7v7`, stroke: theme.muted, strokeWidth: 2,
        round: true });
    }
  }
  const said = target.isLinked && talkOf(objects).get(record.id);
  if (said) {
    parts.push(...talkBadge(said, x + width - 8, y + 18, theme));
  }
  return parts;
}

function describeTask(object, objects) {
  const target = taskTarget(object, objects || new Map());
  return target ? target.shown.map(field => [field.title, textOfValue(valueOf(target.record, field, target.set), field, target.set)])
    .filter(([, words]) => words).map(([title, words]) => `${title}: ${words}`).concat(target.record.body ? [target.record.body] : [])
    : ["строки больше нет"];
}

// Words of a set and of a row for the search and for an agent.
const describeRecord = (record, objects) => {
  const { set, byId } = dataOf(record.source, objects || new Map());
  return set ? readSet(set).fields.map(field => [field.title, textOfValue(valueOf(record, field, set), field, set, byId)])
    .filter(([, words]) => words).map(([title, words]) => `${title}: ${words}`) : [...cellsOf(record).values()]
    .map(cell => cell.v).filter(value => typeof value === "string");
};

const nothing = () => [];
const placeless = { layout: ({ width, height }) => ({ width, height, spots: [] }), draw: nothing, isFreeSize: true };

export const RECORDS_LOOKS = {
  types: {
    records: { ...placeless, describe: set => readSet(set).fields.map(field => `${field.title}: ${field.kind}`) },
    record: { ...placeless, describe: describeRecord },
    dataview: { layout: layoutView, draw: drawView, describe: describeView, isFreeSize: true,
      depends: (view, objects) => {
        // Rows, their talk and the set: a view is drawn anew only when one of them changed.
        const data = dataOf(view.source, objects);
        return data.set ? stateOf(data, objects, mayWrite(view)) : `missing ${homeState.get(view.home) || ""}`;
      } },
    task: { layout: layoutTask, draw: drawTask, describe: describeTask, isFreeSize: true,
      depends: (task, objects) => (task.record ? stateOf(dataOf(objects.get(task.record)?.source, objects), objects) : undefined) },
  },
};

// One answer object for one state of the rows and of what was said about them.
const states = new WeakMap();
function stateOf(data, objects, isWritten = true) {
  const counts = talkOf(objects);
  const said = `${isWritten} ` + data.records.filter(record => counts.has(record.id)).map(record => `${record.id}${counts.get(record.id)}`).join() + dayNow();
  const known = states.get(data);
  if (known?.said === said) {
    return known;
  }
  const state = { said };
  states.set(data, state);
  return state;
}
