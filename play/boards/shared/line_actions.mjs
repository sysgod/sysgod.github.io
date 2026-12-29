// Lines of a thing as a list, and a thing put into the middle of a line.
import { pointAlong, routeConnector } from "./geometry.mjs";
import { changeFor, createObject, shortText } from "./objects.mjs";

export const LINE_WAYS = { in: "Входящие", out: "Исходящие", self: "На себя" };

// -> [{ id, way: in | out | self, text, other: { id, text } | null }]
export function linesOf(object, objects) {
  return [...objects.values()].filter(line => line.type === "connector" && [line.fromId, line.toId].includes(object.id)).map(line => {
    const isSelf = line.fromId === line.toId;
    const isOut = line.fromId === object.id;
    // A line that points only at its beginning comes in where it is drawn as going out.
    const isBack = (line.fromEnd || "none") !== "none" && (line.toEnd ?? "arrow") === "none";
    const other = objects.get(isOut ? line.toId : line.fromId);
    return { id: line.id, way: isSelf ? "self" : isOut !== isBack ? "out" : "in", text: line.text || "", other: other
      ? { id: other.id, text: shortText(other) } : null };
  }).sort((first, second) => Object.keys(LINE_WAYS).indexOf(first.way) - Object.keys(LINE_WAYS).indexOf(second.way));
}

// The line goes to the new thing, a second one goes on from it. Words of the line stay on its first half.
export function insertOnLine(line, objects, fields, { z = 0 } = {}) {
  const { points } = routeConnector(line, objects);
  const [x, y] = pointAlong(points, 0.5);
  const empty = createObject(fields.type || "shape", fields);
  const thing = { ...empty, x: Math.round(x - empty.width / 2), y: Math.round(y - empty.height / 2), z: z || (line.z || 0) + 1 };
  const [from, to] = [objects.get(line.fromId), objects.get(line.toId)];
  const holder = line.frame || (from && to && from.frame === to.frame ? from.frame : from?.frame || to?.frame || "");
  if (holder) {
    thing.frame = holder;
  }
  const look = Object.fromEntries(["style", "color", "lineWidth", "stroke", "oneLine", "textSize"].filter(name => line[name] !== undefined)
    .map(name => [name, line[name]]));
  const second = createObject("connector", { ...look, z: line.z || 0, fromId: thing.id, toId: line.toId, toX: line.toX, toY: line.toY,
    toSide: line.toSide,
    toPart: line.toPart, toMiddle: line.toMiddle, fromEnd: "none", toEnd: line.toEnd || "arrow", frame: line.frame });
  Object.keys(second).filter(name => second[name] === undefined).forEach(name => delete second[name]);
  const first = { toId: thing.id, toX: null, toY: null, toSide: null, toPart: null, toMiddle: null, bends: null, textAt: null,
    toEnd: (line.fromEnd || "none") !== "none" && (line.toEnd ?? "arrow") === "none" ? "none" : line.toEnd || "arrow" };
  return { thing, second, changes: [changeFor(thing), changeFor(second),
    { id: line.id, set: Object.fromEntries(Object.entries(first).filter(([name, value]) =>
    value !== null || line[name] !== undefined)) }] };
}
