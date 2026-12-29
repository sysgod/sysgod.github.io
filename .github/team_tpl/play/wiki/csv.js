// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// CSV in and out. Shared with the page.
import { addRows, newTable } from "./table.js";

export const COLUMN_LIMIT = 60;
export const ROW_LIMIT = 5000;

const quote = value => {
  const text = String(value ?? "");
  // A cell that starts with = + - @ is a formula for a spreadsheet program: an apostrophe keeps it a text.
  const safe = /^[=+@]|^-(?!\d)/.test(text) ? `'${text}` : text;
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, "\"\"")}"` : safe;
};

export const tableToCsv = (names, rows) => `\uFEFF${[names, ...rows].map(row => row.map(quote).join(",")).join("\r\n")}\r\n`;

// Commas, semicolons or tabs: the sign that the first line holds most often.
export function parseCsv(given) {
  const text = String(given).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const head = text.split("\n", 1)[0];
  const sign = [",", ";", "\t"].sort((first, second) => head.split(second).length - head.split(first).length)[0];
  const rows = [[]];
  let cell = "";
  let isQuoted = false;
  for (let i = 0; i < text.length; i++) {
    const letter = text[i];
    if (isQuoted) {
      if (letter !== "\"") {
        cell += letter;
      } else if (text[i + 1] === "\"") {
        cell += "\"";
        i++;
      } else {
        isQuoted = false;
      }
    } else if (letter === "\"" && !cell) {
      isQuoted = true;
    } else if (letter === sign || letter === "\n") {
      rows[rows.length - 1].push(cell);
      cell = "";
      if (letter === "\n") {
        rows.push([]);
      }
    } else {
      cell += letter;
    }
  }
  rows[rows.length - 1].push(cell);
  return rows.filter(row => row.some(value => value.trim()));
}

function guessType(values) {
  const filled = values.filter(Boolean);
  if (!filled.length) {
    return "text";
  }
  const every = rule => filled.every(value => rule.test(value));
  if (every(/^-?\d+([.,]\d+)?$/)) {
    return "number";
  }
  if (every(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/)) {
    return "date";
  }
  if (every(/^(true|false|yes|no|да|нет)$/i)) {
    return "checkbox";
  }
  if (every(/^https?:\/\/\S+$/)) {
    return "link";
  }
  const kinds = new Set(filled);
  return filled.length >= 6 && kinds.size <= Math.min(10, filled.length / 2) && every(/^[^,;]{1,40}$/) ? "select" : "text";
}

// The apostrophe that our own export puts before a formula (quote above) goes away again.
const withoutShield = text => text.replace(/^'(?=[=+@]|-(?!\d))/, "");

// { raw: the block of a table, rows: [{ "Колонка": "значение" }] }
export const rowsToTable = (csv, name) => listToTable(parseCsv(csv).map(row => row.map(withoutShield)), name);

// The same from ready rows, the first one holds the names of the columns (Excel, other programs).
export function listToTable([head, ...body], name) {
  if (!head || head.length > COLUMN_LIMIT) {
    throw new Error(head ? `В CSV больше ${COLUMN_LIMIT} колонок` : "CSV пустой");
  }
  if (body.length > ROW_LIMIT) {
    throw new Error(`В CSV больше ${ROW_LIMIT} строк, разделите его`);
  }
  const names = [];
  head.forEach((title, index) => {
    const clean = title.replace(/[|\r\n:=;]+/g, " ").trim() || `Колонка ${index + 1}`;
    names.push(names.includes(clean) ? `${clean} ${index + 1}` : clean);
  });
  const fence = newTable(name).split("\n")[0];
  const columns = names.map((title, index) => ({ title, type: index ? guessType(body.map(row => (row[index] || "").trim())) : "text" }));
  const lines = columns.filter(column => column.type !== "text").map(column => {
    const kinds = [...new Set(body.map(row => (row[names.indexOf(column.title)] || "").trim()).filter(Boolean))];
    return `column ${column.title}: ${column.type}${column.type === "select" ? ` = ${kinds.join(", ")}` : ""}`;
  });
  const empty = [fence, ...lines, "view Таблица: table", `| ${names.join(" | ")} |`, "```", ""].join("\n");
  const rows = body.map(row => Object.fromEntries(names.map((title, index) => {
    const text = (row[index] || "").trim();
    return [title, columns[index].type === "checkbox" ? /^(true|yes|да)$/i.test(text) : text];
  })));
  return { raw: addRows(empty, rows), rows };
}

