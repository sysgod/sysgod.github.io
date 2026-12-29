// An answer of the assistant as a finished file: Word, PDF, a show for PowerPoint. Made in the browser, nothing goes anywhere (SK-02
// «ag-make-file»).
import { writeDocx } from "./docxwrite.js";
import { flowOf } from "./flow.js";
import { packZip } from "./pack.js";
import { writePdf } from "./pdfwrite.js";
import { paperTools } from "./takeout.js";
import { saveFile } from "./transfer.js";

const OFFICE = "application/vnd.openxmlformats-officedocument";
const TYPES = { docx: `${OFFICE}.wordprocessingml.document`, pdf: "application/pdf", pptx: `${OFFICE}.presentationml.presentation` };
const RELATION = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const SPACES = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${
  RELATION}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
const HEAD = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";
const WIDTH = 12192000;
const HEIGHT = 6858000;
const LINES_ON_SLIDE = 9;
const plain = text => text.replace(/[&<>"]/g, sign => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[sign])
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const bare = text => text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|~~|`/g, "").replace(/\s*\[\d{1,3}\]/g, "").trim();

// Slides are parted by --- or, without it, by headings. A long one goes on to the next slide.
export function slidesFrom(title, markdown) {
  const slides = [];
  const open = heading => slides.push({ title: heading, lines: [] });
  for (const line of markdown.replace(/\r/g, "").split("\n")) {
    const heading = line.match(/^#{1,3}\s+(.*)$/);
    const last = slides.at(-1);
    if (heading && last && !last.title && !last.lines.length) {
      last.title = bare(heading[1]);
    } else if (heading) {
      open(bare(heading[1]));
    } else if (/^\s*---+\s*$/.test(line)) {
      open("");
    } else if (line.trim() && !/^\s*(```|\|?\s*:?-{2,})/.test(line)) {
      last || open(title);
      if (slides.at(-1).lines.length >= LINES_ON_SLIDE) {
        open(slides.at(-1).title);
      }
      const words = bare(line.includes("|") ? line.replace(/^\s*\||\|\s*$/g, "").split("|").map(cell => cell.trim()).join("   ")
        : line.replace(/^\s*(?:[-*+>]|\d+[.)])\s+(?:\[[ xX]\]\s*)?/, ""));
      words && slides.at(-1).lines.push(words);
    }
  }
  return slides.filter(slide => slide.title || slide.lines.length);
}

const shape = (id, name, [x, y, width, height],
  paragraphs) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${
    x}" y="${y}"/>`
  + `<a:ext cx="${width}" cy="${
    height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
const words = (text, size, isBold, mark = "") => `<a:p>${mark}<a:r><a:rPr lang="ru-RU" sz="${size}"${isBold ? " b=\"1\""
  : ""}/><a:t>${plain(text)}</a:t></a:r></a:p>`;
const EMPTY_TREE = "<p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>";
const BULLET = "<a:pPr marL=\"342900\" indent=\"-342900\"><a:spcAft><a:spcPts val=\"900\"/></a:spcAft><a:buChar char=\"•\"/></a:pPr>";

const slideXml = ({ title, lines }) => `${HEAD}<p:sld ${SPACES}><p:cSld><p:spTree>${EMPTY_TREE}${shape(2,
  "Заголовок", [700000, 420000, WIDTH - 1400000, 1100000], words(title || " ", 3600, true))}${
  lines.length ? shape(3, "Текст", [700000, 1650000, WIDTH - 1400000, HEIGHT - 2100000],
    lines.map(line => words(line, 2000, false, BULLET)).join(""))
      : ""}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;

const colour = (name, value) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`;
const THEME = `${HEAD}<a:theme ${SPACES} name="Студия"><a:themeElements><a:clrScheme name="Студия">${[["dk1", "191919"], ["lt1", "FFFFFF"],
  ["dk2", "2D3036"], ["lt2", "ECEEF2"], ["accent1", "1F6FC9"], ["accent2", "0A7A1F"],
  ["accent3", "96600C"], ["accent4", "C93434"], ["accent5", "6B4FBB"], ["accent6", "0B7A75"], ["hlink", "1F6FC9"], ["folHlink",
    "6B4FBB"]].map(([name, value]) => colour(name, value)).join("")}</a:clrScheme>`
  + `<a:fontScheme name="Студия">${["majorFont", "minorFont"]
    .map(name => `<a:${name}><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:${name}>`)
      .join("")}</a:fontScheme><a:fmtScheme name="Студия">`
  + `<a:fillStyleLst>${"<a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill>"
    .repeat(3)}</a:fillStyleLst><a:lnStyleLst>${"<a:ln w=\"6350\"><a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill></a:ln>"
      .repeat(3)}</a:lnStyleLst>`
  + `<a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>"
    .repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${"<a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill>"
      .repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const MAP = "bg1=\"lt1\" tx1=\"dk1\" bg2=\"lt2\" tx2=\"dk2\" accent1=\"accent1\" accent2=\"accent2\" accent3=\"accent3\" "
  + "accent4=\"accent4\" accent5=\"accent5\" accent6=\"accent6\" hlink=\"hlink\" folHlink=\"folHlink\"";
const relations = list => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, kind,
  target]) => `<Relationship Id="${id}" Type="${RELATION}/${kind}" Target="${target}"/>`).join("")}</Relationships>`;
const part = (name, kind) => `<Override PartName="${name}" ContentType="${OFFICE}.${kind}+xml"/>`;

export async function writePptx(slides) {
  const numbers = slides.map((_, index) => index + 1);
  const files = {
    "[Content_Types].xml": `${
      HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${
      part("/ppt/presentation.xml", "presentationml.presentation.main")}${part("/ppt/slideMasters/slideMaster1.xml",
        "presentationml.slideMaster")}${part("/ppt/slideLayouts/slideLayout1.xml", "presentationml.slideLayout")}${
      part("/ppt/theme/theme1.xml", "theme")}${numbers.map(number => part(`/ppt/slides/slide${number}.xml`, "presentationml.slide"))
        .join("")}</Types>`,
    "_rels/.rels": relations([["r1", "officeDocument", "ppt/presentation.xml"]]),
    "ppt/presentation.xml": `${HEAD}<p:presentation ${
      SPACES}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="m1"/></p:sldMasterIdLst><p:sldIdLst>${numbers
        .map(number => `<p:sldId id="${255 + number}" r:id="s${number}"/>`).join("")}</p:sldIdLst>`
      + `<p:sldSz cx="${WIDTH}" cy="${HEIGHT}"/><p:notesSz cx="${HEIGHT}" cy="${WIDTH}"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": relations([["m1", "slideMaster", "slideMasters/slideMaster1.xml"],
      ...numbers.map(number => [`s${number}`, "slide", `slides/slide${number}.xml`])]),
    "ppt/slideMasters/slideMaster1.xml": `${HEAD}<p:sldMaster ${
      SPACES}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${
        EMPTY_TREE}</p:spTree></p:cSld><p:clrMap ${MAP}/><p:sldLayoutIdLst>`
      + "<p:sldLayoutId id=\"2147483649\" r:id=\"l1\"/></p:sldLayoutIdLst></p:sldMaster>",
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": relations([["l1", "slideLayout", "../slideLayouts/slideLayout1.xml"], ["t1", "theme",
      "../theme/theme1.xml"]]),
    "ppt/slideLayouts/slideLayout1.xml": `${HEAD}<p:sldLayout ${SPACES} type="blank"><p:cSld name="Пустой"><p:spTree>${
      EMPTY_TREE}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": relations([["m1", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
    "ppt/theme/theme1.xml": THEME,
    ...Object.fromEntries(slides.flatMap((slide, index) => [[`ppt/slides/slide${index + 1}.xml`, slideXml(slide)],
      [`ppt/slides/_rels/slide${index + 1}.xml.rels`, relations([["l1", "slideLayout", "../slideLayouts/slideLayout1.xml"]])]])),
  };
  return packZip(Object.entries(files).map(([name, text]) => ({ name, bytes: new TextEncoder().encode(text) })));
}

export async function paperBytes(kind, title, markdown) {
  if (kind === "pptx") {
    return writePptx(slidesFrom(title, markdown));
  }
  const pages = [{ path: "", title, anchor: "p1", parts: flowOf(markdown.replace(/\[(\d{1,3})\]/g, ""),
    "", { now: Date.now(), link: () => "" }) }];
  const options = { sheet: "A4", scale: 1, picture: async () => null };
  return kind === "docx" ? writeDocx({ title, pages }, options) : writePdf({ title, pages }, { ...options, font: await paperTools.font(),
    sign: paperTools.sign });
}

export async function saveAnswer(kind, title, markdown) {
  saveFile(new Blob([await paperBytes(kind, title, markdown)], { type: TYPES[kind] }),
    `${title.replace(/[\\/:*?"<>|«»]+/g, "").trim() || "Ответ"}.${kind}`);
}
