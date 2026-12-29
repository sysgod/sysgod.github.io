// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// Keeps links alive when a page moves: in its own text and in the pages that point to it.
import { LINK_KINDS, parseBlocks, pathInCode, resolveTarget, splitCode } from "./markdown.js";

const stemOf = path => path.split("/").pop().replace(/\.md$/i, "");

const MARKDOWN_LINK = /(\]\()(<[^>\n]+>|[^()\s]+)((?:\s+"[^"\n]*")?\))/g;
const CODE_PATH = /(`)([^`\n]+\.md)((?:#[^`\s]*)?`)/g;
const PICTURE_LINK = /(<!--[^>\n]*?\blink=)([^\s<>]+)/g;
const WIKI_LINK = /(\[\[)([^[\]|#\n]+)/g;

function relativePath(fromPath, toPath) {
  const from = fromPath.split("/").slice(0, -1);
  const to = toPath.split("/");
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared].toLowerCase() === to[shared].toLowerCase()) {
    shared++;
  }
  return "../".repeat(from.length - shared) + to.slice(shared).join("/");
}

function isRootStyle(target) {
  const plain = target.replace(/\\/g, "/");
  return plain.startsWith("/") || /^(StudioDocs|Tools|UITemplates|Prototipes|Production)\//i.test(plain);
}

// text of the page that stood at pageOldPath and stands at pageNewPath; the page movedFrom is now movedTo.
export function rewriteLinks(text, { pageOldPath, pageNewPath, movedFrom, movedTo }) {
  const newTarget = target => {
    const isAngled = target.startsWith("<");
    const plain = isAngled ? target.slice(1, -1) : target;
    const resolved = resolveTarget(plain, pageOldPath);
    if (!resolved || plain.startsWith("#")) {
      return target;
    }
    const isMoved = resolved.path.toLowerCase() === movedFrom.toLowerCase();
    if (!isMoved && (pageOldPath === pageNewPath || isRootStyle(plain))) {
      return target;
    }
    const goal = isMoved ? movedTo : resolved.path;
    const address = isRootStyle(plain) ? (plain.startsWith("/") ? "/" : "") + goal : relativePath(pageNewPath, goal);
    const encoded = !isAngled && /[\s()]/.test(address) ? encodeURI(address).replace(/\(/g, "%28").replace(/\)/g, "%29") : address;
    const anchor = plain.includes("#") ? plain.slice(plain.indexOf("#")) : "";
    return isAngled ? `<${encoded}${anchor}>` : encoded + anchor;
  };
  const newCodePath = path => {
    const resolved = pathInCode(path) ? resolveTarget(path, pageOldPath) : null;
    if (!resolved || resolved.path.toLowerCase() !== movedFrom.toLowerCase()) {
      return path;
    }
    const next = isRootStyle(path) || path.toLowerCase() === movedFrom.toLowerCase() ? movedTo : relativePath(pageNewPath, movedTo);
    return path.includes("\\") ? next.replace(/\//g, "\\") : next;
  };
  // [[StudioDocs/X.md#Таблица]]: a path between brackets is written without % codes.
  const newNamePath = name => decodeURI(newTarget(name.replace(/ /g, "%20")));
  const newName = name => {
    if (/\.md$/i.test(name.trim())) {
      return newNamePath(name.trim());
    }
    return name.trim().toLowerCase() === stemOf(movedFrom).toLowerCase() ? stemOf(movedTo) : name;
  };
  return parseBlocks(text).map(block => {
    if (!LINK_KINDS.has(block.kind)) {
      return block.raw;
    }
    const [words, code] = splitCode(block);
    return words.replace(MARKDOWN_LINK, (_, open, target, close) => open + newTarget(target) + close)
      .replace(PICTURE_LINK, (_, open, target) => open + newTarget(target))
      .replace(CODE_PATH, (_, open, path, close) => open + newCodePath(path) + close)
      .replace(WIKI_LINK, (_, open, name) => open + newName(name)) + code;
  }).join("");
}

// Text that is taken from one page to another one: its relative links still lead to the same places.
export function carryLinks(text, fromPath, toPath) {
  return fromPath === toPath ? text : rewriteLinks(text, { pageOldPath: fromPath, pageNewPath: toPath, movedFrom: "", movedTo: "" });
}
