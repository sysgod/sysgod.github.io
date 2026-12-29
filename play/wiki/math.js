// Formulas: the usual part of TeX as MathML, which the browser draws itself. What is not known here is shown as its own characters.
const SPACE = "http://www.w3.org/1998/Math/MathML";
const GREEK = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι",
  kappa: "κ",
  lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ",
  omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω", infty: "∞",
  partial: "∂", nabla: "∇", emptyset: "∅", ell: "ℓ", hbar: "ℏ", Re: "ℜ", Im: "ℑ", aleph: "ℵ", ldots: "…", cdots: "⋯", vdots: "⋮",
  ddots: "⋱" };
const SIGNS = { times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", ast: "∗", star: "⋆", circ: "∘", bullet: "•", oplus: "⊕", otimes: "⊗",
  le: "≤",
  leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡", sim: "∼", simeq: "≃", cong: "≅", propto: "∝", ll: "≪", gg: "≫",
  in: "∈", notin: "∉", ni: "∋", subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇", cup: "∪", cap: "∩", setminus: "∖", land: "∧",
  lor: "∨",
  lnot: "¬", neg: "¬", forall: "∀", exists: "∃", to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐",
  leftrightarrow: "↔",
  Leftrightarrow: "⇔", iff: "⇔", implies: "⇒", mapsto: "↦", uparrow: "↑", downarrow: "↓", mid: "∣", parallel: "∥", perp: "⊥", angle: "∠",
  colon: ":", top: "⊤", bot: "⊥", vdash: "⊢", models: "⊨", triangle: "△", square: "□", diamond: "⋄", wedge: "∧", vee: "∨", oslash: "⊘",
  odot: "⊙",
  ominus: "⊖", amalg: "⨿", prec: "≺", succ: "≻", preceq: "⪯", succeq: "⪰", asymp: "≍", doteq: "≐", longrightarrow: "⟶", longleftarrow: "⟵",
  Longrightarrow: "⟹", Longleftarrow: "⟸", longmapsto: "⟼", hookrightarrow: "↪", hookleftarrow: "↩", rightleftharpoons: "⇌",
  rightharpoonup: "⇀",
  updownarrow: "↕", Uparrow: "⇑", Downarrow: "⇓", nearrow: "↗", searrow: "↘", swarrow: "↙", nwarrow: "↖", because: "∵", therefore: "∴",
  nexists: "∄", subsetneq: "⊊", supsetneq: "⊋", lesssim: "≲", gtrsim: "≳", checkmark: "✓", degree: "°", prime: "′", dagger: "†", lt: "<",
  gt: ">",
  langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", lbrace: "{", rbrace: "}", vert: "|", Vert: "‖" };
const BIG = { sum: "∑", prod: "∏", int: "∫", iint: "∬", iiint: "∭", oint: "∮", bigcup: "⋃", bigcap: "⋂", coprod: "∐" };
const FUNCTIONS = ["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "log", "ln", "lg", "exp",
  "min", "max",
  "sup", "inf", "lim", "det", "dim", "ker", "gcd", "deg", "arg", "Pr"];
const UNDER = ["lim", "min", "max", "sup", "inf"];
const ACCENTS = { hat: "^", widehat: "^", bar: "¯", overline: "¯", tilde: "~", widetilde: "~", vec: "→", dot: "˙", ddot: "¨" };
const STYLES = { mathbf: "bold", boldsymbol: "bold-italic", mathbb: "double-struck", mathcal: "script", mathfrak: "fraktur",
  mathrm: "normal",
  mathsf: "sans-serif", mathtt: "monospace", mathit: "italic" };
// Letters of the styles stand in Unicode one after another: bold A is U+1D400.
const STYLE_START = { bold: 0x1D400, "bold-italic": 0x1D468, script: 0x1D4D0, fraktur: 0x1D56C, "double-struck": 0x1D538,
  "sans-serif": 0x1D5A0,
  monospace: 0x1D670 };
const STYLE_HOLES = { "double-struck": { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" } };
const SPACES = { ",": "0.17em", ":": "0.22em", ";": "0.28em", "!": "-0.17em", " ": "0.25em", quad: "1em", qquad: "2em" };
const FENCES = { matrix: ["", ""], pmatrix: ["(", ")"], bmatrix: ["[", "]"], Bmatrix: ["{", "}"], vmatrix: ["|", "|"], Vmatrix: ["‖", "‖"],
  smallmatrix: ["", ""], gather: ["", ""], gathered: ["", ""], split: ["", ""],
  rcases: ["", "}"], cases: ["{", ""],
  aligned: ["", ""], align: ["", ""], array: ["", ""] };
const DEPTH = 40;

function node(name, attributes = {}, ...children) {
  const element = document.createElementNS(SPACE, name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
  element.append(...children);
  return element;
}

const row = nodes => (nodes.length === 1 ? nodes[0] : node("mrow", {}, ...nodes));
const styled = (text, style) => [...text].map(letter => {
  const start = STYLE_START[style];
  const at = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz".indexOf(letter);
  return start && at >= 0 ? STYLE_HOLES[style]?.[letter] || String.fromCodePoint(start + at) : letter;
}).join("");

const COLOUR_WORDS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];

// \\ce{2H2 + O2 -> 2H2O}: letters stand upright, numbers behind a letter go down, charges go up, arrows may have words over them.
const CHEMISTRY = /(<=>|<->|->|<-)(?:\[([^\]]*)\])?|(?<=^|[\s(+])(\d+(?:[.,/]\d+)?)|([A-Z][a-z]?|[a-z]+)|([)\]])|([([])|\^\{?([^}\s]*)\}?|_\{?([^}\s]*)\}?|(\d+)|([+-])|(\s+)|([\s\S])/g;
const CHEMISTRY_ARROWS = { "->": "⟶", "<-": "⟵", "<->": "⟷", "<=>": "⇌" };
function chemistry(text) {
  const nodes = [];
  const attach = (upper, lower) => {
    const last = nodes.pop() || node("mrow");
    nodes.push(node(upper && lower ? "msubsup" : upper ? "msup" : "msub", {}, last,
      ...[lower, upper].filter(Boolean).map(words => node("mtext", {}, words))));
  };
  let isAfterLetter = false;
  for (const [, arrow, over, count, letters, close, open, upper, lower, number, sign, space, other] of text.matchAll(CHEMISTRY)) {
    const wasAfterLetter = isAfterLetter;
    isAfterLetter = !!(letters || close) || (wasAfterLetter && !!(number || lower));
    if (arrow) {
      const line = node("mo", { stretchy: "true", minsize: "1.8em" }, CHEMISTRY_ARROWS[arrow]);
      nodes.push(over ? node("mover", {}, line, node("mtext", {}, ` ${over} `)) : line);
    } else if (count) {
      nodes.push(node("mn", {}, count), node("mspace", { width: "0.12em" }));
    } else if (letters) {
      nodes.push(node("mtext", {}, letters));
    } else if (open || close) {
      nodes.push(node("mo", { stretchy: "false" }, open || close));
    } else if (upper !== undefined) {
      attach(upper.replace("-", "−"), "");
    } else if (lower !== undefined || number) {
      (wasAfterLetter ? () => attach("", lower || number) : () => nodes.push(node("mn", {}, number || lower)))();
    } else if (sign && wasAfterLetter) {
      attach(sign === "-" ? "−" : "+", "");
    } else if (sign) {
      nodes.push(node("mo", {}, sign === "-" ? "−" : "+"));
    } else if (space) {
      isAfterLetter = false;
    } else {
      nodes.push(node("mo", {}, other === "*" ? "·" : other));
    }
  }
  return nodes;
}

class Reader {
  constructor(text) {
    this.tokens = text.match(/\\[A-Za-z]+|\\[\s\S]|\d+(?:[.,]\d+)?|\s+|[\s\S]/g) || [];
    this.at = 0;
    this.depth = 0;
  }

  skipSpace() {
    while (/^\s+$/.test(this.tokens[this.at] || "")) {
      this.at++;
    }
  }

  peek() {
    this.skipSpace();
    return this.tokens[this.at];
  }

  next() {
    this.skipSpace();
    return this.tokens[this.at++];
  }

  // The words of {…} as they are written.
  rawGroup() {
    if (this.peek() !== "{") {
      return this.next() || "";
    }
    this.at++;
    let text = "";
    for (let level = 1; this.at < this.tokens.length; this.at++) {
      const token = this.tokens[this.at];
      level += token === "{" ? 1 : token === "}" ? -1 : 0;
      if (!level) {
        this.at++;
        break;
      }
      text += token;
    }
    return text;
  }

  argument() {
    if (this.peek() === "{") {
      this.at++;
      return row(this.list(token => token === "}"));
    }
    return this.atom() || node("mrow");
  }

  list(isEnd) {
    const nodes = [];
    if (++this.depth > DEPTH) {
      throw new Error("Слишком много вложенных скобок");
    }
    while (this.at < this.tokens.length) {
      const token = this.peek();
      if (token === undefined || isEnd(token)) {
        this.at += token === undefined ? 0 : 1;
        this.endToken = token;
        break;
      }
      nodes.push(this.withScripts());
    }
    this.depth--;
    return nodes.filter(Boolean);
  }

  withScripts() {
    const base = this.atom();
    let lower = null;
    let upper = null;
    for (let mark = this.peek(); mark === "_" || mark === "^" || mark === "'"; mark = this.peek()) {
      this.at++;
      if (mark === "_") {
        lower = this.argument();
      } else {
        upper = mark === "'" ? node("mo", {}, "′") : this.argument();
      }
    }
    if (!lower && !upper) {
      return base;
    }
    const isUnder = base?.dataset?.limits || base?.getAttribute?.("data-limits");
    const names = isUnder ? ["munder", "mover", "munderover"] : ["msub", "msup", "msubsup"];
    const name = lower && upper ? names[2] : lower ? names[0] : names[1];
    return node(name, {}, base || node("mrow"), ...[lower, upper].filter(Boolean));
  }

  // [ … ] after a command, or null.
  bracketed() {
    if (this.peek() !== "[") {
      return null;
    }
    this.at++;
    return row(this.list(token => token === "]"));
  }

  lines() {
    const lines = [];
    do {
      lines.push(this.list(token => token === "\\\\"));
    } while (this.endToken === "\\\\" && this.at < this.tokens.length);
    return lines;
  }

  fenced() {
    const open = this.next();
    const inner = this.list(token => token === "\\right");
    const close = this.next();
    const sign = token => (token === "." || !token ? "" : SIGNS[token.slice(1)] || token.replace("\\", ""));
    return node("mrow", {}, node("mo", { stretchy: "true", fence: "true" }, sign(open)), ...inner,
      node("mo", { stretchy: "true", fence: "true" }, sign(close)));
  }

  environment() {
    const name = this.rawGroup().replace(/\*$/, "");
    const columnKinds = name === "array" ? [...this.rawGroup()].map(letter => ({ l: "left", c: "center", r: "right" })[letter]).filter(
      Boolean).join(" ") : "";
    const lines = [[]];
    for (let isOpen = true; isOpen && this.at < this.tokens.length;) {
      const cell = this.list(token => token === "&" || token === "\\\\" || token === "\\end");
      lines[lines.length - 1].push(cell);
      if (this.endToken === "\\\\") {
        lines.push([]);
      } else if (this.endToken !== "&") {
        this.rawGroup();
        isOpen = false;
      }
    }
    const [open, close] = FENCES[name] || ["", ""];
        // aligned: columns go in pairs, the sign of equality of one line stands under the one above it.
    const isPaired = ["aligned", "align", "split"].includes(name);
    const most = Math.max(...lines.map(cells => cells.length));
    const columns = isPaired ? Array.from({ length: most }, (_, index) => (index % 2 ? "left" : "right")).join(" ") : columnKinds
      || (["cases", "rcases"].includes(name) ? "left" : "center");
    const grid = node(
      "mtable", { columnalign: columns, ...(isPaired ? { displaystyle: "true", columnspacing: "0.2em", class: "math-paired" } : {}) },
      ...lines.filter(cells => cells.some(cell => cell.length))
      .map(cells => node("mtr", {}, ...cells.map((cell, index) => {
        const place = node("mtd", {}, ...cell);
        place.style && (
          place.style.textAlign = columns.split(" ")[Math.min(index, columns.split(" ").length - 1)]);   // Chrome does not read columnalign
        return place;
      }))));
    return node("mrow", {}, open ? node("mo", { stretchy: "true", fence: "true" }, open) : "", grid,
      close ? node("mo", { stretchy: "true", fence: "true" }, close) : "");
  }

  command(name) {
    if (GREEK[name]) {
      return node("mi", {}, GREEK[name]);
    }
    if (SIGNS[name]) {
      return node("mo", {}, SIGNS[name]);
    }
    if (BIG[name]) {
      return node("mo", { largeop: "true", ...(/int/.test(name) ? {} : { "data-limits": "1", movablelimits: "false" }) }, BIG[name]);
    }
    if (FUNCTIONS.includes(name)) {
      return node("mi", UNDER.includes(name) ? { "data-limits": "1", mathvariant: "normal" } : { mathvariant: "normal" }, name);
    }
    if (SPACES[name]) {
      return node("mspace", { width: SPACES[name] });
    }
    if (ACCENTS[name]) {
      return node("mover", { accent: "true" }, this.argument(), node("mo", { stretchy: String(/over|wide/.test(name)) }, ACCENTS[name]));
    }
    if (STYLES[name]) {
      const text = this.rawGroup();
      return node("mi", { mathvariant: "normal" }, styled(text, STYLES[name]));
    }
    switch (name) {
      case "frac":
      case "dfrac":
      case "tfrac": return node("mfrac", {}, this.argument(), this.argument());
      case "binom": return node("mrow", {}, node("mo", { stretchy: "true" }, "("), node("mfrac", { linethickness: "0" }, this.argument(),
        this.argument()), node("mo", { stretchy: "true" }, ")"));
      case "sqrt": {
        if (this.peek() !== "[") {
          return node("msqrt", {}, this.argument());
        }
        this.at++;
        const degree = row(this.list(token => token === "]"));
        return node("mroot", {}, this.argument(), degree);
      }
      case "underline": return node("munder", {}, this.argument(), node("mo", { stretchy: "true" }, "_"));
      case "overbrace": return node("mover", { "data-limits": "1" }, this.argument(), node("mo", { stretchy: "true" }, "⏞"));
      case "overset":
      case "stackrel": {
        const above = this.argument();
        return node("mover", {}, this.argument(), above);
      }
      case "underset": {
        const below = this.argument();
        return node("munder", { "data-limits": "1" }, this.argument(), below);
      }
      case "xrightarrow":
      case "xleftarrow": {
        const below = this.bracketed();
        const above = this.argument();
        const arrow = node("mo", { stretchy: "true" }, name === "xrightarrow" ? "⟶" : "⟵");
        return below ? node("munderover", {}, arrow, below, above) : node("mover", {}, arrow, above);
      }
      case "substack": {
        const inner = new Reader(this.rawGroup()).lines();
        return node("mtable", {}, ...inner.map(cells => node("mtr", {}, node("mtd", {}, ...cells))));
      }
      case "ce": return row(chemistry(this.rawGroup()));
      case "pmod": return node("mrow", {}, node("mspace", { width: "0.5em" }), node("mo", {}, "("), node("mtext", {}, "mod"),
        node("mspace", { width: "0.35em" }), this.argument(), node("mo", {}, ")"));
      case "bmod": return node("mo", {}, "mod");
      case "not": return node("mo", {}, `${this.atom()?.textContent || ""}\u0338`);
      case "boxed": {
        const box = node("mrow", { class: "math-boxed" }, this.argument());
        return box;
      }
      case "cancel": return node("mrow", { class: "math-cancel" }, this.argument());
      case "color": {
        this.rawGroup();
        return null;
      }
      case "textcolor": {
        const colour = this.rawGroup().trim();
        return node("mrow", COLOUR_WORDS.includes(colour) ? { class: `ink-${colour}` } : {}, this.argument());
      }
      case "tag": return node("mtext", { class: "math-tag" }, `(${this.rawGroup()})`);
      case "hline":
      case "nonumber":
      case "notag": return null;
      case "big": case "Big": case "bigg": case "Bigg":
      case "bigl": case "bigr": case "Bigl": case "Bigr": case "biggl": case "biggr": case "Biggl": case "Biggr": {
        const sign = this.next() || "";
        const size = { b: name.startsWith("bigg") ? "2.2em" : "1.2em", B: name.startsWith("Bigg") ? "2.8em" : "1.7em" }[name[0]];
        return node("mo", { stretchy: "true", symmetric: "true", minsize: size, maxsize: size }, SIGNS[sign.slice(1)]
          || sign.replace("\\", ""));
      }
      case "underbrace": return node("munder", { "data-limits": "1" }, this.argument(), node("mo", { stretchy: "true" }, "⏟"));
      case "text":
      case "textbf":
      case "operatorname": return node("mtext", {}, this.rawGroup());
      case "left": return this.fenced();
      case "begin": return this.environment();
      case "displaystyle":
      case "limits":
      case "nolimits": return null;
      case "\\": return node("mspace", { linebreak: "newline" });
      default: return name.length === 1 && /[^A-Za-z]/.test(name) ? node("mo", {}, name)
        : node("mtext", { class: "math-unknown" }, `\\${name}`);
    }
  }

  atom() {
    const token = this.next();
    if (token === undefined || token === "}" || token === "&") {
      return null;
    }
    if (token === "{") {
      return row(this.list(entry => entry === "}"));
    }
    if (token[0] === "\\") {
      return this.command(token.slice(1));
    }
    if (/^\d/.test(token)) {
      return node("mn", {}, token);
    }
    if (/^\p{L}$/u.test(token)) {
      return node("mi", {}, token);
    }
    return node("mo", "()[]|".includes(token) ? { stretchy: "false" } : {}, token === "-" ? "−" : token === "*" ? "∗" : token);
  }
}

export function drawMath(text, isBlock = false) {
  const math = document.createElementNS(SPACE, "math");
  math.setAttribute("display", isBlock ? "block" : "inline");
  try {
    math.append(node("mrow", {}, ...new Reader(text.slice(0, 5000)).list(() => false)));
  } catch {
    math.append(node("mtext", {}, text));
  }
  return math;
}
