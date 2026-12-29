// One door for the files of other programs: what a file is, reading it into objects of the board, writing objects into it.
import { isBpmn, readBpmn, writeBpmn } from "./bpmn_xml.mjs";
import { isDrawio, readDrawio, writeDrawio } from "./drawio.mjs";
import { FILE_LIMITS, objectsOfPages } from "./foreign_pages.mjs";
import { readGraffle } from "./graffle.mjs";
import { languageOf } from "./graph_read.mjs";
import { readVisio, writeVisio } from "./visio.mjs";
import { unzip } from "./zip.mjs";

export const FILE_FORMATS = {
  drawio: { label: "draw.io", about: "открывается в draw.io и загружается обратно", ending: "drawio", type: "application/xml" },
  visio: { label: "Visio", about: "файл .vsdx для Visio и Lucidchart, рамка на страницу", ending: "vsdx",
    type: "application/vnd.ms-visio.drawing.main+xml" },
  bpmn: { label: "BPMN 2.0", about: "процесс в XML, с проверкой", ending: "bpmn", type: "application/xml" },
};
// Endings a person may drop on the board or choose in the dialog.
export const SCHEME_ENDINGS = ["drawio", "dio", "xml", "vsdx", "vsdm", "bpmn", "graffle", "gz", "mmd", "mermaid", "puml", "plantuml",
  "iuml", "sql", "tf", "tfstate", "yaml", "yml",
  "template"];
export const TEXT_ENDINGS = ["mmd", "mermaid", "puml", "plantuml", "iuml", "sql", "tf", "tfstate", "yaml", "yml", "template", "json",
  "csv", "md", "txt"];

const endingOf = name => String(name || "").toLowerCase().split(".").pop();
const textOf = bytes => new TextDecoder().decode(bytes);

// "drawio" | "visio" | "bpmn" | "graffle" | "text" (a scheme written in words) | "".
export function kindOfScheme(bytes, name) {
  const ending = endingOf(name);
  if (bytes.length > FILE_LIMITS.bytes) {
    throw new Error(`Файл больше ${FILE_LIMITS.bytes / 1024 / 1024} МБ`);
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const names = [...unzip(bytes).keys()];
    return names.some(entry => entry.startsWith("visio/")) ? "visio" : names.some(entry => /(?:^|\/)data\.plist$/.test(entry))
      ? "graffle" : "";
  }
  if (ending === "graffle" || (bytes[0] === 0x1f && bytes[1] === 0x8b)) {
    return "graffle";
  }
  const head = textOf(bytes.subarray(0, 5000));
  if (isDrawio(head)) {
    return "drawio";
  }
  if (isBpmn(head)) {
    return "bpmn";
  }
  if (/<plist\b/.test(head)) {
    return "graffle";
  }
  return ["mmd", "mermaid", "puml", "plantuml", "iuml", "tf", "sql"].includes(ending) || languageOf(textOf(bytes)) ? "text" : "";
}

// -> { kind, objects, problems, pictures } or { kind: "text", script } for a scheme in words.
export async function readSchemeFile(bytes, name, place = {}) {
  const kind = kindOfScheme(bytes, name);
  if (!kind) {
    throw new Error(`«${name}»: в файле нет схемы, которую я умею читать`);
  }
  if (kind === "text") {
    return { kind, script: textOf(bytes).replace(/^\ufeff/, "") };
  }
  const pages = kind === "drawio" ? await readDrawio(textOf(bytes)) : kind === "visio" ? await readVisio(bytes) : kind === "bpmn"
    ? readBpmn(textOf(bytes)) : await readGraffle(bytes);
  const made = objectsOfPages(pages, place);
  if (!made.objects.length) {
    throw new Error(`«${name}»: ${made.problems[0] || "на страницах ничего нет"}`);
  }
  return { kind, pages: pages.length, ...made };
}

// -> { body: text or bytes, problems }. objects: what goes out; all: Map of the whole board.
export async function writeSchemeFile(format, objects, all, options = {}) {
  if (format === "drawio") {
    return { body: await writeDrawio(objects, all, options), problems: [] };
  }
  if (format === "visio") {
    return { body: await writeVisio(objects, all, options), problems: [] };
  }
  if (format === "bpmn") {
    const { xml, problems, counts } = writeBpmn(objects, all, options);
    return { body: xml, problems, counts };
  }
  throw new Error(`Формат: ${Object.keys(FILE_FORMATS).join(", ")}`);
}

// The chosen things with everything in them and the lines between them; nothing chosen = the whole board.
export function outgoing(chosen, all) {
  if (!chosen.length) {
    return [...all.values()].filter(object => !["comment", "reply"].includes(object.type));
  }
  const ids = new Set(chosen.map(object => object.id));
  for (let known = -1; known < ids.size;) {
    known = ids.size;
    [...all.values()].filter(object => object.frame && ids.has(object.frame)).forEach(object => ids.add(object.id));
  }
  return [...all.values()].filter(object => ids.has(object.id) || (object.type === "connector" && ids.has(object.fromId)
    && ids.has(object.toId)));
}
