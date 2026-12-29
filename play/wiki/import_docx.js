// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A Word file as Markdown: headings, lists, bold and italic, links, tables, pictures. The rest of its look is left behind. A Google
// document
// comes the same way: «Файл → Скачать → Word». Shared with the page and the commands (spec WK-07).
import { escapeMarkdown } from "./html_reader.js";
import { openArchive } from "./unpack.js";
import { allNamed, childOf, childrenNamed, elementsOf, parseXml, textOf } from "./xmlread.js";

const isOn = element => !!element && !["0", "false", "none"].includes(element.attributes.val);

export async function docxToMarkdown(bytes, guard) {
  const { files } = openArchive(bytes, guard);
  const read = async name => {
    const file = files.find(entry => entry.name === name);
    return file ? parseXml(new TextDecoder().decode(await file.read())) : null;
  };
  const body = childOf(childOf(await read("word/document.xml"), "document"), "body");
  if (!body) {
    throw new Error("В файле нет текста Word. Старый вид .doc сначала сохраните как .docx");
  }
  const links = new Map(allNamed(await read("word/_rels/document.xml.rels"), "Relationship")
    .map(({ attributes }) => [attributes.Id, attributes.Target || ""]));
  const styles = new Map(allNamed(await read("word/styles.xml"), "style").map(style => [style.attributes.styleId,
    { name: (childOf(style, "name")?.attributes.val || "").toLowerCase(),
      level: childOf(childOf(style, "pPr"), "outlineLvl")?.attributes.val || "" }]));
  const numbering = await read("word/numbering.xml");
  const abstracts = new Map(allNamed(numbering, "abstractNum").map(entry => [entry.attributes.abstractNumId, entry]));
  const numbers = new Map(allNamed(numbering, "num").map(entry => [entry.attributes.numId,
    abstracts.get(childOf(entry, "abstractNumId")?.attributes.val)]));
  const pictures = new Map();

  function pictureOf(node) {
    const target = links.get(allNamed(node, "blip")[0]?.attributes["r:embed"]);
    if (!target || /^[a-z]+:/i.test(target)) {
      return "";
    }
    const place = target.startsWith("/") ? target.slice(1) : `word/${target}`;
    const file = files.find(entry => entry.name === place);
    if (!file) {
      return "";
    }
    pictures.set(place, file);
    const words = allNamed(node, "docPr")[0]?.attributes.descr || "";
    return `![${words.replace(/[[\]\n]/g, " ").slice(0, 200)}](${encodeURI(place)})`;
  }

  function runText(run) {
    const look = childOf(run, "rPr");
    const words = elementsOf(run).map(child => {
      switch (child.name) {
        case "t": return escapeMarkdown(textOf(child));
        case "tab": return " ";
        case "br": return "\\\n";
        case "noBreakHyphen": return "-";
        case "drawing": return pictureOf(child);
        case "AlternateContent": return pictureOf(child);
        default: return "";
      }
    }).join("");
    if (!words.trim() || /^!\[/.test(words)) {
      return words;
    }
    const marks = [isOn(childOf(look, "b")) ? "**" : "", isOn(childOf(look, "i")) ? "*" : "", isOn(childOf(look, "strike")) ? "~~" : ""]
      .join("");
    const [, lead, inner, trail] = words.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return marks ? `${lead}${marks}${inner}${[...marks.match(/\*\*|\*|~~/g)].reverse().join("")}${trail}` : words;
  }

  const inline = element => elementsOf(element).map(child => {
    if (child.name === "r") {
      return runText(child);
    }
    if (child.name === "hyperlink") {
      const target = links.get(child.attributes["r:id"]);
      const words = inline(child);
      return target && /^(https?|mailto):/i.test(target) ? `[${words}](${target.replace(/[()\s]/g, encodeURIComponent)})` : words;
    }
    return ["ins", "smartTag", "sdt", "sdtContent"].includes(child.name) ? inline(child) : "";
  }).join("").replace(/(\*\*|~~)\1/g, "");

  const counts = [];
  const taskOf = (words, box) => `[${box[1] === "☐" ? " " : "x"}] ${words.slice(box[0].length)}`;
  function paragraph(element) {
    const settings = childOf(element, "pPr");
    const styleId = childOf(settings, "pStyle")?.attributes.val || "";
    const style = styles.get(styleId) || { name: styleId.toLowerCase(), level: "" };
    const words = inline(element).trim();
    if (!words) {
      return "";
    }
    const level = style.name === "title" ? 1 : Number(style.name.match(/^heading ?(\d)/)?.[1]
      || (style.level !== "" ? Number(style.level) + 1 : 0));
    if (level) {
      return `${"#".repeat(Math.min(level, 6))} ${words.replace(/\*\*/g, "").replace(/\\\n/g, " ")}`;
    }
    // Word itself, Google and our own export write a task as a line that begins with a box.
    const box = words.match(/^\s*([☐☑☒])\s*/);
    const list = childOf(settings, "numPr");
    if (list) {
      const depth = Math.min(Number(childOf(list, "ilvl")?.attributes.val) || 0, 8);
      const levels = childrenNamed(numbers.get(childOf(list, "numId")?.attributes.val), "lvl");
      const format = childOf(levels[depth], "numFmt")?.attributes.val;
      const isPlain = !format || format === "bullet" || box;
      counts.length = depth + 1;
      counts[depth] = isPlain ? 0 : (counts[depth] || 0) + 1;
      return `${"   ".repeat(depth)}${isPlain ? "-" : `${counts[depth]}.`} ${box ? taskOf(words, box) : words}`;
    }
    counts.length = 0;
    if (box) {
      const depth = Math.max(0, Math.min(Math.round((Number(childOf(settings, "ind")?.attributes.left) || 0) / 400) - 1, 8));
      return `${"   ".repeat(depth)}- ${taskOf(words, box)}`;
    }
    return /quote/.test(style.name) ? `> ${words}` : words;
  }

  function table(element) {
    const rows = childrenNamed(element, "tr").map((row, number) => childrenNamed(row, "tc")
      .map(cell => allNamed(cell, "p").map(paragraph).filter(Boolean).join("<br>").replace(/\|/g, "\\|").replace(/\\?\n/g, "<br>"))
      .map(cell => (number ? cell : cell.replace(/^\*\*([^*]*)\*\*$/, "$1"))));
    const width = Math.max(1, ...rows.map(row => row.length));
    const line = cells => `| ${Array.from({ length: width }, (_, index) => cells[index] || "").join(" | ")} |`;
    return rows.length ? [line(rows[0]), `|${"---|".repeat(width)}`, ...rows.slice(1).map(line)].join("\n") : "";
  }

  const blocks = [];
  const walk = root => elementsOf(root).forEach(child => {
    guard.checkTime();
    if (child.name === "p") {
      blocks.push(paragraph(child));
    } else if (child.name === "tbl") {
      blocks.push(table(child));
    } else if (["sdt", "sdtContent"].includes(child.name)) {
      walk(child);
    }
  });
  walk(body);
  const isItem = block => /^\s*(-|\d+\.) /.test(block);
  const kept = blocks.filter(Boolean);
  const markdown = kept.map((block, index) => `${index ? (isItem(block) && isItem(kept[index - 1]) ? "\n" : "\n\n") : ""}${block}`)
    .join("");
  const found = [];
  for (const [name, file] of pictures) {
    found.push({ name, bytes: await file.read() });
  }
  return { text: `${markdown}\n`, pictures: found };
}
