// A PDF becomes slides: a page = a slide with its words, pictures and coloured plates as usual things of the board. Works in the page and
// in
// the service. Fine drawing (charts made of lines, gradients) is left out and named in `missed`.
import { SLIDE } from "./deck_slides.mjs";
import { isName, lettersOf, PdfReader, readPdfFile, Word } from "./pdf_read.mjs";
import { joinBytes, packed, checkSum } from "./zip.mjs";

const MOST_PAGES = 300;
const MOST_STEPS = 400000;
const PORTRAIT_WIDTH = 720;
const SMALLEST_PLATE = 6;
const THINNEST = 4;
const ONE = [1, 0, 0, 1, 0, 0];
const windows = new TextDecoder("windows-1252");
const utf16 = new TextDecoder("utf-16be");
const GLYPHS = { space: " ", exclam: "!", quotedbl: "\"", numbersign: "#", dollar: "$", percent: "%", ampersand: "&", quotesingle: "'",
  parenleft: "(", parenright: ")", asterisk: "*", plus: "+", comma: ",", hyphen: "-", period: ".", slash: "/", zero: "0", one: "1",
    two: "2",
  three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", colon: ":", semicolon: ";", less: "<", equal: "=",
  greater: ">", question: "?", at: "@", bracketleft: "[", backslash: "\\", bracketright: "]", underscore: "_", braceleft: "{", bar: "|",
  braceright: "}", bullet: "•", endash: "–", emdash: "—", quoteleft: "‘", quoteright: "’", quotedblleft: "“", quotedblright: "”",
  guillemotleft: "«", guillemotright: "»", ellipsis: "…", fi: "fi", fl: "fl", minus: "−", degree: "°", copyright: "©" };

export const times = (first, second) => [first[0] * second[0] + first[1] * second[2], first[0] * second[1] + first[1] * second[3],
  first[2] * second[0] + first[3] * second[2], first[2] * second[1] + first[3] * second[3],
  first[4] * second[0] + first[5] * second[2] + second[4], first[4] * second[1] + first[5] * second[3] + second[5]];
export const pointAt = (matrix, x, y) => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
const hexOf = parts => `#${parts.map(part => Math.round(Math.max(0, Math.min(1, part)) * 255).toString(16).padStart(2, "0")).join("")}`;

function colorFrom(values) {
  const parts = values.filter(value => typeof value === "number");
  if (parts.length === 1) {
    return hexOf([parts[0], parts[0], parts[0]]);
  }
  return parts.length === 3 ? hexOf(parts) : parts.length === 4 ? hexOf(parts.slice(0, 3).map(part => (1 - part) * (1 - parts[3]))) : "";
}

export function boxOf(points) {
  const [across, down] = [points.map(point => point[0]), points.map(point => point[1])];
  const [x, y] = [Math.min(...across), Math.min(...down)];
  return { x, y, width: Math.max(...across) - x, height: Math.max(...down) - y };
}

// ---------------------------------------------------------------- letters

const unicodeOf = bytes => utf16.decode(Uint8Array.from(bytes, letter => letter.charCodeAt(0)));
const codeOf = bytes => [...bytes].reduce((sum, letter) => sum * 256 + letter.charCodeAt(0), 0);

// The table "code -> letter" that a font brings along.
function readUnicode(text) {
  const letters = new Map();
  const reader = new PdfReader(text);
  let given = [];
  for (let value = reader.next(); value !== undefined; value = reader.next()) {
    if (!(value instanceof Word)) {
      given.push(value);
      continue;
    }
    if (value.word === "endbfchar") {
      for (let i = 0; i + 1 < given.length; i += 2) {
        letters.set(codeOf(given[i].bytes || ""), unicodeOf(given[i + 1].bytes || ""));
      }
    } else if (value.word === "endbfrange") {
      for (let i = 0; i + 2 < given.length; i += 3) {
        const [from, to, target] = [codeOf(given[i].bytes || ""), codeOf(given[i + 1].bytes || ""), given[i + 2]];
        for (let code = from; code <= Math.min(to, from + 65535); code++) {
          const first = Array.isArray(target) ? unicodeOf(target[code - from]?.bytes || "") : unicodeOf(target.bytes || "");
          letters.set(code, Array.isArray(target) ? first : first.slice(0, -1)
            + String.fromCharCode(first.charCodeAt(first.length - 1) + code
            - from));
        }
      }
    }
    given = [];
  }
  return letters;
}

async function fontOf(file, given) {
  const field = name => file.field(given, name);
  const isWide = isName(field("Subtype"), "Type0");
  const inner = isWide ? file.list(field("DescendantFonts"))[0] : given;
  const table = field("ToUnicode");
  const letters = table?.dictionary ? readUnicode(lettersOf(await file.bytesOf(table))) : new Map();
  const encoding = field("Encoding");
  let code = 0;
  for (const entry of encoding instanceof Map ? file.list(encoding.get("Differences")) : []) {
    if (typeof entry === "number") {
      code = entry;
    } else {
      const named = entry.name || "";
      const letter = GLYPHS[named] ?? (/^uni[0-9A-F]{4}/i.test(named) ? String.fromCharCode(parseInt(named.slice(3, 7), 16))
        : named.length === 1 ? named : "");
      if (letter && !letters.has(code)) {
        letters.set(code, letter);
      }
      code += 1;
    }
  }
  const widths = new Map();
  if (isWide) {
    const list = file.list(file.field(inner, "W"));
    for (let i = 0; i < list.length;) {
      if (Array.isArray(list[i + 1])) {
        list[i + 1].forEach((width, index) => widths.set(list[i] + index, file.get(width)));
        i += 2;
      } else {
        for (let glyph = list[i]; glyph <= Math.min(list[i + 1], list[i] + 65535); glyph++) {
          widths.set(glyph, list[i + 2]);
        }
        i += 3;
      }
    }
  } else {
    const first = field("FirstChar") || 0;
    file.list(field("Widths")).forEach((width, index) => widths.set(first + index, width));
  }
  const name = `${field("BaseFont")?.name || ""} ${file.field(file.field(inner, "FontDescriptor"), "FontName")?.name || ""}`;
  const usual = isWide ? file.field(inner, "DW") ?? 1000 : file.field(file.field(given, "FontDescriptor"), "MissingWidth") || 500;
  return { isWide, isBold: /bold|black|heavy|semibold/i.test(name), isItalic: /italic|oblique/i.test(name),
    // [{ text, width in ems, isSpace }]
    read: bytes => {
      const step = isWide ? 2 : 1;
      return Array.from({ length: Math.floor(bytes.length / step) }, (_, index) => {
        const value = codeOf(bytes.slice(index * step, (index + 1) * step));
        const known = letters.get(value);
        const text = known ?? (isWide ? "" : windows.decode(Uint8Array.of(value)));
        return { text, width: (widths.get(value) ?? usual) / 1000, isSpace: !isWide && value === 32, isLost: isWide
          && known === undefined };
      });
    } };
}

// Pieces of one line, one after another -> lines -> blocks of words.
export function blocksOf(pieces) {
  const lines = [];
  for (const piece of pieces.filter(entry => entry.text)) {
    const line = lines.at(-1);
    const gap = line ? piece.x - line.right : 0;
    if (line && Math.abs(piece.y - line.y) < line.size * 0.3 && gap > -line.size && gap < line.size * 2.5
      && Math.abs(piece.size - line.size)
      < line.size * 0.5) {
      const isApart = gap > line.size * 0.18 && !line.text.endsWith(" ") && !piece.text.startsWith(" ");
      Object.assign(line, { text: `${line.text}${isApart ? " " : ""}${piece.text}`, right: Math.max(line.right, piece.right) });
    } else if (piece.text.trim()) {
      lines.push({ ...piece });
    }
  }
  const blocks = [];
  for (const line of lines) {
    const block = blocks.findLast(entry => {
      const step = line.y - entry.lastY;
      return Math.abs(entry.size - line.size) < entry.size * 0.12 && entry.isBold === line.isBold && entry.color === line.color
        && step > line.size * 0.7 && step < line.size * 1.9 && (Math.abs(entry.x - line.x) < line.size * 1.6
          || Math.abs((entry.x + entry.right) / 2 - (line.x + line.right) / 2) < line.size * 0.5);
    });
    if (block) {
      const isCentered = Math.abs(block.x - line.x) > line.size * 0.5 && Math.abs((block.x + block.right) / 2 - (line.x + line.right) / 2)
        < line.size * 0.5;
      block.lines.push(line.text.trimEnd());
      Object.assign(block, { lastY: line.y, x: Math.min(block.x, line.x), right: Math.max(block.right, line.right),
        isCentered: block.isCentered || isCentered });
    } else {
      blocks.push({ ...line, top: line.y, lastY: line.y, lines: [line.text.trimEnd()] });
    }
  }
  return blocks;
}

// ---------------------------------------------------------------- pictures

const wordOf = number => Uint8Array.of(number >>> 24, number >>> 16, number >>> 8, number);
async function toPng(width, height, channels, pixels) {
  const rows = new Uint8Array(height * (width * channels + 1));
  for (let row = 0; row < height; row++) {
    rows.set(pixels.subarray(row * width * channels, (row + 1) * width * channels), row * (width * channels + 1) + 1);
  }
  const chunk = (name, body) => {
    const named = joinBytes([Uint8Array.from(name, letter => letter.charCodeAt(0)), body]);
    return [wordOf(body.length), named, wordOf(checkSum(named))];
  };
  const kind = { 1: 0, 3: 2, 4: 6 }[channels];
  return joinBytes([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), ...chunk("IHDR", joinBytes([wordOf(width), wordOf(height),
    Uint8Array.of(8, kind, 0, 0, 0)])), ...chunk("IDAT", await packed(rows, "deflate")), ...chunk("IEND", new Uint8Array())]);
}

function channelsOf(file, space) {
  const known = file.get(space);
  const name = known?.name || file.list(known)[0]?.name;
  if (name === "ICCBased") {
    return file.field(file.list(known)[1], "N");
  }
  return { DeviceGray: 1, G: 1, CalGray: 1, DeviceRGB: 3, RGB: 3, CalRGB: 3, DeviceCMYK: 4, CMYK: 4 }[name] || 0;
}

async function samplesOf(file, stream) {
  const field = name => file.field(stream, name);
  const [width, height, bits] = [field("Width"), field("Height"), field("ImageMask") ? 1 : field("BitsPerComponent") || 8];
  const space = field("ColorSpace");
  const [kind, base, , table] = file.list(space);
  const isIndexed = ["Indexed", "I"].includes(kind?.name) && Array.isArray(space);
  const channels = isIndexed || field("ImageMask") ? 1 : channelsOf(file, space);
  if (!channels || ![1, 2, 4, 8].includes(bits) || width * height > 40e6) {
    return null;
  }
  const bytes = await file.bytesOf(stream);
  const wide = Math.ceil(width * channels * bits / 8);
  const read = (row, place) => (bytes[row * wide + (place * bits >> 3)] >> (8 - bits - place * bits % 8)) & (2 ** bits - 1);
  const colors = isIndexed ? table?.dictionary ? await file.bytesOf(table)
    : Uint8Array.from(table?.bytes || "", letter => letter.charCodeAt(0))
    : null;
  const inner = isIndexed ? channelsOf(file, base) : channels;
  const out = inner === 1 ? 1 : 3;
  const pixels = new Uint8Array(width * height * out);
  const scale = 255 / (2 ** bits - 1);
  if (bits === 8 && !isIndexed && inner === out) {
    pixels.set(bytes.subarray(0, pixels.length));
    return { width, height, channels: out, pixels };
  }
  // Millions of points: no lists in here.
  for (let row = 0; row < height; row++) {
    for (let place = 0; place < width; place++) {
      const at = (row * width + place) * out;
      const from = isIndexed ? read(row, place) * inner : 0;
      const dark = inner !== 4 ? 0 : isIndexed ? colors[from + 3] : read(row, place * inner + 3) * scale;
      for (let i = 0; i < out; i++) {
        const part = isIndexed ? colors[from + i] : read(row, place * inner + i) * scale;
        pixels[at + i] = inner === 4 ? (255 - part) * (255 - dark) / 255 : part;
      }
    }
  }
  return { width, height, channels: out, pixels };
}

async function pictureOf(file, stream) {
  const last = file.filters(stream).at(-1)?.[0];
  const veil = file.field(stream, "SMask");
  if (["DCTDecode", "DCT"].includes(last)) {
    return { type: "image/jpeg", bytes: (await file.bytesOf(stream, ["DCTDecode", "DCT"])).slice(), name: "picture.jpg" };
  }
  const image = await samplesOf(file, stream);
  if (!image) {
    return null;
  }
  const clear = veil?.dictionary ? await samplesOf(file, veil).catch(() => null) : null;
  let { channels, pixels } = image;
  if (clear && clear.width === image.width && clear.height === image.height) {
    const mixed = new Uint8Array(image.width * image.height * 4);
    const next = channels === 1 ? 0 : 1;
    for (let i = 0; i < image.width * image.height; i++) {
      mixed[i * 4] = pixels[i * channels];
      mixed[i * 4 + 1] = pixels[i * channels + next];
      mixed[i * 4 + 2] = pixels[i * channels + next * 2];
      mixed[i * 4 + 3] = clear.pixels[i * clear.channels];
    }
    [channels, pixels] = [4, mixed];
  }
  return { type: "image/png", bytes: await toPng(image.width, image.height, channels, pixels), name: "picture.png" };
}

// ---------------------------------------------------------------- a page

// Every corner lies on a corner of the box around them: a rectangle that stands straight.
const isStraight = (points, box) => points.every(([left, top]) => Math.min(Math.abs(left - box.x), Math.abs(left - box.x - box.width)) < 1
  && Math.min(Math.abs(top - box.y), Math.abs(top - box.y - box.height)) < 1);

export class PageDrawing {
  constructor(file, missed, kept) {
    Object.assign(this, { file, missed, kept, things: [], pieces: [], steps: 0, lost: 0 });
  }

  // A painted path: a plate, a circle, a line; everything finer is a drawing and stays out.
  plate(points, curves, how, { fill, stroke, alpha }) {
    const box = boxOf(points);
    const [thin, thick] = [Math.min(box.width, box.height), Math.max(box.width, box.height)];
    const isFilled = how.includes("f");
    const isRectangle = !curves && points.length <= 5 && isStraight(points, box);
    const form = isRectangle ? "rectangle" : curves === 4 && points.length <= 6 ? "ellipse" : curves >= 4 && curves <= 8
      && points.length <= 14 ? "rounded" : "";
    if (thick < SMALLEST_PLATE || alpha < 0.05) {
      return;
    }
    if (points.length === 2 || (isRectangle && isFilled && thin < THINNEST)) {
      const isRising = points.length === 2 && (points[0][0] - points[1][0]) * (points[0][1] - points[1][1]) < 0;
      this.things.push({ kind: "line", ...box, isFlipped: isRising, color: isFilled ? fill : stroke });
    } else if (isFilled && form && thin >= THINNEST) {
      this.things.push({ kind: "shape", shape: form, ...box, text: "", color: fill, ...(alpha < 0.95 ? { opacity: alpha } : {}),
        ...(how.includes("s") ? { strokeColor: stroke } : { stroke: "none" }) });
    } else if (isRectangle && !isFilled) {
      this.things.push({ kind: "frame", ...box, color: stroke });
    } else {
      this.missed.add("рисунки из линий");
    }
  }

  // Words that do not lie straight.
  leaning() {
    this.missed.add("повёрнутые слова");
  }

  // matrix: from the units of the page into pixels of the slide.
  async run(text, resources, matrix, depth = 0) {
    const { file } = this;
    const find = (kind, name) => file.field(file.field(resources, kind), name);
    let state = { matrix, fill: "#000000", stroke: "#000000", font: null, size: 0, letters: 0, words: 0, wide: 1, leading: 0, rise: 0,
      hidden: 0,
      alpha: 1 };
    const states = [];
    let place = ONE;
    let start = ONE;
    let given = [];
    let path = [];
    let curves = 0;
    let trace = [];   // the same path with its curves whole, for whoever draws it again (pdf_board.mjs)
    const reader = new PdfReader(text);
    const say = bytes => {
      if (!state.font) {
        return;
      }
      const letters = state.font.read(bytes);
      const scale = times([state.size * state.wide, 0, 0, state.size, 0, state.rise], times(place, state.matrix));
      const across = letters.reduce((sum, letter) => sum + (letter.width * state.size + state.letters + (letter.isSpace ? state.words : 0))
        * state.wide, 0);
      const size = Math.hypot(scale[2], scale[3]);
      const words = letters.map(letter => letter.text).join("").replace(/[\u0000-\u001f\u007f]/g, "");
      this.lost += letters.filter(letter => letter.isLost).length;
      const [x, y] = [scale[4], scale[5]];
      place = times([1, 0, 0, 1, across, 0], place);
      const right = times(place, state.matrix)[4];
      if (state.hidden !== 3 && state.alpha > 0.05 && size > 2 && Math.abs(scale[1]) < Math.abs(scale[0]) * 0.2) {
        this.pieces.push({ text: words, x, y, right, size, isBold: state.font.isBold, isItalic: state.font.isItalic, color: state.fill
          || "#000000" });
      } else if (words.trim() && state.hidden !== 3 && size > 2) {
        this.leaning(words, scale, { size, width: Math.hypot(right - x, times(place, state.matrix)[5] - y), color: state.fill });
      }
    };
    const newLine = (x, y) => {
      start = times([1, 0, 0, 1, x, y], start);
      place = start;
    };
    const lineTo = numbers => {
      trace.push([path.length && trace.length ? "L" : "M", ...numbers.slice(-2)]);
      path.push(numbers.slice(-2));
    };
    const curveTo = numbers => {
      path.push(numbers.slice(-2));
      curves += 1;
    };
    const paint = how => {
      const points = path.map(point => pointAt(state.matrix, ...point));
      if (points.length > 1 && !(how.includes("f") && !state.fill)) {
        this.plate(points, curves, how, state, trace.map(([letter, ...numbers]) => [letter, ...Array.from({ length: numbers.length / 2 },
          (_, index) => pointAt(state.matrix, numbers[index * 2], numbers[index * 2 + 1])).flat()]));
      } else if (points.length > 1) {
        this.missed.add("переливы цвета");
      }
      path = [];
      curves = 0;
      trace = [];
    };
    const steps = {
      q: () => states.push(state), Q: () => {
        state = states.pop() || state;
      },
      cm: values => {
        state = { ...state, matrix: times(values, state.matrix) };
      },
      BT: () => {
        place = ONE;
        start = ONE;
      },
      Tf: async ([name, size]) => {
        const font = find("Font", name.name);
        if (font && !this.kept.has(font)) {
          this.kept.set(font, await fontOf(file, font));
        }
        state = { ...state, font: this.kept.get(font) || null, size };
      },
      Tc: ([value]) => { state = { ...state, letters: value }; }, Tw: ([value]) => { state = { ...state, words: value }; },
      Tz: ([value]) => { state = { ...state, wide: value / 100 }; }, TL: ([value]) => { state = { ...state, leading: value }; },
      Ts: ([value]) => { state = { ...state, rise: value }; }, Tr: ([value]) => { state = { ...state, hidden: value }; },
      Td: numbers => newLine(...numbers), TD: ([shiftX, shiftY]) => {
        state = { ...state, leading: -shiftY };
        newLine(shiftX, shiftY);
      },
      Tm: values => {
        start = values;
        place = values;
      },
      "T*": () => newLine(0, -state.leading), Tj: ([words]) => say(words.bytes),
      TJ: ([list]) => list.forEach(entry => {
        if (typeof entry === "number") {
          place = times([1, 0, 0, 1, -entry / 1000 * state.size * state.wide, 0], place);
        } else {
          say(entry.bytes);
        }
      }),
      "'": ([words]) => {
        newLine(0, -state.leading);
        say(words.bytes);
      },
      "\"": ([word, letter, words]) => {
        state = { ...state, words: word, letters: letter };
        newLine(0, -state.leading);
        say(words.bytes);
      },
      gs: ([name]) => {
        const alpha = find("ExtGState", name.name) && file.field(find("ExtGState", name.name), "ca");
        state = { ...state, alpha: typeof alpha === "number" ? alpha : state.alpha };
      },
      w: ([value]) => { state = { ...state, lineWidth: value * Math.hypot(state.matrix[0], state.matrix[1]) }; },
      d: ([list]) => { state = { ...state, dash: (Array.isArray(list) ? list : []).map(value => value * Math.hypot(state.matrix[0], state.matrix[1])) }; },
      m: numbers => {
        path.push(numbers);
        trace.push(["M", ...numbers]);
      },
      l: lineTo, h: () => trace.push(["Z"]),
      c: numbers => {
        curveTo(numbers);
        trace.push(["C", ...numbers]);
      },
      v: numbers => {
        trace.push(["C", ...(path.at(-1) || numbers.slice(0, 2)), ...numbers]);
        curveTo(numbers);
      },
      y: numbers => {
        curveTo(numbers);
        trace.push(["C", ...numbers, ...numbers.slice(-2)]);
      },
      re: ([left, top, width, height]) => {
        const corners = [[left, top], [left + width, top], [left + width, top + height], [left, top + height]];
        path.push(...corners);
        trace.push(...corners.map((corner, index) => [index ? "L" : "M", ...corner]), ["Z"]);
      },
      f: () => paint("f"), F: () => paint("f"), "f*": () => paint("f"), S: () => paint("s"), s: () => {
        trace.push(["Z"]);
        paint("s");
      }, B: () => paint("fs"),
      "B*": () => paint("fs"), b: () => paint("fs"), "b*": () => paint("fs"), n: () => {
        path = [];
        curves = 0;
        trace = [];
      },
      sh: () => this.missed.add("переливы цвета"),
      Do: async ([name]) => {
        const thing = find("XObject", name.name);
        if (!thing?.dictionary) {
          return;
        }
        if (isName(file.field(thing, "Subtype"), "Form") && depth < 8) {
          const own = file.list(file.field(thing, "Matrix"));
          await this.run(lettersOf(await file.bytesOf(thing)), file.field(thing, "Resources") || resources,
            times(own.length === 6 ? own : ONE,
            state.matrix), depth + 1);
          return;
        }
        if (isName(file.field(thing, "Subtype"), "Image") && !file.field(thing, "ImageMask")) {
          if (!this.kept.has(thing)) {
            this.kept.set(thing, await pictureOf(file, thing).catch(() => null));
          }
          const box = boxOf([[0, 0], [1, 0], [0, 1], [1, 1]].map(corner => pointAt(state.matrix, ...corner)));
          const picture = this.kept.get(thing);
          if (picture && box.width > 2 && box.height > 2) {
            this.things.push({ kind: "picture", ...box, file: picture });
          } else if (!picture) {
            this.missed.add("картинки редкого вида");
          }
        }
      },
      BI: () => {
        const end = text.slice(reader.at).search(/\sEI\s/);
        reader.at = end < 0 ? text.length : reader.at + end + 3;
      },
    };
    ["g", "rg", "k", "sc", "scn"].forEach(name => {
      steps[name] = values => { state = { ...state, fill: colorFrom(values) }; };
      steps[name.toUpperCase()] = values => { state = { ...state, stroke: colorFrom(values) || state.stroke }; };
    });
    for (let value = reader.next(); value !== undefined; value = reader.next()) {
      if (!(value instanceof Word)) {
        given.push(value);
        continue;
      }
      this.steps += 1;
      if (this.steps > MOST_STEPS) {
        this.missed.add("часть очень подробного рисунка");
        return;
      }
      if (Object.hasOwn(steps, value.word)) {
        try {
          await steps[value.word](given);
        } catch (error) {
          this.missed.add("часть страницы, которая не прочиталась");
        }
      }
      given = [];
    }
  }
}

const roundBox = box => ({ ...box, x: Math.round(box.x), y: Math.round(box.y), width: Math.max(1, Math.round(box.width)),
  height: Math.max(1, Math.round(box.height)) });

function partsOfPage(drawing, width, height) {
  const isWhole = thing => thing.kind === "shape" && thing.width >= width * 0.97 && thing.height >= height * 0.97;
  const back = drawing.things.filter(isWhole).at(-1);
  const inside = drawing.things.filter(thing => !isWhole(thing) && thing.x < width && thing.y < height && thing.x + thing.width >= 0
    && thing.y + thing.height >= 0).map(thing => {
    const [x, y] = [Math.max(0, thing.x), Math.max(0, thing.y)];
    return thing.shape !== "rectangle" ? thing : { ...thing, x, y, width: Math.min(width, thing.x + thing.width) - x,
      height: Math.min(height, thing.y + thing.height) - y };
  });
  const lines = inside.flatMap(thing => (thing.kind === "frame" ? [[0, 0, thing.width, 0], [0, thing.height, thing.width, 0],
    [0, 0, 0, thing.height], [thing.width, 0, 0, thing.height]].map(([left, top, wide, high]) => ({ kind: "line",
    x: thing.x + left, y: thing.y + top, width: wide, height: high, color: thing.color })) : [thing]));
  const words = blocksOf(drawing.pieces).map(block => ({ kind: "text", text: block.lines.join("\n"), x: block.x,
    y: block.top - block.size * 1.02,
    // Our letters are not the letters of the file, so a line gets some room to spare.
    width: (block.right - block.x) * 1.08 + block.size, height: 1, textSize: Math.max(6, Math.round(block.size)), color: block.color,
    ...(block.isBold ? { bold: true } : {}), ...(block.isItalic ? { italic: true } : {}),
      ...(block.isCentered ? { align: "center" } : {}) }))
    .map(block => (block.align ? { ...block, x: block.x - (block.width - (block.width - block.textSize) / 1.08) / 2 } : block));
  const largest = [...words].sort((first, second) => second.textSize - first.textSize || first.y - second.y)[0];
  return { things: [...lines, ...words].map(roundBox).map(thing => (thing.kind === "line"
    ? { ...thing, width: thing.width === 1 ? 0 : thing.width,
    height: thing.height === 1 ? 0 : thing.height } : thing)), title: (largest?.text || "").split("\n")[0].slice(0, 200),
  ...(back && back.color !== "#ffffff" ? { color: back.color } : {}) };
}

// -> { width, height, slides: [{ title, width, height, color, things }], missed }: the same as readPptx.
export async function readPdf(bytes) {
  const file = await readPdfFile(bytes);
  const pages = file.pages(MOST_PAGES);
  if (!pages.length) {
    throw new Error("в файле нет страниц");
  }
  const missed = new Set(pages.length > MOST_PAGES ? [`страницы после ${MOST_PAGES}-й`] : []);
  const kept = new Map();
  const slides = [];
  for (const { page, resources, box: [left, bottom, right, top], turn } of pages.slice(0, MOST_PAGES)) {
    const [wide, high] = [right - left, top - bottom];
    const isLying = turn % 180 !== 0;
    const [across, down] = isLying ? [high, wide] : [wide, high];
    const scale = (across >= down ? SLIDE.width : PORTRAIT_WIDTH) / across;
    const upright = { 0: [1, 0, 0, -1, -left, top], 90: [0, 1, 1, 0, -bottom, -left], 180: [-1, 0, 0, 1, right, -bottom],
      270: [0, -1, -1, 0, top, right] }[turn] || [1, 0, 0, -1, -left, top];
    const drawing = new PageDrawing(file, missed, kept);
    await drawing.run(await file.content(page), resources, times(upright, [scale, 0, 0, scale, 0, 0]));
    if (drawing.lost > 10) {
      missed.add("буквы шрифта без таблицы букв");
    }
    const [width, height] = [Math.round(across * scale), Math.round(down * scale)];
    slides.push({ width, height, notes: "", ...partsOfPage(drawing, width, height) });
  }
  return { width: slides[0].width, height: slides[0].height, slides, missed: [...missed] };
}
