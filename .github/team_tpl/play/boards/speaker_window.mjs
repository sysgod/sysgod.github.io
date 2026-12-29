// Notes of the speaker in a window of their own: it stays with the speaker while the board is shown to others on a wall or in a call.
import { shortText } from "./shared/objects.mjs";
import { element, toast } from "./dom.mjs";

const LOOK = `:root { color-scheme: light dark; } body { margin: 0; padding: 18px; font: 18px/1.5 "Segoe UI", system-ui, sans-serif;
  display: flex; flex-direction: column; gap: 12px; height: 100vh; box-sizing: border-box; }
  h1 { font-size: 20px; margin: 0; } #notes { flex: 1; overflow: auto; white-space: pre-wrap; font-size: 20px; }
  #next, #clock { opacity: .75; font-size: 15px; } #row { display: flex; gap: 8px; align-items: center; }
  button { font: inherit; min-height: 48px; padding: 0 20px; border-radius: 10px;
  border: 1px solid currentColor; background: none; color: inherit;
  cursor: pointer; } #clock { margin-left: auto; font-variant-numeric: tabular-nums; }`;
const TICK_MS = 1000;

const passed = milliseconds => {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export class SpeakerWindow {
  constructor(screen) {
    this.screen = screen;
  }

  open(showing) {
    if (this.window && !this.window.closed) {
      this.window.focus();
      return;
    }
    const opened = window.open("", "", "popup,width=480,height=600");
    if (!opened) {
      toast("Браузер не дал открыть окно: разрешите всплывающие окна для этой страницы", { isBad: true });
      return;
    }
    const { document: paper } = opened;
    this.window = opened;
    this.started = Date.now();
    paper.title = "Заметки ведущего";
    this.title = element("h1", { id: "title" });
    this.notes = element("div", { id: "notes" });
    this.next = element("div", { id: "next" });
    this.clock = element("span", { id: "clock", title: "Сколько идёт показ" });
    const step = by => () => this.screen.showing?.go(by);
    paper.head.append(paper.adoptNode(element("style", {}, LOOK)));
    paper.body.append(...[this.title, this.notes, this.next, element("div", { id: "row" }, element("button", { type: "button", id: "back",
      onclick: step(-1) }, "Назад"), element("button", { type: "button", id: "forward", onclick: step(1) }, "Дальше"), this.clock)]
      .map(node => paper.adoptNode(node)));
    paper.addEventListener("keydown", event => {
      const by = { ArrowRight: 1, PageDown: 1, " ": 1, ArrowLeft: -1, PageUp: -1 }[event.key];
      by && step(by)();
    });
    this.timer = setInterval(() => (opened.closed ? this.close() : this.tick()), TICK_MS);
    this.tick();
    this.show(showing.frame(), showing);
  }

  tick() {
    const now = new Date().toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });
    this.clock.textContent = `${passed(Date.now() - this.started)} · ${now}`;
  }

  show(frame, showing) {
    if (!this.window || this.window.closed || !showing) {
      return;
    }
    const { frames } = showing;
    const index = frames.findIndex(other => other.id === frame.id);
    const fresh = this.screen.store.objects.get(frame.id) || frame;
    this.title.textContent = `${index + 1} из ${frames.length}. ${shortText(fresh, 80)}`;
    this.notes.textContent = fresh.notes || "К этой рамке заметок нет";
    this.next.textContent = frames[index + 1] ? `Дальше: ${shortText(frames[index + 1], 80)}` : "Это последняя рамка";
  }

  close() {
    clearInterval(this.timer);
    this.window?.close();
    this.window = null;
  }
}
