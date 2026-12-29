// What can be done with a deck on the board and in the focus alike: a new deck, a slide by a ready layout, taking frames, order, removal.
import { makeDeck, moveSlides, slideChanges, takeFrames, takeOutSlide } from "./shared/deck_make.mjs";
import { makeSlide, SLIDE_LAYOUTS } from "./shared/deck_layouts.mjs";
import { SLIDE, shownSlides, slidesOf } from "./shared/deck_slides.mjs";
import { carriedWith, shiftChanges } from "./shared/layout.mjs";
import { looseEnds } from "./shared/geometry.mjs";
import { changeFor, topLayer } from "./shared/objects.mjs";
import { element, openMenu, toast } from "./dom.mjs";
import { paintSlide } from "./slide_picture.mjs";

const FACE = 168;

export const deckOf = (store, object) => {
  const holder = object?.type === "frame" && object.frame && store.objects.get(object.frame);
  return holder && holder.type === "deck" ? holder : null;
};
export const mayChange = (store, deck) => store.canEdit && !!deck && !deck.locked;

// Small pictures of the ready layouts; run(name).
export function chooseLayout(anchor, run) {
  const menu = openMenu(anchor, Object.entries(SLIDE_LAYOUTS).map(([name, { title }]) => {
    const [frame, ...things] = makeSlide(name, { x: 0, y: 0 });
    const canvas = element("canvas", { width: FACE * 2, height: Math.round(FACE * 2 * SLIDE.height / SLIDE.width), "aria-hidden": "true" });
    paintSlide(canvas, frame, new Map([frame, ...things].map(object => [object.id, object])), { picture: () => null, things });
    return element("button", { type: "button", class: "slidelayout", role: "menuitem", "data-layout": name, onclick: () => {
      document.querySelector(".menu")?.remove();
      run(name);
    } }, canvas, element("span", {}, title));
  }), { className: "slidelayouts" });
  return menu;
}

// -> the number of the new slide, or "".
export function addSlide({ store }, deck, layout, after = "end") {
  try {
    const { slide, changes } = slideChanges(deck, store.objects, layout, { after });
    store.edit(changes);
    return slide.id;
  } catch (error) {
    toast(error.message, { isBad: true });
    return "";
  }
}

export function newDeck(screen, layout = "cover") {
  const { store, tools, view } = screen;
  if (!store.canEdit) {
    return null;
  }
  tools.commitText();
  const deck = makeDeck({ z: topLayer(store.objects.values()) + 1 });
  const [x, y] = tools.freePoint("deck", deck);
  Object.assign(deck, { x: Math.round(x - deck.width / 2), y: Math.round(y - deck.height / 2) });
  const { changes } = slideChanges(deck, new Map(store.objects).set(deck.id, deck), layout);
  store.edit([changeFor(deck), ...changes]);
  tools.setTool("select");
  tools.select([deck.id], { isAlone: true });
  view.flyTo(view.cameraFor(store.objects.get(deck.id), { margin: 60, largest: 1 }));
  return deck;
}

// Chosen frames go into this deck, or into a new one that stands where they stood.
export function framesToDeck(screen, frames, deck = null) {
  const { store, tools } = screen;
  const wanted = [...frames].sort((first, second) => (first.order ?? 100001) - (second.order ?? 100001) || first.y - second.y
    || first.x - second.x);
  if (deck) {
    store.edit(takeFrames(deck, store.objects, wanted));
  } else {
    const made = makeDeck({ x: Math.min(...frames.map(frame => frame.x)) - 24, y: Math.min(...frames.map(frame => frame.y)) - 92,
      z: topLayer(store.objects.values()) + 1 });
    store.edit([changeFor(made), ...takeFrames(made, new Map(store.objects).set(made.id, made), wanted)]);
    tools.select([made.id], { isAlone: true });
  }
  toast(frames.length === 1 ? "Рамка теперь слайд" : `Рамок стало слайдами: ${frames.length}`, { action: "Вернуть",
    onAction: () => store.undo() });
}

export function orderSlide(store, deck, id, after) {
  store.edit(moveSlides(deck, store.objects, [id], after));
}

export function takeOut(screen, slide) {
  const { store, tools } = screen;
  const deck = deckOf(store, slide);
  const { set, x, y } = takeOutSlide(deck, slide, store.objects);
  const shifted = shiftChanges(carriedWith([slide.id], store.objects), x - slide.x, y - slide.y, store.objects);
  store.edit(shifted.map(change => (change.id === slide.id ? { id: slide.id, set: { ...change.set, ...set } } : change)));
  tools.select([slide.id], { isAlone: true });
  tools.showWhole(store.objects.get(slide.id));
}

export function removeSlide({ store }, slide) {
  const ids = [...carriedWith([slide.id], store.objects)];
  store.edit([...looseEnds(ids, store.objects), ...ids.map(id => ({ id, set: { deleted: true } }))]);
  const step = store.undoSteps.at(-1);
  toast("Слайд убран", { action: "Вернуть", onAction: () => store.undoOnly(step) });
}

// The copy stands right after the slide.
export function copySlide(screen, slide) {
  const { tools, store } = screen;
  const before = tools.selection;
  tools.select([slide.id], { isAlone: true });
  tools.insert(tools.gather(), { x: Math.round(slide.width / 5), y: 0 });
  const [made] = tools.selected.filter(object => object.type === "frame");
  tools.select([...before], { isAlone: true });
  return made && store.objects.has(made.id) ? made.id : "";
}

export function showDeck(screen, deck, from = "") {
  const slides = shownSlides(deck, screen.store.objects);
  if (!slides.length) {
    toast(slidesOf(deck, screen.store.objects).length ? "Показывать нечего: все слайды скрыты" : "Сначала добавьте слайд");
    return;
  }
  screen.present(slides.some(slide => slide.id === from) ? from : slides[0].id);
}
