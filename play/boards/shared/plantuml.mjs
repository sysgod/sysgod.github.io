// PlantUML read by ourselves, no foreign server: sequences, use cases and components, classes, objects, tables, states, activities, mind
// maps,
// work trees, plans, JSON. What Mermaid has too is said in Mermaid words row by row, so the numbers of the rows stay those of the text.
import { cleanWords, GraphModel, plainColor } from "./graph_model.mjs";
import { parseClasses, parseStates, parseTables } from "./mermaid_kinds.mjs";
import { planGantt, planMind, planSequence } from "./mermaid_charts.mjs";

export const isPlant = text => /^\s*(?:```(?:plantuml|puml)\s*\n\s*)?@start(?:uml|mindmap|wbs|gantt|json)\b/i.test(text);

// Comments and settings of the look go, their rows stay empty.
function plainRows(text) {
  let isBlock = false;
  let braces = 0;
  return String(text).split(/\r?\n/).map(raw => {
    let row = raw.trim();
    if (isBlock) {
      isBlock = !row.includes("'/");
      return "";
    }
    if (row.startsWith("/'")) {
      isBlock = !row.includes("'/");
      return "";
    }
    if (braces) {
      braces += (row.match(/\{/g) || []).length - (row.match(/\}/g) || []).length;
      return "";
    }
    if (/^(?:skinparam|<style>)\b.*\{$/.test(row)) {
      braces = 1;
      return "";
    }
    row = row.startsWith("'") ? "" : row;
    return /^(?:```\w*|@start\w+.*|@end\w+|skinparam\b.*|!\w+.*|hide\b.*|show\b.*|scale\b.*|header\b.*|footer\b.*|caption\b.*|legend\b.*|left to right direction|top to bottom direction)$/i
      .test(row) ? "" : row;
  });
}

const wayOf = text => (/^\s*left to right direction/im.test(text) ? "right" : "");
const titleOf = rows => rows.map(row => row.match(/^title\s+(.+)$/i)?.[1]).find(Boolean) || "";
const straightArrow = row => row.replace(/([-.=]+)\[[^\]]*\]([-.=]*)/g, "$1$2")
  .replace(/([-.])(?:left|right|up|down|le?|ri?|u|do?)([-.])/gi, "$1$2");

function kindOf(rows) {
  const all = rows.map(straightArrow).join("\n");
  if (/^(?:start|stop|:.+[;|<>/\]}])$/m.test(all) && !/->/.test(all.replace(/:.*?;/gs, ""))) {
    return "activity";
  }
  if (/^\[\*\]|\[\*\]\s*$|^state\s/m.test(all)) {
    return "state";
  }
  if (/^entity\s+[^{]+\{/m.test(all)) {
    return "er";
  }
  if (/^(?:abstract(?:\s+class)?|class|enum|annotation|interface\s+[^\n]*\{|object|map)\s/m.test(all)
      || /<\|--|--\|>|<\|\.\.|\.\.\|>/.test(all)) {
    return "class";
  }
  if (/^(?:usecase|component|node|database|cloud|folder|frame|rectangle|package|artifact|storage|card|agent|hexagon|stack|file|interface)\b/m.test(all)
    || /^\[[^\]]+\]|^\([^)]+\)|^:[^:]+:|--?>?\s*(?:\[|\()|^actor\b[\s\S]*\(/m.test(all)) {
    return "component";
  }
  return "sequence";
}

const PEOPLE = /^(?:participant|actor|boundary|control|entity|database|collections|queue)\s+/i;

function sequenceRows(rows) {
  let last = ["", ""];
  return rows.map(row => {
    const person = row.match(/^(participant|actor|boundary|control|entity|database|collections|queue)\s+(?:"([^"]+)"\s+as\s+(\S+)|(\S+)\s+as\s+"?([^"]+)"?|"?([^"]+?)"?)(?:\s+(?:order\s+\d+|#\w+))*$/i);
    if (person) {
      const word = person[1].toLowerCase() === "actor" ? "actor" : "participant";
      const isQuoted = /as\s+"/.test(row);
      const [key, label] = person[3] ? [person[3], person[2]] : !person[4] ? [person[6], ""] : isQuoted ? [person[4], person[5]]
        : [person[5], person[4]];
      return `${word} ${key}${label ? ` as ${label}` : ""}`;
    }
    const divider = row.match(/^==+\s*(.*?)\s*==+$/);
    const back = row.match(/^return\b\s*(.*)$/);
    const message = straightArrow(row).match(/^"?([^"<>\-:]+?)"?\s*(<<?|x)?(--?)(>>?|x|o)?\s*"?([^":]+?)"?\s*(?:(\+\+|--)\s*)?(?:#\w+\s*)?(?::\s*(.*))?$/);
    if (divider) {
      return last[0] ? `note over ${last[0]}: ${divider[1]}` : "";
    }
    if (back) {
      return `${last[1]}-->>${last[0]}: ${back[1]}`;
    }
    if (/^(?:group|ref over)\b/.test(row)) {
      return row.replace(/^group/, "opt").replace(/^ref over ([^:]+):?/, "note over $1:");
    }
    if (/^note\s+(?:left|right)\s*:/i.test(row) && last[0]) {
      return row.replace(/^note\s+(\w+)\s*:/i, `note $1 of ${last[0]}:`);
    }
    if (message && !PEOPLE.test(row) && !/^(?:alt|else|end|loop|opt|par|note|title|activate|deactivate|destroy|autonumber|break|critical)\b/i.test(row)) {
      const [, first, start, body, end, second, turned, words = ""] = message;
      const [from, to] = start && !end ? [second.trim(), first.trim()] : [first.trim(), second.trim()];
      last = [from, to];
      const arrow = start === "x" || end === "x" ? "-x" : ">>";
      return `${from}${arrow === "-x" ? (body === "--" ? "--x" : "-x") : body + arrow}${turned === "++" ? "+" : ""}${to}: ${words}`;
    }
    return /^(?:\.\.\..*|\|\|.*|newpage.*|end note)$/.test(row) ? "" : row;
  });
}

// "abstract class X", "interface X", "enum X", "object X" are classes with a mark.
function classRows(rows) {
  return rows.map(row => {
    const given = straightArrow(row).replace(/\s+as\s+(\S+)/, " as $1");
    const head = given.match(/^(abstract(?:\s+class)?|class|interface|enum|annotation|object|map)\s+(?:"([^"]+)"\s+as\s+([^\s{]+)|([^\s{<]+)(?:<([^>]+)>)?(?:\s+as\s+"([^"]+)")?)\s*(?:<<([^>]+)>>)?\s*(?:#[\w|/\\-]+)?\s*(?:(extends|implements)\s+([^\s{]+))?\s*(\{)?\s*(\})?$/);
    if (/^package\s/.test(given)) {
      return given.replace(/^package\s+"?([^"{]+?)"?\s*(?:<<[^>]*>>)?\s*\{$/,
        (_, name) => `namespace ${name.trim().replace(/\s+/g, "_")} {`);
    }
    if (!head) {
      return given.replace(/<\|-(?!-)/, "<|--").replace(/<\|-{3,}/, "<|--").replace(/-{3,}/, "--").replace(/\.{3,}/, "..")
        .replace(/^((?:\{(?:static|abstract|field|method)\}\s*)+)/, "").replace(/^(-{2,}|\.{2,}|={2,}|_{2,})$/, "");
    }
    const [, word, , , , , , mark, , , open, close] = head;
    const key = head[3] || head[4];
    const label = head[2] || head[6] || (head[5] ? `${head[4]}<${head[5]}>` : "");
    const stereotype = mark || { interface: "interface", enum: "enumeration", object: "object", annotation: "annotation" }[word]
      || (word.startsWith("abstract") ? "abstract" : "");
    return `class ${key}${label ? `["${label}"]` : ""}${stereotype ? ` <<${stereotype}>>` : ""}${open ? " {" : ""}${close ? "}" : ""}`;
  });
}

const entityRows = rows => {
  let isInside = false;
  return rows.map(row => {
    const head = row.match(/^entity\s+(?:"([^"]+)"\s+as\s+(\S+)|"?([^"{]+?)"?)\s*(?:<<[^>]*>>)?\s*(\{)?$/);
    if (head) {
      isInside = !!head[4];
      return `${head[2] ? `${head[2]}[${head[1]}]` : head[3]}${isInside ? " {" : ""}`;
    }
    if (row === "}") {
      isInside = false;
      return row;
    }
    if (isInside) {
      const field = row.match(/^(\*)?\s*([^\s:]+)\s*(?::\s*(\S+))?\s*(?:<<(\w+)>>)?/);
      return /^-{2,}$/.test(row) || !field ? ""
        : `${field[3] || "-"} ${field[2]}${/^(?:PK|FK|UK)$/i.test(field[4] || "") ? ` ${field[4].toUpperCase()}`
        : field[1] ? " PK" : ""}`;
    }
    return straightArrow(row);
  });
};

// ---------------------------------------------------------------- use cases, components, deployment

const FORMS = { actor: "actor", usecase: "uml_usecase", component: "component", node: "uml_node", database: "cylinder", cloud: "cloud",
  folder: "package",
  package: "package", frame: "rectangle", rectangle: "rectangle", artifact: "uml_artifact", storage: "pill", card: "rounded",
    agent: "rectangle",
  hexagon: "hexagon", stack: "documents", file: "document", interface: "interface", queue: "pill", person: "actor", boundary: "uml_border",
  control: "uml_control", entity: "uml_entity", collections: "documents", circle: "ellipse", label: "rounded", process: "subprocess" };
const WORDS = Object.keys(FORMS).join("|");
const SMALL = { actor: [44, 70], interface: [40, 60], uml_border: [60, 50], uml_control: [50, 50], uml_entity: [50, 50] };

function parseComponents(rows) {
  const model = new GraphModel("component", "plantuml");
  const open = [];
  const inside = () => open[open.length - 1] || "";
  const names = new Map();
  let note = null;
  const make = (word, label, alias, line, extra = {}) => {
    const key = alias || label;
    names.set(label, key);
    const shape = FORMS[word];
    const [width, height] = SMALL[shape] || [];
    return model.node(key, { text: cleanWords(label), shape, word, group: inside(), ...(width ? { width, height } : {}), ...extra },
      line).key;
  };
  // "[Shop]", "(Buy)", ":Buyer:" or a name.
  const thingOf = (given, line) => {
    const text = given.trim().replace(/^"(.*)"$/, "$1");
    const found = [[/^\[(.+)\]$/, "component"], [/^\((.+)\)$/, "usecase"], [/^:(.+):$/, "actor"]].find(([pattern]) => pattern.test(text));
    const label = found ? text.match(found[0])[1] : text;
    const key = names.get(label) || label;
    if (found && !model.nodes.has(key)) {
      return make(found[1], label, "", line);
    }
    return model.nodes.has(key) || model.groups.has(key) ? key : model.node(key, { group: inside() }, line).key;
  };
  rows.forEach((row, line) => {
    if (note) {
      if (/^end note$/i.test(row)) {
        note = null;
      } else {
        note.text = `${note.text}${note.text ? "\n" : ""}${row}`;
      }
      return;
    }
    if (!row || /^title\s/i.test(row)) {
      return;
    }
    const block = row.match(new RegExp(`^(${WORDS})\\s+(?:"([^"]+)"|([^\\s{"]+))(?:\\s+as\\s+(\\S+))?\\s*(?:<<[^>]*>>`
      + `)?\\s*(#\\w+)?\\s*\\{$`, "i"));
    const thing = row.match(new RegExp(`^(${WORDS})\\s+(?:\\[([^\\]]+)\\]|\\(([^)]+)\\)|:([^:]+):|"([^"]+)"|(\\S+))(?:\\s+as\\s+"?([^"]+?)"?)?\\s*(?:<<[^>]*>>)?\\s*(#\\w+)?$`, "i"));
    const short = row.match(/^(\[[^\]]+\]|\([^)]+\)|:[^:]+:|\(\)\s*"?[^"]+?"?)(?:\s+as\s+(\S+))?\s*(#\w+)?$/);
    const remark = row.match(/^note\s+(?:left|right|top|bottom)\s+of\s+(\S+?)\s*(?::\s*(.*))?$/i);
    const link = straightArrow(row).match(/^(.+?)\s*(<\|?|\*|o)?(-+|\.+|=+)(\|?>|\*|o|\))?\s*((?:\[[^\]]+\]|\([^)]+\)|:[^:]+:|"[^"]+"|[^\s:]+))\s*(?::\s*(.*))?$/);
    if (row === "}") {
      const key = open.pop();
      if (key === undefined) {
        model.problem(line, "Лишняя «}»");
      } else {
        model.groups.get(key).end = line;
      }
    } else if (block) {
      const label = block[2] || block[3];
      const key = block[4] || label;
      names.set(label, key);
      model.group(key, { text: cleanWords(label), parent: inside(), word: block[1].toLowerCase(), ...(plainColor(block[5]?.slice(1))
        ? { color: plainColor(block[5].slice(1)) } : {}) }, line);
      open.push(key);
    } else if (remark) {
      const key = `note_${line}`;
      const made = model.node(key, { text: cleanWords(remark[2] || ""), shape: "note", isNote: true, group: inside() }, line);
      model.edge(key, thingOf(remark[1], line), { toEnd: "none", stroke: "dash", isNote: true }, line);
      note = remark[2] === undefined ? made : null;
    } else if (thing && (thing[7] || !link)) {
      const label = thing.slice(2, 7).find(Boolean);
      const isQuotedAlias = /as\s+"/.test(row);
      const color = plainColor(thing[8]?.slice(1));
      make(thing[1].toLowerCase(), isQuotedAlias ? thing[7] : label, isQuotedAlias ? label : thing[7], line, color ? { color } : {});
    } else if (short && !link) {
      const isInterface = short[1].startsWith("()");
      const label = (isInterface ? short[1].slice(2) : short[1].slice(1, -1)).trim().replace(/^"|"$/g, "");
      make(isInterface ? "interface" : { "[": "component", "(": "usecase", ":": "actor" }[short[1][0]], label, short[2], line);
    } else if (link) {
      const [, from, start, body, end, to, label = ""] = link;
      const head = sign => ({ "<": "arrow", ">": "arrow", "<|": "triangle_open", "|>": "triangle_open", "*": "diamond", o: "diamond_open",
        ")": "circle_open" }[sign] || "none");
      const [first, second] = [thingOf(from, line), thingOf(to, line)];
      model.edge(first, second, { label: cleanWords(label), fromEnd: head(start), toEnd: head(end), stroke: body.startsWith(".")
        ? "dash" : "",
        ...(body.startsWith("=") ? { lineWidth: 5 } : {}) }, line);
    } else {
      model.problem(line, `Непонятно: «${row.slice(0, 60)}»`);
    }
  });
  if (open.length) {
    model.problem(model.groups.get(open[0]).line, "Не хватает «}»");
  }
  return model.settle();
}

// ---------------------------------------------------------------- activities: a program of steps becomes a graph

function parseActivity(rows) {
  const model = new GraphModel("activity", "plantuml");
  let ends = [];          // where the next step hangs: [{ from, label }]
  const stack = [];
  let lane = "";
  const step = (key, fields, line) => {
    model.node(key, { ...fields, group: lane }, line);
    ends.forEach(({ from, label }) => model.edge(from, key, { label: label || "" }, line));
    ends = [{ from: key }];
    return key;
  };
  let words = null;
  rows.forEach((row, line) => {
    if (words) {
      const isLast = /[;|<>/\]}]$/.test(row);
      words.text.push(isLast ? row.slice(0, -1) : row);
      if (isLast) {
        const { text, from } = words;
        words = null;
        Object.assign(model.nodes.get(step(`a${from}`, { text: cleanWords(text.join("\n")), shape: "rounded" }, from)), { end: line });
      }
      return;
    }
    const action = row.match(/^(?:#[\w#]+:|:)([\s\S]*?)([;|<>/\]}])$/);
    const begins = row.match(/^:(.*)$/);
    const condition = row.match(/^(if|elseif)\s*\((.*?)\)\s*(?:then)?\s*(?:\((.*?)\))?$/i);
    const other = row.match(/^else\s*(?:\((.*?)\))?$/i);
    const loop = row.match(/^while\s*\((.*?)\)\s*(?:is\s*\((.*?)\))?$/i);
    const loopEnd = row.match(/^end\s?while\s*(?:\((.*?)\))?$/i);
    const again = row.match(/^repeat\s*while\s*\((.*?)\)\s*(?:is\s*\((.*?)\))?\s*(?:not\s*\((.*?)\))?$/i);
    const swim = row.match(/^\|(?:#\w+\|)?([^|]+)\|$/);
    const part = row.match(/^partition\s+"?([^"{]+?)"?\s*\{$/);
    const label = row.match(/^-+>\s*(.*?);?$/);
    const top = stack[stack.length - 1];
    if (!row || /^title\s/i.test(row)) {
      return;
    }
    if (action) {
      step(`a${line}`, { text: cleanWords(action[1]), shape: { "|": "subprocess", "<": "uml_signal_receive", ">": "uml_signal_send",
        "/": "parallelogram",
        "]": "rectangle", "}": "hexagon" }[action[2]] || "rounded" }, line);
    } else if (begins) {
      words = { text: [begins[1]], from: line };
    } else if (/^start$/i.test(row)) {
      step(`start${line}`, { text: "", shape: "uml_state_start", width: 30, height: 30, isMark: true }, line);
    } else if (/^(?:stop|end|kill|detach)$/i.test(row)) {
      step(`end${line}`, { text: "", shape: "uml_state_end", width: 30, height: 30, isMark: true }, line);
      ends = [];
    } else if (condition && condition[1].toLowerCase() === "if") {
      const key = step(`q${line}`, { text: cleanWords(condition[2]), shape: "diamond" }, line);
      stack.push({ kind: "if", key, done: [], hasElse: false });
      ends = [{ from: key, label: cleanWords(condition[3] || "") }];
    } else if (condition && top?.kind === "if") {
      top.done.push(...ends);
      ends = [{ from: top.key }];
      top.key = step(`q${line}`, { text: cleanWords(condition[2]), shape: "diamond" }, line);
      ends = [{ from: top.key, label: cleanWords(condition[3] || "") }];
    } else if (other && top?.kind === "if") {
      top.done.push(...ends);
      top.hasElse = true;
      ends = [{ from: top.key, label: cleanWords(other[1] || "") }];
    } else if (/^endif$/i.test(row) && top?.kind === "if") {
      stack.pop();
      ends = [...top.done, ...ends, ...(top.hasElse ? [] : [{ from: top.key }])];
    } else if (loop) {
      const key = step(`w${line}`, { text: cleanWords(loop[1]), shape: "diamond" }, line);
      stack.push({ kind: "while", key });
      ends = [{ from: key, label: cleanWords(loop[2] || "") }];
    } else if (loopEnd && top?.kind === "while") {
      stack.pop();
      ends.forEach(({ from, label: said }) => model.edge(from, top.key, { label: said || "" }, line));
      ends = [{ from: top.key, label: cleanWords(loopEnd[1] || "") }];
    } else if (again && top?.kind === "repeat") {
      stack.pop();
      const key = step(`r${line}`, { text: cleanWords(again[1]), shape: "diamond" }, line);
      model.edge(key, top.key, { label: cleanWords(again[2] || "") }, line);
      ends = [{ from: key, label: cleanWords(again[3] || "") }];
    } else if (/^repeat$/i.test(row)) {
      stack.push({ kind: "repeat", key: step(`m${line}`, { text: "", shape: "uml_choice", width: 30, height: 30, isMark: true }, line) });
    } else if (/^(?:fork|split)$/i.test(row)) {
      stack.push({ kind: "fork", key: step(`f${line}`, { text: "", shape: "uml_fork", width: 120, height: 10, isMark: true }, line),
        done: [] });
    } else if (/^(?:fork|split) again$/i.test(row) && top?.kind === "fork") {
      top.done.push(...ends);
      ends = [{ from: top.key }];
    } else if (/^end\s?(?:fork|split|merge)$/i.test(row) && top?.kind === "fork") {
      stack.pop();
      ends = [...top.done, ...ends];
      step(`j${line}`, { text: "", shape: "uml_fork", width: 120, height: 10, isMark: true }, line);
    } else if (swim || part) {
      lane = (swim || part)[1].trim();
      model.group(lane, { text: lane }, line);
      if (part) {
        stack.push({ kind: "part" });
      }
    } else if (row === "}" && top?.kind === "part") {
      stack.pop();
      lane = "";
    } else if (label) {
      ends = ends.map(entry => ({ ...entry, label: cleanWords(label[1]) }));
    } else if (!/^(?:note\b.*|end note|floating.*|backward.*|break)$/i.test(row)) {
      model.problem(line, `Непонятно: «${row.slice(0, 60)}»`);
    }
  });
  if (stack.length || words) {
    model.problem(rows.length - 1, "Не всё закрыто: нужен endif, endwhile, repeat while, end fork или «;»");
  }
  return model.settle();
}

// ---------------------------------------------------------------- plan, JSON

const DAY_WORDS = { day: "d", days: "d", week: "w", weeks: "w" };

function ganttRows(rows) {
  const starts = new Map();
  const lengths = new Map();
  let first = "2026-01-05";
  rows.forEach(row => {
    const begin = row.match(/^Project\s+starts\s+(?:the\s+)?(\d{4})[-/](\d{2})[-/](\d{2})/i);
    const start = row.match(/^\[([^\]]+)\](?:.*?)\bstarts\s+(?:at\s+\[([^\]]+)\]'s\s+(?:end|start)|(\d{4}-\d{2}-\d{2}))/i);
    const long = row.match(/^\[([^\]]+)\](?:\s+as\s+\[([^\]]+)\])?.*?\b(?:lasts|requires)\s+(\d+)\s+(\w+)/i);
    const chain = row.match(/^\[([^\]]+)\]\s*->\s*\[([^\]]+)\]/);
    first = begin ? begin.slice(1).join("-") : first;
    if (start) {
      starts.set(start[1], start[2] ? `after ${start[2].replace(/\s+/g, "_")}` : start[3]);
    }
    if (chain) {
      starts.set(chain[2], `after ${chain[1].replace(/\s+/g, "_")}`);
    }
    if (long) {
      lengths.set(long[1], `${long[3]}${DAY_WORDS[long[4].toLowerCase()] || "d"}`);
    }
  });
  const told = new Set();
  return rows.map(row => {
    const section = row.match(/^--\s*(.+?)\s*--$/);
    const [, name] = row.match(/^\[([^\]]+)\]/) || [];
    if (section) {
      return `section ${section[1]}`;
    }
    if (!name || told.has(name) || !lengths.has(name)) {
      return /^title\s/i.test(row) ? row : "";
    }
    told.add(name);
    return `${name} :${name.replace(/\s+/g, "_")}, ${starts.get(name) || first}, ${lengths.get(name)}`;
  });
}

export function modelOfJson(value, { language = "json", depth = 12 } = {}) {
  const model = new GraphModel("json", language);
  model.way = "right";
  const plain = entry => entry === null || typeof entry !== "object";
  const visit = (entry, key, name, level) => {
    const pairs = Object.entries(entry);
    const rows = pairs.filter(([, inner]) => plain(inner)).slice(0, 40).map(([field, inner]) => [field, String(inner).slice(0, 200)]);
    model.node(key, { type: "entity", text: name, rows, columns: 2 });
    if (level >= depth) {
      return;
    }
    pairs.filter(([, inner]) => !plain(inner)).forEach(([field, inner]) => {
      const child = `${key}.${field}`;
      visit(inner, child, Array.isArray(entry) ? `${name} ${Number(field) + 1}` : field, level + 1);
      model.edge(key, child);
    });
  };
  visit(plain(value) ? { value } : value, "root", "JSON", 0);
  return model.settle();
}

// ---------------------------------------------------------------- everything together

// Text of PlantUML -> { model } for things joined by lines or { plan } for the others.
export function readPlant(text) {
  const [, type] = String(text).match(/@start(\w+)/i);
  const rows = plainRows(text);
  const joined = () => rows.join("\n");
  if (/^(?:mindmap|wbs)$/i.test(type)) {
    const outline = rows.filter(row => /^[*+-]+/.test(row)).map(row => {
      const [, marks, words] = row.match(/^([*+-]+)(?:\[#\w+\])?_?\s*:?(.*?);?$/);
      return `${"  ".repeat(marks.length)}${words.trim().replace(/^\((.*)\)$/, "$1")}`;
    });
    const plan = planMind(`mindmap\n${outline.join("\n")}`);
    if (/^wbs$/i.test(type)) {
      plan.parts[0].fields.direction = "down";
    }
    return { plan: Object.assign(plan, { language: "plantuml", kind: type.toLowerCase() }) };
  }
  if (/^gantt$/i.test(type)) {
    return { plan: Object.assign(planGantt(ganttRows(rows).join("\n")), { language: "plantuml", title: titleOf(rows) }) };
  }
  if (/^json$/i.test(type)) {
    let value;
    try {
      value = JSON.parse(String(text).replace(/^[\s\S]*?@startjson[^\n]*\n/i, "").replace(/@endjson[\s\S]*$/i, ""));
    } catch (error) {
      throw new Error("Между @startjson и @endjson должен стоять правильный JSON", { cause: error });
    }
    return { model: modelOfJson(value, { language: "plantuml" }) };
  }
  const kind = kindOf(rows);
  if (kind === "sequence") {
    return { plan: Object.assign(planSequence(sequenceRows(rows).join("\n")), { language: "plantuml", title: titleOf(rows) }) };
  }
  const withoutTitle = rows.map(row => (/^title\s/i.test(row) ? "" : row));
  const model = kind === "activity" ? parseActivity(withoutTitle) : kind === "component" ? parseComponents(withoutTitle)
    : kind === "state" ? parseStates(withoutTitle.map(row => straightArrow(row)).join("\n"))
      : kind === "er" ? parseTables(entityRows(withoutTitle).join("\n")) : parseClasses(classRows(withoutTitle).join("\n"));
  return { model: Object.assign(model, { language: "plantuml", title: titleOf(rows), way: wayOf(joined()) || wayOf(text) || model.way }) };
}
