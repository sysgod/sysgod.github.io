// Pictures as references: from a file, the clipboard, another site, a tracker item. Everything ends as a file of the service, so the
// picture stays on the board when the other site removes it. object.url remembers where it came from.
import { call, readPicture, uploadPicture } from "./api.mjs";
import { toast } from "./dom.mjs";
import { isHeic, readPhoto } from "./photo_heic.mjs";

export const PICTURE_ADDRESS = /^https?:\/\/\S+\.(?:png|jpe?g|webp|gif|avif)(?:[?#]\S*)?$/i;
const AT_ONCE = 3;
export const PICTURE_WIDTH = 640;
const ROW_HEIGHT = 300;

export const hostOf = address => {
  try {
    return new URL(address).hostname.replace(/^www\./, "");
  } catch (error) {
    return "";
  }
};

// A photo of an iPhone is turned into a usual picture on its way (photo_heic.mjs); a file of Photoshop is a document (file_reader.mjs).
export const isPictureFile = file => (file.type.startsWith("image/") && !/photoshop/.test(file.type) && !/\.ps[db]$/i.test(file.name)) || isHeic(file);

// What a paste or a drop carries: [{ file, url }] or [{ url }]. A page copied with its text is not a picture and gives nothing.
export function picturesIn(data) {
  const files = [...data.files].filter(isPictureFile);
  const html = data.getData("text/html");
  const parsed = html ? new DOMParser().parseFromString(html, "text/html") : null;
  const named = parsed ? [...parsed.images].map(image => image.getAttribute("src")
    || "").filter(source => /^(https?:|data:image\/)/i.test(source)) : [];
  if (files.length) {
    const source = files.length === 1 && named.length === 1 && /^https?:/i.test(named[0]) ? named[0] : "";
    return files.map(file => ({ file, url: source }));
  }
  if (named.length && !parsed.body.textContent.trim()) {
    return named.map(url => ({ url }));
  }
  const lines = data.getData("text/plain").split(/\s+/).filter(Boolean);
  return lines.length && lines.every(line => PICTURE_ADDRESS.test(line)) ? lines.map(url => ({ url })) : [];
}

async function fileOf({ file, url, spare = "" }) {
  if (file && isHeic(file)) {
    const { canvas, isSmall } = await readPhoto(file);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.9));
    isSmall && toast(`«${file.name}»: этот браузер не читает HEIC целиком, взят маленький снимок из файла. Полный встанет из Safari или как JPEG`);
    return new File([blob], file.name.replace(/\.\w+$/, ".webp"), { type: "image/webp" });
  }
  if (file) {
    return file;
  }
  if (url.startsWith("data:")) {
    const blob = await (await fetch(url)).blob();
    return new File([blob], "картинка", { type: blob.type });
  }
  // A picture of the catalogue may be too heavy or gone: then its smaller form comes.
  const { data, type, name } = await call("fetch_picture", { url }).catch(error => {
    if (!spare) {
      throw error;
    }
    return call("fetch_picture", { url: spare });
  });
  const bytes = Uint8Array.from(atob(data), letter => letter.charCodeAt(0));
  return new File([bytes], name, { type });
}

// Several at a time, the order stays. Returns what is on the service now and what failed.
export async function uploadAll(board, sources, onProgress) {
  const uploaded = [];
  const failed = [];
  let next = 0;
  let finished = 0;
  const lane = async () => {
    while (next < sources.length) {
      const index = next;
      next += 1;
      const source = sources[index];
      try {
        const picture = await uploadPicture(board, await fileOf(source), part => sources.length === 1 && onProgress(part));
        const address = source.page || source.url || "";
        uploaded[index] = { ...picture, ...(/^https?:/i.test(address) ? { url: address.slice(0, 2000) } : {}), ...(source.credit ? { credit: source.credit } : {}) };
      } catch (error) {
        failed.push({ source, message: error.message });
      }
      finished += 1;
      onProgress(finished / sources.length);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, lane));
  return { uploaded: uploaded.filter(Boolean), failed };
}

// One picture keeps its size; several stand in rows of one height, like a mood board. Places are relative to the corner of the block.
export function layPictures(pictures, gap) {
  if (pictures.length === 1) {
    const width = Math.min(pictures[0].width, PICTURE_WIDTH);
    const height = Math.max(1, Math.round(width * pictures[0].height / pictures[0].width));
    return { width, height, places: [{ x: 0, y: 0, width, height }] };
  }
  // A small picture grows no more than twice, otherwise it is only blur.
  const widths = pictures.map(({ width, height }) => Math.max(40,
    Math.min(900, Math.round(Math.min(ROW_HEIGHT, height * 2) * width / height))));
  const heights = pictures.map(({ width, height }, index) => Math.max(1, Math.round(widths[index] * height / width)));
  const longest = Math.max(...widths, Math.sqrt(widths.reduce((sum, width) => sum + width + gap, 0) * (ROW_HEIGHT + gap) * 1.5));
  const places = [];
  let [x, y, rowHeight, blockWidth] = [0, 0, 0, 0];
  widths.forEach((width, index) => {
    if (x && x + width > longest) {
      [x, y, rowHeight] = [0, y + rowHeight + gap, 0];
    }
    places.push({ x, y, width, height: heights[index] });
    rowHeight = Math.max(rowHeight, heights[index]);
    blockWidth = Math.max(blockWidth, x + width);
    x += width + gap;
  });
  return { width: blockWidth, height: y + rowHeight, places };
}

export async function trackerPictures(code) {
  const { files = [] } = await call("show", { code }, { service: "tracker" });
  const pictures = files.filter(({ type }) => type.startsWith("image/"));
  return Promise.all(pictures.map(async ({ id, name, type }) => {
    const blob = await readPicture(id, { service: "tracker" });
    return { file: new File([blob], name || code, { type: blob.type || type }) };
  }));
}
