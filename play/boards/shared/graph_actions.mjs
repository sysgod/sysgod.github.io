// What is done with a whole scheme, the same for the page and for the service: make it, give it a new text, wrap ready things into one,
// take things out, let it go from its text. Every function returns changes [{ id, set }] and never writes by itself.
import { routeConnector, uniteBounds, turnedBounds } from "./geometry.mjs";
import { changesFor, insideOf, optionsOf, SHEET, sheetOf } from "./graph_build.mjs";
import { patchedScript, WRITERS } from "./graph_patch.mjs";
import { scriptGone, scriptOf, scriptSet } from "./graph_script.mjs";
import { themeOf } from "./graph_themes.mjs";
import { changeFor, createObject, isHidden } from "./objects.mjs";
import { lookOfShape } from "./shape_names.mjs";
import { carriedWith, shiftChanges } from "./layout.mjs";

export const OPTIONS = { way: "way", nodeGap: "nodeGap", layerGap: "layerGap", sameWidth: "sameWidth", oneLine: "oneLine", theme: "theme" };

// A new scheme out of a text: { diagram, changes }. Throws an Error with a sentence and a row when the text cannot be read.
export function makeScheme(script, { language = "", x = 0, y = 0, z = 1, title = "", ...options } = {}) {
  const draft = createObject("diagram", { x, y, z, ...Object.fromEntries(Object.keys(OPTIONS).filter(name => options[name] !== undefined)
    .map(name =>
    [name, options[name]])) });
  const sheet = sheetOf(script, language, optionsOf(draft));
  const { changes } = changesFor(draft, new Map([[draft.id, draft]]), sheet);
  const diagram = { ...draft, width: sheet.width, height: sheet.height, script, scriptKind: sheet.read.language, text: title || sheet.title
    || "Схема" };
  return { diagram, sheet, changes: [changeFor(diagram), ...changes] };
}

const schemes = new WeakMap();

// The sheet of the text a scheme holds, or null when it is not linked with a text or the text has a mistake.
export function sheetNow(diagram) {
  if (!scriptOf(diagram)) {
    return null;
  }
  if (!schemes.has(diagram)) {
    try {
      schemes.set(diagram, sheetOf(scriptOf(diagram), diagram.scriptKind || "", optionsOf(diagram)));
    } catch {
      schemes.set(diagram, null);
    }
  }
  return schemes.get(diagram);
}

// The text as the board shows the scheme now: { text, lost }.
export function textNow(diagram, objects) {
  const sheet = sheetNow(diagram);
  return sheet ? patchedScript(scriptOf(diagram), sheet, insideOf(diagram, objects)) : { text: scriptOf(diagram), lost: [] };
}

// The scheme after its text or its order has changed. What a hand has painted always stays. Places of the hand stay while only words
// change;
// a new thing or line lays the whole scheme anew, and so does isLaid.
export function changeScheme(diagram, objects, { script, language, isLaid = false, isStrict = false, ...options } = {}) {
  const given = Object.fromEntries(Object.keys(OPTIONS).filter(name => options[name] !== undefined).map(name => [name, options[name]]));
  const current = textNow(diagram, objects).text;
  const next = script ?? current;
  const wanted = { ...diagram, ...given };
  const sheet = sheetOf(next, language || diagram.scriptKind || "", optionsOf(wanted));
  const hasNewOrder = Object.keys(given).some(name => name !== "theme" && (diagram[name] || "") !== (given[name] || ""));
  // What stands on the board now is told by the current text: against it the new one is compared.
  let before = null;
  try {
    before = scriptOf(diagram) ? sheetOf(current, diagram.scriptKind || "", optionsOf(diagram)) : null;
  } catch {
    before = sheetNow(diagram);
  }
  // A row that cannot be read would take its things off the board: a new mistake is told instead.
  const known = new Set((before?.read.problems || []).map(problem => problem.text));
  const fresh = sheet.read.problems.filter(problem => !known.has(problem.text));
  if (isStrict && fresh.length) {
    throw new Error(fresh.slice(0, 5).map(({ line, text }) => `Строка ${line + 1}: ${text}`).join("; "));
  }
  const { changes, size } = changesFor(diagram, objects, sheet, { before, isLaid: isLaid || hasNewOrder });
  const set = { ...given, ...size };
  if (next !== scriptOf(diagram)) {
    Object.assign(set, scriptSet(scriptOf(diagram), next));
  }
  if (sheet.read.language !== diagram.scriptKind) {
    set.scriptKind = sheet.read.language;
  }
  if (sheet.title && before?.title && diagram.text === before.title && sheet.title !== before.title) {
    set.text = sheet.title;
  }
  const own = growParents(diagram, set, objects);
  return { sheet, changes: [...(Object.keys(set).length ? [{ id: diagram.id, set }] : []), ...changes, ...own] };
}

// A scheme that has grown keeps lying inside of the scheme or the frame around it.
function growParents(diagram, set, objects) {
  const holder = diagram.frame && objects.get(diagram.frame);
  if (!holder || !(set.width || set.height)) {
    return [];
  }
  const width = Math.max(holder.width, diagram.x + (set.width || diagram.width) + SHEET.side - holder.x);
  const height = Math.max(holder.height, diagram.y + (set.height || diagram.height) + SHEET.side - holder.y);
  return width > holder.width || height > holder.height
    ? [{ id: holder.id, set: { width: Math.round(width), height: Math.round(height) } }] : [];
}

export const freeScheme = (diagram, objects) => [{ id: diagram.id, set: { ...scriptGone, scriptKind: null } },
  ...[...insideOf(diagram, objects).values()].filter(object => object.node).map(object => ({ id: object.id, set: { node: null } }))];

// Ready things of the board become one scheme with things inside; lines between them go with them.
export function wrapThings(things, objects, { title = "Схема", z = 0 } = {}) {
  const ids = new Set(things.map(object => object.id));
  const lines = [...objects.values()].filter(object => object.type === "connector" && ids.has(object.fromId) && ids.has(object.toId));
  const solid = things.filter(object => Number.isFinite(object.x) && !["frame", "comment", "reply", "connector"].includes(object.type)
    && !isHidden(object, objects));
  const box = uniteBounds([...solid.map(turnedBounds), ...lines.map(line => boundsOfLine(line, objects)).filter(Boolean)]);
  if (!solid.length || !box) {
    throw new Error("Выберите фигуры, которые станут схемой");
  }
  const holder = solid.every(object => object.frame === solid[0].frame) ? solid[0].frame : "";
  const diagram = createObject("diagram", { x: Math.round(box.x - SHEET.side), y: Math.round(box.y - SHEET.top),
    width: Math.round(box.width + SHEET.side * 2),
    height: Math.round(box.height + SHEET.top + SHEET.side), text: title, z, ...(holder ? { frame: holder } : {}) });
  const outer = solid.filter(object => !ids.has(object.frame));
  const told = scriptOfThings(outer, lines);
  Object.assign(diagram, told.fields);
  return { diagram, changes: [changeFor(diagram),
    ...outer.map(object => ({ id: object.id, set: { frame: diagram.id, ...told.names.get(object.id) } })),
    ...lines.filter(line => told.names.has(line.id)).map(line => ({ id: line.id, set: told.names.get(line.id) }))] };
}

const TOLD_AS_NODE = ["shape", "sticky", "text", "entity"];

// The first text of a scheme made of ready things, and the name in it of everything told there. Things that a text cannot tell of
// (a table, a scheme in a scheme, a pool) leave the new scheme without a text.
function scriptOfThings(things, lines) {
  const nothing = { fields: {}, names: new Map() };
  if (!things.every(object => TOLD_AS_NODE.includes(object.type))) {
    return nothing;
  }
  const keys = new Map(things.map((object, index) => [object.id, `n${index + 1}`]));
  const known = lines.filter(line => keys.has(line.fromId) && keys.has(line.toId));
  const words = object => ({ key: keys.get(object.id), text: String(object.text || " "), shape: object.shape || "rounded" });
  const script = ["flowchart LR", ...things.map(object => `  ${WRITERS.flow.node(words(object))[0]}`),
    ...known.map(line => `  ${WRITERS.flow.edge({ from: keys.get(line.fromId), to: keys.get(line.toId), label: line.text || "", fromEnd: line.fromEnd,
      toEnd: line.toEnd, stroke: line.stroke, lineWidth: line.lineWidth })}`)].join("\n");
  try {
    const { read: { model, problems } } = sheetOf(script, "mermaid", optionsOf({}));
    if (problems.length || model.nodes.size !== things.length || model.edges.length !== known.length) {
      return nothing;
    }
    return { fields: { script, scriptKind: "mermaid" },
      names: new Map([...things.map(object => [object.id, { node: `n:${keys.get(object.id)}` }]),
      ...known.map((line, index) => [line.id, { node: `e:${model.edges[index].key}` }])]) };
  } catch {
    return nothing;
  }
}

function boundsOfLine(line, objects) {
  try {
    const { points } = routeConnector(line, objects);
    const [xs, ys] = [points.map(point => point[0]), points.map(point => point[1])];
    return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  } catch {
    return null;
  }
}

// Things go out of their scheme and stand to the right of it. A thing out of the scheme is no longer told in its text.
export function takeOut(things, objects) {
  const changes = [];
  let shift = 0;
  for (const object of things.filter(entry => entry.frame && objects.get(entry.frame)?.type === "diagram")) {
    let top = objects.get(object.frame);
    while (top.frame && objects.get(top.frame)?.type === "diagram") {
      top = objects.get(top.frame);
    }
    const target = { x: top.x + top.width + 60, y: top.y + shift };
    shift += (object.height || 80) + 30;
    const carried = carriedWith([object.id], objects);
    shiftChanges(carried, Math.round(target.x - object.x), Math.round(target.y - object.y), objects)
      .forEach(change => changes.push(change));
    changes.push({ id: object.id, set: { frame: top.frame || null, node: null } });
  }
  return changes;
}

// Which row of the text tells about which thing: { rowOf: Map(node -> row), nodesAt(row) -> [node] }.
export function rowsOfSheet({ read: { model, plan } }) {
  const rowOf = new Map();
  if (model) {
    model.nodes.forEach((node, key) => rowOf.set(`n:${key}`, node.line));
    model.groups.forEach((group, key) => rowOf.set(`g:${key}`, group.line));
    model.edges.forEach(edge => rowOf.set(`e:${edge.key}`, edge.line));
  } else {
    plan.places?.forEach(({ line }, node) => rowOf.set(node, line));
  }
  return { rowOf, nodesAt: row => [...rowOf].filter(([, line]) => line === row).map(([node]) => node) };
}

// A theme over things that have no text: every shape, line and group inside takes its look.
export function paintScheme(diagram, objects, theme) {
  const look = themeOf({ theme });
  const changes = [{ id: diagram.id, set: { theme } }];
  for (const object of insideOf(diagram, objects).values()) {
    const wanted = object.type === "connector" ? look.edge : object.type === "diagram" ? look.group
      : object.type === "shape" ? { ...look.node, ...lookOfShape(object.shape), ...(look.shapes[object.shape] || {}) }
        : object.type === "entity" ? { color: look.node.color } : null;
    if (wanted && !object.locked) {
      const cleared = ["strokeColor", "textColor", "font", "stroke"].filter(name => object[name] !== undefined).map(name => [name, null]);
      changes.push({ id: object.id, set: { ...Object.fromEntries(cleared), ...wanted } });
    }
  }
  return changes;
}
