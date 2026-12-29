// A read scheme becomes things of the board that lie in one object "diagram", and a new text changes only what differs from the old one.
// Every thing remembers its name in the text (`node`): "n:" a thing, "g:" a group, "e:" a line; parts of other schemes have own prefixes.
import { layGraph, sizeOfNode, USUAL_LAYOUT } from "./graph_layout.mjs";
import { readScript } from "./graph_read.mjs";
import { themeOf } from "./graph_themes.mjs";
import { lookOfShape } from "./shape_names.mjs";
import { factsFields } from "./shape_facts.mjs";
import { DEFAULTS, newObjectId } from "./objects.mjs";
import { entityFields } from "./widget_entity.mjs";
import { layoutOf } from "./widgets.mjs";

export const SHEET = { side: 40, top: 76 };
const LOOK = ["color", "strokeColor", "textColor", "lineWidth", "stroke", "flipX"];
export const optionsOf = diagram => ({ way: diagram.way || "", nodeGap: diagram.nodeGap ?? USUAL_LAYOUT.nodeGap,
  layerGap: diagram.layerGap ?? USUAL_LAYOUT.layerGap, sameWidth: !!diagram.sameWidth, oneLine: !!diagram.oneLine,
    theme: themeOf(diagram) });

const lookFrom = node => Object.fromEntries(LOOK.filter(name => node[name] !== undefined && node[name] !== "")
  .map(name => [name, node[name]]));

function nodeItem(node, theme) {
  if (node.type === "entity") {
    return { node: `n:${node.key}`, type: "entity", fields: { ...entityFields({ text: node.text, rows: node.rows, columns: node.columns }),
      ...(theme.node.color && theme.label !== "Обычная" ? { color: theme.node.color } : {}), ...lookFrom(node) } };
  }
  const shape = node.shape || "rectangle";
  const text = String(node.text || "").slice(0, 5000);
  const tile = lookOfShape(shape);
  return { node: `n:${node.key}`, type: "shape", fields: { shape, text, ...theme.node, ...tile, ...(theme.shapes[shape] || {}),
    ...lookFrom(node),
    ...factsFields(node.facts), ...(node.units > 1 ? { units: node.units } : {}), ...(shape === "uml_class" ? { textSize: 15 } : {}),
      ...(node.stereotype === "end" || shape === "uml_state_end" || shape === "uml_state_start"
      ? { color: node.color || theme.edge.color || "black" } : {}) } };
}

// items: [{ node, type, fields, group, from, to }] with places counted from the corner of the scheme.
function modelItems(model, options) {
  const { theme } = options;
  const things = new Map([...model.nodes].map(([key, node]) => [key, nodeItem(node, theme)]));
  const sizes = new Map([...things].map(([key, { type, fields }]) => [key, type === "entity"
    ? { width: fields.width, height: fields.height }
    : sizeOfNode({ ...model.nodes.get(key), text: fields.text, shape: fields.shape, sections: fields.shape === "uml_class" })]));
  if (options.sameWidth) {
    const plain = [...sizes].filter(([key]) => !model.nodes.get(key).width && things.get(key).type === "shape");
    const width = Math.max(0, ...plain.map(([, size]) => size.width));
    plain.forEach(([key, size]) => sizes.set(key, { ...size, width }));
  }
  const plan = layGraph(model, sizes, { ...options, way: options.way || model.way || "down" });
  const [left, top] = [SHEET.side - plan.left, SHEET.top - plan.top];
  const moved = box => ({ x: Math.round(box.x + left), y: Math.round(box.y + top), width: box.width, height: box.height });
  const items = [...model.groups].map(([key, group]) => ({ node: `g:${key}`, type: "diagram", group: group.parent && `g:${group.parent}`,
    fields: { text: String(group.text || "").slice(0, 300), ...theme.group, ...lookFrom(group), ...moved(plan.boxes.get(key)) } }));
  things.forEach((item, key) => items.push({ ...item, group: model.nodes.get(key).group && `g:${model.nodes.get(key).group}`,
    fields: { ...item.fields, ...moved(plan.boxes.get(key)) } }));
  const endOf = key => (model.groups.has(key) ? `g:${key}` : `n:${key}`);
  for (const edge of model.edges) {
    const route = plan.routes.get(edge.key);
    if (!route || edge.isInvisible) {
      continue;
    }
    const isRow = [edge.fromRow, edge.toRow].some(row => row >= 0);
    const [first, second] = route.sides;
    items.push({ node: `e:${edge.key}`, type: "connector", group: "", from: endOf(edge.from), to: endOf(edge.to), fields: {
      style: "elbow", fromEnd: edge.fromEnd, toEnd: edge.toEnd, ...theme.edge, ...(edge.color ? { color: edge.color } : {}),
      ...(edge.lineWidth ? { lineWidth: edge.lineWidth } : {}), ...(edge.stroke ? { stroke: edge.stroke } : {}),
      ...(edge.label ? { text: edge.label.slice(0, 300) } : {}), ...(options.oneLine ? { oneLine: true } : {}),
      ...(edge.label && route.textAt !== null && !isRow ? { textAt: route.textAt } : {}),
      ...(edge.fromLabel ? { "cell.tfrom.text": edge.fromLabel, "cell.tfrom.at": 0.12 } : {}),
      ...(edge.toLabel ? { "cell.tto.text": edge.toLabel, "cell.tto.at": 0.88 } : {}),
      ...(isRow ? { ...(edge.fromRow >= 0 ? { fromPart: `r${edge.fromRow + 1}` } : {}),
        ...(edge.toRow >= 0 ? { toPart: `r${edge.toRow + 1}` } : {}) }
        : { ...(first ? { fromSide: first } : {}), ...(second ? { toSide: second } : {}),
          ...(route.bends ? { bends: route.bends.slice(0, 60).map((value, index) => Math.round(value + (index % 2 ? top : left))) }
            : {}) }) } });
  }
  return { items, width: Math.round(plan.right - plan.left + SHEET.side * 2), height: Math.round(plan.bottom - plan.top + SHEET.top
    + SHEET.side) };
}

const UNDER = ["sankey", "git"];   // here the things lie on the lines
const POINTS = { fromX: 0, toX: 0, fromY: 1, toY: 1 };

function planItems(plan) {
  const parts = plan.parts.map(({ node, type, fields }) => {
    if (!plan.isWidget) {
      return { node, type, group: "", fields };
    }
    const object = { type, ...DEFAULTS[type], ...fields, x: 0, y: 0 };
    const { width, height } = layoutOf(object, new Map());
    return { node, type, group: "", isWhole: true, fields: { ...fields, width: Math.round(width), height: Math.round(height) } };
  });
  const left = Math.min(0, ...parts.map(part => part.fields.x));
  const top = Math.min(0, ...parts.map(part => part.fields.y));
  const [shiftX, shiftY] = [SHEET.side - left, SHEET.top - top];
  const items = parts.map(part => ({ ...part, fields: { ...part.fields, x: part.fields.x + shiftX, y: part.fields.y + shiftY } }));
  const under = [];
  plan.lines.forEach(({ node, type, fields: { from, to, ...fields } }) => {
    const moved = { ...fields, ...(fields.bends ? { bends: fields.bends.map((value, index) => value + (index % 2 ? shiftY : shiftX)) }
      : {}) };
    Object.keys(POINTS).filter(name => Number.isFinite(moved[name])).forEach(name => {
      moved[name] = Math.round(moved[name] + (POINTS[name] ? shiftY : shiftX));
    });
    (UNDER.includes(plan.kind) ? under : items).push({ node, type, group: "", from, to, fields: Object.fromEntries(Object.entries(moved)
      .filter(([, value]) => value !== null && value !== "")) });
  });
  const right = Math.max(...items.filter(item => item.fields.width).map(item => item.fields.x + item.fields.width));
  const bottom = Math.max(...items.filter(item => item.fields.height).map(item => item.fields.y + item.fields.height), (plan.height || 0)
    + shiftY);
  return { items: [...under, ...items], width: right + SHEET.side, height: bottom + SHEET.side };
}

// The whole scheme as it should look: { read, items, width, height }.
export function sheetOf(script, language, options) {
  const read = readScript(script, language);
  const sheet = read.model ? modelItems(read.model, options) : planItems(read.plan);
  const title = read.title ? { title: read.title } : {};
  return { read, ...sheet, ...title, width: Math.max(260, Math.round(sheet.width)), height: Math.max(140, Math.round(sheet.height)) };
}

// ---------------------------------------------------------------- the things that belong to a scheme

// Everything in the scheme and in its groups, lines too.
export function insideOf(diagram, objects) {
  const holders = new Set([diagram.id]);
  const inside = new Map();
  for (let known = -1; known < inside.size;) {
    known = inside.size;
    for (const object of objects.values()) {
      if (object.frame && holders.has(object.frame) && !inside.has(object.id)) {
        inside.set(object.id, object);
        holders.add(object.id);
      }
    }
  }
  for (const object of objects.values()) {
    if (object.type === "connector" && inside.has(object.fromId) && inside.has(object.toId)) {
      inside.set(object.id, object);
    }
  }
  return inside;
}

// What a person drew into a scheme gets a name out of its number, the same one for everybody.
const PREFIX = { connector: "e", diagram: "g" };
export const nodeOf = object => object.node || `${PREFIX[object.type] || "n"}:s${object.id.slice(2, 8)}`;

// A sticky or a text laid into a scheme is told in the text as a plain thing and stays what it is.
const LOOSE = ["sticky", "text"];
export const fitsItem = (object, item) => object.type === item.type || (item.type === "shape" && LOOSE.includes(object.type));

const same = (first, second) => first === second || JSON.stringify(first) === JSON.stringify(second);
const insideWords = fields => JSON.stringify([fields.text, fields.chart, Object.entries(fields)
  .filter(([field]) => field.startsWith("cell."))
  .map(([field, value]) => (/\.(?:parent|column|row|after)$/.test(field) ? "" : value))]);
const isSameInside = (first, second) => insideWords(first) === insideWords(second);
const PLACE = ["x", "y", "width", "height", "bends", "fromSide", "toSide", "textAt", "fromX", "fromY", "toX", "toY"];

// Changes that turn the scheme on the board into the new sheet. before: the sheet of the text as it was; what a hand has painted or moved
// since then stays, unless the text itself says something else now. Places change only when things or lines were added or taken away.
export function changesFor(diagram, objects, sheet, { before = null, isLaid = false, makeId = newObjectId, z = diagram.z || 0 } = {}) {
  const known = new Map([...insideOf(diagram, objects).values()].map(object => [nodeOf(object), object]));
  const old = new Map((before?.items || []).map(item => [item.node, item]));
  const objectOf = item => (known.has(item.node) && fitsItem(known.get(item.node), item) ? known.get(item.node) : null);
  const ids = new Map(sheet.items.map(item => [item.node, objectOf(item)?.id || makeId()]));
  const isNewShape = isLaid || !before || sheet.items.length !== before.items.length || sheet.items.some(item => {
    const was = old.get(item.node);
    return !was || was.type !== item.type || was.from !== item.from || was.to !== item.to || was.group !== item.group
      || !same([was.fields.width, was.fields.height], [item.fields.width, item.fields.height]);
  });
  const changes = [];
  sheet.items.forEach((item, index) => {
    const object = objectOf(item);
    const isLoose = object && object.type !== item.type;
    const wanted = isLoose ? { text: item.fields.text, x: item.fields.x, y: item.fields.y } : { ...item.fields };
    for (const name of ["x", "fromX", "toX"].filter(field => field in wanted)) {
      wanted[name] += diagram.x;
    }
    for (const name of ["y", "fromY", "toY"].filter(field => field in wanted)) {
      wanted[name] += diagram.y;
    }
    if (wanted.bends) {
      wanted.bends = wanted.bends.map((value, place) => value + (place % 2 ? diagram.y : diagram.x));
    }
    if (item.from) {
      wanted.fromId = ids.get(item.from);
      wanted.toId = ids.get(item.to);
    }
    wanted.frame = item.group ? ids.get(item.group) : diagram.id;
    wanted.node = item.node;
    if (!object) {
      changes.push({ id: ids.get(item.node), set: { type: item.type, z: z + index + 1, ...wanted } });
      return;
    }
    const told = old.get(item.node)?.fields || {};
    const was = isLoose ? { text: told.text } : told;
    if (item.isWhole) {
      // Keys inside of a widget are new at every reading, so the widget is written whole, and only when its text says something else.
      if (isLaid || !before || !isSameInside(was, item.fields)) {
        const gone = Object.keys(object).filter(field => /^(?:cell|paint|style)\./.test(field) && !(field in wanted));
        changes.push({ id: object.id, set: { ...Object.fromEntries(gone.map(field => [field, null])), ...wanted } });
      }
      return;
    }
    const set = {};
    for (const field of new Set([...Object.keys(wanted), ...Object.keys(was), ...(isNewShape ? PLACE : [])])) {
      const value = wanted[field] ?? null;
      const isKept = PLACE.includes(field) ? !isNewShape || (isLoose && !(field in wanted)) : !["fromId", "toId", "frame",
        "node"].includes(field) && field in was
        && same(was[field], item.fields[field]);
      if (!isKept && !same(object[field] ?? null, value)) {
        set[field] = value;
      }
    }
    if (Object.keys(set).length) {
      changes.push({ id: object.id, set });
    }
  });
  const wantedNodes = new Set(sheet.items.map(item => item.node));
  // Only what the text told of goes with its row. A picture or a comment that somebody laid on the scheme was never in the text.
  known.forEach((object, node) => {
    const isTold = object.node || old.has(node) || (!before && ["shape", "connector", "diagram", "entity"].includes(object.type));
    if (isTold && (!wantedNodes.has(node) || object.id !== ids.get(node))) {
      changes.push({ id: object.id, set: { deleted: true } });
    }
  });
  const size = isNewShape ? { width: sheet.width, height: sheet.height } : {};
  return { changes, size: Object.fromEntries(Object.entries(size).filter(([field, value]) => diagram[field] !== value)), isNewShape };
}
