// Excel files without Excel: sheets of values in, a table with a bold first line out. Formulas are never carried over: only what they gave.
import { allNodes, escapeText, nodeOf, nodesOf, parseXml, wordsOf } from "./xml.mjs";
import { unzip, zip } from "./zip.mjs";

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const SHEET_LIMITS = { rows: 2000, columns: 100 };
const DAY_MS = 86400000;
const EPOCH_DAY = 25569;   // 1970-01-01 as Excel counts days
const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);

export function columnNumber(reference) {
  let number = 0;
  for (const letter of String(reference).match(/^[A-Z]+/i)?.[0].toUpperCase() || "") {
    number = number * 26 + letter.charCodeAt(0) - 64;
  }
  return number - 1;
}

export function columnName(index) {
  let name = "";
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    name = String.fromCharCode(65 + (rest - 1) % 26) + name;
  }
  return name;
}

// Which looks of cells mean a date: Excel keeps a date as a number and only the look tells it.
function dateLooks(styles) {
  const own = new Map(allNodes(styles, "numFmt").map(({ attributes }) => [Number(attributes.numFmtId),
    /[dmy]/i.test((attributes.formatCode || "").replace(/"[^"]*"|\[[^\]]*\]/g, "")) && !/^[^dy]*h/i.test(attributes.formatCode || "")]));
  return nodesOf(nodeOf(styles, "styleSheet", "cellXfs"), "xf").map(({ attributes }) => {
    const id = Number(attributes.numFmtId || 0);
    return own.has(id) ? own.get(id) : DATE_FORMATS.has(id);
  });
}

function valueOf(cell, shared, looks) {
  const { t: type, s: look } = cell.attributes;
  const value = wordsOf(nodeOf(cell, "v"));
  if (type === "s") {
    return shared[Number(value)] ?? "";
  }
  if (type === "inlineStr") {
    return allNodes(nodeOf(cell, "is"), "t").map(wordsOf).join("");
  }
  if (type === "b") {
    return value === "1" ? "да" : "нет";
  }
  if (type === "e" || type === "str" || !value) {
    return value;
  }
  const number = Number(value);
  if (looks[Number(look || 0)] && number > 0 && number < 2958466) {
    return new Date(Math.round((number - EPOCH_DAY) * DAY_MS)).toISOString().slice(0, 10);
  }
  return Number.isFinite(number) ? String(Math.round(number * 1e9) / 1e9) : value;
}

function readSheet(root, shared, looks) {
  const rows = [];
  for (const row of nodesOf(nodeOf(root, "worksheet", "sheetData"), "row")) {
    const index = Number(row.attributes.r || rows.length + 1) - 1;
    if (index >= SHEET_LIMITS.rows) {
      break;
    }
    const values = [];
    for (const cell of nodesOf(row, "c")) {
      const column = cell.attributes.r ? columnNumber(cell.attributes.r) : values.length;
      if (column < SHEET_LIMITS.columns) {
        values[column] = valueOf(cell, shared, looks);
      }
    }
    rows[index] = values;
  }
  const width = Math.max(0, ...rows.map(row => row?.length || 0));
  const full = Array.from(rows, row => Array.from({ length: width }, (_, index) => row?.[index] ?? ""));
  while (full.length && full[full.length - 1].every(value => !value)) {
    full.pop();
  }
  const merges = allNodes(root, "mergeCell").map(({ attributes }) => String(attributes.ref || "").split(":")
    .map(reference => ({ row: Number(reference.replace(/^[A-Z]+/i, "")) - 1, column: columnNumber(reference) })))
    .filter(ends => ends.length === 2 && ends[1].row < full.length && ends[1].column < width);
  return { rows: full, merges };
}

// -> [{ name, rows: [[text]], merges: [[from, to]] }], every sheet that is not hidden.
export async function readXlsx(bytes) {
  const files = unzip(bytes);
  const read = async name => (files.has(name) ? parseXml(await files.get(name).text()) : null);
  const book = await read("xl/workbook.xml");
  if (!book) {
    throw new Error("Это не книга Excel (.xlsx)");
  }
  const links = new Map(allNodes(await read("xl/_rels/workbook.xml.rels"), "Relationship")
    .map(({ attributes }) => [attributes.Id, attributes.Target]));
  const shared = nodesOf(nodeOf(await read("xl/sharedStrings.xml"), "sst"), "si")
    .map(entry => allNodes({ children: entry.children.filter(child => child.name !== "rPh") }, "t").map(wordsOf).join(""));
  const looks = dateLooks(await read("xl/styles.xml"));
  const sheets = [];
  for (const { attributes } of allNodes(book, "sheet")) {
    const target = String(links.get(attributes.id) || "").replace(/^\//, "");
    const root = attributes.state ? null : await read(target.startsWith("xl/") ? target : `xl/${target}`);
    if (root) {
      sheets.push({ name: attributes.name || "Лист", ...readSheet(root, shared, looks) });
    }
  }
  return sheets;
}

const XML = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELATIONS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const SHEET = "application/vnd.openxmlformats-officedocument.spreadsheetml";

function cellXml(value, reference, isHead) {
  const look = isHead ? " s=\"1\"" : "";
  if (value === null || value === undefined || value === "") {
    return "";
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${reference}"${look}><v>${value}</v></c>`;
  }
  if (!isHead && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))) {
    return `<c r="${reference}" s="2"><v>${Date.parse(`${value}T00:00:00Z`) / DAY_MS + EPOCH_DAY}</v></c>`;
  }
  const plain = String(value).replace(",", ".");
  if (!isHead && /^-?\d{1,15}([.,]\d{1,9})?$/.test(value) && !/^-?0\d/.test(value)) {
    return `<c r="${reference}"><v>${Number(plain)}</v></c>`;
  }
  // Words go in as words: a value that begins with «=» stays a text and never runs.
  return `<c r="${reference}" t="inlineStr"${look}><is><t xml:space="preserve">${escapeText(value)}</t></is></c>`;
}

// sheets: [{ name, rows: [[text or number]], header, merges: [[{ row, column }, { row, column }]] }]. Returns the bytes of an .xlsx file.
export function writeXlsx(sheets) {
  const names = new Set();
  const titled = sheets.map(({ name }, index) => {
    const clean = String(name || "").replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || `Лист ${index + 1}`;
    const free = names.has(clean.toLowerCase()) ? `${clean} ${index + 1}` : clean;
    names.add(free.toLowerCase());
    return free;
  });
  const bodies = sheets.map(({ rows, header = true, merges = [] }) => {
    const width = Math.max(1, ...rows.map(row => row.length));
    const wide = Array.from({ length: width }, (_, index) => Math.min(60, Math.max(8, ...rows.slice(0, 200)
      .map(row => Math.max(...String(row[index] ?? "").split("\n").map(line => line.length)) + 2))));
    const lines = rows.map((row, index) => `<row r="${index + 1}">${row
      .map((value, column) => cellXml(value, `${columnName(column)}${index + 1}`, header && index === 0)).join("")}</row>`);
    const spans = merges.map(([from, to]) => `<mergeCell ref="${columnName(from.column)}${from.row + 1}:${columnName(to.column)}${to.row
      + 1}"/>`);
    return `${XML}<worksheet xmlns="${MAIN}"><cols>${wide.map((size, index) =>
      `<col min="${index + 1}" max="${index + 1}" width="${size}" customWidth="1"/>`).join("")}</cols><sheetData>${lines.join("")}`
      + `</sheetData>${spans.length ? `<mergeCells count="${spans.length}">${spans.join("")}</mergeCells>` : ""}</worksheet>`;
  });
  return zip([
    ["[Content_Types].xml", `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" `
      + "ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\""
        + " ContentType=\"application/xml\"/>"
      + `<Override PartName="/xl/workbook.xml" ContentType="${SHEET}.sheet.main+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="${SHEET}.styles+xml"/>${bodies.map((_, index) =>
        `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="${SHEET}.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELATIONS}/officeDocument" `
      + "Target=\"xl/workbook.xml\"/></Relationships>"],
    ["xl/workbook.xml", `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONS}"><sheets>${titled.map((name, index) =>
      `<sheet name="${escapeText(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${XML}<Relationships xmlns="${PACKAGE}/relationships">${bodies.map((_, index) =>
      `<Relationship Id="rId${index + 1}" Type="${RELATIONS}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}`
      + `<Relationship Id="rId${bodies.length + 1}" Type="${RELATIONS}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `${XML}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts>`
      + "<fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name"
        + " val=\"Calibri\"/></font></fonts>"
      + "<fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills>"
      + "<borders count=\"1\"><border/></borders><cellStyleXfs count=\"1\"><xf/></cellStyleXfs><cellXfs count=\"3\"><xf/>"
      + "<xf fontId=\"1\" applyFont=\"1\"/><xf numFmtId=\"164\" applyNumberFormat=\"1\"/></cellXfs>"
      + "<cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles></styleSheet>"],
    ...bodies.map((body, index) => [`xl/worksheets/sheet${index + 1}.xml`, body]),
  ]);
}
