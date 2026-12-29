// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Small parts that every reader of import uses: names, tables of known shape, long tables in pieces (spec WK-07). Shared with the page.
//   A reader gives { kind, title, pages: [{ source, name, text }], files: [{ source, bytes }], skipped: [{ name, why }], notes: [] }.
//   source: the name inside the archive, links are followed by it. name: the wished place in the wiki without «.md», «/» between folders.
import { COLUMN_LIMIT, listToTable, ROW_LIMIT } from "./csv.js";
import { escapeMarkdown } from "./html_reader.js";
import { addRows, newTable, writeColumn } from "./table.js";

const PAGE_BYTES = 700_000;      // a page holds 1 MB, and the text around a table needs room
export const emptyTake = (kind, title = "") => ({ kind, title, pages: [], files: [], skipped: [], notes: [] });

// Another notebook adds 32 hex signs to every name: "План 0123abc....md".
export const withoutMark = name => name.replace(/[ _-][\da-f]{32}(?=\.\w+$|$)/i, "");
export const stemOfFile = name => withoutMark(name.split("/").pop()).replace(/\.\w{1,8}$/, "").trim();
export const titleOfFile = name => stemOfFile(name).replace(/_/g, " ").trim() || "Без имени";
// One folder or page name: no signs that Windows or a link would not survive.
export const placeWord = name => withoutMark(String(name)).replace(/[<>:"|?*\\/#[\]()\u0000-\u001f]+/g, " ").trim().replace(/\s+/g, "_")
  .replace(/^\.+|[. ]+$/g, "").slice(0, 80).replace(/[. ]+$/, "") || "Без_имени";
export const linkTo = (title, target) => `[${String(title).replace(/([[\]\\])/g, "\\$1").replace(/\s+/g, " ").trim()
  || "Без имени"}](${encodeURI(target)
  .replace(/[()]/g, sign => (sign === "(" ? "%28" : "%29"))})`;

export const withTitle = (text, title) => (/^\s*(---\n[\s\S]*?\n---\n\s*)?# /.test(text) ? text
  : `# ${escapeMarkdown(title.replace(/\s+/g, " "))}\n\n${text}`);

const cleanColumn = name => String(name).replace(/[|\r\n:=;,]+/g, " ").replace(/\s+/g, " ").trim();
const cleanOption = text => String(text).replace(/[,;|/{}\r\n]+/g, " ").replace(/\s+/g, " ").trim();

// A table whose columns are known: columns: [{ name, type }], rows: [{ "Имя": value }]. A choice gets the values that stand in the rows.
export function knownTable(name, { columns, rows, views = [], extras = [] }) {
  const isChoice = column => ["select", "multi", "status"].includes(column.type);
  const ready = rows.map(row => Object.fromEntries(columns.map(column => {
    const value = row[column.name] ?? "";
    return [column.name, column.type === "multi" ? [value].flat().map(cleanOption).filter(Boolean)
      : isChoice(column) ? cleanOption(value) : column.type === "person" ? [value].flat().map(cleanOption).filter(Boolean).join(", ")
        : value];
  })));
  const lines = columns.filter(column => column.type !== "text").map(column => {
    const options = isChoice(column) ? [...new Set([...(column.options || []).map(cleanOption), ...ready.flatMap(row => row[column.name])])]
      .filter(Boolean) : [];
    return writeColumn({ ...column, options, ...(column.type === "status" ? { groups: column.groups || [options] } : {}) });
  });
  const fence = newTable(cleanColumn(name) || "Таблица").split("\n")[0];
  const raw = [fence, ...lines, ...extras, "view Таблица: table", ...views, `| ${columns.map(column => column.name).join(" | ")} |`, "```",
    ""]
    .join("\n");
  return addRows(raw, ready);
}

const bytesOf = text => new TextEncoder().encode(text).length;

// Rows of words with the names of the columns on top -> one page, or several when there are too many rows for one.
export function sheetPages(take, { source, name, title, rows }) {
  if (rows.length < 1) {
    take.skipped.push({ name: `${source}${title ? ` · ${title}` : ""}`, why: "пустая таблица" });
    return;
  }
  let [head, ...body] = rows;
  if (head.length > COLUMN_LIMIT) {
    take.notes.push(`«${title}»: взяты первые ${COLUMN_LIMIT} колонок из ${head.length}`);
    head = head.slice(0, COLUMN_LIMIT);
    body = body.map(row => row.slice(0, COLUMN_LIMIT));
  }
  const parts = [[]];
  let size = 0;
  for (const row of body) {
    const own = bytesOf(row.join("|")) + row.length * 3;
    if (parts.at(-1).length && (parts.at(-1).length >= ROW_LIMIT || size + own > PAGE_BYTES)) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1).push(row);
    size += own;
  }
  parts.forEach((part, index) => {
    const own = index ? ` ${index + 1}` : "";
    const { raw } = listToTable([head, ...part], cleanColumn(`${title}${own}`) || "Таблица");
    take.pages.push({ source: index ? `${source}#${index + 1}` : source, name: `${name}${own}`,
      text: `# ${escapeMarkdown(title)}${own}\n\n${raw}`,
      tables: 1 });
  });
  if (parts.length > 1) {
    take.notes.push(`«${title}» не поместилась на одной странице, поэтому лежит на ${parts.length}`);
  }
}

// "2026-12-28T14:00:00.000Z", "12/28/2026", "28.12.2026", "Dec 28, 2026" -> the day as the tables write it.
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const two = number => String(number).padStart(2, "0");
export function dayWords(given, { withTime = false } = {}) {
  const text = String(given || "").trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/);
  if (iso) {
    return `${iso[1]}-${iso[2]}-${iso[3]}${withTime && iso[4] ? ` ${iso[4]}` : ""}`;
  }
  const stamp = text.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/);
  if (stamp) {
    return `${stamp[1]}-${stamp[2]}-${stamp[3]}${withTime ? ` ${stamp[4]}:${stamp[5]}` : ""}`;
  }
  const words = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (words) {
    const [day, month] = text.includes("/") ? [words[2], words[1]] : [words[1], words[2]];
    return Number(month) <= 12 && Number(day) <= 31 ? `${words[3]}-${two(month)}-${two(day)}` : "";
  }
  const named = text.match(/^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/i) || text.match(/^(\d{1,2}) ([a-z]{3})[a-z]*\.? (\d{4})/i);
  if (named) {
    const [month, day] = /^\d/.test(named[1]) ? [named[2], named[1]] : [named[1], named[2]];
    const number = MONTHS.indexOf(month.toLowerCase()) + 1;
    return number ? `${named[3]}-${two(number)}-${two(day)}` : "";
  }
  return "";
}

// Names of notes and cards repeat; places may not.
export function createNames() {
  const taken = new Set();
  return wanted => {
    for (let i = 1; ; i++) {
      const name = i === 1 ? wanted : `${wanted}_${i}`;
      if (!taken.has(name.toLowerCase())) {
        taken.add(name.toLowerCase());
        return name;
      }
    }
  };
}

const TYPE_ENDINGS = { "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp",
  "image/svg+xml": "svg",
  "application/pdf": "pdf", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/mp4": "m4a", "video/mp4": "mp4", "text/plain": "txt",
  "application/zip": "zip" };
export const endingOf = type => TYPE_ENDINGS[String(type).toLowerCase().split(";")[0]] || "";

export function fromBase64Text(text) {
  const clean = String(text).replace(/[^A-Za-z\d+/]/g, "");
  const binary = atob(clean.slice(0, clean.length - (clean.length % 4 === 1 ? 1 : 0)));
  return Uint8Array.from(binary, letter => letter.charCodeAt(0));
}

// MD5: only to find a picture of Evernote, which is named by it. Nothing is protected with it.
export function md5(bytes) {
  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const size = (((bytes.length + 8) >> 6) + 1) * 64;
  const whole = new Uint8Array(size);
  whole.set(bytes);
  whole[bytes.length] = 0x80;
  const view = new DataView(whole.buffer);
  view.setUint32(size - 8, (bytes.length * 8) >>> 0, true);
  view.setUint32(size - 4, Math.floor(bytes.length / 0x20000000), true);
  const state = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476];
  for (let start = 0; start < size; start += 64) {
    let [first, second, third, fourth] = state;
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      const mixed = [(second & third) | (~second & fourth), (fourth & second) | (~fourth & third), second ^ third ^ fourth,
        third ^ (second | ~fourth)][round];
      const place = [i, (5 * i + 1) % 16, (3 * i + 5) % 16, (7 * i) % 16][round];
      const sum = (first + mixed + Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) + view.getUint32(start + place * 4, true)) | 0;
      const shift = shifts[round * 4 + (i % 4)];
      [first, fourth, third, second] = [fourth, third, second, (second + ((sum << shift) | (sum >>> (32 - shift)))) | 0];
    }
    [first, second, third, fourth].forEach((value, index) => {
      state[index] = (state[index] + value) | 0;
    });
  }
  return state.map(value => [0, 8, 16, 24].map(shift => ((value >>> shift) & 255).toString(16).padStart(2, "0")).join("")).join("");
}
