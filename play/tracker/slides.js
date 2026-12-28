// A PowerPoint file made in the browser (spec TR-04): title pages, lists and tables with real text, so it can be edited. No packages.
import { raw } from "tracker/base";

const encoder = new TextEncoder();
const EMU = 12700;
const WIDTH = 960;
const HEIGHT = 540;
const LINES_ON_SLIDE = 13;
const SIGNS_IN_LINE = 78;
const ROWS_ON_SLIDE = 11;
const NAMESPACES = "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\""
  + " xmlns:p=\"http://schemas.openxmlformats.org/presentationml/2006/main\"";
const HEAD = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";
const RELATION = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CONTENT = "application/vnd.openxmlformats-officedocument.presentationml";
const COLOURS = { good: "0A7A1F", risk: "96600C", bad: "C93434" };

// XML 1.0 forbids most control signs; one of them in a title would make the whole file unreadable.
const clean = text => String(text ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").toWellFormed();
const escapeXml = text => clean(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------------------------------------------------------------- zip without compression

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let i = 0; i < 8; i++) {
    value = value & 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function checksum(bytes) {
  let sum = 0xFFFFFFFF;
  for (const byte of bytes) {
    sum = CRC_TABLE[(sum ^ byte) & 255] ^ (sum >>> 8);
  }
  return (sum ^ 0xFFFFFFFF) >>> 0;
}

function record(signature, fields) {
  const view = new DataView(new ArrayBuffer(4 + fields.reduce((sum, [size]) => sum + size, 0)));
  view.setUint32(0, signature, true);
  let place = 4;
  for (const [size, value] of fields) {
    view[size === 2 ? "setUint16" : "setUint32"](place, value, true);
    place += size;
  }
  return new Uint8Array(view.buffer);
}

const UTF8_NAMES = 0x0800;
const FIRST_DAY = 0x21;

export function zip(files) {
  const parts = [];
  const index = [];
  let offset = 0;
  for (const [name, content] of files) {
    const title = encoder.encode(name);
    const bytes = typeof content === "string" ? encoder.encode(content) : content;
    const common = [[2, 20], [2, UTF8_NAMES], [2, 0], [2, 0], [2, FIRST_DAY], [4, checksum(bytes)], [4, bytes.length], [4, bytes.length],
      [2, title.length], [2, 0]];
    const head = record(0x04034B50, common);
    parts.push(head, title, bytes);
    index.push(record(0x02014B50, [[2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), title);
    offset += head.length + title.length + bytes.length;
  }
  const size = index.reduce((sum, part) => sum + part.length, 0);
  const end = record(0x06054B50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]]);
  return new Blob([...parts, ...index, end], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
}

// ---------------------------------------------------------------- shapes

const place = (x, y, width, height, tag = "a") => `<${tag}:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${width * EMU}" cy="${height * EMU}"/></${tag}:xfrm>`;
const run = (text, { size, bold = false, colour = "191919" }) => `<a:r><a:rPr lang="ru-RU" sz="${size * 100}"${bold ? " b=\"1\""
  : ""} dirty="0">`
  + `<a:solidFill><a:srgbClr val="${colour}"/></a:solidFill></a:rPr><a:t>${escapeXml(text)}</a:t></a:r>`;
const paragraph = (text, look, isPoint) => `<a:p>${isPoint
  ? "<a:pPr marL=\"228600\" indent=\"-228600\"><a:spcAft><a:spcPts val=\"500\"/></a:spcAft><a:buFont typeface=\"Arial\"/><a:buChar char=\"•\"/></a:pPr>" : ""}`
  + `${run(text, look)}</a:p>`;

function textBox(id, box, lines, look, { isPoint = false, holder = "" } = {}) {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr>${holder ? "<a:spLocks noGrp=\"1\"/>"
    : ""}</p:cNvSpPr><p:nvPr>${holder ? `<p:ph type="${holder}"/>` : ""}</p:nvPr></p:nvSpPr>`
    + `<p:spPr>${place(...box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>`
    + `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>${lines.map(line => paragraph(line, look, isPoint)).join("")}</p:txBody></p:sp>`;
}

const mark = (id, box, colour) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Mark ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${place(...box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
  + `<a:solidFill><a:srgbClr val="${colour}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ru-RU"/></a:p></p:txBody></p:sp>`;

function tableShape(id, { head, rows }) {
  const width = WIDTH - 100;
  const first = head.length > 2 ? 0.34 : 0.5;
  const widths = head.map((_, index) => Math.round(width * (index ? (1 - first) / (head.length - 1) : first)) * EMU);
  const cell = (text, isHead) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${paragraph(text, { size: 13, bold: isHead,
    colour: isHead ? "FFFFFF" : "191919" })}</a:txBody>`
    + `<a:tcPr anchor="ctr"><a:solidFill><a:srgbClr val="${isHead ? "1F6FC9" : "F4F5F7"}"/></a:solidFill></a:tcPr></a:tc>`;
  const line = (cells, isHead) => `<a:tr h="${32 * EMU}">${head.map((_, index) => cell(cells[index] ?? "", isHead)).join("")}</a:tr>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>`
    + `${place(50, 104, width, 32 * (rows.length + 1),
    "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/>`
    + `<a:tblGrid>${widths.map(value => `<a:gridCol w="${value}"/>`).join("")}</a:tblGrid>${line(head, true)}${rows.map(row => line(row,
      false)).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

const TREE = "<p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"0\" cy=\"0\"/><a:chOff x=\"0\" y=\"0\"/>"
  + "<a:chExt cx=\"0\" cy=\"0\"/></a:xfrm></p:grpSpPr>";

function slideXml(slide) {
  const colour = COLOURS[slide.health] || "1F6FC9";
  const shapes = slide.isCover ? [mark(4, [0, 0, 18, HEIGHT], colour), textBox(2, [70, 170, 820, 110], [slide.title],
    { size: 40, bold: true }, { holder: "title" }),
    textBox(3, [70, 290, 820, 120], slide.lines || [], { size: 20, colour: "5C6470" })]
    : [mark(4, [0, 0, 18, HEIGHT], colour), textBox(2, [50, 34, 860, 50], [slide.title], { size: 26, bold: true }, { holder: "title" }),
      ...(slide.table ? [tableShape(3, slide.table)] : [textBox(3, [50, 104, 860, 390], slide.lines, { size: 17 }, { isPoint: true })])];
  return `${HEAD}<p:sld ${NAMESPACES}><p:cSld><p:spTree>${TREE}${shapes.join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

// A long list goes on to the next slide: nothing is cut off and nothing runs over the edge.
function paginate(slide) {
  if (slide.isCover) {
    return [slide];
  }
  const pages = [];
  if (slide.table) {
    for (let start = 0; start < Math.max(slide.table.rows.length, 1); start += ROWS_ON_SLIDE) {
      pages.push({ ...slide, table: { ...slide.table, rows: slide.table.rows.slice(start, start + ROWS_ON_SLIDE) } });
    }
  } else {
    let used = LINES_ON_SLIDE;
    for (const line of slide.lines) {
      const size = Math.ceil(Math.max(line.length, 1) / SIGNS_IN_LINE);
      if (used + size > LINES_ON_SLIDE) {
        pages.push({ ...slide, lines: [] });
        used = 0;
      }
      pages.at(-1).lines.push(line);
      used += size;
    }
  }
  return pages.map((page, index) => index ? { ...page, title: `${page.title} (${index + 1})` } : page);
}

// ---------------------------------------------------------------- the parts every file needs

const relations = list => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([type,
  target], index) =>
  `<Relationship Id="rId${index + 1}" Type="${RELATION}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
const PALETTE = { dk1: "191919", lt1: "FFFFFF", dk2: "2D3036", lt2: "F4F5F7", accent1: "257DE0", accent2: "F47230", accent3: "00B894",
  accent4: "F2A600", accent5: "EE7FAC", accent6: "008A17",
  hlink: "1F6FC9", folHlink: "6D45C4" };
const FILL = "<a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill>";
const FONT = "<a:latin typeface=\"Segoe UI\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/>";
const THEME = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Studio"><a:themeElements><a:clrScheme name="Studio">${Object.entries(PALETTE).map(([name, colour]) =>
  `<a:${name}><a:srgbClr val="${colour}"/></a:${name}>`).join("")}</a:clrScheme><a:fontScheme name="Studio"><a:majorFont>${FONT}</a:majorFont><a:minorFont>${FONT}</a:minorFont></a:fontScheme>`
  + `<a:fmtScheme name="Studio"><a:fillStyleLst>${FILL.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="9525">${FILL}</a:ln>`.repeat(3)}</a:lnStyleLst>`
  + `<a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${FILL.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const MASTER = `${HEAD}<p:sldMaster ${NAMESPACES}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${TREE}</p:spTree></p:cSld>`
  + "<p:clrMap bg1=\"lt1\" tx1=\"dk1\" bg2=\"lt2\" tx2=\"dk2\" accent1=\"accent1\" accent2=\"accent2\" accent3=\"accent3\" accent4=\"accent4\" accent5=\"accent5\" accent6=\"accent6\" hlink=\"hlink\""
  + " folHlink=\"folHlink\"/><p:sldLayoutIdLst><p:sldLayoutId id=\"2147483649\" r:id=\"rId1\"/></p:sldLayoutIdLst></p:sldMaster>";
const LAYOUT = `${HEAD}<p:sldLayout ${NAMESPACES} type="titleOnly" preserve="1"><p:cSld name="Title"><p:spTree>${TREE}${textBox(2,
  [50, 34, 860, 50], ["Заголовок"], { size: 26, bold: true }, { holder: "title" })}`
  + "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>";

// slides: { title, isCover, lines: [text] } or { title, table: { head: [text], rows: [[text]] } }; `health` colours the edge.
export function presentation(given) {
  const slides = given.flatMap(paginate);
  const kinds = [["ppt/presentation.xml", "presentation.main"], ["ppt/slideMasters/slideMaster1.xml", "slideMaster"],
    ["ppt/slideLayouts/slideLayout1.xml", "slideLayout"],
    ...slides.map((_, index) => [`ppt/slides/slide${index + 1}.xml`, "slide"])];
  const types = `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
    + `<Default Extension="xml" ContentType="application/xml"/>${kinds.map(([name,
    kind]) => `<Override PartName="/${name}" ContentType="${CONTENT}.${kind}+xml"/>`).join("")}`
    + "<Override PartName=\"/ppt/theme/theme1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.theme+xml\"/></Types>";
  const main = `${HEAD}<p:presentation ${NAMESPACES}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, index) =>
    `<p:sldId id="${256 + index}" r:id="rId${index
    + 3}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${WIDTH * EMU}" cy="${HEIGHT * EMU}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
  return zip([
    ["[Content_Types].xml", types],
    ["_rels/.rels", relations([["officeDocument", "ppt/presentation.xml"]])],
    ["ppt/presentation.xml", main],
    ["ppt/_rels/presentation.xml.rels", relations([["slideMaster", "slideMasters/slideMaster1.xml"], ["theme", "theme/theme1.xml"],
      ...slides.map((_, index) => ["slide", `slides/slide${index + 1}.xml`])])],
    ["ppt/theme/theme1.xml", THEME],
    ["ppt/slideMasters/slideMaster1.xml", MASTER],
    ["ppt/slideMasters/_rels/slideMaster1.xml.rels", relations([["slideLayout", "../slideLayouts/slideLayout1.xml"],
      ["theme", "../theme/theme1.xml"]])],
    ["ppt/slideLayouts/slideLayout1.xml", LAYOUT],
    ["ppt/slideLayouts/_rels/slideLayout1.xml.rels", relations([["slideMaster", "../slideMasters/slideMaster1.xml"]])],
    ...slides.flatMap((slide, index) => [[`ppt/slides/slide${index + 1}.xml`, slideXml(slide)],
      [`ppt/slides/_rels/slide${index + 1}.xml.rels`, relations([["slideLayout", "../slideLayouts/slideLayout1.xml"]])]]),
  ]);
}

export const slidesButton = raw("<button type=\"button\" class=\"ghost\" data-act=\"slides\">Презентация .pptx</button>");
