// A page with all inside it, a folder or the whole wiki as it was on a chosen day (spec WK-07): first the list, then one press.
import { call } from "./api.js";
import { line } from "./asks.js";
import { button, make, openDialog, toast } from "./dom.js";
import { folderOf, problemText } from "./state.js";

const KINDS = { change: "станет прежней", return: "вернётся из корзины", new: "тогда её не было", lost: "старая версия не сохранилась" };
const dayBefore = () => new Date(Date.now() - 86400000 + 3 * 3600000).toISOString().slice(0, 16);

export function daysBackDialog(page, { isOwner, reload }) {
  const folder = folderOf(page.path);
  const places = [[page.path.replace(/\.md$/i, ""), `«${page.title}» и всё внутри`], [folder, `Папка ${folder}`], ...(isOwner ? [["", "Вся вики"]] : [])];
  const what = make("select", { "aria-label": "Что вернуть" }, places.map(([value, text]) => make("option", { value, text })));
  const when = make("input", { type: "datetime-local", "aria-label": "Каким было", value: dayBefore() });
  const list = make("div", { class: "import-body" });
  const made = make("input", { type: "checkbox" });
  const problem = make("p", { class: "problem", role: "alert", hidden: true });
  const place = () => ({ folder: what.value, time: when.value.replace("T", " ") });
  const guarded = work => async () => {
    problem.hidden = true;
    actionsBox.querySelectorAll("button").forEach(entry => {
      entry.disabled = true;
    });
    try {
      await work();
    } catch (error) {
      problem.textContent = problemText(error);
      problem.hidden = false;
    }
    actionsBox.querySelectorAll("button").forEach(entry => {
      entry.disabled = false;
    });
  };
  const look = guarded(async () => {
    const seen = await call("snapshot", place());
    const count = seen.change + seen.return;
    list.replaceChildren(make("p", { text: count + seen.new ? `Вернётся страниц: ${count}. Появились позже: ${seen.new}.` : "С того дня ничего не изменилось." }),
      make("ul", { class: "days-list" }, seen.pages.map(entry => make("li", {}, make("span", { text: entry.title }), make("small", { class: "soft", text: KINDS[entry.kind] })))),
      ...(seen.new ? [make("label", { class: "scope" }, made, make("span", { text: "Появившиеся позже убрать в корзину" }))] : []));
    back.hidden = !(count + seen.new);
  });
  const run = guarded(async () => {
    let total = 0;
    let answer;
    const wanted = place();
    do {
      answer = await call("snapshot_back", { ...wanted, sure: true, made: made.checked });
      total += answer.done;
    } while (answer.state === "more");
    opened.close();
    toast(answer.problems.length ? `Возвращено: ${total}. Не удалось: ${answer.problems.map(entry => entry.path).join(", ")}` : `Возвращено страниц: ${total}`);
    reload();
  });
  const back = button("Вернуть", run, { class: "danger", hidden: true, data: { role: "days-run" } });
  const actionsBox = make("div", { class: "actions" }, button("Показать, что изменится", look, { class: "primary", data: { role: "days-look" } }), back);
  [what, when].forEach(control => control.addEventListener("change", () => {
    back.hidden = true;
    list.replaceChildren();
  }));
  const opened = openDialog("Вернуть на день", make("div", { class: "dialog-body" }, line("Что вернуть", what), line("Каким было", when, "Каждая страница получит новую версию, прежние останутся в истории"),
    list, problem, actionsBox));
}
