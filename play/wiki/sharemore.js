// The window «Доступ» (share.js), what stands beside the list of people (spec WK-07): what is forbidden on this page and who decided so; a
// helper who
// is let in for some days.
import { call } from "./api.js";
import { formDialog, line } from "./asks.js";
import { dayOf, LEVEL_WORDS, pick, say } from "./deskparts.js";
import { button, make, toast } from "./dom.js";
import { state } from "./state.js";

export async function drawLimits(page, box) {
  const { limits = [] } = await call("limits", { path: page.path }).catch(() => ({}));
  box.hidden = !limits.length;
  box.replaceChildren(make("h3", { text: "Что здесь запрещено" }),
    ...limits.map(limit => make("p", { class: "soft", text: `${limit.words}.`, data: { limit: limit.what } })));
}

function helperDialog(page, redraw) {
  const names = state.people.filter(person => person.name !== state.me.name).map(person => person.name);
  const list = make("datalist", { id: "helper-names" }, names.map(name => make("option", { value: name })));
  const person = make("input", { list: "helper-names", "aria-label": "Кого пустить", required: true });
  const level = pick("Что можно", LEVEL_WORDS, "view");
  const days = make("input", { type: "number", min: 1, max: 30, value: 3, "aria-label": "Дней", required: true });
  formDialog("Пустить помощника на срок", [make("p", { class: "soft", text: "Только на эту страницу. Срок выйдет, и вход закроется сам." }),
    line("Кого пустить", person), list, line("Что можно", level), line("Дней", days, "От 1 до 30")], "Пустить", async () => {
    await call("helper_let", { person: person.value.trim(), path: page.path, level: level.value, days: Number(days.value) });
    toast("Помощник пущен на срок");
    redraw();
  });
}

export async function drawHelpers(page, box) {
  const redraw = () => drawHelpers(page, box);
  const { helpers = [] } = await call("helpers", { path: page.path }).catch(() => ({}));
  const mayLet = state.me?.role === "owner" || page.level === "full";
  box.hidden = !helpers.length && !mayLet;
  box.replaceChildren(make("h3", { text: "Помощник на срок" }),
    ...helpers.map(helper => make("div", { class: "share-row", data: { helper: helper.name } },
    make("span", { text: `${helper.name}, ${LEVEL_WORDS[helper.level]}, до ${dayOf(helper.until)}` }),
    button("Закрыть вход", async () => {
      await call("helper_end", { id: helper.id }).catch(say);
      redraw();
    }, { class: "quiet small", data: { role: "helper-end" } }))),
      mayLet ? button("Пустить на срок", () => helperDialog(page, redraw),
      { class: "quiet small", icon: "clock", data: { role: "helper-let" } }) : "");
}
