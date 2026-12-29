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
const CALLOUT = /^ {0,3}>[ \t]?\[!([A-Za-z]+)\][ \t]*([^\n]*)$/;
// Containers: "::: toggle Заголовок" ... ":::". They stand alone on a line and hold other blocks (spec WK-02 «Запись блоков»).
const CONTAINERS = ["toggle", "columns", "column", "synced", "callout", "tabs", "tab"];
const OPENING = new RegExp(`^:{3,}[ \\t]*(${CONTAINERS.join("|")})(?=[ \\t]|$)[ \\t]*(.*)$`);
const CLOSING = /^:{3,}[ \t]*$/;
// Fenced blocks that are shown as something else than code. Any other word after ``` stays code.
export const WIDGETS = ["mermaid", "math", "toc", "breadcrumb", "subpages", "embed", "bookmark", "video", "audio", "file", "gallery",
  "button", "item", "board", "synced", "custom", "meeting", "ask", "record"];
export const COLOURS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
const COLOUR_NAME = `(?:${COLOURS.join("|")})(?:_bg)?`;
// Settings of one block in a comment at the end of its line: <!-- color=red_bg align=center width=50 caption -->
// marks: numbers of a list as letters or Roman; crop: left,top,width,height in percent; link: where a picture leads;
// head and widths: a plain table, they stand in a line of their own under it.
const NUMBER_LIST = "\\d{1,4}(?:\\.\\d{1,2})?(?:,\\d{1,4}(?:\\.\\d{1,2})?)*";
const SETTING = [`color=${COLOUR_NAME}`, "width=\\d{1,4}", "height=\\d{1,4}", "align=(?:left|center|right)", "caption", "wrap", "large", "locked", "full",
  "marks=(?:letters|roman)", `crop=${NUMBER_LIST}`, "shape=(?:round|circle)", "link=[^\\s<>]{1,900}", "icon=(?:none|[^\\s<>]{1,300})",
  "head=(?:none|column|both)", `widths=${NUMBER_LIST}`, "view=(?:code|both)"].join("|");
const ATTRIBUTES = new RegExp(`[ \\t]*<!--[ \\t]*((?:(?:${SETTING})(?=[ \\t]|-->)[ \\t]*)+)-->[ \\t]*$`);
const INFO_SETTINGS = new RegExp(`^(\\S+)((?:[ \\t]+(?:${SETTING}))+)$`);
const ITEM_CODE = /(?:P-\d{3,7}(?:\.\d{1,3})?|[BTDI]-\d{1,6})(?![\p{L}\p{N}_-])/uy;
const WEB_ADDRESS = /https?:\/\/[^\s<>"`|]+/y;
const LETTER = /[\p{L}\p{N}_]/u;

export function splitLines(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g) || [];
}

export const bare = line => line.replace(/\r?\n$/, "");
const isBlank = line => !line.trim();

// { text without the comment, attributes: { color, width, align, caption, wrap } }
export function readAttributes(line) {
  const match = line.includes("<!--") ? line.match(ATTRIBUTES) : null;
  if (!match) {
    return { text: line, attributes: {} };
  }
  return { text: line.slice(0, match.index), attributes: settingsOf(match[1]) };
}

function settingsOf(words) {
  return Object.fromEntries(words.trim().split(/[ \t]+/).map(part => {
    const at = part.indexOf("=");
    return at > 0 ? [part.slice(0, at), part.slice(at + 1)] : [part, true];
  }));
}

// The settings of a widget stand behind its word: "```embed width=60 height=400". { name, attributes }
export function readInfo(info) {
  const match = info.match(INFO_SETTINGS);
  return match ? { name: match[1], attributes: settingsOf(match[2]) } : { name: info, attributes: {} };
}
export const isSettingsLine = line => line !== undefined && !line.includes("|") && ATTRIBUTES.test(line) && !readAttributes(line).text.trim();

export function writeAttributes(attributes) {
  const parts = Object.entries(attributes).filter(([, value]) => value)
    .map(([name, value]) => (value === true ? name : `${name}=${value}`));
  return parts.length ? ` <!-- ${parts.join(" ")} -->` : "";
}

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
    || line.trimStart().startsWith("<!--") || OPENING.test(line) || CLOSING.test(line)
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
  const linked = info.match(/^linked[ \t]+(\[\[.*\]\])$/i);
  const { name: word } = readInfo(info);
  const widget = WIDGETS.find(entry => entry === word.toLowerCase());
  const shared = { end: Math.min(end + 1, lines.length), indent: fence[1].length, closed: end < lines.length };
  if (linked || widget) {
    return linked ? { kind: "linked", target: linked[1], ...shared } : { kind: "widget", name: widget, language: widget, ...shared };
  }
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

// After the kind may stand an icon and a colour: > [!NOTE] 💡 <!-- color=blue_bg -->
const isCalloutTitle = text => /^(?:\p{Extended_Pictographic}[\p{Extended_Pictographic}\uFE0F\u200D\p{Emoji_Modifier}]*)?$/u
  .test(readAttributes(text).text.trim());
function readCalloutTitle(line) {
  const { text, attributes } = readAttributes(line);
  return { icon: text.trim(), color: attributes.color || "", attributes };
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
  const opening = line.match(OPENING);
  if (opening || CLOSING.test(line)) {
    return opening ? { kind: "open", name: opening[1], title: opening[2].trim(), end: start + 1 } : { kind: "close", end: start + 1 };
  }
  if (line.trimStart().startsWith("<!--")) {
    return { kind: "comment", end: Math.min(readWhile(lines, start, text => !text.includes("-->")) + 1, lines.length) };
  }
  if (isDivider(line)) {
    return { kind: "divider", end: start + 1 };
  }
  if (/^ {0,3}>/.test(line)) {
    const found = line.match(CALLOUT);
    const callout = found && isCalloutTitle(found[2]) ? found : null;
    const end = readWhile(lines, start, text => /^ {0,3}>/.test(text));
    return { kind: callout ? "callout" : "quote", tone: callout ? callout[1].toLowerCase() : "",
      ...(callout ? readCalloutTitle(callout[2]) : {}), end };
  }
  if (line.includes("|") && isTableRule(lines[start + 1] && bare(lines[start + 1]))) {
    const end = readWhile(lines, start, text => !isBlank(text) && text.includes("|"));
    return { kind: "table", end: end < lines.length && isSettingsLine(bare(lines[end])) ? end + 1 : end };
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
  return pairContainers(blocks);
}

// "::: word" without its ":::" (or the other way round) is not a container: such a line is shown as text.
function pairContainers(blocks) {
  const waiting = [];
  for (const block of blocks) {
    if (block.kind === "open") {
      waiting.push(block);
    } else if (block.kind === "close" && waiting.length) {
      block.opening = waiting.pop();
      block.opening.closing = block;
    }
  }
  for (const block of blocks) {
    if ((block.kind === "open" && !block.closing) || (block.kind === "close" && !block.opening)) {
      block.kind = "paragraph";
      block.indent = 0;
    }
  }
  return blocks;
}

// The flat list as a tree: a container gets children. Its own line and the closing ":::" stay in the list.
export function nestBlocks(blocks) {
  const root = [];
  const stack = [root];
  for (const block of blocks) {
    if (block.kind === "close") {
      stack.pop();
      continue;
    }
    stack[stack.length - 1].push(block);
    if (block.kind === "open") {
      block.children = [];
      stack.push(block.children);
    }
  }
  return root;
}

// "::: toggle ## Заголовок" is a heading that folds.
export function toggleTitle(block) {
  const heading = block.title.match(/^(#{1,4})[ \t]+(.*)$/);
  return heading ? { level: heading[1].length, text: heading[2] } : { level: 0, text: block.title };
}

// The lines between the fences of a widget: { lines, pairs: { label: "..." }, actions: "do ... do ..." }
export function widgetBody(raw) {
  const lines = splitLines(raw).map(bare).slice(1);
  if (lines.length && /^[ \t]*[`~]{3,}[ \t]*$/.test(lines[lines.length - 1])) {
    lines.pop();
  }
  const pairs = {};
  for (const line of lines) {
    const pair = line.match(/^(label|title|text|caption|height|columns|color):[ \t]*(.*)$/);
    if (pair) {
      pairs[pair[1]] = pair[2].trim();
    }
  }
  const plain = lines.map(line => line.trim()).filter(line => line && !/^(label|title|text|caption|height|columns|color):/.test(line));
  return { lines, pairs, plain, actions: plain.filter(line => /^do\s/.test(line)).join(" ") };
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
      const title = inner.match(/\s+(?:"([^"]*)"|'([^']*)'|\(([^()]*)\))$/);
      return { end: at + 1, title: title ? title[1] ?? title[2] ?? title[3] : "",
        target: angled ? angled[1] : inner.replace(/\s+["'(][^"']*["')]$/, "") };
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

// <u>подчёркнуто</u> and <span color="red">цвет</span>, colours as in COLOURS, "_bg" at the end means the background.
const TAG = new RegExp(`<(u|span color="(${COLOUR_NAME})")>`, "y");
// Words may have a colour and a background at once: one span inside another, so the pairs are counted.
function findTagEnd(text, name, closing) {
  let from = 0;
  for (let end = text.indexOf(closing); end >= 0; end = text.indexOf(closing, end + 1)) {
    const inner = text.indexOf(name, from);
    if (inner < 0 || inner > end) {
      return end;
    }
    from = inner + name.length;
  }
  return -1;
}

function readTag(text, at, depth, inLink) {
  TAG.lastIndex = at;
  const opening = TAG.exec(text);
  if (!opening || depth >= DEPTH_LIMIT) {
    return null;
  }
  const [name, closing] = opening[1] === "u" ? ["<u>", "</u>"] : ["<span ", "</span>"];
  const start = at + opening[0].length;
  const end = findTagEnd(text.slice(start, start + SCAN_LIMIT), name, closing);
  if (end < 1) {
    return null;
  }
  return { end: start + end + closing.length, token: { kind: opening[1] === "u" ? "underline" : "colour", color: opening[2],
    children: inlineTokens(text.slice(start, start + end), depth + 1, inLink) } };
}

// @2026-12-30 14:00 → 2027-01-02 18:00 (Europe/Berlin) ⏰1h ~full: the end, the zone, the reminder and the look may be missing.
const DATE_WORD = new RegExp("@(\\d{4}-\\d{2}-\\d{2}(?: \\d{2}:\\d{2})?)(?: → (\\d{4}-\\d{2}-\\d{2}(?: \\d{2}:\\d{2})?|\\d{2}:\\d{2}))?"
  + "(?: \\(([A-Z]\\w+(?:/[A-Z][\\w+-]+)*)\\))?(?: ⏰(\\d+[mhd]))?(?: ~(full|near))?", "y");
const PERSON_WORD = /@(?:\[([^\]\n]{1,60})\]|(\p{L}[\p{L}\p{N}_]{1,40}))/uy;
function readMention(text, at) {
  if (at > 0 && /[\p{L}\p{N}_.@/-]/u.test(text[at - 1])) {
    return null;
  }
  DATE_WORD.lastIndex = at;
  const date = DATE_WORD.exec(text);
  if (date) {
    return { end: at + date[0].length, token: { kind: "date", date: date[1], end: date[2] || "", zone: date[3] || "", remind: date[4] || "",
      look: date[5] || "" } };
  }
  PERSON_WORD.lastIndex = at;
  const person = PERSON_WORD.exec(text);
  // Whether it is a person at all, says the list of people: an unknown name is shown as plain text.
  return person ? { end: at + person[0].length, token: { kind: "person", name: person[1] || person[2], text: person[0] } } : null;
}

// :гусь: is an emoji of the studio only when the page knows this name (looks.mjs); without the list it stays words.
let ownEmoji = new Map();
export function setOwnEmoji(known) {
  ownEmoji = known;
}
function readOwnEmoji(text, at) {
  const match = ownEmoji.size && !/[\p{L}\d:]/u.test(text[at - 1] || "") ? text.slice(at, at + 40).match(/^:([\p{L}][\p{L}\d_-]{1,31}):/u) : null;
  return match && ownEmoji.has(match[1].toLowerCase())
    ? { end: at + match[0].length, token: { kind: "emoji", name: match[1].toLowerCase(), text: match[0] } } : null;
}

function readMath(text, at) {
  const match = text.startsWith("$`", at) ? text.slice(at, at + BRACKET_LIMIT).match(/^\$`([^`\n]+)`\$/) : null;
  return match ? { end: at + match[0].length, token: { kind: "math", text: match[1] } } : null;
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
  return { end: target.end, token: isImage ? { kind: "image", alt: label, target: target.target, title: target.title }
    : { kind: "link", target: target.target, ...(target.title === "mention" ? { isMention: true } : {}), children: inlineTokens(label, depth + 1, true) } };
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
    return readAngle(text, at) || readTag(text, at, depth, inLink);
  }
  if (character === ":") {
    return readOwnEmoji(text, at);
  }
  if (character === "@") {
    return inLink ? null : readMention(text, at);
  }
  if (character === "$") {
    return readMath(text, at);
  }
  if (character === "h") {
    return inLink ? null : readAddress(text, at);
  }
  if ("BTDIP".includes(character)) {
    return inLink ? null : readItemCode(text, at);
  }
  return depth < DEPTH_LIMIT ? readMark(text, at, depth, inLink) : null;
}

// Every token keeps raw, its own characters: the editor writes an untouched piece back exactly as it was.
export function inlineTokens(text, depth = 0, inLink = false) {
  const tokens = [];
  const missingCode = new Set();
  let plain = "";
  let plainStart = 0;
  const flush = end => {
    if (plain) {
      tokens.push({ kind: "text", text: plain, raw: text.slice(plainStart, end) });
      plain = "";
    }
  };
  for (let at = 0; at < text.length;) {
    const found = /[\\`[!<hBTDIP*_~@$:]/.test(text[at]) ? readToken(text, at, depth, inLink, missingCode) : null;
    if (!plain) {
      plainStart = at;
    }
    if (!found) {
      plain += text[at++];
      continue;
    }
    if (found.token.kind === "text") {
      plain += found.token.text;
      at = found.end;
      continue;
    }
    flush(at);
    tokens.push({ ...found.token, raw: text.slice(at, found.end) });
    at = found.end;
  }
  flush(text.length);
  return tokens;
}

export function plainText(tokens) {
  return tokens.map(token => {
    if (token.children) {
      return plainText(token.children);
    }
    return token.text ?? token.label ?? token.code ?? token.alt ?? token.date ?? " ";
  }).join("");
}

// ---------------- the document ----------------
export function anchorOf(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s+/g, "-");
}

export function outlineOf(text, blocks = parseBlocks(text)) {
  const used = new Map();
  const isHeading = block => block.kind === "heading" || (block.kind === "open" && block.name === "toggle" && toggleTitle(block).level);
  return blocks.filter(isHeading).map(block => {
    const { level, text: words } = block.kind === "open" ? toggleTitle(block) : block;
    const heading = plainText(inlineTokens(readAttributes(words).text)).trim();
    const anchor = anchorOf(heading) || "раздел";
    const count = used.get(anchor) || 0;
    used.set(anchor, count + 1);
    return { level, text: heading, anchor: count ? `${anchor}-${count}` : anchor, line: block.line };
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
    return plainText(inlineTokens(readAttributes(heading.text).text)).trim();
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

export const LINK_KINDS = new Set(["paragraph", "heading", "item", "quote", "callout", "table", "database", "open", "linked", "widget"]);
const LINKLESS_WIDGETS = ["mermaid", "math"];

export function walkTokens(tokens, visit) {
  for (const token of tokens) {
    visit(token);
    if (token.children) {
      walkTokens(token.children, visit);
    }
  }
}

// The code of a studio block is not text: only the lines above it may hold links (customcode.mjs).
export function splitCode(block) {
  const at = block.kind === "widget" && block.name === "custom" ? block.raw.search(/\n[ \t]*</) : -1;
  return at < 0 ? [block.raw, ""] : [block.raw.slice(0, at), block.raw.slice(at)];
}

function eachToken(blocks, visit) {
  for (const block of blocks.filter(entry => LINK_KINDS.has(entry.kind)
    && !LINKLESS_WIDGETS.includes(entry.name))) {
    splitLines(splitCode(block)[0]).forEach((line, index) => walkTokens(inlineTokens(bare(line)), token => visit(token, block.line + index)));
  }
}

function wikiTarget(name, path) {
  if (/\.md(#|$)/i.test(name)) {
    const resolved = resolveTarget(name, path);
    return resolved ? resolved.path.toLowerCase() : "";
  }
  return `name:${name.split("#")[0].trim().toLowerCase()}`;
}

// target: a lower-case path, "name:<page name>" for [[page]], "item:B-12" for a tracker record; pages.mjs adds "file:<lower-case path>".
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
  // Where a picture leads stands in the settings of its line.
  blocks.filter(block => block.kind === "paragraph" && block.raw.includes("link=")).forEach(block => {
    const { link } = readAttributes(bare(splitLines(block.raw).filter(line => line.trim()).pop() || "")).attributes;
    const resolved = link && resolveTarget(link, path);
    add(resolved && resolved.path !== path && /\.md$/i.test(resolved.path) ? resolved.path.toLowerCase() : "", block.line, "картинка");
  });
  return [...links.values()];
}

const PICTURE_NAME = /\.(png|jpe?g|webp|gif|bmp|svg|ico|avif|heic|heif|tiff?)$/i;
export function imagesOf(text, path, blocks = parseBlocks(text)) {
  const images = new Set();
  eachToken(blocks, token => {
    const resolved = token.kind === "image" ? resolveTarget(token.target, path) : null;
    if (resolved && PICTURE_NAME.test(resolved.path)) {
      images.add(resolved.path);
    }
  });
  const front = blocks[0]?.kind === "frontmatter" ? blocks[0].raw : "";
  for (const [, target] of front.matchAll(/^(?:cover|icon):[ \t]*["']?([^"':\r\n]+\.(?:png|jpe?g|webp|gif|svg))["']?[ \t]*\r?$/gim)) {
    const place = resolveTarget(target.trim(), path);
    if (place) {
      images.add(place.path);
    }
  }
  return [...images];
}

const FILE_ENDINGS = "mp4|m4v|webm|weba|mov|mp3|ogg|wav|m4a|flac|pdf|zip|csv|txt|json|docx|xlsx|pptx|psd|glb|fbx|blend|ttf";
const FILE_NAME = new RegExp(`\\.(${FILE_ENDINGS})$`, "i");
const HAS_FILE = new RegExp(`\\.(${FILE_ENDINGS})\\b`, "i");
// Files the page links to or shows in a video, audio or file block.
export function filesOf(text, path, blocks = parseBlocks(text)) {
  const files = new Set();
  const add = target => {
    const resolved = resolveTarget(target, path);
    if (resolved && FILE_NAME.test(resolved.path)) {
      files.add(resolved.path);
    }
  };
  if (HAS_FILE.test(text)) {
    eachToken(blocks, token => token.kind === "link" && add(token.target));
    blocks.filter(block => block.kind === "widget" && ["video", "audio", "file"].includes(block.name))
      .forEach(block => widgetBody(block.raw).plain.forEach(add));
  }
  return [...files];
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
