// RTF, the text of WordPad and of old programs: words, bold and italic, headings, tables, pictures. The file is a chain of signs in groups
// {…}; what a reader does not know it passes over.
import { styleOf, textOfLetters } from "./doc_marks.mjs";

const SILENT = ["fonttbl", "colortbl", "stylesheet", "info", "header", "headerl", "headerr", "headerf", "footer", "footerl", "footerr",
  "footerf", "footnote",
  "generator", "listtable", "listoverridetable", "rsidtbl", "themedata", "colorschememapping", "latentstyles", "datastore", "xmlnstbl",
    "fldinst",
  "object", "objdata", "nonshppict", "bkmkstart", "bkmkend", "filetbl", "revtbl", "mmathPr"];
const SIGNS = { par: "\n", line: "\v", tab: "\t", emdash: "—", endash: "–", bullet: "•", lquote: "‘", rquote: "’", ldblquote: "“",
  rdblquote: "”", "~": "\u00a0", _: "-" };
const ALPHABETS = { 0: 1252, 128: 932, 129: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257,
  204: 1251, 222: 874, 238: 1250 };
const EASTERN = { 932: "shift_jis", 936: "gbk", 949: "euc-kr", 950: "big5" };
const [DEEPEST, LETTERS, MOST_PICTURES, TWIPS] = [300, 600000, 100, 15];
const TOKEN = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|([^\\{}\r\n]+)/gi;

export function readRtf(bytes) {
  // Every letter outside of ASCII is written by a sign, so one byte is one letter here.
  const source = new TextDecoder("windows-1252").decode(bytes);
  if (!source.startsWith("{\\rtf")) {
    throw new Error("это не документ RTF");
  }
  const blocks = [];
  const fonts = new Map();
  const stack = [];
  let state = { isSilent: false, bold: false, italic: false, strike: false, font: 0, skips: 1, isTable: false, level: 0, place: "",
    picture: null };
  let [page, letters, count, cells, rows, pictures, waiting, skip, definedFont] = [1252, [], 0, [], [], 0, [], 0, 0];
  const decoder = () => {
    const name = ALPHABETS[fonts.get(state.font)] || page;
    try {
      return new TextDecoder(EASTERN[name] || `windows-${name}`);
    } catch {
      return new TextDecoder("windows-1252");
    }
  };
  const put = text => {
    if (state.isSilent || state.place || count > LETTERS) {
      return;
    }
    const style = styleOf({ bold: state.bold, italic: state.italic, strike: state.strike });
    for (const letter of text.replace(/[\u0000-\u0008\u000e-\u001f]/g, "")) {
      letters.push({ text: letter, style });
      count += 1;
    }
  };
  // Bytes of one letter may stand in two signs one after another.
  const flushBytes = () => {
    if (waiting.length) {
      put(decoder().decode(Uint8Array.from(waiting)));
      waiting = [];
    }
  };
  const endRows = () => {
    if (rows.length) {
      blocks.push({ kind: "table", text: "", rows });
      rows = [];
    }
  };
  const endParagraph = () => {
    if (state.isTable) {
      letters.length && put("\n");
      return;
    }
    endRows();
    blocks.push({ kind: state.level ? `h${Math.min(3, state.level)}` : "p", text: textOfLetters(letters) });
    letters = [];
  };
  const endPicture = ({ type, hex, wide, high }) => {
    if (type && hex.length > 60 && pictures < MOST_PICTURES) {
      pictures += 1;
      const data = Uint8Array.from({ length: hex.length >> 1 }, (_, index) => parseInt(hex.slice(index * 2, index * 2 + 2), 16));
      blocks.push({ kind: "picture", text: "", wide: Math.round(wide / TWIPS), high: Math.round(high / TWIPS),
        file: { type, bytes: data, name: `picture${pictures}.${type.slice(6)}` } });
    }
  };
  const words = {
    ansicpg: number => (page = number || 1252), uc: number => (state.skips = Math.max(0, Math.min(10, number ?? 1))),
    b: number => (state.bold = number !== 0), i: number => (state.italic = number !== 0), strike: number => (state.strike = number !== 0),
    plain: () => Object.assign(state, { bold: false, italic: false, strike: false }),
      pard: () => Object.assign(state, { isTable: false, level: 0 }),
    outlinelevel: number => (state.level = number >= 0 && number < 9 ? number + 1 : 0), intbl: () => (state.isTable = true),
    f: number => (state.place === "fonttbl" ? (definedFont = number) : (state.font = number)),
      fcharset: number => fonts.set(definedFont, number),
    par: endParagraph, sect: endParagraph, page: () => put(""), cell: () => {
      cells.push(letters.map(({ text }) => text).join("").trim());
      letters = [];
    }, row: () => {
      cells.length && rows.push(cells);
      cells = [];
    }, u: number => {
      put(String.fromCharCode(number < 0 ? number + 65536 : number));
      skip = state.skips;
    }, pict: () => (state.picture = { type: "", hex: "", wide: 0, high: 0 }),
      pngblip: () => state.picture && (state.picture.type = "image/png"),
    jpegblip: () => state.picture && (state.picture.type = "image/jpeg"),
      picwgoal: number => state.picture && (state.picture.wide = number),
    pichgoal: number => state.picture && (state.picture.high = number),
  };
  let isUnknown = false;
  for (const [, word, number, code, sign, brace, plain] of source.matchAll(TOKEN)) {
    if (code === undefined) {
      flushBytes();
    }
    if (brace === "{") {
      if (stack.push(state) > DEEPEST) {
        throw new Error("файл устроен слишком сложно");
      }
      state = { ...state, picture: null };
      skip = 0;
    } else if (brace) {
      state.picture && !state.isSilent && endPicture(state.picture);
      state = stack.pop() || state;
      skip = 0;
    } else if (word) {
      const name = word.toLowerCase() === word ? word : "";
      if (SILENT.includes(word)) {
        state.place = word;
      } else if (isUnknown && !["shppict", "pict"].includes(word)) {
        state.isSilent = true;
      } else if (Object.hasOwn(words, name)) {
        words[name](number === undefined ? undefined : Number(number));
      } else if (SIGNS[name]) {
        put(SIGNS[name] === "\v" ? "\n" : SIGNS[name]);
      }
    } else if (code) {
      skip ? skip -= 1 : waiting.push(parseInt(code, 16));
    } else if (sign) {
      SIGNS[sign] || "\\{}".includes(sign) ? put(SIGNS[sign] || sign) : null;
    } else if (plain && state.picture) {
      state.picture.hex += plain.replace(/[^0-9a-f]/gi, "");
    } else if (plain) {
      put(plain.slice(skip));
      skip = Math.max(0, skip - plain.length);
    }
    isUnknown = sign === "*";
  }
  flushBytes();
  Object.assign(state, { isTable: false });
  letters.some(({ text }) => text.trim()) && endParagraph();
  endRows();
  return { kind: "words", blocks, missed: [] };
}
