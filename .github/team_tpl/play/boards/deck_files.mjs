// Slides in files: PowerPoint and PDF in, PDF and one slide as a picture out.
import { deckFromFile } from "./shared/deck_make.mjs";
import { readPdf } from "./shared/deck_pdf.mjs";
import { readPptx } from "./shared/deck_pptx.mjs";
import { shownSlides, thingsOfSlide } from "./shared/deck_slides.mjs";
import { changeFor, topLayer, TRAITS } from "./shared/objects.mjs";
import { buildPdf } from "./shared/pdf.mjs";
import { uploadBlob } from "./api.mjs";
import { askQuality, failed, picturesIn, shareEntry } from "./doc_files.mjs";
import { collect } from "./blocks.mjs";
import { leavingFor } from "./closed_ticks.mjs";
import { element, openDialog, saveFile, toast } from "./dom.mjs";
import { paintSlide } from "./slide_picture.mjs";

const POINTS_IN_PIXEL = 0.75;
const PICTURE_SHARP = 2;
const AT_ONCE = 3;
export const DECK_FILES = ".pptx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation";
export const isDeckFile = file => /\.(pptx|pdf)$/i.test(file.name);

async function slideBlob(slide, objects, sharp, type) {
  const things = thingsOfSlide(slide, objects);
  const picture = await picturesIn([slide, ...things].filter(thing => thing.file
    && TRAITS.pictured.includes(thing.type)).map(thing => thing.file));
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: Math.round(slide.width * sharp), height: Math.round(slide.height * sharp) });
  paintSlide(canvas, slide, objects, { picture, things });
  const blob = await new Promise(resolve => canvas.toBlob(resolve, type, sharp > 2 ? 0.92 : 0.85));
  return { blob, across: canvas.width, down: canvas.height };
}

async function savePdf(screen, deck, sharp) {
  const { objects, out } = leavingFor(screen.store.objects, [deck]);
  const slides = shownSlides(deck, objects);
  if (!slides.length) {
    throw new Error("в колоде нет слайдов, которые можно показать");
  }
  const pages = [];
  for (const slide of slides) {
    toast(`Готовлю PDF: ${pages.length + 1} из ${slides.length}`);
    const { blob, across, down } = await slideBlob(slide, objects, sharp, "image/jpeg");
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), across, down, width: slide.width * POINTS_IN_PIXEL,
      height: slide.height * POINTS_IN_PIXEL });
  }
  const title = deck.text || "Слайды";
  saveFile(`${title}.pdf`, new Blob([buildPdf(pages, { title })], { type: "application/pdf" }));
  const shut = out.filter(frame => frame.frame === deck.id).length;
  shut && toast(`Готово. Закрытых слайдов не вошло: ${shut}`);
}

export async function saveSlide(screen, slide) {
  const { blob } = await slideBlob(slide, leavingFor(screen.store.objects, [slide]).objects, PICTURE_SHARP, "image/png").catch(failed) || {};
  if (blob) {
    saveFile(`${slide.text || "Слайд"}.png`, blob);
  }
}

export const deckEntries = (screen, deck) => [
  { name: "deckpdf", icon: "export", label: "Скачать PDF", run: () => askQuality("PDF: качество", sharp => savePdf(screen, deck, sharp)) },
  shareEntry(screen, deck)].filter(Boolean);

// ---------------------------------------------------------------- in

async function uploadPictures(screen, slides) {
  const wanted = [...new Set(slides.flatMap(slide => slide.things.map(thing => thing.file)).filter(Boolean))];
  const files = new Map();
  let lost = 0;
  const next = async () => {
    for (let file = wanted.shift(); file; file = wanted.shift()) {
      try {
        files.set(file, (await uploadBlob(screen.boardId, new Blob([file.bytes], { type: file.type }), file.name)).file);
      } catch (error) {
        lost += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
  return { files, lost };
}

export async function importDeck(screen, file, place = null) {
  toast(`Читаю «${file.name}»…`);
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const read = await (/\.pdf$/i.test(file.name) ? readPdf : readPptx)(bytes);
    const { files, lost } = await uploadPictures(screen, read.slides);
    const { tools, store, view } = screen;
    const made = deckFromFile(read, { title: file.name.replace(/\.(pptx|pdf)$/i, ""), files });
    const [deck] = made;
    const [x, y] = tools.freePoint("deck", deck, place);
    // The deck stands at zero, so its place is the way for everything in it.
    const [right, down] = [Math.round(x - deck.width / 2), Math.round(y - deck.height / 2)];
    const layer = topLayer(store.objects.values());
    made.forEach(object => Object.assign(object, { z: object.z + layer }, object.type === "connector" ? { fromX: object.fromX + right,
      toX: object.toX + right, fromY: object.fromY + down, toY: object.toY + down } : { x: object.x + right, y: object.y + down }));
    store.edit(made.map(changeFor), { isStep: true });
    tools.setTool("select");
    tools.select([deck.id], { isAlone: true });
    view.flyTo(view.cameraFor({ ...deck, width: Math.min(deck.width, 2100) }, { margin: 60, largest: 1 }));
    const missed = [...read.missed, ...(lost ? [`картинок: ${lost}`] : [])];
    toast(`Слайдов на доске: ${read.slides.length}${missed.length ? `. Не перенеслось: ${missed.join(", ")}` : ""}`);
    return deck;
  } catch (error) {
    toast(`Файл не прочитан: ${error.message}`, { isBad: true });
    return null;
  }
}

export function askDeck(screen, file, place) {
  const choice = (name, title, about, run) => element("button", { type: "button", class: "template", "data-deckfile": name, onclick: () => {
    close();
    run();
  } }, element("b", {}, title), element("span", { class: "muted" }, about));
  const close = openDialog(file.name, element("div", { class: "templates" },
    choice("deck", "Слайдами", "каждая страница станет слайдом, слова и картинки можно править", () => importDeck(screen, file, place)),
    ...collect("deckChoices", screen, file, place).map(({ name, title, about, run }) => choice(name, title, about, run)),
    choice("file", "Файлом", "карточка с файлом, его можно открыть и скачать", () => screen.addFiles([file], place, { isAsIs: true }))));
}
