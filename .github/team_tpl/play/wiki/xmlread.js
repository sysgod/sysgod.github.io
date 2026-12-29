// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A small reader of XML for files that came from outside: Excel, OpenDocument, Word, EPUB, OPML, Evernote (spec WK-07). Shared with the
// page.
//   It knows only the five entities of XML and numbers of letters. What a file declares by itself (<!ENTITY ...>) is never read: that is
//   how a
//   page of text becomes gigabytes, or asks for a file of the computer.
const MOST_DEPTH = 200;
const MOST_NODES = 3_000_000;
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: "\u00a0" };

export const xmlText = text => String(text).replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w{2,5});/gi, (whole, name) => {
  if (name[0] !== "#") {
    return ENTITIES[name.toLowerCase()] ?? whole;
  }
  const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10FFFF && !(code >= 0xD800 && code < 0xE000) ? String.fromCodePoint(code) : "";
});

const shortName = name => name.slice(name.indexOf(":") + 1);
const ATTRIBUTE = /([^\s=/]+)\s*=\s*("[^"]*"|'[^']*')/g;

function attributesOf(text) {
  const attributes = Object.create(null);
  for (const [, name, value] of text.matchAll(ATTRIBUTE)) {
    const plain = xmlText(value.slice(1, -1));
    attributes[name] = plain;
    attributes[shortName(name)] ??= plain;
  }
  return attributes;
}

// { name (without its prefix), attributes, children: [node | string] }
export function parseXml(given) {
  const text = String(given).replace(/^\uFEFF/, "");
  const root = { name: "", attributes: {}, children: [] };
  const open = [root];
  let [at, count] = [0, 0];
  while (at < text.length) {
    const next = text.indexOf("<", at);
    const words = text.slice(at, next < 0 ? text.length : next);
    if (words) {
      open[open.length - 1].children.push(xmlText(words));
    }
    if (next < 0) {
      break;
    }
    if (text.startsWith("<!--", next)) {
      at = endOf(text, "-->", next + 4);
    } else if (text.startsWith("<![CDATA[", next)) {
      const end = text.indexOf("]]>", next);
      open[open.length - 1].children.push(text.slice(next + 9, end < 0 ? text.length : end));
      at = end < 0 ? text.length : end + 3;
    } else if (text.startsWith("<!", next)) {
      at = endOfDeclaration(text, next);
    } else if (text.startsWith("<?", next)) {
      at = endOf(text, "?>", next + 2);
    } else {
      const end = endOfTag(text, next);
      const tag = text.slice(next + 1, end);
      at = end + 1;
      if (tag[0] === "/") {
        const name = shortName(tag.slice(1).trim());
        const place = open.findLastIndex(node => node.name === name);
        if (place > 0) {
          open.length = place;
        }
        continue;
      }
      count += 1;
      if (count > MOST_NODES || open.length > MOST_DEPTH) {
        throw new Error("Файл устроен слишком сложно: в нём слишком много вложенных частей");
      }
      const name = tag.match(/^[^\s/>]+/)?.[0] || "";
      const node = { name: shortName(name), attributes: attributesOf(tag.slice(name.length)), children: [] };
      open[open.length - 1].children.push(node);
      if (!tag.endsWith("/")) {
        open.push(node);
      }
    }
  }
  return root;
}

function endOf(text, mark, from) {
  const end = text.indexOf(mark, from);
  return end < 0 ? text.length : end + mark.length;
}

// A sign ">" may stand inside the quotes of an attribute.
function endOfTag(text, from) {
  let quote = "";
  for (let i = from + 1; i < text.length; i++) {
    const letter = text[i];
    if (quote) {
      quote = letter === quote ? "" : quote;
    } else if (letter === "\"" || letter === "'") {
      quote = letter;
    } else if (letter === ">") {
      return i;
    }
  }
  return text.length;
}

function endOfDeclaration(text, from) {
  const inner = text.indexOf("[", from);
  const end = text.indexOf(">", from);
  return inner >= 0 && inner < end ? endOf(text, ">", endOf(text, "]", inner)) : end < 0 ? text.length : end + 1;
}

export const elementsOf = node => (node?.children || []).filter(child => typeof child !== "string");
export const childOf = (node, name) => elementsOf(node).find(child => child.name === name);
export const childrenNamed = (node, name) => elementsOf(node).filter(child => child.name === name);

export function allNamed(node, name, found = []) {
  for (const child of elementsOf(node)) {
    if (child.name === name) {
      found.push(child);
    }
    allNamed(child, name, found);
  }
  return found;
}

export const textOf = node => (typeof node === "string" ? node : (node?.children || []).map(textOf).join(""));

// Back to a text: the words of a note (ENML, XHTML) go on to the reader of HTML.
const quoted = value => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
export function htmlOf(node) {
  if (typeof node === "string") {
    return node.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  const attributes = Object.entries(node.attributes).filter(([name]) => !name.includes(":"))
    .map(([name, value]) => ` ${name}="${quoted(value)}"`).join("");
  return `<${node.name}${attributes}>${node.children.map(htmlOf).join("")}</${node.name}>`;
}
