// Edits on the board go back into the text. Only the rows that say something else now are written anew, remarks and the order stay. The
// text is counted from the scheme whenever somebody looks at it, so a hand on the board never fights with a hand in the text.
import { fitsItem, nodeOf } from "./graph_build.mjs";
import { classParts } from "./mermaid_kinds.mjs";
import { writeCross, writeGantt, writeKanban, writeMind, writePie } from "./mermaid_charts.mjs";
import { FLOW_FORM } from "./mermaid_flow.mjs";
import { entityRows } from "./widget_entity.mjs";

const oneRow = words => String(words ?? "").replace(/\r?\n/g, "<br/>");
const inQuotes = words => `"${oneRow(words).replace(/"/g, "#quot;")}"`;
// Plain words stand without quotes, as a person writes them.
const inFlow = words => (/^[\p{L}\p{N}](?:[\p{L}\p{N} ._-]*[\p{L}\p{N}])?$/u.test(words) && !/\bend\b|--/i.test(words) ? words
  : inQuotes(words));
const plain = words => oneRow(words).replace(/[;]/g, ",");
const wordKey = key => (/^[\p{L}\p{N}_.-]+$/u.test(key) ? key : key.replace(/[^\p{L}\p{N}_]+/gu, "_"));

// ---------------------------------------------------------------- one row of each language

function flowArrow({ fromEnd, toEnd, stroke, lineWidth, label }) {
  const start = { arrow: "<", circle_open: "o", bar: "x", triangle: "<", circle: "o" }[fromEnd] || "";
  const end = { none: "", circle_open: "o", bar: "x", circle: "o" }[toEnd] ?? ">";
  const body = stroke === "dash" || stroke === "dot" ? "-.-" : lineWidth >= 5 ? (end ? "==" : "===") : end || start ? "--" : "---";
  return `${start}${body}${end}${label ? `|${inFlow(label)}|` : ""}`;
}

const classEnd = (kind, isLeft) => ({ triangle_open: isLeft ? "<|" : "|>", triangle: isLeft ? "<|" : "|>", diamond: "*", diamond_open: "o",
  arrow: isLeft ? "<" : ">", circle_open: "()", circle: "()" }[kind] || "");
const crow = (kind, isLeft) => ({ one_zero: isLeft ? "|o" : "o|", crow_zero: isLeft ? "}o" : "o{", crow_one: isLeft ? "}|" : "|{",
  crow: isLeft ? "}o" : "o{" }[kind]
  || "||");
const looksOf = ({ color, strokeColor, textColor }) => [color && `fill:${color}`, strokeColor && `stroke:${strokeColor}`, textColor
  && `color:${textColor}`]
  .filter(Boolean).join(",");
const plantArrow = ({ fromEnd, toEnd, stroke, lineWidth }) =>
    `${{ arrow: "<", triangle_open: "<|", diamond: "*", diamond_open: "o" }[fromEnd] || ""}${
  stroke === "dash" ? ".." : lineWidth >= 5 ? "==" : "--"}${
  { arrow: ">", triangle: ">", triangle_open: "|>", diamond: "*", diamond_open: "o" }[toEnd] || ""}`;
const PLANT_WORD = { actor: "actor", uml_usecase: "usecase", component: "component", cylinder: "database", cloud: "cloud", uml_node: "node",
  package: "folder", interface: "interface", uml_artifact: "artifact", rounded: "card", hexagon: "hexagon", document: "file",
    documents: "collections" };
const tail = label => (label ? ` : ${plain(label)}` : "");

function classBlock({ key, text }) {
  const { title, stereotype, members } = classParts(text);
  return [`class ${key}${title && title !== key ? `[${inQuotes(title)}]` : ""}${stereotype || members.length ? " {" : ""}`,
    ...(stereotype ? [`  <<${stereotype}>>`] : []), ...members.map(member => `  ${member}`), ...(stereotype || members.length ? ["}"]
      : [])];
}
const erRows = rows => rows.map(([name, type, keys]) =>
  `  ${wordKey(type || "text")} ${wordKey(name)}${[...String(keys || "").matchAll(/PK|FK|UK/g)].length
  ? ` ${[...String(keys).matchAll(/PK|FK|UK/g)].map(([word]) => word).join(", ")}` : ""}`);

const FLOW = {
  node: ({ key, text, shape }) => {
    const [open, close] = FLOW_FORM[shape] || (text === key ? ["", ""] : FLOW_FORM.rectangle);
    return [`${key}${open ? `${open}${inFlow(text)}${close}` : ""}`];
  },
  edge: edge => `${edge.from} ${flowArrow(edge)} ${edge.to}`,
  group: ({ key, text }) => [`subgraph ${key}[${inFlow(text)}]`, "end"], look: (key, fields) => `style ${key} ${looksOf(fields)}`,
  isLook: (row, key) => row.trim().startsWith(`style ${key} `), hasInline: true,
};
const STATE_POINT = /^(?:start|end)(?:_|$)/;
export const WRITERS = {
  flow: FLOW,
  block: { ...FLOW, group: ({ key, text }) => [`block:${key}[${inQuotes(text)}]`, "end"], hasInline: false },
  state: { node: ({ key, text }) => (text === key ? [key] : [`state ${inQuotes(text)} as ${key}`]), edge: ({ from, to, label }) =>
    `${STATE_POINT.test(from) ? "[*]" : from} --> ${STATE_POINT.test(to) ? "[*]" : to}${tail(label)}`,
  group: ({ key, text }) => [`state ${inQuotes(text)} as ${key} {`, "}"] },
  class: { node: classBlock, edge: ({ from, to, fromEnd, toEnd, stroke, label, fromLabel, toLabel }) =>
      `${from} ${fromLabel ? `"${fromLabel}" ` : ""}${
    classEnd(fromEnd, true)}${stroke === "dash" ? ".." : "--"}${classEnd(toEnd, false)} ${toLabel ? `"${toLabel}" ` : ""}${to}${
    tail(label)}`,
  group: ({ key }) => [`namespace ${wordKey(key)} {`, "}"], isBlock: true },
  er: { node: ({ key, text, rows = [] }) => [`${key}${text && text !== key ? `[${inQuotes(text)}]` : ""} {`, ...erRows(rows), "}"],
    edge: ({ from, to, fromEnd, toEnd, stroke, label }) =>
        `${from} ${crow(fromEnd, true)}${stroke === "dash" ? ".." : "--"}${crow(toEnd, false)} ${to} : ${
      inQuotes(label || "")}`, isBlock: true },
  c4: { node: ({ key, text }) => [`System(${key}, ${inQuotes(text.replace(/^☺ /, ""))})`], edge: ({ from, to, label }) =>
    `Rel(${from}, ${to}, ${inQuotes(label || "связь")})` },
  component: { node: ({ key, text, shape }) =>
    [`${PLANT_WORD[shape] || "rectangle"} "${String(text).replace(/\n/g, "\\n").replace(/"/g, "'")}" as ${key}`],
    edge: edge => `${edge.from} ${plantArrow(edge)} ${edge.to}${tail(edge.label)}`,
    group: ({ key, text }) => [`package "${oneRow(text)}" as ${key} {`, "}"], last: /^@end/ },
  arrows: { node: ({ text, shape }) => [`${{ diamond: "{", ellipse: "(", rectangle: "[", cylinder: "[(" }[shape] || ""}`
      + `${oneRow(text).replace(/<br\/>/g, " ")}${
    { diamond: "}", ellipse: ")", rectangle: "]", cylinder: ")]" }[shape] || ""}`], edge: ({ fromText, toText, fromEnd, toEnd, label }) =>
    `${fromText} ${fromEnd === "arrow" ? "<->" : toEnd === "none" ? "--" : "->"} ${toText}${label ? `: ${plain(label)}` : ""}`,
      hasInline: true },
};
const WIDGETS = { mindmap: writeMind, pie: writePie, xychart: writeCross, gantt: writeGantt, kanban: writeKanban };

// ---------------------------------------------------------------- what is another one on the board now

const textOf = object => String(object?.text ?? "");
const isPlainThing = object => ["shape", "sticky", "text", "entity"].includes(object.type);
const COLORS = ["color", "strokeColor", "textColor"];

function differences(sheet, inside) {
  const live = new Map([...inside.values()].map(object => [nodeOf(object), object]));
  const byId = new Map([...inside.values()].map(object => [object.id, nodeOf(object)]));
  const items = new Map(sheet.items.map(item => [item.node, item]));
  const found = { live, byId, changed: new Map(), gone: new Set(), added: [] };
  for (const [node, item] of items) {
    const object = live.get(node);
    if (!object || !fitsItem(object, item)) {
      found.gone.add(node);
      continue;
    }
    if (item.type === "connector") {
      const isMoved = item.from && (byId.get(object.fromId) !== item.from || byId.get(object.toId) !== item.to);
      const looks = ["fromEnd", "toEnd", "stroke"].some(field => (object[field] || "") !== (item.fields[field] || ""));
      if (isMoved || looks || textOf(object) !== textOf(item.fields)) {
        found.changed.set(node, object);
      }
    } else {
      const isRows = item.type === "entity" && JSON.stringify(entityRows(object)) !== JSON.stringify(entityRows({ type: "entity",
        ...item.fields }));
      const isLoose = object.type !== item.type;
      const isPainted = !isLoose && item.type !== "entity" && COLORS.some(field => (object[field] || "") !== (item.fields[field] || ""));
      if (textOf(object) !== textOf(item.fields) || isRows || isPainted || (!isLoose && (object.shape || "") !== (item.fields.shape
          || ""))) {
        found.changed.set(node, object);
      }
    }
  }
  for (const [node, object] of live) {
    if (!items.has(node) && (isPlainThing(object) || object.type === "diagram" || (object.type === "connector" && byId.has(object.fromId)
        && byId.has(object.toId)))) {
      found.added.push(object);
    }
  }
  return found;
}

// Words of one row put in the place of the old ones. null when they are not there word for word.
function replacedWords(row, before, after) {
  for (const old of [oneRow(before), String(before)]) {
    const at = old ? row.lastIndexOf(old) : -1;
    if (at >= 0) {
      return row.slice(0, at) + oneRow(after) + row.slice(at + old.length);
    }
  }
  return null;
}

const indentOf = row => row.match(/^\s*/)[0];
const keyOf = node => node.slice(2);

// Things joined by lines. Returns { text, lost } where lost = words about what this language cannot say.
function patchModel(script, sheet, found) {
  const { read: { model, kind } } = sheet;
  const writer = WRITERS[kind];
  const rows = script.replace(/\r/g, "").split("\n");
  const lost = [];
  const nodeText = new Map();
  const describe = (node, object) => {
    const known = model.nodes.get(keyOf(node));
    return { ...known, key: keyOf(node), text: textOf(object), shape: object.shape || (object.type === "entity" ? "" : "rounded"),
      ...(object.type === "entity" ? { rows: entityRows(object) } : {}) };
  };
  for (const [node, object] of found.live) {
    if (/^[ng]:/.test(node)) {
      nodeText.set(node, textOf(object));
    }
  }
  const labelOfEnd = node => (node ? nodeText.get(node) || keyOf(node) : "");
  const edgeOf = (object, known = {}) => {
    const [from, to] = [found.byId.get(object.fromId), found.byId.get(object.toId)];
    return { ...known, from: keyOf(from), to: keyOf(to), fromText: labelOfEnd(from), toText: labelOfEnd(to), label: textOf(object),
      fromEnd: object.fromEnd || "none",
      toEnd: object.toEnd || "arrow", stroke: object.stroke || "", lineWidth: object.lineWidth || 0 };
  };
  const wordsWere = node => textOf(sheet.items.find(item => item.node === node)?.fields);
  // Rows that have to be written anew, and what they told before.
  const touched = new Set();
  const goneThings = new Set([...found.gone].filter(node => /^[ng]:/.test(node)).map(keyOf));
  const edges = model.edges.map(edge => ({ edge, node: `e:${edge.key}`, isGone: found.gone.has(`e:${edge.key}`) || goneThings.has(edge.from)
    || goneThings.has(edge.to), now: found.changed.get(`e:${edge.key}`) }));
  edges.filter(entry => entry.isGone || entry.now).forEach(entry => touched.add(entry.edge.line));
  const drops = new Set();
  const replaced = new Map();
  const extra = [];
  const paint = [];
  for (const [node, object] of found.changed) {
    if (node.startsWith("e:")) {
      continue;
    }
    const key = keyOf(node);
    const group = node.startsWith("g:") && model.groups.get(key);
    const known = group || model.nodes.get(key);
    const isSaid = textOf(object) !== wordsWere(node) || (object.shape || "") !== (sheet.items.find(item => item.node === node)
      .fields.shape || "")
      || (object.type === "entity" && writer);
    if (isSaid && known.isNote) {
      const row = replacedWords(rows[known.line], wordsWere(node), textOf(object));
      row === null ? lost.push(`слова заметки «${textOf(object).slice(0, 40)}»`) : replaced.set(known.line, row);
    } else if (isSaid && writer?.isBlock && !group) {
      const first = known.isTold || known.end !== undefined ? known.line : -1;
      const isOwnRow = first >= 0 && !model.edges.some(edge => edge.line === first);
      const block = writer.node(describe(node, object));
      if (isOwnRow) {
        for (let line = first; line <= (known.end ?? first); line++) {
          drops.add(line);
        }
        replaced.set(first, block.map(row => indentOf(rows[first]) + row).join("\n"));
        drops.delete(first);
      } else {
        extra.push(...block);
      }
      known.own.forEach(line => line !== first && drops.add(line));
    } else if (isSaid && writer && !group) {
      touched.add(known.line);
      // Among plain arrows the words of a thing are its name: every row that names it changes.
      edges.filter(({ edge }) => kind === "arrows" && [edge.from, edge.to].includes(key)).forEach(({ edge }) => touched.add(edge.line));
      known.own.filter(line => line !== known.line).forEach(line => drops.add(line));
    } else if (isSaid) {
      const line = known.line;
      const current = replaced.get(line) ?? rows[line];
      const row = replacedWords(current, wordsWere(node), textOf(object));
      if (row !== null) {
        replaced.set(line, row);
      } else if (group && writer?.group) {
        replaced.set(line, indentOf(rows[line]) + writer.group({ key, text: textOf(object) })[0]);
      } else {
        lost.push(`слова «${textOf(object).slice(0, 40)}»`);
      }
    }
    if (writer?.look && COLORS.some(field => (object[field] || "") !== (sheet.items.find(item => item.node === node).fields[field]
        || ""))) {
      paint.push([key, object]);
    }
  }
  for (const key of goneThings) {
    const known = model.nodes.get(key) || model.groups.get(key);
    if (model.groups.has(key)) {
      drops.add(known.line);
      if (Number.isFinite(known.end) && known.end !== known.line) {
        drops.add(known.end);
      }
      continue;
    }
    touched.add(known.line);
    known.own.forEach(line => drops.add(line));
    if (writer?.isBlock) {
      for (let line = known.line; line <= (known.end ?? known.line); line++) {
        if (!model.edges.some(edge => edge.line === line)) {
          drops.add(line);
        }
      }
    }
  }
  if (!writer && (touched.size || found.added.length)) {
    patchWordsOnly({ rows, edges, goneThings, model, replaced, drops, lost });
    found.added.length && lost.push(`${found.added.length} новых фигур и связей: в этом виде их пишут только в тексте`);
    touched.clear();
  }
  // Told in a row = the things that have their words there and the lines that start there.
  const looked = new Set();
  const result = [];
  rows.forEach((row, line) => {
    if (drops.has(line) && !replaced.has(line)) {
      return;
    }
    if (!touched.has(line) || replaced.has(line)) {
      result.push(replaced.get(line) ?? row);
      return;
    }
    const indent = indentOf(row);
    const told = [...model.nodes.values()].filter(node => node.line === line && !goneThings.has(node.key)
      && !(kind === "state" && STATE_POINT.test(node.key)));
    const here = edges.filter(entry => entry.edge.line === line && !entry.isGone);
    const spelled = new Map(told.filter(node => node.isTold || writer.hasInline).map(node => {
      const object = found.live.get(`n:${node.key}`);
      return [node.key, object ? writer.node(describe(`n:${node.key}`, object)) : [node.key]];
    }));
    const inline = key => {
      const words = writer.hasInline && kind !== "arrows" && !looked.has(key) && spelled.get(key);
      looked.add(key);
      return words ? words[0] : key;
    };
    const lines = here.map(({ edge, node, now }) => {
      const object = now || found.live.get(node);
      const fields = object ? edgeOf(object, edge) : { ...edge };
      if (kind === "arrows") {
        const form = key => spelled.get(key)?.[0] || nodeText.get(`n:${key}`) || key;
        return writer.edge({ ...fields, fromText: form(fields.from), toText: form(fields.to) });
      }
      return writer.edge(writer.hasInline ? { ...fields, from: inline(fields.from), to: inline(fields.to) } : fields);
    });
    const inLines = new Set(here.flatMap(({ edge, node, now }) => {
      const object = now || found.live.get(node);
      return object ? [keyOf(found.byId.get(object.fromId)), keyOf(found.byId.get(object.toId))] : [edge.from, edge.to];
    }));
    const alone = told.filter(node => (node.isTold || !here.length) && spelled.has(node.key)
      && !(writer.hasInline && inLines.has(node.key)))
      .flatMap(node => spelled.get(node.key));
    result.push(...[...alone, ...lines].map(entry => indent + entry));
  });
  addNew({ result, extra, found, writer, describe, edgeOf, paint, model, kind, lost });
  return { text: result.join("\n"), lost };
}

// Languages without a writer of rows: words are replaced where they stand, whole rows go.
function patchWordsOnly({ rows, edges, goneThings, model, replaced, drops, lost }) {
  for (const { edge, isGone, now } of edges) {
    const isAlone = edges.filter(entry => entry.edge.line === edge.line && !entry.isGone).length === 0;
    if (isGone && isAlone) {
      drops.add(edge.line);
    } else if (now) {
      const row = edge.label ? replacedWords(replaced.get(edge.line) ?? rows[edge.line], edge.label.replace(/^«|»$/g, ""), textOf(now)
        .replace(/^«|»$/g, "")) : null;
      row === null ? lost.push(`подпись «${textOf(now).slice(0, 40)}»`) : replaced.set(edge.line, row);
    }
  }
  for (const key of goneThings) {
    const known = model.nodes.get(key);
    for (let line = known?.line ?? 0; known && line <= (known.end ?? known.line); line++) {
      if (!model.edges.some(edge => edge.line === line && !goneThings.has(edge.from) && !goneThings.has(edge.to))) {
        drops.add(line);
      }
    }
  }
}

function addNew({ result, extra, found, writer, describe, edgeOf, paint, model, kind, lost }) {
  if (!writer) {
    return;
  }
  const inner = result.findLast(row => row.trim() && !/^(?:end|\}|```|@end\w*)$/i.test(row.trim())) || "";
  const indent = kind === "arrows" ? "" : indentOf(inner) || "  ";
  const added = [...extra];
  const things = found.added.filter(object => object.type !== "connector" && object.type !== "diagram");
  const groups = found.added.filter(object => object.type === "diagram");
  const inGroup = new Map();
  const put = (object, rows) => {
    const holder = object.frame && found.byId.get(object.frame);
    const known = holder?.startsWith("g:") && [...groups, ...found.live.values()].find(group => nodeOf(group) === holder);
    known ? inGroup.set(holder, [...(inGroup.get(holder) || []), ...rows]) : added.push(...rows);
  };
  things.forEach(object => put(object, writer.node(describe(nodeOf(object), object))));
  for (const [holder, rows] of [...inGroup]) {
    const known = model.groups.get(keyOf(holder));
    if (known && writer.group) {
      const text = result.join("\n").split("\n");
      const open = text.findIndex(row => row.includes(known.key) && /subgraph|state|namespace|block:|package|\{/.test(row));
      open >= 0 ? text.splice(open + 1, 0, ...rows.map(row => `${indentOf(text[open])}  ${row}`)) : added.push(...rows);
      result.splice(0, result.length, ...text);
      inGroup.delete(holder);
    }
  }
  for (const group of groups) {
    if (!writer.group) {
      lost.push(`группу «${textOf(group).slice(0, 40)}»`);
      added.push(...(inGroup.get(nodeOf(group)) || []));
      continue;
    }
    const [open, close] = writer.group({ key: keyOf(nodeOf(group)), text: textOf(group) || "Группа" });
    added.push(open, ...(inGroup.get(nodeOf(group)) || []).map(row => `  ${row}`), close);
  }
  found.added.filter(object => object.type === "connector").forEach(object => added.push(writer.edge(edgeOf(object))));
  for (const [key, object] of paint) {
    const at = result.findIndex(row => writer.isLook(row, key));
    const row = writer.look(key, Object.fromEntries(COLORS.map(field => [field, hexOf(object[field])])));
    if (at >= 0) {
      result[at] = indentOf(result[at]) + row;
    } else if (!row.endsWith(" ")) {
      added.push(row);
    }
  }
  things.filter(object => writer.look && object.color && object.color !== "white" && hexOf(object.color))
    .forEach(object => added.push(writer.look(keyOf(nodeOf(object)), { color: hexOf(object.color) })));
  if (added.length) {
    let end = result.length;
    while (end > 0 && (!result[end - 1].trim() || /^(?:```|~~~|@end\w*)$/.test(result[end - 1].trim()))) {
      end -= 1;
    }
    result.splice(end, 0, ...added.map(row => indent + row));
  }
}

const HEX_OF = { white: "#ffffff", black: "#343a40", gray: "#e9ecef", red: "#ffc9c9", orange: "#ffd8a8", yellow: "#ffec99",
  green: "#b2f2bb", teal: "#96f2d7",
  blue: "#a5d8ff", violet: "#d0bfff", pink: "#fcc2d7" };
const hexOf = color => (!color ? "" : color.startsWith("#") ? color : HEX_OF[color] || "");

function patchPlan(script, sheet, found) {
  const { plan, language } = sheet.read;
  const rows = script.replace(/\r/g, "").split("\n");
  const lost = [];
  if (plan.isWidget) {
    const object = found.live.get("w");
    const written = object && WIDGETS[plan.kind];
    if (!written || language === "plantuml") {
      return { text: script, lost: written ? ["правки внутри: этот вид PlantUML меняют в тексте"] : [] };
    }
    const [before, after] = [written({ type: object.type, ...sheet.items[0].fields }, plan.title), written(object, plan.title)];
    return { text: before === after ? script : after, lost };
  }
  const drops = new Set();
  for (const [node, object] of found.changed) {
    const place = plan.places.get(node);
    const words = textOf(object).replace(/^\d+\. /, "").replace(/^\w+ (?=.*)/, whole => (node.startsWith("b:") ? "" : whole));
    const was = place && String(place.words ?? "");
    if (!place || was === words) {
      continue;
    }
    const row = replacedWords(rows[place.line], was, words);
    if (row !== null) {
      rows[place.line] = row;
    } else if (!was && /^m:/.test(node)) {
      rows[place.line] = `${rows[place.line].replace(/\s*:?\s*$/, "")}: ${oneRow(words)}`;
    } else {
      lost.push(`слова «${words.slice(0, 40)}»`);
    }
  }
  for (const node of found.gone) {
    const place = plan.places.get(node);
    if (place && !/^[pwq]:/.test(node)) {
      drops.add(place.line);
    } else if (place && plan.kind === "sequence" && node.startsWith("p:")) {
      const [, key] = node.split(/:(.*)/s);
      rows.forEach((row, line) => {
        const said = row.trim();
        if (line === place.line || said.startsWith(`${key}-`)
            || new RegExp(`(?:>>|->|-\\)|-x)\\s*[+-]?${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(?::|$)`).test(said)) {
          drops.add(line);
        }
      });
    }
  }
  if (found.added.length) {
    lost.push(`${found.added.length} новых фигур и связей: в этом виде их пишут только в тексте`);
  }
  return { text: rows.filter((_, line) => !drops.has(line)).join("\n"), lost };
}

// The text of a scheme as the board shows it now: { text, lost: [what this language cannot say] }. sheet = sheetOf(script), inside = the
// things in the scheme (insideOf of graph_build.mjs).
export function patchedScript(script, sheet, inside) {
  const found = differences(sheet, inside);
  const isWidget = !!sheet.read.plan?.isWidget;
  if (!isWidget && !found.changed.size && !found.gone.size && !found.added.length) {
    return { text: script, lost: [] };
  }
  return sheet.read.model ? patchModel(script, sheet, found) : patchPlan(script, sheet, found);
}
