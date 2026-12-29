// Paper into words (SK-02): a scanned PDF, a photo of a page. The picture goes to the assistant of the studio, the words come back and are
// shown before they
// go anywhere. Nothing is recognised in the browser itself.
import { askHelper } from "./askhelper.js";
import { chooseFiles } from "./asks.js";
import { button, make, openDialog, toast } from "./dom.js";
import { problemText, state } from "./state.js";
import { toBase64 } from "./transfer.js";

const SIDE = 1700;
const PICTURES_AT_ONCE = 4;
const MOST_PICTURES = 40;
const latin = new TextDecoder("latin1");

async function inflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
}

// Raw points of a scan (FlateDecode, eight bits) as a picture a browser can draw.
async function drawPoints(data, width, height, colours) {
  const canvas = make("canvas", { width, height });
  const pen = canvas.getContext("2d");
  const sheet = pen.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    for (let j = 0; j < 3; j++) {
      sheet.data[i * 4 + j] = data[colours === 1 ? i : i * 3 + j];
    }
    sheet.data[i * 4 + 3] = 255;
  }
  pen.putImageData(sheet, 0, 0);
  return canvas;
}

// The pictures of a PDF in the order they stand in the file: what a scanner writes, one to a page.
export async function picturesOfPdf(bytes) {
  const raw = latin.decode(bytes);
  const found = [];
  for (const match of raw.matchAll(
    /<<((?:[^<>]|<<[^<>]*>>|<[^<>]*>)*?\/Subtype\s*\/Image(?:[^<>]|<<[^<>]*>>|<[^<>]*>)*)>>\s*stream(\r\n|\n|\r)/g)) {
    const [, head] = match;
    const from = match.index + match[0].length;
    const length = Number(head.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/)?.[1]);
    const to = length > 0 ? from + length : raw.indexOf("endstream", from);
    const number = name => Number(head.match(new RegExp(`/${name}\\s+(\\d+)`))?.[1]);
    const [width, height] = [number("Width"), number("Height")];
    // Little pictures are signs and stamps of the paper, not its page.
    if (!(width > 300 && height > 300) || found.length >= MOST_PICTURES) {
      continue;
    }
    const data = bytes.subarray(from, to);
    if (/\/DCTDecode/.test(head) && !/\/FlateDecode/.test(head)) {
      found.push(new Blob([data], { type: "image/jpeg" }));
    } else if (/\/FlateDecode/.test(head) && number("BitsPerComponent") === 8 && !/\/Predictor/.test(head)) {
      const points = await inflate(data).catch(() => null);
      const colours = points ? Math.round(points.length / (width * height)) : 0;
      if ([1, 3].includes(colours)) {
        found.push(await drawPoints(points, width, height, colours));
      }
    }
  }
  return found;
}

async function toPicture(source) {
  const bitmap = await createImageBitmap(source);
  const share = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = make("canvas", { width: Math.round(bitmap.width * share), height: Math.round(bitmap.height * share) });
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(done => canvas.toBlob(done, "image/jpeg", 0.85));
  return { type: "image/jpeg", data: await toBase64(blob) };
}

// pictures: blobs or canvases, in the order of the pages. A few go in one question.
export async function readPictures(pictures, name, place) {
  const words = [];
  for (let at = 0; at < pictures.length; at += PICTURES_AT_ONCE) {
    const part = await Promise.all(pictures.slice(at, at + PICTURES_AT_ONCE).map(toPicture));
    const { answer } = await askHelper("scan_text", { name, from: at + 1 }, place, part);
    words.push(answer.trim());
  }
  return `${words.join("\n\n")}\n`;
}

// Files the reader of imports gave back as scans. files: [{ name, bytes }], take: importers.js. Resolves when every one has been tried.
export async function readScans(take, files, place) {
  for (const entry of take.skipped.filter(skipped => /скан/.test(skipped.why))) {
    const file = files.find(given => given.name === entry.name) || files.find(given => entry.name.endsWith(given.name));
    const pictures = file ? await picturesOfPdf(file.bytes) : [];
    if (!pictures.length) {
      entry.why = "Картинки этого PDF браузер не открыл: сохраните страницы как JPG";
      continue;
    }
    const title = entry.name.split("/").at(-1).replace(/\.pdf$/i, "");
    const text = await readPictures(pictures, title, place);
    take.pages.push({ source: entry.name, name: title, text: /^# /.test(text) ? text : `# ${title}\n\n${text}` });
    take.skipped.splice(take.skipped.indexOf(entry), 1);
  }
}

// A sheet of paper in front of the camera (or a picture from the device) becomes words in the page.
export function scanPaper(insert) {
  chooseFiles("image/*", true, async files => {
    const wait = make("div", {});
    const words = make("textarea", { rows: "12", "aria-label": "Текст с бумаги", hidden: true });
    const put = button("Вставить", () => {
      opened.close();
      insert(words.value);
    }, { class: "primary", hidden: true, data: { role: "scan-put" } });
    const opened = openDialog("Текст с бумаги", make("div", { class: "dialog-body" }, wait, words, make("div", { class: "actions" }, put)));
    try {
      words.value = await readPictures(files, state.page?.title || "Бумага", wait);
      words.hidden = false;
      put.hidden = false;
      words.focus();
    } catch (error) {
      opened.close();
      toast(problemText(error));
    }
  }, true);
}
