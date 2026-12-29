// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A page as a plain row of parts for paper: headings, paragraphs, list lines, tables, pictures (spec WK-07). Word and PDF are drawn from
// it.
// Shared with the page.
import { bare, inlineTokens, nestBlocks, outlineOf, parseBlocks, readAttributes, splitLines, toggleTitle,
  widgetBody } from "./markdown.js";
import { readPlain, spansOf } from "./plaintable.js";
import { parseTable } from "./table.js";
import { createReader, plainValue, rowTitle } from "./tabledata.js";

const SIGNS = { note: "Заметка", tip: "Совет", important: "Важно", warning: "Внимание", caution: "Осторожно" };
export const COLOURS = { gray: "787774", brown: "9F6B53", orange: "C4611A", yellow: "A87B1A", green: "3B7A57", blue: "2B6CB0",
  purple: "7E57B8", pink: "B8417F", red: "C43D3D" };

// [{ text, strong, em, strike, underline, code, colour, link, image, alt }]
function runsOf(tokens, marks, options) {
  return tokens.flatMap(token => {
    const inner = more => runsOf(token.children, { ...marks, ...more }, options);
    switch (token.kind) {
      case "code":
      case "math": return [{ ...marks, text: token.text, code: true }];
      case "strong": return inner({ strong: true });
      case "em": return inner({ em: true });
      case "strike": return inner({ strike: true });
      case "underline": return inner({ underline: true });
      case "colour": return inner(token.color.endsWith("_bg") ? {} : { colour: COLOURS[token.color] });
      case "link": {
        const link = options.link(token.target);
        return inner(link ? { link } : {});
      }
      case "image": return [{ image: token.target, alt: token.alt || "" }];
      case "wiki": {
        const link = options.link(token.name);
        return [{ ...marks, text: token.label, ...(link ? { link } : {}) }];
      }
      case "date": return [{ ...marks, text: token.date }];
      case "break": return [{ ...marks, text: "\n" }];
      default: return [{ ...marks, text: token.text ?? token.code ?? "" }];
    }
  });
}
const wordsOf = (text, options, marks = {}) => runsOf(inlineTokens(text), marks, options);
const linesOf = (text, options, marks = {}) => splitLines(text).flatMap((line, index, all) => {
  const isBreak = /( {2}|\\)\r?\n?$/.test(line);
  return [...wordsOf(bare(line).trim().replace(/\\$/, ""), options, marks),
    ...(index < all.length - 1 ? [{ text: isBreak ? "\n" : " " }] : [])];
});

// Pictures stand between the words as parts of their own.
function withPictures(runs, make) {
  const parts = [];
  let words = [];
  const flush = () => {
    if (words.some(run => run.text.trim())) {
      parts.push(make(words));
    }
    words = [];
  };
  for (const run of runs) {
    if (run.image) {
      flush();
      parts.push({ kind: "image", target: run.image, alt: run.alt });
    } else {
      words.push(run);
    }
  }
  flush();
  return parts;
}

function databaseParts(raw, options) {
  const table = parseTable(raw);
  const read = createReader(table, { now: options.now || 0 });
  const columns = table.columns.filter(column => !column.isDeleted);
  const cellOf = (row, column) => {
    const index = table.columns.indexOf(column);
    if (index && !["text", "link", "person"].includes(column.type)) {
      const value = plainValue(read(row, column));
      return [{ text: typeof value === "boolean" ? (value ? "да" : "") : [value ?? ""].flat().join(", ") }];
    }
    const runs = wordsOf(row.cells[index] || "", options).filter(run => !run.image);
    return runs.length || index ? runs : [{ text: rowTitle(row) }];
  };
  return [...(table.name ? [{ kind: "heading", level: 4, runs: [{ text: table.name }] }] : []),
    { kind: "table", hasHead: true,
      rows: [columns.map(column => [{ text: column.name, strong: true }]),
      ...table.rows.map(row => columns.map(column => cellOf(row, column)))] }];
}

function plainTableParts(raw, options) {
  const table = readPlain(raw);
  const spans = spansOf(table);
  const { head = "" } = table.settings;
  return [{ kind: "table", hasHead: ["", "both"].includes(head), align: table.align,
    rows: table.rows.map((cells, row) => cells.map((cell, column) => {
    // A joined cell keeps its words in its first place, the rest stays empty.
    const isHead = (row === 0 && ["", "both"].includes(head)) || (column === 0 && ["column", "both"].includes(head));
    return spans.get(`${row}:${column}`) ? wordsOf(cell.replace(/<br>/g, "\n").replace(/\\\|/g, "|").replace(/&nbsp;/g, " "), options,
      isHead ? { strong: true } : {})
      .filter(run => !run.image) : [];
  })) }];
}

function widgetParts(block, options) {
  const { lines, plain, pairs } = widgetBody(block.raw);
  if (block.name === "toc") {
    return [{ kind: "contents", entries: options.outline }];
  }
  if (["mermaid", "math"].includes(block.name)) {
    return [{ kind: "code", text: lines.join("\n") }];
  }
  if (["breadcrumb", "subpages", "button", "custom"].includes(block.name)) {
    return [];
  }
  return plain.flatMap(line => (/^https?:\/\/\S+$/.test(line) ? [{ kind: "text", runs: [{ text: pairs.title || line, link: line }] }]
    : withPictures(wordsOf(line, options), runs => ({ kind: "text", runs }))));
}

function partsOf(blocks, options, depth = 0) {
  const parts = [];
  const add = (...found) => parts.push(...found);
  for (const block of blocks) {
    switch (block.kind) {
      case "heading": {
        const entry = options.outline.find(line => line.line === block.line);
        add(...withPictures(wordsOf(readAttributes(block.text).text, options),
          runs => ({ kind: "heading", level: block.level, runs, anchor: entry?.anchor || "" })));
        break;
      }
      case "item": {
        const marker = block.checked === null ? (/\d/.test(block.marker) ? block.marker : "•") : block.checked ? "☑" : "☐";
        add(...withPictures(linesOf(block.raw.slice(block.prefix.length).trimEnd(), options),
          runs => ({ kind: "item", level: Math.min(8, Math.floor(block.indent / 2)), marker, runs })));
        break;
      }
      case "quote":
      case "callout": {
        const text = splitLines(block.raw).map(line => line.replace(/^ {0,3}>[ \t]?/, "")).slice(block.kind === "callout" ? 1 : 0).join("");
        const title = block.kind === "callout" ? block.raw.match(/\[!([A-Za-z]+)\][ \t]*([^\n\r]*)/) : null;
        add({ kind: "box", look: block.kind,
          parts: [...(title ? [{ kind: "text", runs: [{ text: title[2] || SIGNS[title[1].toLowerCase()] || title[1], strong: true }] }]
          : []),
          ...text.split(/\n[ \t]*\n/).filter(part => part.trim())
            .flatMap(part => withPictures(linesOf(part, options), runs => ({ kind: "text", runs })))] });
        break;
      }
      case "code": {
        const lines = splitLines(block.raw).map(bare);
        add({ kind: "code", text: (block.indented ? lines.map(line => line.replace(/^( {4}|\t)/, ""))
          : lines.slice(1, block.closed ? -1 : undefined)).join("\n") });
        break;
      }
      case "table": add(...plainTableParts(block.raw, options)); break;
      case "database": add(...databaseParts(block.raw, options)); break;
      case "divider": add({ kind: "divider" }); break;
      case "widget": add(...widgetParts(block, options)); break;
      case "linked": add({ kind: "text", runs: wordsOf(block.target, options) }); break;
      case "open": {
        const inner = depth < 20 ? partsOf(block.children, options, depth + 1) : [];
        if (block.name === "toggle") {
          const { level, text } = toggleTitle(block);
          const runs = wordsOf(readAttributes(text).text, options, { strong: true }).filter(run => !run.image);
          add(level ? { kind: "heading", level, runs, anchor: options.outline.find(line => line.line === block.line)?.anchor || "" }
            : { kind: "text", runs });
          add(...inner);
        } else {
          add(...(block.name === "callout" ? [{ kind: "box", look: "callout", parts: inner }] : inner));
        }
        break;
      }
      case "frontmatter":
      case "comment":
      case "blank": break;
      default: add(...withPictures(linesOf(readAttributes(block.raw.trimEnd()).text, options),
        runs => ({ kind: "text", runs, level: Math.min(8, Math.floor((block.indent || 0) / 2)) })));
    }
  }
  return parts;
}

// options: { link(target) -> address or "", now }
export function flowOf(text, path, options = {}) {
  const blocks = parseBlocks(text);
  return partsOf(nestBlocks(blocks), { link: () => "", ...options, outline: outlineOf(text, blocks) });
}
