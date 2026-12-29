// Copied from Tools/Wiki/core by `node Tools/Wiki/cloud/admin.mjs shared`. Change it there.
// A Word file out of the parts of flow.mjs (spec WK-07). Shared with the page.
import { packZip } from "./pack.js";
import { pictureOf } from "./pictures.js";

const SPACES = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" "
  + "xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" "
  + "xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" "
    + "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" "
  + "xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"";
const HEAD = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";
const KIND = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const SIGNS = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" };
// Signs that XML does not allow would make Word refuse the whole file.
// eslint-disable-next-line no-control-regex
const plain = text => String(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replace(/[&<>"]/g,
  sign => SIGNS[sign]);
const TWIPS = 1440 / 25.4;
const EMU = 36000;
export const SHEETS = { A4: [210, 297], A3: [297, 420], A5: [148, 210], Letter: [215.9, 279.4] };
const MARGIN = 18;
const LEVELS = Array.from({ length: 9 }, (_, level) => level);

const STYLES = `${HEAD}<w:styles ${SPACES}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" `
  + `w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>`
  + "<w:pPrDefault><w:pPr><w:spacing w:after=\"120\" w:line=\"276\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults>"
  + "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/></w:style>"
  + [36, 30, 26, 24, 22, 22]
    .map((size, index) => `<w:style w:type="paragraph" w:styleId="Heading${index + 1}"><w:name w:val="heading ${index
    + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>`
    + `<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${index}"/></w:pPr><w:rPr><w:b/><w:sz `
      + `w:val="${size}"/></w:rPr></w:style>`).join("")
  + "<w:style w:type=\"paragraph\" w:styleId=\"Quote\"><w:name w:val=\"Quote\"/><w:basedOn w:val=\"Normal\"/></w:style>"
  + "<w:style w:type=\"character\" w:styleId=\"Hyperlink\"><w:name w:val=\"Hyperlink\"/><w:rPr><w:color w:val=\"2B6CB0\"/><w:u "
    + "w:val=\"single\"/></w:rPr></w:style></w:styles>";
const NUMBERS = `${HEAD}<w:numbering ${SPACES}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${LEVELS.map(
  level =>
  `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind `
    + `w:left="${(level + 1) * 400}" w:hanging="300"/></w:pPr></w:lvl>`).join("")}</w:abstractNum>`;
const NUMBERED = `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${LEVELS.map(level =>
  `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%${level
    + 1}."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(level + 1) * 400}" w:hanging="300"/></w:pPr></w:lvl>`)
    .join("")}</w:abstractNum>`;

// given: { title, pages: [{ anchor, parts }] }. options: { sheet, isWide, picture(target, page) -> bytes of a png or jpeg or null }
export async function writeDocx(given, options = {}) {
  const [short, long] = SHEETS[options.sheet] || SHEETS.A4;
  const [width, height] = options.isWide ? [long, short] : [short, long];
  const room = width - MARGIN * 2;
  const relations = [];
  const media = [];
  const lists = [];
  const marks = new Map();
  let drawings = 0;
  const relate = (kind, target, isOutside) => {
    relations.push(`<Relationship Id="r${relations.length + 10}" Type="${KIND}/${kind}" Target="${plain(target)}"${isOutside
      ? " TargetMode=\"External\"" : ""}/>`);
    return `r${relations.length + 9}`;
  };
  const markOf = anchor => {
    if (!marks.has(anchor)) {
      marks.set(anchor, `b${marks.size + 1}`);
    }
    return marks.get(anchor);
  };
  const bookmark = anchor =>
    (anchor ? `<w:bookmarkStart w:id="${markOf(anchor).slice(1)}" w:name="${markOf(anchor)}"/><w:bookmarkEnd w:id="${markOf(anchor)
    .slice(1)}"/>` : "");

  const runXml = run => {
    const look = `${run.link ? "<w:rStyle w:val=\"Hyperlink\"/>" : ""}${run.code
      ? "<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:cs=\"Consolas\"/>" : ""}${run.strong ? "<w:b/>" : ""}${run.em ? "<w:i/>"
      : ""}`
      + `${run.strike ? "<w:strike/>" : ""}${run.colour && !run.link ? `<w:color w:val="${run.colour}"/>` : ""}${run.underline && !run.link
        ? "<w:u w:val=\"single\"/>" : ""}`;
    const words = run.text.split("\n").map(part => (part ? `<w:t xml:space="preserve">${plain(part)}</w:t>` : "")).join("<w:br/>");
    return `<w:r>${look ? `<w:rPr>${look}</w:rPr>` : ""}${words}</w:r>`;
  };
  const runsXml = runs => runs.map(run => {
    if (!run.link) {
      return runXml(run);
    }
    return run.link.startsWith("#") ? `<w:hyperlink w:anchor="${markOf(run.link.slice(1))}">${runXml(run)}</w:hyperlink>`
      : `<w:hyperlink r:id="${relate("hyperlink", run.link, true)}">${runXml(run)}</w:hyperlink>`;
  }).join("");
  const paragraph = (inner, look = "") => `<w:p>${look ? `<w:pPr>${look}</w:pPr>` : ""}${inner}</w:p>`;

  function tableXml(part) {
    const columns = Math.max(1, ...part.rows.map(row => row.length));
    const share = Math.floor(room * TWIPS / columns);
    const line = ["top", "left", "bottom", "right", "insideH", "insideV"]
      .map(side => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BBBBBB"/>`).join("");
    return `<w:tbl><w:tblPr><w:tblW w:w="${share * columns}" `
      + `w:type="dxa"/><w:tblBorders>${line}</w:tblBorders></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${share}"/>`.repeat(
      columns)}</w:tblGrid>`
      + part.rows.map((row, index) => `<w:tr>${index === 0 && part.hasHead ? "<w:trPr><w:tblHeader/></w:trPr>"
        : ""}${Array.from({ length: columns }, (_, column) => {
        const align = part.align?.[column];
        return `<w:tc><w:tcPr><w:tcW w:w="${share}" w:type="dxa"/>${index === 0 && part.hasHead
          ? "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F1F2F4\"/>" : ""}</w:tcPr>${paragraph(runsXml(row[column] || []),
          `<w:spacing w:after="0"/>${align ? `<w:jc w:val="${align}"/>` : ""}`)}</w:tc>`;
      }).join("")}</w:tr>`).join("") + `</w:tbl>${paragraph("")}`;
  }

  async function pictureXml(part, page) {
    const bytes = await options.picture?.(part.target, page);
    const known = bytes && pictureOf(bytes);
    if (!known) {
      return options.isBare ? "" : paragraph(runsXml([{ text: `[картинка${part.alt ? `: ${part.alt}` : ""}]`, em: true }]));
    }
    media.push({ name: `word/media/p${media.length + 1}.${known.type}`, bytes });
    const id = relate("image", `media/p${media.length}.${known.type}`);
    const wide = Math.min(room, known.width * 25.4 / 96);
    const [across, down] = [Math.round(wide * EMU), Math.round(wide * known.height / known.width * EMU)];
    drawings += 1;
    return paragraph(`<w:r><w:drawing><wp:inline><wp:extent cx="${across}" cy="${down}"/><wp:docPr id="${drawings}" name="p${drawings}" `
      + `descr="${plain(part.alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`
      + `<pic:pic><pic:nvPicPr><pic:cNvPr id="${drawings}" name="p${drawings}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip `
        + `r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${across}" cy="${down}"/></a:xfrm><a:prstGeom `
        + `prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`);
  }

  let number = 0;
  async function partXml(part, page, look = "") {
    if (part.kind !== "item" || !/\d/.test(part.marker)) {
      number = part.kind === "item" && part.level > 0 ? number : 0;
    }
    switch (part.kind) {
      case "heading": return paragraph(bookmark(part.anchor && `${page.anchor}/${part.anchor}`)
        + runsXml(part.runs.map(run => ({ ...run, strong: false }))),
        `<w:pStyle w:val="Heading${part.level}"/>${look.replace(/^<w:pStyle[^>]*>/, "")}`);
      case "text": return paragraph(runsXml(part.runs), `${look}${part.level && !look ? `<w:ind w:left="${part.level * 400}"/>` : ""}`);
      case "item": {
        if (/\d/.test(part.marker) && !number) {
          lists.push(parseInt(part.marker, 10) || 1);
          number = lists.length + 1;
        }
        const isTask = "☐☑".includes(part.marker);
        return isTask ? paragraph(runsXml([{ text: `${part.marker} ` }, ...part.runs]),
          `<w:spacing w:after="40"/><w:ind w:left="${(part.level + 1) * 400}" w:hanging="300"/>`)
          : paragraph(runsXml(part.runs),
            `<w:numPr><w:ilvl w:val="${part.level}"/><w:numId w:val="${/\d/.test(part.marker) ? number
            : 1}"/></w:numPr><w:spacing w:after="40"/>`);
      }
      case "box": return (await all(part.parts, page,
        `${part.look === "quote" ? "<w:pStyle w:val=\"Quote\"/>"
        : ""}<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="${part.look === "quote" ? "999999"
        : "2B6CB0"}"/></w:pBdr>${part.look === "quote" ? ""
        : "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F4F6F9\"/>"}<w:ind w:left="240"/>`)).join("");
      case "code": return paragraph(runXml({ text: part.text, code: true }), "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F4F4F2\"/>");
      case "table": return tableXml(part);
      case "image": return pictureXml(part, page);
      case "divider": return paragraph("", "<w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:space=\"1\" w:color=\"BBBBBB\"/></w:pBdr>");
      case "contents": return part.entries.map(entry => paragraph(runsXml([{ text: entry.text, link: `#${page.anchor}/${entry.anchor}` }]),
        `<w:spacing w:after="20"/><w:ind w:left="${(entry.level - 1) * 300}"/>`)).join("");
      default: return "";
    }
  }
  async function all(parts, page, look) {
    const found = [];
    for (const part of parts) {
      found.push(await partXml(part, page, look));
    }
    return found;
  }

  const body = [];
  for (const [index, page] of given.pages.entries()) {
    body.push(index ? "<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>" : "", paragraph(bookmark(page.anchor), "<w:spacing w:after=\"0\"/>"),
      ...await all(page.parts, page));
  }
  const size = `<w:sectPr><w:pgSz w:w="${Math.round(width * TWIPS)}" w:h="${Math.round(height * TWIPS)}"${options.isWide
    ? " w:orient=\"landscape\"" : ""}/><w:pgMar ${["top", "right", "bottom", "left"]
    .map(side => `w:${side}="${Math.round(MARGIN * TWIPS)}"`).join(" ")} w:header="500" w:footer="500" w:gutter="0"/></w:sectPr>`;
  const numbers = `${NUMBERS}${NUMBERED}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${lists.map((start, index) =>
    `<w:num w:numId="${index + 2}"><w:abstractNumId w:val="1"/>`
    + `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${start}"/></w:lvlOverride></w:num>`).join("")}</w:numbering>`;
  return packZip([{ name: "[Content_Types].xml",
    text: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" `
    + `ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + "<Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default "
        + "Extension=\"jpeg\" ContentType=\"image/jpeg\"/>"
      + "<Override PartName=\"/word/document.xml\" "
        + "ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/><Override "
        + "PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>"
      + "<Override PartName=\"/word/numbering.xml\" "
        + "ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml\"/><Override "
        + "PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/></Types>" },
  { name: "_rels/.rels", text: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship `
    + `Id="r1" Type="${KIND}/officeDocument" Target="word/document.xml"/>`
      + "<Relationship Id=\"r2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" "
        + "Target=\"docProps/core.xml\"/></Relationships>" },
  { name: "docProps/core.xml",
    text: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" `
    + `xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${plain(given.title)}</dc:title></cp:coreProperties>` },
  { name: "word/document.xml", text: `${HEAD}<w:document ${SPACES}><w:body>${body.join("")}${size}</w:body></w:document>` },
  { name: "word/styles.xml", text: STYLES }, { name: "word/numbering.xml", text: numbers },
  { name: "word/_rels/document.xml.rels",
    text: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" `
    + `Type="${KIND}/styles" Target="styles.xml"/>`
      + `<Relationship Id="r2" Type="${KIND}/numbering" Target="numbering.xml"/>${relations.join("")}</Relationships>` }, ...media]);
}
