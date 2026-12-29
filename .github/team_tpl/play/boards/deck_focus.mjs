// A deck on the whole screen (focus.mjs): a strip with all slides, row by row, the chosen slide large, its notes. Words on the slide are
// written right here; everything else on the board, one press away.
import { textHeight } from "./shared/draw.mjs";
import { slideRows, thingsOfSlide } from "./shared/deck_slides.mjs";
import { boundsOf, holdsPoint } from "./shared/geometry.mjs";
import { TRAITS } from "./shared/objects.mjs";
import { dragOrder } from "./drag_order.mjs";
import { deckEntries, saveSlide } from "./deck_files.mjs";
import { addSlide, chooseLayout, copySlide, mayChange, orderSlide, removeSlide, showDeck, takeOut } from "./deck_hands.mjs";
import { element, iconButton, openMenu } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { showSlides } from "./format_viewer.mjs";
import { keepPainted } from "./slide_picture.mjs";

const THUMB_SHARP = 2;
const THUMB_WIDTH = 176;
const NOTES_DELAY_MS = 600;
const STEP = { ArrowUp: -1, ArrowLeft: -1, PageUp: -1, ArrowDown: 1, ArrowRight: 1, PageDown: 1 };

class DeckFocus {
  constructor(host) {
    this.host = host;
    this.screen = host.screen;
    this.store = host.store;
    this.stop = new AbortController();
    this.painted = new WeakMap();
    this.chosen = "";
    const { signal } = this.stop;
    const wide = (name, label, run, more = {}) => element("button",
      { type: "button", class: "ghost", "data-action": name, onclick: run, ...more },
      more.face ? icon(more.face, 18) : null, element("span", {}, label));
    this.adder = wide("slide-add", "Слайд", event => chooseLayout(event.currentTarget, name => this.add(name)), { face: "plus" });
    this.bar = element("div", { class: "deckbar" }, this.adder,
      wide("deck-show", "Показ", () => this.show(), { face: "play" }), element("span", { class: "grow" }),
      this.place = element("span", { class: "muted" }),
      iconButton("more", "Со слайдом", event => openMenu(event.currentTarget, this.slideMenu()), { "data-action": "slide-menu" }));
    this.strip = element("div", { class: "deckstrip", "aria-label": "Слайды" });
    this.canvas = element("canvas", { role: "img" });
    this.stage = element("div", { class: "deckstage" }, this.canvas);
    this.notes = element("textarea", { class: "decknotes", rows: 2, maxlength: 5000, "aria-label": "Заметки ведущего",
      placeholder: "Заметки ведущего: их видите только вы, во время показа" });
    this.node = element("div", { class: "deckfocus" }, this.bar, this.strip, element("div", { class: "deckwork" }, this.stage, this.notes));
    host.box.append(this.node);
    this.notes.addEventListener("input", () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.saveNotes(), NOTES_DELAY_MS);
    }, { signal });
    this.notes.addEventListener("blur", () => this.saveNotes(), { signal });
    this.canvas.addEventListener("dblclick", event => this.write(event), { signal });
    this.strip.addEventListener("scroll", () => this.paintStrip(), { signal, passive: true });
    this.strip.addEventListener("contextmenu", event => {
      const thumb = event.target.closest("[data-order]");
      if (thumb) {
        event.preventDefault();
        this.choose(thumb.dataset.order);
        openMenu(thumb, this.slideMenu());
      }
    }, { signal });
    addEventListener("resize", () => this.paint(), { signal });
    if (this.mayEdit) {
      dragOrder(this.strip, { grip: ".thumbface", item: "[data-order]", into: ".deckrow", signal, onDrop: (id, _, target, place) =>
        this.drop(id, target, place) });
    }
    this.changed();
  }

  get deck() {
    return this.host.object;
  }

  get rows() {
    return slideRows(this.deck, this.store.objects);
  }

  get slide() {
    return this.store.objects.get(this.chosen) || null;
  }

  get mayEdit() {
    return mayChange(this.store, this.deck);
  }

  // ---------------------------------------------------------------- what is seen

  changed() {
    const rows = this.rows;
    const slides = rows.flat();
    if (!slides.some(slide => slide.id === this.chosen)) {
      this.saveNotes();
      this.chosen = slides[Math.min(this.index || 0, slides.length - 1)]?.id || "";
    }
    this.index = Math.max(0, slides.findIndex(slide => slide.id === this.chosen));
    const order = JSON.stringify([rows.map(row => row.map(slide => [slide.id, slide.text, slide.hidden, slide.width, slide.height])),
      this.mayEdit]);
    if (order !== this.order) {
      this.order = order;
      this.fillStrip(rows);
    }
    this.strip.querySelectorAll(".deckthumb").forEach(thumb => {
      thumb.classList.toggle("is-chosen", thumb.dataset.order === this.chosen);
      thumb.querySelector(".thumbface").setAttribute("aria-current", String(thumb.dataset.order === this.chosen));
    });
    this.adder.disabled = !this.mayEdit;
    this.place.textContent = slides.length ? `${this.index + 1} из ${slides.length}` : "";
    this.bar.querySelector("[data-action=slide-menu]").disabled = !slides.length;
    this.showNotes();
    this.paint();
  }

  fillStrip(rows) {
    let number = 0;
    const thumb = slide => {
      number += 1;
      const canvas = element("canvas", { "aria-hidden": "true", width: THUMB_WIDTH * THUMB_SHARP,
        height: Math.round(THUMB_WIDTH * THUMB_SHARP * slide.height / slide.width) });
      return element("div", { class: `deckthumb${slide.hidden ? " is-off" : ""}`, "data-order": slide.id },
        element("button", { type: "button", class: "thumbface", title: slide.text || `Слайд ${number}`,
          onclick: () => this.choose(slide.id) },
          canvas, element("span", { class: "thumbname" }, `${number}. ${slide.text || "Без названия"}`)));
    };
    const { scrollTop, scrollLeft } = this.strip;
    this.strip.replaceChildren(...rows.map((row, index) => element("section", { class: "deckrow", "data-row": row[0].id },
      rows.length > 1 ? element("h3", {}, `Ряд ${index + 1}`) : null, row.map(thumb))),
    rows.length && this.mayEdit ? element("section", { class: "deckrow is-new", "data-row": "" },
      element("button", { type: "button", class: "ghost", "data-action": "row-add",
        title: "Новый ряд слайдов. Сюда же можно перетащить слайд",
        onclick: event => chooseLayout(event.currentTarget, name => this.add(name, "row")) }, icon("plus", 16),
          element("span", {}, "Новый ряд")))
      : "");
    Object.assign(this.strip, { scrollTop, scrollLeft });
    if (!rows.length) {
      this.strip.append(element("p", { class: "empty" }, this.mayEdit ? "Слайдов ещё нет. Нажмите «Слайд» и выберите раскладку"
        : "Слайдов ещё нет"));
    }
  }

  picture = id => this.screen.view.pictureOf(id);

  paint() {
    const { slide, stage, canvas } = this;
    canvas.hidden = !slide;
    if (slide) {
      const share = Math.min((stage.clientWidth - 2) / slide.width, (stage.clientHeight - 2) / slide.height, 2);
      const sharp = Math.min(2, devicePixelRatio || 1);
      this.share = share;
      Object.assign(canvas.style, { width: `${slide.width * share}px`, height: `${slide.height * share}px` });
      Object.assign(canvas, { width: Math.max(1, Math.round(slide.width * share * sharp)),
        height: Math.max(1, Math.round(slide.height * share
        * sharp)) });
      canvas.setAttribute("aria-label", slide.text || "Слайд");
      keepPainted(canvas, slide, this.store.objects, { picture: this.picture });
    }
    this.paintStrip();
  }

  // Only the small pictures that are on the screen, and only when something on their slide is another one.
  paintStrip() {
    const room = this.strip.getBoundingClientRect();
    for (const thumb of this.strip.querySelectorAll(".deckthumb")) {
      const box = thumb.getBoundingClientRect();
      const slide = this.store.objects.get(thumb.dataset.order);
      if (!slide || box.bottom < room.top - 200 || box.top > room.bottom + 200 || box.right < room.left - 200 || box.left > room.right
          + 200) {
        continue;
      }
      const things = [slide, ...thingsOfSlide(slide, this.store.objects)];
      const known = this.painted.get(thumb);
      if (!known || known.length !== things.length || known.some((thing, index) => thing !== things[index])) {
        this.painted.set(thumb, things);
        keepPainted(thumb.querySelector("canvas"), slide, this.store.objects, { picture: this.picture });
      }
    }
  }

  showNotes() {
    const { slide } = this;
    this.notes.hidden = !slide || (!this.mayEdit && !slide.notes);
    this.notes.readOnly = !this.mayEdit;
    if (document.activeElement !== this.notes || this.notesOf !== this.chosen) {
      this.notes.value = slide?.notes || "";
    }
    this.notesOf = this.chosen;
  }

  saveNotes() {
    clearTimeout(this.timer);
    const slide = this.store.objects.get(this.notesOf);
    const words = this.notes.value.trim();
    if (slide && this.mayEdit && words !== (slide.notes || "")) {
      this.store.edit([{ id: slide.id, set: { notes: words || null } }]);
    }
  }

  // ---------------------------------------------------------------- what is done

  choose(id) {
    this.finishWriting?.();
    this.saveNotes();
    this.chosen = id;
    this.changed();
    const thumb = this.strip.querySelector(".deckthumb.is-chosen");
    thumb?.scrollIntoView({ block: "nearest", inline: "nearest" });
    // The hand of the drag keeps the press for itself, so the keys are moved here.
    thumb?.querySelector(".thumbface").focus({ preventScroll: true });
  }

  add(layout, after = this.slide || "end") {
    const id = addSlide(this.screen, this.deck, layout, after);
    if (id) {
      this.choose(id);
    }
  }

  drop(id, target, place) {
    const to = target.dataset.order && this.store.objects.get(target.dataset.order);
    const row = target.dataset.row && this.store.objects.get(target.dataset.row);
    const lastOfRow = row && this.rows.find(slides => slides[0].id === row.id).filter(slide => slide.id !== id).at(-1);
    const after = to ? place === "after" ? to : { before: to } : row ? lastOfRow : "row";
    if (after) {
      orderSlide(this.store, this.deck, id, after);
      this.choose(id);
    }
  }

  step(by) {
    const slides = this.rows.flat();
    const next = slides[Math.max(0, Math.min(slides.length - 1, this.index + by))];
    if (next) {
      this.choose(next.id);
    }
  }

  show() {
    const { host, screen, deck, chosen } = this;
    if (!host.isOnly) {
      host.close();
      showDeck(screen, deck, chosen);
      return;
    }
    const stop = new AbortController();
    const finish = () => {
      stop.abort();
      layer.remove();
    };
    const show = showSlides(deck, this.store.objects, this.picture, stop.signal);
    const layer = element("div", { class: "deckshow" }, show.node,
      iconButton("close", "Закончить показ", finish, { "data-action": "finish" }));
    addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        finish();
      }
    }, { signal: stop.signal, capture: true });
    this.node.append(layer);
    show.show();
  }

  slideMenu() {
    const { slide, mayEdit, screen, store, deck } = this;
    if (!slide) {
      return [];
    }
    const hide = () => store.edit([{ id: slide.id, set: { hidden: slide.hidden ? null : true } }]);
    const slides = this.rows.flat();
    return [
      this.host.isOnly ? null : { name: "slide_board", icon: "frame", label: "Править на доске", run: () => {
        this.host.close();
        screen.tools.select([slide.id], { isAlone: true });
        screen.view.flyTo(screen.view.cameraFor(boundsOf(slide), { margin: 60, largest: 1.5 }));
      } },
      mayEdit ? { name: "slide_name", icon: "edit", label: "Название слайда", run: () => this.rename() } : null,
      mayEdit ? { name: "slide_copy", icon: "copy", label: "Ещё один такой же",
        run: () => this.choose(copySlide(screen, slide) || slide.id) } : null,
      mayEdit && this.index > 0 ? { name: "slide_back", icon: "up", label: "Передвинуть раньше", run: () =>
        orderSlide(store, deck, slide.id, { before: slides[this.index - 1] }) } : null,
      mayEdit && this.index < slides.length - 1 ? { name: "slide_on", icon: "down", label: "Передвинуть позже", run: () =>
        orderSlide(store, deck, slide.id, slides[this.index + 1]) } : null,
      mayEdit ? { name: "slide_hide", icon: slide.hidden ? "eye" : "hidden", label: slide.hidden ? "Вернуть в показ"
        : "Скрыть, в показ не войдёт",
        run: hide } : null,
      { name: "slide_png", icon: "export", label: "Скачать этот слайд картинкой", run: () => saveSlide(screen, slide) },
      mayEdit ? { name: "slide_out", icon: "frame", label: "Вынуть из колоды", run: () => takeOut(screen, slide) } : null,
      mayEdit ? { name: "slide_remove", icon: "trash", label: "Убрать слайд", isBad: true, run: () => removeSlide(screen, slide) } : null,
    ];
  }

  rename() {
    const { slide } = this;
    const name = this.strip.querySelector(`[data-order="${slide.id}"] .thumbname`);
    const input = element("input", { class: "thumbinput", value: slide.text || "", maxlength: 200, "aria-label": "Название слайда" });
    let isDone = false;
    const save = () => {
      if (!isDone) {
        isDone = true;
        input.remove();
        this.store.edit([{ id: slide.id, set: { text: input.value.trim() } }]);
      }
    };
    input.addEventListener("blur", save);
    input.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key === "Enter" || event.key === "Escape") {
        input.value = event.key === "Escape" ? slide.text || "" : input.value;
        save();
      }
    });
    name.closest(".deckthumb").append(input);
    input.focus();
    input.select();
  }

  // Words on the slide itself: a double press puts a field exactly over them.
  write(event) {
    const { slide, share } = this;
    const box = this.canvas.getBoundingClientRect();
    const [x, y] = [slide.x + (event.clientX - box.left) / share, slide.y + (event.clientY - box.top) / share];
    const thing = thingsOfSlide(slide, this.store.objects).findLast(object => TRAITS.written.includes(object.type)
      && holdsPoint(boundsOf(object), x, y));
    if (!thing || !this.mayEdit || thing.locked) {
      return;
    }
    const room = this.stage.getBoundingClientRect();
    const area = element("textarea", { class: "slidewords", "aria-label": "Слова на слайде", maxlength: 5000 });
    area.value = thing.text || "";
    Object.assign(area.style, { left: `${box.left - room.left + (thing.x - slide.x) * share}px`,
      top: `${box.top - room.top + (thing.y - slide.y)
      * share}px`, width: `${thing.width * share}px`, height: `${Math.max(36, thing.height * share)}px`, fontSize: `${(thing.textSize || 20)
      * share}px`, fontWeight: thing.bold ? 700 : 400, textAlign: thing.align || (thing.type === "text" ? "left" : "center") });
    this.finishWriting = () => {
      this.finishWriting = null;
      area.remove();
      const now = this.store.objects.get(thing.id);
      const words = area.value.trim();
      if (now && words !== (now.text || "")) {
        const next = { ...now, text: words };
        this.store.edit([{ id: thing.id, set: { text: words, ...(now.type === "text" ? { height: textHeight(next) } : {}) } }]);
      }
    };
    area.addEventListener("blur", () => this.finishWriting?.());
    area.addEventListener("keydown", key => {
      key.stopPropagation();
      if (key.key === "Escape" || (key.key === "Enter" && (key.ctrlKey || key.metaKey))) {
        this.finishWriting?.();
      }
    });
    this.stage.append(area);
    area.focus();
    area.select();
  }

  key(event) {
    if (event.altKey && STEP[event.key] && this.mayEdit) {
      const slides = this.rows.flat();
      const next = slides[this.index + STEP[event.key]];
      if (next) {
        orderSlide(this.store, this.deck, this.chosen, STEP[event.key] > 0 ? next : { before: next });
      }
      return true;
    }
    if (STEP[event.key]) {
      this.step(STEP[event.key]);
      return true;
    }
    if (event.key === "F5" || (event.key === "Enter" && !event.target.closest?.("button"))) {
      this.show();
      return true;
    }
    if (["Delete", "Backspace"].includes(event.key) && this.slide && this.mayEdit) {
      removeSlide(this.screen, this.slide);
      return true;
    }
    return false;
  }

  close() {
    this.finishWriting?.();
    this.saveNotes();
    this.stop.abort();
    this.node.remove();
  }
}

export function deckFocus(host) {
  const focus = new DeckFocus(host);
  return { focus, close: () => focus.close(), changed: () => focus.changed(), key: event => focus.key(event),
    menu: () => deckEntries(host.screen, host.object) };
}
