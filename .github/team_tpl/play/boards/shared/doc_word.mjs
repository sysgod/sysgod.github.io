// A Word file becomes blocks of a document: headings, lists, quotes, code, bold and links, tables, pictures. Works in the page and in the
// service. What Word can and a document here cannot (columns, headers of pages, notes) is left out and named in `missed`.
import { allNodes, nodeOf, nodesOf, parseXml, wordsOf } from "./xml.mjs";
import { styleOf, textOfLetters } from "./doc_marks.mjs";
import { unzip } from "./zip.mjs";

const EMU_PER_PIXEL = 9525;
const PICTURE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
const HIGHLIGHTS = { yellow: "yellow", green: "green", cyan: "blue", magenta: "pink", red: "red", blue: "blue" };
const LONGEST_BLOCK = 12000;
const isOn = node => !!node && !["0", "false", "none"].includes(node.attributes.val);

async function xmlOf(files, name) {
  const file = files.get(name);
  return file ? parseXml(await file.text()) : null;
}

function nearestColor(hex) {
  const [red, green, blue] = [0, 2, 4].map(start => parseInt(hex.slice(start, start + 2), 16));
  const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)];
  if (![red, green, blue].every(Number.isFinite) || most - least < 60) {
    return "";
  }
  if (most === red) {
    return green > 130 ? "orange" : blue > 130 ? "pink" : "red";
  }
  return most === green ? "green" : red > 110 ? "violet" : "blue";
}

function looksOf(run) {
  const look = nodeOf(run, "rPr");
  const color = nodeOf(look, "color")?.attributes.val || "";
  const fonts = nodeOf(look, "rFonts")?.attributes.ascii || "";
  const lines = nodeOf(look, "u");
  return { bold: isOn(nodeOf(look, "b")), italic: isOn(nodeOf(look, "i")), underline: isOn(lines), strike: isOn(nodeOf(look, "strike")),
    code: /consol|courier|mono/i.test(fonts), color: /^[0-9a-f]{6}$/i.test(color) ? nearestColor(color) : "",
    highlight: HIGHLIGHTS[nodeOf(look, "highlight")?.attributes.val] || "" };
}

function lettersOfRun(run, more) {
  const style = styleOf({ ...looksOf(run), ...more });
  const words = run.children.map(child => ({ t: () => wordsOf(child), tab: () => "\t", br: () => "\n", cr: () => "\n",
    noBreakHyphen: () => "-" })[child.name]?.() || "").join("");
  return [...words].map(text => ({ text, style }));
}

// [{ letters } | { picture }] of one paragraph.
function insideOf(paragraph, links, more = {}) {
  return paragraph.children.flatMap(child => {
    if (child.name === "r") {
      const pictures = allNodes(child, "blip").map(blip => {
        const size = allNodes(child, "extent")[0]?.attributes || {};
        return { picture: links.get(blip.attributes.embed), wide: Math.round(Number(size.cx) / EMU_PER_PIXEL) || 0,
          high: Math.round(Number(size.cy) / EMU_PER_PIXEL) || 0 };
      });
      return [{ letters: lettersOfRun(child, more) }, ...pictures];
    }
    if (child.name === "hyperlink") {
      const address = links.get(child.attributes.id) || "";
      return insideOf(child, links, /^(https?:|mailto:)/i.test(address) ? { ...more, link: address } : more);
    }
    return ["ins", "smartTag", "sdt", "sdtContent", "fldSimple"].includes(child.name) ? insideOf(child, links, more) : [];
  });
}

function kindFinder(styles, numbering) {
  const names = new Map(allNodes(styles, "style").map(style => [style.attributes.styleId, {
    name: (nodeOf(style, "name")?.attributes.val || "").toLowerCase(), numbered: nodeOf(style, "pPr", "numPr") }]));
  const abstract = new Map(allNodes(numbering, "abstractNum").map(entry => [entry.attributes.abstractNumId,
    new Map(nodesOf(entry, "lvl").map(level => [level.attributes.ilvl, nodeOf(level, "numFmt")?.attributes.val]))]));
  const lists = new Map(allNodes(numbering, "num").map(entry => [entry.attributes.numId,
    abstract.get(nodeOf(entry, "abstractNumId")?.attributes.val)]));
  return paragraph => {
    const look = nodeOf(paragraph, "pPr");
    const { name = "", numbered } = names.get(nodeOf(look, "pStyle")?.attributes.val) || {};
    const heading = name.match(/^(?:heading|заголовок) (\d)/);
    const list = nodeOf(look, "numPr") || numbered;
    const level = nodeOf(list, "ilvl")?.attributes.val || "0";
    const listId = nodeOf(list, "numId")?.attributes.val;
    if (heading || name === "title") {
      return { kind: `h${Math.min(3, Number(heading?.[1] || 1))}` };
    }
    if (listId && listId !== "0") {
      const format = lists.get(listId)?.get(level);
      return { kind: format && format !== "bullet" ? "number" : "bullet", ...(Number(level) ? { level: Math.min(5, Number(level)) } : {}) };
    }
    return { kind: /quote|цитата/.test(name) ? "quote" : /code|html preformatted|^код/.test(name) ? "code" : "p" };
  };
}

const cut = letters => Array.from({ length: Math.max(1, Math.ceil(letters.length / LONGEST_BLOCK)) },
  (_, index) => letters.slice(index * LONGEST_BLOCK, (index + 1) * LONGEST_BLOCK));

// -> { title, blocks: [{ kind, text, level } | { kind: "table", rows } | { kind: "picture", file: { type, bytes, name }, wide, high }],
// missed: [words] }
export async function readWord(bytes) {
  const files = await unzip(bytes);
  const document = await xmlOf(files, "word/document.xml");
  const body = nodeOf(document, "document", "body") || allNodes(document, "body")[0];
  if (!body) {
    throw new Error("Это не документ Word (.docx)");
  }
  const kindOf = kindFinder(await xmlOf(files, "word/styles.xml"), await xmlOf(files, "word/numbering.xml"));
  const links = new Map(allNodes(await xmlOf(files, "word/_rels/document.xml.rels"), "Relationship")
    .map(({ attributes }) => [attributes.Id, attributes.Target]));
  const blocks = [];
  const missed = new Set();
  const addPicture = async ({ picture, wide, high }) => {
    const name = String(picture || "").replace(/^\/?(word\/)?/, "word/");
    const type = PICTURE_TYPES[name.split(".").pop().toLowerCase()];
    const file = files.get(name);
    if (!file || !type) {
      missed.add("картинка незнакомого вида");
      return;
    }
    blocks.push({ kind: "picture", text: "", wide, high, file: { type, bytes: await file.bytes(), name: name.split("/").pop() } });
  };
  const addParagraph = async paragraph => {
    const kind = kindOf(paragraph);
    const parts = insideOf(paragraph, links);
    const letters = parts.flatMap(part => part.letters || []);
    const pictures = parts.filter(part => "picture" in part);
    const last = blocks[blocks.length - 1];
    if (kind.kind === "code" && last?.kind === "code") {
      last.text += `\n${textOfLetters(letters.map(({ text }) => ({ text, style: "" })))}`;
    } else if (letters.length || !pictures.length) {
      cut(letters).forEach(piece => blocks.push({ ...kind, text: textOfLetters(piece) }));
    }
    for (const picture of pictures) {
      await addPicture(picture);
    }
  };
  const walk = async nodes => {
    for (const node of nodes) {
      if (node.name === "p") {
        await addParagraph(node);
      } else if (node.name === "tbl") {
        blocks.push({ kind: "table", text: "", rows: nodesOf(node, "tr").map(row => nodesOf(row, "tc")
          .map(cell => allNodes(cell, "p").map(line => allNodes(line, "t").map(wordsOf).join("")).join("\n"))) });
      } else if (["sdt", "sdtContent", "ins"].includes(node.name)) {
        await walk(node.children);
      }
    }
  };
  await walk(body.children);
  // Word keeps empty paragraphs for air; the document has its own.
  const kept = blocks.filter((block, index) => block.kind !== "p" || block.text || (index && blocks[index - 1].text
    && index < blocks.length - 1 && blocks[index + 1].kind === "p" && blocks[index + 1].text));
  if (allNodes(document, "footnoteReference").length) {
    missed.add("сноски");
  }
  if (allNodes(document, "del").length) {
    missed.add("вычеркнутое в правках");
  }
  return { blocks: kept.filter(block => block.kind !== "p" || block.text), missed: [...missed] };
}
