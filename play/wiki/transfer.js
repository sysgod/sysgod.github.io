// Pages and tables out and in: Markdown, HTML, CSV, zip, print; files from the computer, exports of other notebooks, Word.
import { call, fileAddress, fileLink, isPublicView } from "./api.js";
import { button, make, openDialog, toast } from "./dom.js";
import { fileOf, nestOf, problemText } from "./state.js";

const IMAGE_SIDE = 1280;
const IMAGE_QUALITY = 0.86;

export async function toBase64(source) {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(await source.arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 32768) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 32768));
  }
  return btoa(binary);
}

// A picture of a phone is 5 MB: a page needs 1280 dots.
export async function shrinkImage(file, side = IMAGE_SIDE) {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("Этот файл не похож на картинку");
  });
  const scale = Math.min(1, side / Math.max(picture.width, picture.height));
  const canvas = make("canvas", { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
  const small = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", IMAGE_QUALITY));
  return { bytes: small, type: small.type, name: file.name || "image" };
}

export function saveFile(blob, name) {
  const address = URL.createObjectURL(blob);
  const link = make("a", { href: address, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 30000);
}

export async function saveBlob(id, name) {
  if (isPublicView()) {
    saveFile(await (await fetch(await fileAddress(id))).blob(), name);
    return;
  }
  // The browser takes the file by itself, part after part: a film does not have to fit into the memory of the page.
  const { address } = await fileLink(id);
  const link = make("a", { href: `${address}?save=1&name=${encodeURIComponent(name)}`, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
}

export const saveText = (text, name, type = "text/plain") => saveFile(new Blob([text], { type: `${type};charset=utf-8` }), name);

export { exportDialog } from "./takeout.js";
export { importDialog } from "./bring.js";

// One file as the text of a page: the start panel of an empty page.
export async function unfold(file) {
  const { readFiles } = await import("./importers.js");
  const { pages, skipped } = await readFiles([{ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }]);
  if (!pages.length && skipped.length) {
    throw new Error(skipped[0].why);
  }
  return pages.map(page => ({ name: `${page.name}.md`, text: page.text }));
}
