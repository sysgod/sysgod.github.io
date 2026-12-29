// A document on a board without its program: the first page is seen on the card, a press shows the whole file. Word, Excel, PowerPoint, the
// same three of LibreOffice, RTF and Photoshop. Nothing of the file becomes markup: words go in as words (shared/foreign_docs.mjs).
import { mayRead, readDocument } from "./shared/foreign_docs.mjs";
import { shortText } from "./shared/objects.mjs";
import { plainOf, runsIn } from "./shared/doc_marks.mjs";
import { readPicture, uploadBlob } from "./api.mjs";
import { element, openDialog, toast } from "./dom.mjs";

const COVER = { width: 640, height: 400 };
const [ROWS_SHOWN, COLUMNS_SHOWN, BLOCKS_SHOWN] = [500, 40, 3000];
export const isReadable = object => object?.type === "media" && !!object.file && mayRead(object.mime);

const bytesOf = async blob => new Uint8Array(await blob.arrayBuffer());
const hasWords = ({ text, rows, kind }) => !!String(text || "").trim() || kind === "picture" || !!rows?.length;

function canvasOf({ width, height, pixels }) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  canvas.getContext("2d").putImageData(new ImageData(pixels, width, height), 0, 0);
  return canvas;
}

// ---------------------------------------------------------------- the card

// The first page in small. null: nothing to show, the card stays with its sign.
export async function coverOf(file, type) {
  const read = await readDocument(await bytesOf(file), type);
  const { width, height } = COVER;
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#1f2328";
  context.textBaseline = "top";
  const line = (text, left, top, size, most, isBold = false) => {
    context.font = `${isBold ? "600 " : ""}${size}px system-ui, sans-serif`;
    let shown = String(text).slice(0, 200);
    while (shown && context.measureText(shown).width > most) {
      shown = shown.slice(0, -Math.ceil(shown.length / 12));
    }
    context.fillText(shown, left, top);
  };
  if (read.kind === "picture") {
    const picture = canvasOf(read);
    const share = Math.min(width / read.width, height / read.height);
    context.fillStyle = "#e9ecef";
    context.fillRect(0, 0, width, height);
    context.drawImage(picture, (width - read.width * share) / 2, (height - read.height * share) / 2, read.width * share,
      read.height * share);
  } else if (read.kind === "words") {
    let top = 24;
    for (const block of read.blocks.filter(hasWords).slice(0, 40)) {
      const isHead = /^h\d$/.test(block.kind);
      const size = isHead ? 28 : 20;
      const texts = block.rows ? block.rows.map(row => row.join("   ")) : plainOf(block.text).match(/[^\n]{1,56}(?:\s|$)|[^\n]{1,56}/g)
        || [];
      for (const text of texts) {
        line(text, 28, top, size, width - 56, isHead);
        top += size * 1.45;
      }
      top += isHead ? 6 : 8;
      if (top > height) {
        break;
      }
    }
  } else if (read.kind === "sheets") {
    const rows = read.sheets[0]?.rows || [];
    context.strokeStyle = "#ced4da";
    rows.slice(0, 16).forEach((row, index) => row.slice(0, 5).forEach((cell, column) => {
      context.strokeRect(column * 128, index * 26, 128, 26);
      line(cell, column * 128 + 6, index * 26 + 6, 13, 114, index === 0);
    }));
  } else {
    await paintSlide(context, read.slides[0], Math.min(width / read.width, height / read.height), line);
  }
  return new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.85));
}

async function paintSlide(context, slide, share, line) {
  for (const { x, y, width, height, text, file, rows, size } of slide?.things || []) {
    if (file) {
      const image = await createImageBitmap(new Blob([file.bytes], { type: file.type })).catch(() => null);
      image && context.drawImage(image, x * share, y * share, width * share, height * share);
    } else {
      const letters = Math.max(9, (size || 24) * share);
      String(rows ? rows.map(row => row.join("  ")).join("\n") : text || "").split("\n").slice(0, 12)
        .forEach((words, index) => line(words, x * share, y * share + index * letters * 1.3, letters, width * share));
    }
  }
}

// The fields of the card: the file, its kind and the picture of the first page. A file that cannot be read is kept all the same.
export async function uploadDocument(board, file, type, say) {
  const cover = await coverOf(file, type).catch(error => {
    toast(`«${file.name}» лежит файлом, но не показывается: ${error.message}`, { isBad: true });
    return null;
  });
  const uploaded = await uploadBlob(board, new Blob([file], { type }), file.name, say);
  const still = cover && await uploadBlob(board, cover, `${file.name}.webp`).catch(() => null);
  return { ...uploaded, mime: type, ...(still ? { still: still.file, width: 360, height: 262 } : {}) };
}

// ---------------------------------------------------------------- the window

const wordsNode = text => runsIn(text).map(({ text: words, marks }) => {
  const name = marks.bold ? "b" : marks.italic ? "i" : marks.strike ? "s" : "span";
  return marks.link ? element("a", { href: marks.link, target: "_blank", rel: "noopener noreferrer" }, words) : element(name, {}, words);
});

function tableNode(rows, isHead = false) {
  return element("div", { class: "readtable" }, element("table", {}, rows.slice(0, ROWS_SHOWN).map((row, index) => element("tr", {},
    row.slice(0, COLUMNS_SHOWN).map(cell => element(isHead && index === 0 ? "th" : "td", {}, cell))))));
}

function wordsOf({ blocks }, addressOf) {
  const nodes = blocks.slice(0, BLOCKS_SHOWN).map(block => {
    if (block.kind === "picture") {
      return element("img", { src: addressOf(block.file), alt: block.file.name, style: block.wide ? `width:${block.wide}px` : "" });
    }
    if (block.rows) {
      return tableNode(block.rows);
    }
    const look = { h1: "h2", h2: "h3", h3: "h4", quote: "blockquote", code: "pre" }[block.kind] || "p";
    const isList = block.kind === "bullet" || block.kind === "number";
    return element(look, isList ? { class: `is-${block.kind}`, style: `margin-left:${(block.level || 0) * 22 + 22}px` } : {},
      wordsNode(block.text || ""));
  });
  return element("div", { class: "readwords" }, nodes);
}

function sheetsOf({ sheets }) {
  const box = element("div", { "data-part": "sheet" });
  const buttons = sheets.map((sheet, index) => element("button", { type: "button", role: "tab", onclick: () => show(index) }, sheet.name));
  const show = wanted => {
    const { rows } = sheets[wanted];
    buttons.forEach((button, index) => button.setAttribute("aria-selected", String(index === wanted)));
    const across = rows.reduce((most, row) => Math.max(most, row.length), 0);
    box.replaceChildren(rows.length ? tableNode(rows, true) : element("p", { class: "muted" }, "Лист пустой"),
      rows.length > ROWS_SHOWN || across > COLUMNS_SHOWN
        ? element("p", { class: "muted" }, `Показаны первые ${ROWS_SHOWN} строк и ${COLUMNS_SHOWN} колонок из ${rows.length} × ${across}`) : "");
  };
  sheets.length ? show(0) : box.append(element("p", { class: "muted" }, "В файле нет листов"));
  return element("div", { class: "stack" }, sheets.length > 1 ? element("div", { class: "readtabs", role: "tablist" }, buttons) : null,
    box);
}

// Sizes in shares of the slide, letters in shares of its width: a slide is as wide as the window allows.
function slidesOf({ slides, width, height }, addressOf) {
  const place = thing => `left:${thing.x / width * 100}%;top:${thing.y / height * 100}%;width:${thing.width / width * 100}%;height:${thing.height / height * 100}%`;
  return element("div", { class: "readslides" }, slides.map((slide, index) =>
    element("section", { class: "readslide", "aria-label": `Слайд ${index + 1}`,
    style: `aspect-ratio:${width}/${height}` }, slide.things.map(thing => {
    if (thing.file) {
      return element("img", { src: addressOf(thing.file), alt: "", style: place(thing) });
    }
    if (thing.rows) {
      return element("div", { style: place(thing) }, tableNode(thing.rows));
    }
    return thing.text ? element("div", { class: "readbox", style: `${place(thing)};font-size:${(thing.size || 24) / width * 100}cqw` },
      thing.text) : null;
  }))));
}

export async function openReader(screen, object) {
  const stop = new AbortController();
  const addresses = [];
  const addressOf = file => {
    const address = URL.createObjectURL(new Blob([file.bytes], { type: file.type }));
    addresses.push(address);
    return address;
  };
  const body = element("div", { class: "filereader", "data-part": "reader", tabindex: "0", role: "document" },
    element("p", { class: "muted" }, "Читаю файл…"));
  openDialog(shortText(object), [body, element("div", { class: "actions" },
    element("button", { type: "button", class: "ghost", "data-action": "download",
    onclick: () => screen.downloadFile(object) }, "Скачать"))], { wide: true, onClose: () => {
    stop.abort();
    addresses.forEach(address => URL.revokeObjectURL(address));
  } });
  try {
    const read = await readDocument(await bytesOf(await readPicture(object.file)), object.mime);
    if (stop.signal.aborted) {
      return;
    }
    const node = { words: wordsOf, sheets: sheetsOf, slides: slidesOf,
      picture: given => Object.assign(canvasOf(given), { className: "readpicture" }) }[read.kind](read, addressOf);
    body.replaceChildren(...[node, read.missed?.length
      ? element("p", { class: "muted" }, `Не показано: ${read.missed.join(", ")}`) : null].filter(Boolean));
    body.dataset.kind = read.kind;
  } catch (error) {
    body.replaceChildren(element("p", { class: "problem", role: "alert" },
      `Не показывается: ${error.message}. Файл цел, его можно скачать`));
  }
}
