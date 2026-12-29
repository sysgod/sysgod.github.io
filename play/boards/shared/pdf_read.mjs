// The insides of a PDF file without a package: objects, packed streams, the tree of pages. What is drawn on a page: deck_pdf.mjs.
// The table of places at the end of a file is often broken, so the file is read from its beginning, object after object.
import { joinBytes } from "./zip.mjs";

const SPACE = /[\0\t\n\f\r ]/;
const END = /[\0\t\n\f\r ()<>[\]{}/%]/;
const LARGEST_STREAM = 80 * 1024 * 1024;
const DEEPEST = 60;
const latin = new TextDecoder("latin1");

export const isName = (value, name) => value?.name === name;
export class Name {
  constructor(name) {
    this.name = name;
  }
}
export class Reference {
  constructor(number) {
    this.number = number;
  }
}
// A word that is not a value: an operator of a page, "obj", "endobj".
export class Word {
  constructor(word) {
    this.word = word;
  }
}

// Reads values out of a text where one letter is one byte.
export class PdfReader {
  constructor(text, at = 0) {
    this.text = text;
    this.at = at;
  }

  skip() {
    for (;;) {
      while (this.at < this.text.length && SPACE.test(this.text[this.at])) {
        this.at += 1;
      }
      if (this.text[this.at] !== "%") {
        return;
      }
      while (this.at < this.text.length && !/[\r\n]/.test(this.text[this.at])) {
        this.at += 1;
      }
    }
  }

  // undefined at the end; a text is { bytes: "letters" }, a dictionary a Map.
  next(depth = 0) {
    this.skip();
    const letter = this.text[this.at];
    if (letter === undefined || depth > DEEPEST) {
      return undefined;
    }
    if (letter === "/") {
      this.at += 1;
      return new Name(this.plain().replace(/#([0-9a-f]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16))));
    }
    if (letter === "(") {
      return { bytes: this.words() };
    }
    if (letter === "<" && this.text[this.at + 1] !== "<") {
      const end = this.text.indexOf(">", this.at);
      const hex = this.text.slice(this.at + 1, end < 0 ? undefined : end).replace(/[^0-9a-f]/gi, "");
      this.at = end < 0 ? this.text.length : end + 1;
      return { bytes: (hex.length % 2 ? `${hex}0` : hex).replace(/../g, code => String.fromCharCode(parseInt(code, 16))) };
    }
    if (letter === "[" || letter === "<") {
      const isList = letter === "[";
      this.at += isList ? 1 : 2;
      const values = [];
      for (;;) {
        const value = this.next(depth + 1);
        if (value === undefined || (value instanceof Word && value.word === (isList ? "]" : ">>"))) {
          break;
        }
        this.put(values, value);
      }
      return isList ? values : new Map(Array.from({ length: Math.floor(values.length / 2) }, (_, index) => [values[index * 2]?.name,
        values[index * 2 + 1]]));
    }
    if ("]){}>".includes(letter)) {
      const isClosing = letter === ">" && this.text[this.at + 1] === ">";
      this.at += isClosing ? 2 : 1;
      return new Word(isClosing ? ">>" : letter);
    }
    const word = this.plain();
    if (/^[+-]?(\d+\.?\d*|\.\d+)/.test(word)) {
      return parseFloat(word);
    }
    return { true: true, false: false, null: null }[word] ?? (word === "null" ? null : new Word(word));
  }

  // "12 0 R" is one value made of three.
  put(values, value) {
    if (value instanceof Word && value.word === "R" && values.length > 1) {
      const [number] = values.splice(-2);
      values.push(new Reference(number));
    } else {
      values.push(value);
    }
  }

  plain() {
    const from = this.at;
    while (this.at < this.text.length && !END.test(this.text[this.at])) {
      this.at += 1;
    }
    this.at += this.at === from ? 1 : 0;
    return this.text.slice(from, this.at);
  }

  words() {
    const escaped = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
    let words = "";
    let depth = 1;
    for (this.at += 1; this.at < this.text.length; this.at++) {
      const letter = this.text[this.at];
      if (letter === "\\") {
        const code = this.text.slice(this.at + 1, this.at + 4).match(/^[0-7]{1,3}/)?.[0];
        const following = this.text[this.at + 1];
        this.at += code ? code.length : following === "\r" && this.text[this.at + 2] === "\n" ? 2 : 1;
        words += code ? String.fromCharCode(parseInt(code, 8) & 255) : /[\r\n]/.test(following) ? ""
          : escaped[following] ?? following ?? "";
        continue;
      }
      depth += letter === "(" ? 1 : letter === ")" ? -1 : 0;
      if (!depth) {
        this.at += 1;
        break;
      }
      words += letter;
    }
    return words;
  }
}

async function inflated(bytes) {
  const parts = [];
  let size = 0;
  const stream = new DecompressionStream("deflate");
  const writer = stream.writable.getWriter();
  const fed = writer.write(bytes).then(() => writer.close()).catch(() => {});
  const reader = stream.readable.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.length;
      if (size > LARGEST_STREAM) {
        await reader.cancel();
        throw new Error("Файл слишком большой внутри");
      }
      parts.push(value);
    }
  } catch (error) {
    // A few letters too many after the end of a stream are usual; what was read before them is right.
    if (!parts.length || size > LARGEST_STREAM) {
      throw error;
    }
  }
  await fed;
  return joinBytes(parts);
}

function unhex(text) {
  const hex = text.split(">")[0].replace(/[^0-9a-f]/gi, "");
  return Uint8Array.from({ length: Math.ceil(hex.length / 2) },
    (_, index) => parseInt(hex.slice(index * 2, index * 2 + 2).padEnd(2, "0"), 16));
}

function un85(text) {
  const bytes = [];
  const letters = text.replace(/\s/g, "").split("~")[0].replace(/^<~/, "").replace(/z/g, "!!!!!");
  for (let start = 0; start < letters.length; start += 5) {
    const five = letters.slice(start, start + 5);
    const value = [...five.padEnd(5, "u")].reduce((sum, letter) => sum * 85 + letter.charCodeAt(0) - 33, 0);
    bytes.push(...[24, 16, 8, 0].map(shift => Math.floor(value / 2 ** shift) & 255).slice(0, five.length - 1));
  }
  return Uint8Array.from(bytes);
}

// Rows of a picture (or of a table) are often kept as differences to the row above.
function unfiltered(bytes, { colors = 1, bits = 8, columns = 1 }) {
  const step = Math.max(1, Math.ceil(colors * bits / 8));
  const wide = Math.ceil(colors * bits * columns / 8);
  const rows = Math.floor((bytes.length + wide) / (wide + 1));
  const whole = new Uint8Array(rows * wide);
  for (let row = 0; row < rows; row++) {
    const kind = bytes[row * (wide + 1)];
    for (let place = 0; place < wide; place++) {
      const at = row * wide + place;
      const left = place >= step ? whole[at - step] : 0;
      const above = row ? whole[at - wide] : 0;
      const corner = row && place >= step ? whole[at - wide - step] : 0;
      const guess = left + above - corner;
      const [toLeft, toAbove, toCorner] = [Math.abs(guess - left), Math.abs(guess - above), Math.abs(guess - corner)];
      const paeth = toLeft <= toAbove && toLeft <= toCorner ? left : toAbove <= toCorner ? above : corner;
      whole[at] = (bytes[row * (wide + 1) + 1 + place] || 0) + ([0, left, above, (left + above) >> 1, paeth][kind] || 0);
    }
  }
  return whole;
}

class PdfFile {
  constructor(bytes) {
    this.bytes = bytes;
    this.objects = new Map();
    this.trailer = new Map();
  }

  scan(text) {
    const pattern = /(\d+)\s+(\d+)\s+obj\b|\btrailer\b/g;
    for (let found = pattern.exec(text); found; found = pattern.exec(text)) {
      const reader = new PdfReader(text, pattern.lastIndex);
      const value = this.whole(reader);
      if (!found[1]) {
        [...(value instanceof Map ? value : [])].forEach(([name, entry]) => this.trailer.set(name, entry));
        continue;
      }
      let kept = value;
      reader.skip();
      if (value instanceof Map && text.startsWith("stream", reader.at)) {
        const from = reader.at + 6 + (text.startsWith("\r\n", reader.at + 6) ? 2 : 1);
        const length = value.get("Length");
        const isTold = Number.isInteger(length) && /^\s*endstream/.test(text.slice(from + length, from + length + 20));
        const end = isTold ? from + length : text.indexOf("endstream", from);
        kept = { dictionary: value, from, to: end < 0 ? text.length : end };
        reader.at = kept.to;
        if (isName(value.get("Type"), "XRef")) {
          [...value].forEach(([name, entry]) => this.trailer.set(name, entry));
        }
      }
      this.objects.set(Number(found[1]), kept);
      pattern.lastIndex = Math.max(pattern.lastIndex, reader.at);
    }
  }

  // A value that may be "12 0 R".
  whole(reader) {
    const value = reader.next();
    const place = reader.at;
    if (Number.isInteger(value) && Number.isInteger(reader.next()) && reader.next()?.word === "R") {
      return new Reference(value);
    }
    reader.at = place;
    return value;
  }

  async unpack(stream) {
    const text = latin.decode(await this.bytesOf(stream));
    const reader = new PdfReader(text);
    const first = this.get(stream.dictionary.get("First"));
    const places = Array.from({ length: this.get(stream.dictionary.get("N")) || 0 }, () => [reader.next(), reader.next()]);
    for (const [number, place] of places) {
      if (!this.objects.has(number)) {
        this.objects.set(number, this.whole(new PdfReader(text, first + place)));
      }
    }
  }

  get(value) {
    for (let step = 0; value instanceof Reference && step < 20; step++) {
      value = this.objects.get(value.number);
    }
    return value;
  }

  // A field of a dictionary or of a stream, followed to its value.
  field(holder, name) {
    const known = this.get(holder);
    return this.get((known?.dictionary || (known instanceof Map ? known : new Map())).get(name));
  }

  list(value) {
    const known = this.get(value);
    return Array.isArray(known) ? known.map(entry => this.get(entry)) : known === undefined || known === null ? [] : [known];
  }

  // [name of a filter, its settings]. The last one of a picture (JPEG) is left to the browser.
  filters(stream) {
    const settings = this.list(stream.dictionary.get("DecodeParms") ?? stream.dictionary.get("DP"));
    return this.list(stream.dictionary.get("Filter") ?? stream.dictionary.get("F")).map((filter, index) => [filter.name, settings[index]]);
  }

  async bytesOf(stream, until = []) {
    let bytes = this.bytes.subarray(stream.from, stream.to);
    for (const [name, settings] of this.filters(stream)) {
      if (until.includes(name)) {
        break;
      }
      if (["FlateDecode", "Fl"].includes(name)) {
        bytes = await inflated(bytes);
        if (this.field(settings, "Predictor") >= 10) {
          const [colors, bits, columns] = ["Colors", "BitsPerComponent", "Columns"].map(field => this.field(settings, field) ?? undefined);
          bytes = unfiltered(bytes, { colors, bits, columns });
        }
      } else if (["ASCIIHexDecode", "AHx"].includes(name)) {
        bytes = unhex(latin.decode(bytes));
      } else if (["ASCII85Decode", "A85"].includes(name)) {
        bytes = un85(latin.decode(bytes));
      } else {
        throw new Error(`незнакомая упаковка ${name}`);
      }
    }
    return bytes;
  }

  // [{ page, resources, box: [left, bottom, right, top], turn }]
  pages(most) {
    const root = this.get(this.trailer.get("Root")) || [...this.objects.values()].find(value => value instanceof Map
      && isName(value.get("Type"), "Catalog"));
    const found = [];
    const seen = new Set();
    const walk = (given, above) => {
      const node = this.get(given);
      if (!(node instanceof Map) || seen.has(node) || found.length > most) {
        return;
      }
      seen.add(node);
      const own = { ...above };
      ["Resources", "MediaBox", "CropBox", "Rotate"].filter(name => node.has(name)).forEach(name => {
        own[name] = this.get(node.get(name));
      });
      if (node.has("Kids")) {
        (this.get(node.get("Kids")) || []).forEach(kid => walk(kid, own));
        return;
      }
      const box = this.list(own.CropBox || own.MediaBox || [0, 0, 612, 792]);
      found.push({ page: node, resources: own.Resources, turn: ((own.Rotate || 0) % 360 + 360) % 360, box: [Math.min(box[0], box[2]),
        Math.min(box[1], box[3]), Math.max(box[0], box[2]), Math.max(box[1], box[3])] });
    };
    walk(root?.get("Pages"), {});
    return found;
  }

  async content(page) {
    const parts = [];
    for (const stream of this.list(page.get("Contents"))) {
      parts.push(latin.decode(await this.bytesOf(stream)));
    }
    return parts.join("\n");
  }
}

export const lettersOf = bytes => latin.decode(bytes);

export async function readPdfFile(bytes) {
  const file = new PdfFile(bytes);
  const text = latin.decode(bytes);
  if (!text.slice(0, 1100).includes("%PDF-")) {
    throw new Error("это не PDF");
  }
  file.scan(text);
  if (file.trailer.has("Encrypt")) {
    throw new Error("файл закрыт паролем, сначала снимите защиту");
  }
  for (const value of [...file.objects.values()].filter(entry => entry.dictionary && isName(entry.dictionary.get("Type"), "ObjStm"))) {
    await file.unpack(value);
  }
  return file;
}
