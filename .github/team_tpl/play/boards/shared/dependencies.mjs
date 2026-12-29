// Dependencies all over the board: lines with `depend`. What stands at their ends, whether the days agree, which of them to show.
import { shortText } from "./objects.mjs";
import { DEPEND } from "./kinds_depend.mjs";
import { nameOfRecord, showDay, textOfValue, valueOf, dayText } from "./records.mjs";
import { daysOf, spanFields } from "./records_query.mjs";
import { taskTarget } from "./task_card.mjs";

const DONE = /^(готов|сделан|выполнен|закрыт|принят|done|closed)/i;
export const isDependency = object => object.type === "connector" && !!object.depend;

// The work behind an object: its name, its first and last day as numbers, whether it is done. Not a card = only a name.
export function workOf(object, objects) {
  if (!object) {
    return { name: "(свободный конец)" };
  }
  const target = object.type === "task" ? taskTarget(object, objects) : null;
  if (!target) {
    return { name: shortText(object, 60) };
  }
  const { record, set, shown, statusKey } = target;
  const days = daysOf(record, spanFields({}, set), set);
  const status = shown.find(field => field.key === statusKey);
  return { name: nameOfRecord(record), from: days.from, until: days.until,
    isDone: !!status && DONE.test(textOfValue(valueOf(record, status, set), status, set)) };
}

// "late" = what is waited for ends when or after the waiting one begins; "done" = nothing to wait for any more.
export function lineState(line, objects) {
  if (line.depend !== "blocks") {
    return "";
  }
  const before = workOf(objects.get(line.fromId), objects);
  const after = workOf(objects.get(line.toId), objects);
  if (before.isDone) {
    return "done";
  }
  return Number.isFinite(before.until) && Number.isFinite(after.from) && before.until >= after.from ? "late" : "";
}

// Lines of a circle: each waits for the next one and nobody can begin.
export function circlesIn(objects) {
  const next = new Map();
  for (const line of objects.values()) {
    if (line.depend === "blocks" && line.type === "connector" && line.fromId && line.toId) {
      next.set(line.fromId, [...(next.get(line.fromId) || []), line]);
    }
  }
  const reaches = (from, to) => {
    const seen = new Set([from]);
    const waiting = [from];
    while (waiting.length) {
      const id = waiting.pop();
      if (id === to) {
        return true;
      }
      (next.get(id) || []).filter(line => !seen.has(line.toId)).forEach(line => {
        seen.add(line.toId);
        waiting.push(line.toId);
      });
    }
    return false;
  };
  return new Set([...next.values()].flat().filter(line => reaches(line.toId, line.fromId)).map(line => line.id));
}

// Every dependency in words, the troubles first: { id, kind, draft, state, from, to, problem }.
export function dependenciesOf(objects) {
  const circles = circlesIn(objects);
  return [...objects.values()].filter(isDependency).map(line => {
    const [before, after] = [workOf(objects.get(line.fromId), objects), workOf(objects.get(line.toId), objects)];
    const state = lineState(line, objects);
    const problem = circles.has(line.id) ? "Ждут друг друга по кругу, начать нельзя"
      : !objects.has(line.fromId) || !objects.has(line.toId) ? "Один конец ни к чему не прикреплён"
        : state === "late" ? `Не успеть: «${before.name}» до ${showDay(dayText(before.until))}, «${after.name}» уже с ${
          showDay(dayText(after.from))}` : "";
    return { id: line.id, kind: line.depend, isDraft: !!line.draft, state, from: before.name, to: after.name, fromId: line.fromId || "",
      toId: line.toId || "", problem };
  }).sort((first, second) => Number(!!second.problem) - Number(!!first.problem) || first.from.localeCompare(second.from));
}

// ---------------------------------------------------------------- how a line is drawn

// A person who does not tell colours reads the words on the line.
export function dependLook(line, objects) {
  const state = lineState(line, objects);
  const { color, verb } = DEPEND[line.depend];
  return { color: state === "late" ? "red" : state === "done" ? "green" : line.color || color, stroke: line.draft ? "dash" : line.stroke,
    text: [line.text, `${verb}${state === "late" ? " · не успеть" : state === "done" ? " · готово" : ""}${line.draft ? " · черновик" : ""}`]
      .filter(Boolean).join("\n") };
}

// ---------------------------------------------------------------- which lines a person looks at

export const SHOWN = { all: "Все", chosen: "Выбранной карточки", problems: "Только с проблемой", drafts: "Только черновики",
  none: "Не показывать" };

export function isLineShown(line, { show = "all", kind = "" }, { selection = new Set(), objects, circles }) {
  if (!isDependency(line) || selection.has(line.id)) {
    return true;
  }
  if (kind && line.depend !== kind) {
    return false;
  }
  switch (show) {
    case "chosen": return selection.has(line.fromId) || selection.has(line.toId);
    case "problems": return lineState(line, objects) === "late" || circles.has(line.id);
    case "drafts": return !!line.draft;
    case "none": return false;
    default: return true;
  }
}
