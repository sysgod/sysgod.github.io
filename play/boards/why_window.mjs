// "Only looking": a small sign beside the name of the board and a window with the reason and what can be done (server:
// core/why_closed.mjs).
import { call, isGuest } from "./api.mjs";
import { openCopy } from "./board_windows.mjs";
import { element, openDialog } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { button, guarded, sayAsked } from "./page_parts.mjs";

// What the page knows without asking: an old version is shown, or the person chose to look only.
function ownReason(screen, close) {
  const { store } = screen;
  const back = (label, run) => button(label, "why-back", () => {
    close();
    run();
  }, { class: "primary" });
  if (store.shownVersion) {
    return [element("b", {}, "Открыта старая версия"), element("p", {}, "Её смотрят, а меняют сегодняшнюю."),
      back("К сегодняшней доске", () => store.showVersion(null))];
  }
  if (store.isViewing) {
    return [element("b", {}, "Вы включили просмотр"), element("p", {}, "Так палец двигает доску и ничего не меняет."),
      back("Править", () => screen.setViewing(false))];
  }
  return null;
}

export function openWhy(screen) {
  const { store, boardId } = screen;
  const mayCopy = store.may.copy !== false && !isGuest() && !store.care.paused;
  const box = element("div", { class: "stack", "data-part": "why" }, element("p", { class: "muted" }, "Смотрю…"));
  const close = openDialog("Почему доску нельзя менять", box);
  const own = ownReason(screen, close);
  if (own) {
    box.replaceChildren(...own);
    return;
  }
  const ask = level => guarded(async () => {
    const answer = await call("access_ask", { board: boardId, level, text: "" });
    sayAsked(answer);
    close();
  });
  call("why_closed", { board: boardId }).then(({ reasons }) =>
    box.replaceChildren(...[...reasons.map(reason => element("div", { class: "askbox", "data-reason": reason.id },
    element("b", {}, reason.text), reason.owner ? element("p", { class: "muted" }, `Владелец: ${reason.owner}`) : null,
      element("p", {}, reason.help),
    reason.todo === "ask" && !isGuest() ? element("div", { class: "actions" },
      button("Попросить право правки", "why-ask", ask("edit"), { class: "primary" })) : null)),
  mayCopy && reasons.length ? element("div", { class: "actions" }, button("Сделать себе копию", "why-copy", () => {
    close();
    openCopy({ ...store.board, space: store.about.space, level: store.me.level }, ({ id }) => {
      location.hash = `#/${id}`;
    });
  })) : null, reasons.length ? null : element("p", {}, "Доску можно менять. Если не выходит, обновите страницу.")].filter(Boolean)),
  error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
}

// The sign itself: only when the board does not take changes from this person.
export function whySign(screen) {
  const { store } = screen;
  if (store.mayEdit && !store.shownVersion && !store.care.paused) {
    return [];
  }
  const label = store.shownVersion ? "Старая версия" : store.care.paused ? "Идут работы" : store.canDiscuss
    ? "Только комментарии" : "Только просмотр";
  return [element("button", { type: "button", class: "whysign", "data-action": "why", title: `${label}. Почему?`,
    "aria-label": `${label}. Почему?`,
    onclick: () => openWhy(screen) }, icon("lock", 16), element("span", {}, label))];
}
