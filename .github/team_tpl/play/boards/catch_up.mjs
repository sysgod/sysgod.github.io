// What changed without me: a walk place by place, and marks around everything that changed (spec BD-03 §19-§20).
import { call } from "./api.mjs";
import { collect } from "./blocks.mjs";
import { element, iconButton, timeAgo, toast } from "./dom.mjs";
import { choose, many } from "./page_parts.mjs";
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { personColor } from "./view.mjs";

const TERMS = [["0", "с прошлого раза"], ["7", "за неделю"], ["14", "за две недели"], ["30", "за месяц"]];
const KIND_WORD = { new: "новое", changed: "изменено", moved: "передвинуто", gone: "убрано", talk: "обсуждение" };
const LINE = 3;
const LETTERS = 12;
const GAP = 6;
const LABEL = 18;

export class CatchUp {
  constructor(screen) {
    this.screen = screen;
    this.bar = null;
    this.marks = new Map();
    this.isLit = false;
    this.paint = context => this.draw(context);
    screen.view.overlays.push(this.paint);
  }

  close() {
    this.stop();
  }

  async load(days = 0) {
    const answer = await call("catch_up", { board: this.screen.boardId, ...(days ? { days } : {}) });
    this.marks = new Map(answer.steps.flatMap(step => step.entries).filter(entry => entry.kind !== "gone")
      .map(entry => [entry.object, entry]));
    return answer;
  }

  // ---------------------------------------------------------------- marks on the board

  async light(isOn, days = 0) {
    if (isOn) {
      const { objects } = await this.load(days);
      if (!objects) {
        toast("За это время никто ничего не поменял");
        return;
      }
      toast(`Подсвечено: ${many(objects, "место", "места", "мест")}`);
    }
    this.isLit = isOn;
    this.screen.view.invalidate();
  }

  boundsFor(id) {
    const { view, store } = this.screen;
    const object = store.objects.get(id);
    return !object ? null : object.type === "comment" ? view.pinBounds(object) : view.drawingOf(object).bounds || boundsOf(object);
  }

  draw(context) {
    if (!this.isLit && !this.bar) {
      return;
    }
    const { view } = this.screen;
    for (const [id, { people }] of this.marks) {
      const bounds = this.boundsFor(id);
      if (!bounds || (this.bar && !this.isLit && !this.step?.objects.includes(id))) {
        continue;
      }
      // Overlays are painted in pixels of the screen.
      const [left, top] = view.toScreen(bounds.x, bounds.y);
      const [right, bottom] = view.toScreen(bounds.x + bounds.width, bounds.y + bounds.height);
      const color = personColor(people[0]);
      context.save();
      context.strokeStyle = color;
      context.lineWidth = LINE;
      context.setLineDash([8, 5]);
      context.strokeRect(left - GAP, top - GAP, right - left + GAP * 2, bottom - top + GAP * 2);
      context.fillStyle = color;
      context.font = `600 ${LETTERS}px "Segoe UI", system-ui, sans-serif`;
      const label = people.length > 1 ? `${people[0]} +${people.length - 1}` : people[0];
      context.fillRect(left - GAP - LINE / 2, top - GAP - LABEL, context.measureText(label).width + 10, LABEL);
      context.fillStyle = "#ffffff";
      context.textAlign = "left";
      context.textBaseline = "alphabetic";
      context.fillText(label, left - GAP + 4, top - GAP - 5);
      context.restore();
    }
  }

  // ---------------------------------------------------------------- the walk

  async walk(days = 0) {
    this.stop();
    const answer = await this.load(days);
    const { page, view } = this.screen;
    const { steps } = answer;
    let index = 0;
    const title = element("b");
    const about = element("span", { class: "muted catchabout" });
    const go = change => {
      index = Math.max(0, Math.min(steps.length - 1, index + change));
      this.step = steps[index];
      previous.disabled = index === 0;
      next.disabled = index >= steps.length - 1;
      if (!this.step) {
        title.textContent = "Без вас ничего не поменялось";
        about.textContent = answer.since && !days ? `С ${timeAgo(answer.since)}` : "";
        return;
      }
      title.textContent = `${index + 1} из ${steps.length}. ${this.step.title}`;
      const kinds = Object.entries(Object.groupBy(this.step.entries, entry => entry.kind))
        .map(([kind, list]) => `${KIND_WORD[kind]}: ${list.length}`);
      about.textContent = `${this.step.people.join(", ")} · ${kinds.join(", ")} · ${timeAgo(this.step.entries[0].created)}`;
      const bounds = uniteBounds(this.step.objects.map(id => this.boundsFor(id)).filter(Boolean));
      if (bounds) {
        view.flyTo(view.cameraFor(bounds, { margin: 80, bottom: 96, largest: 1 }));
      }
      view.invalidate();
    };
    const previous = iconButton("back", "Предыдущее место", () => go(-1), { "data-action": "catch-back" });
    const next = iconButton("next", "Следующее место", () => go(1), { "data-action": "catch-next" });
    const term = choose(TERMS, String(days), value => this.walk(Number(value)).catch(error => toast(error.message, { isBad: true })),
      { "aria-label": "За какое время", "data-action": "catch-term" });
    this.bar = element("div", { class: "trackbar catchbar", role: "group", "aria-label": "Что поменялось без меня" }, previous, next,
      element("div", { class: "catchwords" }, title, about), ...collect("catchParts", this.screen, days), term, iconButton("close", "Закрыть", () => this.stop(),
        { "data-action": "catch-close" }));
    this.screen.side.close();
    page.append(this.bar);
    go(0);
  }

  stop() {
    this.bar?.remove();
    this.bar = null;
    this.step = null;
    this.screen.view.invalidate();
  }

  // Said once at the opening, when others have worked here since last time.
  async greet(before) {
    if (!before) {
      return;
    }
    const { steps, objects } = await this.load().catch(() => ({ steps: [], objects: 0 }));
    if (objects && !this.bar && !this.screen.stop.signal.aborted) {
      toast(`Без вас поменялось: ${many(steps.length, "место", "места", "мест")}`, { action: "Показать", onAction: () => this.walk()
        .catch(() => {}) });
    }
  }
}
