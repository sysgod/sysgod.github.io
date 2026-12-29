// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A PDF as Markdown: headings by the size of the letters, paragraphs, lists, tables by where the words stand (spec WK-07). Shared with the
// page. A PDF holds no words «in a row», only letters at places, so everything here is put together from the places.
//   A scan has no letters: that is said, nothing is guessed. Pictures stay out and are counted. filewords.mjs is the quick reader for
//   search.
import { escapeMarkdown } from "./html_reader.js";
import { inflate } from "./unpack.js";

const latin = new TextDecoder("latin1");
const MOST_PAGES = 2000;
const MOST_DEPTH = 60;

// ---------------- values of the file ----------------
class Name {
  constructor(text) {
    this.text = text;
  }
}
class Link {
  constructor(number) {
    this.number = number;
  }
}
class Word {
  constructor(text) {
    this.text = text;
  }
}

const SPACE = /[\s\u0000]/;
const EDGE = /[\s\u0000()<>[\]{}/%]/;
const ESCAPES = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };

// Reads values one after another: numbers, names, strings (in bytes, as latin letters), lists, dictionaries, links to objects, commands.
function createScanner(text, start = 0) {
  let at = start;
  function skip() {
    while (at < text.length) {
      if (text[at] === "%") {
        while (at < text.length && text[at] !== "\n" && text[at] !== "\r") {
          at += 1;
        }
      } else if (SPACE.test(text[at])) {
        at += 1;
      } else {
        return;
      }
    }
  }
  function string() {
    let [depth, words] = [1, ""];
    at += 1;
    while (at < text.length) {
      const letter = text[at++];
      if (letter === "\\") {
        const next = text[at++] || "";
        if (/[0-7]/.test(next)) {
          const more = text.slice(at, at + 2).match(/^[0-7]*/)[0];
          at += more.length;
          words += String.fromCharCode(parseInt(next + more, 8) & 255);
        } else if (next === "\r") {
          at += text[at] === "\n" ? 1 : 0;
        } else if (next !== "\n") {
          words += ESCAPES[next] ?? next;
        }
        continue;
      }
      depth += letter === "(" ? 1 : letter === ")" ? -1 : 0;
      if (!depth) {
        break;
      }
      words += letter;
    }
    return words;
  }
  function value(depth = 0) {
    skip();
    if (at >= text.length || depth > MOST_DEPTH) {
      return undefined;
    }
    const letter = text[at];
    if (letter === "(") {
      return string();
    }
    if (letter === "/") {
      const from = ++at;
      while (at < text.length && !EDGE.test(text[at])) {
        at += 1;
      }
      return new Name(text.slice(from, at).replace(/#([\da-f]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16))));
    }
    if (letter === "<" && text[at + 1] === "<") {
      at += 2;
      const map = Object.create(null);
      for (;;) {
        skip();
        if (at >= text.length || text.startsWith(">>", at)) {
          at += 2;
          return map;
        }
        const key = value(depth + 1);
        const item = value(depth + 1);
        if (key instanceof Name) {
          map[key.text] = item;
        } else if (key === undefined) {
          return map;
        }
      }
    }
    if (letter === "<") {
      const end = text.indexOf(">", at);
      const hex = text.slice(at + 1, end < 0 ? text.length : end).replace(/[^\da-f]/gi, "");
      at = end < 0 ? text.length : end + 1;
      return (hex.match(/.{1,2}/g) || []).map(code => String.fromCharCode(parseInt(code.padEnd(2, "0"), 16))).join("");
    }
    if (letter === "[") {
      at += 1;
      const list = [];
      for (;;) {
        skip();
        if (at >= text.length || text[at] === "]") {
          at += 1;
          return list;
        }
        list.push(value(depth + 1));
      }
    }
    if (/[-+.\d]/.test(letter)) {
      const link = text.slice(at, at + 24).match(/^(\d+)\s+\d+\s+R(?![A-Za-z])/);
      if (link) {
        at += link[0].length;
        return new Link(Number(link[1]));
      }
      const [number] = text.slice(at, at + 40).match(/^[-+.\d]+/);
      at += number.length;
      return Number(number.replace(/^-+/, "-")) || 0;
    }
    const from = at++;
    while (at < text.length && !EDGE.test(text[at])) {
      at += 1;
    }
    const word = text.slice(from, at);
    return word === "true" ? true : word === "false" ? false : word === "null" ? null : new Word(word);
  }
  return { value, place: () => at, jump: to => {
    at = to;
  } };
}

// ---------------- the objects ----------------
async function readObjects(bytes, guard) {
  const raw = latin.decode(bytes);
  if (!/^[\s\S]{0,1024}%PDF-/.test(raw.slice(0, 1100))) {
    throw new Error("Это не PDF");
  }
  const objects = new Map();
  for (const match of raw.matchAll(/(\d+)\s+\d+\s+obj\b/g)) {
    guard.checkTime();
    const scanner = createScanner(raw, match.index + match[0].length);
    const value = scanner.value();
    const object = { value };
    const opening = raw.slice(scanner.place(), scanner.place() + 20).match(/^\s*stream(\r\n|\n|\r)/);
    if (opening) {
      const from = scanner.place() + opening[0].length;
      const length = value?.Length;
      const isRight = typeof length === "number" && /^\s*endstream/.test(raw.slice(from + length, from + length + 20));
      const end = isRight ? from + length : raw.indexOf("endstream", from);
      object.data = bytes.subarray(from, end < 0 ? bytes.length : end);
    }
    objects.set(Number(match[1]), object);
  }
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(raw)) {
    throw new Error("PDF закрыт паролем или запретом копирования. Снимите его в программе, где PDF сделан");
  }
  const reader = createReader(objects, guard);
  for (const [, object] of [...objects].filter(([, entry]) => entry.value?.Type?.text === "ObjStm")) {
    const inside = latin.decode(await reader.content(object));
    const first = reader.follow(object.value.First) || 0;
    const numbers = inside.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      objects.set(numbers[i], { value: createScanner(inside, first + numbers[i + 1]).value() });
    }
  }
  return reader;
}

function createReader(objects, guard) {
  const follow = value => {
    let answer = value;
    for (let step = 0; answer instanceof Link && step < 10; step++) {
      answer = objects.get(answer.number)?.value;
    }
    return answer;
  };
  async function content(object) {
    if (!object?.data) {
      return new Uint8Array();
    }
    const kinds = [follow(object.value?.Filter)].flat().filter(Boolean).map(kind => follow(kind)?.text);
    let { data } = object;
    for (const kind of kinds) {
      if (kind === "FlateDecode" || kind === "Fl") {
        data = await inflate(data, guard, { kind: "deflate", name: "PDF", isLoose: true }).catch(error => {
          if (/повреждён/.test(error.message)) {
            return new Uint8Array();
          }
          throw error;
        });
      } else if (kind === "ASCII85Decode" || kind === "A85") {
        data = fromBase85(latin.decode(data));
      } else if (kind === "ASCIIHexDecode" || kind === "AHx") {
        data = Uint8Array.from(createScanner(`<${latin.decode(data)}`).value(), letter => letter.charCodeAt(0));
      } else {
        return new Uint8Array();
      }
    }
    return data;
  }
  const objectOf = link => (link instanceof Link ? objects.get(link.number) : null);
  return { objects, follow, content, objectOf };
}

function fromBase85(text) {
  const bytes = [];
  const clean = text.replace(/\s/g, "").replace(/^<~/, "").replace(/~>[\s\S]*$/, "").replace(/z/g, "!!!!!");
  for (let i = 0; i < clean.length; i += 5) {
    const group = clean.slice(i, i + 5);
    const number = [...group.padEnd(5, "u")].reduce((sum, letter) => sum * 85 + letter.charCodeAt(0) - 33, 0);
    bytes.push(...[24, 16, 8, 0].slice(0, group.length - 1).map(shift => Math.floor(number / 2 ** shift) & 255));
  }
  return Uint8Array.from(bytes);
}

// ---------------- fonts ----------------
const fromHex = hex => (hex.match(/.{1,4}/g) || []).map(code => String.fromCharCode(parseInt(code, 16))).join("");
function readLetters(text) {
  const map = new Map();
  for (const [, block] of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, code, letters] of block.matchAll(/<([\da-f]+)>\s*<([\da-f\s]+)>/gi)) {
      map.set(parseInt(code, 16), fromHex(letters.replace(/\s/g, "")));
    }
  }
  for (const [, block] of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, from, to, single, list] of block.matchAll(/<([\da-f]+)>\s*<([\da-f]+)>\s*(?:<([\da-f]+)>|\[([^\]]*)\])/gi)) {
      const first = parseInt(from, 16);
      const many = list ? [...list.matchAll(/<([\da-f]+)>/gi)].map(entry => fromHex(entry[1])) : null;
      for (let code = first; code <= Math.min(parseInt(to, 16), first + 65535); code++) {
        map.set(code, many ? many[code - first] || "" : fromHex(single.slice(0, -4))
          + String.fromCharCode(parseInt(single.slice(-4), 16) + code - first));
      }
    }
  }
  return map;
}

const GLYPHS = { space: " ", period: ".", comma: ",", hyphen: "-", colon: ":", semicolon: ";", parenleft: "(", parenright: ")", slash: "/",
  bullet: "•", endash: "–", emdash: "—", quotedblleft: "“", quotedblright: "”", quoteright: "’", quoteleft: "‘", fi: "fi", fl: "fl",
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
function glyphLetter(name) {
  const code = name.match(/^uni([\da-f]{4})$|^u([\da-f]{4,6})$/i);
  return GLYPHS[name] || (code ? String.fromCodePoint(parseInt(code[1] || code[2], 16)) : name.length === 1 ? name : "");
}

async function readFont(reader, link) {
  const { follow, content, objectOf } = reader;
  const font = follow(link) || {};
  const isWide = font.Subtype?.text === "Type0";
  const unicode = objectOf(font.ToUnicode);
  const letters = unicode ? readLetters(latin.decode(await content(unicode))) : new Map();
  const encoding = follow(font.Encoding);
  const base = new TextDecoder(encoding?.text === "MacRomanEncoding" || encoding?.BaseEncoding?.text === "MacRomanEncoding"
    ? "macintosh" : "windows-1252");
  let place = 0;
  for (const entry of follow(encoding?.Differences) || []) {
    if (typeof entry === "number") {
      place = entry;
    } else if (entry instanceof Name) {
      if (!letters.has(place)) {
        letters.set(place, glyphLetter(entry.text));
      }
      place += 1;
    }
  }
  const widths = new Map();
  let usual = 500;
  if (isWide) {
    const inner = follow((follow(font.DescendantFonts) || [])[0]) || {};
    usual = follow(inner.DW) ?? 1000;
    const list = (follow(inner.W) || []).map(follow);
    for (let i = 0; i < list.length;) {
      if (Array.isArray(list[i + 1])) {
        list[i + 1].forEach((width, index) => widths.set(list[i] + index, follow(width)));
        i += 2;
      } else {
        for (let code = list[i]; code <= Math.min(list[i + 1], list[i] + 65535); code++) {
          widths.set(code, list[i + 2]);
        }
        i += 3;
      }
    }
  } else {
    const first = follow(font.FirstChar) || 0;
    (follow(font.Widths) || []).forEach((width, index) => widths.set(first + index, follow(width)));
  }
  const name = `${font.BaseFont?.text || ""}`;
  const isUnread = isWide && !letters.size;
  return { isUnread, isBold: /bold|black|heavy|semibold|demi/i.test(name), isEm: /italic|oblique/i.test(name),
    isMono: /mono|courier|consol/i.test(name), size: isWide ? 2 : 1,
    read(codes) {
      let [words, width, spaces] = ["", 0, 0];
      const step = isWide ? 2 : 1;
      for (let i = 0; i < codes.length; i += step) {
        const code = isWide ? codes.charCodeAt(i) * 256 + (codes.charCodeAt(i + 1) || 0) : codes.charCodeAt(i);
        words += letters.get(code) ?? (isWide ? "" : base.decode(Uint8Array.of(code)));
        width += widths.get(code) ?? usual;
        spaces += !isWide && code === 32 ? 1 : 0;
      }
      return { words, width: width / 1000, count: codes.length / step, spaces };
    } };
}

// ---------------- letters at their places ----------------
const times = (first, second) => [first[0] * second[0] + first[1] * second[2], first[0] * second[1] + first[1] * second[3],
  first[2] * second[0] + first[3] * second[2], first[2] * second[1] + first[3] * second[3],
  first[4] * second[0] + first[5] * second[2] + second[4], first[4] * second[1] + first[5] * second[3] + second[5]];
const SAME = [1, 0, 0, 1, 0, 0];

async function readRuns(reader, resources, text, guard, state, depth = 0) {
  const { follow, content, objectOf } = reader;
  const fonts = follow(follow(resources)?.Font) || {};
  const things = follow(follow(resources)?.XObject) || {};
  const scanner = createScanner(text);
  let view = state.view;
  const kept = [];
  let [font, size, leading, letterGap, wordGap, stretch, rise] = [null, 1, 0, 0, 0, 1, 0];
  let [line, place] = [SAME, SAME];
  let given = [];
  let isHidden = false;
  let path = [];
  const corner = (across, down) => {
    const [, , , , x, y] = times([1, 0, 0, 1, across, down], view);
    path.push({ x, y });
  };
  // A browser draws the mark of a list as a small filled circle, not as a letter.
  const paint = (isLine = false) => {
    const [xs, ys] = [path.map(point => point.x), path.map(point => point.y)];
    const [wide, high] = path.length && path.length < 40 ? [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] : [0, 0];
    if (wide > 1 && wide < 9 && high > 1 && high < 9 && Math.abs(wide - high) < 1) {
      state.dots.push({ x: Math.max(...xs), y: Math.min(...ys) });
    } else if (high > 8 && (isLine || wide < 2.5) && state.walls.length < 20000) {
      // The sides of a drawn cell part the words of two columns, however close they stand.
      [Math.min(...xs), Math.max(...xs)].forEach(across => state.walls.push({ x: across, top: Math.max(...ys), bottom: Math.min(...ys) }));
    }
  };
  const move = (across, down) => {
    line = times([1, 0, 0, 1, across, down], line);
    place = line;
  };
  const show = codes => {
    if (!font || typeof codes !== "string") {
      return;
    }
    const { words, width, count, spaces } = font.read(codes);
    const from = times([size * stretch, 0, 0, size, 0, rise], times(place, view));
    const along = (width * size + count * letterGap + spaces * wordGap) * stretch;
    place = times([1, 0, 0, 1, along, 0], place);
    const to = times(place, view);
    state.isUnread ||= font.isUnread && codes.length > 0;
    if (words && !isHidden) {
      const height = Math.hypot(from[2], from[3]) || Math.hypot(from[0], from[1]);
      state.runs.push({ x: from[4], y: from[5], end: to[4], size: height, words, isBold: font.isBold, isEm: font.isEm, isMono: font.isMono,
        isTurned: Math.abs(from[1]) > Math.abs(from[0]) });
    }
  };
  for (;;) {
    const value = scanner.value();
    if (value === undefined) {
      break;
    }
    if (!(value instanceof Word)) {
      given.push(value);
      if (given.length > 200) {
        given = given.slice(-100);
      }
      continue;
    }
    const numbers = given.filter(entry => typeof entry === "number");
    switch (value.text) {
      case "q": kept.push([view, font, size, leading, letterGap, wordGap, stretch]); break;
      case "Q": [view, font, size, leading, letterGap, wordGap, stretch] = kept.pop()
        || [view, font, size, leading, letterGap, wordGap, stretch]; break;
      case "cm": view = numbers.length >= 6 ? times(numbers.slice(-6), view) : view; break;
      case "BT": [line, place] = [SAME, SAME]; break;
      case "Tf": {
        const link = fonts[given.find(entry => entry instanceof Name)?.text];
        const key = link instanceof Link ? link.number : link;
        if (link && !state.fonts.has(key)) {
          state.fonts.set(key, await readFont(reader, link));
        }
        font = state.fonts.get(key) || null;
        size = numbers.at(-1) ?? size;
        break;
      }
      case "Td": move(numbers.at(-2) || 0, numbers.at(-1) || 0); break;
      case "TD": leading = -(numbers.at(-1) || 0); move(numbers.at(-2) || 0, numbers.at(-1) || 0); break;
      case "Tm": line = numbers.length >= 6 ? numbers.slice(-6) : line; place = line; break;
      case "T*": move(0, -leading); break;
      case "TL": leading = numbers.at(-1) || 0; break;
      case "Tc": letterGap = numbers.at(-1) || 0; break;
      case "Tw": wordGap = numbers.at(-1) || 0; break;
      case "Tz": stretch = (numbers.at(-1) ?? 100) / 100; break;
      case "Ts": rise = numbers.at(-1) || 0; break;
      case "Tr": isHidden = [3, 7].includes(numbers.at(-1)) && !state.isScan; break;
      case "Tj": show(given.at(-1)); break;
      case "'": move(0, -leading); show(given.at(-1)); break;
      case "\"": move(0, -leading); show(given.at(-1)); break;
      case "TJ":
        for (const entry of Array.isArray(given.at(-1)) ? given.at(-1) : []) {
          if (typeof entry === "number") {
            place = times([1, 0, 0, 1, -entry / 1000 * size * stretch, 0], place);
          } else {
            show(entry);
          }
        }
        break;
      case "ID": {
        const end = text.slice(scanner.place()).search(/\sEI(?=\s|$)/);
        scanner.jump(end < 0 ? text.length : scanner.place() + end + 3);
        break;
      }
      case "m":
      case "l": corner(numbers.at(-2) || 0, numbers.at(-1) || 0); break;
      case "c": corner(numbers.at(-2) || 0, numbers.at(-1) || 0); break;
      case "re": corner(numbers.at(-4) || 0, numbers.at(-3) || 0);
        corner((numbers.at(-4) || 0) + (numbers.at(-2) || 0), (numbers.at(-3) || 0) + (numbers.at(-1) || 0)); break;
      case "f":
      case "f*":
      case "F":
      case "B": paint(); path = []; break;
      case "S":
      case "s": paint(true); path = []; break;
      case "n": path = []; break;
      case "Do": {
        const thing = objectOf(things[given.find(entry => entry instanceof Name)?.text]);
        const kind = thing?.value?.Subtype?.text;
        state.pictures += kind === "Image" ? 1 : 0;
        if (kind === "Form" && depth < 5) {
          const matrix = (follow(thing.value.Matrix) || SAME).map(follow);
          await readRuns(reader, thing.value.Resources || resources, latin.decode(await content(thing)), guard,
            Object.assign(Object.create(state), { view: times(matrix, view) }), depth + 1);
        }
        break;
      }
      default: break;
    }
    given = [];
    guard.checkTime();
  }
}

function pagesOf(reader) {
  const { objects, follow } = reader;
  const pages = [];
  const root = [...objects.values()].map(entry => entry.value).findLast(value => value?.Type?.text === "Catalog");
  const seen = new Set();
  const walk = (link, given, depth) => {
    const node = follow(link);
    if (!node || seen.has(node) || depth > MOST_DEPTH || pages.length >= MOST_PAGES) {
      return;
    }
    seen.add(node);
    const own = { Resources: node.Resources || given.Resources, MediaBox: node.MediaBox || given.MediaBox };
    const kids = follow(node.Kids);
    if (Array.isArray(kids)) {
      kids.forEach(kid => walk(kid, own, depth + 1));
    } else {
      pages.push({ ...own, Contents: node.Contents });
    }
  };
  walk(root?.Pages, {}, 0);
  return pages.length ? pages : [...objects.values()].map(entry => entry.value).filter(value => value?.Type?.text === "Page");
}

// ---------------- lines, tables, paragraphs ----------------
const middle = numbers => [...numbers].sort((first, second) => first - second)[Math.floor(numbers.length / 2)] || 0;

// Words of one height that stand near each other are one piece; a wide gap starts another piece (a cell of a table, a column).
function linesOf(runs, dots, walls) {
  const lines = [];
  for (const run of runs.filter(entry => entry.words.trim() && !entry.isTurned)) {
    const line = lines.findLast(entry => Math.abs(entry.y - run.y) < Math.min(entry.size, run.size) * 0.45);
    if (line) {
      line.runs.push(run);
      line.size = Math.max(line.size, run.size);
    } else {
      lines.push({ y: run.y, size: run.size, runs: [run] });
    }
  }
  return lines.sort((first, second) => second.y - first.y).map(line => {
    const pieces = [];
    const sides = walls.filter(wall => wall.bottom < line.y + line.size * 0.3 && wall.top > line.y + line.size * 0.3).map(wall => wall.x);
    for (const run of line.runs.sort((first, second) => first.x - second.x)) {
      const last = pieces.at(-1);
      const gap = last ? run.x - last.end : 0;
      if (!last || gap > line.size * 1.3 || (gap > 1 && sides.some(side => side > last.end - 1 && side < run.x + 1))) {
        pieces.push({ x: run.x, end: run.end, runs: [run] });
      } else {
        const needsSpace = gap > line.size * 0.16 && !/\s$/.test(last.runs.at(-1).words) && !/^\s/.test(run.words);
        last.runs.push(needsSpace ? { ...run, words: ` ${run.words}` } : run);
        last.end = Math.max(last.end, run.end);
      }
    }
    const [first] = pieces;
    const isItem = dots.some(dot => dot.x < first.x && first.x - dot.x < line.size * 2.5 && dot.y > line.y - 1 && dot.y < line.y
      + line.size);
    return { y: line.y, size: line.size, pieces, isItem, isCell: sides.some(side => side < first.x + 1)
      && sides.some(side => side > pieces.at(-1).end - 1) };
  });
}

function wordsOf(runs, isPlain) {
  const groups = [];
  for (const run of runs) {
    const look = isPlain ? "" : `${run.isBold ? "**" : ""}${run.isEm ? "*" : ""}`;
    const last = groups.at(-1);
    if (last && (last.look === look || !run.words.trim())) {
      last.words += run.words;
    } else {
      groups.push({ look, words: run.words });
    }
  }
  return groups.map(({ look, words }) => {
    const [, lead, inner, trail] = words.replace(/[\u0000-\u001f]/g, " ").match(/^(\s*)([\s\S]*?)(\s*)$/);
    return inner ? `${lead}${look}${escapeMarkdown(inner)}${[...look.matchAll(/\*\*|\*/g)].reverse().map(match => match[0])
      .join("")}${trail}` : words;
  }).join("").replace(/\s+/g, " ").trim();
}
const lineWords = (line, isPlain) => line.pieces.map(piece => wordsOf(piece.runs, isPlain)).join(" ").trim();

// Rows that stand under each other with the same edges on the left. A cell of several lines: the next line fills only some of the columns.
function tableAt(lines, from) {
  const head = lines[from];
  if (head.pieces.length < 2) {
    return null;
  }
  const edges = head.pieces.map(piece => ({ left: piece.x, right: piece.end }));
  const columnOf = piece => {
    const wide = head.size * 0.9;
    const near = edges.findIndex(edge => Math.abs(edge.left - piece.x) < wide || Math.abs(edge.right - piece.end) < wide
      || Math.abs((edge.left + edge.right) / 2 - (piece.x + piece.end) / 2) < wide);
    return near >= 0 ? near : edges.findIndex(edge => piece.x < edge.right && piece.end > edge.left);
  };
  const rows = [head.pieces.map(piece => wordsOf(piece.runs))];
  let [last, step] = [from, 0];
  for (let i = from + 1; i < lines.length; i++) {
    const line = lines[i];
    const places = line.pieces.map(columnOf);
    const gap = lines[last].y - line.y;
    if (places.includes(-1) || new Set(places).size !== places.length || gap > head.size * 4.5) {
      break;
    }
    const isMore = places.length < edges.length && !places.includes(0) && gap < line.size * 1.5 && (!step || gap < step * 0.95);
    if (places.length < 2 && !isMore && !(places[0] === 0 && gap < line.size * 1.5)) {
      break;
    }
    const target = isMore ? rows.at(-1) : rows[rows.push(edges.map(() => "")) - 1];
    line.pieces.forEach((piece, index) => {
      target[places[index]] = `${target[places[index]] ? `${target[places[index]]} ` : ""}${wordsOf(piece.runs)}`;
    });
    step = isMore ? step : Math.max(step, gap);
    last = i;
  }
  return rows.length >= 2 ? { rows, last } : null;
}

// Two columns of a magazine look like a table of two long cells: many rows, every one full of words.
function splitColumns(lines) {
  const wide = lines.filter(line => line.pieces.length === 2);
  if (wide.length < 8 || wide.length < lines.length * 0.6) {
    return [lines];
  }
  const left = middle(wide.map(line => line.pieces[1].x));
  const isFlow = wide.every(line => Math.abs(line.pieces[1].x - left) < line.size * 3)
    && middle(wide.map(line => line.pieces[0].runs.map(run => run.words).join("").length)) > 30;
  if (!isFlow) {
    return [lines];
  }
  const part = test => lines.map(line => ({ ...line, pieces: line.pieces.filter(test) })).filter(line => line.pieces.length);
  return [part(piece => piece.x < left - 1), part(piece => piece.x >= left - 1)];
}

const BULLET = /^(?:\\?[•●○▪■◦‣·–—-]|\\?\*)\s+/;
const NUMBERED = /^(\d{1,3})\\?[.)]\s+/;

function blocksOf(lines, usual, headings) {
  const blocks = [];
  let open = null;
  const right = Math.max(...lines.map(line => line.pieces.at(-1).end));
  const close = () => {
    if (open) {
      blocks.push(open);
    }
    open = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const table = tableAt(lines, i);
    if (table) {
      close();
      const row = cells => `| ${cells.map(cell => cell.replace(/\|/g, "\\|")).join(" | ")} |`;
      blocks.push({ kind: "table", rows: table.rows, text: [row(table.rows[0].map(cell => cell.replace(/\*\*/g, ""))),
        `|${"---|".repeat(table.rows[0].length)}`, ...table.rows.slice(1).map(row)].join("\n") });
      i = table.last;
      continue;
    }
    const level = headings.indexOf(Math.round(line.size * 2) / 2) + 1;
    const plain = lineWords(line, true);
    const previous = lines[i - 1];
    const gap = previous ? previous.y - line.y : Infinity;
    if (level && plain.length < 200) {
      if (open?.kind === "heading" && open.level === level && gap < line.size * 1.6) {
        open.text += ` ${plain}`;
      } else {
        close();
        open = { kind: "heading", level, text: plain };
      }
      continue;
    }
    const words = lineWords(line);
    const isBold = !level && line.pieces.every(piece => piece.runs.every(run => run.isBold || !run.words.trim()));
    if (isBold && plain.length < 90 && gap > line.size * 1.7 && !/[.,;:]$/.test(plain)) {
      close();
      blocks.push({ kind: "heading", level: Math.min(headings.length + 1, 4), text: plain });
      continue;
    }
    const item = line.isItem ? `- ${words}` : words.match(BULLET) ? `- ${words.replace(BULLET, "")}` : words.match(NUMBERED)
      ? words.replace(NUMBERED, "$1. ") : "";
    if (item) {
      close();
      open = { kind: "item", text: item, x: line.pieces[0].x };
      continue;
    }
    const isFull = previous && previous.pieces.at(-1).end > right - usual * 6;
    const isSame = open && open.kind !== "heading" && gap < line.size * 1.75 && (isFull || gap < line.size * 1.35);
    if (isSame) {
      // «пере-» at the end of a line and «нос» at the start of the next one are one word.
      open.text = /[\p{L}]-$/u.test(open.text) && /^\p{Ll}/u.test(words) ? open.text.slice(0, -1) + words : `${open.text} ${words}`;
    } else {
      close();
      open = { kind: "text", text: words };
    }
  }
  close();
  return blocks;
}

// Numbers of pages and the names above every page are not a part of the text.
function withoutEdges(pages) {
  if (pages.length < 3) {
    return pages;
  }
  const mark = line => lineWords(line, true).replace(/\d+/g, "#");
  const counts = new Map();
  pages.forEach(lines => new Set([lines[0], lines.at(-1)].filter(Boolean).map(mark))
    .forEach(words => counts.set(words, (counts.get(words) || 0) + 1)));
  const isEdge = line => line && counts.get(mark(line)) >= Math.max(3, pages.length * 0.6);
  return pages.map(lines => lines.filter((line, index) => !((index === 0 || index === lines.length - 1) && isEdge(line))));
}

// { text: Markdown, pages, pictures, title }
export async function pdfToMarkdown(bytes, guard) {
  const reader = await readObjects(bytes, guard);
  const fonts = new Map();
  let [pictures, isUnread] = [0, false];
  const pages = [];
  const list = pagesOf(reader);
  for (const page of list) {
    const parts = [reader.follow(page.Contents)].flat().some(Array.isArray) ? [] : [page.Contents].flat();
    const links = Array.isArray(reader.follow(page.Contents)) ? reader.follow(page.Contents) : parts;
    let text = "";
    for (const link of links) {
      text += `${latin.decode(await reader.content(reader.objectOf(link)))}\n`;
    }
    const state = { runs: [], dots: [], walls: [], fonts, view: SAME, pictures: 0, isUnread: false };
    await readRuns(reader, page.Resources, text, guard, state);
    pictures += state.pictures;
    isUnread ||= state.isUnread;
    pages.push(linesOf(state.runs, state.dots, state.walls));
  }
  const clean = withoutEdges(pages).filter(lines => lines.length);
  const letters = new Map();
  clean.flat().forEach(line => {
    const size = Math.round(line.size * 2) / 2;
    letters.set(size, (letters.get(size) || 0) + lineWords(line, true).length * (line.isCell ? 0.05 : line.pieces.length > 1 ? 0.3 : 1));
  });
  const usual = [...letters].sort((first, second) => second[1] - first[1])[0]?.[0] || 0;
  if (!usual) {
    throw new Error(isUnread ? "Буквы этого PDF записаны без алфавита, прочитать их нельзя" : pictures
      ? "В PDF только картинки (скан), слов в нём нет" : "В PDF нет текста");
  }
  const headings = [...letters.keys()].filter(size => size > usual * 1.12).sort((first, second) => second - first).slice(0, 4);
  const blocks = clean.flatMap(lines => splitColumns(lines)).filter(lines => lines.length)
    .flatMap(lines => blocksOf(lines, usual, headings));
  const text = blocks.map((block, index) => {
    const words = block.kind === "heading" ? `${"#".repeat(block.level)} ${block.text}` : block.text;
    const isNext = index && block.kind === "item" && blocks[index - 1].kind === "item";
    return `${index ? (isNext ? "\n" : "\n\n") : ""}${words}`;
  }).join("");
  const info = [...reader.objects.values()].map(entry => entry.value).find(value => typeof value?.Title === "string" && value.Producer);
  return { text: `${text}\n`, pages: list.length, pictures, title: titleWords(info?.Title || "") };
}

const titleWords = text => (text.startsWith("\u00FE\u00FF") ? new TextDecoder("utf-16be").decode(Uint8Array.from(text.slice(2),
  letter => letter.charCodeAt(0))) : text).replace(/[\u0000-\u001f]/g, "").trim();
