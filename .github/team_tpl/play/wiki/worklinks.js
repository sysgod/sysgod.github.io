// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// The order of work of a table: rows that wait for others and move with them, sub-items, tables of tasks, sprints (spec WK-03 «Работа»).
// Pure functions over the text of a table or of a page, shared with the page. Lines of the table:
//   depends Ждёт; date Срок; end Конец; shift overlap | gap | off; weekends off
//   tasks Статус, Кто, Срок
//   sprints Спринт; table Спринты; weeks 2; from Пн; auto
import { parseBlocks, splitLines } from "./markdown.js";
import { addColumn, addRow, parseTable, readWords, relationNames, setExtra, setRow, setRows, setView, writeWords } from "./table.js";
import { readRelation, rowTitle } from "./tabledata.js";

const DAY_MS = 86400000;
const MOST_MOVES = 2000;
export const SHIFTS = { overlap: "Только если даты налезли", gap: "Всегда, с тем же промежутком", off: "Не сдвигать" };
export const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
export const LONGEST_SPRINT_WEEKS = 8;
export const SPRINT_STATES = { next: "Впереди", now: "Идёт", done: "Завершён" };

const same = (first, second) => String(first).trim().toLowerCase() === String(second).trim().toLowerCase();
const extraOf = (table, kind) => table.extras.find(extra => extra.kind === kind);
export const columnOf = (table, name) => table.columns.find(column => same(column.name, name || "")) || null;
export const dayNumber = day => Math.round(Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`) / DAY_MS);
export const dayText = number => new Date(number * DAY_MS).toISOString().slice(0, 10);
const weekdayOf = number => (number + 3) % 7;
const isWeekend = number => weekdayOf(number) > 4;

// ---------------- order of work ----------------
export function dependsOf(table) {
  const extra = extraOf(table, "depends");
  const wait = extra && columnOf(table, extra.name);
  if (!wait) {
    return null;
  }
  const words = readWords(extra.text);
  const timeline = table.views.find(view => view.kind === "timeline" && view.date);
  const date = columnOf(table, words.date) || columnOf(table, timeline?.date) || table.columns.find(column => column.type === "date"
    && !column.isDeleted);
  return { wait, date, end: columnOf(table, words.end) || columnOf(table, timeline?.end), shift: Object.hasOwn(SHIFTS, words.shift)
    ? words.shift : "off",
    hasNoWeekends: words.weekends === "off" };
}

const cellOf = (table, row, column) => (column ? row.cells[table.columns.indexOf(column)] || "" : "");

// { start, end } as numbers of days, or null.
export function periodOfRow(table, row, { date, end }) {
  const [start, own = ""] = cellOf(table, row, date).split(" ⏰")[0].split(" → ");
  if (!/^\d{4}-\d{2}-\d{2}/.test(start)) {
    return null;
  }
  const last = [cellOf(table, row, end), own, start].find(text => /^\d{4}-\d{2}-\d{2}/.test(text));
  return { start: dayNumber(start), end: Math.max(dayNumber(start), dayNumber(last)) };
}

// The cells of a row that now stands on other days: its times and reminders stay.
export function cellsForPeriod(table, row, { date, end }, period) {
  const [text, remind = ""] = cellOf(table, row, date).split(" ⏰");
  const [start, own = ""] = text.split(" → ");
  const values = {};
  const hasEndColumn = end && cellOf(table, row, end);
  if (hasEndColumn) {
    values[end.name] = dayText(period.end) + cellOf(table, row, end).slice(10);
  }
  const tail = !hasEndColumn && (own || period.end > period.start) ? ` → ${dayText(period.end)}${own.slice(10)}` : "";
  values[date.name] = `${dayText(period.start)}${start.slice(10)}${tail}${remind ? ` ⏰${remind}` : ""}`;
  return values;
}

const workDays = ({ start, end }) => {
  let count = 0;
  for (let day = start; day <= end; day++) {
    count += isWeekend(day) ? 0 : 1;
  }
  return Math.max(1, count);
};

// The same work without a start or an end on a weekend: as many working days as before.
export function withoutWeekends(period, length = workDays(period)) {
  let { start } = period;
  while (isWeekend(start)) {
    start++;
  }
  let end = start;
  for (let left = length - 1; left > 0;) {
    end++;
    left -= isWeekend(end) ? 0 : 1;
  }
  return { start, end };
}

// Names of the rows that stand in a circle: such a circle is never moved by itself.
export function circleOf(table, wait) {
  const index = table.columns.indexOf(wait);
  const rows = new Map(table.rows.map(row => [rowTitle(row).toLowerCase(), row]));
  const state = new Map();
  const visit = (name, trail) => {
    if (state.get(name) === "open") {
      return [...trail.slice(trail.indexOf(name)), name];
    }
    if (state.has(name) || !rows.has(name) || trail.length > MOST_MOVES) {
      return null;
    }
    state.set(name, "open");
    for (const next of relationNames(rows.get(name).cells[index])) {
      const circle = visit(next.toLowerCase(), [...trail, name]);
      if (circle) {
        return circle;
      }
    }
    state.set(name, "done");
    return null;
  };
  for (const name of rows.keys()) {
    const circle = visit(name, []);
    if (circle) {
      return circle.map(entry => rowTitle(rows.get(entry)));
    }
  }
  return null;
}

// Rows whose dates a person changed push the rows that wait for them. before: the table as it was.
export function shiftDependents(raw, before) {
  const table = parseTable(raw);
  const plan = dependsOf(table);
  if (!plan?.date || (plan.shift === "off" && !plan.hasNoWeekends) || circleOf(table, plan.wait)) {
    return raw;
  }
  const oldPlan = { date: columnOf(before, plan.date.name), end: columnOf(before, plan.end?.name) };
  const oldRows = new Map(before.rows.map(row => [rowTitle(row).toLowerCase(), row]));
  const periods = new Map(table.rows.map(row => [row, periodOfRow(table, row, plan)]));
  const waiters = new Map();
  table.rows.forEach(row => relationNames(cellOf(table, row, plan.wait)).forEach(name => {
    const key = name.toLowerCase();
    waiters.set(key, [...(waiters.get(key) || []), row]);
  }));
  const moved = new Set();
  const queue = [];
  for (const row of table.rows) {
    const old = oldRows.get(rowTitle(row).toLowerCase());
    const was = old && oldPlan.date ? periodOfRow(before, old, oldPlan) : null;
    let period = periods.get(row);
    if (!period || !rowTitle(row) || (was && was.start === period.start && was.end === period.end)) {
      continue;
    }
    if (plan.hasNoWeekends && (isWeekend(period.start) || isWeekend(period.end))) {
      period = withoutWeekends(period, was ? workDays(was) : undefined);
      periods.set(row, period);
      moved.add(row);
    }
    if (old) {
      queue.push({ row, delta: was ? period.end - was.end : 0 });
    }
  }
  for (let count = 0; plan.shift !== "off" && queue.length && count < MOST_MOVES; count++) {
    const { row, delta } = queue.shift();
    for (const waiter of waiters.get(rowTitle(row).toLowerCase()) || []) {
      const period = periods.get(waiter);
      const last = periods.get(row).end;
      const shift = !period ? 0 : plan.shift === "gap" ? delta : Math.max(0, last + 1 - period.start);
      if (shift) {
        const next = { start: period.start + shift, end: period.end + shift };
        const placed = plan.hasNoWeekends ? withoutWeekends(next, workDays(period)) : next;
        periods.set(waiter, placed);
        moved.add(waiter);
        queue.push({ row: waiter, delta: placed.end - period.end });
      }
    }
  }
  return [...moved].reduce((text, row) => setRow(text, row.row, cellsForPeriod(table, row, plan, periods.get(row))), raw);
}

// ---------------- sub-items ----------------
export const parentColumn = table => columnOf(table, extraOf(table, "subitems")?.name || "");

// The rows and everything under them, in the order of the table.
export function withChildren(table, rows) {
  const parent = parentColumn(table);
  if (!parent) {
    return rows;
  }
  const chosen = new Set(rows);
  for (let isGrown = true; isGrown;) {
    isGrown = false;
    const names = new Set([...chosen].map(row => rowTitle(row).toLowerCase()).filter(Boolean));
    for (const row of table.rows.filter(entry => !chosen.has(entry))) {
      if (relationNames(cellOf(table, row, parent)).some(name => names.has(name.toLowerCase()))) {
        chosen.add(row);
        isGrown = true;
      }
    }
  }
  return table.rows.filter(row => chosen.has(row));
}

// New rows for a copy: values of each row, the children lead to the copy of their parent.
export function copyValues(table, rows) {
  const parent = parentColumn(table);
  const copied = withChildren(table, rows);
  const names = new Set(copied.map(row => rowTitle(row).toLowerCase()));
  const closed = ["formula", "rollup", "button", "created", "edited", "creator", "editor", "id"];
  return copied.map(row => Object.fromEntries(table.columns.map((column, index) => [column, row.cells[index]])
    .filter(([column]) => !closed.includes(column.type)).map(([column, cell], index) => [column.name, !index ? `${rowTitle(row)} (копия)`
      : column === parent ? relationNames(cell).map(name => (names.has(name.toLowerCase()) ? `${name} (копия)` : name)) : cell])));
}

export const childrenOf = (table, row) => {
  const parent = parentColumn(table);
  return parent ? table.rows.filter(entry => entry !== row && relationNames(cellOf(table, entry, parent)).some(name => same(name,
    rowTitle(row)))) : [];
};

// ---------------- tables of tasks ----------------
// { status, person, date } columns when the table is a table of tasks.
export function tasksOf(table) {
  const extra = extraOf(table, "tasks");
  if (!extra) {
    return null;
  }
  const [status, person, date] = extra.name.split(",").map(name => columnOf(table, name));
  return status && person ? { status, person, date } : null;
}

// What a table of tasks would take: the first fitting columns, those with a telling name before the others.
export function guessTasks(table) {
  const pick = (types, words) => {
    const fitting = table.columns.filter(column => types.includes(column.type) && !column.isDeleted);
    return fitting.find(column => words.test(column.name)) || fitting[0] || null;
  };
  return { status: pick(["status", "checkbox"], /статус|состоян|готов/i), person: pick(["person"], /кто|ответств|исполн/i),
    date: pick(["date"], /срок|дедлайн|конец|до /i) };
}

export function isDone(table, row, status) {
  const cell = cellOf(table, row, status);
  return status.type === "checkbox" ? /^\[x\]$/i.test(cell) : !!cell && (status.groups?.[status.groups.length - 1] || []).includes(cell)
    && status.groups.length > 1;
}

export const writeTasks = (raw, columns) => setExtra(raw, "tasks", "", columns
  ? { kind: "tasks", name: columns.map(column => (column ? column.name : "-")).join(", "), text: "" } : null);

// ---------------- sprints ----------------
export function sprintsOf(table) {
  const extra = extraOf(table, "sprints");
  const column = extra && columnOf(table, extra.name);
  if (!column) {
    return null;
  }
  const words = readWords(extra.text);
  const weeks = Math.min(LONGEST_SPRINT_WEEKS, Math.max(1, Math.round(Number(words.weeks)) || 2));
  return { column, tableName: String(words.table || readRelation(column.detail).name), weeks,
    from: Math.max(0, WEEKDAYS.indexOf(words.from)), isAuto: !!words.auto };
}

export const tablesOfText = text => parseBlocks(text).filter(block => block.kind === "database")
  .map(block => ({ block, table: parseTable(block.raw) }));

function putTable(text, name, change) {
  const found = tablesOfText(text).find(({ table }) => same(table.name, name));
  if (!found) {
    throw new Error(`Нет таблицы «${name}»`);
  }
  const lines = splitLines(text);
  lines.splice(found.block.line - 1, found.block.end - found.block.line + 1, change(found.block.raw, found.table));
  return lines.join("");
}

const getTable = (text, name) => tablesOfText(text).find(({ table }) => same(table.name, name))?.table || null;
const SPRINT_COLUMNS = { date: "Даты", state: "Состояние" };
const STATE_COLUMN = "Состояние спринта";
const SPRINT_VIEWS = ["Доска спринта", "Планирование", "Запас"];

const sprintNumber = row => Number(rowTitle(row).match(/(\d+)$/)?.[1]) || 0;
const sprintName = (table, more = 1) => `Спринт ${table.rows.reduce((most, row) => Math.max(most, sprintNumber(row)), 0) + more}`;
const periodText = (start, weeks) => `${dayText(start)} → ${dayText(start + weeks * 7 - 1)}`;

// Turns sprints on for a table: a table of sprints beside it, a relation, a board of the sprint, a plan and the store of work.
export function startSprints(text, name, { weeks = 2, from = "Пн", isAuto = false, today }) {
  const tasks = getTable(text, name);
  if (!tasks) {
    throw new Error(`Нет таблицы «${name}»`);
  }
  const { status } = tasksOf(tasks) || guessTasks(tasks);
  if (!status) {
    throw new Error("Спринтам нужна колонка «Статус»: по ней видно, что закончено");
  }
  if (!(weeks >= 1 && weeks <= LONGEST_SPRINT_WEEKS) || !Number.isInteger(weeks)) {
    throw new Error(`Спринт длится от одной до ${LONGEST_SPRINT_WEEKS} недель`);
  }
  const known = columnOf(tasks, extraOf(tasks, "sprints")?.name || "Спринт");
  const tableName = known?.type === "relation" ? readRelation(known.detail).name
    : `Спринты${tasks.name && !same(tasks.name, "Задачи") ? ` (${tasks.name})` : ""}`;
  let next = text;
  if (!getTable(next, tableName)) {
    const day = dayNumber(today);
    const start = day - (weekdayOf(day) - WEEKDAYS.indexOf(from) + 7) % 7;
    const lines = [`\`\`\`table ${tableName}`, `column ${SPRINT_COLUMNS.date}: date`,
      `column ${SPRINT_COLUMNS.state}: status = ${SPRINT_STATES.next} / ${SPRINT_STATES.now} / ${SPRINT_STATES.done}`,
      `view Шкала: timeline; date ${SPRINT_COLUMNS.date}`, "view Список: table",
      `| Название | ${SPRINT_COLUMNS.date} | ${SPRINT_COLUMNS.state} |`,
      `| Спринт 1 | ${periodText(start, weeks)} | ${SPRINT_STATES.now} |`,
      `| Спринт 2 | ${periodText(start + weeks * 7, weeks)} | ${SPRINT_STATES.next} |`, "```", ""];
    next = putTable(next, name, raw => `${raw.replace(/\n?$/, "\n")}\n${lines.join("\n")}`);
  }
  return putTable(next, name, (raw, table) => {
    const relation = known?.type === "relation" ? known.name : "Спринт";
    let result = known?.type === "relation" ? raw : addColumn(raw, { name: relation, type: "relation", detail: `${tableName}; one`,
      options: [] });
    if (!columnOf(table, STATE_COLUMN)) {
      result = addColumn(result, { name: STATE_COLUMN, type: "rollup", detail: `${relation}; ${SPRINT_COLUMNS.state}; show`, options: [] });
    }
    const empty = { group: "", date: "", cover: "", sorts: [], filters: [], paints: [], rows: [], where: "" };
    const filter = (column, sign, value) => ({ column, sign, value });
    result = setView(result, SPRINT_VIEWS[0], { ...empty, name: SPRINT_VIEWS[0], kind: status.type === "status" ? "board" : "table",
      group: status.type === "status" ? status.name : "", filters: [filter(STATE_COLUMN, "=", SPRINT_STATES.now)] });
    result = setView(result, SPRINT_VIEWS[1], { ...empty, name: SPRINT_VIEWS[1], kind: "table", group: relation,
      filters: [filter(STATE_COLUMN, "!=", SPRINT_STATES.done)] });
    result = setView(result, SPRINT_VIEWS[2], { ...empty, name: SPRINT_VIEWS[2], kind: "table", filters: [filter(relation, "=", "")] });
    return setExtra(result, "sprints", relation, { kind: "sprints", name: relation, text: writeWords({ table: tableName, weeks, from,
      auto: isAuto }) });
  });
}

// Tasks and sprints stay where they are: only the line and the three views go.
export const stopSprints = (text, name) => putTable(text, name, (raw,
  table) => SPRINT_VIEWS.filter(view => table.views.some(entry => entry.name === view))
  .reduce((result, view) => setView(result, view, null), setExtra(raw, "sprints", extraOf(table, "sprints")?.name || "", null)));

function sprintTable(text, name) {
  const tasks = getTable(text, name);
  const plan = tasks && sprintsOf(tasks);
  const table = plan && getTable(text, plan.tableName);
  const date = table?.columns.find(column => column.type === "date");
  const state = table?.columns.find(column => column.type === "status");
  if (!date || !state) {
    throw new Error(plan ? `Нет таблицы спринтов «${plan.tableName}» на этой странице` : "Спринты не включены");
  }
  return { tasks, plan, table, date, state };
}

export function currentSprint(text, name) {
  const { table, date, state } = sprintTable(text, name);
  const row = table.rows.find(entry => state.groups[1]?.includes(cellOf(table, entry, state)));
  return row ? { title: rowTitle(row), row: row.row, ...periodOfRow(table, row, { date }) } : null;
}

// move: "next" | "store" | "stay" - where unfinished tasks go.
export function finishSprint(text, name, { move = "next", today }) {
  const { tasks, plan, table, date, state } = sprintTable(text, name);
  const now = currentSprint(text, name);
  if (!now) {
    throw new Error("Сейчас нет идущего спринта");
  }
  const day = dayNumber(today);
  const [ahead, , done] = state.groups.map(group => group[0]);
  const waiting = table.rows.filter(row => state.groups[0].includes(cellOf(table, row, state)) && periodOfRow(table, row, { date }))
    .sort((first, second) => periodOfRow(table, first, { date }).start - periodOfRow(table, second, { date }).start);
  const last = Math.min(now.end, Math.max(now.start, day));
  let start = last + 1;
  let result = putTable(text, plan.tableName, raw => {
    let next = setRow(raw, now.row, { [state.name]: done, [date.name]: `${dayText(now.start)} → ${dayText(last)}` });
    waiting.forEach((row, index) => {
      next = setRow(next, row.row, { [date.name]: periodText(start, plan.weeks), ...(index ? {} : { [state.name]: state.groups[1][0] }) });
      start += plan.weeks * 7;
    });
    for (let index = waiting.length; index < 2; index++) {
      next = addRow(next, { [table.columns[0].name]: sprintName(parseTable(next)), [date.name]: periodText(start, plan.weeks),
        [state.name]: index ? ahead : state.groups[1][0] });
      start += plan.weeks * 7;
    }
    return next;
  });
  const following = currentSprint(result, name).title;
  const { status } = tasksOf(tasks) || guessTasks(tasks);
  const left = tasks.rows.filter(row => relationNames(cellOf(tasks, row, plan.column)).some(entry => same(entry, now.title))
    && !isDone(tasks, row, status));
  if (left.length && move !== "stay") {
    result = putTable(result, name, raw => setRows(raw, left.map(row => row.row), { [plan.column.name]: move === "next" ? [following]
      : [] }));
  }
  return { text: result, finished: now.title, started: following, moved: move === "stay" ? 0 : left.length };
}

