// The look of somebody else's page: only its colours, one of our fonts and how round the corners are. Words and pictures are never taken.
// Everything is read by walking the text once, because the text comes from a stranger.
import { FONT_STACKS } from "./fonts.mjs";
import { piecesOf } from "./html_words.mjs";
import { contrast, lightOf, mix } from "./proto_skins.mjs";

const MOST = { rules: 12000, letters: 900000, block: 6000 };
const NAMED = { white: "#ffffff", black: "#000000", red: "#ff0000", blue: "#0000ff", green: "#008000", navy: "#000080", teal: "#008080",
  orange: "#ffa500", gold: "#ffd700", purple: "#800080", gray: "#808080", grey: "#808080", silver: "#c0c0c0", tomato: "#ff6347", crimson: "#dc143c" };

const hex = parts => `#${parts.map(part => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, "0")).join("")}`;

function fromHsl(turn, full, light) {
  const reach = full * Math.min(light, 1 - light);
  const at = step => {
    const place = (step + turn / 30) % 12;
    return light - reach * Math.max(-1, Math.min(place - 3, 9 - place, 1));
  };
  return hex([at(0) * 255, at(8) * 255, at(4) * 255]);
}

// "#abc", "rgb(1 2 3 / 40%)", "hsl(…)" or a name -> "#aabbcc"; "" for anything else and for what can be seen through.
export function colorOf(text) {
  const value = String(text).trim().toLowerCase().slice(0, 80);
  if (Object.hasOwn(NAMED, value)) {
    return NAMED[value];
  }
  const short = value.match(/^#([0-9a-f]{3,8})$/)?.[1];
  if (short) {
    const long = short.length <= 4 ? [...short].map(letter => letter + letter).join("") : short;
    return long.length === 6 || (long.length === 8 && parseInt(long.slice(6), 16) > 127) ? `#${long.slice(0, 6)}` : "";
  }
  const [, kind, inside] = value.match(/^(rgb|hsl)a?\(([^()]{3,60})\)$/) || [];
  const parts = inside?.split(/[\s,/]+/).filter(Boolean) || [];
  if (parts.length < 3) {
    return "";
  }
  const share = part => (part.endsWith("%") ? parseFloat(part) / 100 : parseFloat(part));
  if (parts[3] !== undefined && !(share(parts[3]) > 0.5)) {
    return "";
  }
  const numbers = parts.slice(0, 3).map(part => parseFloat(part));
  if (!numbers.every(Number.isFinite)) {
    return "";
  }
  return kind === "rgb" ? hex(parts.slice(0, 3).map(part => (part.endsWith("%") ? share(part) * 255 : parseFloat(part))))
    : fromHsl(((numbers[0] % 360) + 360) % 360, Math.min(1, numbers[1] / 100), Math.min(1, numbers[2] / 100));
}

// [{ selector, set: Map name -> value }] of all plain rules, those inside of @media too.
export function rulesOf(given) {
  const css = given.slice(0, MOST.letters);
  const rules = [];
  let start = 0;
  for (let at = 0; at < css.length && rules.length < MOST.rules; at++) {
    const letter = css[at];
    if (letter === "/" && css[at + 1] === "*") {
      const end = css.indexOf("*/", at + 2);
      at = end < 0 ? css.length : end + 1;
      start = at + 1;
    } else if (letter === ";" || letter === "}") {
      start = at + 1;
    } else if (letter === "{") {
      const selector = css.slice(Math.max(start, at - 400), at).trim().toLowerCase();
      start = at + 1;
      if (selector.startsWith("@") && !selector.startsWith("@font-face")) {
        continue;
      }
      const end = css.indexOf("}", at);
      const until = end < 0 ? css.length : end;
      const set = new Map();
      for (const line of css.slice(at + 1, Math.min(until, at + MOST.block)).split(";")) {
        const colon = line.indexOf(":");
        colon > 0 && set.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).replace("!important", "").trim());
      }
      rules.push({ selector, set });
      at = until;
      start = until + 1;
    }
  }
  return rules;
}

function solved(value, names, depth = 0) {
  const from = value.indexOf("var(");
  if (from < 0 || depth > 5) {
    return value;
  }
  const until = value.indexOf(")", from);
  const [name, usual = ""] = value.slice(from + 4, until < 0 ? value.length : until).split(",");
  return solved(`${value.slice(0, from)}${names.get(name.trim().toLowerCase()) ?? usual.trim()}${until < 0 ? "" : value.slice(until + 1)}`, names, depth + 1);
}

function fontFor(families) {
  for (const family of families.toLowerCase().replace(/["']/g, "").split(",").map(entry => entry.trim()).slice(0, 12)) {
    const generic = { serif: "serif", "sans-serif": "sans", "system-ui": "sans", "ui-rounded": "trebuchet", monospace: "mono", cursive: "hand" }[family];
    if (generic) {
      return generic;
    }
    const own = Object.entries(FONT_STACKS).find(([, stack]) => stack.toLowerCase().replace(/"/g, "").split(",")[0].trim() === family);
    if (own) {
      return own[0];
    }
  }
  return "sans";
}

// How much of a colour it is: grey, white and black have none.
const strength = color => {
  const parts = [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16));
  return (Math.max(...parts) - Math.min(...parts)) / 255;
};
const IS_PAGE = /(^|,)\s*(html|body|:root|#root|#app|main)\s*(,|$)/;
const IS_BUTTON = /button|btn|submit|cta|primary/;
const IS_PLATE = /card|panel|header|nav|modal|tile|surface|box/;
const IS_HOVER = /:(hover|active|focus|disabled|visited)/;

// styles: texts of CSS; themeColor: what the page itself names its colour. -> { accent, ground, plate, ink, line, font, round } + found
export function lookFrom(styles, { themeColor = "" } = {}) {
  const rules = styles.flatMap(rulesOf);
  const names = new Map();
  rules.forEach(({ set }) => set.forEach((value, name) => name.startsWith("--") && !names.has(name) && names.set(name, value)));
  const votes = { ground: new Map(), ink: new Map(), accent: new Map(), plate: new Map(), line: new Map() };
  const vote = (role, color, weight) => color && votes[role].set(color, (votes[role].get(color) || 0) + weight);
  const rounds = [];
  let families = "";
  for (const { selector, set } of rules) {
    if (IS_HOVER.test(selector) || selector.startsWith("@font-face")) {
      continue;
    }
    const read = name => (set.has(name) ? solved(set.get(name), names) : "");
    const paint = colorOf(read("background-color")) || firstColor(read("background"));
    const letters = colorOf(read("color"));
    const [isPage, isButton, isPlate] = [IS_PAGE, IS_BUTTON, IS_PLATE].map(pattern => pattern.test(selector));
    if (paint) {
      isPage && vote("ground", paint, 50);
      strength(paint) > 0.25 && vote("accent", paint, isButton ? 12 : 1);
      strength(paint) <= 0.25 && isPlate && vote("plate", paint, 4);
    }
    if (letters) {
      isPage ? vote("ink", letters, 50) : vote("ink", letters, 1);
      strength(letters) > 0.35 && vote("accent", letters, /(^|[\s,])a([\s,.:]|$)/.test(selector) ? 5 : 0.5);
    }
    ["border-color", "border", "border-bottom"].forEach(name => vote("line", firstColor(read(name)), 1));
    const round = parseFloat(read("border-radius"));
    if (Number.isFinite(round) && (isButton || isPlate)) {
      rounds.push(read("border-radius").includes("%") || round > 60 ? 26 : read("border-radius").includes("em") ? round * 16 : round);
    }
    const family = read("font-family");
    families = family && (isPage || !families) ? family : families;
  }
  const best = role => [...votes[role]].sort((first, second) => second[1] - first[1])[0]?.[0] || "";
  const own = colorOf(themeColor);
  const ground = best("ground") || "#ffffff";
  const inks = [...votes.ink].sort((first, second) => second[1] - first[1]).map(([color]) => color);
  const ink = inks.find(color => contrast(color, ground) >= 4.5) || (lightOf(ground) > 0.4 ? "#1f2329" : "#f2f4f7");
  const accent = best("accent") || (own && strength(own) > 0.2 ? own : "") || (own && contrast(own, ground) > 2 ? own : "") || "#1c6fd6";
  const plates = [...votes.plate].sort((first, second) => second[1] - first[1]).map(([color]) => color).filter(color => color !== ground);
  const line = best("line");
  rounds.sort((first, second) => first - second);
  return { found: rules.length, look: { accent, ground, ink, plate: plates.find(color => contrast(ink, color) >= 4) || mix(ground, ink, 0.05),
    line: line && line !== ground && strength(line) < 0.5 ? line : mix(ground, ink, 0.2), font: fontFor(solved(families, names)),
    round: rounds.length ? Math.max(0, Math.min(40, Math.round(rounds[Math.floor(rounds.length / 2)]))) : 8 } };
}

function firstColor(value) {
  const found = value.slice(0, 400).match(/#[0-9a-f]{3,8}\b|(?:rgb|hsl)a?\([^()]{3,60}\)/i)?.[0];
  return found ? colorOf(found) : value.split(/\s+/).slice(0, 6).map(colorOf).find(Boolean) || "";
}

// The look of a page that is here already: only what its own <style> says. {} when it says nothing.
export function lookOfHtml(html) {
  const styles = piecesOf(html).filter(piece => piece.tag === "style").map(piece => piece.words);
  const { found, look } = lookFrom(styles);
  return found ? look : {};
}
