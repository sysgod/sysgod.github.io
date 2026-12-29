// Taking a board out: PNG, SVG, PDF, tables for Excel, Mermaid, JSON Canvas, printing. Everything is made here in the browser.
import { NOTE_COLUMNS, noteRows } from "./shared/contents.mjs";
import { boundsOf, growBounds, uniteBounds } from "./shared/geometry.mjs";
import { pictureIn } from "./shared/names.mjs";
import { leavingOf } from "./shared/frames.mjs";
import { renderSvg } from "./shared/svg.mjs";
import { ticksOfBoard } from "./closed_ticks.mjs";
import { toJsonCanvas } from "./shared/canvas_format.mjs";
import { toMermaid } from "./shared/mermaid.mjs";
import { rowsOf, toCsv } from "./shared/widget_table.mjs";
import { blobToAddress, readPicture } from "./api.mjs";
import { collect } from "./blocks.mjs";
import { pickArea } from "./area_picker.mjs";
import { vectorPdf } from "./pdf_sheets.mjs";
import { element, field, openDialog, saveFile, toast } from "./dom.mjs";
import { assertTake, mayTake } from "./take_guard.mjs";

const SIZES = [["0", "Обычный"], ["1600", "1600 точек"], ["4000", "4000 точек"], ["8000", "8000 точек"]];
const SLIDE_PIXELS = 2200;

export const withExport = Base => class extends Base {
  // area: a part of the board that was drawn by hand; without it the chosen things or the whole board go out.
  openExport(area = null) {
    if (!mayTake("export")) {
      toast("Эту доску нельзя скачивать: так решил её владелец или её метка");
      return;
    }
    const { store, tools } = this;
    const chosen = tools.selected.filter(object => object.type !== "comment");
    const what = area ? "Скачается выделенная область" : chosen.length ? `Скачается выбранное: ${chosen.length}` : "Скачается вся доска";
    const size = element("select", { "data-export-size": "" }, SIZES.map(([value, label]) => element("option", { value }, label)));
    const ticks = ticksOfBoard(store.objects, () => {
      this.exportOpened = ticks.opened();
    });
    this.exportOpened = [];
    const clear = element("input", { type: "checkbox", "data-export-clear": "" });
    const run = (make, name) => async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        assertTake("export", name);
        this.exportFrom = area;
        await make(area ? [] : chosen);
        close();
      } catch (error) {
        toast(`Не получилось: ${error.message}`, { isBad: true });
        button.disabled = false;
      } finally {
        this.exportFrom = null;
      }
    };
    const pick = async () => {
      close();
      const drawn = await pickArea(this);
      drawn && this.openExport(drawn);
    };
    const row = (name, title, about, make) => element("button", { type: "button", class: "template", "data-export": name,
      onclick: run(make, name) }, element("b", {}, title), element("span", { class: "muted" }, about));
    const close = openDialog("Скачать", [element("p", { class: "muted" }, store.objects.size ? what : "Доска пустая"), ticks.node,
      element("div", { class: "exportlook" }, field("Размер PNG", size), element("label", { class: "check" }, clear, "Без фона"),
        element("button", { type: "button", class: "ghost", "data-action": "export-area", onclick: pick }, "Выделить область")),
      element("div", { class: "templates" },
        row("png", "PNG", "картинка для чата и документа",
          objects => this.savePng(objects, { side: Number(size.value), isClear: clear.checked })),
        row("jpg", "JPG", "лёгкая картинка для почты",
          objects => this.savePng(objects, { side: Number(size.value), type: "image/jpeg" })),
        row("svg", "SVG", "картинка без потери чёткости", objects => this.saveSvg(objects, { isClear: clear.checked })),
        row("pdf", "PDF", this.framesToShow().length && !chosen.length && !area ? "рамка на страницу" : "одна страница",
          objects => this.savePdf(objects)),
        row("print", "Печать", "на принтер", objects => this.print(objects)),
        row("csv", "Таблица для Excel", "стикеры и таблицы, CSV", objects => this.saveCsv(objects)),
        row("mermaid", "Mermaid", "схема или карта мыслей текстом", objects => this.saveMermaid(objects)),
        row("canvas", "JSON Canvas", "всё содержимое, открывается в Obsidian и загружается обратно", () => this.saveCanvas()),
        ...collect("exports", this, chosen).map(({ name, title, about, make }) => row(name, title, about, make)))].filter(Boolean),
          { wide: true });
  }

  // What may leave the board now: without closed frames that were not ticked in the window.
  get leavingNow() {
    return leavingOf(this.store.objects, this.exportOpened).objects;
  }

  nameFor(extension) {
    return `${this.store.board.title}.${extension}`;
  }

  // The chosen things with everything that lies in the chosen frames.
  exportArea(chosen) {
    if (this.exportFrom) {
      return this.exportFrom;
    }
    const bounds = chosen.length ? uniteBounds(chosen.map(object => this.view.drawingOf(object).bounds)
      .filter(Boolean)) : this.view.contentBounds();
    if (!bounds) {
      throw new Error("доска пустая");
    }
    const hasFrame = chosen.some(object => object.type === "frame");
    return hasFrame ? growBounds({ ...bounds, y: bounds.y - 30, height: bounds.height + 30 }, 20) : growBounds(bounds, 30);
  }

  async savePng(chosen, look) {
    saveFile(this.nameFor(look?.type === "image/jpeg" ? "jpg" : "png"), await this.view.toPicture(this.exportArea(chosen),
      { ...look, opened: this.exportOpened }));
  }

  async saveSvg(chosen, { isClear = false } = {}) {
    const pictures = new Map();
    const objects = [...this.leavingNow.values()];
    for (const file of objects.map(pictureIn).filter(Boolean)) {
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
    if (this.exportFrom) {
      return [this.exportFrom];
    }
    const frames = chosen.length ? chosen.filter(object => object.type === "frame") : this.framesToShow().filter(frame => this.leavingNow.has(frame.id));
    return frames.length && (!chosen.length || frames.length === chosen.length) ? frames.map(boundsOf) : [this.exportArea(chosen)];
  }

  // Slides go out light whatever the theme of this screen is: they are printed and sent.
  async picturesOf(areas) {
    const pages = [];
    for (const area of areas) {
      this.say(`Готовлю страницы: ${pages.length + 1} из ${areas.length}`, true);
      const blob = await this.view.toPicture(area, { type: "image/jpeg", side: SLIDE_PIXELS, isLight: true, opened: this.exportOpened });
      const picture = await createImageBitmap(blob);
      pages.push({ blob, across: picture.width, down: picture.height, width: area.width, height: area.height });
      picture.close();
    }
    this.hint.hidden = true;
    return pages;
  }

  // Words stay words and links stay links (pdf_sheets.mjs).
  async savePdf(chosen = []) {
    const { title } = this.store.board;
    const say = (number, count) => this.say(`Готовлю страницы: ${number} из ${count}`, true);
    const { bytes, lost } = await vectorPdf(this, this.sheetsOf(chosen), { title, say }).finally(() => {
      this.hint.hidden = true;
    });
    saveFile(this.nameFor("pdf"), new Blob([bytes], { type: "application/pdf" }));
    lost && toast(`Картинок не загрузилось: ${lost}. В PDF на их месте пусто`, { isBad: true });
  }

  async saveSlides() {
    this.exportOpened = [];
    try {
      await this.savePdf();
    } catch (error) {
      toast(`Не получилось: ${error.message}`, { isBad: true });
    }
  }

  // The pages are put under the board on this very page and only the printer sees them.
  async print(chosen) {
    assertTake("export", "print");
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
    const objects = this.leavingNow;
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
    const objects = this.leavingNow;
    const inside = new Set(chosen.map(object => object.id));
    const list = [...objects.values()].filter(object => !chosen.length || inside.has(object.id) || inside.has(object.frame)
      || (object.type === "connector" && inside.has(object.fromId) && inside.has(object.toId)));
    saveFile(this.nameFor("mmd"), new Blob([toMermaid(list)], { type: "text/plain" }));
  }

  async saveCanvas() {
    const left = [...this.leavingNow.values()];
    const canvas = toJsonCanvas(left, this.store.board);
    saveFile(this.nameFor("canvas"), new Blob([JSON.stringify(canvas, null, 1)], { type: "application/json" }));
    const pages = left.filter(object => object.type === "page").length;
    pages && toast(`В JSON Canvas не поместились страницы HTML: ${pages}, остались карточки. С ними: «Копия со всеми файлами»`, { isBad: true });
  }
};
