// A PowerPoint file becomes slides: words with their size and colour, shapes, pictures, tables, notes of the speaker. Works in the page and
// in the service. What a slide here cannot (effects, charts, films) is left out and named in `missed`.
import { allNodes, nodeOf, nodesOf, parseXml, wordsOf } from "./xml.mjs";
import { SLIDE } from "./deck_slides.mjs";
import { unzip } from "./zip.mjs";

const POINTS_WIDE = 914400 / 72;
const PICTURE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
const FORMS = { rect: "rectangle", roundRect: "rounded", ellipse: "ellipse", diamond: "diamond", triangle: "triangle",
  rtTriangle: "triangle",
  parallelogram: "parallelogram", hexagon: "hexagon", star5: "star", cloud: "cloud" };
const ALIGN = { ctr: "center", r: "right" };
const ANCHOR = { ctr: "middle", b: "bottom" };
const USUAL_SIZE = { title: 44, ctrTitle: 60, subTitle: 24, body: 28 };
const MOST_SLIDES = 300;

const folderOf = name => name.slice(0, name.lastIndexOf("/") + 1);
function pathFrom(folder, target) {
  const parts = target.startsWith("/") ? [] : folder.split("/").filter(Boolean);
  target.split("/").forEach(part => (part === ".." ? parts.pop() : part && part !== "." && parts.push(part)));
  return parts.join("/");
}

async function reader(bytes) {
  const files = await unzip(bytes);
  const known = new Map();
  const xml = async name => {
    if (!known.has(name)) {
      const file = files.get(name);
      known.set(name, file ? parseXml(await file.text()) : null);
    }
    return known.get(name);
  };
  // id -> { type (the last word of the address), path }
  const links = async name => new Map(allNodes(await xml(`${folderOf(name)}_rels/${name.slice(folderOf(name).length)}.rels`),
    "Relationship")
    .map(({ attributes: { Id, Type = "", Target = "", TargetMode } }) => [Id, { type: Type.split("/").pop(),
      path: TargetMode === "External" ? "" : pathFrom(folderOf(name), Target), address: Target }]));
  return { files, xml, links };
}

// dk1, accent1 … -> #rrggbb of the theme.
function colorsOf(theme) {
  const scheme = allNodes(theme, "clrScheme")[0];
  const colors = Object.fromEntries((scheme?.children || []).filter(node => node.name).map(node => {
    const [value] = node.children.filter(child => child.name);
    return [node.name, value?.attributes.lastClr || value?.attributes.val];
  }));
  return { ...colors, tx1: colors.dk1, bg1: colors.lt1, tx2: colors.dk2, bg2: colors.lt2 };
}

function mixed(hex, share, other) {
  const part = (text, start) => parseInt(text.slice(start, start + 2), 16);
  return [0, 2, 4].map(start => Math.round(part(hex, start) * share + part(other, start) * (1 - share)).toString(16).padStart(2,
    "0")).join("");
}

function colorIn(node, colors) {
  const fill = nodeOf(node, "solidFill") || nodeOf(node, "gradFill", "gsLst", "gs");
  const [value] = (fill?.children || []).filter(child => child.name);
  let hex = value?.name === "srgbClr" ? value.attributes.val : value?.name === "schemeClr" ? colors[value.attributes.val]
    : value?.name === "sysClr" ? value.attributes.lastClr : "";
  if (!/^[0-9a-f]{6}$/i.test(hex || "")) {
    return "";
  }
  const [bright, light] = ["lumMod", "lumOff"].map(name => Number(nodeOf(value, name)?.attributes.val) / 100000);
  hex = light ? mixed(hex, 1 - light, "ffffff") : bright && bright < 1 ? mixed(hex, bright, "000000") : hex;
  return `#${hex.toLowerCase()}`;
}

const boxIn = transform => {
  const [from, size] = [nodeOf(transform, "off")?.attributes, nodeOf(transform, "ext")?.attributes];
  return from && size ? { x: Number(from.x), y: Number(from.y), width: Number(size.cx), height: Number(size.cy),
    angle: Math.round(Number(transform.attributes.rot || 0) / 60000) } : null;
};

function placeholderOf(shape) {
  const found = nodeOf(shape, "nvSpPr", "nvPr", "ph") || nodeOf(shape, "nvPicPr", "nvPr", "ph");
  return found ? { type: found.attributes.type || "body", index: found.attributes.idx || "" } : null;
}

// A place that is not written on the slide stands in its layout, then in the master.
function inherited(holder, sheets) {
  for (const sheet of sheets) {
    const shapes = allNodes(sheet, "sp");
    const same = shapes.find(shape => placeholderOf(shape)?.index === holder.index && holder.index)
      || shapes.find(shape => placeholderOf(shape)?.type === holder.type)
      || shapes.find(shape => ["title", "ctrTitle"].includes(placeholderOf(shape)?.type) && ["title", "ctrTitle"].includes(holder.type));
    const box = same && boxIn(nodeOf(same, "spPr", "xfrm"));
    if (box) {
      return { box, size: Number(allNodes(same, "defRPr")[0]?.attributes.sz) / 100 || 0,
        anchor: nodeOf(same, "txBody", "bodyPr")?.attributes.anchor };
    }
  }
  return {};
}

function wordsIn(body, colors, usual) {
  const looks = { sizes: [], bold: 0, italic: 0, letters: 0, color: "" };
  let hasBullets = false;
  let align = "";
  const lines = nodesOf(body, "p").map(paragraph => {
    const look = nodeOf(paragraph, "pPr");
    align ||= ALIGN[look?.attributes.algn] || "";
    hasBullets ||= !!(nodeOf(look, "buChar") || nodeOf(look, "buAutoNum"));
    const words = paragraph.children.map(child => {
      if (child.name === "br") {
        return "\n";
      }
      if (child.name !== "r" && child.name !== "fld") {
        return "";
      }
      const run = nodeOf(child, "rPr");
      const said = wordsOf(nodeOf(child, "t"));
      looks.sizes.push(Number(run?.attributes.sz) / 100 || usual);
      looks.bold += run?.attributes.b === "1" ? said.length : 0;
      looks.italic += run?.attributes.i === "1" ? said.length : 0;
      looks.letters += said.length;
      looks.color ||= colorIn(run, colors);
      return said;
    }).join("");
    return `${"  ".repeat(Number(look?.attributes.lvl) || 0)}${words}`;
  });
  const shrink = Number(nodeOf(body, "bodyPr", "normAutofit")?.attributes.fontScale) / 100000 || 1;
  return { text: lines.join("\n").trim(), size: Math.max(...looks.sizes, 0) * shrink || usual, align, hasBullets, color: looks.color,
    isBold: looks.bold * 2 > looks.letters, isItalic: looks.italic * 2 > looks.letters };
}

// Things of one slide in the pixels of the slide: { kind: "text" | "shape" | "picture" | "table" | "line", x, y, width, height, ... }.
async function thingsOf(file, name, scale, missed) {
  const slide = await file.xml(name);
  const links = await file.links(name);
  const byType = (map, type) => [...map.values()].find(link => link.type === type)?.path;
  const layoutName = byType(links, "slideLayout");
  const masterName = layoutName && byType(await file.links(layoutName), "slideMaster");
  const themeName = masterName && byType(await file.links(masterName), "theme");
  const sheets = [layoutName && await file.xml(layoutName), masterName && await file.xml(masterName)].filter(Boolean);
  const colors = colorsOf(themeName ? await file.xml(themeName) : null);
  const things = [];
  const put = (box, thing) => {
    const place = { x: Math.round(box.x * scale), y: Math.round(box.y * scale), width: Math.max(1, Math.round(box.width * scale)),
      height: Math.max(1, Math.round(box.height * scale)) };
    things.push({ ...place, ...(box.angle ? { angle: box.angle } : {}), ...thing });
  };
  const walk = (tree, turn) => {
    for (const node of tree?.children || []) {
      const moved = box => box && { ...box, x: turn.x + box.x * turn.wide, y: turn.y + box.y * turn.high, width: box.width * turn.wide,
        height: box.height * turn.high };
      if (node.name === "grpSp") {
        const look = nodeOf(node, "grpSpPr", "xfrm");
        const [box, from, size] = [moved(boxIn(look)), nodeOf(look, "chOff")?.attributes, nodeOf(look, "chExt")?.attributes];
        const [wide, high] = box && size ? [box.width / (Number(size.cx) || 1), box.height / (Number(size.cy) || 1)]
          : [turn.wide, turn.high];
        walk(node, box && from ? { x: box.x - Number(from.x) * wide, y: box.y - Number(from.y) * high, wide, high } : turn);
      } else if (node.name === "sp") {
        const holder = placeholderOf(node);
        if (holder && ["sldNum", "dt", "ftr"].includes(holder.type)) {
          continue;
        }
        const kept = holder ? inherited(holder, sheets) : {};
        const box = moved(boxIn(nodeOf(node, "spPr", "xfrm"))) || kept.box;
        const words = wordsIn(nodeOf(node, "txBody"), colors, kept.size || USUAL_SIZE[holder?.type] || 18);
        const look = nodeOf(node, "spPr");
        const fill = nodeOf(look, "noFill") ? "" : colorIn(look, colors) || (nodeOf(node, "style", "fillRef")?.attributes.idx > 0
          ? colorIn({ children: [{ name: "solidFill", children: nodeOf(node, "style", "fillRef").children }] }, colors) : "");
        const edge = nodeOf(look, "ln") && !nodeOf(look, "ln", "noFill") ? colorIn(nodeOf(look, "ln"), colors) : "";
        const letters = { text: words.text, textSize: Math.max(6, Math.round(words.size * POINTS_WIDE * scale)),
          ...(words.isBold ? { bold: true }
          : {}), ...(words.isItalic ? { italic: true } : {}), ...(words.align ? { align: words.align } : {}) };
        if (box && (fill || edge)) {
          put(box, { kind: "shape", shape: FORMS[nodeOf(look, "prstGeom")?.attributes.prst] || "rectangle", ...letters,
            ...(fill ? { color: fill } : { color: "white", opacity: 1 }), ...(edge ? { strokeColor: edge } : { stroke: "none" }),
            ...(words.color ? { textColor: words.color } : {}) });
        } else if (box && words.text) {
          const isList = words.hasBullets || (holder && ["body", ""].includes(holder.type) && words.text.includes("\n"));
          put(box, { kind: "text", ...letters, ...(words.color ? { color: words.color } : {}), ...(isList ? { bullets: "dot" } : {}),
            valign: ANCHOR[nodeOf(node, "txBody", "bodyPr")?.attributes.anchor || kept.anchor] || "top",
            isTitle: ["title", "ctrTitle"].includes(holder?.type) });
        }
      } else if (node.name === "pic") {
        const box = moved(boxIn(nodeOf(node, "spPr", "xfrm")));
        const path = links.get(allNodes(node, "blip")[0]?.attributes.embed)?.path || "";
        const type = PICTURE_TYPES[path.split(".").pop().toLowerCase()];
        if (box && type && file.files.has(path)) {
          put(box, { kind: "picture", path, type });
        } else {
          missed.add(allNodes(node, "videoFile").length ? "видео" : "картинки, которых браузер не показывает (EMF, TIFF)");
        }
      } else if (node.name === "graphicFrame") {
        const box = moved(boxIn(nodeOf(node, "xfrm")));
        const [table] = allNodes(node, "tbl");
        if (box && table) {
          put(box, { kind: "table", rows: nodesOf(table, "tr").map(row => nodesOf(row,
            "tc").map(cell => nodesOf(nodeOf(cell, "txBody"), "p")
            .map(paragraph => allNodes(paragraph, "t").map(wordsOf).join("")).join("\n"))) });
        } else {
          missed.add(allNodes(node, "chart").length ? "графики" : "схемы SmartArt");
        }
      } else if (node.name === "cxnSp") {
        const transform = nodeOf(node, "spPr", "xfrm");
        const box = moved(boxIn(transform));
        const isFlipped = (transform?.attributes.flipV === "1") !== (transform?.attributes.flipH === "1");
        const ends = nodeOf(node, "spPr", "ln");
        if (box) {
          put(box, { kind: "line", isFlipped, color: colorIn(ends, colors), hasArrow: !!nodeOf(ends, "tailEnd")
            && nodeOf(ends, "tailEnd").attributes.type !== "none" });
        }
      } else if (node.name === "AlternateContent") {
        walk(nodeOf(node, "Fallback") || nodeOf(node, "Choice"), turn);
      }
    }
  };
  walk(allNodes(slide, "spTree")[0], { x: 0, y: 0, wide: 1, high: 1 });
  const notesName = byType(links, "notesSlide");
  const notes = notesName ? allNodes(await file.xml(notesName), "sp").filter(shape => placeholderOf(shape)?.type === "body")
    .map(shape => wordsIn(nodeOf(shape, "txBody"), colors, 12).text).join("\n").trim() : "";
  const back = colorIn(allNodes(slide, "bgPr")[0], colors);
  return { things, notes, isHidden: slide.children.some(node => node.attributes?.show === "0"), ...(back ? { color: back } : {}) };
}

// -> { width, height, slides: [{ title, notes, isHidden, color, things }], missed }. A picture has `file`: { type, bytes, name }.
export async function readPptx(bytes) {
  const file = await reader(bytes);
  const main = "ppt/presentation.xml";
  const show = await file.xml(main);
  if (!show) {
    throw new Error("это не презентация PowerPoint (.pptx)");
  }
  const size = allNodes(show, "sldSz")[0]?.attributes || { cx: 12192000, cy: 6858000 };
  const scale = SLIDE.width / Number(size.cx);
  const links = await file.links(main);
  const missed = new Set();
  const names = allNodes(show, "sldId").map(node => links.get(Object.entries(node.attributes).find(([,
    value]) => links.has(value))?.[1])?.path)
    .filter(name => name && file.files.has(name));
  if (!names.length) {
    throw new Error("в этой презентации нет слайдов");
  }
  if (names.length > MOST_SLIDES) {
    missed.add(`слайды после ${MOST_SLIDES}-го`);
  }
  const pictures = new Map();
  const slides = [];
  for (const name of names.slice(0, MOST_SLIDES)) {
    const slide = await thingsOf(file, name, scale, missed);
    for (const thing of slide.things.filter(entry => entry.kind === "picture")) {
      if (!pictures.has(thing.path)) {
        pictures.set(thing.path, { type: thing.type, bytes: await file.files.get(thing.path).bytes(), name: thing.path.split("/").pop() });
      }
      thing.file = pictures.get(thing.path);
    }
    slides.push({ ...slide, title: (slide.things.find(thing => thing.isTitle)?.text || "").split("\n")[0].slice(0, 200) });
  }
  return { width: SLIDE.width, height: Math.round(Number(size.cy) * scale), slides, missed: [...missed] };
}
