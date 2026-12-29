// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A page as one HTML file, for the export. Every piece of text goes through escape(), addresses only http, https, mailto and relative.
// Shared with the page.
import { bare, inlineTokens, nestBlocks, outlineOf, parseBlocks, readAttributes, splitLines, titleOf, toggleTitle,
  widgetBody } from "./markdown.js";
import { readPlain, spansOf } from "./plaintable.js";
import { parseTable } from "./table.js";
import { createReader, plainValue, rowTitle } from "./tabledata.js";

const SIGNS = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" };
const escape = text => String(text ?? "").replace(/[&<>"]/g, sign => SIGNS[sign]);
const isSafe = address => /^(https?:|mailto:)/i.test(address) || !/^[a-z][a-z\d+.-]*:/i.test(address.trim());

const STYLE = `body{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#222}
table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #ccc;padding:6px 8px;text-align:left;vertical-align:top}
pre{background:#f4f4f2;padding:12px;overflow:auto;border-radius:6px}code{background:#f4f4f2;padding:1px 4px;border-radius:3px}
blockquote{border-left:3px solid #999;margin:12px 0;padding-left:14px}.callout{background:#f4f4f2;border-radius:6px;padding:10px 14px;margin:12px 0}
.columns{display:flex;gap:24px}.columns>div{flex:1}img{max-width:100%}@media print{body{margin:0}}`;

function inlineHtml(tokens, options) {
  return tokens.map(token => {
    const inner = token.children ? inlineHtml(token.children, options) : "";
    switch (token.kind) {
      case "code": return `<code>${escape(token.text)}</code>`;
      case "math": return `<code>${escape(token.text)}</code>`;
      case "strong": return `<strong>${inner}</strong>`;
      case "em": return `<em>${inner}</em>`;
      case "strike": return `<s>${inner}</s>`;
      case "underline": return `<u>${inner}</u>`;
      case "colour": return `<span style="${token.color.endsWith("_bg") ? "background-" : ""}color:${token.color.replace("_bg", "")}">${inner}</span>`;
      case "link": {
        const address = options.link?.(token.target) ?? token.target;
        return isSafe(address) ? `<a href="${escape(address)}">${inner}</a>` : inner;
      }
      case "image": {
        const address = options.image?.(token.target) ?? token.target;
        return /^data:image\//.test(address) || isSafe(address) ? `<img src="${escape(address)}" alt="${escape(token.alt)}">`
          : escape(token.alt);
      }
      case "wiki": {
        const address = options.link?.(token.name);
        return address ? `<a href="${escape(address)}">${escape(token.label)}</a>` : escape(token.label);
      }
      case "date": return `<time>${escape(token.date)}</time>`;
      case "break": return "<br>";
      default: return escape(token.text ?? token.code ?? "");
    }
  }).join("");
}

const wordsHtml = (text, options) => inlineHtml(inlineTokens(text), options);
const linesHtml = (text, options) => splitLines(text).map(line => wordsHtml(bare(line).trim().replace(/\\$/, ""), options)
  + (/( {2}|\\)\r?\n?$/.test(line) ? "<br>" : "")).join("\n");

// A plain table keeps its joined cells, colours, widths and headings.
function plainTableHtml(raw, options) {
  const table = readPlain(raw);
  const spans = spansOf(table);
  const { head = "", widths } = table.settings;
  const cellHtml = (text, row, column) => {
    const span = spans.get(`${row}:${column}`);
    if (!span) {
      return "";
    }
    const name = (row === 0 && ["", "both"].includes(head)) || (column === 0 && ["column", "both"].includes(head)) ? "th" : "td";
    const align = table.align[column] ? ` style="text-align:${table.align[column]}"` : "";
    return `<${name}${span.rows > 1 ? ` rowspan="${span.rows}"` : ""}${span.columns > 1 ? ` colspan="${span.columns}"` : ""}${align}>${wordsHtml(
      text.replace(/<br>/g, "\n").replace(/\\\|/g, "|").replace(/&nbsp;/g, " "), options)}</${name}>`;
  };
  const columns = widths ? `<colgroup>${String(widths).split(",").map(width => `<col width="${Number(width) || 0}">`).join("")}</colgroup>` : "";
  return `<table>${columns}<tbody>${table.rows.map((cells, row) => `<tr>${cells.map((cell, column) => cellHtml(cell, row, column)).join("")}</tr>`)
    .join("\n")}</tbody></table>`;
}

function tableHtml(raw, options) {
  const table = parseTable(raw);
  const read = createReader(table, { now: options.now || 0, related: options.related });
  const cell = (row, column, index) => {
    if (index && !["text", "link", "person"].includes(column.type)) {
      const value = plainValue(read(row, column));
      return escape(typeof value === "boolean" ? (value ? "✓" : "") : [value ?? ""].flat().join(", "));
    }
    return wordsHtml(row.cells[index], options) || escape(rowTitle(row) && index === 0 ? rowTitle(row) : "");
  };
  return `${table.name ? `<h4>${escape(table.name)}</h4>\n` : ""}<table><thead><tr>${table.columns.map(column => `<th>${wordsHtml(column.name, options)}</th>`)
    .join("")}</tr></thead><tbody>${table.rows.map(row => `<tr>${table.columns.map((column, index) => `<td>${cell(row, column, index)}</td>`)
    .join("")}</tr>`).join("\n")}</tbody></table>`;
}

function widgetHtml(block, options) {
  const { lines, plain, pairs } = widgetBody(block.raw);
  if (block.name === "toc") {
    return `<ul>${options.outline.map(entry => `<li style="margin-left:${(entry.level - 1) * 16}px"><a href="#${escape(entry.anchor)}">${escape(entry.text)}</a></li>`)
      .join("")}</ul>`;
  }
  if (["mermaid", "math"].includes(block.name)) {
    return `<pre>${escape(lines.join("\n"))}</pre>`;
  }
  if (["breadcrumb", "subpages", "button"].includes(block.name)) {
    return "";
  }
  return plain.map(line => (/^https?:\/\//.test(line) ? `<p><a href="${escape(line)}">${escape(pairs.title || line)}</a></p>`
    : `<p>${wordsHtml(line, options)}</p>`)).join("\n");
}

function containerHtml(block, options) {
  const inner = blocksHtml(block.children, options);
  if (block.name === "toggle") {
    const { level, text } = toggleTitle(block);
    const title = wordsHtml(readAttributes(text).text, options);
    return `<details open><summary>${level ? `<strong>${title}</strong>` : title}</summary>\n${inner}\n</details>`;
  }
  const name = block.name === "columns" ? " class=\"columns\"" : block.name === "callout" ? " class=\"callout\"" : "";
  return `<div${name}>\n${inner}\n</div>`;
}

function blockHtml(block, options) {
  switch (block.kind) {
    case "heading": {
      const { text } = readAttributes(block.text);
      const anchor = options.outline.find(entry => entry.line === block.line)?.anchor || "";
      return `<h${block.level} id="${escape(anchor)}">${wordsHtml(text, options)}</h${block.level}>`;
    }
    case "quote":
    case "callout": {
      const text = splitLines(block.raw).map(line => line.replace(/^ {0,3}>[ \t]?/, "")).slice(block.kind === "callout" ? 1 : 0).join("");
      const inner = text.split(/\n[ \t]*\n/).map(part => `<p>${linesHtml(part, options)}</p>`).join("");
      return block.kind === "quote" ? `<blockquote>${inner}</blockquote>`
        : `<div class="callout">${escape(block.icon || "")} ${inner}</div>`;
    }
    case "code": {
      const lines = splitLines(block.raw).map(bare);
      const inner = block.indented ? lines.map(line => line.replace(/^( {4}|\t)/, "")) : lines.slice(1, block.closed ? -1 : undefined);
      return `<pre><code>${escape(inner.join("\n"))}</code></pre>`;
    }
    case "table": return plainTableHtml(block.raw, options);
    case "database": return options.table ? options.table(block.raw, words => wordsHtml(words, options)) : tableHtml(block.raw, options);
    case "divider": return "<hr>";
    case "open": return containerHtml(block, options);
    case "widget": return widgetHtml(block, options);
    case "linked": return `<p>${wordsHtml(block.target, options)}</p>`;
    case "frontmatter":
    case "comment":
    case "blank": return "";
    default: return `<p>${linesHtml(readAttributes(block.raw.trimEnd()).text, options)}</p>`;
  }
}

function listHtml(items, options) {
  const base = items[0].indent;
  const isNumbered = /\d/.test(items[0].marker);
  const parts = [];
  for (let index = 0; index < items.length;) {
    const item = items[index];
    let next = index + 1;
    while (next < items.length && items[next].indent > base) {
      next++;
    }
    const words = linesHtml(item.raw.slice(item.prefix.length).trimEnd(), options);
    const box = item.checked === null ? "" : `<input type="checkbox" disabled${item.checked ? " checked" : ""}> `;
    parts.push(`<li>${box}${words}${next > index + 1 ? `\n${listHtml(items.slice(index + 1, next), options)}` : ""}</li>`);
    index = next;
  }
  return isNumbered ? `<ol start="${parseInt(items[0].marker, 10)}">${parts.join("\n")}</ol>` : `<ul>${parts.join("\n")}</ul>`;
}

function blocksHtml(blocks, options) {
  const parts = [];
  for (let index = 0; index < blocks.length;) {
    let end = index;
    const items = [];
    while (end < blocks.length && (blocks[end].kind === "item" || (items.length && blocks[end].kind === "blank"
      && blocks[end + 1]?.kind === "item"))) {
      if (blocks[end].kind === "item") {
        items.push({ ...blocks[end], indent: Math.max(blocks[end].indent, items.length ? items[0].indent : 0) });
      }
      end++;
    }
    parts.push(items.length ? listHtml(items, options) : blockHtml(blocks[index], options));
    index = items.length ? end : index + 1;
  }
  return parts.filter(Boolean).join("\n");
}

// Only the inside of the page, for a site of ours (site_view.mjs). options.table(raw, inline) draws the tables.
export function bodyHtml(text, options = {}) {
  const blocks = parseBlocks(text);
  return blocksHtml(nestBlocks(blocks), { ...options, outline: outlineOf(text, blocks) });
}

// options: { link(target) -> address, image(target) -> address, related, now }
export function pageHtml(text, path, options = {}) {
  const blocks = parseBlocks(text);
  const title = titleOf(text, path, blocks);
  const body = blocksHtml(nestBlocks(blocks), { ...options, outline: outlineOf(text, blocks) });
  return `<!DOCTYPE html>\n<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><style>${STYLE}</style></head><body>\n${body}\n</body></html>\n`;
}

