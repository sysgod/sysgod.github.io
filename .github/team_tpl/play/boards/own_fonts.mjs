// Own fonts of the studio on the page: the list, adding a file, and loading a font the first time something on a board is written in it.
// A leaf for the drawing: whoever paints calls showFont(name) and paints again when it has come.
import { call, readPicture } from "./api.mjs";
import { ownFontFile } from "./shared/fonts.mjs";
import { measureText } from "./shared/text.mjs";

const LARGEST = 1024 * 1024;
const TYPES = { ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2" };
const SAMPLE = "Скорость широкий Мельница ЩУКА Жизнь Player reward съезд 1234567 удобный ФОРМА Railway Window экран";
const asked = new Map();
let fonts = [];
let redraw = () => {};

export const whenFontComes = run => {
  redraw = run;
};
export const knownFonts = () => fonts;

export async function loadFontList() {
  ({ fonts } = await call("fonts"));
  return fonts;
}

// The browser itself checks what lies in the file; a broken font only means the usual letters.
export function showFont(name) {
  const file = ownFontFile(name);
  if (!file || asked.has(name)) {
    return asked.get(name);
  }
  const coming = (async () => {
    const face = new window.FontFace(name, await (await readPicture(file)).arrayBuffer());
    document.fonts.add(await face.load());
    redraw();
  })().catch(() => asked.delete(name));
  asked.set(name, coming);
  return coming;
}

function widthOf(family) {
  const context = document.createElement("canvas").getContext("2d");
  context.font = `100px "${family}"`;
  return Math.max(...SAMPLE.split(" ").map(word => context.measureText(word).width / measureText(word, 100)));
}

const toText = async blob => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x6000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x6000));
  }
  return btoa(binary);
};

export async function addOwnFont(file) {
  const type = TYPES[file.name.toLowerCase().split(".").pop()];
  if (!type) {
    throw new Error("Подойдёт файл TTF, OTF, WOFF или WOFF2");
  }
  if (file.size > LARGEST) {
    throw new Error("Шрифт тяжелее 1 МБ. Сохраните его в WOFF2: он в несколько раз легче");
  }
  const family = "font-that-is-tried";
  const face = await new window.FontFace(family, await file.arrayBuffer()).load().catch(() => {
    throw new Error("Этот файл не открывается как шрифт");
  });
  document.fonts.add(face);
  const wide = widthOf(family);
  document.fonts.delete(face);
  await call("font_add", { title: file.name.replace(/\.\w+$/, ""), type, data: await toText(file), wide });
  return loadFontList();
}

export async function dropOwnFont(id) {
  await call("font_remove", { font: id });
  return loadFontList();
}
