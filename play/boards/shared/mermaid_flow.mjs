// Mermaid flowcharts as a model: every shape of a node, every arrow, chains, "&", groups in groups, styles and classes.
import { cleanWords, GraphModel, plainColor } from "./graph_model.mjs";

// Opening and closing brackets of a shape, the longest first.
const BRACKETS = [["(((", ")))", "dfd_many"], ["((", "))", "ellipse"], ["([", "])", "pill"], ["[[", "]]", "subprocess"],
  ["[(", ")]", "cylinder"],
  ["{{", "}}", "hexagon"], ["[/", "/]", "parallelogram"], ["[/", "\\]", "trapezoid"], ["[\\", "\\]", "parallelogram"],
    ["[\\", "/]", "manual"],
  ["[", "]", "rectangle"], ["(", ")", "rounded"], ["{", "}", "diamond"], [">", "]", "uml_signal_receive"]];
export const FLOW_FORM = { dfd_many: ["(((", ")))"], ellipse: ["((", "))"], pill: ["([", "])"], subprocess: ["[[", "]]"],
  cylinder: ["[(", ")]"],
  hexagon: ["{{", "}}"], parallelogram: ["[/", "/]"], trapezoid: ["[/", "\\]"], manual: ["[\\", "/]"], rectangle: ["[", "]"],
    rounded: ["(", ")"],
  diamond: ["{", "}"], uml_signal_receive: [">", "]"] };
// The long names of "A@{ shape: … }".
const NAMED_SHAPES = { rect: "rectangle", rounded: "rounded", stadium: "pill", "fr-rect": "subprocess", subproc: "subprocess",
  cyl: "cylinder",
  cylinder: "cylinder", db: "cylinder", circle: "ellipse", "sm-circ": "uml_state_start", "dbl-circ": "dfd_many", diam: "diamond",
    decision: "diamond",
  hex: "hexagon", "lean-r": "parallelogram", "lean-l": "parallelogram", "trap-b": "trapezoid", "trap-t": "manual",
    odd: "uml_signal_receive",
  doc: "document", docs: "documents", delay: "delay", bolt: "arrow", "notch-rect": "punch_card", fork: "uml_fork",
    "fr-circ": "uml_state_end",
  tri: "triangle", "flip-tri": "merge", "notch-pent": "loop_limit", "win-pane": "storage", "bow-rect": "stored_data",
    "sl-rect": "manual_input",
  "curv-trap": "display", "cross-circ": "sum_junction", text: "note", brace: "brace_left", cloud: "cloud", notch: "punch_card",
    card: "punch_card",
  "manual-file": "merge", "delay-rect": "delay" };
const NAME = /^[\p{L}\p{N}_](?:[\p{L}\p{N}_.]|-(?![-.>])|(?<=[\p{L}\p{N}_])\/(?=[\p{L}\p{N}_]))*/u;
const LINK = /^\s*([<ox](?=[-=]{2}|-\.))?(-{2,}|={2,}|-\.+-?|~{3,})(>|[ox](?=\s|$|\|))?\s*(?:\|([^|]*)\|)?\s*/;
const WORDED = /^\s*([<ox](?=[-=]))?(--|==|-\.)\s*("[^"]*"|[^\s->=.|][^|]*?)\s*(-{2,}|={2,}|\.+-)(>|[ox](?=\s|$))?\s*/;

const headOf = letter => ({ ">": "arrow", "<": "arrow", o: "circle_open", x: "bar" }[letter] || "none");
const strokeOf = body => (body.startsWith("=") ? { lineWidth: 5 } : body.includes(".") ? { stroke: "dash" } : body.startsWith("~")
  ? { isInvisible: true } : {});

function readNode(text) {
  const [name] = text.match(NAME) || [];
  if (!name) {
    return null;
  }
  let rest = text.slice(name.length);
  const node = { key: name, fields: {} };
  const named = rest.match(/^@\{([^}]*)\}/);
  if (named) {
    const pairs = Object.fromEntries([...named[1].matchAll(/([\w-]+)\s*:\s*("[^"]*"|[^,]+)/g)].map(([, field, value]) =>
      [field, value.trim()]));
    Object.assign(node.fields, pairs.label ? { text: cleanWords(pairs.label) } : {}, pairs.shape
      ? { shape: NAMED_SHAPES[pairs.shape.replace(/"/g, "")] || "rectangle" } : {});
    rest = rest.slice(named[0].length);
  }
  for (const [open, close, shape] of BRACKETS) {
    if (!rest.startsWith(open)) {
      continue;
    }
    const isQuoted = rest[open.length] === "\"";
    const from = isQuoted ? rest.indexOf("\"", open.length + 1) + 1 : open.length;
    const end = isQuoted && !from ? -1 : rest.indexOf(close, from);
    const inside = end < 0 ? "" : rest.slice(open.length, end);
    // "[a] --> b[(c)]" must not be read as one long shape.
    if (end < 0 || (!isQuoted && /[\][(){}]/.test(inside) && !/^[^()[\]{}]*(?:\([^()]*\)[^()[\]{}]*)+$/.test(inside))) {
      continue;
    }
    Object.assign(node.fields, { text: cleanWords(inside), shape, ...(open === "[\\" && close === "\\]" ? { flipX: true } : {}) });
    rest = rest.slice(end + close.length);
    break;
  }
  const styled = rest.match(/^:::([\w-]+)/);
  if (styled) {
    node.className = styled[1];
    rest = rest.slice(styled[0].length);
  }
  return { ...node, rest };
}

function stylesOf(text) {
  const style = Object.fromEntries(text.split(/,|;/).map(pair => pair.split(":").map(part => part.trim()))
    .filter(pair => pair.length === 2));
  const fields = {};
  for (const [name, field] of [["fill", "color"], ["stroke", "strokeColor"], ["color", "textColor"]]) {
    const color = plainColor(style[name]);
    if (color) {
      fields[field] = color;
    }
  }
  const width = parseInt(style["stroke-width"], 10);
  return { ...fields, ...(width > 0 ? { lineWidth: Math.min(12, width) } : {}), ...(style["stroke-dasharray"] ? { stroke: "dash" } : {}) };
}

export const WAYS = { TD: "down", TB: "down", BT: "up", LR: "right", RL: "left" };

export function parseFlow(text) {
  const model = new GraphModel("flow");
  const classes = new Map();
  const wearers = [];
  const styles = [];
  const open = [];
  const inside = () => open[open.length - 1] || "";
  const remember = (node, line) => {
    model.node(node.key, { ...node.fields, group: inside() }, line);
    if (node.className) {
      wearers.push([node.key, node.className]);
    }
    return node.key;
  };
  String(text).split(/\r?\n/).forEach((raw, line) => {
    for (const statement of raw.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
      let rest = statement.replace(/%%.*$/, "").trim();
      const head = rest.match(/^(?:graph|flowchart(?:-elk)?)(?:\s+(TD|TB|BT|LR|RL))?$/i);
      if (!rest || head) {
        model.way = head?.[1] ? WAYS[head[1].toUpperCase()] : model.way;
        continue;
      }
      const group = rest.match(/^subgraph\s*(.*)$/);
      if (group) {
        const named = group[1].match(/^([\p{L}\p{N}_.-]+)\s*\[(.*)\]\s*$/u);
        const title = cleanWords(named ? named[2] : group[1]);
        const key = named ? named[1] : group[1].replace(/^"|"$/g, "").trim() || `g${line}`;
        model.group(key, { text: title, parent: inside(), line, hasName: !!named }, line);
        open.push(key);
        continue;
      }
      if (/^end$/i.test(rest)) {
        const key = open.pop();
        if (key === undefined) {
          model.problem(line, "Лишний «end»: группа уже закрыта");
        } else {
          model.groups.get(key).end = line;
        }
        continue;
      }
      const direction = rest.match(/^direction\s+(TD|TB|BT|LR|RL)$/i);
      if (direction) {
        if (inside()) {
          model.groups.get(inside()).way = WAYS[direction[1].toUpperCase()];
        }
        continue;
      }
      const look = rest.match(/^(classDef|class|style|linkStyle|click|accTitle|accDescr)\b:?\s*(.*)$/);
      if (look) {
        const [, word, tail] = look;
        const [names, ...more] = tail.split(/\s+(?=\S)/);
        if (word === "classDef") {
          names.split(",").forEach(name => classes.set(name, stylesOf(more.join(" "))));
        } else if (word === "class") {
          names.split(",").forEach(name => wearers.push([name, more[0]?.replace(/;$/, "")]));
        } else if (word === "style") {
          names.split(",").forEach(name => styles.push([name, stylesOf(more.join(" "))]));
        } else if (word === "linkStyle") {
          styles.push([names, stylesOf(more.join(" ")), true]);
        }
        continue;
      }
      let before = [];
      let link = null;
      while (rest) {
        const found = [];
        for (;;) {
          const node = readNode(rest);
          if (!node) {
            break;
          }
          found.push(remember(node, line));
          rest = node.rest;
          const more = rest.match(/^\s*&\s*/);
          if (!more) {
            break;
          }
          rest = rest.slice(more[0].length);
        }
        if (!found.length) {
          model.problem(line, `Непонятно: «${rest.slice(0, 40)}»`);
          break;
        }
        if (link) {
          before.forEach(from => found.forEach(to => model.edge(from, to, { ...link }, line)));
        }
        before = found;
        link = null;
        const plain = rest.match(LINK);
        const worded = rest.match(WORDED);
        const isWorded = worded && (!plain || (!plain[3] && plain[4] === undefined && plain[2].length === 2));
        if (isWorded) {
          const [whole, start, body, words, , end] = worded;
          link = { label: cleanWords(words), fromEnd: headOf(start), toEnd: headOf(end), ...strokeOf(body) };
          rest = rest.slice(whole.length);
        } else if (plain) {
          const [whole, start, body, end, words] = plain;
          link = { label: cleanWords(words || ""), fromEnd: headOf(start), toEnd: headOf(end), ...strokeOf(body) };
          rest = rest.slice(whole.length);
        } else if (rest.trim()) {
          model.problem(line, `Непонятно: «${rest.trim().slice(0, 40)}»`);
          break;
        }
        if (link && !rest.trim()) {
          model.problem(line, "Стрелка никуда не ведёт");
        }
      }
    }
  });
  open.forEach(key => {
    model.groups.get(key).end = Infinity;
    model.problem(model.groups.get(key).line, `Группа «${model.groups.get(key).text}» не закрыта: нужен «end»`);
  });
  for (const [key, name] of wearers) {
    const wearer = model.nodes.get(key) || model.groups.get(key);
    Object.assign(wearer || {}, classes.get(name) || {});
  }
  if (classes.has("default")) {
    model.nodes.forEach((node, key) => model.nodes.set(key, { ...classes.get("default"), ...node }));
  }
  for (const [name, look, isLine] of styles) {
    if (isLine) {
      const numbers = name === "default" ? model.edges.keys() : name.split(",").map(Number);
      for (const index of numbers) {
        Object.assign(model.edges[index] || {}, look.strokeColor ? { color: look.strokeColor } : {}, look.lineWidth
          ? { lineWidth: look.lineWidth } : {});
      }
    } else {
      Object.assign(model.nodes.get(name) || model.groups.get(name) || {}, look);
    }
  }
  return model.settle();
}
