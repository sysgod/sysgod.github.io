// Documents that are only looked at here: one reader for all kinds. A file is untrusted: every reader limits sizes and counts, and gives
// back plain words, never markup.
//   { kind: "words", blocks }    { kind: "sheets", sheets: [{ name, rows }] }    { kind: "slides", width, height, slides: [{ title, things
// }] }
//   { kind: "picture", width, height, pixels }                                    each with missed: [words]
import { readPptx } from "./deck_pptx.mjs";
import { readWord } from "./doc_word.mjs";
import { readDoc, readPpt } from "./old_office.mjs";
import { readOdp, readOds, readOdt } from "./open_office.mjs";
import { readPsd } from "./photoshop.mjs";
import { readRtf } from "./rich_text.mjs";
import { readXlsx } from "./xlsx.mjs";

const OFFICE = "application/vnd.openxmlformats-officedocument.";
const OPEN = "application/vnd.oasis.opendocument.";
export const DOCUMENTS = {
  docx: { type: `${OFFICE}wordprocessingml.document`, read: async bytes => ({ kind: "words", ...await readWord(bytes) }) },
  xlsx: { type: `${OFFICE}spreadsheetml.sheet`, read: async bytes => ({ kind: "sheets", sheets: await readXlsx(bytes), missed: [] }) },
  pptx: { type: `${OFFICE}presentationml.presentation`, read: async bytes => ({ kind: "slides", ...await readPptx(bytes) }) },
  doc: { type: "application/msword", read: readDoc }, ppt: { type: "application/vnd.ms-powerpoint", read: readPpt },
  odt: { type: `${OPEN}text`, read: readOdt }, ods: { type: `${OPEN}spreadsheet`, read: readOds },
    odp: { type: `${OPEN}presentation`, read: readOdp },
  rtf: { type: "application/rtf", read: readRtf },
    psd: { type: "image/vnd.adobe.photoshop", read: bytes => ({ kind: "picture", ...readPsd(bytes), missed: [] }) },
};
export const TYPE_OF_ENDING = Object.fromEntries(Object.entries(DOCUMENTS).map(([ending, { type }]) => [ending, type]));
const byType = new Map(Object.values(DOCUMENTS).map(entry => [entry.type, entry]));

export const mayRead = type => byType.has(type);
export async function readDocument(bytes, type) {
  if (!byType.has(type)) {
    throw new Error("такие файлы здесь не показываются");
  }
  return byType.get(type).read(bytes);
}
