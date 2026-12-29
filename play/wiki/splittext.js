// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A page that has grown too big: which sections it consists of, and how some of them become pages of their own. Shared by the service and
// the page (admin.mjs copies it there).
import { outlineOf, parseBlocks } from "./markdown.js";

const textEncoder = new TextEncoder();
export const bytesOf = text => textEncoder.encode(text).length;
const plain = text => text.replace(/\r\n/g, "\n");
export const fileNameOf = title => title.trim().replace(/[\\/:*?"<>|#%\r\n]+/g, "").replace(/\s+/g, "_").slice(0, 80);

// Headings that stand on the page itself (not inside a column or a callout) with everything under them: [{ line, to, level, title, bytes }]
export function sectionsToSplit(text) {
  const blocks = parseBlocks(plain(text));
  const lines = plain(text).split("\n");
  const inside = new Set();
  let depth = 0;
  for (const block of blocks) {
    depth -= block.kind === "close" ? 1 : 0;
    if (depth) {
      inside.add(block.line);
    }
    depth += block.kind === "open" ? 1 : 0;
  }
  const outline = outlineOf(plain(text), blocks).filter(entry => !inside.has(entry.line)
    && blocks.some(block => block.kind === "heading" && block.line === entry.line));
  return outline.map((entry, index) => {
    const next = outline.slice(index + 1).find(other => other.level <= entry.level);
    const to = next ? next.line - 1 : lines.length;
    return { line: entry.line, to, level: entry.level, title: entry.text || "Раздел", bytes: bytesOf(lines.slice(entry.line - 1, to).join("\n")) };
  }).filter((entry, index) => entry.level > 1 || index > 0);
}

// The heading of the section becomes the title of its page, the ones under it go up by as much.
function asPage(text) {
  const blocks = parseBlocks(text);
  const lift = (blocks.find(block => block.kind === "heading")?.level || 1) - 1;
  return `${blocks.map(block => (block.kind === "heading" && lift ? block.raw.replace(/^(\s*)(#+)/, (_, space, marks) =>
    space + "#".repeat(Math.max(1, marks.length - lift))) : block.raw)).join("").trim()}\n`;
}

// lines: where the chosen sections begin. Returns { text, pages: [{ path, title, text }] }: links stand where the sections stood.
export function splitPage(text, path, chosen, isTaken = () => false) {
  const sections = sectionsToSplit(text).filter(section => chosen.includes(section.line));
  const whole = sections.filter(section => !sections.some(other => other !== section && other.line <= section.line && section.to <= other.to));
  const lines = plain(text).split("\n");
  const used = new Set();
  const pages = whole.map(section => {
    const name = fileNameOf(section.title) || "Раздел";
    let place = "";
    for (let number = 1; !place || used.has(place.toLowerCase()) || isTaken(place); number++) {
      place = `${path.replace(/\.md$/i, "")}/${name}${number > 1 ? `_${number}` : ""}.md`;
    }
    used.add(place.toLowerCase());
    return { path: place, title: section.title, text: asPage(lines.slice(section.line - 1, section.to).join("\n")), section };
  });
  for (const { section, path: place, title } of [...pages].reverse()) {
    lines.splice(section.line - 1, section.to - section.line + 1, `[[${place}|${title.replace(/[[\]|\n]/g, " ").trim()}]]`, "");
  }
  return { text: lines.join("\n"), pages: pages.map(({ section: _section, ...page }) => page) };
}
