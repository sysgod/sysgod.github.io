// The other Mermaid schemes that are things joined by lines: states, classes, tables (ER), requirements, C4, blocks, architecture.
import { cleanWords, GraphModel, plainColor } from "./graph_model.mjs";
import { WAYS } from "./mermaid_flow.mjs";

const bare = line => line.replace(/%%.*$/, "").trim();
const rowsOf = text => String(text).split(/\r?\n/).map(bare);

// Blocks in braces: rows between "{" and "}" belong to the thing that opened them.
const isDirection = (model, row) => {
  const found = row.match(/^direction\s+(TD|TB|BT|LR|RL)$/i);
  if (found) {
    model.way = WAYS[found[1].toUpperCase()];
  }
  return !!found;
};

// ---------------------------------------------------------------- states

export function parseStates(text) {
  const model = new GraphModel("state");
  const open = [];
  const inside = () => open[open.length - 1] || "";
  let note = null;
  const stateOf = (name, isTarget, line) => {
    const given = name.trim();
    if (given === "[*]") {
      const key = `${isTarget ? "end" : "start"}${inside() ? `_${inside()}` : ""}`;
      return model.node(key, { text: "", shape: isTarget ? "uml_state_end" : "uml_state_start", width: 30, height: 30, group: inside() },
        line).key;
    }
    const [, key, style] = given.match(/^([^\s:]+?)(?:::(?::)?([\w-]+))?$/) || [];
    if (!key) {
      return "";
    }
    return model.node(key, { ...(style ? {} : {}), group: inside() }, line).key;
  };
  rowsOf(text).forEach((row, line) => {
    if (note) {
      if (/^end note$/i.test(row)) {
        note = null;
      } else {
        note.text = `${note.text}${note.text ? "\n" : ""}${row}`;
      }
      return;
    }
    if (!row || /^stateDiagram(?:-v2)?$/i.test(row) || isDirection(model, row) || /^(?:classDef|class|hide|scale|--$)/.test(row)) {
      return;
    }
    const named = row.match(/^state\s+"([^"]*)"\s+as\s+([^\s{]+)\s*(\{)?$/);
    const block = row.match(/^state\s+([^\s{"]+)\s*(\{)$/);
    const special = row.match(/^state\s+([^\s{"]+)\s*<<(choice|fork|join|start|end|history)>>$/i);
    const arrow = row.match(/^(.+?)\s*-(?:\w+-)?->?\s*(.+?)(?:\s*:\s*(.*))?$/);
    const about = row.match(/^([^\s:]+)\s*:\s*(.+)$/);
    const remark = row.match(/^note\s+(?:left|right)\s+of\s+([^\s:]+)\s*(?::\s*(.*))?$/i);
    if (row === "}") {
      const key = open.pop();
      if (key === undefined) {
        model.problem(line, "Лишняя «}»");
      } else {
        model.groups.get(key).end = line;
      }
    } else if (named || block) {
      const [key, words] = named ? [named[2], cleanWords(named[1])] : [block[1], block[1]];
      if (named?.[3] || block) {
        model.group(key, { text: model.nodes.get(key)?.isTold ? model.nodes.get(key).text : words, parent: inside() }, line);
        open.push(key);
      } else {
        model.node(key, { text: words, group: inside() }, line);
      }
    } else if (special) {
      const [, key, kind] = special;
      const shape = { choice: "uml_choice", fork: "uml_fork", join: "uml_fork", start: "uml_state_start", end: "uml_state_end",
        history: "uml_history" }[kind.toLowerCase()];
      model.node(key, { text: "", shape, stereotype: kind.toLowerCase(), group: inside(),
        ...(shape === "uml_fork" ? { width: 120, height: 10 } : { width: 40, height: 40 }) }, line);
    } else if (remark) {
      const key = `note_${line}`;
      const made = model.node(key, { text: cleanWords(remark[2] || ""), shape: "note", isNote: true, group: inside() }, line);
      model.edge(key, stateOf(remark[1], false, line), { toEnd: "none", stroke: "dash", isNote: true }, line);
      note = remark[2] === undefined ? made : null;
    } else if (arrow && row.includes("--")) {
      const [from, to] = [stateOf(arrow[1], false, line), stateOf(arrow[2], true, line)];
      if (from && to) {
        model.edge(from, to, { label: cleanWords(arrow[3] || "") }, line);
      } else {
        model.problem(line, `Непонятный переход: «${row.slice(0, 60)}»`);
      }
    } else if (about) {
      const known = model.nodes.get(about[1]);
      const words = cleanWords(about[2]);
      model.node(about[1], { text: known?.described ? `${known.text}\n${words}` : words, described: true, group: inside() }, line)
        .own.push(line);
    } else if (/^[^\s]+$/.test(row)) {
      stateOf(row, false, line);
    } else {
      model.problem(line, `Непонятно: «${row.slice(0, 60)}»`);
    }
  });
  if (open.length) {
    model.problem(model.groups.get(open[0]).line, "Не хватает «}»");
  }
  return model.settle();
}

// ---------------------------------------------------------------- classes

const CLASS_HEAD = { "<|": "triangle_open", "*": "diamond", o: "diamond_open", "<": "arrow", "()": "circle_open", "|>": "triangle_open",
  ">": "arrow" };
const CLASS_LINK = /^(.+?)\s*(?:"([^"]*)"\s*)?(<\||\(\)|\*|o(?=[-.])|<)?(--|\.\.)(\|>|\(\)|\*|o(?=\s|"|$)|>)?\s*(?:"([^"]*)"\s*)?([^\s"].*?)(?:\s*:\s*(.*))?$/;
const generic = name => name.replace(/~([^~]*)~/g, "<$1>");

// The words of a class: sections split by a row of dashes, the way uml_class draws them.
export function classWords({ title, stereotype, members = [] }) {
  const isMethod = member => /\(/.test(member);
  const [fields, methods] = [members.filter(member => !isMethod(member)), members.filter(isMethod)];
  return [stereotype ? `«${stereotype}»\n${title}` : title, ...[fields, methods].filter(section => section.length)
    .map(section => section.join("\n"))]
    .join("\n--\n");
}

export function classParts(words) {
  const [head = "", ...sections] = String(words).split(/\n\s*-{2,}\s*(?:\n|$)/);
  const [, stereotype = "", title = head] = head.match(/^«([^»]*)»\n([\s\S]*)$/) || [];
  return { title: title.trim(), stereotype, members: sections.flatMap(section => section.split("\n")).map(row => row.trim())
    .filter(Boolean) };
}

export function parseClasses(text) {
  const model = new GraphModel("class");
  const parts = new Map();
  const open = [];
  let body = null;
  const inside = () => open[open.length - 1] || "";
  const classOf = (given, line, isHome = false) => {
    const [, key, label] = given.trim().match(/^`?([^`[\s]+)`?(?:\["([^"]*)"\])?$/) || [];
    if (!key) {
      return "";
    }
    const known = parts.get(key) || { title: generic(key), stereotype: "", members: [] };
    parts.set(key, { ...known, ...(label ? { title: label } : {}) });
    model.node(key, { ...(isHome ? { shape: "uml_class" } : {}), group: inside() }, line);
    return key;
  };
  rowsOf(text).forEach((row, line) => {
    if (body) {
      const last = row.endsWith("}");
      const member = generic(last ? row.slice(0, -1).trim() : row);
      const mark = member.match(/^<<(.+)>>$/);
      if (mark) {
        parts.get(body).stereotype = mark[1].trim();
      } else if (member) {
        parts.get(body).members.push(member);
      }
      if (last) {
        model.nodes.get(body).end = line;
        body = null;
      }
      return;
    }
    if (!row || /^classDiagram(?:-v2)?$/i.test(row) || isDirection(model, row)
      || /^(?:classDef|cssClass|style|click|link|callback|note)\b/.test(row)) {
      return;
    }
    const space = row.match(/^namespace\s+([^\s{]+)\s*\{$/);
    const declared = row.match(/^class\s+(`[^`]+`|[^\s{[:]+(?:~[^~]*~)?)(?:\s*(\["[^"]*"\]))?(?::::[\w-]+)?\s*(?:<<([^>]+)>>)?\s*(\{)?\s*(\})?$/);
    const mark = row.match(/^<<([^>]+)>>\s+(\S+)$/);
    const link = row.match(CLASS_LINK);
    const member = row.match(/^(\S+)\s*:\s*(.+)$/);
    if (space) {
      model.group(space[1], { text: space[1], parent: inside() }, line);
      open.push(space[1]);
    } else if (row === "}" && open.length) {
      model.groups.get(open.pop()).end = line;
    } else if (declared) {
      const key = classOf(`${declared[1]}${declared[2] || ""}`, line, true);
      parts.get(key).stereotype = declared[3] || parts.get(key).stereotype;
      body = declared[4] && !declared[5] ? key : null;
    } else if (mark) {
      parts.get(classOf(mark[2], line)).stereotype = mark[1];
      model.nodes.get(mark[2])?.own.push(line);
    } else if (link && (link[3] || link[5] || /--|\.\./.test(row)) && !(member && !/--|\.\./.test(member[1]) && /\(/.test(member[2]))) {
      const [, from, fromLabel, start, body2, end, toLabel, to, label] = link;
      const [first, second] = [classOf(from, line), classOf(to, line)];
      if (first && second) {
        model.edge(first, second, { label: cleanWords(label || ""), fromEnd: CLASS_HEAD[start] || "none", toEnd: CLASS_HEAD[end] || "none",
          stroke: body2 === ".." ? "dash" : "", fromLabel: fromLabel || "", toLabel: toLabel || "" }, line);
      } else {
        model.problem(line, `Непонятная связь: «${row.slice(0, 60)}»`);
      }
    } else if (member) {
      const key = classOf(member[1], line);
      parts.get(key)?.members.push(generic(member[2]));
      model.nodes.get(key)?.own.push(line);
    } else {
      model.problem(line, `Непонятно: «${row.slice(0, 60)}»`);
    }
  });
  if (body || open.length) {
    model.problem(body ? model.nodes.get(body).line : model.groups.get(open[0]).line, "Не хватает «}»");
  }
  for (const [key, node] of model.nodes) {
    Object.assign(node, { shape: "uml_class", text: classWords(parts.get(key)) });
  }
  return model.settle();
}

// ---------------------------------------------------------------- tables of a base (ER)

const ER_LEFT = { "|o": "one_zero", "||": "one_only", "}o": "crow_zero", "}|": "crow_one" };
const ER_RIGHT = { "o|": "one_zero", "||": "one_only", "o{": "crow_zero", "|{": "crow_one" };

export function parseTables(text) {
  const model = new GraphModel("er");
  let body = null;
  const tableOf = (given, line, fields = {}) => {
    const [, key, alias] = given.trim().match(/^"?([^"[\]]+?)"?(?:\["?([^"\]]*)"?\])?$/) || [];
    return key ? model.node(key, { ...fields, ...(alias ? { text: alias } : {}) }, line) : null;
  };
  rowsOf(text).forEach((row, line) => {
    if (body) {
      const field = row.match(/^(\S+)\s+(\S+)(?:\s+((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*))?(?:\s+"([^"]*)")?\s*$/);
      if (row === "}") {
        body.end = line;
        body = null;
      } else if (field) {
        body.rows.push([field[2], field[1], [field[3], field[4]].filter(Boolean).join(" · ")]);
      } else if (row) {
        model.problem(line, `Непонятное поле: «${row.slice(0, 60)}». Пример: «string name PK»`);
      }
      return;
    }
    if (!row || /^erDiagram$/i.test(row) || isDirection(model, row) || /^(?:classDef|class|style|accTitle|accDescr|title)\b/.test(row)) {
      return;
    }
    const block = row.match(/^(.+?)\s*\{\s*(\})?$/);
    const link = row.match(/^(.+?)\s*(\|o|\|\||\}o|\}\|)(--|\.\.)(o\||\|\||o\{|\|\{)\s*(.+?)\s*(?::\s*(.*))?$/);
    if (link) {
      const [, from, start, line2, end, to, label] = link;
      const [first, second] = [tableOf(from, line), tableOf(to, line)];
      if (first && second) {
        model.edge(first.key, second.key, { label: cleanWords(label || ""), fromEnd: ER_LEFT[start], toEnd: ER_RIGHT[end],
          stroke: line2 === ".." ? "dash" : "" }, line);
        return;
      }
    }
    const node = block ? tableOf(block[1], line, { type: "entity" }) : tableOf(row, line);
    if (!node) {
      model.problem(line, `Непонятно: «${row.slice(0, 60)}»`);
    } else if (block) {
      node.rows = node.rows || [];
      node.line = line;
      node.end = line;
      body = block[2] ? null : node;
    }
  });
  if (body) {
    model.problem(body.line, "Не хватает «}» у таблицы");
  }
  for (const node of model.nodes.values()) {
    Object.assign(node, { type: "entity", rows: node.rows || [] });
  }
  return model.settle();
}

// ---------------------------------------------------------------- requirements

export function parseRequirements(text) {
  const model = new GraphModel("requirement");
  let body = null;
  rowsOf(text).forEach((row, line) => {
    if (body) {
      if (row === "}") {
        body.end = line;
        body = null;
      } else if (row) {
        body.members.push(row.replace(/^(\w+)\s*:\s*/,
          (_, name) => `${{ id: "№", text: "", risk: "риск: ", verifymethod: "проверка: ", type: "вид: ",
          docref: "где: " }[name.toLowerCase()] ?? `${name}: `}`));
      }
      return;
    }
    if (!row || /^requirementDiagram$/i.test(row) || isDirection(model, row)) {
      return;
    }
    const block = row.match(/^(\w*[Rr]equirement|designConstraint|element)\s+"?([^"{]+?)"?\s*\{$/);
    const link = row.match(/^(.+?)\s+-\s+(\w+)\s+->\s+(.+)$/);
    const back = row.match(/^(.+?)\s+<-\s+(\w+)\s+-\s+(.+)$/);
    if (block) {
      body = model.node(block[2], { stereotype: block[1], shape: "uml_class", members: [] }, line);
    } else if (link || back) {
      const [from, label, to] = link ? link.slice(1) : [back[3], back[2], back[1]];
      model.edge(model.node(from.trim(), {}, line).key, model.node(to.trim(), {}, line).key, { label: `«${label}»`, stroke: "dash" }, line);
    } else {
      model.problem(line, `Непонятно: «${row.slice(0, 60)}»`);
    }
  });
  for (const node of model.nodes.values()) {
    node.shape = "uml_class";
    node.text = `${node.stereotype ? `«${node.stereotype}»\n` : ""}${node.key}`
      + `${node.members?.length ? `\n--\n${node.members.join("\n")}` : ""}`;
  }
  return model.settle();
}

// ---------------------------------------------------------------- C4, blocks, architecture

const argumentsOf = text => [...text.matchAll(/\s*(\$\w+\s*=\s*)?("(?:[^"\\]|\\.)*"|[^,]*)(?:,|$)/g)].map(([, name, value]) =>
  (name ? "" : cleanWords(value)))
  .filter((value, index, all) => value || index < all.length - 1);

export function parseC4(text) {
  const model = new GraphModel("c4");
  const open = [];
  const inside = () => open[open.length - 1] || "";
  rowsOf(text).forEach((row, line) => {
    const title = row.match(/^title\s+(.+)$/);
    const call = row.match(/^(\w+)\((.*)\)\s*(\{)?$/);
    if (!row || /^C4(?:Context|Container|Component|Dynamic|Deployment)$/.test(row)) {
      return;
    }
    if (title) {
      model.title = title[1];
    } else if (row === "}") {
      const key = open.pop();
      if (key !== undefined) {
        model.groups.get(key).end = line;
      }
    } else if (!call) {
      model.problem(line, `Непонятно: «${row.slice(0, 60)}»`);
    } else {
      const [, word, tail, brace] = call;
      const given = argumentsOf(tail);
      if (/^(?:\w*Boundary|(?:Deployment_)?Node(?:_[LR])?)$/.test(word) && brace) {
        model.group(given[0], { text: given[1] || given[0], parent: inside() }, line);
        open.push(given[0]);
      } else if (/^(?:Bi)?Rel(?:_\w+)?$|^RelIndex$/.test(word)) {
        const [from, to, label = "", how = ""] = word === "RelIndex" ? given.slice(1) : given;
        model.edge(model.node(from, {}, line).key, model.node(to, {}, line).key, { label: how ? `${label} [${how}]` : label,
          fromEnd: word.startsWith("Bi") ? "arrow" : "none" }, line);
      } else if (/^Update/.test(word)) {
        return;
      } else {
        const isInner = /Container|Component/.test(word);
        const [key, name = "", second = "", third = ""] = given;
        const isForeign = word.includes("_Ext");
        const shape = /Db/.test(word) ? "cylinder" : /Queue/.test(word) ? "pill" : /^Person/.test(word) ? "rounded" : "rectangle";
        model.node(key, { shape, group: inside(), color: isForeign ? "gray" : /^Person/.test(word) ? "violet" : isInner ? "teal" : "blue",
          text: [/^Person/.test(word) ? `☺ ${name}` : name, isInner && second ? `[${second}]` : "", isInner ? third
            : second].filter(Boolean)
            .join("\n") }, line);
      }
    }
  });
  if (open.length) {
    model.problem(model.groups.get(open[0]).line, "Не хватает «}»");
  }
  return model.settle();
}

export function parseBlocks(text) {
  const model = new GraphModel("block");
  const open = [];
  const inside = () => open[open.length - 1] || "";
  let count = 0;
  const cells = [];
  let across = 0;
  rowsOf(text).forEach((row, line) => {
    const columns = row.match(/^columns\s+(\d+|auto)$/);
    const group = row.match(/^block(?::([\w-]+))?(?::\d+)?(?:\["([^"]*)"\])?$/);
    if (!row || /^block-beta$|^block$/.test(row) && !line || /^(?:classDef|class)\b/.test(row)) {
      return;
    }
    if (columns) {
      across = inside() ? across : Number(columns[1]) || 0;
      return;
    }
    if (group) {
      count += 1;
      const key = group[1] || `block${count}`;
      model.group(key, { text: group[2] || (group[1] ?? ""), parent: inside() }, line);
      cells.push({ key, line, parent: inside() });
      open.push(key);
      return;
    }
    if (row === "end") {
      const key = open.pop();
      if (key !== undefined) {
        model.groups.get(key).end = line;
      }
      return;
    }
    const look = row.match(/^style\s+(\S+)\s+(.*)$/);
    if (look) {
      const color = plainColor(look[2].match(/fill:\s*([^,;]+)/)?.[1]);
      Object.assign(model.nodes.get(look[1]) || {}, color ? { color } : {});
      return;
    }
    let rest = row;
    let before = "";
    let link = null;
    while (rest) {
      const gap = rest.match(/^space(?::\d+)?\s*/);
      const arrow = rest.match(/^(?:--\s*"([^"]*)"\s*-->|(--?>|---|-->))\s*/);
      const block = rest.match(/^([\w-]+)(?:(\[\("|\(\("|\(\["|\[\["|\{\{"|\["|\("|\{")((?:[^"])*)("\)\]|"\)\)|"\]\)|"\]\]|"\}\}|"\]|"\)|"\}))?(?::(\d+))?\s*/);
      if (gap) {
        rest = rest.slice(gap[0].length);
      } else if (arrow && before) {
        link = { label: arrow[1] || "", toEnd: arrow[2] === "---" ? "none" : "arrow" };
        rest = rest.slice(arrow[0].length);
      } else if (block && block[0]) {
        const shape = { "[(\"": "cylinder", "((\"": "ellipse", "([\"": "pill", "[[\"": "subprocess", "{{\"": "hexagon", "(\"": "rounded",
          "{\"": "diamond" }[block[2]] || "rectangle";
        const isNew = !model.nodes.has(block[1]);
        model.node(block[1], { ...(block[2] ? { text: cleanWords(block[3]), shape } : {}), group: isNew ? inside() : "" }, line);
        if (isNew && !link) {
          cells.push({ key: block[1], line, parent: inside() });
        }
        if (link) {
          model.edge(before, block[1], link, line);
        }
        before = block[1];
        link = null;
        rest = rest.slice(block[0].length);
      } else {
        model.problem(line, `Непонятно: «${rest.slice(0, 40)}»`);
        break;
      }
    }
  });
  model.settle();
  model.columns = across;
  model.cells = cells;
  return model;
}

const ARCHITECTURE_SIGNS = { cloud: "cloud", database: "database", disk: "disk", internet: "globe", server: "server" };

export function parseArchitecture(text) {
  const model = new GraphModel("architecture");
  rowsOf(text).forEach((row, line) => {
    if (!row || /^architecture-beta$/.test(row)) {
      return;
    }
    const thing = row.match(/^(group|service|junction)\s+([\w-]+)(?:\(([^)]*)\))?(?:\[([^\]]*)\])?(?:\s+in\s+([\w-]+))?$/);
    const link = row.match(/^([\w-]+)(?:\{group\})?:([LRTB])\s*(<)?--(>)?\s*([LRTB]):([\w-]+)(?:\{group\})?$/);
    if (thing) {
      const [, kind, key, sign, title = "", parent = ""] = thing;
      if (kind === "group") {
        model.group(key, { text: title || key, parent, sign }, line);
      } else if (kind === "junction") {
        model.node(key, { text: "", shape: "uml_state_start", width: 14, height: 14, group: parent }, line);
      } else {
        model.node(key, { text: title || key, group: parent, sign: sign || "server", shape: { cloud: "gcp_cdn", database: "gcp_sql",
          disk: "aws_ebs", internet: "net_internet", server: "net_server" }[ARCHITECTURE_SIGNS[sign] ? sign : "server"], width: 64,
            height: 64 }, line);
      }
    } else if (link) {
      const side = { L: "left", R: "right", T: "top", B: "bottom" };
      model.edge(model.node(link[1], {}, line).key, model.node(link[6], {}, line).key, { fromEnd: link[3] ? "arrow" : "none",
        toEnd: link[4] ? "arrow" : "none", sides: [side[link[2]], side[link[5]]], letters: [link[2], link[5]] }, line);
    } else {
      model.problem(line, `Непонятно: «${row.slice(0, 60)}»`);
    }
  });
  model.way = "right";
  return model.settle();
}
