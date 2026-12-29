// A document in files: Word in, Markdown and PDF out, ready documents, a link to this document alone.
import { blocksOf } from "./shared/doc_blocks.mjs";
import { DOC_MARGIN, layoutDoc } from "./shared/doc_layout.mjs";
import { DOC_TEMPLATES, docFromTemplate, makeDoc } from "./shared/doc_make.mjs";
import { markdownOf } from "./shared/doc_markdown.mjs";
import { readWord } from "./shared/doc_word.mjs";
import { partsOf, THEMES } from "./shared/draw.mjs";
import { changeFor, topLayer, TYPE_LABEL } from "./shared/objects.mjs";
import { buildPdf } from "./shared/pdf.mjs";
import { describeWidget } from "./shared/widgets.mjs";
import { call, isGuest, readPicture, uploadBlob } from "./api.mjs";
import { element, openDialog, openMenu, saveFile, toast } from "./dom.mjs";
import { leavingFor } from "./closed_ticks.mjs";
import { copyAddress } from "./focus.mjs";
import { paintParts } from "./paint.mjs";

const PAGE = { width: 794, height: 1123, edge: 56 };
const POINTS_IN_PIXEL = 0.75;
export const QUALITIES = [["small", "Лёгкий, для чата", 1.3], ["usual", "Обычный", 2], ["print", "Для печати", 3]];
const nameOf = object => object.text || TYPE_LABEL[object.type];

function wordsOfThing(objects) {
  return ref => {
    const thing = objects.get(ref);
    const lines = thing?.type === "table" ? describeWidget(thing, objects) : [];
    return lines.length ? [lines[0], lines[0].replace(/[^|]+/g, " --- "), ...lines.slice(1)].join("\n")
      : `[${thing ? `${TYPE_LABEL[thing.type]}${thing.text ? `: ${thing.text}` : ""}` : "вещи больше нет на доске"}]`;
  };
}

export const docMarkdown = (object, objects) => `${markdownOf(blocksOf(object), { wordsOfThing: wordsOfThing(objects) })}\n`;

// Where the pages of a printed document end: never through a line of words, and not through a thing that fits on one page.
export function pageBreaks(layout, room) {
  const pieces = [...layout.rows.map(row => [row.y, row.y + row.height]), ...layout.embeds.map(embed => [embed.y, embed.y + embed.height])]
    .sort((first, second) => first[0] - second[0]);
  const breaks = [0];
  for (const [top, bottom] of pieces) {
    const start = breaks.at(-1);
    if (bottom - start > room && top > start) {
      breaks.push(top);
    }
    while (bottom - breaks.at(-1) > room) {
      breaks.push(breaks.at(-1) + room);
    }
  }
  return breaks;
}

export async function picturesIn(ids) {
  const images = new Map();
  await Promise.all([...new Set(ids)].map(async id => {
    const image = await readPicture(id).then(createImageBitmap).catch(() => null);
    images.set(id, image);
  }));
  return id => images.get(id) || null;
}

// Pages of paper, light whatever the theme is: [{ jpeg, across, down, width, height }].
export async function docPages(object, objects, sharp) {
  const paper = { ...object, x: PAGE.edge - DOC_MARGIN, y: 0, width: PAGE.width - (PAGE.edge - DOC_MARGIN) * 2, color: undefined };
  const layout = layoutDoc(paper);
  const room = PAGE.height - PAGE.edge * 2;
  // The name of the document stands over the first page only.
  const breaks = pageBreaks(layout, room);
  const parts = partsOf(paper, { objects, theme: THEMES.light }).slice(1);
  const pictures = await picturesIn(parts.filter(part => part.picture).map(part => part.picture));
  const pages = [];
  for (const [index, start] of breaks.entries()) {
    const canvas = document.createElement("canvas");
    Object.assign(canvas, { width: Math.round(PAGE.width * sharp), height: Math.round(PAGE.height * sharp) });
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(sharp, 0, 0, sharp, 0, 0);
    const head = index ? 0 : layout.top;
    const end = breaks[index + 1] ?? layout.height;
    context.beginPath();
    context.rect(0, PAGE.edge - head, PAGE.width, end - start + head + (index === breaks.length - 1 ? DOC_MARGIN : 0));
    context.clip();
    context.translate(0, PAGE.edge - layout.top - start);
    paintParts(context, parts, { zoom: 1, pictures, smallest: 0 });
    context.resetTransform();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", sharp > 2 ? 0.92 : 0.85));
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), across: canvas.width, down: canvas.height,
      width: PAGE.width * POINTS_IN_PIXEL, height: PAGE.height * POINTS_IN_PIXEL });
  }
  return pages;
}

export const failed = error => toast(`Не получилось: ${error.message}`, { isBad: true });

async function savePdf(screen, object, sharp) {
  toast("Готовлю PDF…");
  const pages = await docPages(object, leavingFor(screen.store.objects, [object]).objects, sharp);
  saveFile(`${nameOf(object)}.pdf`, new Blob([buildPdf(pages, { title: nameOf(object) })], { type: "application/pdf" }));
}

export function askQuality(title, run) {
  const close = openDialog(title, element("div", { class: "templates" }, QUALITIES.map(([name, label, sharp]) => element("button",
    { type: "button", class: "template", "data-quality": name, onclick: () => {
      close();
      run(sharp).catch(failed);
    } }, element("b", {}, label), element("span", { class: "muted" }, `${Math.round(96 * sharp)} точек на дюйм`)))));
}

// ---------------------------------------------------------------- a link to this alone

export async function openShare(screen, object) {
  const { id } = object;
  const board = screen.boardId;
  const what = { deck: "показ этих слайдов", prototype: "просмотр этого прототипа" }[object.type] || "этот документ";
  const box = element("div", { class: "stack" });
  const change = async on => {
    try {
      const { key } = await call("format_share", { board, object: id, on });
      show({ on, key });
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  };
  const button = (label, name, run, className = "primary") => element("button", { type: "button", class: className, "data-action": name,
    onclick: run }, label);
  const show = ({ on, key = "", by = "" }) => {
    const address = key ? `${location.href.split("#")[0]}#/format/${key}` : "";
    box.replaceChildren(element("p", {}, `По ссылке без входа видно только ${what}. Остальная доска, обсуждения и заметки ведущего закрыты.`),
      ...(address ? [element("input", { value: address, readonly: true, "aria-label": "Ссылка", "data-share": "address",
        onfocus: event => event.target.select() }), element("div", { class: "actions" }, button("Скопировать", "share-copy",
        () => copyAddress(address)), button("Выключить ссылку", "share-off", () => change(false), "ghost"))]
        : on ? [element("p", {}, `Ссылка включена${by ? `, её сделал(а) ${by}` : ""}. Адрес показывают один раз: если он потерян, сделайте новый, старый `
          + "сразу перестанет работать."), element("div", { class: "actions" }, button("Новая ссылка", "share-on", () => change(true)),
        button("Выключить ссылку", "share-off", () => change(false), "ghost"))]
          : [element("div", { class: "actions" }, button("Включить ссылку", "share-on", () => change(true)))]));
  };
  openDialog(["deck", "prototype"].includes(object.type) ? "Поделиться показом" : "Поделиться документом", box);
  box.append(element("p", { class: "muted" }, "Смотрю…"));
  try {
    show(await call("format_shared", { board, object: id }));
  } catch (error) {
    box.replaceChildren(element("p", { class: "problem" }, error.message));
  }
}

export const shareEntry = (screen, object) => (isGuest() ? null : { name: "formatshare", icon: "people", label: ["deck", "prototype"].includes(object.type)
  ? "Ссылка только на показ" : "Поделиться документом", run: () => openShare(screen, object) });

export function fileEntries(screen, object) {
  const { objects } = screen.store;
  return [
    { name: "docpdf", icon: "export", label: "Скачать PDF", run: () => askQuality("PDF: качество",
      sharp => savePdf(screen, object, sharp)) },
    { name: "docmarkdown", icon: "export", label: "Скачать Markdown", run: () => saveFile(`${nameOf(object)}.md`,
      new Blob([docMarkdown(object, objects)], { type: "text/markdown" })) },
    shareEntry(screen, object)].filter(Boolean);
}

// ---------------------------------------------------------------- new documents

export function putDocument(screen, { doc, things }) {
  const { tools, store, view } = screen;
  const [x, y] = tools.freePoint("doc", doc);
  Object.assign(doc, { x: Math.round(x - doc.width / 2), y: Math.round(y - doc.height / 2), z: topLayer(store.objects.values()) + 1 });
  store.edit([changeFor(doc), ...things.map(changeFor)]);
  tools.setTool("select");
  tools.select([doc.id], { isAlone: true });
  view.flyTo(view.cameraFor({ ...doc, height: Math.min(doc.height, 900) }, { margin: 60, largest: 1 }));
  return doc;
}

export async function importWordFile(screen, file) {
  toast(`Читаю «${file.name}»…`);
  try {
    const { blocks, missed } = await readWord(new Uint8Array(await file.arrayBuffer()));
    const files = new Map();
    for (const block of blocks.filter(entry => entry.kind === "picture")) {
      const { type, bytes, name } = block.file;
      files.set(block, (await uploadBlob(screen.boardId, new Blob([bytes], { type }), name)).file);
    }
    putDocument(screen, makeDoc({ blocks, files, title: file.name.replace(/\.docx$/i, "") }));
    toast(`Документ на доске${missed.length ? `. Не перенеслось: ${missed.join(", ")}` : ""}`);
  } catch (error) {
    toast(`Файл Word не прочитан: ${error.message}`, { isBad: true });
  }
}

// A dropped file of Word: a document that is edited here, or the file as it is.
export function askDocument(screen, file, place) {
  const choice = (name, title, about, run) => element("button", { type: "button", class: "template", "data-word": name, onclick: () => {
    close();
    run();
  } }, element("b", {}, title), element("span", { class: "muted" }, about));
  const close = openDialog(file.name, element("div", { class: "templates" },
    choice("doc", "Документом", "текст, списки, таблицы и картинки можно править на доске", () => importWordFile(screen, file)),
    choice("file", "Файлом", "карточка с файлом, его можно скачать", () => screen.addFiles([file], place, { isAsIs: true }))));
}

export function openTemplates(screen, anchor) {
  openMenu(anchor, Object.entries(DOC_TEMPLATES).map(([name, { title, summary }]) => element("button", { type: "button", class: "template",
    "data-doctemplate": name, onclick: () => {
      const made = docFromTemplate(name);
      made.doc.text = title;
      putDocument(screen, made);
      document.querySelector(".menu")?.remove();
    } }, element("b", {}, title), element("span", { class: "muted" }, summary))), { className: "doctemplates" });
}
