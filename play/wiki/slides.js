// A page shown as slides on the whole screen (spec WK-05, block B1 «Показ слайдами»). A divider starts a new slide, the title and the sign
// of the page stand on the first one. A slide takes the size of the screen; what would be too small to read goes on to the next slide.
// Nothing can be changed here: every slide is a reader of its own piece of the text, so the page under it stays as it was.
import { iconButton, make } from "./dom.js";
import { readProps } from "./props.js";
import { pictureOf } from "./render.js";

const WORDS_WIDTH = 900;
const LEAST_ZOOM = 0.85;              // smaller than this is not read from the other end of a room
const STAGE_PART = 0.8;               // of the height of the window: the rest is the margin and the buttons
const MOST_ZOOM = 2;
const SWIPE = 50;

const UNSEEN = ["blank", "frontmatter", "comment", "divider"];
const isEmpty = rows => !rows.some(row => !UNSEEN.includes(row.kind) && (row.kind !== "paragraph" || row.value.trim()));

// Rows of a page -> [[top rows with everything inside them]], one list per slide.
export function slidesOf(editor) {
  const rows = editor.allRows();
  const slides = [[]];
  const mostHeight = innerHeight * STAGE_PART / LEAST_ZOOM;
  let top = null;                     // where the first block of this slide begins on the page
  const next = () => {
    slides.push([]);
    top = null;
  };
  let isTitleSeen = false;
  for (let index = 0; index < rows.length;) {
    const group = editor.groupOf(rows[index]);
    const [first] = group;
    index += Math.max(1, group.length);
    if (first.kind === "divider") {
      next();
      continue;
    }
    // The title stands on the first slide.
    if (!isTitleSeen && first.kind === "heading" && first.level === 1 && isEmpty(slides[0]) && slides.length === 1) {
      isTitleSeen = true;
      slides[0].push({ ...first, isTitle: true, id: first.id });
      continue;
    }
    const place = first.element?.getBoundingClientRect();
    const isSeen = place?.height > 0;
    const last = slides[slides.length - 1];
    if (isSeen && top !== null && place.bottom - top > mostHeight) {
      // A heading does not stay alone at the end of a slide.
      const carried = last[last.length - 1]?.kind === "heading" && !last[last.length - 1].isTitle ? [last.pop()] : [];
      next();
      slides[slides.length - 1].push(...carried);
    }
    slides[slides.length - 1].push(...group);
    if (isSeen) {
      top ??= place.top;
    }
  }
  return slides.map(list => list.filter(row => row.kind !== "comment" && row.kind !== "frontmatter"));
}

// screen: { page, editor, context(), makeReader(text) -> an editor nobody types in, from: a row to begin with }
export function showSlides({ page, editor, context, makeReader, from = null }) {
  const props = readProps(editor.readText());
  const lists = slidesOf(editor);
  const title = lists[0].find(row => row.isTitle);
  // { rows, isTitle }: the title first, then every slide that has something on it.
  const slides = [{ rows: [], isTitle: true, ids: title ? [title.id] : [] },
    ...lists.map(list => list.filter(row => !row.isTitle)).filter(list => !isEmpty(list))
    .map(list => ({ rows: list, ids: list.map(row => row.id) }))];
  let now = Math.max(0, from ? slides.findIndex(slide => slide.ids.includes(from.id)) : 0);
  const stage = make("div", { class: "slide-stage" });
  const count = make("span", { class: "slide-count", "aria-live": "polite", data: { role: "slide-count" } });
  const back = iconButton("chevron", "Назад", () => step(-1), { class: "is-back", data: { role: "slide-back" } });
  const forward = iconButton("chevron", "Дальше", () => step(1), { data: { role: "slide-next" } });
  const dialog = make("dialog", { class: "slides", "aria-label": `Показ: ${page.title}` }, stage,
    make("div", { class: "slide-tools" }, back, count, forward,
    iconButton("close", "Закончить показ (Esc)", () => dialog.close(), { data: { role: "slide-close" } })));

  function draw(slide) {
    if (slide.isTitle) {
      const cover = props.cover ? make("div", { class: "slide-cover" }, pictureOf(props.cover, "", context())) : null;
      return make("div", { class: "slide-title" }, cover, props.icon ? make("span", { class: "slide-sign", text: props.icon }) : null,
        make("h1", { text: page.title }));
    }
    const reader = makeReader(editor.markdownOf(slide.rows));
    reader.allRows().filter(reader.isToggle).forEach(row => {
      if (!reader.view.isOpen(row)) {
        row.isOpened = true;
        reader.redraw(row);
      }
    });
    return reader.root;
  }

  // The words take the size at which the slide fills the screen, and never one that cannot be read.
  function fit() {
    const words = stage.firstElementChild;
    if (!words) {
      return;
    }
    const [wide, tall] = [stage.clientWidth, stage.clientHeight];
    const width = Math.min(WORDS_WIDTH, wide);
    words.style.zoom = "1";
    words.style.width = `${width}px`;
    const room = Math.min(wide / width, tall / Math.max(1, words.offsetHeight), MOST_ZOOM);
    let zoom = Math.max(Math.min(1, wide / width, LEAST_ZOOM), room);
    words.style.zoom = String(zoom);
    // Wide tables and pictures change with the size: once more by what came out.
    const over = words.getBoundingClientRect().height / tall;
    if (over > 1 && zoom > LEAST_ZOOM) {
      zoom = Math.max(LEAST_ZOOM, zoom / over);
      words.style.zoom = String(zoom);
    }
    stage.classList.toggle("is-long", words.getBoundingClientRect().height > tall + 1);
  }

  function show() {
    const inside = draw(slides[now]);
    inside.classList.add("slide");
    stage.replaceChildren(inside);
    stage.scrollTop = 0;
    count.textContent = `${now + 1} из ${slides.length}`;
    back.disabled = now === 0;
    forward.disabled = now === slides.length - 1;
    fit();
    watch.disconnect();
    // Pictures, diagrams and films get their height later.
    stage.querySelectorAll("img, video, iframe").forEach(element => element.addEventListener("load", fit, { once: true }));
    watch.observe(stage);
  }
  const watch = new ResizeObserver(fit);

  function step(direction) {
    const next = Math.min(slides.length - 1, Math.max(0, now + direction));
    if (next !== now) {
      now = next;
      show();
    }
  }

  const KEYS = { ArrowRight: () => step(1), ArrowDown: () => step(1), PageDown: () => step(1), " ": () => step(1), Enter: () => step(1),
    ArrowLeft: () => step(-1),
    ArrowUp: () => step(-1), PageUp: () => step(-1), Backspace: () => step(-1), Home: () => step(-slides.length),
    End: () => step(slides.length),
    Escape: () => dialog.close() };
  dialog.addEventListener("keydown", event => {
    event.stopPropagation();
    const isButton = [" ", "Enter"].includes(event.key) && event.target.closest("button, a, summary, video, audio, input");
    if (KEYS[event.key] && !isButton && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      KEYS[event.key]();
    }
  });
  let touch = null;
  stage.addEventListener("touchstart", event => {
    touch = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  }, { passive: true });
  stage.addEventListener("touchend", event => {
    const moved = event.changedTouches[0].clientX - touch.x;
    if (Math.abs(moved) > SWIPE && Math.abs(moved) > 2 * Math.abs(event.changedTouches[0].clientY - touch.y)) {
      step(moved < 0 ? 1 : -1);
    }
  }, { passive: true });

  const onScreen = () => !document.fullscreenElement && dialog.close();
  dialog.addEventListener("close", () => {
    document.removeEventListener("fullscreenchange", onScreen);
    watch.disconnect();
    dialog.remove();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  });
  document.body.append(dialog);
  dialog.showModal();
  dialog.tabIndex = -1;
  dialog.focus();
  show();
  // Without the right to the whole screen (a phone of Apple, a refusal) the show fills the window.
  document.documentElement.requestFullscreen?.().then(() => document.addEventListener("fullscreenchange", onScreen)).catch(() => {});
  return dialog;
}

export const slidesEntry = run => ({ label: "Показать слайдами", icon: "play", note: "Ctrl+Alt+P", role: "slides", run });
