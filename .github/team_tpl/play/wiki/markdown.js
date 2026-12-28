// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Markdown read as blocks and inline tokens. Shared by the service, the sync program and the page (admin.mjs copies it there), so no
// imports.
// The blocks of a text joined together are the same text: an editor that replaces one block leaves every other byte alone.

const SCAN_LIMIT = 3000;
const MARK_LIMIT = 1200;
const BRACKET_LIMIT = 1000;
const DEPTH_LIMIT = 6;
const FRONT_MATTER_LINES = 200;
const ROOT_AREAS = /^(StudioDocs|Tools|UITemplates|Prototipes|Production)\//i;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])(?:([ \t]+)(\[[ xX]\](?=[ \t]|$)[ \t]*)?|$)/;
const FENCE = /^([ \t]*)(`{3,}|~{3,})([^\n]*)$/;
const CALLOUT = /^ {0,3}>[ \t]?\[!([A-Za-z]+)\][ \t]*$/;
const ITEM_CODE = /(?:P-\d{3,7}(?:\.\d{1,3})?|[BTDI]-\d{1,6})(?![\p{L}\p{N}_-])/uy;
const WEB_ADDRESS = /https?:\/\/[^\s<>"`|]+/y;
const LETTER = /[\p{L}\p{N}_]/u;

export function splitLines(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g) || [];
}

export const bare = line => line.replace(/\r?\n$/, "");
const isBlank = line => !line.trim();

function headingOf(line) {
  const mark = line.match(/^ {0,3}(#{1,6})(?=[ \t]|$)/);
  if (!mark) {
    return null;
  }
  const words = line.slice(mark[0].length).trim();
  return { level: mark[1].length, text: words.replace(/(^|[ \t])#+$/, "").trimEnd() };
}

function isDivider(line) {
  return /^(-{3,}|\*{3,}|_{3,})$/.test(line.replace(/[ \t\r]/g, "")) && !/^( {4}|\t)/.test(line);
}

function isTableRule(line) {
  return line !== undefined && line.includes("-") && /^\|?:?-+:?(\|:?-+:?)*\|?$/.test(line.replace(/\s/g, ""));
}

function isFence(line) {
  const match = line.match(FENCE);
  return match && !(match[2][0] === "`" && match[3].includes("`")) ? match : null;
}

function startsBlock(lines, index) {
  const line = bare(lines[index]);
  const item = line.match(ITEM);
  return isBlank(line) || !!headingOf(line) || !!isFence(line) || /^ {0,3}>/.test(line) || isDivider(line)
    || line.trimStart().startsWith("<!--")
    || (!!item && (!/^\d/.test(item[2]) || /^1[.)]/.test(item[2])))
      || (line.includes("|") && isTableRule(lines[index + 1] && bare(lines[index + 1])));
}

function readFence(lines, start, fence) {
  const closing = new RegExp(`^[ \\t]*\\${fence[2][0]}{${fence[2].length},}[ \\t]*$`);
  let end = start + 1;
  while (end < lines.length && !closing.test(bare(lines[end]))) {
    end++;
  }
  const info = fence[3].trim();
  const table = info.match(/^table(?:[ \t]+(.*))?$/i);
  const shared = { end: Math.min(end + 1, lines.length), indent: fence[1].length, closed: end < lines.length };
  return table ? { kind: "database", name: (table[1] || "").trim(), ...shared }
    : { kind: "code", language: info.split(/\s/)[0], ...shared };
}

function readFrontMatter(lines) {
  if (bare(lines[0]).replace(/^\uFEFF/, "") !== "---") {
    return 0;
  }
  for (let index = 1; index < Math.min(lines.length, FRONT_MATTER_LINES); index++) {
    if (/^(---|\.\.\.)[ \t]*$/.test(bare(lines[index]))) {
      return index > 1 && /^[\w-]+:/.test(lines[1]) ? index + 1 : 0;
    }
  }
  return 0;
}

function readWhile(lines, start, test) {
  let end = start;
  while (end < lines.length && test(bare(lines[end]), end)) {
    end++;
  }
  return end;
}

function readIndentedCode(lines, start) {
  let end = readWhile(lines, start, text => isBlank(text) || /^( {4}|\t)/.test(text));
  while (isBlank(lines[end - 1])) {
    end--;
  }
  return { kind: "code", language: "", indented: true, indent: 0, end };
}

function readItem(lines, start, item) {
  const end = readWhile(lines, start + 1, (text, index) => !startsBlock(lines, index) && !ITEM.test(text));
  const checked = item[4] ? /x/i.test(item[4]) : null;
  return { kind: "item", indent: item[1].replace(/\t/g, "    ").length, marker: item[2], prefix: item[0], checked, end };
}

function readBlock(lines, start, inList) {
  const line = bare(lines[start]);
  const frontMatterEnd = start === 0 ? readFrontMatter(lines) : 0;
  if (frontMatterEnd) {
    return { kind: "frontmatter", end: frontMatterEnd };
  }
  if (isBlank(line)) {
    return { kind: "blank", end: readWhile(lines, start, isBlank) };
  }
  const fence = isFence(line);
  if (fence) {
    return readFence(lines, start, fence);
  }
  const heading = headingOf(start === 0 ? line.replace(/^\uFEFF/, "") : line);
  if (heading) {
    return { kind: "heading", ...heading, end: start + 1 };
  }
  if (line.trimStart().startsWith("<!--")) {
    return { kind: "comment", end: Math.min(readWhile(lines, start, text => !text.includes("-->")) + 1, lines.length) };
  }
  if (isDivider(line)) {
    return { kind: "divider", end: start + 1 };
  }
  if (/^ {0,3}>/.test(line)) {
    const callout = line.match(CALLOUT);
    const end = readWhile(lines, start, text => /^ {0,3}>/.test(text));
    return { kind: callout ? "callout" : "quote", tone: callout ? callout[1].toLowerCase() : "", end };
  }
  if (line.includes("|") && isTableRule(lines[start + 1] && bare(lines[start + 1]))) {
    return { kind: "table", end: readWhile(lines, start, text => !isBlank(text) && text.includes("|")) };
  }
  const item = line.match(ITEM);
  if (item) {
    return readItem(lines, start, item);
  }
  const indent = line.match(/^[ \t]*/)[0].replace(/\t/g, "    ").length;
  if (indent >= 4 && !inList) {
    return readIndentedCode(lines, start);
  }
  return { kind: "paragraph", indent: inList ? indent : 0, end: readWhile(lines, start + 1, (text, index) => !startsBlock(lines, index)) };
}

export function parseBlocks(text) {
  const lines = splitLines(text);
  const blocks = [];
  let inList = false;
  for (let index = 0; index < lines.length;) {
    const block = readBlock(lines, index, inList);
    block.raw = lines.slice(index, block.end).join("");
    block.line = index + 1;
    index = block.end;
    if (block.kind === "item") {
      inList = true;
    } else if (block.kind !== "blank" && !block.indent) {
      inList = false;
    }
    blocks.push(block);
  }
  return blocks;
}

// ---------------- inline text ----------------
function findCodeEnd(text, from, length, missing) {
  if (missing.has(length)) {
    return -1;
  }
  const fence = "`".repeat(length);
  for (let at = text.indexOf(fence, from); at >= 0; at = text.indexOf(fence, at)) {
    let end = at;
    while (text[end] === "`") {
      end++;
    }
    if (end - at === length) {
      return at;
    }
    at = end;
  }
  missing.add(length);
  return -1;
}

function findBracketEnd(text, from) {
  let depth = 0;
  for (let at = from; at < text.length && at < from + BRACKET_LIMIT && depth < DEPTH_LIMIT; at++) {
    const character = text[at];
    if (character === "\\") {
      at++;
    } else if (character === "[") {
      depth++;
    } else if (character === "]" && depth-- === 0) {
      return at;
    }
  }
  return -1;
}

function readTarget(text, from) {
  if (text[from] !== "(") {
    return null;
  }
  let depth = 0;
  for (let at = from; at < text.length && at < from + SCAN_LIMIT; at++) {
    if (text[at] === "(") {
      depth++;
    } else if (text[at] === ")" && --depth === 0) {
      const inner = text.slice(from + 1, at).trim();
      const angled = inner.match(/^<([^>]*)>/);
      return { end: at + 1, target: angled ? angled[1] : inner.replace(/\s+["'(][^"']*["')]$/, "") };
    }
  }
  return null;
}

function findMarkEnd(text, mark, from) {
  const last = Math.min(text.length, from + MARK_LIMIT);
  for (let at = text.indexOf(mark, from); at >= 0 && at < last; at = text.indexOf(mark, at + 1)) {
    const before = text[at - 1];
    const after = text[at + mark.length] || "";
    const isLonger = mark.length === 1 && (after === mark || before === mark);
    if (at > from && !/\s/.test(before) && before !== "\\" && !isLonger && !(mark[0] === "_" && LETTER.test(after))) {
      return at;
    }
  }
  return -1;
}

const MARKS = [["**", "strong"], ["__", "strong"], ["~~", "strike"], ["*", "em"], ["_", "em"]];

function readMark(text, at, depth, inLink) {
  for (const [mark, kind] of MARKS) {
    if (!text.startsWith(mark, at)) {
      continue;
    }
    const start = at + mark.length;
    const isOpening = text[start] && !/\s/.test(text[start]) && !(mark[0] === "_" && at > 0 && LETTER.test(text[at - 1]));
    const end = isOpening ? findMarkEnd(text, mark, start) : -1;
    if (end > 0) {
      return { end: end + mark.length, token: { kind, children: inlineTokens(text.slice(start, end), depth + 1, inLink) } };
    }
    return mark.length === 2 ? { end: start, token: { kind: "text", text: mark } } : null;
  }
  return null;
}

function readBracket(text, at, depth, inLink) {
  if (text.startsWith("[[", at)) {
    const end = text.slice(at + 2, at + BRACKET_LIMIT).indexOf("]]");
    const inner = end > 0 ? text.slice(at + 2, at + 2 + end) : "";
    if (inner && !/[[\]\n]/.test(inner)) {
      const [name, label] = inner.split("|");
      return { end: at + end + 4, token: { kind: "wiki", name: name.trim(), label: (label || name).trim() } };
    }
  }
  const isImage = text[at] === "!";
  const labelStart = at + (isImage ? 2 : 1);
  const labelEnd = findBracketEnd(text, labelStart);
  const target = labelEnd > 0 ? readTarget(text, labelEnd + 1) : null;
  if (!target || (inLink && !isImage)) {
    return null;
  }
  const label = text.slice(labelStart, labelEnd);
  return { end: target.end, token: isImage ? { kind: "image", alt: label, target: target.target }
    : { kind: "link", target: target.target, children: inlineTokens(label, depth + 1, true) } };
}

function addressToken(address) {
  return { kind: "link", target: address, children: [{ kind: "text", text: address }] };
}

function readAddress(text, at) {
  WEB_ADDRESS.lastIndex = at;
  const match = WEB_ADDRESS.exec(text);
  if (!match) {
    return null;
  }
  let address = match[0].replace(/[.,;:!?*_'»]+$/, "");
  while (address.endsWith(")") && !address.includes("(")) {
    address = address.slice(0, -1);
  }
  return { end: at + address.length, token: addressToken(address) };
}

function readItemCode(text, at) {
  if (at > 0 && /[\p{L}\p{N}_-]/u.test(text[at - 1])) {
    return null;
  }
  ITEM_CODE.lastIndex = at;
  const match = ITEM_CODE.exec(text);
  return match ? { end: at + match[0].length, token: { kind: "item", code: match[0] } } : null;
}

function readCode(text, at, missingCode) {
  let start = at;
  while (text[start] === "`") {
    start++;
  }
  const end = findCodeEnd(text, start, start - at, missingCode);
  if (end < 0) {
    return { end: start, token: { kind: "text", text: text.slice(at, start) } };
  }
  const inner = text.slice(start, end);
  const isPadded = inner.startsWith(" ") && inner.endsWith(" ") && inner.trim();
  return { end: end + start - at, token: { kind: "code", text: isPadded ? inner.slice(1, -1) : inner } };
}

function readAngle(text, at) {
  const lineBreak = text.slice(at, at + 8).match(/^<br\s*\/?>/i);
  if (lineBreak) {
    return { end: at + lineBreak[0].length, token: { kind: "break" } };
  }
  const address = text.slice(at, at + BRACKET_LIMIT).match(/^<(https?:\/\/[^\s<>]+)>/);
  return address ? { end: at + address[0].length, token: addressToken(address[1]) } : null;
}

function readToken(text, at, depth, inLink, missingCode) {
  const character = text[at];
  if (character === "\\") {
    return /[!-/:-@[-`{-~]/.test(text[at + 1] || "") ? { end: at + 2, token: { kind: "text", text: text[at + 1] } } : null;
  }
  if (character === "`") {
    return readCode(text, at, missingCode);
  }
  if (character === "[" || character === "!") {
    return character === "[" || text[at + 1] === "[" ? readBracket(text, at, depth, inLink) : null;
  }
  if (character === "<") {
    return readAngle(text, at);
  }
  if (character === "h") {
    return inLink ? null : readAddress(text, at);
  }
  if ("BTDIP".includes(character)) {
    return inLink ? null : readItemCode(text, at);
  }
  return depth < DEPTH_LIMIT ? readMark(text, at, depth, inLink) : null;
}

export function inlineTokens(text, depth = 0, inLink = false) {
  const tokens = [];
  const missingCode = new Set();
  let plain = "";
  for (let at = 0; at < text.length;) {
    const found = /[\\`[!<hBTDIP*_~]/.test(text[at]) ? readToken(text, at, depth, inLink, missingCode) : null;
    if (!found) {
      plain += text[at++];
      continue;
    }
    at = found.end;
    if (found.token.kind === "text") {
      plain += found.token.text;
      continue;
    }
    if (plain) {
      tokens.push({ kind: "text", text: plain });
      plain = "";
    }
    tokens.push(found.token);
  }
  if (plain) {
    tokens.push({ kind: "text", text: plain });
  }
  return tokens;
}

export function plainText(tokens) {
  return tokens.map(token => {
    if (token.children) {
      return plainText(token.children);
    }
    return token.text ?? token.label ?? token.code ?? token.alt ?? " ";
  }).join("");
}

// ---------------- the document ----------------
export function anchorOf(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s+/g, "-");
}

export function outlineOf(text, blocks = parseBlocks(text)) {
  const used = new Map();
  return blocks.filter(block => block.kind === "heading").map(block => {
    const heading = plainText(inlineTokens(block.text)).trim();
    const anchor = anchorOf(heading) || "раздел";
    const count = used.get(anchor) || 0;
    used.set(anchor, count + 1);
    return { level: block.level, text: heading, anchor: count ? `${anchor}-${count}` : anchor, line: block.line };
  });
}

export function sectionsOf(text, blocks = parseBlocks(text)) {
  const lines = splitLines(text);
  const outline = outlineOf(text, blocks);
  const starts = outline.map(entry => ({ heading: entry.text, anchor: entry.anchor, level: entry.level, from: entry.line }));
  if (lines.length && (!starts.length || starts[0].from > 1)) {
    starts.unshift({ heading: "", anchor: "", level: 0, from: 1 });
  }
  return starts.map((section, index) => {
    const to = index + 1 < starts.length ? starts[index + 1].from - 1 : lines.length;
    return { ...section, to, text: lines.slice(section.from - 1, to).join("") };
  });
}

// The heading with everything under it: down to the next heading of the same or a higher level.
export function findHeading(text, wanted) {
  const outline = outlineOf(text);
  const key = anchorOf(String(wanted).replace(/^#+\s*/, ""));
  const tests = [entry => entry.anchor === key, entry => anchorOf(entry.text) === key, entry => entry.anchor.startsWith(key),
    entry => entry.anchor.includes(key)];
  const index = tests.map(test => (key ? outline.findIndex(test) : -1)).find(position => position >= 0);
  if (index === undefined) {
    return null;
  }
  const next = outline.slice(index + 1).find(entry => entry.level <= outline[index].level);
  return { ...outline[index], from: outline[index].line, to: next ? next.line - 1 : splitLines(text).length };
}

export function titleOf(text, path, blocks = parseBlocks(text)) {
  const heading = blocks.find(block => block.kind === "heading" && block.level === 1 && block.text);
  if (heading) {
    return plainText(inlineTokens(heading.text)).trim();
  }
  const front = blocks[0] && blocks[0].kind === "frontmatter" ? blocks[0].raw.match(/^(?:title|name):[ \t]*(.+?)[ \t]*\r?$/m) : null;
  return front ? front[1].replace(/^(["'])(.*)\1$/, "$2") : path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
}

// Where a link of the page leads inside the studio: { path, anchor } or null for a web address and other schemes.
export function resolveTarget(target, fromPath) {
  const [address, anchor = ""] = String(target).trim().replace(/\\/g, "/").split("#");
  if (/^[a-z][a-z0-9+.-]*:/i.test(address) || address.startsWith("//")) {
    return null;
  }
  let path = address.split("?")[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // a lone % is part of the name
  }
  if (!path) {
    return { path: fromPath, anchor };
  }
  const isFromRoot = path.startsWith("/") || ROOT_AREAS.test(path);
  const parts = isFromRoot ? [] : fromPath.split("/").slice(0, -1);
  for (const part of path.split("/")) {
    if (part === "..") {
      parts.pop();
    } else if (part && part !== ".") {
      parts.push(part);
    }
  }
  return { path: parts.join("/"), anchor };
}

// Studio documents name each other in code marks: `StudioDocs\Rules\README.md`. That is a link too.
export function pathInCode(text) {
  return /^[\p{L}\p{N}_. \\/()-]{1,250}\.md(?:#[^\s]*|:L?\d+(?:-L?\d+)?)?$/u.test(text) ? text.replace(/:L?\d+(?:-L?\d+)?$/, "") : "";
}

const LINK_KINDS = new Set(["paragraph", "heading", "item", "quote", "callout", "table", "database"]);

export function walkTokens(tokens, visit) {
  for (const token of tokens) {
    visit(token);
    if (token.children) {
      walkTokens(token.children, visit);
    }
  }
}

function eachToken(blocks, visit) {
  for (const block of blocks.filter(entry => LINK_KINDS.has(entry.kind))) {
    splitLines(block.raw).forEach((line, index) => walkTokens(inlineTokens(bare(line)), token => visit(token, block.line + index)));
  }
}

function wikiTarget(name, path) {
  if (/\.md(#|$)/i.test(name)) {
    const resolved = resolveTarget(name, path);
    return resolved ? resolved.path.toLowerCase() : "";
  }
  return `name:${name.split("#")[0].trim().toLowerCase()}`;
}

// target: a lower-case path, "name:<page name>" for [[page]], "item:B-12" for a tracker record.
export function linksOf(text, path, blocks = parseBlocks(text)) {
  const links = new Map();
  const add = (target, line, label) => {
    if (target && !links.has(target)) {
      links.set(target, { target, line, label: label.slice(0, 200) });
    }
  };
  eachToken(blocks, (token, line) => {
    if (token.kind === "item") {
      add(`item:${token.code}`, line, token.code);
    } else if (token.kind === "wiki") {
      add(wikiTarget(token.name, path), line, token.label);
    } else if (token.kind === "link" || (token.kind === "code" && pathInCode(token.text))) {
      const resolved = resolveTarget(token.kind === "link" ? token.target : pathInCode(token.text), path);
      const isPage = resolved && resolved.path !== path && /\.md$/i.test(resolved.path);
      add(isPage ? resolved.path.toLowerCase() : "", line, token.kind === "link" ? plainText(token.children) : token.text);
    }
  });
  return [...links.values()];
}

export function imagesOf(text, path, blocks = parseBlocks(text)) {
  const images = new Set();
  eachToken(blocks, token => {
    const resolved = token.kind === "image" ? resolveTarget(token.target, path) : null;
    if (resolved && /\.(png|jpe?g|webp|gif|bmp)$/i.test(resolved.path)) {
      images.add(resolved.path);
    }
  });
  return [...images];
}

export function setTick(text, line, checked) {
  const lines = splitLines(text);
  const match = lines[line - 1] && lines[line - 1].match(/^([ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+)\[[ xX]\]/);
  if (!match) {
    return null;
  }
  lines[line - 1] = `${match[1]}[${checked ? "x" : " "}]${lines[line - 1].slice(match[0].length)}`;
  return lines.join("");
}
