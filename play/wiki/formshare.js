// Who answers a form and where its link is (spec WK-03 «Формы»). grid is the open table (tableview.js).
import { formDialog, line } from "./asks.js";
import { button, make, toast } from "./dom.js";
import { check } from "./columnsettings.js";
import { copyText } from "./state.js";
import { selectOf } from "./tablecolumns.js";

const ACCESS = [["page", "Только на этой странице"], ["team", "Команда студии по ссылке"], ["public", "Любой, у кого есть ссылка"]];
const HINTS = { page: "Отвечают те, кому можно править страницу.",
  team: "Нужно войти. Права на саму страницу не нужны, таблицу отвечающий не увидит.",
  public: "Без входа. Человек видит только вопросы: ни таблицы, ни имён, ни путей студии." };
export const formAddress = id => `${location.href.split("#")[0]}#/form/${id}`;
const frameCode = id => `<iframe src="${formAddress(id)}" width="100%" height="700" style="border:0" title="Форма"></iframe>`;

export async function shareDialog(grid) {
  const { view, table } = grid;
  const place = { path: grid.options.path, name: table.name, view: view.name };
  if (grid.isLinkedTable) {
    toast("Это вид на другую таблицу. Ссылку на форму дают на странице самой таблицы");
    return;
  }
  const state = await grid.options.call("form_state", place);
  const access = selectOf("Кто отвечает", ACCESS, state.access);
  const hint = make("small", { class: "soft" });
  const links = make("div", { class: "form-lines" });
  const isOpen = check("Принимать ответы", !state.closed);
  const draw = () => {
    hint.textContent = HINTS[access.value];
    const isKnown = access.value === state.access && state.id;
    links.replaceChildren(...(isKnown ? [button("Скопировать ссылку на форму", () => copyText(formAddress(state.id),
      "Ссылка на форму скопирована"), { class: "quiet", icon: "link" }),
      state.access === "public" ? button("Код для своего сайта", () => copyText(frameCode(state.id),
        "Код окна скопирован, вставьте его на свой сайт"), { class: "quiet", icon: "code" }) : null,
      make("a", { class: "quiet", href: formAddress(state.id), target: "_blank", rel: "noopener", text: "Открыть форму" })].filter(Boolean)
      : access.value === "page" ? [] : [make("p", { class: "soft", text: "Ссылка появится после сохранения." })]));
  };
  access.addEventListener("change", draw);
  draw();
  formDialog("Поделиться формой", [line("Кто отвечает", access), hint, links, isOpen.element], "Сохранить", async () => {
    if (isOpen.input.checked === state.closed) {
      const { view: now } = grid;
      grid.replaceView(now.name, { ...now, access: isOpen.input.checked ? "" : "closed" });
    }
    if (access.value === state.access) {
      return true;
    }
    const next = await grid.options.change("form_share", { ...place, access: access.value });
    Object.assign(state, { id: undefined }, next);
    draw();
    // The window stays: the link is what one came for.
    return !state.id;
  });
}
