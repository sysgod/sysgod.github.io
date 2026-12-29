// The words inside a file, for the search (spec WK-06): PDF, Word, Excel, PowerPoint, plain text. No library: a PDF is read as far as its
// text is text (a scan has none), a file that is not understood gives an empty string and never an error.
const MOST_LETTERS = 200000;
const MOST_UNPACKED = 30000000;
const latin = new TextDecoder("latin1");
const utf8 = new TextDecoder();

async function unpack(bytes, format) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const parts = [];
  let size = 0;
  try {
    for (let step = await reader.read(); !step.done && size < MOST_UNPACKED; step = await reader.read()) {
      parts.push(step.value);
      size += step.value.length;
    }
    await reader.cancel();
  } catch {
    // A stream with a torn end still gives what came before it.
  }
  const whole = new Uint8Array(size);
  parts.reduce((at, part) => {
    whole.set(part, at);
    return at + part.length;
  }, 0);
  return whole;
}

// ---------------- Word, Excel, PowerPoint ----------------
const OFFICE_PARTS = [/^word\/(document|header\d*|footer\d*|footnotes)\.xml$/, /^xl\/sharedStrings\.xml$/,
  /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/];
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };

async function officeText(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054B50) {
    end--;
  }
  if (end < 0) {
    return "";
  }
  const texts = [];
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0 && at + 46 <= bytes.length; left--) {
    const [packed, nameSize, extraSize, noteSize] = [view.getUint32(at + 20, true), view.getUint16(at + 28, true),
      view.getUint16(at + 30, true),
      view.getUint16(at + 32, true)];
    const name = utf8.decode(bytes.subarray(at + 46, at + 46 + nameSize));
    if (OFFICE_PARTS.some(rule => rule.test(name))) {
      const local = view.getUint32(at + 42, true);
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(from, from + packed);
      const xml = utf8.decode(view.getUint16(at + 10, true) === 8 ? await unpack(data, "deflate-raw") : data);
      texts.push(xml.replace(/<\/(w:p|a:p|si)>/g, "\n").replace(/<(w:tab|w:br)[^>]*>/g, " ").replace(/<[^>]+>/g, "")
        .replace(/&(amp|lt|gt|quot|apos);/g, (_, word) => ENTITIES[word])
          .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))));
    }
    at += 46 + nameSize + extraSize + noteSize;
  }
  return texts.join("\n");
}

// ---------------- PDF ----------------
async function readObjects(bytes) {
  const raw = latin.decode(bytes);
  const objects = new Map();
  for (const match of raw.matchAll(/(\d+)\s+\d+\s+obj\b/g)) {
    const from = match.index + match[0].length;
    const close = raw.indexOf("endobj", from);
    const start = raw.slice(from, close < 0 ? undefined : close).search(/stream\r?\n/);
    if (start < 0) {
      objects.set(Number(match[1]), { text: raw.slice(from, close < 0 ? from + 5000 : close) });
      continue;
    }
    const dictionary = raw.slice(from, from + start);
    const dataFrom = from + start + raw.slice(from + start).match(/^stream\r?\n/)[0].length;
    const known = Number(dictionary.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/)?.[1]);
    const dataEnd = known && /^\s*endstream/.test(raw.slice(dataFrom + known, dataFrom + known + 20)) ? dataFrom + known
      : raw.indexOf("endstream", dataFrom);
    objects.set(Number(match[1]), { text: dictionary, data: bytes.subarray(dataFrom, dataEnd < 0 ? undefined : dataEnd) });
  }
  for (const entry of [...objects.values()].filter(object => /\/Type\s*\/ObjStm/.test(object.text))) {
    const inside = latin.decode(await contentOf(entry));
    const first = Number(entry.text.match(/\/First\s+(\d+)/)?.[1] || 0);
    const numbers = inside.slice(0, first).trim().split(/\s+/).map(Number);
    for (let index = 0; index + 1 < numbers.length; index += 2) {
      objects.set(numbers[index],
        { text: inside.slice(first + numbers[index + 1], index + 3 < numbers.length ? first + numbers[index + 3] : undefined) });
    }
  }
  return objects;
}
const contentOf = async object => (/\/FlateDecode/.test(object.text) ? unpack(object.data, "deflate") : /\/Filter/.test(object.text)
  ? new Uint8Array() : object.data || new Uint8Array());

// The value of a name in a dictionary: a nested dictionary, a list or a plain word; a reference is followed.
function valueOf(objects, text, name) {
  const at = text.search(new RegExp(`/${name}(?![A-Za-z0-9])`));
  if (at < 0) {
    return "";
  }
  const rest = text.slice(at + name.length + 1).trimStart();
  const reference = rest.match(/^(\d+)\s+\d+\s+R/);
  if (reference) {
    return objects.get(Number(reference[1]))?.text || "";
  }
  const [open, close] = rest.startsWith("<<") ? ["<<", ">>"] : rest.startsWith("[") ? ["[", "]"] : ["", ""];
  if (!open) {
    return rest.match(/^\/?[^\s/<>[\]]+/)?.[0] || "";
  }
  let depth = 0;
  for (let index = 0; index < rest.length; index++) {
    if (rest.startsWith(open, index)) {
      depth++;
      index += open.length - 1;
    } else if (rest.startsWith(close, index)) {
      depth--;
      index += close.length - 1;
      if (!depth) {
        return rest.slice(0, index + 1);
      }
    }
  }
  return rest;
}

const fromHex = hex => (hex.match(/.{1,4}/g) || []).map(code => String.fromCharCode(parseInt(code, 16))).join("");
function readMap(text) {
  const map = new Map();
  let width = 1;
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, code, letters] of block[1].matchAll(/<([\da-f]+)>\s*<([\da-f]+)>/gi)) {
      width = code.length / 2;
      map.set(parseInt(code, 16), fromHex(letters));
    }
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, from, to, single, list] of block[1].matchAll(/<([\da-f]+)>\s*<([\da-f]+)>\s*(?:<([\da-f]+)>|\[([^\]]*)\])/gi)) {
      width = from.length / 2;
      const first = parseInt(from, 16);
      const many = list ? [...list.matchAll(/<([\da-f]+)>/gi)].map(entry => fromHex(entry[1])) : null;
      for (let code = first; code <= Math.min(parseInt(to, 16), first + 65535); code++) {
        map.set(code, many ? many[code - first] || "" : single.length <= 4 ? String.fromCharCode(parseInt(single, 16) + code - first)
          : fromHex(single.slice(0, -4)) + String.fromCharCode(parseInt(single.slice(-4), 16) + code - first));
      }
    }
  }
  return { map, width };
}

const ESCAPES = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
const plainString = text =>
  text.replace(/\\(\d{1,3}|\r?\n|[\s\S])/g, (_, sign) => (/^\d/.test(sign) ? String.fromCharCode(parseInt(sign, 8))
  : /\n/.test(sign) ? "" : ESCAPES[sign] ?? sign));
function wordsOfString(codes, font) {
  if (!font?.map.size) {
    return font?.isWide ? "" : new TextDecoder("windows-1252").decode(Uint8Array.from(codes, letter => letter.charCodeAt(0)));
  }
  let words = "";
  for (let index = 0; index < codes.length; index += font.width) {
    const code = [...codes.slice(index, index + font.width)].reduce((sum, letter) => sum * 256 + letter.charCodeAt(0), 0);
    words += font.map.get(code) ?? "";
  }
  return words;
}

const TOKEN = /\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\)|<[\da-fA-F\s]*>|\/[^\s/<>[\]()]+|[-+]?\d*\.?\d+|\[|\]|[A-Za-z'"*]+/g;
const WIDE_GAP = -180;
// A step along the line may be a gap between words or only a closer letter. A text that has spaces of its own needs none from the steps.
const STEP = "\u0001";
const LETTERS_PER_SPACE = 14;
const SAME_LINE = 1;
function settleSteps(words) {
  const spaces = (words.match(/ /g) || []).length;
  return words.replaceAll(STEP, spaces * LETTERS_PER_SPACE >= words.length ? "" : " ");
}
function textOfContent(content, fonts) {
  let words = "";
  let font = null;
  let strings = [];
  let name = "";
  let isList = false;
  let numbers = [];
  let height = null;
  for (const [token] of content.matchAll(TOKEN)) {
    if (token[0] === "(") {
      strings.push(wordsOfString(plainString(token.slice(1, -1)), font));
    } else if (token[0] === "<") {
      const hex = token.slice(1, -1).replace(/\s/g, "");
      strings.push(wordsOfString((hex.match(/.{1,2}/g) || []).map(code => String.fromCharCode(parseInt(code.padEnd(2, "0"), 16))).join(""),
        font));
    } else if (token[0] === "/") {
      name = token.slice(1);
    } else if (token === "[" || token === "]") {
      isList = token === "[";
    } else if (/^[-+.\d]/.test(token)) {
      numbers.push(Number(token));
      if (isList && Number(token) < WIDE_GAP) {
        strings.push(" ");
      }
    } else {
      if (token === "Tf") {
        font = fonts.get(name) || null;
      } else if (["Tj", "TJ", "'", "\""].includes(token)) {
        words += (token === "'" || token === "\"" ? "\n" : "") + strings.join("");
      } else if (token === "Td" || token === "TD") {
        words += Math.abs(numbers.at(-1)) > SAME_LINE ? "\n" : STEP;
      } else if (token === "Tm") {
        words += height === numbers.at(-1) ? STEP : "\n";
        height = numbers.at(-1);
      } else if (token === "ET" || token === "T*") {
        words += "\n";
      }
      strings = [];
      numbers = [];
    }
  }
  return settleSteps(words);
}

async function pdfText(bytes) {
  const objects = await readObjects(bytes);
  const read = new Map();
  const fontOf = async reference => {
    if (!read.has(reference)) {
      const { text = "" } = objects.get(reference) || {};
      const unicode = Number(text.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/)?.[1]);
      const isWide = /\/Identity-H|\/Type0/.test(text);
      const kept = unicode && objects.get(unicode)?.data
        ? readMap(latin.decode(await contentOf(objects.get(unicode)))) : { map: new Map(), width: 1 };
      read.set(reference, { ...kept, isWide, width: isWide ? 2 : kept.width });
    }
    return read.get(reference);
  };
  const texts = [];
  let size = 0;
  for (const { text: page } of [...objects.values()].filter(object => /\/Type\s*\/Page(?![A-Za-z])/.test(object.text))) {
    let owner = page;
    for (let step = 0; step < 8 && !/\/Resources/.test(owner); step++) {
      owner = objects.get(Number(owner.match(/\/Parent\s+(\d+)/)?.[1]))?.text || "";
      if (!owner) {
        break;
      }
    }
    const fonts = new Map();
    for (const [, name, reference] of valueOf(objects, valueOf(objects, owner, "Resources"), "Font")
      .matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) {
      fonts.set(name, await fontOf(Number(reference)));
    }
    const contents = page.match(/\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/)?.[1] || "";
    const direct = [...contents.matchAll(/(\d+)\s+\d+\s+R/g)].map(entry => objects.get(Number(entry[1]))).filter(Boolean);
    const parts = direct.length === 1 && !direct[0].data
      ? [...direct[0].text.matchAll(/(\d+)\s+\d+\s+R/g)].map(entry => objects.get(Number(entry[1])))
      : direct;
    let content = "";
    for (const part of parts.filter(entry => entry?.data)) {
      content += `${latin.decode(await contentOf(part))}\n`;
    }
    texts.push(textOfContent(content, fonts));
    size += texts[texts.length - 1].length;
    if (size > MOST_LETTERS) {
      break;
    }
  }
  return texts.join("\n");
}

export const hasWords = type => /^application\/pdf$|officedocument|^text\/(plain|csv|markdown)|^application\/json$/.test(type || "");
export async function wordsOfFile(bytes, type) {
  try {
    const text = type === "application/pdf" ? await pdfText(bytes) : /officedocument/.test(type)
    ? await officeText(bytes) : utf8.decode(bytes);
    return text.replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, MOST_LETTERS);
  } catch {
    return "";
  }
}
