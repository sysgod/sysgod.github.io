// A process with lanes out of plain words of the assistant or an agent: who does what and what follows -> a pool with BPMN shapes and
// lines.
// Pure: places are counted here, from the corner (0, 0); the operation `process` (core/helper_board.mjs) puts the whole on a free place.
import { cellsOf } from "./cells.mjs";
import { createObject } from "./objects.mjs";
import { layoutPool, poolFields } from "./widget_pool.mjs";

// What a step may be, by the words of a person.
export const STEP_SHAPES = { start: "event_start", end: "event_end", task: "bpmn_task", person: "task_user", service: "task_service",
  choice: "gateway_one", all: "gateway_all", wait: "event_timer", message: "event_message", data: "bpmn_data" };
const SIZE = { start: 56, end: 56, choice: 76, all: 76, wait: 56, message: 56 };
const COLOR = { start: "green", end: "red", choice: "yellow", all: "yellow" };
const TASK = { width: 180, height: 88 };
const HEAD = 100;
const STEP_ACROSS = 250;
const MOST = { lanes: 12, steps: 60, lines: 120 };

const words = (value, most) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, most);

// How far a step stands from the beginning: the longest way to it. A ring back to an earlier step does not push it further.
function columnsOf(steps, lines) {
  const columns = new Map(steps.map(step => [step.id, 0]));
  const order = new Map(steps.map((step, index) => [step.id, index]));
  const forward = lines.filter(({ from, to }) => order.get(from) < order.get(to));
  for (let turn = 0; turn < steps.length; turn++) {
    const late = forward.filter(({ from, to }) => columns.get(to) < columns.get(from) + 1);
    if (!late.length) {
      break;
    }
    late.forEach(({ from, to }) => columns.set(to, Math.max(columns.get(to), columns.get(from) + 1)));
  }
  return columns;
}

// given: { title, lanes: [names], steps: [{ id, lane, kind, text }], lines: [{ from, to, label }] } -> objects of the board
export function buildProcess({ title = "", lanes = [], steps = [], lines = [] }) {
  const names = [...new Set([...lanes, ...steps.map(step => step?.lane)].map(lane => words(lane, 80)).filter(Boolean))].slice(0,
    MOST.lanes);
  if (!names.length || !steps.length) {
    throw new Error("Для процесса нужны дорожки и шаги");
  }
  const known = steps.slice(0, MOST.steps).map((step, index) => ({ id: String(step.id ?? index + 1), text: words(step.text, 200),
    kind: Object.hasOwn(STEP_SHAPES, step.kind) ? step.kind : "task", lane: Math.max(0, names.indexOf(words(step.lane, 80))) }));
  const ids = new Set(known.map(step => step.id));
  const links = lines.slice(0, MOST.lines).map(line => ({ from: String(line.from), to: String(line.to), label: words(line.label, 80) }))
    .filter(line => ids.has(line.from) && ids.has(line.to) && line.from !== line.to);
  const columns = columnsOf(known, links);
  // Two steps of one lane may not stand in one place: the later one goes a column further.
  const taken = new Set();
  known.forEach(step => {
    step.column = columns.get(step.id);
    while (taken.has(`${step.lane} ${step.column}`)) {
      step.column += 1;
    }
    taken.add(`${step.lane} ${step.column}`);
  });
  const columnOf = id => known.find(step => step.id === id).column;
  const laneOf = id => known.find(step => step.id === id).lane;
  const width = HEAD + STEP_ACROSS * (Math.max(...known.map(step => step.column)) + 1) + 20;
  const pool = createObject("pool", { ...poolFields({ title: words(title, 200) || "Процесс", lanes: names }), x: 0, y: 0, width, z: 0 });
  const cells = cellsOf(pool);
  const rowOf = new Map(layoutPool(pool).rows.map(row => [cells.get(row.key).text, row]));
  const made = new Map(known.map((step, index) => {
    const isSmall = !!SIZE[step.kind];
    const size = isSmall ? { width: SIZE[step.kind], height: SIZE[step.kind] } : TASK;
    const row = rowOf.get(names[step.lane]);
    const [middleX, middleY] = [HEAD + STEP_ACROSS * (step.column + 0.5), row.y + row.height / 2];
    const shape = createObject("shape", { shape: STEP_SHAPES[step.kind], ...size, text: isSmall ? "" : step.text, frame: pool.id,
      z: index + 1,
      color: COLOR[step.kind] || "white", x: Math.round(middleX - size.width / 2), y: Math.round(middleY - size.height / 2) });
    // The name of an event or a gate does not fit into its small sign: it stands under it.
    const name = isSmall && step.text ? createObject("text", { text: step.text, textSize: 14, align: "center", width: 200, height: 36,
      frame: pool.id, z: index + 1, x: Math.round(middleX - 100), y: Math.round(middleY + size.height / 2 + 2) }) : null;
    return [step.id, { shape, name }];
  }));
  const joined = links.map((line, index) => createObject("connector",
    { fromId: made.get(line.from).shape.id, toId: made.get(line.to).shape.id,
    style: "elbow", z: known.length + index + 1, ...(line.label ? { text: line.label } : {}),
    // A way back goes over the top of its lane, or it would run through the steps between.
    ...(columnOf(line.to) <= columnOf(line.from) && laneOf(line.to) <= laneOf(line.from) ? { fromSide: "top", toSide: "top" } : {}) }));
  return [pool, ...[...made.values()].flatMap(({ shape, name }) => (name ? [shape, name] : [shape])), ...joined];
}
