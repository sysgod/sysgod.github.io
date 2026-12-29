// The bar under the thumb on a phone: home, search, inbox, a new page; while blocks are being chosen it holds what can be done with them.
// Gate: Tools/Wiki/test/phone_page_gate.mjs
import { toggleAssistant } from "./ai_wiki.js";
import { icon, make } from "./dom.js";
import { actions, go, parts, state } from "./state.js";
import { startSearch } from "./side.js";

const bar = make("nav", { class: "thumb-bar", "aria-label": "Главное" });
let choosing = null;

const entry = (iconName, label, role, run, more = null) => make("button", { type: "button", onclick: event => run(event.currentTarget), data: { role } },
  make("span", { class: "phone-sign" }, icon(iconName), more), make("small", { text: label }));

function drawPlaces() {
  const unread = make("b", { class: "unread", hidden: !state.unread, text: state.unread > 99 ? "99+" : state.unread || "" });
  bar.classList.remove("is-choosing");
  bar.replaceChildren(entry("home", "Домой", "bar-home", () => go("#/")), entry("search", "Найти", "bar-search", () => startSearch()),
    entry("bell", "Входящие", "bar-inbox", () => go("#/inbox"), unread), entry("plus", "Создать", "bar-new", () => actions.newPage()),
    entry("murka", "Мурка", "bar-assistant", () => toggleAssistant()));
}

function drawChosen() {
  const { selection, stop } = choosing;
  const list = selection.selected();
  const act = run => anchor => (selection.selected().length ? run(selection.selected(), anchor) : null);
  bar.classList.add("is-choosing");
  bar.replaceChildren(make("b", { class: "phone-count", role: "status", text: list.length ? `Выбрано: ${list.length}` : "Коснитесь блоков" }),
    entry("copy", "Копия", "chosen-copy", act(rows => selection.duplicate(rows))),
    entry("more", "Ещё", "chosen-more", act((rows, anchor) => selection.blockMenu(rows[0], anchor))),
    entry("trash", "Удалить", "chosen-delete", act(rows => selection.remove(rows))), entry("check", "Готово", "chosen-done", stop));
  bar.querySelectorAll("[data-role^=chosen]:not([data-role=chosen-done])").forEach(button => {
    button.disabled = !list.length;
  });
}

export const drawPhoneBar = () => (choosing ? drawChosen() : drawPlaces());

// Every touch of a block takes it or lets it go, until «Готово» or until the page is left.
export function chooseBlocks(selection) {
  const stop = () => {
    choosing = null;
    document.body.classList.remove("is-picking");
    selection.chooseByTouch(null);
    removeEventListener("hashchange", stop);
    drawPhoneBar();
  };
  choosing = { selection, stop };
  document.body.classList.add("is-picking");   // the bar of text marks does not come over this one
  selection.chooseByTouch(drawPhoneBar);
  addEventListener("hashchange", stop);
  drawPhoneBar();
}

export function startPhoneBar() {
  drawPhoneBar();
  document.body.append(bar);
  // The number changes in the side panel, the only place that asks for it.
  new MutationObserver(() => choosing || drawPlaces()).observe(parts.unread, { childList: true, characterData: true, subtree: true, attributes: true });
  // The keyboard takes half of the screen: the bar gives its place back while somebody writes.
  const note = () => document.body.classList.toggle("is-writing", !!document.activeElement?.closest("input, textarea, [contenteditable=true], [contenteditable='']"));
  addEventListener("focusin", note);
  addEventListener("focusout", () => setTimeout(note, 60));
}
