// Word and PowerPoint files of the years before 2007 (.doc, .ppt): a small file system inside one file (CFB), in it the streams of the
// program. Only words, tables, pictures and places are taken; the look of the letters is not. Every number of the file is untrusted.
import { plainText } from "./doc_marks.mjs";

const SIGN = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const [FREE, MOST_SECTORS, MOST_ENTRIES] = [0xfffffffa, 400000, 4096];
const LETTERS = 600000;
const MOST_SLIDES = 300;
const MOST_RECORDS = 200000;
const DEEPEST = 24;
const MASTER_DOTS = 576;   // points of an old slide in an inch

export const isOldOffice = bytes => SIGN.every((value, index) => bytes[index] === value);
const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

// -> Map name -> bytes
export function streamsOf(bytes) {
  if (!isOldOffice(bytes) || bytes.length < 1536) {
    throw new Error("это не старый файл Office");
  }
  const view = viewOf(bytes);
  const size = 2 ** Math.min(12, view.getUint16(30, true));
  const small = 2 ** Math.min(9, view.getUint16(32, true));
  const sector = index => bytes.subarray((index + 1) * size, (index + 2) * size);
  const numbersOf = part => Array.from({ length: Math.floor(part.length / 4) }, (_, index) => viewOf(part).getUint32(index * 4, true));
  const tables = numbersOf(bytes.subarray(76, 512));
  for (let next = view.getUint32(68, true), i = 0; next < FREE && i < 1000; i++) {
    const part = numbersOf(sector(next));
    next = part.pop() ?? FREE;
    tables.push(...part);
  }
  const chain = tables.filter(index => index < FREE).slice(0, MOST_SECTORS / 128).flatMap(index => numbersOf(sector(index)));
  const follow = (start, links, read, step) => {
    const parts = [];
    for (let at = start, i = 0; at < FREE && i < MOST_SECTORS && i <= links.length; i++) {
      parts.push(read(at));
      at = links[at] ?? FREE;
    }
    const whole = new Uint8Array(parts.length * step);
    parts.forEach((part, index) => whole.set(part, index * step));
    return whole;
  };
  const read = start => follow(start, chain, sector, size);
  const folder = read(view.getUint32(48, true));
  const entries = [];
  for (let at = 0; at + 128 <= folder.length && entries.length < MOST_ENTRIES; at += 128) {
    const entry = viewOf(folder.subarray(at, at + 128));
    const length = Math.min(62, Math.max(0, entry.getUint16(64, true) - 2));
    const name = new TextDecoder("utf-16le").decode(folder.subarray(at, at + length));
    entries.push({ name, type: folder[at + 66], start: entry.getUint32(116, true), length: entry.getUint32(120, true) });
  }
  const root = entries.find(entry => entry.type === 5);
  const pool = root ? read(root.start) : new Uint8Array();
  const smallChain = numbersOf(read(view.getUint32(60, true)));
  const border = view.getUint32(56, true);
  const files = new Map();
  entries.filter(entry => entry.type === 2).forEach(({ name, start, length }) => {
    const whole = length < border ? follow(start, smallChain, index => pool.subarray(index * small, (index + 1) * small),
      small) : read(start);
    files.has(name) || files.set(name, whole.subarray(0, length));
  });
  return files;
}

// ---------------------------------------------------------------- Word

const [CELL, PARAGRAPH, PAGE, LINE] = ["\u0007", "\r", "\f", "\v"];

// The text lies in pieces, each in one of two alphabets.
function textOfDoc(files) {
  const main = files.get("WordDocument");
  const head = main && main.length > 0x1aa ? viewOf(main) : null;
  if (head?.getUint16(0, true) !== 0xa5ec) {
    throw new Error("это не документ Word (.doc)");
  }
  const flags = head.getUint16(10, true);
  if (flags & 0x100) {
    throw new Error("документ закрыт паролем");
  }
  const table = files.get(flags & 0x200 ? "1Table" : "0Table") || new Uint8Array();
  const [start, length, count] = [head.getUint32(0x1a2, true), head.getUint32(0x1a6, true), head.getUint32(0x4c, true)];
  const part = table.subarray(start, start + length);
  const look = viewOf(part);
  let at = 0;
  while (part[at] === 1 && at + 3 < part.length) {
    at += 3 + look.getUint16(at + 1, true);
  }
  if (part[at] !== 2) {
    throw new Error("документ слишком старый или повреждён");
  }
  const places = at + 5;
  const pieces = Math.floor((look.getUint32(at + 1, true) - 4) / 12);
  let text = "";
  for (let i = 0; i < pieces && text.length < Math.min(count, LETTERS); i++) {
    const [from, to] = [look.getUint32(places + i * 4, true), look.getUint32(places + i * 4 + 4, true)];
    const place = look.getUint32(places + (pieces + 1) * 4 + i * 8 + 2, true);
    const isNarrow = !!(place & 0x40000000);
    const offset = isNarrow ? (place & 0x3fffffff) / 2 : place & 0x3fffffff;
    text += new TextDecoder(isNarrow ? "windows-1252" : "utf-16le").decode(main.subarray(offset,
      offset + Math.max(0, to - from) * (isNarrow ? 1 : 2)));
  }
  return text.slice(0, Math.min(count, LETTERS));
}

// A field is written as {code | what is seen}: only what is seen stays.
function withoutFields(text) {
  let [shown, depth] = ["", 0];
  const hidden = [];
  for (const letter of text) {
    if (letter === "\u0013") {
      depth += 1;
      hidden[depth] = true;
    } else if (letter === "\u0014") {
      hidden[depth] = false;
    } else if (letter === "\u0015") {
      hidden[depth] = false;
      depth = Math.max(0, depth - 1);
    } else if (!hidden.slice(1, depth + 1).some(Boolean)) {
      shown += letter;
    }
  }
  return shown;
}

const cleanWords = text => text.replace(/\u001e/g, "-").replaceAll(LINE, "\n").replace(/[\u0000-\u0008\u000e-\u001f]/g, "").trim();

// Cells end with a sign, and so does a row: the number of columns is the smallest that puts an empty cell after each row.
export function rowsOfCells(cells) {
  for (let columns = 1; columns < cells.length; columns++) {
    const step = columns + 1;
    if (cells.length % step === 0 && cells.every((cell, index) => index % step !== columns || !cell)) {
      return Array.from({ length: cells.length / step }, (_, row) => cells.slice(row * step, row * step + columns));
    }
  }
  return [cells.filter(Boolean)];
}

export function readDoc(bytes) {
  const files = streamsOf(bytes);
  const text = withoutFields(textOfDoc(files));
  const blocks = [];
  let cells = [];
  let words = "";
  const endTable = () => {
    if (cells.length) {
      blocks.push({ kind: "table", text: "", rows: rowsOfCells(cells) });
      cells = [];
    }
  };
  for (const letter of text) {
    if (letter === CELL) {
      cells.push(cleanWords(words));
      words = "";
    } else if (letter === PARAGRAPH || letter === PAGE) {
      // Inside of a cell a new paragraph is a new line of the same cell: only the sign of the cell tells, and it comes later.
      words += "\n";
      if (!cells.length || words.trim()) {
        words = splitWords(words, blocks, endTable, cells);
      }
    } else {
      words += letter;
    }
  }
  endTable();
  cleanWords(words) && blocks.push({ kind: "p", text: plainText(cleanWords(words)) });
  return { kind: "words", blocks, missed: ["оформление букв", "картинки"] };
}

function splitWords(words, blocks, endTable, cells) {
  if (cells.length && cells.at(-1) !== "") {
    return words;   // a row that is not over yet
  }
  endTable();
  blocks.push({ kind: "p", text: plainText(cleanWords(words)) });
  return "";
}

// ---------------------------------------------------------------- PowerPoint

const KIND = { document: 0x03e8, documentAtom: 0x03e9, slide: 0x03ee, slidePlace: 0x03f3, list: 0x0ff0, edit: 0x0ff5, places: 0x1772,
  chars: 0x0fa0,
  bytes: 0x0fa8, outline: 0x0f9e, store: 0xf001, blip: 0xf007, shape: 0xf004, look: 0xf00b, anchor: 0xf010 };

function* recordsOf(bytes, from = 0, to = bytes.length) {
  const view = viewOf(bytes);
  for (let at = from, i = 0; at + 8 <= to && i < MOST_RECORDS; i++) {
    const [sign, kind, length] = [view.getUint16(at, true), view.getUint16(at + 2, true), view.getUint32(at + 4, true)];
    const end = Math.min(to, at + 8 + length);
    yield { kind, instance: sign >> 4, isBox: (sign & 15) === 15, start: at + 8, end };
    at = end;
  }
}

function* allRecords(bytes, from, to, depth = 0) {
  for (const record of recordsOf(bytes, from, to)) {
    yield record;
    if (record.isBox && depth < DEEPEST) {
      yield* allRecords(bytes, record.start, record.end, depth + 1);
    }
  }
}

const wordsOfRecord = (bytes, { kind, start, end }) => new TextDecoder(kind === KIND.chars ? "utf-16le" : "windows-1252")
  .decode(bytes.subarray(start, end)).replace(/\r/g, "\n").replaceAll(LINE, "\n").replace(/[\u0000-\u0008\u000e-\u001f]/g, "").trim();
const isText = ({ kind }) => kind === KIND.chars || kind === KIND.bytes;

// Where every part lies now: the file keeps old states too, each saving names what it has moved.
function placesOf(bytes, start) {
  const view = viewOf(bytes);
  const places = new Map();
  let document = 0;
  for (let at = start, i = 0; at > 0 && at + 36 <= bytes.length && i < 1000 && view.getUint16(at + 2, true) === KIND.edit; i++) {
    document ||= view.getUint32(at + 24, true);
    const [table] = recordsOf(bytes, view.getUint32(at + 20, true));
    for (let next = table?.start ?? 0; table?.kind === KIND.places && next + 4 <= table.end;) {
      const head = view.getUint32(next, true);
      const [first, count] = [head & 0xfffff, head >>> 20];
      next += 4;
      for (let j = 0; j < count && next + 4 <= table.end; j++, next += 4) {
        places.has(first + j) || places.set(first + j, view.getUint32(next, true));
      }
    }
    at = view.getUint32(at + 16, true);
  }
  return { places, document };
}

const recordAt = (bytes, at) => (at === undefined ? null : recordsOf(bytes, at).next().value || null);

function pictureAt(bytes, at) {
  const record = bytes && recordAt(bytes, at);
  const type = { 0xf01d: "image/jpeg", 0xf01e: "image/png" }[record?.kind];
  if (!type) {
    return null;
  }
  const isDouble = [0x46b, 0x6e3, 0x6e1].includes(record.instance);
  return { type, bytes: bytes.slice(record.start + (isDouble ? 33 : 17), record.end), name: `picture${at}.${type.slice(6)}` };
}

export function readPpt(bytes) {
  const files = streamsOf(bytes);
  const main = files.get("PowerPoint Document");
  const user = files.get("Current User");
  if (!main || !user || user.length < 20) {
    throw new Error("это не презентация PowerPoint (.ppt)");
  }
  if (viewOf(user).getUint32(12, true) === 0xf3d1c4df) {
    throw new Error("презентация закрыта паролем");
  }
  const view = viewOf(main);
  const { places, document } = placesOf(main, viewOf(user).getUint32(16, true));
  const book = recordAt(main, places.get(document));
  if (book?.kind !== KIND.document) {
    throw new Error("презентация повреждена");
  }
  let size = { width: 5760, height: 4320 };
  const [slides, stored] = [[], []];
  for (const record of allRecords(main, book.start, book.end)) {
    if (record.kind === KIND.documentAtom) {
      size = { width: view.getInt32(record.start, true) || 5760, height: view.getInt32(record.start + 4, true) || 4320 };
    } else if (record.kind === KIND.blip && record.end - record.start >= 36) {
      stored.push(pictureAt(files.get("Pictures"), view.getUint32(record.start + 28, true)));
    } else if (record.kind === KIND.list && record.instance === 0) {
      for (const entry of recordsOf(main, record.start, record.end)) {
        entry.kind === KIND.slidePlace && slides.length < MOST_SLIDES
          && slides.push({ place: view.getUint32(entry.start, true), outline: [] });
        isText(entry) && slides.at(-1)?.outline.push(wordsOfRecord(main, entry));
      }
    }
  }
  const scale = 96 / MASTER_DOTS;
  return { kind: "slides", width: Math.round(size.width * scale), height: Math.round(size.height * scale),
    missed: ["оформление букв", "фигуры без слов"],
    slides: slides.map(({ place, outline }) => {
      const slide = recordAt(main, places.get(place));
      const things = slide?.kind === KIND.slide ? thingsOfSlide(main, slide, { outline, stored, scale }) : [];
      // Words that no shape of the slide has asked for stand one under another, nothing is lost.
      outline.filter((text, index) => text && !things.asked?.has(index)).forEach((text, index) => things.push({ kind: "text", text, x: 24,
        y: 24 + index * 90, width: Math.round(size.width * scale) - 48, height: 80 }));
      return { title: outline[0]?.split("\n")[0] || "", things: [...things] };
    }) };
}

function thingsOfSlide(bytes, slide, { outline, stored, scale }) {
  const view = viewOf(bytes);
  const things = [];
  things.asked = new Set();
  for (const shape of [...allRecords(bytes, slide.start, slide.end)].filter(record => record.kind === KIND.shape)) {
    let [place, text, picture] = [null, "", null];
    for (const record of allRecords(bytes, shape.start, shape.end)) {
      if (record.kind === KIND.anchor && record.end - record.start >= 8) {
        const [top, left, right, bottom] = record.end - record.start >= 16 ? [4, 0, 8, 12].map(at => view.getInt32(record.start + at, true))
          : [0, 2, 4, 6].map(at => view.getInt16(record.start + at, true));
        place = { x: Math.round(left * scale), y: Math.round(top * scale), width: Math.round((right - left) * scale),
          height: Math.round((bottom - top) * scale) };
      } else if (isText(record)) {
        text += wordsOfRecord(bytes, record);
      } else if (record.kind === KIND.outline) {
        const index = view.getUint32(record.start, true);
        text += outline[index] || "";
        things.asked.add(index);
      } else if (record.kind === KIND.look) {
        for (let i = 0; i < record.instance && record.start + i * 6 + 6 <= record.end; i++) {
          if ((view.getUint16(record.start + i * 6, true) & 0x3fff) === 0x0104) {
            picture = stored[view.getUint32(record.start + i * 6 + 2, true) - 1] || null;
          }
        }
      }
    }
    if (place && place.width > 0 && (text || picture)) {
      things.push(picture ? { kind: "picture", ...place, file: picture } : { kind: "text", ...place, text });
    }
  }
  return things;
}
