// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// HTML -> Markdown of the wiki: pasting from Word, Google Docs and sites, importing .html files. Nothing of the given HTML survives as
// HTML:
// the reader takes words and a known set of tags out of it and writes Markdown. Shared with the page.
import { COLOURS } from "./markdown.js";

const VOID = new Set(["br", "hr", "img", "input", "meta", "link", "col", "wbr", "source", "area", "base", "embed", "param", "track"]);
const SKIPPED = new Set(["script", "style", "head", "template", "noscript", "svg", "iframe", "object", "title"]);
const BLOCKS = new Set(["p", "div", "section", "article", "main", "header", "footer", "aside", "h1", "h2", "h3", "h4", "h5", "h6", "ul",
  "ol",
  "li", "blockquote", "pre", "table", "hr", "details", "figure", "body", "html", "dl", "dt", "dd", "form", "nav", "address", "center"]);
const CLOSES_P = BLOCKS;
const NAMED = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: "\u00a0", mdash: "—", ndash: "–", laquo: "«", raquo: "»",
  hellip: "…",
  copy: "©", reg: "®", trade: "™", bull: "•", middot: "·", rarr: "→", larr: "←", times: "×", deg: "°", euro: "€", shy: "", ldquo: "“",
  rdquo: "”", lsquo: "‘", rsquo: "’" };
const DEPTH_LIMIT = 200;

export function decodeEntities(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));?/gi, (whole, decimal, hex, name) => {
    if (name) {
      return Object.hasOwn(NAMED, name.toLowerCase()) ? NAMED[name.toLowerCase()] : whole;
    }
    const code = parseInt(decimal || hex, decimal ? 10 : 16);
    return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
  });
}

function readTag(html, at) {
  const match = /^<(\/?)([a-z][\w:-]*)/i.exec(html.slice(at, at + 80));
  if (!match) {
    return null;
  }
  const attributes = {};
  const rule = /\s*([^\s=>/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?|\s*\/?(>)|[\s/"']/y;
  rule.lastIndex = at + match[0].length;
  while (rule.lastIndex < html.length) {
    const found = rule.exec(html);
    if (!found) {
      break;
    }
    if (found[5]) {
      return { name: match[2].toLowerCase(), isClosing: !!match[1], attributes, end: rule.lastIndex };
    }
    if (found[1]) {
      attributes[found[1].toLowerCase()] = decodeEntities(found[2] ?? found[3] ?? found[4] ?? "");
    }
  }
  return { name: match[2].toLowerCase(), isClosing: !!match[1], attributes, end: html.length };
}

// A small tree: { name, attributes, children } and strings.
export function parseHtml(html) {
  const root = { name: "#root", attributes: {}, children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  for (let at = 0; at < html.length;) {
    const next = html.indexOf("<", at);
    const end = next < 0 ? html.length : next;
    if (end > at) {
      top().children.push(decodeEntities(html.slice(at, end)));
      at = end;
      continue;
    }
    if (html.startsWith("<!--", at) || html.startsWith("<!", at) || html.startsWith("<?", at)) {
      const close = html.indexOf(html.startsWith("<!--", at) ? "-->" : ">", at + 2);
      at = close < 0 ? html.length : close + (html.startsWith("<!--", at) ? 3 : 1);
      continue;
    }
    const tag = readTag(html, at);
    if (!tag) {
      top().children.push("<");
      at++;
      continue;
    }
    at = tag.end;
    if (tag.isClosing) {
      const index = stack.map(node => node.name).lastIndexOf(tag.name);
      if (index > 0) {
        stack.length = index;
      }
      continue;
    }
    if (SKIPPED.has(tag.name)) {
      const close = html.toLowerCase().indexOf(`</${tag.name}`, at);
      const after = close < 0 ? -1 : html.indexOf(">", close);
      at = after < 0 ? html.length : after + 1;
      continue;
    }
    if ((CLOSES_P.has(tag.name) && top().name === "p") || (tag.name === "li" && top().name === "li")
      || (["td", "th"].includes(tag.name) && ["td", "th"].includes(top().name))) {
      stack.pop();
    }
    if (tag.name === "tr" && ["td", "th", "tr"].includes(top().name)) {
      stack.length = Math.max(1, stack.map(node => node.name).lastIndexOf("tr"));
    }
    const node = { name: tag.name, attributes: tag.attributes, children: [] };
    top().children.push(node);
    if (!VOID.has(tag.name) && stack.length < DEPTH_LIMIT) {
      stack.push(node);
    }
  }
  return root;
}

const NEW_LINE = { name: "br", attributes: {}, children: [] };
const percent = sign => `%${sign.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`;
const isBlock = node => typeof node !== "string" && BLOCKS.has(node.name);
const hasBlock = node => typeof node !== "string" && node.children.some(child => isBlock(child) || hasBlock(child));
const styleOf = node => (node.attributes?.style || "").toLowerCase();
const safeLink = address => (/^(https?:|mailto:)/i.test(address) || (/^[^\s:]+$/.test(address) && !address.startsWith("//")) ? address
  : "");

// Characters that would be read as Markdown when they come from plain words.
export const escapeMarkdown = text => text.replace(/([\\`*[\]])/g, "\\$1").replace(/(^|\s)(_+)(?=\S)|(\S)(_+)(?=\s|$)/g,
  (whole, before, first, letter, last) => (first ? `${before}${first.replace(/_/g, "\\_")}` : `${letter}${last.replace(/_/g, "\\_")}`))
  .replace(/~~/g, "\\~~").replace(/<(?=[a-z/!])/gi, "\\<");

// Marks stand close to the words: "<b> word </b>" gives " **word** ".
function wrap(text, before, after = before) {
  const match = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
  return match[2] ? `${match[1]}${before}${match[2]}${after}${match[3]}` : text;
}

function colourOf(node) {
  const kind = node.attributes["data-color"];
  return kind && COLOURS.includes(kind.replace(/_bg$/, "")) ? kind : "";
}

function inlineText(node, marks = {}) {
  if (typeof node === "string") {
    const text = node.replace(/[ \t\r\n]+/g, " ").replace(/\u00a0/g, " ").replace(/[\u200b\ufeff]/g, "");
    return marks.isRaw ? text : escapeMarkdown(text);
  }
  const inner = given => node.children.map(child => inlineText(child, { ...marks, ...given })).join("");
  const style = styleOf(node);
  // Google Docs wraps the whole paste in <b style="font-weight:normal">
  const isPlainBold = /font-weight:\s*(normal|[1-4]00)/.test(style);
  switch (node.name) {
    case "br": return "\n";
    case "img": {
      const address = safeLink(node.attributes.src || "");
      return address ? `![${(node.attributes.alt || "").replace(/[[\]\n]/g, " ")}](${address.replace(/[()\s]/g, percent)})` : "";
    }
    case "code":
    case "tt":
    case "kbd": {
      const text = inner({ isRaw: true });
      return text.trim() ? wrap(text, text.includes("`") ? "`` " : "`", text.includes("`") ? " ``" : "`") : text;
    }
    case "a": {
      const address = safeLink(node.attributes.href || "");
      const text = inner({});
      return address && text.trim() ? wrap(text, "[", `](${address.replace(/[()\s]/g, percent)})`) : text;
    }
    case "input": return node.attributes.type === "checkbox" ? ("checked" in node.attributes ? "[x] " : "[ ] ") : "";
    default: break;
  }
  const isStrong = !marks.strong && (["b", "strong"].includes(node.name) ? !isPlainBold : /font-weight:\s*(bold|[6-9]00)/.test(style));
  const isEm = !marks.em && (["i", "em"].includes(node.name) ? !/font-style:\s*normal/.test(style) : /font-style:\s*italic/.test(style));
  const isStrike = !marks.strike && (["s", "strike", "del"].includes(node.name) || /text-decoration[^;]*line-through/.test(style));
  const isUnder = !marks.under && !marks.isLink && (["u", "ins"].includes(node.name)
    || (node.name === "span" && /text-decoration[^;]*underline/.test(style)));
  const colour = colourOf(node);
  let text = inner({ strong: marks.strong || isStrong, em: marks.em || isEm, strike: marks.strike || isStrike,
    under: marks.under || isUnder });
  if (marks.isRaw) {
    return text;
  }
  text = isEm ? wrap(text, "*") : text;
  text = isStrong ? wrap(text, "**") : text;
  text = isStrike ? wrap(text, "~~") : text;
  text = isUnder ? wrap(text, "<u>", "</u>") : text;
  return colour ? wrap(text, `<span color="${colour}">`, "</span>") : text;
}

const rawText = node => (typeof node === "string" ? node : node.name === "br" ? "\n" : node.children.map(rawText).join(""));
const wordsOf = nodes => nodes.map(node => inlineText(node)).join("").replace(/ *\n */g, "\n").replace(/ {2,}/g, " ").trim();
// A line that would start a block of its own keeps being words.
const calmLine = line => line.replace(/^(#{1,6}\s|>|[-+]\s|:{3,}|\|)/, "\\$1").replace(/^(\d+)([.)]\s)/, "$1\\$2");
const paragraph = text => text.split("\n").map(calmLine).join("  \n");

function listText(node, depth) {
  const isNumbered = node.name === "ol";
  let number = Number(node.attributes.start) || 1;
  const lines = [];
  for (const child of node.children) {
    if (typeof child === "string" || !["li", "ul", "ol"].includes(child.name)) {
      const text = wordsOf([child]);
      lines.push(...(text ? [`${"  ".repeat(depth)}- ${text}`] : []));
      continue;
    }
    if (child.name !== "li") {
      lines.push(listText(child, depth + 1));   // Google Docs puts nested lists beside the items
      continue;
    }
    const marker = isNumbered ? `${number++}.` : "-";
    const isTask = child.attributes["aria-checked"] || child.attributes["data-checked"];
    const own = child.children.filter(entry => typeof entry === "string" || !["ul", "ol"].includes(entry.name));
    const words = wordsOf(own.flatMap(entry => (typeof entry !== "string" && isBlock(entry) ? [...entry.children, NEW_LINE] : [entry])))
      .replace(/\n+/g, " ");
    const pad = isNumbered ? "   " : "  ";
    lines.push(`${pad.repeat(depth)}${marker} ${isTask ? `[${isTask === "true" ? "x" : " "}] ` : ""}${words.replace(/^\\?\[([ x])\\?\]/, "[$1]")}`);
    child.children.filter(entry => typeof entry !== "string" && ["ul", "ol"].includes(entry.name))
      .forEach(entry => lines.push(listText(entry, depth + 1)));
  }
  return lines.join("\n");
}

const cellText = node => wordsOf(node.children.flatMap(child => (isBlock(child) ? [...child.children, NEW_LINE] : [child])))
  .replace(/\|/g, "\\|").replace(/\n+/g, "<br>");

function tableText(node) {
  const rows = [];
  const walk = entry => entry.children.forEach(child => {
    if (typeof child !== "string") {
      if (child.name === "tr") {
        rows.push(child.children.filter(cell => ["td", "th"].includes(cell.name)).map(cellText));
      } else if (child.name !== "table") {
        walk(child);
      }
    }
  });
  walk(node);
  const width = Math.max(0, ...rows.map(row => row.length));
  if (!width) {
    return "";
  }
  if (width === 1 && rows.length === 1) {
    return rows[0][0].replace(/<br>/g, "\n");
  }
  const line = row => `| ${Array.from({ length: width }, (_, index) => row[index] || "").join(" | ")} |`;
  return [line(rows[0]), `|${"---|".repeat(width)}`, ...rows.slice(1).map(line)].join("\n");
}

function blockTexts(nodes) {
  const found = [];
  let loose = [];
  const flush = () => {
    const text = wordsOf(loose);
    if (text) {
      found.push(paragraph(text));
    }
    loose = [];
  };
  for (const node of nodes) {
    if (typeof node === "string" || (!isBlock(node) && !hasBlock(node))) {
      loose.push(node);
      continue;
    }
    flush();
    const heading = node.name.match(/^h([1-6])$/);
    if (heading) {
      const words = wordsOf(node.children).replace(/\n+/g, " ").replace(/^\*\*(.*)\*\*$/, "$1");
      found.push(words ? `${"#".repeat(Number(heading[1]))} ${words}` : "");
    } else if (node.name === "ul" || node.name === "ol") {
      found.push(listText(node, 0));
    } else if (node.name === "blockquote") {
      found.push(blockTexts(node.children).join("\n\n").split("\n").map(line => `> ${line}`.trimEnd()).join("\n"));
    } else if (node.name === "pre") {
      const code = rawText(node).replace(/\n$/, "");
      const language = JSON.stringify(node.children.map(child => child.attributes?.class || "")).match(/language-([\w+#-]+)/)?.[1] || "";
      const fence = "`".repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map(match => match[0].length + 1)));
      found.push(`${fence}${language}\n${code}\n${fence}`);
    } else if (node.name === "table") {
      found.push(tableText(node));
    } else if (node.name === "hr") {
      found.push("---");
    } else if (node.name === "details") {
      const summary = node.children.find(child => child.name === "summary");
      found.push(`::: toggle ${summary ? wordsOf(summary.children).replace(/\n+/g, " ") : ""}`,
        ...blockTexts(node.children.filter(child => child !== summary)), ":::");
    } else {
      found.push(...blockTexts(node.children));
    }
  }
  flush();
  return found.filter(Boolean);
}

// Word writes lists as paragraphs with "mso-list" in the style and the marker as text.
function fixWordLists(root) {
  const walk = node => {
    node.children = node.children.map(child => {
      if (typeof child === "string") {
        return child;
      }
      const level = styleOf(child).match(/mso-list:\s*l\d+\s+level(\d)/);
      if (level && child.name === "p") {
        const words = child.children.filter(entry => typeof entry === "string" || !/mso-list:\s*ignore/.test(styleOf(entry)));
        const marker = rawText({ name: "", children: child.children.filter(entry => typeof entry !== "string"
          && /mso-list:\s*ignore/.test(styleOf(entry))) });
        return { name: /\d/.test(marker) ? "ol" : "ul", attributes: { start: marker.match(/\d+/)?.[0] || "1" }, wordLevel: Number(level[1]),
          children: [{ name: "li", attributes: {}, children: words }] };
      }
      walk(child);
      return child;
    });
    const merged = [];
    for (const child of node.children) {
      const last = merged[merged.length - 1];
      if (typeof child === "string" && !child.trim() && last?.wordLevel) {
        continue;
      }
      if (child.wordLevel && last?.wordLevel) {
        let place = last;
        for (let level = last.wordLevel; level < child.wordLevel && place.children.length; level++) {
          const item = place.children[place.children.length - 1];
          const inner = item.children.find(entry => entry.wordLevel);
          if (!inner) {
            const list = { ...child, wordLevel: 1, children: [] };
            item.children.push(list);
            place = list;
            break;
          }
          place = inner;
        }
        place.children.push(...child.children);
      } else {
        merged.push(child);
      }
    }
    node.children = merged;
  };
  walk(root);
}

export function htmlToMarkdown(html) {
  const root = parseHtml(String(html));
  fixWordLists(root);
  const texts = blockTexts(root.children);
  return texts.length ? `${texts.join("\n\n")}\n` : "";
}

export const htmlTitle = html => decodeEntities(String(html).match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || "").trim();
