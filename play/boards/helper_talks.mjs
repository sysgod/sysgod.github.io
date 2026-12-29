// The assistant in the talks of a board: a long talk in a few lines, an offered edit with «было» and «станет» that is taken with one press.
import { element, toast } from "./dom.mjs";
import { ask, mayAsk, oops, putChanges, settled, working } from "./helper_work.mjs";
import { isWidget } from "./shared/objects.mjs";
import { widgetChange } from "./shared/widgets.mjs";
import { textHeight } from "./shared/draw.mjs";

const LONG_TALK = 4;
// What was told about a talk lives as long as the page; a new answer makes it old.
const told = new Map();

const button = (label, name, run, look = "ghost small") => element("button",
  { type: "button", class: look, "data-action": name, onclick: event => run(event.currentTarget) }, label);

function offerNode(screen, thread) {
  const { store } = screen;
  const object = store.objects.get(thread.target);
  const now = object?.[thread.offerField || "text"];
  const isOld = !object || now !== thread.offerWas;
  const decide = isTaken => {
    const set = { [thread.offerField || "text"]: thread.offerText };
    const step = putChanges(screen, [...(isTaken ? [{ id: object.id, set: isWidget(object) ? widgetChange(object, set)
      : { ...set, ...(object.type === "text" ? { height: textHeight({ ...object, ...set }) } : {}) } }] : []),
      { id: thread.id, set: { resolved: true } }]);
    toast(isTaken ? "Правка принята" : "Правка отклонена", { action: "Вернуть", onAction: () => step && store.undoOnly(step) });
  };
  return element("div", { class: "offeredit", "data-part": "offer" }, element("del", {}, thread.offerWas),
    element("ins", {}, thread.offerText),
    thread.resolved ? null : isOld ? element("p", { class: "muted" }, object ? "Эти слова уже поменяли" : "Этой вещи на доске уже нет")
      : store.canEdit ? element("div", { class: "actions" }, button("Принять", "offer-take", () => decide(true), "primary"),
        button("Не надо", "offer-leave", () => decide(false))) : element("p", { class: "muted" }, "Принимает тот, кто меняет доску"));
}

export function threadParts(screen, thread, replies) {
  const parts = thread.offerText !== undefined ? [offerNode(screen, thread)] : [];
  if (replies.length >= LONG_TALK - 1 && mayAsk(screen.store)) {
    const key = `${thread.id} ${replies.length}`;
    const known = told.get(key);
    parts.push(known ? element("div", { class: "talksummary", "data-part": "talk-summary" }, element("b", {}, "Кратко"),
      element("p", {}, known))
      : button("Кратко", "talk-summary", async node => {
        node.disabled = true;
        try {
          await settled(screen);
          const { answer } = await working(screen, "Мурка читает обсуждение",
            options => ask("talk_summary", { board: screen.boardId, thread: thread.id },
            { person: screen.store.me.person, ...options }));
          told.set(key, answer);
          screen.side.boardChanged();
          screen.talk.tell();
        } catch (error) {
          oops(error);
          node.disabled = false;
        }
      }));
  }
  return parts;
}
