// All that is said about a page, at its side (spec WK-06): open and finished threads, those I come back to, suggested changes with "accept
// all", the words of one person, and how comments stand beside the text.
import { button, confirmDialog, iconButton, make, toast } from "./dom.js";
import { setOwn, settings } from "./settings.js";
import { isPhone, problemText } from "./state.js";

const SHOWS = { open: "Открытые", closed: "Решённые", later: "Вернусь", changes: "Правки" };
export const LOOKS = { "": "Как решила страница", full: "Рядом с текстом, со словами", short: "Только значок", off: "Спрятаны" };

// talk: { threads(), suggestions(), repliesOf(id), drawThread(comment, where), drawSuggestion(entry, where), field(), decideAll(list),
// focusKept(work) }
export function createTalkPanel(talk) {
  let pane = null;
  let show = "open";
  let person = "";

  const authorsOf = entry => [entry.author, ...talk.repliesOf(entry).map(reply => reply.author)];
  function listed() {
    const all = talk.threads();
    const chosen = { open: () => all.filter(entry => !entry.resolved), closed: () => all.filter(entry => entry.resolved),
      later: () => all.filter(entry => entry.later), changes: () => talk.suggestions() }[show]();
    return person ? chosen.filter(entry => authorsOf(entry).includes(person)) : chosen;
  }

  function draw() {
    if (!pane) {
      return;
    }
    const counts = { open: talk.threads().filter(entry => !entry.resolved).length,
      closed: talk.threads().filter(entry => entry.resolved).length,
      later: talk.threads().filter(entry => entry.later).length, changes: talk.suggestions().length };
    const names = [...new Set([...talk.threads(), ...talk.suggestions()].flatMap(authorsOf))].sort();
    const who = make("select", { "aria-label": "Чьи", onchange: () => {
      person = who.value;
      draw();
    } }, make("option", { value: "", text: "Все люди" }), names.map(name => make("option", { value: name, text: name })));
    who.value = names.includes(person) ? person : "";
    person = who.value;
    const list = listed();
    const waiting = show === "changes" ? list.filter(entry => !entry.stale) : [];
    const look = make("select", { "aria-label": "Как показывать комментарии", onchange: () =>
      setOwn({ talk: look.value }).then(talk.redraw, error => toast(problemText(error))) },
    Object.entries(LOOKS).map(([value, text]) => make("option", { value, text })));
    look.value = settings.own.talk || "";
    pane.tabs.replaceChildren(...Object.entries(SHOWS).map(([id, label]) => button(counts[id] ? `${label} ${counts[id]}` : label, () => {
      show = id;
      draw();
    }, { data: { talkShow: id }, "aria-pressed": String(show === id) })));
    pane.tools.replaceChildren(who, look);
    pane.actions.replaceChildren(...(waiting.length > 1 && talk.canEdit()
      ? [button(`Принять все: ${waiting.length}`, () => acceptAll(waiting),
      { class: "primary small", icon: "check", data: { role: "accept-all" } })] : []));
    pane.list.replaceChildren(
      ...(list.length ? list.map(entry => (entry.old === undefined ? talk.drawThread(entry, "panel") : talk.drawSuggestion(entry, "panel")))
      : [make("p",
        { class: "soft",
          text: { open: "Пока никто ничего не спросил.", closed: "Решённых нет.",
            later: "Отметьте ветку «Вернусь к ней», и она будет здесь.",
        changes: "Правок не предлагали." }[show] })]));
  }

  async function acceptAll(list) {
    if (await confirmDialog("Принять все правки?", `Правок: ${list.length}. Каждую можно вернуть через историю страницы.`, "Принять все")) {
      const { done, failed } = await talk.decideAll(list);
      toast(failed ? `Принято: ${done}. Не легли на изменившийся текст: ${failed}, они остались в списке` : `Принято правок: ${done}`);
    }
  }

  function open(wanted = show) {
    show = wanted;
    if (!pane) {
      const tabs = make("div", { class: "screen-tabs" });
      const [tools, actions, list] = [make("div", { class: "talk-choices" }), make("div", { class: "actions" }),
        make("div", { class: "talk-list" })];
      const element = make("aside", { class: "talk-panel", "aria-label": "Обсуждение страницы" },
        make("header", {}, make("b", { text: "Обсуждение" }),
        iconButton("close", "Закрыть обсуждение", close, { data: { role: "talk-close" } })), tabs, tools, actions, list, talk.field());
      pane = { element, tabs, tools, actions, list };
      document.body.append(element);
      document.body.classList.toggle("has-talk", !isPhone());
    }
    draw();
  }
  function close() {
    pane?.element.remove();
    pane = null;
    document.body.classList.remove("has-talk");
  }
  return { open, close, draw, toggle: () => (pane ? close() : open()), isOpen: () => !!pane, element: () => pane?.element };
}
