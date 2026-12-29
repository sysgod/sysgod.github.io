// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A table, a form or a dashboard the assistant wrote by a description (spec WK-03 «Помощник в таблицах»). The page shows the draft, a
// person takes it. Only columns, views and questions come through: a rule, a button or a public link never appear by themselves.
import { addRows, defineLine, parseTable, readColumn, readExtra, readView, setView } from "./table.js";
import { checkLine } from "./table_check.js";

const MOST_LINES = 60;
const MOST_ROWS = 50;
const CLOSED_COLUMNS = ["button"];
const CLOSED_WORDS = ["link", "access"];
const ABOUT_WORDS_CLOSED = /(?:^|;)\s*(?:fill|when|docs|deleted|archive|last)\b/i;

function lineProblem(line) {
  const column = readColumn(line);
  if (column) {
    return CLOSED_COLUMNS.includes(column.type) ? "кнопку ставит человек" : "";
  }
  const view = readView(line);
  if (view) {
    return CLOSED_WORDS.some(word => view[word]) ? "доступ к форме открывает человек" : "";
  }
  const extra = readExtra(line);
  if (!extra || !["question", "about"].includes(extra.kind)) {
    return "здесь годятся только column, view, about и question";
  }
  return extra.kind === "about" && ABOUT_WORDS_CLOSED.test(extra.text) ? "это слово ставит человек" : "";
}

// Returns { raw, taken: [line], refused: [{ line, text }] }. raw is the table with every line that fits.
export function applyDraft(raw, { lines = [], rows = [] }) {
  let current = raw;
  const taken = [];
  const refused = [];
  const place = line => ["column", "view", "about", "question"].indexOf(line.split(/\s/, 1)[0]);
  const clean = lines.slice(0, MOST_LINES).map(line => String(line).replace(/[\r\n]+/g, " ").trim()).filter(Boolean);
  // A dashboard names other views, a question names a form: they come after.
  const isLate = line => (/^view [^:]+: dashboard/.test(line) ? 1.5 : place(line));
  for (const line of clean.sort((first, second) => isLate(first) - isLate(second))) {
    try {
      const problem = lineProblem(line);
      if (problem) {
        throw new Error(problem);
      }
      const next = defineLine(current, line);
      checkLine(parseTable(next), line);
      current = next;
      taken.push(line);
    } catch (problem) {
      refused.push({ line, text: problem.message });
    }
  }
  for (const row of rows.slice(0, MOST_ROWS)) {
    try {
      const names = parseTable(current).columns.map(column => column.name);
      current = addRows(current, [Object.fromEntries(Object.entries(row).filter(([name]) => names.includes(name)))]);
    } catch (problem) {
      refused.push({ line: Object.values(row).join(", "), text: problem.message });
    }
  }
  return { raw: current, taken, refused };
}

export function draftTable({ name = "", first = "", lines = [], rows = [] }) {
  const safe = text => String(text).replace(/[`|\r\n#[\]:;,]/g, " ").replace(/\s+/g, " ").trim();
  const start = `\`\`\`table ${safe(name) || "Таблица"}\nview Таблица: table\n| ${safe(first) || "Название"} |\n\`\`\`\n`;
  const made = applyDraft(start, { lines, rows });
  const { views } = parseTable(made.raw);
  // The start table needs a view; when the draft brought its own, that one goes.
  return views.length > 1 && !lines.some(line => /^view Таблица:/.test(line)) ? { ...made, raw: setView(made.raw, "Таблица", null) } : made;
}
