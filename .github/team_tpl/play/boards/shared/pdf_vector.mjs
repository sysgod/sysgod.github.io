// A PDF whose words are words and whose lines are lines: it stays sharp at any size, its words are found and copied, its links work.
// It is made of the same pieces (parts) as the canvas and the SVG. What the font lacks (emoji) goes in as a small picture.
// sheets: [{ area, ground, things: [{ parts, turn: [degrees, x, y], opacity }], links: [{ x, y, width, height, url }] }]
// tools: { font: bytes of a .ttf, measure(text, part) -> width, picture(id) -> image, letters(text, part) -> image }
// image: { across, down, jpeg } or { across, down, colors, alpha } (bytes of the points: three for a colour, one for how solid it is).
import { dashOf } from "./lines.mjs";
import { stepsOf } from "./path_box.mjs";
import { readFont } from "./pdf_font.mjs";
import { packed } from "./zip.mjs";

const POINTS_IN_PIXEL = 0.75;
const LONGEST_SIDE = 14000;   // a sheet of a PDF is never longer
const LEAN = 0.21;
const BOLD_SHARE = 0.032;
const encoder = new TextEncoder();
const show = value => String(Math.round(value * 1000) / 1000);
const hex = (number, digits = 4) => number.toString(16).padStart(digits, "0").toUpperCase();
const wideText = text => `<FEFF${[...String(text)].flatMap(letter => letter.split("")).map(unit => hex(unit.charCodeAt(0))).join("")}>`;
const segmenter = new Intl.Segmenter("ru", { granularity: "grapheme" });

// "#rgb", "#rrggbb", "#rrggbbaa", "rgb(…)", "rgba(…)" -> { red, green, blue, solid }, every one from 0 to 1.
export function colorParts(value) {
  const text = String(value || "").trim();
  if (text.startsWith("#")) {
    const digits = text.length < 6 ? [...text.slice(1)].map(digit => digit + digit).join("") : text.slice(1);
    const [red, green, blue, solid = 255] = (digits.match(/../g) || []).map(pair => parseInt(pair, 16));
    return { red: (red || 0) / 255, green: (green || 0) / 255, blue: (blue || 0) / 255, solid: solid / 255 };
  }
  const numbers = (text.match(/[\d.]+/g) || []).map(Number);
  return /^rgba?\(/.test(text) ? { red: numbers[0] / 255, green: numbers[1] / 255, blue: numbers[2] / 255, solid: numbers[3] ?? 1 }
    : { red: 0, green: 0, blue: 0, solid: text === "transparent" ? 0 : 1 };
}

class PdfFile {
  constructor() {
    this.chunks = [];
    this.offsets = [];
    this.length = 0;
    this.count = 0;
    this.write("%PDF-1.5\n%");
    this.write(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  }

  write(data) {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    this.chunks.push(bytes);
    this.length += bytes.length;
  }

  reserve() {
    this.count += 1;
    return this.count;
  }

  put(content, number = this.reserve()) {
    this.offsets[number] = this.length;
    this.write(`${number} 0 obj\n${content}\nendobj\n`);
    return number;
  }

  stream(head, bytes, number = this.reserve()) {
    this.offsets[number] = this.length;
    this.write(`${number} 0 obj\n<< ${head} /Length ${bytes.length} >>\nstream\n`);
    this.write(bytes);
    this.write("\nendstream\nendobj\n");
    return number;
  }

  async packedStream(head, bytes, number) {
    return this.stream(`${head} /Filter /FlateDecode`, await packed(bytes, "deflate"), number);
  }

  finish(root, info) {
    const table = this.length;
    const places = Array.from({ length: this.count }, (_, index) => `${String(this.offsets[index + 1]).padStart(10, "0")} 00000 n \n`);
    this.write(`xref\n0 ${this.count + 1}\n0000000000 65535 f \n${places.join("")}`);
    this.write(`trailer\n<< /Size ${this.count + 1} /Root ${root} 0 R /Info ${info} 0 R >>\nstartxref\n${table}\n%%EOF\n`);
    const whole = new Uint8Array(this.length);
    let at = 0;
    this.chunks.forEach(chunk => {
      whole.set(chunk, at);
      at += chunk.length;
    });
    return whole;
  }
}

// Draws the pieces of one sheet into the words of a PDF. Pictures and looks are shared by all sheets of the file.
class SheetWriter {
  constructor(shared, tools) {
    this.shared = shared;
    this.tools = tools;
    this.rows = [];
    this.links = [];
  }

  add(...rows) {
    this.rows.push(...rows);
  }

  path(path) {
    this.add(stepsOf(path).map(([letter, ...numbers]) => (letter === "Z" ? "h"
      : `${numbers.map(show).join(" ")} ${{ M: "m", L: "l", C: "c" }[letter]}`)).join("\n"));
  }

  // How solid a fill and a line are: a named look of the file.
  solid(fill, line = fill) {
    const name = `/S${Math.round(fill * 100)}_${Math.round(line * 100)}`;
    this.shared.looks.set(name, `<< /ca ${show(fill)} /CA ${show(line)} >>`);
    this.add(`${name} gs`);
  }

  async part(part, opacity) {
    if (part.far !== undefined || (part.until && await this.image("picture", part.until))) {
      return;
    }
    this.add("q");
    if (part.turn) {
      const [degrees, x, y] = part.turn;
      this.rotate(degrees, 0, 0, x, y);
    }
    if (part.path) {
      this.shape(part, opacity);
    } else if (part.lines) {
      await this.words(part, opacity);
    } else if (part.picture) {
      await this.picture(part, opacity);
    }
    this.add("Q");
  }

  // Turns around a point; with toX, toY the turned beginning stands there.
  rotate(degrees, aroundX, aroundY, toX = aroundX, toY = aroundY) {
    const [sine, cosine] = [Math.sin(degrees * Math.PI / 180), Math.cos(degrees * Math.PI / 180)];
    this.add(`${show(cosine)} ${show(sine)} ${show(-sine)} ${show(cosine)} ${show(toX - aroundX * cosine + aroundY * sine)} `
      + `${show(toY - aroundX * sine - aroundY * cosine)} cm`);
  }

  shape(part, opacity) {
    const hasFill = part.fill && part.fill !== "none";
    const hasLine = part.stroke && part.strokeWidth > 0;
    if (!hasFill && !hasLine) {
      return;
    }
    const [fill, line] = [colorParts(part.fill), colorParts(part.stroke)];
    const own = opacity * (part.opacity ?? 1);
    this.solid(fill.solid * own, line.solid * own);
    if (part.mirror) {
      this.add(`${part.mirror.map(show).join(" ")} cm`);
    }
    if (hasFill) {
      this.add(`${show(fill.red)} ${show(fill.green)} ${show(fill.blue)} rg`);
    }
    if (hasLine) {
      const steps = part.dash ? dashOf(part) : [];
      this.add(`${show(line.red)} ${show(line.green)} ${show(line.blue)} RG`, `${show(part.strokeWidth)} w`,
        part.round ? "1 J 1 j" : "0 J 0 j", `[${steps.map(show).join(" ")}] 0 d`);
    }
    this.path(part.path);
    this.add(hasFill && hasLine ? "B" : hasFill ? "f" : "S");
  }

  // Letters the font has go together; anything else becomes a picture of the same width.
  runsOf(text) {
    const { font } = this.shared;
    const runs = [];
    for (const { segment } of segmenter.segment(text)) {
      const glyphs = [...segment].map(font.glyphOf);
      const isKnown = glyphs.every(Boolean) && !segment.includes("\ufe0f");
      const last = runs[runs.length - 1];
      if (last && last.isKnown && isKnown) {
        last.text += segment;
        last.glyphs.push(...glyphs);
      } else {
        runs.push({ text: segment, glyphs, isKnown });
      }
    }
    return runs;
  }

  async words(part, opacity) {
    const { font, used } = this.shared;
    const color = colorParts(part.color);
    const { size } = part;
    this.solid(color.solid * opacity * (part.opacity ?? 1));
    this.add(`${[color.red, color.green, color.blue].map(show).join(" ")} rg`,
      `${[color.red, color.green, color.blue].map(show).join(" ")} RG`);
    for (const line of part.lines.filter(entry => entry.text)) {
      const runs = this.runsOf(line.text);
      const natural = run => (run.isKnown ? run.glyphs.reduce((sum, glyph) => sum + font.widthOf(glyph), 0) * size / 1000
        : this.tools.measure(run.text, part) || size * 1.2);
      const own = runs.map(natural);
      const width = own.reduce((sum, value) => sum + value, 0);
      const wanted = part.fit || (part.spacing && [...line.text].length * size * part.spacing) || this.tools.measure(line.text, part)
        || width;
      const share = width ? wanted / width : 1;
      let x = line.x - wanted * ({ middle: 0.5, end: 1 }[part.anchor] || 0);
      this.mark(part, line, x, wanted);
      for (const [index, run] of runs.entries()) {
        if (run.isKnown) {
          run.glyphs.forEach((glyph, place) => used.set(glyph, [...run.text][place]));
          this.add("BT", `/F1 ${show(size)} Tf ${show(share * 100)} Tz`, part.bold ? `2 Tr ${show(size * BOLD_SHARE)} w` : "0 Tr",
            `1 0 ${part.italic ? LEAN : 0} -1 ${show(x)} ${show(line.y)} Tm`, `<${run.glyphs.map(glyph => hex(glyph)).join("")}> Tj`, "ET");
        } else if (run.text.trim()) {
          const name = await this.image("letters", run.text, part);
          const high = size * 1.3;
          name && this.add(`q ${show(own[index] * share)} 0 0 ${show(-high)} ${show(x)} ${show(line.y + size * 0.3)} cm ${name} Do Q`);
        }
        x += own[index] * share;
      }
    }
  }

  // Lines under and through the words, and the place of a link in them.
  mark(part, { y }, x, width) {
    const { size } = part;
    [part.underline && 0.12, part.strike && -0.28].filter(Number.isFinite).forEach(shift =>
      this.add(`${show(x)} ${show(y + size * shift)} ${show(width)} ${show(size * 0.06)} re f`));
    if (part.link) {
      this.links.push({ x, y: y - size * 0.85, width, height: size * 1.15, url: part.link });
    }
  }

  async image(kind, id, part = null) {
    const { images } = this.shared;
    const key = kind === "picture" ? id : `${id}|${part.size}|${part.color}|${part.font || ""}|${!!part.bold}`;
    if (!images.has(key)) {
      const found = await (kind === "picture" ? this.tools.picture(id) : this.tools.letters(id, part));
      images.set(key, found ? { ...found, name: `/P${images.size + 1}` } : null);
    }
    return images.get(key)?.name || "";
  }

  async picture(part, opacity) {
    const name = await this.image("picture", part.picture);
    if (!name) {
      return;
    }
    const { across, down } = this.shared.images.get(part.picture);
    const { x, y, width, height } = part;
    this.solid(opacity * (part.opacity ?? 1));
    if (part.clip) {
      this.path(part.clip);
      this.add("W n");
    }
    this.add(`${show(x)} ${show(y)} ${show(width)} ${show(height)} re W n`);
    let [left, top, wide, high] = part.crop || [0, 0, 1, 1];
    if (part.isCover) {
      const share = (width / height) / (across / down);
      [wide, high] = share > 1 ? [1, 1 / share] : [share, 1];
      [left, top] = [(1 - wide) / 2, (1 - high) / 2];
    }
    const [flipX, flipY] = [part.flipX ? -1 : 1, part.flipY ? -1 : 1];
    if (flipX < 0 || flipY < 0) {
      this.add(`${flipX} 0 0 ${flipY} ${show(flipX < 0 ? x * 2 + width : 0)} ${show(flipY < 0 ? y * 2 + height : 0)} cm`);
    }
    // A picture of a PDF is one unit large and stands on its lower edge.
    this.add(`${show(width / wide)} 0 0 ${show(-height / high)} ${show(x - left * width / wide)} `
      + `${show(y - top * height / high + height / high)} cm`,
      `${name} Do`);
  }
}

async function putImage(file, { across, down, jpeg, colors, alpha }) {
  const head = `/Type /XObject /Subtype /Image /Width ${across} /Height ${down} /BitsPerComponent 8`;
  if (jpeg) {
    return file.stream(`${head} /ColorSpace /DeviceRGB /Filter /DCTDecode`, jpeg);
  }
  const mask = alpha ? await file.packedStream(`${head} /ColorSpace /DeviceGray`, alpha) : 0;
  return file.packedStream(`${head} /ColorSpace /DeviceRGB${mask ? ` /SMask ${mask} 0 R` : ""}`, colors);
}

async function putFont(file, { font, used }) {
  const glyphs = [...used.keys()].sort((first, second) => first - second);
  const widths = glyphs.map(glyph => `${glyph} [${show(font.widthOf(glyph))}]`).join(" ");
  const name = "/LiberationSans";
  const program = await file.packedStream(`/Length1 ${font.bytes.length}`, font.bytes);
  const measures = file.put(`<< /Type /FontDescriptor /FontName ${name} /Flags 32 /FontBBox [${font.box.join(" ")}] /ItalicAngle 0 `
    + `/Ascent ${font.ascent} /Descent ${font.descent} /CapHeight ${font.ascent} /StemV 80 /FontFile2 ${program} 0 R >>`);
  const letters = file.put(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${name} /CIDSystemInfo << /Registry (Adobe) /Ordering `
    + `(Identity) `
    + `/Supplement 0 >> /FontDescriptor ${measures} 0 R /DW 600 /W [${widths}] /CIDToGIDMap /Identity >>`);
  // Which letter every picture stands for, so that words are found and copied. A list holds at most a hundred rows.
  const rows = glyphs.map(glyph => `<${hex(glyph)}> <${used.get(glyph).split("").map(unit => hex(unit.charCodeAt(0))).join("")}>`);
  const lists = Array.from({ length: Math.ceil(rows.length / 100) }, (_, index) => rows.slice(index * 100, index * 100 + 100))
    .map(list => `${list.length} beginbfchar\n${list.join("\n")}\nendbfchar`).join("\n");
  const map = await file.packedStream("", encoder.encode("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo "
    + "<< /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 "
      + "begincodespacerange\n"
    + `<0000> <FFFF>\nendcodespacerange\n${lists}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`));
  return file.put(`<< /Type /Font /Subtype /Type0 /BaseFont ${name} /Encoding /Identity-H /DescendantFonts [${letters} 0 R] `
    + `/ToUnicode ${map} 0 R >>`);
}

export async function buildVectorPdf(sheets, { title = "", font, say = () => {}, ...tools }) {
  const file = new PdfFile();
  const shared = { font: readFont(font), used: new Map(), images: new Map(), looks: new Map() };
  const [pages, resources] = [file.reserve(), file.reserve()];
  const numbers = [];
  for (const [index, { area, ground, things, links = [] }] of sheets.entries()) {
    say(index + 1, sheets.length);
    const scale = Math.min(POINTS_IN_PIXEL, LONGEST_SIDE / Math.max(area.width, area.height));
    const writer = new SheetWriter(shared, tools);
    writer.add(`${show(scale)} 0 0 ${show(-scale)} ${show(-area.x * scale)} ${show((area.y + area.height) * scale)} cm`);
    if (ground) {
      await writer.part({ path: `M${area.x} ${area.y}h${area.width}v${area.height}h${-area.width}Z`, fill: ground }, 1);
    }
    for (const { parts, turn, opacity = 1 } of things) {
      writer.add("q");
      turn && writer.rotate(...turn);
      for (const part of parts) {
        await writer.part(part, opacity);
      }
      writer.add("Q");
    }
    const [across, down] = [area.width * scale, area.height * scale];
    const spots = [...links, ...writer.links].filter(({ url }) => /^(?:https?|mailto):/i.test(url))
        .map(({ width, height, url, ...place }) => {
      const [left, top] = [(place.x - area.x) * scale, down - (place.y - area.y) * scale];
      return file.put(`<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [`
        + `${[left, top - height * scale, left + width * scale, top].map(show)
        .join(" ")}] /A << /S /URI /URI <${[...encoder.encode(new URL(url).href)].map(byte => hex(byte, 2)).join("")}> >> >>`);
    });
    const content = await file.packedStream("", encoder.encode(writer.rows.join("\n")));
    numbers.push(file.put(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${show(across)} ${show(down)}] /Contents ${content} 0 R `
      + `/Resources ${resources} 0 R${spots.length ? ` /Annots [${spots.map(number => `${number} 0 R`).join(" ")}]` : ""} >>`));
  }
  const images = [];
  for (const image of [...shared.images.values()].filter(Boolean)) {
    images.push(`${image.name} ${await putImage(file, image)} 0 R`);
  }
  const letters = shared.used.size ? `/Font << /F1 ${await putFont(file, shared)} 0 R >> ` : "";
  file.put(`<< ${letters}/XObject << ${images.join(" ")} >> /ExtGState << ${[...shared.looks].map(row => row.join(" ")).join(" ")} >> >>`,
    resources);
  file.put(`<< /Type /Pages /Count ${numbers.length} /Kids [${numbers.map(number => `${number} 0 R`).join(" ")}] >>`, pages);
  const root = file.put(`<< /Type /Catalog /Pages ${pages} 0 R >>`);
  return file.finish(root, file.put(`<< /Title ${wideText(title)} /Producer ${wideText("Studio Boards")} >>`));
}
