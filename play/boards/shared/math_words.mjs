// Formulas inside the words of a shape: «Урон $D = \frac{A^2}{A + B}$». A small part of TeX read by ourselves and laid out as letters and
// strokes, so the canvas, the SVG and the PDF show the same. Nothing is run and nothing becomes markup.
import { LINE_HEIGHT, measureText } from "./text.mjs";

const SIGNS = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ",
    lambda: "λ",
  mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ",
    Delta: "Δ",
  Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω", cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓",
    ast: "∗",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈", equiv: "≡", sim: "∼", propto: "∝", infty: "∞", partial: "∂",
    nabla: "∇",
  in: "∈", notin: "∉", subset: "⊂", subseteq: "⊆", cup: "∪", cap: "∩", emptyset: "∅", forall: "∀", exists: "∃", neg: "¬", land: "∧",
    lor: "∨",
  to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐", leftrightarrow: "↔", Leftrightarrow: "⇔", ldots: "…",
    cdots: "⋯",
  dots: "…", degree: "°", circ: "∘", bullet: "•", angle: "∠", perp: "⊥", parallel: "∥", quad: "  ", qquad: "    ", langle: "⟨", rangle: "⟩",
  lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", mathbb: "", prime: "′", percent: "%",
};
const LARGE = { sum: "∑", prod: "∏", int: "∫", oint: "∮", bigcup: "⋃", bigcap: "⋂", lim: "lim", max: "max", min: "min" };
const WORDS = ["sin", "cos", "tan", "cot", "log", "ln", "exp", "arcsin", "arccos", "arctan", "det", "gcd", "mod"];
const OVER = { bar: "line", overline: "line", hat: "hat", vec: "arrow", dot: "dot", tilde: "wave" };
const DEEPEST = 12;
const FORMULA = /\$\$([^$]{1,600})\$\$|\$([^$\n]{1,600})\$|\\\((.{1,600}?)\\\)/g;

export const hasMath = text => typeof text === "string" && (text.includes("$") || text.includes("\\(")) && new RegExp(FORMULA.source)
  .test(text)
  && /[\\^_=+*/<>]|\$\p{L}\$/u.test(text);

// ---------------------------------------------------------------- reading

function tokensOf(text) {
  return text.match(/\\[a-zA-Z]+|\\.|[{}^_&]|\s+|[^\\{}^_&\s]/gu) || [];
}

class Reader {
  constructor(text) {
    this.tokens = tokensOf(text);
    this.at = 0;
  }

  peek() {
    while (/^\s+$/.test(this.tokens[this.at] || "")) {
      this.at += 1;
    }
    return this.tokens[this.at];
  }

  next() {
    const token = this.peek();
    this.at += 1;
    return token;
  }

  // One thing after a command: a group in braces or a single sign.
  part(depth) {
    if (this.peek() === "{") {
      this.next();
      return this.list(depth, "}");
    }
    const single = this.atom(depth);
    return single ? [single] : [];
  }

  words() {
    if (this.peek() !== "{") {
      return this.next() || "";
    }
    this.next();
    let text = "";
    while (this.at < this.tokens.length && this.tokens[this.at] !== "}") {
      text += this.tokens[this.at];
      this.at += 1;
    }
    this.at += 1;
    return text;
  }

  list(depth, until = "") {
    const items = [];
    while (this.peek() !== undefined) {
      if (this.peek() === until) {
        this.next();
        break;
      }
      const item = this.atom(depth);
      if (item) {
        items.push(item);
      }
    }
    return items;
  }

  atom(depth) {
    if (depth > DEEPEST) {
      this.at = this.tokens.length;
      return { text: "…" };
    }
    const token = this.next();
    if (token === undefined || token === "}" || token === "&") {
      return null;
    }
    let item;
    if (token === "{") {
      item = { list: this.list(depth + 1, "}") };
    } else if (token === "^" || token === "_") {
      item = { text: "" };
      this.at -= 1;
    } else if (token.startsWith("\\")) {
      item = this.command(token.slice(1), depth);
    } else {
      item = { text: { "-": "−", "*": "∗" }[token] || token, isItalic: /\p{L}/u.test(token), isSign: /[=<>+\-×]/.test(token) };
    }
    while (item && ["^", "_"].includes(this.peek())) {
      const place = this.next() === "^" ? "above" : "below";
      item = item.base && !item[place] ? { ...item, [place]: this.part(depth + 1) } : { base: item, [place]: this.part(depth + 1) };
    }
    return item;
  }

  command(name, depth) {
    if (["frac", "dfrac", "tfrac"].includes(name)) {
      return { top: this.part(depth + 1), bottom: this.part(depth + 1) };
    }
    if (name === "sqrt") {
      if (this.peek() === "[") {
        while (this.peek() !== undefined && this.next() !== "]") {
          // The power of a root is left out: «кубический корень» is rare in the studio's formulas.
        }
      }
      return { root: this.part(depth + 1) };
    }
    if (OVER[name]) {
      return { over: this.part(depth + 1), sign: OVER[name] };
    }
    if (["text", "mathrm", "operatorname", "mathbf", "textbf"].includes(name)) {
      return { text: this.words(), isBold: /bf$/.test(name) };
    }
    if (["left", "right", "big", "Big", "displaystyle", "limits"].includes(name)) {
      const bracket = /^(?:left|right|big|Big)$/.test(name) ? this.next() : "";
      return { text: bracket === "." || !bracket ? "" : SIGNS[bracket.slice(1)] ?? bracket.replace("\\", "") };
    }
    if (LARGE[name]) {
      return { text: LARGE[name], isLarge: LARGE[name].length === 1, hasLimits: name !== "int" };
    }
    if (WORDS.includes(name)) {
      return { text: `${name} ` };
    }
    const sign = SIGNS[name] ?? ({ ",": " ", ";": " ", ":": " ", "!": "", " ": " ", "\\": " " }[name] ?? name);
    return { text: sign, isSign: /[≤≥≠≈≡→⇒×±∈]/.test(sign) };
  }
}

// ---------------------------------------------------------------- places: every box knows how far it reaches above and below its line

const pieceOf = (text, size, more = {}) => ({ width: measureText(text, size, more.bold), above: size * 0.78, below: size * 0.24,
  letters: [{ text, x: 0, y: 0, size, ...more }], strokes: [] });
const shifted = (box, x, y) => ({ letters: box.letters.map(entry => ({ ...entry, x: entry.x + x, y: entry.y + y })),
  strokes: box.strokes.map(points => points.map(([left, top]) => [left + x, top + y])) });

function join(boxes, width, above, below, strokes = []) {
  return { width, above, below, letters: boxes.flatMap(box => box.letters), strokes: [...boxes.flatMap(box => box.strokes), ...strokes] };
}

function rowOf(items, size) {
  let x = 0;
  const boxes = items.map(item => {
    const box = boxOf(item, size);
    const gap = item.isSign ? size * 0.22 : 0;
    x += box.width + gap * 2;
    return { box, at: x - box.width - gap };
  });
  return join(boxes.map(({ box, at }) => shifted(box, at, 0)), x, Math.max(size * 0.78, ...boxes.map(({ box }) => box.above)),
    Math.max(size * 0.24, ...boxes.map(({ box }) => box.below)));
}

function boxOf(item, size) {
  const small = Math.max(7, size * 0.7);
  if (item.list) {
    return rowOf(item.list, size);
  }
  if (item.top) {
    const [top, bottom] = [rowOf(item.top, size * 0.86), rowOf(item.bottom, size * 0.86)];
    const width = Math.max(top.width, bottom.width) + size * 0.3;
    const line = -size * 0.28;
    const [up, down] = [line - size * 0.14 - top.below, line + size * 0.14 + bottom.above];
    return join([shifted(top, (width - top.width) / 2, up), shifted(bottom, (width - bottom.width) / 2, down)], width, top.above - up,
      down + bottom.below, [[[size * 0.05, line], [width - size * 0.05, line]]]);
  }
  if (item.root) {
    const inner = rowOf(item.root, size);
    const [left, top] = [size * 0.62, -inner.above - size * 0.14];
    return join([shifted(inner, left, 0)], inner.width + left + size * 0.1, -top, inner.below,
      [[[0, -size * 0.25], [size * 0.16, -size * 0.32],
      [size * 0.32, inner.below * 0.8], [size * 0.54, top], [inner.width + left + size * 0.06, top]]]);
  }
  if (item.over) {
    const inner = rowOf(item.over, size);
    const top = -inner.above - size * 0.06;
    const [middle, end] = [inner.width / 2, inner.width];
    const strokes = { line: [[[0, top], [end, top]]], hat: [[[middle - size * 0.18, top], [middle, top - size * 0.14],
      [middle + size * 0.18, top]]],
      arrow: [[[0, top], [end, top]], [[end - size * 0.14, top - size * 0.1], [end, top], [end - size * 0.14, top + size * 0.1]]],
      dot: [[[middle, top], [middle + 0.5, top]]],
      wave: [[[middle - size * 0.2, top], [middle - size * 0.08, top - size * 0.1], [middle + size * 0.08, top],
        [middle + size * 0.2, top - size * 0.1]]]
    }[item.sign];
    return join([inner], inner.width, -top + size * 0.16, inner.below, strokes);
  }
  if (item.base) {
    const base = boxOf(item.base, size);
    const above = item.above && rowOf(item.above, small);
    const below = item.below && rowOf(item.below, small);
    if (item.base.hasLimits) {
      const width = Math.max(base.width, above?.width || 0, below?.width || 0);
      const [up, down] = [-base.above - (above?.below || 0) - 1, base.below + (below?.above || 0) + 1];
      return join([shifted(base, (width - base.width) / 2, 0), ...(above ? [shifted(above, (width - above.width) / 2, up)] : []),
        ...(below ? [shifted(below, (width - below.width) / 2, down)] : [])], width, above ? above.above - up : base.above,
      below ? down + below.below : base.below);
    }
    const [up, down] = [-Math.max(size * 0.38, base.above - size * 0.36), Math.max(size * 0.2, base.below)];
    return join([base, ...(above ? [shifted(above, base.width + 1, up)] : []), ...(below ? [shifted(below, base.width + 1, down)] : [])],
      base.width + 1 + Math.max(above?.width || 0, below?.width || 0), Math.max(base.above, above ? above.above - up : 0),
      Math.max(base.below, below ? down + below.below : 0));
  }
  const large = item.isLarge ? size * 1.45 : size;
  const box = pieceOf(item.text, large, { italic: item.isItalic, bold: item.isBold });
  return item.isLarge ? { ...shifted(box, 0, size * 0.2), width: box.width, above: box.above - size * 0.2, below: box.below
    + size * 0.2 } : box;
}

export const formulaBox = (text, size) => rowOf(new Reader(text).list(0), size);

// ---------------------------------------------------------------- words with formulas between them

function rowsAt(text, width, size, bold) {
  const rows = [];
  for (const line of text.split("\n")) {
    let row = { width: 0, items: [], above: size * 0.78, below: size * 0.24 };
    const put = (box, isSpace) => {
      if (row.width + box.width > width && row.items.length && !isSpace) {
        rows.push(row);
        row = { width: 0, items: [], above: size * 0.78, below: size * 0.24 };
      }
      row.items.push({ box, x: row.width });
      row.width += box.width;
      row.above = Math.max(row.above, box.above);
      row.below = Math.max(row.below, box.below);
    };
    let from = 0;
    for (const match of line.matchAll(FORMULA)) {
      wordsInto(line.slice(from, match.index), size, bold, put);
      put(formulaBox(match[1] ?? match[2] ?? match[3], size), false);
      from = match.index + match[0].length;
    }
    wordsInto(line.slice(from), size, bold, put);
    rows.push(row);
  }
  return rows;
}

const wordsInto = (text, size, bold, put) => (text.match(/\s+|\S+/g) || []).forEach(word => put(pieceOf(word, size, { bold }),
  !word.trim()));
const heightOf = (rows, size) => rows.reduce((sum, row) => sum + row.above + row.below + size * (LINE_HEIGHT - 1), 0);

// Parts for the words of an object: the same box and look as textBlock of parts.mjs takes.
export function mathBlock(text, box, { align = "center", valign = "middle", color, size, bold, largest = 24 }) {
  let used = size || largest;
  let rows = rowsAt(text, box.width, used, bold);
  while (!size && used > 9 && (heightOf(rows, used) > box.height || rows.some(row => row.width > box.width))) {
    used -= 1;
    rows = rowsAt(text, box.width, used, bold);
  }
  const free = box.height - heightOf(rows, used);
  let top = box.y + { top: 0, middle: free / 2, bottom: free }[valign];
  const parts = [];
  const strokes = [];
  for (const row of rows) {
    const left = box.x + { left: 0, center: (box.width - row.width) / 2, right: box.width - row.width }[align];
    const line = top + row.above;
    for (const { box: piece, x } of row.items) {
      piece.letters.filter(entry => entry.text.trim())
        .forEach(entry => parts.push({ lines: [{ text: entry.text, x: left + x + entry.x, y: line + entry.y }],
        size: entry.size, bold: entry.bold, italic: entry.italic, color, anchor: "start" }));
      piece.strokes.forEach(points => strokes.push(points.map(([across, down], index) =>
          `${index ? "L" : "M"}${Math.round((left + x + across) * 10) / 10} ${
        Math.round((line + down) * 10) / 10}`).join("")));
    }
    top += row.above + row.below + used * (LINE_HEIGHT - 1);
  }
  return [...parts, ...(strokes.length ? [{ path: strokes.join(""), stroke: color, strokeWidth: Math.max(1, used / 14), round: true }]
    : [])];
}
