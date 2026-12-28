// Tables and texts of other pages: for linked tables, relations, rows with their own page.
import { call } from "./api.js";
import { parseBlocks, splitLines } from "./markdown.js";
import { parseTable } from "./table.js";

const FRESH_MS = 15000;
const pages = new Map();

export function readPage(path, { isFresh = false } = {}) {
  const key = path.toLowerCase();
  const kept = pages.get(key);
  if (kept && !isFresh && Date.now() - kept.time < FRESH_MS) {
    return kept.answer;
  }
  const answer = call("open", { path });
  pages.set(key, { time: Date.now(), answer });
  answer.catch(() => pages.delete(key));
  return answer;
}

export const forgetPage = path => pages.delete(path.toLowerCase());

export const tablesIn = text => parseBlocks(text.replace(/\r\n/g, "\n")).filter(block => block.kind === "database")
  .map(block => parseTable(block.raw));

export const readTables = async path => tablesIn((await readPage(path)).text);

// change(raw, table) gives the new text of the table called name on that page.
export async function changeTable(path, name, change) {
  const page = await readPage(path, { isFresh: true });
  const text = page.text.replace(/\r\n/g, "\n");
  const block = parseBlocks(text).find(entry => entry.kind === "database" && (!name || entry.name.toLowerCase() === name.toLowerCase()));
  if (!block) {
    throw new Error(`Таблицы «${name}» на той странице нет`);
  }
  const next = change(block.raw, parseTable(block.raw));
  if (next === block.raw) {
    return;
  }
  const lines = splitLines(text);
  lines.splice(block.line - 1, block.end - block.line + 1, next);
  const isWindows = page.text.includes("\r\n");
  await call("write", { path: page.path, base: page.rev, text: isWindows ? lines.join("").replace(/\n/g, "\r\n") : lines.join("") });
  forgetPage(path);
}
