// A dump or a list of CREATE TABLE as tables with their fields and links: MySQL, PostgreSQL, SQLite and SQL Server write it almost alike.
import { GraphModel } from "./graph_model.mjs";

const NAME = "(?:\"[^\"]+\"|`[^`]+`|\\[[^\\]]+\\]|[\\p{L}_][\\p{L}\\d_$]*)";
const PATH = `${NAME}(?:\\s*\\.\\s*${NAME})*`;
const CREATE = new RegExp(`\\bcreate\\s+(?:temporary\\s+|temp\\s+|unlogged\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?(${PATH})\\s*\\(`,
  "giu");
const ALTER = new RegExp(`\\balter\\s+table\\s+(?:only\\s+)?(${PATH})\\s+add\\s+(?:constraint\\s+`
  + `${NAME}\\s+)?(foreign\\s+key|primary\\s+key)\\s*`
  + `\\(([^)]*)\\)(?:\\s*references\\s+(${PATH})\\s*(?:\\(([^)]*)\\))?)?`, "giu");

export const isSql = text => /\bcreate\s+(?:temporary\s+|temp\s+|unlogged\s+)?table\b[^;]*\(/i.test(String(text).slice(0, 100000));

const plainName = given => given.split(".").pop().trim().replace(/^["`[]|["`\]]$/g, "");
const namesIn = given => given.split(",").map(plainName).filter(Boolean);

// Remarks and words in quotes may hold brackets and commas: they become spaces of the same length, so every place in the text stays.
function hushed(text) {
  return text.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, found => found.replace(/[^\n]/g, " "));
}

function closing(text, from) {
  let depth = 1;
  for (let at = from; at < text.length; at++) {
    depth += text[at] === "(" ? 1 : text[at] === ")" ? -1 : 0;
    if (!depth) {
      return at;
    }
  }
  return -1;
}

// Parts between commas that stand in no brackets, with the place of each.
function partsIn(text, from, to) {
  const parts = [];
  let depth = 0;
  let start = from;
  for (let at = from; at <= to; at++) {
    if (at === to || (text[at] === "," && !depth)) {
      parts.push({ text: text.slice(start, at).trim(), at: start + text.slice(start, at).search(/\S|$/) });
      start = at + 1;
    } else {
      depth += text[at] === "(" ? 1 : text[at] === ")" ? -1 : 0;
    }
  }
  return parts.filter(part => part.text);
}

export function parseSql(given) {
  const text = hushed(String(given));
  const model = new GraphModel("sql", "sql");
  model.way = "right";
  const lineOf = place => text.slice(0, place).split("\n").length - 1;
  const links = [];
  const mark = (key, fields, word) => {
    const node = model.nodes.get(key);
    node?.rows.filter(([name]) => fields.some(field => field.toLowerCase() === name.toLowerCase())).forEach(row => {
      row[2] = [...new Set([...row[2].split(" "), word])].filter(Boolean).join(" ");
    });
  };
  for (const match of text.matchAll(CREATE)) {
    const key = plainName(match[1]);
    const from = match.index + match[0].length;
    const to = closing(text, from);
    if (to < 0) {
      model.problem(lineOf(match.index), `У таблицы «${key}» не закрыта скобка`);
      continue;
    }
    const node = model.node(key, { type: "entity", rows: [], end: lineOf(to) }, lineOf(match.index));
    node.rows = [];
    for (const part of partsIn(text, from, to)) {
      const foreign = part.text.match(new RegExp(`^(?:constraint\\s+${NAME}\\s+)?foreign\\s+key\\s*(?:`
        + `${NAME}\\s*)?\\(([^)]*)\\)\\s*references\\s+(${PATH})\\s*(?:\\(([^)]*)\\))?`, "iu"));
      const primary = part.text.match(new RegExp(`^(?:constraint\\s+${NAME}\\s+)?primary\\s+key\\s*[^(]*\\(([^)]*)\\)`, "iu"));
      const isRule = /^(?:constraint|unique|check|key|index|exclude|fulltext|spatial|period|like)\b/i.test(part.text);
      const field = part.text.match(new RegExp(`^(${
      NAME})\\s*([\\p{L}_][\\p{L}\\d_]*(?:\\s+(?:varying|precision|unsigned|with(?:out)?\\s+time\\s+zone))?(?:\\s*\\([^)]*\\))?(?:\\[\\])?)?([\\s\\S]*)$`, "iu"));
      if (foreign) {
        links.push({ from: key, fields: namesIn(foreign[1]), to: plainName(foreign[2]), target: namesIn(foreign[3] || ""),
          line: lineOf(part.at) });
      } else if (primary) {
        mark(key, namesIn(primary[1]), "PK");
      } else if (!isRule && field) {
        const [, name, type = "", rest] = field;
        const reference = rest.match(new RegExp(`\\breferences\\s+(${PATH})\\s*(?:\\(([^)]*)\\))?`, "iu"));
        const marks = [/\bprimary\s+key\b/i.test(rest) ? "PK" : "", reference ? "FK" : "", /\bunique\b/i.test(rest) ? "UK" : ""];
        node.rows.push([plainName(name), type.replace(/\s+/g, " ").trim(), marks.filter(Boolean).join(" ")]);
        if (reference) {
          links.push({ from: key, fields: [plainName(name)], to: plainName(reference[1]), target: namesIn(reference[2] || ""),
            line: lineOf(part.at) });
        }
      }
    }
  }
  for (const [, table, word, fields, to, target = ""] of text.matchAll(ALTER)) {
    if (/^primary/i.test(word)) {
      mark(plainName(table), namesIn(fields), "PK");
    } else if (to) {
      links.push({ from: plainName(table), fields: namesIn(fields), to: plainName(to), target: namesIn(target), line: 0 });
    }
  }
  const known = new Map([...model.nodes.keys()].map(key => [key.toLowerCase(), key]));
  for (const { from, fields, to, target, line } of links) {
    const [first, second] = [known.get(to.toLowerCase()), known.get(from.toLowerCase())];
    if (!first || !second) {
      model.problem(line, `Связь ведёт в таблицу «${to}», которой нет в тексте`);
      continue;
    }
    mark(second, fields, "FK");
    const rowOf = (key, name) => model.nodes.get(key).rows.findIndex(row => row[0].toLowerCase() === String(name || "").toLowerCase());
    const main = target[0] ?? model.nodes.get(first).rows.find(row => row[2].includes("PK"))?.[0];
    model.edge(first, second, { fromEnd: "one_only", toEnd: "crow_zero", fromRow: rowOf(first, main),
      toRow: rowOf(second, fields[0]) }, line);
  }
  return model.settle();
}
