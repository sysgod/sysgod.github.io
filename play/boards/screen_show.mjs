// The show: frame after frame on the whole screen. Keys, buttons, a press on the right or left half; notes only for the one who shows.
// Parts of the blocks (showParts) may take a press for themselves: press(event) -> true, and hear the end: end(). While a show is on,
// screen.showing = { frames, go(step), goTo(id), finish(), pause(), resume(), isPaused }: a walk over the board and back, a jump.
import { isHidden, shortText } from "./shared/objects.mjs";
import { topFrames } from "./shared/frames.mjs";
import { shownSlides } from "./shared/deck_slides.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { collect } from "./blocks.mjs";
import { element, iconButton, toast } from "./dom.mjs";

const STEP_KEYS = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, " ": 1, Enter: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 };
const PRESS_REACH = 8;

export const withShow = Base => class extends Base {
  // From a slide on: only its deck.
  framesToShow(startId = "") {
    const { objects } = this.store;
    const deck = objects.get(objects.get(startId)?.frame);
    if (deck?.type === "deck") {
      return shownSlides(deck, objects);
    }
    return topFrames(objects).filter(frame => !isHidden(frame, objects));
  }

  present(startId = "") {
    const frames = this.framesToShow(startId);
    if (!frames.length) {
      toast("Показывать нечего: все рамки скрыты");
      return;
    }
    this.showing?.finish();
    let index = Math.max(0, frames.findIndex(frame => frame.id === startId));
    const before = this.view.camera;
    const title = element("span", { class: "grow" });
    const notes = element("div", { class: "shownotes", hidden: true });
    const go = step => {
      index = Math.max(0, Math.min(frames.length - 1, index + step));
      const frame = frames[index];
      title.textContent = `${index + 1} из ${frames.length}. ${shortText(frame, 50)}`;
      previous.disabled = index === 0;
      next.disabled = index === frames.length - 1;
      notes.textContent = frame.notes || "К этой рамке заметок нет";
      this.view.flyTo(this.view.cameraFor(boundsOf(frame), { margin: 16, bottom: 56, largest: 3, isBare: true }));
      brought.forEach(part => part.frame?.(frame, { go, index, count: frames.length }));
    };
    const brought = collect("showParts", this);
    const previous = iconButton("back", "Назад", () => go(-1), { "data-action": "previous" });
    const next = iconButton("next", "Дальше", () => go(1), { "data-action": "next" });
    const noteButton = frames.some(frame => frame.notes) ? iconButton("doc", "Заметки ведущего", () => {
      notes.hidden = !notes.hidden;
      noteButton.setAttribute("aria-pressed", String(!notes.hidden));
    }, { "data-action": "notes", "aria-pressed": "false" }) : null;
    const show = new AbortController();
    const onKey = event => {
      // A field or a window over the show keeps its own keys.
      if (this.showing.isPaused || event.target.closest?.("input, textarea, select")
        || document.querySelector(".layer, .menu, .showgrid")) {
        return;
      }
      const step = STEP_KEYS[event.key];
      if (event.key === "Escape") {
        finish();
      } else if (step || ["Home", "End"].includes(event.key)) {
        event.preventDefault();
        go(step || (event.key === "Home" ? -frames.length : frames.length));
      }
    };
    const dress = isOn => {
      this.page.classList.toggle("is-showing", isOn);
      this.tools.isPresenting = isOn;
      this.view.grid = isOn ? "none" : this.gridBefore;
      this.tools.setTool(isOn ? "hand" : "select");
      bar.hidden = !isOn;
      this.showing.isPaused = !isOn;
      this.view.invalidate();
    };
    const finish = () => {
      if (show.signal.aborted) {
        return;
      }
      show.abort();
      this.showing.isPaused || dress(false);
      this.showing = null;
      bar.remove();
      notes.remove();
      brought.forEach(part => part.end?.());
      this.view.flyTo(before);
    };
    const bar = element("div", { class: "showbar" }, previous, title, noteButton, ...brought.map(part => part.node), next,
      iconButton("close", "Закончить показ", finish, { "data-action": "finish" }));
    this.side.close();
    this.gridBefore = this.view.grid;
    this.showing = { frames, go, finish, isPaused: false, frame: () => frames[index],
      goTo: id => go(frames.findIndex(frame => frame.id === id) - index),
      pause: () => {
        notes.hidden = true;
        dress(false);
      }, resume: () => {
        this.side.close();
        dress(true);
        go(0);
      } };
    dress(true);
    this.page.append(notes, bar);
    const { signal } = show;
    this.stop.signal.addEventListener("abort", () => show.abort(), { signal });
    window.addEventListener("keydown", onKey, { capture: true, signal });
    // A press without a drag goes on: the left third of the screen goes back. A drag still moves the picture.
    let pressed = null;
    this.view.canvas.addEventListener("pointerdown", event => {
      pressed = event.isPrimary && !this.showing.isPaused ? event : null;
    }, { signal });
    this.view.canvas.addEventListener("pointerup", event => {
      if (pressed && event.isPrimary && Math.hypot(event.clientX - pressed.clientX, event.clientY - pressed.clientY) < PRESS_REACH
        && !brought.some(part => part.press?.(event))) {
        go(event.clientX < this.view.width / 3 ? -1 : 1);
      }
    }, { signal });
    go(0);
  }
};
