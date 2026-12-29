// A scheme out of a table (CSV): with the rules of draw.io in the rows that begin with "#", or simply by the names of the columns.
//   # label: %name%\n%role%      # style: shape=ellipse;fillColor=%color%     # connect: {"from":"boss","to":"id","label":"leads"}
//   # parent: team                # layout: horizontalflow
import { shapeNamed } from "./shape_names.mjs";
import { delimiterOf, parseCsv } from "./csv.mjs";
import { plainColor, GraphModel } from "./graph_model.mjs";

const COLUMN = { id: /^(?:id|key|№|номер|ключ)$/i, name: /^(?:name|label|title|text|имя|название|текст|заголовок)$/i,
  links: /^(?:refs?|links?|to|next|manager|boss|depends(?: ?on)?|связи|связь|куда|дальше|начальник|зависит(?: от)?)$/i,
  group: /^(?:group|parent|team|lane|department|группа|отдел|команда|раздел)$/i, shape: /^(?:shape|type|фигура|вид|тип)$/i,
  color: /^(?:fill|colou?r|цвет)$/i };
const INNER = /^(?:connector|connectors)$/;

const rulesIn = rows => {
  const rules = { connect: [] };
  for (const row of rows) {
    const [, name, value] = row.match(/^#\s*([a-z]+)\s*:\s*(.*)$/i) || [];
    if (!name) {
      continue;
    }
    if (name.toLowerCase() === "connect") {
      try {
        rules.connect.push(JSON.parse(value));
      } catch {
        rules.problem = `правило connect написано не в виде JSON: ${value.slice(0, 60)}`;
      }
    } else {
      rules[name.toLowerCase()] = value.trim();
    }
  }
  return rules;
};

function opened(text) {
  const rows = String(text).replace(/\r/g, "").split("\n");
  const first = rows.findIndex(row => row.trim() && !row.startsWith("#"));
  return { rules: rulesIn(rows.filter(row => row.startsWith("#"))), first, body: rows.slice(Math.max(0, first)).join("\n") };
}

export function isCsvDiagram(text) {
  const { rules, first, body } = opened(text);
  if (first < 0) {
    return false;
  }
  if (rules.connect.length || rules.label || rules.style) {
    return true;
  }
  const head = body.split("\n", 1)[0];
  const names = head.split(/[,;\t]/).map(name => name.trim().replace(/^"|"$/g, ""));
  return names.length > 2 && body.split("\n").length > 1 && names.some(name => COLUMN.name.test(name))
    && names.some(name => COLUMN.links.test(name));
}

const filled = (template, row) => String(template).replace(/%([^%\s]+)%/g, (_, name) => row[name] ?? "").replace(/<br\s*\/?>/gi, "\n")
  .replace(/\\n/g, "\n")
  .replace(/<\/?[a-z][^>]*>/gi, "").trim();
const styleOf = text => Object.fromEntries(String(text || "").split(";").filter(Boolean)
  .map(part => (part.includes("=") ? [part.slice(0, part.indexOf("=")).trim(),
  part.slice(part.indexOf("=") + 1).trim()] : [part.trim(), "1"])));

function lookFrom(text) {
  const style = styleOf(text);
  const bare = Object.keys(style).find(name => style[name] === "1" && shapeNamed(name));
  const shape = shapeNamed(style.shape || "") || (style.rounded === "1" ? "rounded" : bare ? shapeNamed(bare) : "");
  return { shape: shape || undefined, color: plainColor(style.fillColor) || undefined, strokeColor: plainColor(style.strokeColor)
    || undefined,
    textColor: plainColor(style.fontColor) || undefined };
}

export function parseCsvDiagram(text) {
  const { rules, first, body } = opened(text);
  const model = new GraphModel("csv", "csv");
  rules.problem && model.problem(0, rules.problem);
  const [head = [], ...rows] = parseCsv(body, delimiterOf(body));
  const names = head.map(name => name.trim());
  const column = (kind, given) => given || names.find(name => COLUMN[kind].test(name)) || "";
  const columns = { id: column("id"), name: column("name"), group: column("group", rules.parent && rules.parent !== "-" ? rules.parent
    : ""), shape: column("shape"),
    color: column("color") };
  model.way = /horizontal/.test(rules.layout || "") ? "right" : "down";
  const table = rows.filter(row => row.some(cell => cell.trim()))
    .map((row, index) => ({ line: first + 1 + index, values: Object.fromEntries(names.map((name, place) =>
    [name, (row[place] ?? "").trim()])) }));
  const ignored = new Set(String(rules.ignore || "").split(",").map(name => name.trim()));
  const links = rules.connect.filter(rule => rule && typeof rule.from === "string" && typeof rule.to === "string");
  const plain = names.filter(name => COLUMN.links.test(name));
  const said = new Set([columns.id, columns.name, columns.group, columns.shape, columns.color, ...links.map(rule => rule.from), ...plain,
    ...ignored].filter(Boolean));
  const inWords = new Set([...String(rules.label || "").matchAll(/%([^%\s]+)%/g)].map(([, name]) => name));
  const keys = table.map(({ values }, index) => values[columns.id] || values[columns.name] || String(index + 1));
  table.forEach(({ line, values }, index) => {
    const look = lookFrom(filled(rules.style || "", values));
    const facts = Object.fromEntries(names.filter(name => !said.has(name) && !inWords.has(name) && values[name] && !INNER.test(name))
      .map(name => [name, values[name]]));
    const group = values[columns.group];
    group && model.group(`г ${group}`, { text: group }, line);
    model.node(keys[index], { text: rules.label ? filled(rules.label, values) : values[columns.name] || keys[index], shape: look.shape
      || shapeNamed(values[columns.shape] || "")
      || "rounded", color: look.color || plainColor(values[columns.color]) || undefined, strokeColor: look.strokeColor,
        textColor: look.textColor, facts,
    group: group ? `г ${group}` : undefined }, line);
  });
  const connect = (values, key, { from, to, label = "", invert = false, style = "" }, line) => {
    const find = wanted => table.findIndex((entry, index) => (to ? entry.values[to] === wanted : keys[index] === wanted
      || entry.values[columns.name] === wanted));
    const said = String(values[from] || "").trim();
    for (const wanted of (find(said) >= 0 ? [said] : said.split(/[,;|]/)).map(word => word.trim()).filter(Boolean)) {
      const target = find(wanted);
      if (target < 0) {
        model.problem(line, `«${wanted}» в столбце «${from}»: такой строки нет`);
        continue;
      }
      const ends = invert ? [keys[target], key] : [key, keys[target]];
      const look = styleOf(style);
      model.edge(...ends, { label: filled(label, values), stroke: look.dashed === "1" ? "dash" : "", color: plainColor(look.strokeColor)
        || undefined,
        toEnd: look.endArrow === "none" ? "none" : "arrow" }, line);
    }
  };
  table.forEach(({ line, values }, index) => {
    (links.length ? links : plain.map(from => ({ from }))).forEach(rule => connect(values, keys[index], rule, line));
  });
  return model.settle();
}
