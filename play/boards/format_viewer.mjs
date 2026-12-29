// One document or one show by a link (#/format/<key>): no login, no board around it, nothing but looking.
import { shownSlides } from "./shared/deck_slides.mjs";
import { THEMES } from "./shared/draw.mjs";
import { addressOf } from "./api.mjs";
import { BlockList, marksAt } from "./doc_dom.mjs";
import { element, iconButton } from "./dom.mjs";
import { PrototypeShow } from "./proto_show.mjs";
import { keepPainted } from "./slide_picture.mjs";

const KEYS = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, " ": 1, Enter: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 };
const SWIPE = 40;

async function read(key) {
  const response = await fetch(`${addressOf("api")}/v1/format/${key}`).catch(() => null);
  const answer = await response?.json().catch(() => null);
  if (!response?.ok || !answer) {
    throw new Error(answer?.error || "Нет связи с сервисом. Проверьте интернет и откройте ссылку ещё раз");
  }
  return answer;
}

// Pictures of the link: only those that stand in what is shown.
function pictureReader(key, onReady) {
  const images = new Map();
  return id => {
    if (!images.has(id)) {
      images.set(id, null);
      fetch(`${addressOf("api")}/v1/format/${key}/file/${id}`).then(response => (response.ok ? response.blob() : null))
        .then(blob => blob && createImageBitmap(blob)).then(image => {
          images.set(id, image);
          onReady();
        }).catch(() => {});
    }
    return images.get(id);
  };
}

function showDoc(object, objects, picture) {
  const root = element("div", { class: "doctext", "aria-label": object.text || "Документ" });
  const list = new BlockList(root, { theme: () => (document.documentElement.dataset.theme === "dark" ? THEMES.dark : THEMES.light),
    objects: () => objects, picture, isOpenTalk: () => false });
  root.addEventListener("click", event => {
    const { link } = marksAt(event.target);
    if (link && !link.startsWith("#")) {
      window.open(link, "_blank", "noopener,noreferrer");
    }
  });
  const paper = element("article", { class: "docpaper" }, object.text ? element("h1", { class: "docname" }, object.text) : null, root);
  return { node: element("div", { class: "docsheet" }, paper), show: () => list.show(object), again: () => {} };
}

export function showSlides(deck, objects, picture, signal) {
  const slides = shownSlides(deck, objects);
  if (!slides.length) {
    return { node: element("div", { class: "state" }, element("h1", {}, "Здесь пока нет слайдов")), show: () => {}, again: () => {} };
  }
  let index = 0;
  const canvas = element("canvas", { role: "img" });
  const stage = element("div", { class: "slidestage" }, canvas);
  const count = element("span", { class: "grow" });
  const paint = () => {
    const slide = slides[index];
    const share = Math.min(stage.clientWidth / slide.width, stage.clientHeight / slide.height);
    const sharp = Math.min(2, devicePixelRatio || 1);
    Object.assign(canvas.style, { width: `${slide.width * share}px`, height: `${slide.height * share}px` });
    Object.assign(canvas, { width: Math.max(1, Math.round(slide.width * share * sharp)),
      height: Math.max(1, Math.round(slide.height * share * sharp)) });
    canvas.setAttribute("aria-label", slide.text || `Слайд ${index + 1}`);
    keepPainted(canvas, slide, objects, { picture });
    count.textContent = `${index + 1} из ${slides.length}${slide.text ? `. ${slide.text}` : ""}`;
    back.disabled = index === 0;
    next.disabled = index === slides.length - 1;
  };
  const go = step => {
    index = Math.max(0, Math.min(slides.length - 1, index + step));
    paint();
  };
  const back = iconButton("back", "Назад", () => go(-1), { "data-action": "previous" });
  const next = iconButton("next", "Дальше", () => go(1), { "data-action": "next" });
  const node = element("section", { class: "slideshow" }, stage, element("div", { class: "slidebar" }, back, count, next,
    iconButton("fit", "Во весь экран", () => (document.fullscreenElement ? document.exitFullscreen() : node.requestFullscreen()),
      { "data-action": "whole" })));
  addEventListener("keydown", event => {
    if (KEYS[event.key] && !event.target.closest("button")) {
      event.preventDefault();
      go(KEYS[event.key]);
    }
  }, { signal });
  addEventListener("resize", paint, { signal });
  let start = null;
  stage.addEventListener("pointerdown", event => {
    start = event.clientX;
  });
  stage.addEventListener("pointerup", event => {
    const { left, width } = stage.getBoundingClientRect();
    const way = event.clientX - (start ?? event.clientX);
    go(Math.abs(way) > SWIPE ? -Math.sign(way) : event.clientX < left + width / 3 ? -1 : 1);
  });
  return { node, show: paint, again: paint };
}

export async function openSharedFormat({ root, showState }, key) {
  showState("Открываю", "Одну минуту…");
  let answer;
  try {
    answer = await read(key);
  } catch (error) {
    showState("Ссылка не открывается", error.message);
    return;
  }
  const objects = new Map(answer.objects.map(object => [object.id, object]));
  const object = objects.get(answer.id);
  const stop = new AbortController();
  addEventListener("hashchange", () => stop.abort(), { signal: stop.signal });
  if (object.type === "prototype") {
    document.title = answer.title || "Прототип";
    root.replaceChildren();
    const read = id => fetch(`${addressOf("api")}/v1/format/${key}/file/${id}`).then(response => (response.ok ? response.blob() : null));
    new PrototypeShow({ prototype: object.id, objects: () => objects, read }).open(root);
    return;
  }
  let part = null;
  const picture = pictureReader(key, () => part?.again());
  part = object.type === "deck" ? showSlides(object, objects, picture, stop.signal) : showDoc(object, objects, picture);
  document.title = answer.title || (object.type === "deck" ? "Слайды" : "Документ");
  root.replaceChildren(element("main", { class: `sharedformat of-${object.type}` }, part.node));
  part.show();
}
