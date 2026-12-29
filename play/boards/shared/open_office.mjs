// Files of LibreOffice and OpenOffice: a text (.odt), a table (.ods), slides (.odp). All three are one zip with content.xml inside.
import { styleOf, textOfLetters } from "./doc_marks.mjs";
import { allNodes, nodeOf, nodesOf, parseXml } from "./xml.mjs";
import { unzip } from "./zip.mjs";

const PICTURES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
const PIXELS = { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16, px: 1 };
const [MOST_ROWS, MOST_COLUMNS, MOST_SLIDES, LONGEST_BLOCK] = [2000, 100, 300, 12000];
const SILENT = ["note", "annotation", "tracked-changes", "bookmark-start", "bookmark-end"];

const pixels = text => {
  const [, number, unit] = /^(-?[\d.]+)(\w+)$/.exec(text || "") || [];
  return Math.round(Number(number || 0) * (PIXELS[unit] || 0));
};

// Letters with their look: bold, italic, crossed out and links; the rest of the look is not taken.
function lettersOf(node, looks, style = {}) {
  return (node.children || []).flatMap(child => {
    if (typeof child === "string") {
      const marks = styleOf(style);
      return [...child.replace(/\s+/g, " ")].map(text => ({ text, style: marks }));
    }
    if (SILENT.includes(child.name)) {
      return [];
    }
    if (child.name === "s" || child.name === "tab" || child.name === "line-break") {
      const text = { s: " ".repeat(Math.min(100, Number(child.attributes.c) || 1)), tab: "\t", "line-break": "\n" }[child.name];
      return [...text].map(letter => ({ text: letter, style: styleOf(style) }));
    }
    const { href = "", "style-name": name = "" } = child.attributes;
    const more = child.name === "a" && /^(https?:|mailto:)/i.test(href) ? { link: href } : looks.get(name) || {};
    return child.name === "frame" ? [] : lettersOf(child, looks, { ...style, ...more });
  });
}

const plainOf = (node, looks) => lettersOf(node, looks).map(({ text }) => text).join("").trim();

async function openFile(bytes, wanted, told) {
  const files = await unzip(bytes);
  const read = async name => (files.has(name) ? parseXml(await files.get(name).text()) : null);
  const [content, styles] = [await read("content.xml"), await read("styles.xml")];
  const body = nodeOf(content, "document-content", "body", wanted);
  if (!body) {
    throw new Error(`это не ${told}`);
  }
  const looks = new Map([...allNodes(styles, "style"), ...allNodes(content, "style")].map(style => {
    const look = nodeOf(style, "text-properties")?.attributes || {};
    return [style.attributes.name, { ...(look["font-weight"] === "bold" ? { bold: true } : {}),
      ...(look["font-style"] === "italic" ? { italic: true } : {}),
      ...(look["text-line-through-style"] && look["text-line-through-style"] !== "none" ? { strike: true } : {}) }];
  }));
  const pictureOf = async frame => {
    const name = String(nodeOf(frame, "image")?.attributes.href || "").replace(/^\.\//, "");
    const type = PICTURES[name.split(".").pop().toLowerCase()];
    return type && files.has(name) ? { type, bytes: await files.get(name).bytes(), name: name.split("/").pop() } : null;
  };
  return { body, content, styles, looks, pictureOf };
}

// A row or a cell may say "the same again, a million times": that is how an empty end of a sheet is written.
function rowsOf(table, looks, most = MOST_ROWS) {
  const rows = [];
  for (const row of allNodes(table, "table-row")) {
    const cells = [];
    for (const cell of row.children.filter(({ name }) => name === "table-cell" || name === "covered-table-cell")) {
      const text = nodesOf(cell, "p").map(line => plainOf(line, looks)).join("\n");
      const times = Math.min(MOST_COLUMNS - cells.length, Number(cell.attributes["number-columns-repeated"]) || 1);
      cells.push(...Array(Math.max(0, times)).fill(text));
    }
    while (cells.length && !cells.at(-1)) {
      cells.pop();
    }
    const times = cells.length ? Number(row.attributes["number-rows-repeated"]) || 1 : 1;
    rows.push(...Array(Math.max(0, Math.min(most - rows.length, times))).fill(cells));
  }
  while (rows.length && !rows.at(-1).length) {
    rows.pop();
  }
  const width = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  return rows.map(row => [...row, ...Array(width - row.length).fill("")]);
}

export async function readOdt(bytes) {
  const { body, looks, pictureOf, content, styles } = await openFile(bytes, "text", "документ OpenDocument (.odt)");
  const lists = new Map([...allNodes(styles, "list-style"), ...allNodes(content, "list-style")]
    .map(style => [style.attributes.name, !!nodeOf(style, "list-level-style-number")]));
  const blocks = [];
  const addWords = async (node, look) => {
    const text = textOfLetters(lettersOf(node, looks).slice(0, LONGEST_BLOCK));
    const frames = allNodes(node, "frame");
    text.trim() || !frames.length ? blocks.push({ ...look, text }) : null;
    for (const frame of frames) {
      const file = await pictureOf(frame);
      file && blocks.push({ kind: "picture", text: "", wide: pixels(frame.attributes.width), high: pixels(frame.attributes.height), file });
    }
  };
  const walk = async (node, list = null) => {
    for (const child of node.children || []) {
      if (child.name === "h") {
        await addWords(child, { kind: `h${Math.min(3, Number(child.attributes["outline-level"]) || 1)}` });
      } else if (child.name === "p") {
        await addWords(child, list ? { kind: list.isNumbered ? "number" : "bullet",
          ...(list.level ? { level: Math.min(5, list.level) } : {}) } : { kind: "p" });
      } else if (child.name === "list") {
        const known = lists.get(child.attributes["style-name"]);
        await walk(child, { level: list ? list.level + 1 : 0, isNumbered: known ?? list?.isNumbered ?? false });
      } else if (child.name === "table") {
        blocks.push({ kind: "table", text: "", rows: rowsOf(child, looks, 500) });
      } else if (["list-item", "section", "list-header", "index-body", "table-of-content"].includes(child.name)) {
        await walk(child, list);
      }
    }
  };
  await walk(body);
  return { kind: "words", blocks, missed: [] };
}

export async function readOds(bytes) {
  const { body, looks } = await openFile(bytes, "spreadsheet", "таблица OpenDocument (.ods)");
  return { kind: "sheets", sheets: nodesOf(body, "table").slice(0,
    50).map(table => ({ name: table.attributes.name || "Лист", rows: rowsOf(table, looks) })), missed: [] };
}

export async function readOdp(bytes) {
  const { body, looks, styles, pictureOf } = await openFile(bytes, "presentation", "презентация OpenDocument (.odp)");
  const page = allNodes(styles, "page-layout-properties").map(({ attributes }) => attributes).find(look => pixels(look["page-width"]) > 0)
    || {};
  const slides = [];
  for (const slide of nodesOf(body, "page").slice(0, MOST_SLIDES)) {
    const things = [];
    for (const child of slide.children.filter(({ name }) => name && name !== "notes")) {
      for (const shape of child.name === "g" ? child.children.filter(({ name }) => name) : [child]) {
        const { x, y, width, height } = shape.attributes;
        const place = { x: pixels(x), y: pixels(y), width: pixels(width), height: pixels(height) };
        const file = shape.name === "frame" ? await pictureOf(shape) : null;
        const table = nodeOf(shape, "table");
        const text = allNodes(shape, "p").map(line => plainOf(line, looks)).join("\n").trim();
        if (place.width > 0 && (file || text)) {
          things.push(file ? { kind: "picture", ...place, file } : table
            ? { kind: "table", ...place, rows: rowsOf(table, looks, 100) } : { kind: "text", ...place, text });
        }
      }
    }
    slides.push({ title: things.find(({ text }) => text)?.text.split("\n")[0] || "", things });
  }
  return { kind: "slides", width: pixels(page["page-width"]) || 1058, height: pixels(page["page-height"]) || 595, slides,
    missed: ["фигуры без слов"] };
}
