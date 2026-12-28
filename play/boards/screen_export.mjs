// Taking a board out: PNG, SVG, PDF, tables for Excel, Mermaid, JSON Canvas, printing. Everything is made here in the browser.
import { NOTE_COLUMNS, noteRows } from "./shared/contents.mjs";
import { boundsOf, growBounds, uniteBounds } from "./shared/geometry.mjs";
import { renderSvg } from "./shared/svg.mjs";
import { toJsonCanvas } from "./shared/canvas_format.mjs";
import { toMermaid } from "./shared/mermaid.mjs";
import { buildPdf } from "./shared/pdf.mjs";
import { rowsOf, toCsv } from "./shared/widget_table.mjs";
import { blobToAddress, readPicture } from "./api.mjs";
import { element, field, openDialog, saveFile, toast } from "./dom.mjs";

const SIZES = [["0", "Обычный"], ["1600", "1600 точек"], ["4000", "4000 точек"], ["8000", "8000 точек"]];
const SLIDE_PIXELS = 2200;
const POINTS_IN_PIXEL = 0.75;

export const withExport = Base => class extends Base {
  openExport() {
    const { store, tools } = this;
    const chosen = tools.selected.filter(object => object.type !== "comment");
    const what = chosen.length ? `Скачается выбранное: ${chosen.length}` : "Скачается вся доска";
    const size = element("select", { "data-export-size": "" }, SIZES.map(([value, label]) => element("option", { value }, label)));
    const clear = element("input", { type: "checkbox", "data-export-clear": "" });
    const run = make => async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await make(chosen);
        close();
      } catch (error) {
        toast(`Не получилось: ${error.message}`, { isBad: true });
        button.disabled = false;
      }
    };
    const row = (name, title, about, make) => element("button", { type: "button", class: "template", "data-export": name,
      onclick: run(make) }, element("b", {}, title), element("span", { class: "muted" }, about));
    const close = openDialog("Скачать", [element("p", { class: "muted" }, store.objects.size ? what : "Доска пустая"),
      element("div", { class: "exportlook" }, field("Размер PNG", size), element("label", { class: "check" }, clear, "Без фона")),
      element("div", { class: "templates" },
        row("png", "PNG", "картинка для чата и документа",
          objects => this.savePng(objects, { side: Number(size.value), isClear: clear.checked })),
        row("svg", "SVG", "картинка без потери чёткости", objects => this.saveSvg(objects, { isClear: clear.checked })),
        row("pdf", "PDF", this.framesToShow().length && !chosen.length ? "рамка на страницу" : "одна страница",
          objects => this.savePdf(objects)),
        row("print", "Печать", "на принтер", objects => this.print(objects)),
        row("csv", "Таблица для Excel", "стикеры и таблицы, CSV", objects => this.saveCsv(objects)),
        row("mermaid", "Mermaid", "схема или карта мыслей текстом", objects => this.saveMermaid(objects)),
        row("canvas", "JSON Canvas", "всё содержимое, открывается в Obsidian и загружается обратно", () => this.saveCanvas()))],
          { wide: true });
  }

  nameFor(extension) {
    return `${this.store.board.title}.${extension}`;
  }

  // The chosen things with everything that lies in the chosen frames.
  exportArea(chosen) {
    const bounds = chosen.length ? uniteBounds(chosen.map(object => this.view.drawingOf(object).bounds)
      .filter(Boolean)) : this.view.contentBounds();
    if (!bounds) {
      throw new Error("доска пустая");
    }
    const hasFrame = chosen.some(object => object.type === "frame");
    return hasFrame ? growBounds({ ...bounds, y: bounds.y - 30, height: bounds.height + 30 }, 20) : growBounds(bounds, 30);
  }

  async savePng(chosen, look) {
    saveFile(this.nameFor("png"), await this.view.toPicture(this.exportArea(chosen), look));
  }

  async saveSvg(chosen, { isClear = false } = {}) {
    const pictures = new Map();
    const objects = [...this.store.objects.values()];
    for (const { file } of objects.filter(object => object.file && ["picture", "link", "embed"].includes(object.type))) {
      if (!pictures.has(file)) {
        pictures.set(file, await blobToAddress(await readPicture(file)));
      }
    }
    const { svg } = renderSvg(objects, { area: this.exportArea(chosen), theme: this.view.theme, pictures, facts: this.view.facts,
      isClear });
    saveFile(this.nameFor("svg"), new Blob([svg], { type: "image/svg+xml" }));
  }

  // Sheets: every chosen frame, or every frame of the board, or, without frames, one sheet with everything.
  sheetsOf(chosen) {
    const frames = chosen.length ? chosen.filter(object => object.type === "frame") : this.framesToShow();
    return frames.length && (!chosen.length || frames.length === chosen.length) ? frames.map(boundsOf) : [this.exportArea(chosen)];
  }

  // Slides go out light whatever the theme of this screen is: they are printed and sent.
  async picturesOf(areas) {
    const pages = [];
    for (const area of areas) {
      this.say(`Готовлю страницы: ${pages.length + 1} из ${areas.length}`, true);
      const blob = await this.view.toPicture(area, { type: "image/jpeg", side: SLIDE_PIXELS, isLight: true });
      const picture = await createImageBitmap(blob);
      pages.push({ blob, across: picture.width, down: picture.height, width: area.width, height: area.height });
      picture.close();
    }
    this.hint.hidden = true;
    return pages;
  }

  async savePdf(chosen = []) {
    const pages = await this.picturesOf(this.sheetsOf(chosen));
    const sheets = await Promise.all(pages.map(async ({ blob, ...page }) => ({ ...page, jpeg: new Uint8Array(await blob.arrayBuffer()),
      width: page.width * POINTS_IN_PIXEL, height: page.height * POINTS_IN_PIXEL })));
    saveFile(this.nameFor("pdf"), new Blob([buildPdf(sheets, { title: this.store.board.title })], { type: "application/pdf" }));
  }

  async saveSlides() {
    try {
      await this.savePdf();
    } catch (error) {
      toast(`Не получилось: ${error.message}`, { isBad: true });
    }
  }

  // The pages are put under the board on this very page and only the printer sees them.
  async print(chosen) {
    const pages = await this.picturesOf(this.sheetsOf(chosen));
    const addresses = pages.map(({ blob }) => URL.createObjectURL(blob));
    const paper = element("div", { class: "paper" }, addresses.map(address => element("img", { src: address, alt: "" })));
    document.body.append(paper);
    await Promise.all([...paper.children].map(picture => picture.decode()));
    addEventListener("afterprint", () => {
      paper.remove();
      addresses.forEach(address => URL.revokeObjectURL(address));
    }, { once: true });
    window.print();
  }

  saveCsv(chosen) {
    const { objects } = this.store;
    const inside = new Set(chosen.map(object => object.id));
    const list = [...objects.values()].filter(object => !chosen.length || inside.has(object.id) || inside.has(object.frame));
    const tables = list.filter(object => object.type === "table");
    const notes = noteRows(list, objects);
    if (tables.length && (chosen.length || !notes.length)) {
      tables.forEach((table, index) => saveFile(`${this.store.board.title}${index ? ` ${index + 1}` : ""}.csv`,
        new Blob([toCsv(rowsOf(table))], { type: "text/csv" })));
      return;
    }
    if (!notes.length) {
      throw new Error("здесь нет ни стикеров, ни таблиц");
    }
    saveFile(this.nameFor("csv"), new Blob([toCsv([NOTE_COLUMNS, ...notes])], { type: "text/csv" }));
  }

  saveMermaid(chosen) {
    const { objects } = this.store;
    const inside = new Set(chosen.map(object => object.id));
    const list = [...objects.values()].filter(object => !chosen.length || inside.has(object.id) || inside.has(object.frame)
      || (object.type === "connector" && inside.has(object.fromId) && inside.has(object.toId)));
    saveFile(this.nameFor("mmd"), new Blob([toMermaid(list)], { type: "text/plain" }));
  }

  async saveCanvas() {
    const canvas = toJsonCanvas([...this.store.objects.values()], this.store.board);
    saveFile(this.nameFor("canvas"), new Blob([JSON.stringify(canvas, null, 1)], { type: "application/json" }));
  }
};
