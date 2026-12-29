// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Tables of other programs as rows of words: Excel (xlsx), OpenDocument (ods), CSV and TSV (spec WK-07). Shared with the page.
import { parseCsv } from "./csv.js";
import { openArchive } from "./unpack.js";
import { allNamed, childOf, childrenNamed, elementsOf, parseXml, textOf } from "./xmlread.js";

const MOST_ROWS = 200000;
const MOST_COLUMNS = 500;
const DAY_MS = 86400000;
const EXCEL_START = Date.UTC(1899, 11, 30);
const EXCEL_START_MAC = Date.UTC(1904, 0, 1);

const bytesToText = bytes => new TextDecoder().decode(bytes);

function dateWords(serial, isMac) {
  const moment = new Date((isMac ? EXCEL_START_MAC : EXCEL_START) + Math.round(serial * 1440) * 60000);
  if (Number.isNaN(moment.getTime())) {
    return String(serial);
  }
  const words = moment.toISOString();
  return serial < 1 && serial > 0 ? words.slice(11, 16) : (Math.round(serial * 1440) * 60000) % DAY_MS
    ? words.slice(0, 16).replace("T", " ") : words.slice(0, 10);
}

// 0.1 + 0.2 lies in the file as 0.30000000000000004, on the screen of Excel it is 0.3.
const numberWords = text => (text.trim() && Number.isFinite(Number(text)) ? String(Number(Number(text).toPrecision(15))) : text);

const isDateFormat = (id, code) => (id >= 14 && id <= 22) || (id >= 45 && id <= 47)
  || /[dyhms]/i.test(String(code || "").replace(/"[^"]*"|\\.|\[(?!h|m|s)[^\]]*\]/gi, "").replace(/general|standard/gi, ""));

const columnNumber = place => [...(place.match(/^[A-Z]+/)?.[0] || "")].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;

function trimRows(rows) {
  const width = rows.reduce((most, row) => Math.max(most, row.findLastIndex(cell => cell !== "") + 1), 0);
  return rows.filter(row => row.some(cell => cell !== "")).map(row => Array.from({ length: width }, (_, index) => row[index] ?? ""));
}

const linked = (words, address) => (/^(https?:|mailto:)/i.test(address) && words !== address
  ? `[${words.replace(/[[\]]/g, "")}](${address.replace(/[()\s]/g, encodeURIComponent)})` : words || address);

export async function readXlsx(bytes, guard) {
  const { files } = openArchive(bytes, guard);
  const read = async name => {
    const file = files.find(entry => entry.name.toLowerCase() === name.toLowerCase());
    return file ? parseXml(bytesToText(await file.read())) : null;
  };
  const book = childOf(await read("xl/workbook.xml"), "workbook");
  if (!book) {
    throw new Error("Это не книга Excel. Старый вид .xls сначала сохраните как .xlsx");
  }
  const isMac = ["1", "true"].includes(childOf(book, "workbookPr")?.attributes.date1904);
  const targets = await relationsOf(read, "xl/_rels/workbook.xml.rels", "xl/");
  const words = childrenNamed(childOf(await read("xl/sharedStrings.xml"), "sst"), "si").map(sharedWords);
  const styles = childOf(await read("xl/styles.xml"), "styleSheet");
  const formats = new Map(childrenNamed(childOf(styles, "numFmts"), "numFmt")
    .map(entry => [entry.attributes.numFmtId, entry.attributes.formatCode]));
  const dates = childrenNamed(childOf(styles, "cellXfs"), "xf")
    .map(entry => isDateFormat(Number(entry.attributes.numFmtId), formats.get(entry.attributes.numFmtId)));
  const sheets = [];
  for (const entry of childrenNamed(childOf(book, "sheets"), "sheet")) {
    const place = targets.get(entry.attributes["r:id"] || entry.attributes.id) || "";
    const sheet = childOf(await read(place), "worksheet");
    if (!sheet) {
      continue;
    }
    const links = await relationsOf(read, place.replace(/([^/]+)$/, "_rels/$1.rels"), "");
    const addresses = new Map(childrenNamed(childOf(sheet, "hyperlinks"), "hyperlink")
      .map(link => [link.attributes.ref, links.get(link.attributes["r:id"] || link.attributes.id) || ""]));
    const rows = [];
    for (const row of childrenNamed(childOf(sheet, "sheetData"), "row")) {
      guard.checkTime();
      if (rows.length >= MOST_ROWS) {
        throw new Error(`На листе «${entry.attributes.name}» больше ${MOST_ROWS} строк`);
      }
      const cells = [];
      for (const cell of childrenNamed(row, "c")) {
        const column = cell.attributes.r ? columnNumber(cell.attributes.r) : cells.length;
        if (column >= 0 && column < MOST_COLUMNS) {
          const text = cellWords(cell, { words, dates, isMac });
          cells[column] = addresses.get(cell.attributes.r) ? linked(text, addresses.get(cell.attributes.r)) : text;
        }
      }
      rows.push(Array.from(cells, cell => cell ?? ""));
    }
    sheets.push({ name: entry.attributes.name || `Лист ${sheets.length + 1}`, isHidden: /hidden/i.test(entry.attributes.state || ""),
      rows: trimRows(rows) });
  }
  return sheets;
}

async function relationsOf(read, name, folder) {
  const list = childOf(await read(name), "Relationships");
  return new Map(childrenNamed(list, "Relationship").map(({ attributes: { Id, Target, TargetMode } }) =>
    [Id, TargetMode === "External" ? Target : Target.startsWith("/") ? Target.slice(1) : folder + Target.replace(/^\.\//, "")]));
}

// Signs of Japanese reading (rPh) stand inside the words and are not words.
const sharedWords = entry => elementsOf(entry).map(child => (child.name === "t" ? textOf(child)
  : child.name === "r" ? childrenNamed(child, "t").map(textOf).join("") : "")).join("");

function cellWords(cell, { words, dates, isMac }) {
  const value = textOf(childOf(cell, "v"));
  switch (cell.attributes.t) {
    case "s": return (words[Number(value)] ?? "").trim();
    case "inlineStr": return sharedWords(childOf(cell, "is")).trim();
    case "str": return value.trim();
    case "b": return value === "1" ? "true" : "false";
    case "e": return "";
    case "d": return value.slice(0, 16).replace("T", " ").replace(/ 00:00$/, "");
    default: return value === "" ? "" : dates[Number(cell.attributes.s || 0)] ? dateWords(Number(value), isMac) : numberWords(value);
  }
}

export async function readOds(bytes, guard) {
  const { files } = openArchive(bytes, guard);
  const content = files.find(entry => entry.name === "content.xml");
  if (!content) {
    throw new Error("В файле нет таблиц OpenDocument");
  }
  return allNamed(parseXml(bytesToText(await content.read())), "table").map((sheet, index) => {
    const rows = [];
    for (const row of allNamed(sheet, "table-row")) {
      guard.checkTime();
      const cells = [];
      for (const cell of elementsOf(row).filter(entry => /^(covered-)?table-cell$/.test(entry.name))) {
        const text = openCell(cell);
        const repeat = Math.min(Number(cell.attributes["number-columns-repeated"]) || 1, text ? MOST_COLUMNS : MOST_COLUMNS * 2);
        for (let i = 0; i < repeat && cells.length < MOST_COLUMNS; i++) {
          cells.push(text);
        }
      }
      // The end of a sheet is one empty row «repeated» a million times.
      const repeat = cells.some(Boolean) ? Math.min(Number(row.attributes["number-rows-repeated"]) || 1, MOST_ROWS) : 0;
      for (let i = 0; i < repeat; i++) {
        if (rows.length >= MOST_ROWS) {
          throw new Error(`На листе больше ${MOST_ROWS} строк`);
        }
        rows.push(cells);
      }
    }
    return { name: sheet.attributes.name || `Лист ${index + 1}`, isHidden: false, rows: trimRows(rows) };
  });
}

function openCell(cell) {
  const { "value-type": kind, value, "date-value": date, "boolean-value": flag } = cell.attributes;
  if (kind === "date" && date) {
    return date.slice(0, 16).replace("T", " ").replace(/ 00:00$/, "");
  }
  if (kind === "boolean") {
    return flag === "true" ? "true" : "false";
  }
  if (["float", "currency", "percentage"].includes(kind) && value) {
    return numberWords(value);
  }
  const words = childrenNamed(cell, "p").map(textOf).join("\n").trim();
  const link = allNamed(cell, "a")[0]?.attributes.href;
  return link ? linked(words, link) : words;
}

// A spreadsheet program gives a table of words with an ending of its own.
export async function readSheets(name, bytes, guard) {
  if (/\.xlsx$|\.xlsm$/i.test(name)) {
    return readXlsx(bytes, guard);
  }
  if (/\.ods$/i.test(name)) {
    return readOds(bytes, guard);
  }
  const stem = name.split("/").pop().replace(/\.\w+$/, "");
  return [{ name: stem, isHidden: false, rows: trimRows(parseCsv(plainText(bytes)).map(row => row.map(cell => cell.trim()))) }];
}

// Excel saves «Unicode text» in UTF-16 and CSV in the letters of the computer.
export function plainText(bytes) {
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) {
    return new TextDecoder("utf-16be").decode(bytes);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1251").decode(bytes);
  }
}
