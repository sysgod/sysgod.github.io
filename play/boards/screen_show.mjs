// The show: frame after frame on the whole screen. Keys, buttons, a press on the right or left half; notes only for the one who shows.
import { framesInOrder, isHidden, shortText } from "./shared/objects.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { element, iconButton, toast } from "./dom.mjs";

const STEP_KEYS = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, " ": 1, Enter: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 };
const PRESS_REACH = 8;

export const withShow = Base => class extends Base {
  framesToShow() {
    const { objects } = this.store;
    return framesInOrder([...objects.values()]).filter(frame => !isHidden(frame, objects));
  }

  present(startId = "") {
    const frames = this.framesToShow();
    if (!frames.length) {
      toast("Показывать нечего: все рамки скрыты");
      return;
    }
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
    };
    const previous = iconButton("back", "Назад", () => go(-1), { "data-action": "previous" });
    const next = iconButton("next", "Дальше", () => go(1), { "data-action": "next" });
    const noteButton = frames.some(frame => frame.notes) ? iconButton("doc", "Заметки ведущего", () => {
      notes.hidden = !notes.hidden;
      noteButton.setAttribute("aria-pressed", String(!notes.hidden));
    }, { "data-action": "notes", "aria-pressed": "false" }) : null;
    const show = new AbortController();
    const onKey = event => {
      const step = STEP_KEYS[event.key];
      if (event.key === "Escape") {
        finish();
      } else if (step || ["Home", "End"].includes(event.key)) {
        event.preventDefault();
        go(step || (event.key === "Home" ? -frames.length : frames.length));
      }
    };
    const finish = () => {
      show.abort();
      bar.remove();
      notes.remove();
      this.page.classList.remove("is-showing");
      this.tools.isPresenting = false;
      this.view.grid = this.gridBefore;
      this.tools.setTool("select");
      this.view.flyTo(before);
    };
    const bar = element("div", { class: "showbar" }, previous, title, noteButton, next,
      iconButton("close", "Закончить показ", finish, { "data-action": "finish" }));
    this.side.close();
    this.tools.setTool("hand");
    this.tools.isPresenting = true;
    this.gridBefore = this.view.grid;
    this.view.grid = "none";
    this.page.classList.add("is-showing");
    this.page.append(notes, bar);
    const { signal } = show;
    this.stop.signal.addEventListener("abort", () => show.abort(), { signal });
    window.addEventListener("keydown", onKey, { capture: true, signal });
    // A press without a drag goes on: the left third of the screen goes back. A drag still moves the picture.
    let pressed = null;
    this.view.canvas.addEventListener("pointerdown", event => {
      pressed = event.isPrimary ? event : null;
    }, { signal });
    this.view.canvas.addEventListener("pointerup", event => {
      if (pressed && event.isPrimary && Math.hypot(event.clientX - pressed.clientX, event.clientY - pressed.clientY) < PRESS_REACH) {
        go(event.clientX < this.view.width / 3 ? -1 : 1);
      }
    }, { signal });
    go(0);
  }
};
