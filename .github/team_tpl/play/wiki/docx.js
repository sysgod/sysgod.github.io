// A Word file as Markdown: headings, lists, bold and italic, links, tables, pictures. The rest of its look is left behind.
import { escapeMarkdown } from "./html_reader.js";
import { readZip } from "./zip.js";

const nameOf = element => element.localName;
const attribute = (element, name) => element?.getAttribute(`w:${name}`) ?? element?.getAttribute(name) ?? "";
const childOf = (element, name) => [...(element?.children || [])].find(child => nameOf(child) === name);
const isOn = element => !!element && !["0", "false", "none"].includes(attribute(element, "val"));

export async function docxToMarkdown(bytes) {
  const files = readZip(bytes);
  const text = async name => {
    const file = files.find(entry => entry.name === name);
    return file ? new DOMParser().parseFromString(new TextDecoder().decode(await file.read()), "application/xml") : null;
  };
  const documentXml = await text("word/document.xml");
  if (!documentXml || documentXml.querySelector("parsererror")) {
    throw new Error("В файле нет текста Word");
  }
  const all = (root, name) => [...(root ? root.getElementsByTagNameNS("*", name) : [])];
  const links = new Map(all(await text("word/_rels/document.xml.rels"), "Relationship")
    .map(entry => [entry.getAttribute("Id"), entry.getAttribute("Target")]));
  const styles = new Map(all(await text("word/styles.xml"), "style").map(style => [attribute(style, "styleId"),
    { name: attribute(childOf(style, "name"), "val").toLowerCase(),
      level: attribute(childOf(childOf(style, "pPr"), "outlineLvl"), "val") }]));
  const numbering = await text("word/numbering.xml");
  const abstracts = new Map(all(numbering, "abstractNum").map(entry => [attribute(entry, "abstractNumId"), entry]));
  const numbers = new Map(all(numbering, "num").map(entry => [attribute(entry, "numId"),
    abstracts.get(attribute(childOf(entry, "abstractNumId"), "val"))]));
  const pictures = [];

  function runText(run) {
    const look = childOf(run, "rPr");
    const words = [...run.children].map(child => {
      switch (nameOf(child)) {
        case "t": return escapeMarkdown(child.textContent);
        case "tab": return " ";
        case "br": return "\\\n";
        case "drawing": {
          const target = links.get(all(child, "blip")[0]?.getAttribute("r:embed"));
          if (target) {
            pictures.push(`word/${target}`);
            return `![](word/${target})`;
          }
          return "";
        }
        default: return "";
      }
    }).join("");
    if (!words.trim()) {
      return words;
    }
    const marks = [isOn(childOf(look, "b")) ? "**" : "", isOn(childOf(look, "i")) ? "*" : "", isOn(childOf(look, "strike")) ? "~~" : ""]
      .join("");
    const [, lead, inner, trail] = words.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return marks ? `${lead}${marks}${inner}${[...marks.match(/\*\*|\*|~~/g)].reverse().join("")}${trail}` : words;
  }

  const inline = element => [...element.children].map(child => {
    if (nameOf(child) === "r") {
      return runText(child);
    }
    if (nameOf(child) === "hyperlink") {
      const target = links.get(child.getAttribute("r:id"));
      const words = inline(child);
      return target && /^(https?|mailto):/i.test(target) ? `[${words}](${target})` : words;
    }
    return ["ins", "smartTag", "sdt", "sdtContent"].includes(nameOf(child)) ? inline(child) : "";
  }).join("").replace(/(\*\*|~~)\1/g, "");

  function paragraph(element) {
    const settings = childOf(element, "pPr");
    const styleId = attribute(childOf(settings, "pStyle"), "val") || "";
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
    const list = childOf(settings, "numPr");
    if (list) {
      const depth = Number(attribute(childOf(list, "ilvl"), "val") || 0);
      const levels = all(numbers.get(attribute(childOf(list, "numId"), "val")), "lvl");
      const format = attribute(childOf(levels[depth], "numFmt"), "val");
      return `${"   ".repeat(depth)}${!format || format === "bullet" ? "-" : "1."} ${words}`;
    }
    return /quote/.test(style.name) ? `> ${words}` : words;
  }

  function table(element) {
    const rows = [...element.children].filter(child => nameOf(child) === "tr")
      .map(row => [...row.children].filter(child => nameOf(child) === "tc")
      .map(cell => all(cell, "p").map(paragraph).filter(Boolean).join("<br>").replace(/\|/g, "\\|").replace(/\\?\n/g, "<br>")));
    const width = Math.max(1, ...rows.map(row => row.length));
    const line = cells => `| ${Array.from({ length: width }, (_, index) => cells[index] || "").join(" | ")} |`;
    return rows.length ? [line(rows[0]), `|${"---|".repeat(width)}`, ...rows.slice(1).map(line)].join("\n") : "";
  }

  const blocks = [];
  const walk = root => [...root.children].forEach(child => {
    if (nameOf(child) === "p") {
      blocks.push(paragraph(child));
    } else if (nameOf(child) === "tbl") {
      blocks.push(table(child));
    } else if (["sdt", "sdtContent"].includes(nameOf(child))) {
      walk(child);
    }
  });
  walk(all(documentXml, "body")[0]);
  const isItem = block => /^\s*(-|1\.) /.test(block);
  const kept = blocks.filter(Boolean);
  const markdown = kept.map((block, index) => `${index ? (isItem(block) && isItem(kept[index - 1]) ? "\n" : "\n\n") : ""}${block}`)
    .join("");
  return { text: `${markdown}\n`, pictures: await Promise.all([...new Set(pictures)].map(async name => ({ name,
    bytes: await files.find(entry => entry.name === name)?.read() }))) };
}
