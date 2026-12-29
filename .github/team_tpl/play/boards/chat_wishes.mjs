// A board and the chat of the studio (catalogue "notify-teambot"): send it now, or let it tell by itself. The words go through the tracker.
import { call } from "./api.mjs";
import { element, field, openDialog, toast } from "./dom.mjs";
import { shortText } from "./shared/objects.mjs";
import { button, guarded, tick } from "./page_parts.mjs";

export function openChat(screen, object = null) {
  const { boardId: board, store } = screen;
  const words = element("textarea", { rows: 3, maxlength: 700, placeholder: "Свои слова, можно не писать", "aria-label": "Свои слова" });
  const wishes = element("section", { class: "stack", "data-part": "chat-wishes" });
  const problem = element("p", { class: "problem", role: "alert", hidden: true });
  const send = button("Послать", "chat-send", async node => {
    node.disabled = true;
    problem.hidden = true;
    try {
      await call("board_to_chat", { board, text: words.value.trim(), ...(object ? { object: object.id } : {}) });
      close();
      toast("Мурка отнесёт это в чат студии");
    } catch (error) {
      problem.textContent = error.message;
      problem.hidden = false;
    }
    node.disabled = false;
  }, { class: "primary" });
  const showWishes = ({ about, choices, problem: trouble, closed }) => wishes.replaceChildren(...[element("h3", {}, "Доска пишет сама"),
    closed ? element("p", { class: "muted" }, "Доска закрыта от студии, поэтому сама в чат не пишет.") : null,
    ...(closed ? [] : Object.entries(choices).map(([name, label]) => tick(`О ${label}`, about.includes(name), isOn => guarded(async () =>
      showWishes(await call("chat_wish_set", { board, about: isOn ? [...about, name] : about.filter(entry => entry !== name) })))(),
    { "data-wish": name }))), trouble ? element("p", { class: "problem" }, `В прошлый раз не вышло: ${trouble}`) : null].filter(Boolean));
  const close = openDialog("В чат студии", element("div", { class: "stack", "data-part": "to-chat" }, element("p", {}, object
    ? `Уйдёт «${shortText(object, 60)}» и ссылка на это место.` : `Уйдёт название доски «${store.board.title}» и ссылка на неё.`),
  field("Что написать", words), problem, element("div", { class: "actions" }, send), wishes));
  store.me.level === "manage" && call("chat_wish", { board }).then(showWishes, () => {});
}
