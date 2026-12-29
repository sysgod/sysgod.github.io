// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// An old version beside another text: which blocks were added, taken away or changed, and how one block, one row, one column or one view of
// it comes back. Shared by the service and the page (admin.mjs copies it there).
import { changedRanges } from "./lines.js";
import { parseBlocks } from "./markdown.js";
import { addColumn, addRow, changeColumn, parseTable, setExtra, setRow, setView, writeColumn, writeView } from "./table.js";

const ALIKE = 0.34;
const COMPUTED = ["formula", "rollup", "button"];
const plain = text => text.replace(/\r\n/g, "\n");
const isBlank = block => block.kind === "blank";
const wordsOf = text => text.match(/[\p{L}\p{N}_]+|[^\p{L}\p{N}_\s]/gu) || [];

// How much of the words two texts share, 0..1.
function likeness(first, second) {
  const [some, others] = [first, second].map(text => new Set(wordsOf(text)));
  const common = [...some].filter(word => others.has(word)).length;
  return some.size + others.size ? common * 2 / (some.size + others.size) : 1;
}

export const blocksOf = text => parseBlocks(plain(text)).filter(block => !isBlank(block));
const nameOf = block => (/^\s*(`{3,}|~{3,})/.test(block.raw) ? block.raw.trim().split("\n")[0] : block.name || "");
const isAlike = (old, now) => old.kind === now.kind && (likeness(old.raw, now.raw) >= ALIKE
  || (nameOf(old) && nameOf(old) === nameOf(now)));

// [{ kind: "same" | "new" | "old" | "changed", block, oldBlock }] in the order of the page.
export function compareBlocks(oldText, newText) {
  const [old, now] = [blocksOf(oldText), blocksOf(newText)];
  const result = [];
  let [oldAt, newAt] = [0, 0];
  const pushSame = until => {
    while (oldAt < until) {
      result.push({ kind: "same", block: now[newAt++], oldBlock: old[oldAt++] });
    }
  };
  for (const range of changedRanges(old.map(block => block.raw.trimEnd()), now.map(block => block.raw.trimEnd()))) {
    pushSame(range.from);
    const waiting = now.slice(range.start, range.end);
    for (const oldBlock of old.slice(range.from, range.to)) {
      const pair = waiting.findIndex(block => isAlike(oldBlock, block));
      if (pair < 0) {
        result.push({ kind: "old", oldBlock });
      } else {
        result.push(...waiting.splice(0, pair).map(block => ({ kind: "new", block })), { kind: "changed", oldBlock, block: waiting.shift() });
      }
    }
    result.push(...waiting.map(block => ({ kind: "new", block })));
    [oldAt, newAt] = [range.to, range.end];
  }
  pushSame(old.length);
  return result;
}

// Lines from..to of a block: a container goes with everything in it.
function linesOfBlock(text, line) {
  const block = parseBlocks(plain(text)).find(entry => entry.line <= line && line < entry.end + 1 && !isBlank(entry) && entry.kind !== "close");
  if (!block) {
    throw new Error(`На строке ${line} той версии нет блока`);
  }
  return { block, from: block.line, to: block.closing ? block.closing.end : block.end };
}

const cut = (text, from, to) => plain(text).split("\n").slice(from - 1, to).join("\n").replace(/\n+$/, "");

// Puts the block that stands on this line of the old text into the text of today: in place of what has become of it, else where it stood.
export function takeBlock(oldText, line, nowText) {
  const { block, from, to } = linesOfBlock(oldText, line);
  const piece = cut(oldText, from, to);
  const pairs = compareBlocks(oldText, nowText);
  const at = pairs.findIndex(pair => pair.oldBlock?.line === block.line);
  const lines = plain(nowText).split("\n");
  const pair = pairs[at];
  if (pair.block) {
    const place = linesOfBlock(nowText, pair.block.line);
    if (cut(nowText, place.from, place.to) === piece) {
      return { text: plain(nowText), isSame: true };
    }
    lines.splice(place.from - 1, place.to - place.from + 1, ...piece.split("\n"));
    return { text: lines.join("\n"), isSame: false };
  }
  const before = pairs.slice(0, at).reverse().find(entry => entry.block);
  const after = before ? linesOfBlock(nowText, before.block.line).to : 0;
  const isList = before?.block.kind === "item" && block.kind === "item";
  while (after && lines.length < after) {
    lines.push("");
  }
  lines.splice(after, 0, ...(after && !isList ? [""] : []), ...piece.split("\n"), ...(after && lines[after] === undefined ? [""] : []),
    ...(!isList && lines[after]?.trim() ? [""] : []));
  return { text: lines.join("\n"), isSame: false };
}

// ---------------- tables ----------------
const keysOf = table => {
  const seen = new Map();
  return table.rows.map(row => {
    const name = (row.cells[0] || "").trim();
    seen.set(name, (seen.get(name) || 0) + 1);
    return `${name}\u0000${seen.get(name)}`;
  });
};
const lineOfColumn = column => writeColumn({ ...column, name: column.name });
const valuesOf = (table, row) => Object.fromEntries(table.columns.map((column, index) => [column, row.cells[index]])
  .filter(([column]) => !COMPUTED.includes(column.type)).map(([column, value]) => [column.name, value]));

// What the old table had and the one of today has not, or has otherwise: [{ kind: "row" | "column" | "view" | "extra", name, change }]
export function compareTables(oldRaw, nowRaw) {
  const [old, now] = [oldRaw, nowRaw].map(raw => parseTable(plain(raw)));
  const parts = [];
  for (const column of old.columns) {
    const same = now.columns.find(entry => entry.name === column.name && !entry.isDeleted);
    if (!column.isDeleted && (!same || lineOfColumn(same) !== lineOfColumn(column))) {
      parts.push({ kind: "column", name: column.name, change: same ? "changed" : "removed" });
    }
  }
  for (const view of old.views) {
    const same = now.views.find(entry => entry.name === view.name);
    if (!same || writeView(same) !== writeView(view)) {
      parts.push({ kind: "view", name: view.name, change: same ? "changed" : "removed" });
    }
  }
  for (const extra of old.extras.filter(entry => entry.kind !== "about")) {
    const same = now.extras.find(entry => entry.kind === extra.kind && entry.name === extra.name);
    if (!same || same.text !== extra.text) {
      parts.push({ kind: "extra", type: extra.kind, name: extra.name || extra.kind, change: same ? "changed" : "removed" });
    }
  }
  const [oldKeys, nowKeys] = [old, now].map(keysOf);
  old.rows.forEach((row, index) => {
    const place = nowKeys.indexOf(oldKeys[index]);
    const values = valuesOf(old, row);
    const today = place < 0 ? null : valuesOf(now, now.rows[place]);
    const differs = today && Object.keys(values).filter(name => Object.hasOwn(today, name) && today[name] !== values[name]);
    if (!today || differs.length) {
      parts.push({ kind: "row", name: (row.cells[0] || "").trim() || `строка ${row.row}`, row: row.row, change: today ? "changed" : "removed",
        ...(today ? { cells: differs.map(name => ({ name, old: values[name], now: today[name] })) } : {}) });
    }
  });
  return parts;
}

// The same table of another version: by its name, else the only one in its place.
export function findTable(text, name) {
  const blocks = blocksOf(text).filter(block => block.kind === "database" || /^\s*[`~]{3,}\s*(table|linked)\b/i.test(block.raw));
  return blocks.find(block => parseTable(block.raw).name === name) || (name ? null : blocks[0]) || null;
}

export function takeTablePart(oldRaw, nowRaw, { kind, name, row: number }) {
  const [old, now] = [oldRaw, nowRaw].map(raw => parseTable(plain(raw)));
  const current = plain(nowRaw);
  if (kind === "column") {
    const column = old.columns.find(entry => entry.name === name);
    if (!column) {
      throw new Error(`В той версии нет колонки «${name}»`);
    }
    const { at: _place, about: _about, isDeleted: _isDeleted, ...fields } = column;
    const known = now.columns.find(entry => entry.name === name);
    if (known?.isDeleted) {
      return setExtra(current, "about", name, null);   // it lies in the trash of the table with its values
    }
    if (known) {
      return changeColumn(current, name, fields);
    }
    const neighbour = old.columns.slice(old.columns.indexOf(column) + 1).find(entry => now.columns.some(own => own.name === entry.name));
    let raw = addColumn(current, fields, neighbour?.name);
    if (!COMPUTED.includes(column.type)) {
      const [oldKeys, nowKeys] = [old, now].map(keysOf);
      const at = old.columns.indexOf(column);
      old.rows.forEach((row, index) => {
        const place = nowKeys.indexOf(oldKeys[index]);
        if (place >= 0 && row.cells[at]) {
          raw = setRow(raw, place + 1, { [name]: row.cells[at] });
        }
      });
    }
    return raw;
  }
  if (kind === "view") {
    const view = old.views.find(entry => entry.name === name);
    if (!view) {
      throw new Error(`В той версии нет вида «${name}»`);
    }
    return setView(current, name, view);
  }
  if (kind === "extra") {
    const extra = old.extras.find(entry => (entry.name || entry.kind) === name);
    if (!extra) {
      throw new Error(`В той версии нет настройки «${name}»`);
    }
    return setExtra(current, extra.kind, extra.name, extra);
  }
  const row = number ? old.rows[number - 1] : old.rows.find(entry => (entry.cells[0] || "").trim() === name);
  if (!row) {
    throw new Error(`В той версии нет строки «${name || number}»`);
  }
  const values = Object.fromEntries(Object.entries(valuesOf(old, row)).filter(([column]) => now.columns.some(entry => entry.name === column)));
  const place = keysOf(now).indexOf(keysOf(old)[old.rows.indexOf(row)]);
  return place >= 0 ? setRow(current, place + 1, values) : addRow(current, values);
}

// ---------------- who wrote what ----------------
// versions: the newest first, [{ rev, text, author, created, writers }]; writers: { name: [lines] } typed by others and saved by the author.
// Returns [{ from, to, author, savedBy, rev, created, isOlder }] for the lines of the newest one.
export function readAuthors(versions) {
  const lines = plain(versions[0].text).split("\n");
  const found = lines.map(() => null);
  let places = lines.map((_, index) => index);   // where a line of the newest text stands in the version that is looked at, or -1
  versions.forEach((version, index) => {
    const older = versions[index + 1];
    const current = plain(version.text).split("\n");
    const typed = new Map(Object.entries(version.writers || {}).flatMap(([name, numbers]) => numbers.map(number => [number - 1, name])));
    const stand = line => ({ author: typed.get(line) || version.author, savedBy: typed.has(line) ? version.author : "", rev: version.rev,
      created: version.created });
    if (!older) {
      places.forEach((place, line) => {
        found[line] ||= place >= 0 ? { ...stand(place), isOlder: version.rev > 1 } : null;
      });
      return;
    }
    const kept = new Map();
    let [oldAt, newAt] = [0, 0];
    const before = plain(older.text).split("\n");
    for (const range of [...changedRanges(before, current), { from: before.length, to: before.length, start: current.length, end: current.length }]) {
      while (oldAt < range.from) {
        kept.set(newAt++, oldAt++);
      }
      [oldAt, newAt] = [range.to, range.end];
    }
    places = places.map((place, line) => {
      if (place < 0) {
        return -1;
      }
      if (kept.has(place)) {
        return kept.get(place);
      }
      found[line] = stand(place);
      return -1;
    });
  });
  const pieces = [];
  found.forEach((entry, line) => {
    const last = pieces[pieces.length - 1];
    if (last && last.rev === entry?.rev && last.author === entry?.author) {
      last.to = line + 1;
    } else if (entry) {
      pieces.push({ from: line + 1, to: line + 1, ...entry });
    }
  });
  return pieces;
}
