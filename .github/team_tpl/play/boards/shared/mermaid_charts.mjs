// Mermaid schemes that are not things joined by lines: sequences, mind maps, plans, charts, boards of cards, journeys, timelines, squares
// of
// four, git, Sankey, packets. Each gives a plan: parts and lines with places counted from 0, 0 and, for every word, the row it came from.
import { cellsOf, linesOf, textOf } from "./cells.mjs";
import { cleanWords, GRAPH_LIMITS } from "./graph_model.mjs";
import { LINE_HEIGHT, measureText, wrapText } from "./text.mjs";
import { chartNumbers } from "./widget_table.mjs";
import { columnsOf, kanbanFromColumns } from "./widget_kanban.mjs";
import { mindFromOutline, treeOf } from "./widget_mind.mjs";
import { barsOf, dayNumber, dayText, timelineFromLines } from "./widget_timeline.mjs";

const bare = line => line.replace(/%%.*$/, "").trim();
const COLORS = ["blue", "green", "yellow", "violet", "teal", "orange", "pink", "red"];

class Plan {
  constructor(kind) {
    this.kind = kind;
    this.title = "";
    this.parts = [];
    this.lines = [];
    this.places = new Map();
    this.problems = [];
    this.width = 0;
    this.height = 0;
  }

  // words: what stands in the text for this part, so an edit on the board finds it there again.
  part(node, type, fields, line = null, words = fields.text) {
    if (this.parts.length >= GRAPH_LIMITS.nodes) {
      throw new Error(`В схеме больше ${GRAPH_LIMITS.nodes} частей: разделите её`);
    }
    this.parts.push({ node, type, fields });
    if (line !== null) {
      this.places.set(node, { line, words });
    }
    this.width = Math.max(this.width, fields.x + fields.width);
    this.height = Math.max(this.height, fields.y + fields.height);
  }

  line(node, fields, line = null, words = fields.text) {
    this.lines.push({ node, type: "connector", fields });
    if (line !== null) {
      this.places.set(node, { line, words });
    }
  }

  problem(line, text) {
    if (this.problems.length < 50) {
      this.problems.push({ line, text });
    }
  }
}

const unknown = row => `Непонятно: «${row.slice(0, 60)}»`;
const rowsOf = text => String(text).split(/\r?\n/).map(bare);

// ---------------------------------------------------------------- sequence

const COLUMN_GAP = 90;
const HEAD = 60;
const STEP = 60;
const MESSAGE = /^(.+?)\s*(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)\s*([+-]?)\s*([^:]+?)\s*(?::\s*(.*))?$/;

export function planSequence(text) {
  const plan = new Plan("sequence");
  const people = new Map();
  const steps = [];
  const boxes = [];
  const active = new Map();
  const known = (key, line, label, isActor = false) => {
    if (!people.has(key)) {
      people.set(key, { key, label: label ?? key, line, isActor, words: label ?? key });
    } else if (label !== undefined) {
      Object.assign(people.get(key), { label, line, isActor, words: label });
    }
    return key;
  };
  const turnOn = (key, index) => active.set(key, [...(active.get(key) || []), index]);
  const bars = [];
  const turnOff = (key, index) => {
    const started = (active.get(key) || []).pop();
    if (started !== undefined) {
      bars.push({ key, from: started, to: index, depth: active.get(key).length });
    }
  };
  let isNumbered = false;
  let count = 0;
  rowsOf(text).forEach((row, line) => {
    if (!row || /^sequenceDiagram$/i.test(row) || /^(?:link|links|properties|rect|box|create|destroy)\b/i.test(row)
        && !/^create\s+participant/i.test(row)) {
      if (/^(?:rect|box)\b/i.test(row)) {
        boxes.push({ isSilent: true });
      }
      return;
    }
    const person = row.match(/^(?:create\s+)?(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/i);
    const note = row.match(/^note\s+(?:over|left of|right of)\s+([^:]+):\s*(.*)$/i);
    const block = row.match(/^(loop|alt|opt|par|critical|break)\b\s*(.*)$/i);
    const middle = row.match(/^(else|and|option)\b\s*(.*)$/i);
    const turned = row.match(/^(activate|deactivate)\s+(\S+)$/i);
    const message = row.match(MESSAGE);
    if (person) {
      known(person[2].trim(), line, cleanWords(person[3] ?? person[2]), /^actor$/i.test(person[1]));
    } else if (/^title\b/i.test(row)) {
      plan.title = row.replace(/^title:?\s+/i, "");
    } else if (/^autonumber\b/i.test(row)) {
      isNumbered = true;
    } else if (note) {
      steps.push({ line, note: cleanWords(note[2]), at: note[1].split(",").map(name => known(name.trim(), line)) });
    } else if (block) {
      steps.push({ line, block: block[1].toLowerCase(), words: block[2] });
      boxes.push({ from: steps.length - 1, depth: boxes.length, parts: [] });
    } else if (middle && boxes.length) {
      steps.push({ line, middle: middle[1].toLowerCase(), words: middle[2] });
      boxes[boxes.length - 1].parts?.push(steps.length - 1);
    } else if (/^end$/i.test(row)) {
      const closed = boxes.pop();
      if (closed && !closed.isSilent) {
        steps[closed.from].until = steps.length;
        steps[closed.from].parts = closed.parts;
        steps[closed.from].depth = boxes.filter(entry => !entry.isSilent).length;
      } else if (!closed) {
        plan.problem(line, "Лишний «end»");
      }
    } else if (turned) {
      (turned[1].toLowerCase() === "activate" ? turnOn : turnOff)(known(turned[2], line), Math.max(0, steps.length - 1));
    } else if (message) {
      const [, from, arrow, sign, to, words = ""] = message;
      count += 1;
      steps.push({ line, from: known(from.trim(), line), to: known(to.trim(), line), isDashed: arrow.startsWith("--") || arrow === "<<-->>",
        end: arrow.endsWith("x") ? "bar" : arrow.endsWith(")") ? "triangle_open" : arrow.endsWith(">>") ? "triangle" : "arrow",
        isBoth: arrow.startsWith("<<"), words: cleanWords(words), number: isNumbered ? count : 0 });
      if (sign === "+") {
        turnOn(to.trim(), steps.length - 1);
      } else if (sign === "-") {
        turnOff(from.trim(), steps.length - 1);
      }
    } else {
      plan.problem(line, unknown(row));
    }
  });
  if (!people.size) {
    throw new Error("В последовательности нет участников. Пример строки: «Игрок->>Сервер: войти»");
  }
  if (boxes.some(entry => !entry.isSilent)) {
    plan.problem(steps[boxes.find(entry => !entry.isSilent).from].line, "Блок не закрыт: нужен «end»");
  }
  const names = [...people.values()];
  const wide = Math.max(150, ...names.map(({ label }) => Math.min(240, measureText(label, 18) + 40)));
  const words = Math.max(0, ...steps.map(step => Math.min(260, measureText(step.from ? step.words : "", 15) + 40)));
  const stride = Math.max(wide + COLUMN_GAP, words + 40);
  const isSelf = steps.some(step => step.from && step.from === step.to && step.from === names[names.length - 1].key);
  const total = stride * (names.length - 1) + wide + (isSelf ? 90 : 0);
  const height = HEAD + STEP * (steps.length + 1);
  const middleOf = key => wide / 2 + names.findIndex(person => person.key === key) * stride;
  const lineAt = index => HEAD + STEP * (index + 1);
  for (const [index, step] of steps.entries()) {
    if (step.block) {
      const inset = (step.depth || 0) * 12;
      const until = step.until ?? steps.length;
      plan.part(`b:${index}`, "shape", { shape: "uml_fragment", color: "white", text: `${step.block} ${step.words}`.trim(), textSize: 14,
        x: -20 + inset,
        y: lineAt(index) - 26, width: total + 40 - inset * 2, height: lineAt(until) - lineAt(index) + 22 }, step.line, step.words);
      (step.parts || []).forEach(at => {
        plan.line(`d:${at}`, { fromEnd: "none", toEnd: "none", stroke: "dash", color: "gray", lineWidth: 1, style: "straight", fromX: -20
          + inset,
          fromY: lineAt(at) - 22, toX: total + 20 - inset, toY: lineAt(at) - 22 });
        plan.part(`w:${at}`, "text", { text: `[${steps[at].words || steps[at].middle}]`, textSize: 14, color: "gray", x: inset,
          y: lineAt(at) - 16, width: 260, height: 22 }, steps[at].line, steps[at].words);
      });
    }
  }
  names.forEach(({ key, label, isActor, line, words: said }) => {
    const x = Math.round(middleOf(key) - wide / 2);
    plan.part(`p:${key}`, "shape", isActor
      ? { shape: "actor", color: "blue", text: label, x: Math.round(middleOf(key) - 18), y: -14, width: 36, height: 50 }
      : { shape: "rounded", color: "blue", text: label, x, y: 0, width: wide, height: HEAD }, line, said);
    plan.line(`l:${key}`, { style: "straight", fromEnd: "none", toEnd: "none", stroke: "dash", color: "gray", lineWidth: 2,
      fromX: Math.round(middleOf(key)), fromY: HEAD, toX: Math.round(middleOf(key)), toY: height });
  });
  bars.forEach(({ key, from, to, depth }, index) => plan.part(`a:${index}`, "shape", { shape: "uml_activation", color: "gray", text: "",
    x: Math.round(middleOf(key) - 6 + depth * 6), y: lineAt(from), width: 12, height: Math.max(16, lineAt(to) - lineAt(from)) }));
  steps.forEach((step, index) => {
    const line = lineAt(index);
    if (step.note !== undefined) {
      const spots = step.at.map(middleOf);
      const [left, right] = [Math.min(...spots) - wide / 2, Math.max(...spots) + wide / 2];
      plan.part(`n:${index}`, "shape", { shape: "note", color: "yellow", text: step.note, textSize: 14, x: Math.round(left), y: line - 22,
        width: Math.round(right - left), height: 44 }, step.line);
    } else if (step.from) {
      const isOwn = step.from === step.to;
      const [from, to] = [Math.round(middleOf(step.from)), Math.round(middleOf(step.to))];
      plan.line(`m:${index}`, { fromEnd: step.isBoth ? "triangle" : "none", toEnd: step.end, stroke: step.isDashed ? "dash" : null,
        text: `${step.number ? `${step.number}. ` : ""}${step.words}`, fromX: from, fromY: line,
        ...(isOwn ? { style: "elbow", toX: from, toY: line + 24, bends: [from + 50, line, from + 50, line + 24] }
          : { style: "straight", toX: to, toY: line, bends: null }) }, step.line, step.words);
    }
  });
  plan.width = Math.max(plan.width, total + 20);
  plan.height = height;
  return plan;
}

// ---------------------------------------------------------------- one widget: mind map, plan by days, chart, board of cards

const nakedWords = text => cleanWords(text.trim()
  .replace(/^[\p{L}\d_-]*(?:\(\((.+)\)\)|\[(.+)\]|\{\{(.+)\}\}|\)\)(.+)\(\(|\)(.+)\(|\((.+)\))$/u,
  (whole, ...found) => found.slice(0, 6).find(Boolean) || whole));

function whole(kind, type, fields, size, problems = [], title = "") {
  const plan = new Plan(kind);
  plan.title = title;
  plan.problems = problems;
  plan.isWidget = true;
  plan.part("w", type, { x: 0, y: 0, ...size, ...fields });
  return plan;
}

export function planMind(text) {
  const lines = String(text).split(/\r?\n/).filter(line => line.trim() && !/^\s*(?:%%|:::|::icon|mindmap\s*$)/.test(line));
  if (!lines.length) {
    throw new Error("В карте мыслей нет ни одной строки");
  }
  const outline = lines.map(line => `${line.match(/^\s*/)[0]}${nakedWords(line).replace(/\n/g, " ")}`).join("\n");
  return whole("mindmap", "mindmap", { direction: "right", ...mindFromOutline(outline) }, { width: 200, height: 60 });
}

const quoted = text => `"${String(text || " ").replace(/"/g, "'").replace(/\n/g, "<br/>")}"`;

export function writeMind(object) {
  const write = node => [`${"  ".repeat(node.depth + 1)}${node.depth ? `[${quoted(node.text)}]` : `root((${quoted(node.text)}))`}`,
    ...node.children.flatMap(write)];
  return ["mindmap", ...write(treeOf(object))].join("\n");
}

export function planPie(text) {
  const problems = [];
  let title = "";
  const rows = [];
  rowsOf(text).forEach((row, line) => {
    const head = row.match(/^pie(?:\s+showData)?(?:\s+title\s+(.+))?$/i);
    const slice = row.match(/^"([^"]*)"\s*:\s*(-?[\d.]+)$/);
    if (head || /^title\s/i.test(row)) {
      title = head?.[1] || (head ? title : row.replace(/^title\s+/i, ""));
    } else if (slice) {
      rows.push([slice[1], Number(slice[2])]);
    } else if (row && !/^showData$/.test(row)) {
      problems.push({ line, text: `${unknown(row)}. Пример: «"Бой" : 40»` });
    }
  });
  if (!rows.length) {
    throw new Error("В круге нет ни одной доли. Пример строки: «\"Бой\" : 40»");
  }
  return whole("pie", "chart", { chart: "pie", text: title, ...chartNumbers([["Часть", "Сколько"], ...rows]) }, { width: 520, height: 360 },
    problems, title);
}

const tableIn = object => {
  const [rows, columns] = [linesOf(object, "rows"), linesOf(object, "columns")];
  return rows.map(row => columns.map(column => cellsOf(object).get(row)?.[column] ?? ""));
};

export const writePie = object => [`pie${object.text ? ` title ${object.text}` : ""}`,
  ...tableIn(object).slice(1).filter(([name]) => name !== "")
    .map(([name, value]) => `  ${quoted(name)} : ${Number(value) || 0}`)].join("\n");

export function planCross(text) {
  const problems = [];
  let [title, names, kind] = ["", [], "bar"];
  const series = [];
  const list = given => [...given.matchAll(/\s*("[^"]*"|[^,]+)\s*(?:,|$)/g)].map(([, value]) => value.trim().replace(/^"|"$/g, ""));
  rowsOf(text).forEach((row, line) => {
    const axis = row.match(/^x-axis\s+(?:"[^"]*"\s+)?\[(.*)\]$/);
    const numbers = row.match(/^(bar|line)\s+(?:"([^"]*)"\s+)?\[(.*)\]$/);
    if (/^title\s/.test(row)) {
      title = row.replace(/^title\s+/, "").replace(/^"|"$/g, "");
    } else if (axis) {
      names = list(axis[1]);
    } else if (numbers) {
      kind = series.length ? kind : numbers[1];
      series.push({ title: numbers[2] || `Ряд ${series.length + 1}`, values: list(numbers[3]).map(Number) });
    } else if (row && !/^(?:xychart(?:-beta)?(?:\s+horizontal)?|y-axis\b.*|x-axis\b.*)$/.test(row)) {
      problems.push({ line, text: unknown(row) });
    }
  });
  if (!series.length) {
    throw new Error("В графике нет чисел. Пример строки: «bar [5, 7, 9]»");
  }
  const count = Math.max(...series.map(entry => entry.values.length));
  const rows = Array.from({ length: count }, (_, index) => [names[index] ?? String(index + 1), ...series.map(entry => entry.values[index]
    ?? "")]);
  return whole("xychart", "chart", { chart: kind, text: title, ...chartNumbers([["", ...series.map(entry => entry.title)], ...rows]) },
    { width: 640, height: 380 }, problems, title);
}

export function writeCross(object) {
  const [head = [], ...rows] = tableIn(object);
  const kind = ["line", "area"].includes(object.chart) ? "line" : "bar";
  return ["xychart-beta", ...(object.text ? [`  title ${quoted(object.text)}`] : []),
    `  x-axis [${rows.map(row => quoted(row[0])).join(", ")}]`,
    ...head.slice(1).map((title, index) => `  ${kind} ${quoted(title)} [${
    rows.map(row => Number(row[index + 1]) || 0).join(", ")}]`)].join("\n");
}

const LENGTH_DAYS = { d: 1, w: 7, M: 30, y: 365, h: 0, m: 0 };

export function planGantt(text) {
  const problems = [];
  let title = "";
  const rows = [];
  const byKey = new Map();
  let last = dayNumber("2026-01-05");
  rowsOf(text).forEach((row, line) => {
    const section = row.match(/^section\s+(.+)$/);
    const task = row.match(/^([^:]+):\s*(.+)$/);
    if (/^title\s/.test(row)) {
      title = row.replace(/^title\s+/, "");
    } else if (section) {
      rows.push(section[1]);
    } else if (!row || /^(?:gantt|dateFormat|axisFormat|tickInterval|excludes|includes|todayMarker|weekday|displayMode)\b/.test(row)) {
      return;
    } else if (!task) {
      problems.push({ line, text: `${unknown(row)}. Пример: «Экран :a1, 2026-01-05, 5d»` });
    } else {
      const given = task[2].split(",").map(part => part.trim()).filter(part => !/^(?:done|active|crit|milestone|vert)$/.test(part));
      const until = given.length > 1 || /^\d+[a-zA-Z]$/.test(given[0]) ? given.pop() : "";
      const isStart = value => /^\d{4}-\d{2}-\d{2}/.test(value) || /^after\s/.test(value);
      const from = given.length && isStart(given[given.length - 1]) ? given.pop() : isStart(until) && !given.length ? until : "";
      const [key = task[1].trim()] = given;
      const waits = from.startsWith("after") ? from.split(/\s+/).slice(1).map(name => byKey.get(name)).filter(Boolean) : [];
      const start = waits.length ? Math.max(...waits.map(entry => entry.end)) + 1 : from ? dayNumber(from.slice(0, 10)) : last;
      const size = until.match(/^([\d.]+)\s*([a-zA-Z])/);
      const end = size ? start + Math.max(0, Math.round(Number(size[1]) * (LENGTH_DAYS[size[2]] ?? 1)) - 1)
        : /^\d{4}-/.test(until) && until !== from ? Math.max(start, dayNumber(until.slice(0, 10)) - 1) : start;
      if (![start, end].every(Number.isFinite)) {
        problems.push({ line, text: `Непонятная дата: «${task[2].slice(0, 60)}»` });
        return;
      }
      byKey.set(key, { end, words: task[1].trim() });
      last = end + 1;
      rows.push(`  ${dayText(start)}..${dayText(end)} ${task[1].trim().replace(/[[\]]/g, "")}`
        + `${waits.map(entry => ` [after: ${entry.words}]`).join("")}`);
    }
  });
  const { set } = timelineFromLines(rows.join("\n"));
  if (!byKey.size) {
    throw new Error("В плане нет дел. Пример строки: «Экран :a1, 2026-01-05, 5d»");
  }
  return whole("gantt", "timeline", set, { width: 900, height: 200 }, problems, title);
}

export function writeGantt(object, title = "") {
  const bars = barsOf(object);
  const names = new Map(bars.map((bar, index) => [bar.key, `t${index + 1}`]));
  return ["gantt", ...(title ? [`  title ${title}`] : []), "  dateFormat YYYY-MM-DD", ...linesOf(object, "rows").flatMap(row => [
    `  section ${textOf(object, row) || "План"}`, ...bars.filter(bar => bar.row === row).map(bar => {
      const waits = bar.after.filter(key => names.has(key)).map(key => names.get(key));
      const isRight = waits.length && Math.max(...bar.after.map(key => bars.find(other => other.key === key)?.end ?? -Infinity))
        + 1 === bar.start;
      return `  ${String(bar.text).replace(/[:\n]/g, " ")} :${names.get(bar.key)}, `
          + `${isRight ? `after ${waits.join(" ")}` : dayText(bar.start)}, ${
        bar.end - bar.start + 1}d`;
    })])].join("\n");
}

export function planKanban(text) {
  const columns = [];
  let base = null;
  String(text).split(/\r?\n/).filter(line => line.trim() && !/^\s*(?:%%|kanban\s*$)/.test(line)).forEach(line => {
    const depth = line.match(/^\s*/)[0].length;
    const words = nakedWords(line.replace(/@\{.*$/, ""));
    base = base ?? depth;
    if (depth <= base || !columns.length) {
      columns.push({ title: words, cards: [] });
    } else {
      columns[columns.length - 1].cards.push(words);
    }
  });
  if (!columns.length) {
    throw new Error("В канбане нет ни одной колонки");
  }
  return whole("kanban", "kanban", kanbanFromColumns(columns), { width: 780, height: 260 });
}

export const writeKanban = object => ["kanban", ...columnsOf(object).flatMap(({ title, cards }, index) =>
  [`  c${index + 1}[${quoted(title)}]`,
  ...cards.map(card => `    [${quoted(card.text)}]`)])].join("\n");

// ---------------------------------------------------------------- journey, timeline, squares of four

export function planJourney(text) {
  const plan = new Plan("journey");
  let left = 0;
  let section = null;
  const people = [];
  const close = () => {
    if (section && left > section.x) {
      plan.part(`s:${section.line}`, "shape", { shape: "rectangle", color: section.color, text: section.text, bold: true, textSize: 16,
        x: section.x,
        y: 0, width: left - section.x - 16, height: 44 }, section.line);
    }
  };
  rowsOf(text).forEach((row, line) => {
    const task = row.match(/^([^:]+):\s*(\d+)\s*(?::\s*(.*))?$/);
    if (/^title\s/.test(row)) {
      plan.title = row.replace(/^title\s+/, "");
    } else if (/^section\s/.test(row)) {
      close();
      section = { text: row.replace(/^section\s+/, ""), x: left, line, color: COLORS[plan.parts.filter(part => part.node[0] === "s")
        .length % COLORS.length] };
    } else if (task) {
      const score = Math.max(1, Math.min(5, Number(task[2])));
      const who = (task[3] || "").split(",").map(name => name.trim()).filter(Boolean);
      who.filter(name => !people.includes(name)).forEach(name => people.push(name));
      const words = task[1].trim();
      plan.part(`t:${line}`, "shape", { shape: "rounded", color: "white", text: words, textSize: 15, x: left, y: 60, width: 170,
        height: 76 }, line);
      const top = 170 + (5 - score) * 44;
      plan.part(`f:${line}`, "sticker", { emoji: ["😡", "🙁", "😐", "🙂", "😀"][score - 1], x: left + 65, y: top, width: 40, height: 40 });
      plan.part(`p:${line}`, "text", { text: who.join(", "), textSize: 13, align: "center", color: "gray", x: left, y: 400, width: 170,
        height: 34 });
      left += 186;
    } else if (row && !/^journey$/.test(row)) {
      plan.problem(line, `${unknown(row)}. Пример: «Зайти в игру: 5: Игрок»`);
    }
  });
  close();
  if (!plan.parts.length) {
    throw new Error("В пути нет ни одного шага. Пример строки: «Зайти в игру: 5: Игрок»");
  }
  return plan;
}

export function planTimeline(text) {
  const plan = new Plan("timeline");
  const periods = [];
  const sections = [];
  rowsOf(text).forEach((row, line) => {
    if (/^title\s/.test(row)) {
      plan.title = row.replace(/^title\s+/, "");
    } else if (/^section\s/.test(row)) {
      sections.push({ text: row.replace(/^section\s+/, ""), from: periods.length, line });
    } else if (row && !/^timeline$/.test(row)) {
      const [name, ...events] = row.split(/\s+:\s+|:\s+/);
      if (name) {
        periods.push({ name: cleanWords(name), line, events: [] });
      }
      periods[periods.length - 1]?.events.push(...events.map(words => ({ words: cleanWords(words), line })));
    }
  });
  if (!periods.length) {
    throw new Error("На ленте нет ни одного времени. Пример строки: «2026 : Первая игра»");
  }
  const top = sections.length ? 56 : 0;
  sections.forEach(({ text: words, from, line }, index) => {
    const until = sections[index + 1]?.from ?? periods.length;
    if (until > from) {
      plan.part(`s:${line}`, "shape", { shape: "rectangle", color: COLORS[index % COLORS.length], text: words, bold: true, textSize: 16,
        x: from * 216,
        y: 0, width: (until - from) * 216 - 16, height: 44 }, line);
    }
  });
  periods.forEach(({ name, line, events }, index) => {
    const own = sections.findLastIndex(section => section.from <= index);
    plan.part(`p:${line}`, "shape", { shape: "pill", color: COLORS[(own < 0 ? index : own) % COLORS.length], text: name, bold: true,
      x: index * 216, y: top,
      width: 200, height: 60 }, line);
    let below = top + 84;
    events.forEach(({ words, line: at }, place) => {
      const high = Math.max(54, Math.ceil(wrapText(words, 170, 15).lines.length * 15 * LINE_HEIGHT / 2) * 2 + 24);
      plan.part(`e:${line}:${place}`, "shape", { shape: "rounded", color: "white", text: words, textSize: 15, x: index * 216, y: below,
        width: 200,
        height: high }, at);
      below += high + 12;
    });
  });
  return plan;
}

export function planQuadrant(text) {
  const plan = new Plan("quadrant");
  const names = [{}, {}, {}, {}];
  const axes = {};
  const points = [];
  rowsOf(text).forEach((row, line) => {
    const axis = row.match(/^([xy])-axis\s+(.+?)(?:\s*-->\s*(.+))?$/);
    const corner = row.match(/^quadrant-([1-4])\s+(.+)$/);
    const point = row.match(/^(.+?)(?::::[\w-]+)?\s*:\s*\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]/);
    if (/^title\s/.test(row)) {
      plan.title = row.replace(/^title\s+/, "");
    } else if (axis) {
      axes[axis[1]] = { line, words: [cleanWords(axis[2]), cleanWords(axis[3] || "")] };
    } else if (corner) {
      names[Number(corner[1]) - 1] = { text: cleanWords(corner[2]), line };
    } else if (point) {
      points.push({ text: cleanWords(point[1]), x: Math.min(1, Number(point[2])), y: Math.min(1, Number(point[3])), line });
    } else if (row && !/^quadrantChart$/.test(row) && !/^classDef\b/.test(row)) {
      plan.problem(line, unknown(row));
    }
  });
  const side = 320;
  [[1, 0], [0, 0], [0, 1], [1, 1]].forEach(([across, down], index) => plan.part(`q:${index + 1}`, "shape", { shape: "rectangle",
    color: ["#d3f9d8", "#d0ebff", "#f1f3f5", "#fff3bf"][index], text: names[index].text || "", valign: "top", textSize: 16,
      x: 60 + across * side,
    y: down * side, width: side, height: side }, names[index].line ?? null));
  const axis = (name, place, fields) => axes[name]?.words[place] && plan.part(`${name}:${place}`, "text", { text: axes[name].words[place],
    textSize: 14,
    color: "gray", height: 24, ...fields }, axes[name].line);
  axis("x", 0, { x: 60, y: side * 2 + 8, width: side, align: "left" });
  axis("x", 1, { x: 60 + side, y: side * 2 + 8, width: side, align: "right" });
  axis("y", 0, { x: -90, y: side * 2 - 40, width: 140, align: "right" });
  axis("y", 1, { x: -90, y: 20, width: 140, align: "right" });
  points.forEach(({ line, ...point }) => plan.part(`o:${line}`, "shape", { shape: "uml_state_start", color: "violet", text: point.text,
    textSize: 14,
    x: Math.round(60 + point.x * side * 2 - 8), y: Math.round((1 - point.y) * side * 2 - 8), width: 16, height: 16 }, line));
  return plan;
}

// ---------------------------------------------------------------- git, Sankey, packets

export function planGit(text) {
  const plan = new Plan("git");
  const branches = new Map([["main", { index: 0, last: "" }]]);
  let now = "main";
  let count = 0;
  const commit = (line, words, look = {}, parents = []) => {
    const branch = branches.get(now);
    const node = `c:${line}`;
    const place = { x: 170 + count * 110, y: branch.index * 90 + 10 };
    plan.part(node, "shape", { shape: look.shape || "ellipse", color: COLORS[branch.index % COLORS.length], text: words, textSize: 13,
      ...place, width: 34,
      height: 34, valign: "bottom" }, line, words);
    [branch.last, ...parents].filter(Boolean).forEach((from, index) => plan.line(`l:${line}:${index}`, { from, to: node, fromEnd: "none",
      toEnd: "none",
      style: "curve", lineWidth: 5, strokeColor: null, color: COLORS[branch.index % COLORS.length] }));
    branch.last = node;
    count += 1;
  };
  rowsOf(text).forEach((row, line) => {
    const made = row.match(/^commit\b(.*)$/);
    const branch = row.match(/^branch\s+"?([^"\s]+)"?/);
    const moved = row.match(/^(?:checkout|switch)\s+"?([^"\s]+)"?/);
    const merged = row.match(/^merge\s+"?([^"\s]+)"?(.*)$/);
    const tag = (made || merged || [])[made ? 1 : 2]?.match(/tag:\s*"([^"]*)"/)?.[1];
    const id = (made || merged || [])[made ? 1 : 2]?.match(/(?:id|msg):\s*"([^"]*)"|^\s*"([^"]*)"/);
    if (made) {
      commit(line, [id?.[1] || id?.[2] || "", tag ? `[${tag}]` : ""].filter(Boolean).join(" "), { shape: /HIGHLIGHT/.test(made[1])
        ? "rectangle"
        : /REVERSE/.test(made[1]) ? "sum_junction" : "" });
    } else if (branch) {
      branches.set(branch[1], { index: branches.size, last: branches.get(now).last });
      [, now] = branch;
    } else if (moved || merged) {
      const name = (moved || merged)[1];
      if (!branches.has(name)) {
        plan.problem(line, `Нет ветки «${name}»`);
      } else if (moved) {
        now = name;
      } else {
        commit(line, [id?.[1] || id?.[2] || "", tag ? `[${tag}]` : ""].filter(Boolean).join(" "), { shape: "dfd_many" },
          [branches.get(name).last]);
      }
    } else if (row && !/^gitGraph\b/.test(row) && !/^cherry-pick\b/.test(row)) {
      plan.problem(line, unknown(row));
    }
  });
  for (const [name, { index }] of branches) {
    plan.part(`b:${name}`, "shape", { shape: "pill", color: COLORS[index % COLORS.length], text: name, textSize: 14, x: 0, y: index * 90
      + 8, width: 140,
      height: 38 });
  }
  return plan;
}

export function planSankey(text) {
  const plan = new Plan("sankey");
  const flows = [];
  rowsOf(text).forEach((row, line) => {
    const flow = row.match(/^("(?:[^"]|"")*"|[^,]+),("(?:[^"]|"")*"|[^,]+),\s*([\d.]+)$/);
    if (flow) {
      flows.push({ from: cleanWords(flow[1]), to: cleanWords(flow[2]), value: Number(flow[3]), line });
    } else if (row && !/^sankey(?:-beta)?$/.test(row)) {
      plan.problem(line, `${unknown(row)}. Пример: «Игроки,Покупатели,5»`);
    }
  });
  if (!flows.length) {
    throw new Error("В потоках нет ни одной строки. Пример: «Игроки,Покупатели,5»");
  }
  const names = [...new Set(flows.flatMap(flow => [flow.from, flow.to]))];
  const column = new Map(names.map(name => [name, 0]));
  for (let round = 0; round < names.length; round++) {
    let isMoved = false;
    for (const { from, to } of flows) {
      if (column.get(to) < column.get(from) + 1 && column.get(from) + 1 < names.length) {
        column.set(to, column.get(from) + 1);
        isMoved = true;
      }
    }
    if (!isMoved) {
      break;
    }
  }
  const volume = name => Math.max(flows.filter(flow => flow.from === name).reduce((sum, flow) => sum + flow.value, 0),
    flows.filter(flow => flow.to === name).reduce((sum, flow) => sum + flow.value, 0));
  const most = Math.max(...names.map(volume));
  const heights = new Map(names.map(name => [name, Math.max(24, Math.round(volume(name) / most * 300))]));
  const tops = new Map();
  names.forEach((name, index) => {
    const at = column.get(name);
    const y = tops.get(at) || 0;
    tops.set(at, y + heights.get(name) + 44);
    plan.part(`n:${name}`, "shape", { shape: "rectangle", color: COLORS[index % COLORS.length], text: `${name}\n${volume(name)}`,
      textSize: 14, x: at * 330, y,
      width: 130, height: heights.get(name) }, flows.find(flow => [flow.from, flow.to].includes(name)).line, name);
  });
  flows.forEach(({ from, to, value, line }, index) => plan.line(`f:${index}`, { from: `n:${from}`, to: `n:${to}`, fromEnd: "none",
    toEnd: "none",
    style: "curve", fromSide: "right", toSide: "left", opacity: 0.45, lineWidth: Math.max(2, Math.min(60, Math.round(value / most * 300))),
    color: COLORS[names.indexOf(from) % COLORS.length] }, line, String(value)));
  return plan;
}

export function planPacket(text) {
  const plan = new Plan("packet");
  const width = 28;
  let next = 0;
  rowsOf(text).forEach((row, line) => {
    const field = row.match(/^(?:(\d+)(?:-(\d+))?|\+(\d+))\s*:\s*"?([^"]*)"?$/);
    if (/^title\s/.test(row)) {
      plan.title = row.replace(/^title\s+/, "");
    } else if (field) {
      let from = field[1] === undefined ? next : Number(field[1]);
      const to = field[3] ? next + Number(field[3]) - 1 : Number(field[2] ?? field[1]);
      if (to < from || to > 2048) {
        plan.problem(line, "Последний бит меньше первого");
        return;
      }
      next = to + 1;
      for (let piece = 0; from <= to; piece++) {
        const end = Math.min(to, Math.floor(from / 32) * 32 + 31);
        plan.part(`f:${line}:${piece}`, "shape", { shape: "rectangle", color: COLORS[line % COLORS.length], text: field[4], textSize: 14,
          x: from % 32 * width, y: Math.floor(from / 32) * 62 + 20, width: (end - from + 1) * width, height: 42 }, line);
        plan.part(`b:${line}:${piece}`, "text", { text: from === end ? String(from) : `${from}–${end}`, textSize: 11, color: "gray",
          align: "left",
          x: from % 32 * width, y: Math.floor(from / 32) * 62 + 2, width: Math.max(20, (end - from + 1) * width), height: 16 });
        from = end + 1;
      }
    } else if (row && !/^packet(?:-beta)?$/.test(row)) {
      plan.problem(line, `${unknown(row)}. Пример: «0-15: "Порт"»`);
    }
  });
  if (!plan.parts.length) {
    throw new Error("В пакете нет полей. Пример строки: «0-15: \"Порт\"»");
  }
  return plan;
}

