// Scissors of a story: the start, the end and any piece of the middle are left out when it is played. The recording itself is not changed.
import { cleanCuts } from "./shared/kinds_talk.mjs";
import { element, iconButton, toast } from "./dom.mjs";
import { clock } from "./voice_note.mjs";

const SHORTEST = 0.2;

export class StoryScissors {
  // sound: what is playing; length(): seconds of the whole recording.
  constructor(screen, { id, sound, length, bar, onChange }) {
    Object.assign(this, { screen, id, sound, length, bar, onChange, isOpen: false, from: null });
  }

  get cuts() {
    return (this.screen.store.objects.get(this.id)?.cuts || []).map(([from, to]) => [from / 10, to / 10]);
  }

  turn() {
    this.isOpen = !this.isOpen;
    this.node?.remove();
    if (this.isOpen) {
      this.sound.pause();
      this.node = element("div", { class: "trackscissors", role: "group", "aria-label": "Вырезать" });
      this.bar.prepend(this.node);
      this.show();
    }
  }

  show() {
    const cut = (name, label, run) => element("button", { type: "button", class: "ghost small", "data-action": name, onclick: run }, label);
    const second = () => Math.round(this.sound.currentTime * 10) / 10;
    this.node.replaceChildren(element("p", { class: "muted" }, "Поставьте ползунок на место и выберите. Сама запись остаётся целой."),
      element("div", { class: "actions" }, cut("cut-start", "Начать отсюда", () => this.save([...this.cuts, [0, second()]])),
        cut("cut-end", "Закончить здесь", () => this.save([...this.cuts, [second(), this.length()]])),
        this.from === null ? cut("cut-from", "Вырезать с этого места", () => {
          this.from = second();
          this.show();
        }) : cut("cut-to", `до этого (с ${clock(this.from)})`, () => {
          const pair = [this.from, second()].sort((first, last) => first - last);
          this.from = null;
          this.save([...this.cuts, pair]);
        }), cut("cut-done", "Готово", () => this.turn())),
      element("div", { class: "actions" }, this.cuts.map((pair, index) => element("span", { class: "talkchip cutchip", "data-cut": index },
        `${clock(pair[0])}–${clock(pair[1])}`, iconButton("undo", "Вернуть этот кусок", () => this.save(this.cuts.filter((other, order) =>
          order !== index)), { class: "tool small", "data-action": "cut-back" })))));
  }

  save(cuts) {
    const kept = cuts.filter(([from, to]) => to - from >= SHORTEST);
    const sum = [...kept].sort((first, last) => first[0] - last[0]).reduce(([total, end], [from, to]) => [total + Math.max(0, to
      - Math.max(from, end)), Math.max(end, to)], [0, 0])[0];
    if (kept.length < cuts.length || sum >= this.length() - 1) {
      toast(kept.length < cuts.length ? "Кусок слишком короткий" : "Так от рассказа ничего не останется", { isBad: true });
      this.show();
      return;
    }
    const tenths = cleanCuts(kept.map(pair => pair.map(second => Math.round(second * 10))));
    this.screen.store.edit([{ id: this.id, set: { cuts: tenths.length ? tenths : null } }]);
    this.show();
    this.onChange();
  }
}
