// A small reader of XML for the insides of Office files. The page has DOMParser, the service has not, and both must read one file alike.
// A node = { name (without a prefix), attributes, children: [node or text] }. Entities beyond the usual five are left as they are.
const ENTITY = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const DEEPEST = 200;

const decoded = text => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name) => {
  if (name[0] !== "#") {
    return ENTITY[name] ?? whole;
  }
  const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
});
const withoutPrefix = name => name.slice(name.indexOf(":") + 1);

export function parseXml(text) {
  const root = { name: "", attributes: {}, children: [] };
  const open = [root];
  const pattern = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const [, data, closed, opened, attributes, isEmpty, words] of text.matchAll(pattern)) {
    const parent = open[open.length - 1];
    if (data !== undefined || words !== undefined) {
      parent.children.push(data ?? decoded(words));
    } else if (closed) {
      if (open.length > 1) {
        open.pop();
      }
    } else if (opened) {
      const node = { name: withoutPrefix(opened), attributes: {}, children: [] };
      for (const [, name, first, second] of (attributes || "").matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        node.attributes[withoutPrefix(name)] = decoded(first ?? second);
      }
      parent.children.push(node);
      if (!isEmpty) {
        open.push(node);
        if (open.length > DEEPEST) {
          throw new Error("Файл устроен слишком сложно");
        }
      }
    }
  }
  return root;
}

export const nodesOf = (node, name) => (node?.children || []).filter(child => child.name === name);
export const nodeOf = (node, ...path) => path.reduce((at, name) => nodesOf(at, name)[0], node);

// All nodes of this name at any depth, in the order of the file.
export function allNodes(node, name, found = []) {
  for (const child of node?.children || []) {
    if (child.name === name) {
      found.push(child);
    }
    if (child.children) {
      allNodes(child, name, found);
    }
  }
  return found;
}

export const wordsOf = node => (node?.children || []).map(child => (typeof child === "string" ? child : wordsOf(child))).join("");
export const escapeText = text => String(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
