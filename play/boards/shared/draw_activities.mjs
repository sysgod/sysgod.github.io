// Block "activities": how its things look on the canvas, in the panel, on the phone of a visitor and in a picture for agents.
import { ACTIVITY_KINDS, optionsAt, readActivity, tallyLines } from "./activity_rules.mjs";
import { fillColor, lettersOn, strongColor } from "./colors.mjs";
import { liveState } from "./live_states.mjs";
import { badges, textBlock } from "./parts.mjs";
import { circle, roundedBox } from "./shapes.mjs";
import { measureText, wrapClamped } from "./text.mjs";
import { TOKEN_KINDS } from "./tokens.mjs";
import { oneLine, personTint, wordsAt } from "./view_parts.mjs";

const MARGIN = 18;
const FOOT = 60;
const BUTTON = { width: 128, height: 44 };
const TINTS = ["blue", "green", "orange", "violet", "teal", "pink", "yellow", "red"];
const GOOD = "#2f9e44";
const tintOf = (index, theme) => strongColor(TINTS[index % TINTS.length], theme);
const people = count => `${count} ${count % 10 === 1 && count % 100 !== 11 ? "человек" : [2, 3, 4].includes(count % 10)
  && ![12, 13, 14].includes(count % 100) ? "человека" : "человек"}`;

// ---------------------------------------------------------------- the body of each kind: (box, config, state, theme) -> parts

// Lines of equal height that fit into the box; what did not fit is told by a number.
function rowsIn(box, entries, { least = 26, most = 54 }, draw) {
  const height = Math.min(most, Math.max(least, box.height / Math.max(1, entries.length)));
  const room = Math.max(1, Math.floor(box.height / height + 0.01));
  const shown = entries.length > room ? entries.slice(0, Math.max(1, room - 1)) : entries;
  const parts = shown.flatMap((entry, index) => draw(entry, { x: box.x, y: box.y + index * height, width: box.width, height }, index));
  return shown.length < entries.length ? [...parts, wordsAt(`и ещё ${entries.length - shown.length}`, box.x, box.y + shown.length * height
    + height * 0.6, { size: 13, color: box.theme.muted })] : parts;
}

function barRow(entry, row, index, { theme, most, isRight = false, words = String(entry.count) }) {
  const size = Math.min(16, row.height * 0.36);
  const bar = Math.max(6, Math.min(12, row.height * 0.24));
  const color = isRight ? GOOD : tintOf(index, theme);
  const middle = row.y + row.height * 0.42;
  return [wordsAt(oneLine(`${isRight ? "✓ " : ""}${entry.text}`, row.width - 60, size, isRight), row.x, middle, { size, bold: isRight,
    color: theme.ink }),
    wordsAt(words, row.x + row.width, middle, { size, bold: true, color: theme.ink, anchor: "end" }),
    { path: roundedBox(row.x, middle + 6, row.width, bar, bar / 2), fill: theme.board },
    ...(entry.count > 0 ? [{ path: roundedBox(row.x, middle + 6, Math.max(bar, row.width * entry.count / most), bar, bar / 2),
      fill: color }] : [])];
}

const plainRows = (box, options, theme) => rowsIn(box, options, {}, (option, row, index) => [
  { path: roundedBox(row.x, row.y + 3, row.width, row.height - 6, 8), fill: theme.board },
  { path: circle(row.x + 16, row.y + row.height / 2, 5), fill: tintOf(index, theme) },
  wordsAt(oneLine(option.text, row.width - 46, Math.min(16, row.height * 0.42)), row.x + 32, row.y + row.height / 2 + Math.min(16,
    row.height
    * 0.42) * 0.35, { size: Math.min(16, row.height * 0.42), color: theme.ink })]);

function drawBars(box, config, state, theme) {
  const { options, right = [], leaders = [] } = state.results;
  const isQuiz = config.kind === "quiz";
  const most = Math.max(1, ...options.map(option => option.count));
  const share = isQuiz && leaders.length ? 0.55 : 1;
  const parts = rowsIn({ ...box, height: box.height * share, theme }, options, {}, (option, row, index) => barRow(option, row, index,
    { theme, most,
    isRight: right.includes(option.key) }));
  return share === 1 ? parts : [...parts, wordsAt("Лучшие", box.x, box.y + box.height * share + 16, { size: 14, bold: true,
    color: theme.muted }),
    ...rowsIn({ ...box, y: box.y + box.height * share + 24, height: box.height * (1 - share) - 24, theme }, leaders, { least: 22,
      most: 28 },
      (leader, row) => [wordsAt(`${leader.place}. ${oneLine(leader.name, row.width - 110, 14, true)}`, row.x, row.y + row.height * 0.7,
        { size: 14,
        bold: !!leader.isMe, color: theme.ink }), wordsAt(String(leader.score), row.x + row.width, row.y + row.height * 0.7, { size: 14,
          bold: true,
        color: theme.ink, anchor: "end" })])];
}

function drawTexts(box, config, state, theme) {
  const parts = [];
  const gap = 10;
  const columns = Math.max(1, Math.floor(box.width / 190));
  const width = (box.width - gap * (columns - 1)) / columns;
  const bottoms = Array.from({ length: columns }, () => box.y);
  let shown = 0;
  for (const { text, name } of state.results.texts) {
    const lines = wrapClamped(text, width - 20, 14, 4);
    const height = lines.length * 18 + (name ? 34 : 18);
    const column = bottoms.indexOf(Math.min(...bottoms));
    if (bottoms[column] + height > box.y + box.height) {
      break;
    }
    const [x, y] = [box.x + column * (width + gap), bottoms[column]];
    const fill = fillColor(TINTS[shown % TINTS.length]);
    parts.push({ path: roundedBox(x, y, width, height, 8), fill }, { lines: lines.map((line, index) => ({ text: line, x: x + 10,
      y: y + 22 + index
      * 18 })), size: 14, color: lettersOn(fill), anchor: "start" });
    name && parts.push(wordsAt(oneLine(name, width - 20, 12), x + 10, y + height - 9, { size: 12, color: lettersOn(fill) }));
    bottoms[column] += height + gap;
    shown += 1;
  }
  const rest = state.results.texts.length - shown;
  return rest > 0 ? [...parts, wordsAt(`и ещё ${rest}`, box.x + box.width, box.y + box.height, { size: 13, color: theme.muted,
    anchor: "end" })]
    : parts;
}

function drawCloud(box, config, state, theme) {
  const words = state.results.words.slice(0, 40);
  const most = Math.max(1, ...words.map(word => word.count));
  const sizeOf = (count, scale) => (16 + 30 * Math.sqrt(count / most) * (most > 1 ? 1 : 0.4)) * scale;
  const lay = scale => {
    const lines = [];
    for (const word of words) {
      const size = sizeOf(word.count, scale);
      const width = Math.min(box.width, measureText(word.text, size, true) + 14);
      const line = lines.at(-1);
      if (line && line.width + width <= box.width) {
        Object.assign(line, { width: line.width + width, height: Math.max(line.height, size * 1.25) });
        line.words.push({ ...word, size, width });
      } else {
        lines.push({ width, height: size * 1.25, words: [{ ...word, size, width }] });
      }
    }
    return lines;
  };
  const tallOf = lines => lines.reduce((sum, line) => sum + line.height, 0);
  let scale = 1;
  while (scale > 0.35 && tallOf(lay(scale)) > box.height) {
    scale -= 0.08;
  }
  const lines = lay(scale);
  let top = box.y + Math.max(0, (box.height - tallOf(lines)) / 2);
  let index = 0;
  return lines.flatMap(line => {
    let left = box.x + (box.width - line.width) / 2;
    const parts = line.words.map(word => {
      const part = wordsAt(oneLine(word.text, word.width, word.size, true), left + word.width / 2, top + line.height * 0.75,
        { size: word.size, bold: true,
        color: tintOf(index, theme), anchor: "middle" });
      left += word.width;
      index += 1;
      return part;
    });
    top += line.height;
    return parts;
  });
}

const drawScales = (box, config, state, theme) => rowsIn({ ...box, theme }, state.results.options, { least: 34, most: 58 }, (option, row,
  index) => {
  const size = Math.min(15, row.height * 0.32);
  const line = row.y + row.height * 0.72;
  const share = option.average ? (option.average - 1) / Math.max(1, config.scaleMost - 1) : 0;
  return [wordsAt(oneLine(option.text, row.width - 50, size), row.x, row.y + row.height * 0.36, { size, color: theme.ink }),
    wordsAt(option.average ? String(option.average).replace(".", ",") : "нет", row.x + row.width, row.y + row.height * 0.36, { size,
      bold: true,
      color: theme.ink, anchor: "end" }),
    { path: `M${row.x + 8} ${line}H${row.x + row.width - 8}`, stroke: theme.sheetLine, strokeWidth: 4, round: true },
    ...(option.average ? [{ path: circle(row.x + 8 + (row.width - 16) * share, line, 8), fill: tintOf(index, theme) }] : [])];
});

function drawRanking(box, config, state, theme) {
  const most = Math.max(1, ...state.results.options.map(option => option.points));
  return rowsIn({ ...box, theme }, state.results.options.map((option, index) => ({ ...option, text: `${index + 1}. ${option.text}`,
    count: option.points })), {}, (option, row, index) => barRow(option, row, index, { theme, most }));
}

export function matrixField(box, labels, theme) {
  const [left = "", right = "", bottom = "", top = ""] = labels;
  const side = { x: box.x + 4, y: box.y + 18, width: box.width - 8, height: box.height - 36 };
  const [middleX, middleY] = [side.x + side.width / 2, side.y + side.height / 2];
  const half = side.width / 2 - 14;
  return { side, parts: [{ path: roundedBox(side.x, side.y, side.width, side.height, 8), fill: theme.board, stroke: theme.sheetLine,
    strokeWidth: 1.5 },
    { path: `M${middleX} ${side.y}V${side.y + side.height}M${side.x} ${middleY}H${side.x + side.width}`, stroke: theme.sheetLine,
      strokeWidth: 1.5 },
    wordsAt(oneLine(top, side.width, 13), middleX, box.y + 12, { size: 13, color: theme.muted, anchor: "middle" }),
    wordsAt(oneLine(bottom, side.width, 13), middleX, box.y + box.height - 4, { size: 13, color: theme.muted, anchor: "middle" }),
    wordsAt(oneLine(left, half, 13), side.x + 8, middleY - 6, { size: 13, color: theme.muted }),
    wordsAt(oneLine(right, half, 13), side.x + side.width - 8, middleY - 6, { size: 13, color: theme.muted, anchor: "end" })] };
}

function drawMatrix(box, config, state, theme) {
  const { side, parts } = matrixField(box, config.labels, theme);
  return [...parts, ...(state?.results?.options || []).filter(option => option.count).flatMap((option, index) => {
    const [x, y] = [side.x + side.width * option.x, side.y + side.height * (1 - option.y)];
    const isRight = option.x > 0.6;
    return [{ path: circle(x, y, 9), fill: tintOf(index, theme) }, wordsAt(oneLine(option.text, side.width * 0.36, 13, true), x + (isRight
      ? -14 : 14),
      y + 4.5, { size: 13, bold: true, color: theme.ink, anchor: isRight ? "end" : "start" })];
  })];
}

function drawAlign(box, config, state, theme) {
  const [left = "Не согласен", right = "Согласен"] = config.labels;
  const line = box.y + box.height * 0.68;
  const [start, length] = [box.x + 14, box.width - 28];
  const marks = state?.results?.marks || [];
  const taken = new Map();
  return [{ path: `M${start} ${line}H${start + length}`, stroke: theme.sheetLine, strokeWidth: 6, round: true },
    wordsAt(oneLine(left, box.width / 2 - 8, 14), box.x, line + 34, { size: 14, color: theme.muted }),
    wordsAt(oneLine(right, box.width / 2 - 8, 14), box.x + box.width, line + 34, { size: 14, color: theme.muted, anchor: "end" }),
    ...marks.flatMap(({ value, name }) => {
      const place = Math.round(value / 6);
      const level = taken.get(place) || 0;
      taken.set(place, level + 1);
      const [x, y] = [start + length * value / 100, line - 22 - level * 30];
      return y < box.y + 10 ? [] : [{ path: circle(x, y, 13), fill: name ? personTint(name) : "#667080" }, ...(name ? [wordsAt(name.slice(0,
        1)
        .toUpperCase(), x, y + 5, { size: 14, bold: true, color: "#ffffff", anchor: "middle" })] : [])];
    }), ...(marks.length ? [{ path: `M${start + length * state.results.average / 100} ${line - 10}V${line + 10}`, stroke: theme.accent,
      strokeWidth: 4,
      round: true }] : [])];
}

function drawEstimate(box, config, state, theme) {
  const tall = state?.results ? 0.5 : 1;
  const now = config.steps.findIndex(step => step.key === state?.step);
  const first = Math.max(0, now - 1);
  const list = rowsIn({ ...box, height: box.height * tall, theme }, config.steps.slice(first), { least: 28, most: 38 }, (step, row) => {
    const isNow = step.key === state?.step && state.state !== "closed";
    const middle = row.y + row.height / 2 + 5;
    return [...(isNow ? [{ path: roundedBox(row.x - 6, row.y + 2, row.width + 12, row.height - 4, 8), fill: theme.board }] : []),
      wordsAt(oneLine(step.text, row.width - 60, 15, isNow), row.x, middle, { size: 15, bold: isNow, color: theme.ink }),
      wordsAt(step.done === undefined ? "" : String(step.done), row.x + row.width, middle, { size: 15, bold: true, color: theme.accent,
        anchor: "end" })];
  });
  if (!state?.results) {
    return list;
  }
  const options = state.results.options.filter(option => option.count);
  return [...list, ...drawBars({ ...box, y: box.y + box.height * tall + 6, height: box.height * (1 - tall) - 6 }, config,
    { results: { options } }, theme)];
}

const BODIES = { choice: drawBars, quiz: drawBars, open: drawTexts, cloud: drawCloud, scales: drawScales, ranking: drawRanking,
  matrix: drawMatrix,
  align: drawAlign, estimate: drawEstimate };
const ALWAYS = ["matrix", "align", "estimate"];

// The middle of an activity: the results when they are open, before that what is asked. For the canvas, the panel and the phone.
export function bodyParts(box, config, state, theme) {
  if (state?.results || ALWAYS.includes(config.kind)) {
    return BODIES[config.kind](box, config, state, theme);
  }
  if (["choice", "scales", "ranking"].includes(config.kind)) {
    return plainRows({ ...box, theme }, config.options, theme);
  }
  if (config.kind === "quiz" && state?.step && state.state !== "lobby") {
    return plainRows({ ...box, theme }, optionsAt(config, state.step), theme);
  }
  const words = config.kind === "quiz" ? `Вопросов: ${config.steps.length}` : state?.answered ? "Ответы скрыты, их откроет ведущий"
    : "Здесь появятся ответы";
  return [wordsAt(words, box.x + box.width / 2, box.y + box.height / 2, { size: 16, color: theme.muted, anchor: "middle" })];
}

// ---------------------------------------------------------------- an activity on the canvas

export function statusWords(config, state) {
  if (!state || state.state === "ready") {
    return "Ещё не начали";
  }
  const place = state.steps && state.step_number ? `${state.step_number} из ${state.steps} · ` : "";
  return { lobby: "Собираемся, скоро начнём", open: state.accepts ? `${place}Ответили: ${state.answered}` : `${place}Время вышло`,
    shown: `${place}Ответили: ${state.answered}`, closed: `Закончено · ${people(state.answered)}` }[state.state];
}

const buttonWords = state => (state?.accepts && !state.mine?.answered ? "Ответить" : "Открыть");

function layoutActivity(object) {
  const { x, y, width, height } = object;
  return { width, height, spots: [{ kind: "open", key: "open", x: x + width - MARGIN - BUTTON.width,
    y: y + height - MARGIN - BUTTON.height + 6,
    ...BUTTON }] };
}

function drawActivity(object, { theme }, { spots: [button] }) {
  const config = readActivity(object);
  const state = liveState(object.id);
  const { x, y, width, height } = object;
  const inner = width - MARGIN * 2;
  const title = state?.step_text && state.state !== "closed" && config.kind === "quiz" ? state.step_text : config.question
    || ACTIVITY_KINDS[config.kind].ask;
  const lines = wrapClamped(title, inner, 20, 3, true);
  const top = y + 44 + lines.length * 25;
  const isOpen = !!state?.accepts;
  return [
    { path: roundedBox(x, y, width, height, 14), fill: theme.card, stroke: isOpen ? theme.accent : theme.sheetLine, strokeWidth: isOpen ? 3
      : 1.5 },
    wordsAt(oneLine(ACTIVITY_KINDS[config.kind].label, inner, 13, true), x + MARGIN, y + 26, { size: 13, bold: true, color: theme.muted }),
    { lines: lines.map((text, index) => ({ text, x: x + MARGIN, y: y + 52 + index * 25 })), size: 20, bold: true, color: theme.ink,
      anchor: "start" },
    ...bodyParts({ x: x + MARGIN, y: top + 4, width: inner, height: Math.max(20, y + height - FOOT - top - 10) }, config, state, theme),
    wordsAt(oneLine(statusWords(config, state), inner - BUTTON.width - 10, 14), x + MARGIN, button.y + 27, { size: 14,
      color: theme.muted }),
    { path: roundedBox(button.x, button.y, button.width, button.height, 10), fill: "#1f6fc9" },
    wordsAt(buttonWords(state), button.x + button.width / 2, button.y + 27, { size: 15, bold: true, color: "#ffffff", anchor: "middle" }),
    ...badges(object),
  ];
}

function describeActivity(object) {
  const config = readActivity(object);
  const state = liveState(object.id);
  return [`${ACTIVITY_KINDS[config.kind].label}: ${config.question}`, ...(config.steps.length ? config.steps.map(step => `  ${step.text}`
    + `${step.done === undefined ? "" : ` = ${step.done}`}`) : config.options.map(option => `  ${option.text}`)),
  ...tallyLines(config, state?.results).map(line => `  итог: ${line}`)];
}

// ---------------------------------------------------------------- trays and tokens

const CHIP = { gap: 10, head: 58 };
const chipSize = kind => ({ dot: [44, 44], person: [132, 44], points: [60, 44], size: [66, 44] })[kind];

function layoutTray(object) {
  const kind = object.tray || "dot";
  const [wide, tall] = chipSize(kind);
  const values = object.trayValues || [];
  const columns = Math.max(3, Math.min(values.length || 1, kind === "person" ? 3 : 6));
  const [left, top] = [(object.x || 0) + MARGIN, (object.y || 0) + CHIP.head];
  const spots = values.map((value, index) => ({ kind: "chip", key: String(index), value, x: left + index % columns * (wide + CHIP.gap),
    y: top + Math.floor(index / columns) * (tall + CHIP.gap), width: wide, height: tall }));
  const rows = Math.max(1, Math.ceil(values.length / columns));
  return { spots, width: MARGIN * 2 + columns * (wide + CHIP.gap) - CHIP.gap,
    height: CHIP.head + rows * (tall + CHIP.gap) - CHIP.gap + MARGIN };
}

const markOf = (words, box) => [{ path: roundedBox(box.x, box.y, box.width, box.height, box.height / 2), fill: "#1f2329",
  stroke: "#ffffff", strokeWidth: 2 }, wordsAt(oneLine(words, box.width - 8, 17, true), box.x + box.width / 2, box.y + box.height / 2 + 6,
    { size: 17,
  bold: true, color: "#ffffff", anchor: "middle" })];

function faceOf(name, x, y, radius) {
  return [{ path: circle(x, y, radius), fill: personTint(name), stroke: "#ffffff", strokeWidth: 2 }, wordsAt(name.slice(0, 1).toUpperCase(),
    x, y
    + radius * 0.36, { size: radius, bold: true, color: "#ffffff", anchor: "middle" })];
}

const dotAt = (color, x, y, radius, theme) => [{ path: circle(x, y, radius), fill: strongColor(color || "red", theme), stroke: "#ffffff",
  strokeWidth: 3 }];

function drawTray(object, { theme }, { spots }) {
  const { label, about } = TOKEN_KINDS[object.tray || "dot"];
  const limit = object.trayLimit ? `. У каждого: ${object.trayLimit}` : "";
  return [{ path: roundedBox(object.x, object.y, object.width, object.height, 14), fill: theme.card, stroke: theme.sheetLine,
    strokeWidth: 1.5 },
    wordsAt(oneLine(object.text || label, object.width - MARGIN * 2, 16, true), object.x + MARGIN, object.y + 25, { size: 16, bold: true,
      color: theme.ink }),
    wordsAt(oneLine(`${about}${limit}`, object.width - MARGIN * 2, 12), object.x + MARGIN, object.y + 43, { size: 12, color: theme.muted }),
    ...spots.flatMap(spot => {
      const [middleX, middleY] = [spot.x + spot.width / 2, spot.y + spot.height / 2];
      const words = spot.value.split("|").at(-1);
      return { dot: () => dotAt(spot.value, middleX, middleY, 16, theme), points: () => markOf(words, { ...spot, y: spot.y + 4,
        height: 36 }),
        size: () => markOf(words, { ...spot, y: spot.y + 4, height: 36 }),
        person: () => [{ path: roundedBox(spot.x, spot.y, spot.width, spot.height, 22), fill: theme.board }, ...faceOf(words, spot.x + 22,
          middleY, 17),
          wordsAt(oneLine(words, spot.width - 54, 14), spot.x + 46, middleY + 5, { size: 14, color: theme.ink })] }[object.tray || "dot"]();
    })];
}

function drawToken(object, { theme }) {
  const [x, y] = [object.x + object.width / 2, object.y + object.height / 2];
  return { dot: () => dotAt(object.tokenColor, x, y, object.width / 2 - 2, theme), person: () => faceOf(object.text || "?", x, y,
    object.width / 2 - 1),
    points: () => markOf(object.text, object), size: () => markOf(object.text, object) }[object.token || "dot"]();
}

const describeToken = (object, objects) => {
  const host = objects?.get(object.pinnedTo);
  const what = { dot: "точка", person: `человек: ${object.text}`, points: `оценка: ${object.text}`,
    size: `размер: ${object.text}` }[object.token];
  return [host ? `${what}, на «${String(host.text || host.code || host.name || "").slice(0, 60)}»` : what];
};

// ---------------------------------------------------------------- the wheel

const wheelBox = object => {
  const radius = Math.max(40, Math.min(object.width / 2 - MARGIN, (object.height - 132) / 2));
  return { x: object.x + object.width / 2, y: object.y + 58 + radius, radius };
};

function layoutWheel(object) {
  const { x, y, radius } = wheelBox(object);
  return { width: object.width, height: object.height, spots: [{ kind: "spin", key: "spin", x: x - radius, y: y - radius, width: radius * 2,
    height: radius * 2 }] };
}

function sectorPath(x, y, radius, from, until) {
  const at = degrees => [x + radius * Math.sin(degrees * Math.PI / 180), y - radius * Math.cos(degrees * Math.PI / 180)];
  const [startX, startY] = at(from);
  const [endX, endY] = at(until);
  return `M${x} ${y}L${startX} ${startY}A${radius} ${radius} 0 ${until - from > 180 ? 1 : 0} 1 ${endX} ${endY}Z`;
}

function drawWheel(object, { theme }) {
  const words = object.wheelWords || [];
  const spin = liveState(object.id);
  const turn = spin?.turn ?? object.wheelTurn ?? 0;
  const { x, y, radius } = wheelBox(object);
  const sector = 360 / Math.max(1, words.length);
  const parts = words.length > 1 ? words.flatMap((word, index) => {
    const from = (index * sector + turn) % 360;
    const fill = fillColor(TINTS[(index % TINTS.length + (index === words.length - 1 && index % TINTS.length === 0 ? 1
      : 0)) % TINTS.length]);
    const size = Math.max(9, Math.min(17, radius * sector / 95));
    const middle = from + sector / 2;
    const line = wordsAt(oneLine(word, radius * 0.62, size, true), radius * 0.93, size * 0.35, { size, bold: true, color: lettersOn(fill),
      anchor: "end" });
    return [{ path: sectorPath(x, y, radius, from, from + sector), fill, stroke: theme.card, strokeWidth: 2 }, { ...line,
      turn: [middle - 90, x, y] }];
  }) : [{ path: circle(x, y, radius), fill: theme.board, stroke: theme.sheetLine, strokeWidth: 2 }, wordsAt(words[0] || "Добавьте слова", x,
    y, { size: 16,
    color: theme.muted, anchor: "middle" })];
  const foot = spin?.isTurning ? "Крутится…" : object.wheelPick ? `Выпало: ${object.wheelPick}` : "Нажмите на колесо";
  return [{ path: roundedBox(object.x, object.y, object.width, object.height, 14), fill: theme.card, stroke: theme.sheetLine,
    strokeWidth: 1.5 },
    wordsAt(oneLine(object.text || "Колесо выбора", object.width - MARGIN * 2, 18, true), x, object.y + 30, { size: 18, bold: true,
      color: theme.ink,
      anchor: "middle" }), ...parts, { path: circle(x, y, 14), fill: theme.card, stroke: theme.sheetLine, strokeWidth: 2 },
    { path: `M${x - 13} ${y - radius - 12}H${x + 13}L${x} ${y - radius + 14}Z`, fill: "#e03131", stroke: "#ffffff", strokeWidth: 2 },
    wordsAt(oneLine(foot, object.width - MARGIN * 2, 19, true), x, object.y + object.height - 36, { size: 19, bold: true, color: theme.ink,
      anchor: "middle" }), wordsAt(object.wheelBy && !spin?.isTurning ? oneLine(`крутит ${object.wheelBy}`, object.width - MARGIN * 2, 13)
        : "", x,
      object.y + object.height - 14, { size: 13, color: theme.muted, anchor: "middle" })];
}

// ---------------------------------------------------------------- a card with two sides, a widget somebody wrote

export const isBackShown = object => (liveState(object.id)?.isFlipped ?? !!object.isFlipped);

function layoutCard(object) {
  return { width: object.width, height: object.height, spots: [{ kind: "turn", key: "turn", x: object.x + object.width - 56,
    y: object.y + object.height
    - 56, width: 48, height: 48 }] };
}

function drawCard(object, { theme }, { spots: [corner] }) {
  const isBack = isBackShown(object);
  const fill = fillColor(isBack ? object.backColor || "white" : object.color || "blue");
  const ink = lettersOn(fill);
  const [x, y] = [corner.x + 24, corner.y + 24];
  const words = isBack ? object.body : object.text;
  return [{ path: roundedBox(object.x + 2, object.y + 5, object.width - 4, object.height, 16), fill: "#000000", opacity: 0.13 },
    { path: roundedBox(object.x, object.y, object.width, object.height, 16), fill, stroke: theme.sheetLine, strokeWidth: 1.5 },
    { path: roundedBox(object.x + 8, object.y + 8, object.width - 16, object.height - 16, 11), stroke: ink, strokeWidth: 1, opacity: 0.25 },
    ...textBlock(words || (isBack ? "Обратная сторона пустая" : "Карточка"), { x: object.x + 20, y: object.y + 24, width: object.width - 40,
      height: object.height - 80 }, { color: ink, largest: 30, bold: !isBack }),
    { path: `M${x - 9} ${y - 3}a9.500 9.500 0 0 1 17 -2M${x + 9} ${y - 10}v5.500h-5.500M${x + 9} ${y + 3}a9.500 9.500 0 0 1 -17 2M${x - 9} ${y + 10}v-5.500h5.500`,
      stroke: ink, strokeWidth: 2.2, round: true }, ...badges(object)];
}

function layoutOwn(object) {
  return { width: object.width, height: object.height, spots: [{ kind: "run", key: "run", x: object.x + object.width / 2 - 80, y: object.y
    + object.height / 2 + 10, width: 160, height: 48 }] };
}

function drawOwn(object, { theme, objects }, { spots: [button] }) {
  const table = objects?.get(object.widgetTable);
  const middle = object.x + object.width / 2;
  return [{ path: roundedBox(object.x, object.y, object.width, object.height, 12), fill: theme.card, stroke: theme.sheetLine,
    strokeWidth: 1.5 },
    wordsAt(oneLine(object.text || "Виджет", object.width - 40, 20, true), middle, button.y - 44, { size: 20, bold: true, color: theme.ink,
      anchor: "middle" }), wordsAt(oneLine(table ? `Работает с таблицей «${table.text || "без названия"}»` : "Работает в закрытой рамке",
      object.width - 40, 14), middle, button.y - 20, { size: 14, color: theme.muted, anchor: "middle" }),
    { path: roundedBox(button.x, button.y, button.width, button.height, 10), fill: "#1f6fc9" }, wordsAt("Включить", middle, button.y + 30,
      { size: 16,
      bold: true, color: "#ffffff", anchor: "middle" })];
}

const byState = object => liveState(object.id);

export const ACTIVITIES_LOOKS = {
  types: {
    activity: { layout: layoutActivity, draw: drawActivity, describe: describeActivity, depends: byState, isFreeSize: true },
    tray: { layout: layoutTray, draw: drawTray, describe: object => [`${TOKEN_KINDS[object.tray || "dot"].label}: ${(object.trayValues || [])
      .map(value => value.split("|").at(-1)).join(", ")}`] },
    token: { layout: object => ({ width: object.width, height: object.height, spots: [] }), draw: drawToken, describe: describeToken,
      isFreeSize: true,
      tip: object => (object.token === "person" ? object.text : "") },
    wheel: { layout: layoutWheel, draw: drawWheel, depends: byState, isFreeSize: true, describe: object => [`Колесо: ${(object.wheelWords || [])
      .join(", ")}`, ...(object.wheelPick ? [`Выпало: ${object.wheelPick}`] : [])] },
    flipcard: { layout: layoutCard, draw: drawCard, depends: byState, isFreeSize: true, describe: object => [`Лицо: ${object.text || ""}`,
      `Оборот: `
      + `${object.body || ""}`] },
    ownwidget: { layout: layoutOwn, draw: drawOwn, isFreeSize: true, depends: (object, objects) => objects?.get(object.widgetTable),
      describe: object => [`Свой виджет «${object.text}», букв кода: ${(object.body || "").length}`] },
  },
};
