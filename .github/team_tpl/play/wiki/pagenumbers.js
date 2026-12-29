// «Кто читает» (spec WK-07): how often a page was opened, by whom, who made and changed it, and the wish not to be counted.
import { call } from "./api.js";
import { tick } from "./deskparts.js";
import { make, openDialog, timeText, toast } from "./dom.js";
import { problemText } from "./state.js";

const row = (name, words) => make("div", { class: "list-row" }, make("b", { text: name }), make("small", { text: words }));

export async function openNumbers(page) {
  const body = make("div", { class: "dialog-body" }, make("p", { class: "soft", text: "Считаю…" }));
  openDialog("Кто читает страницу", body);
  try {
    const answer = await call("analytics", { path: page.path });
    const most = Math.max(1, ...answer.days.map(day => day.opened));
    const bars = [...answer.days].reverse().map(day => {
      const bar = make("i", { title: `${day.day}: ${day.opened}` });
      bar.style.height = `${Math.max(4, day.opened / most * 60)}px`;
      return bar;
    });
    const count = path => async isOff => {
      const isOn = !isOff;
      try {
        await call("counting", { on: isOn, ...(path ? { path } : {}) });
        toast(isOn ? "Ваши просмотры снова считаются" : "Ваши просмотры больше не считаются");
      } catch (error) {
        toast(problemText(error));
      }
    };
    body.replaceChildren(make("p", { text: `Открывали: ${answer.total}, людей: ${answer.people}` }),
      make("div", { class: "day-bars", role: "img", "aria-label": "Просмотры по дням" }, bars),
      make("div", { class: "rows" },
        answer.readers.map(reader => row(reader.name, `${reader.opened} раз, последний ${timeText(reader.last)}`))),
      make("h3", { text: "Кто писал" }),
        make("p", { class: "soft", data: { role: "creator" },
        text: answer.creator ? `Создал: ${answer.creator}, ${timeText(answer.created)}` : `Создана ${timeText(answer.created)}` }),
      make("div", { class: "rows" },
        answer.editors.map(editor => row(editor.name, `правок ${editor.edits}, последняя ${timeText(editor.last)}`))),
      make("h3", { text: "Мои просмотры" }),
        tick("Не считать мои просмотры этой страницы", answer.uncounted === "page" || answer.uncounted === "all", count(page.path),
        "uncount-page"),
      tick("Не считать мои просмотры нигде", answer.uncounted === "all", count(""), "uncount-all"));
  } catch (error) {
    body.replaceChildren(make("p", { class: "problem", text: problemText(error) }));
  }
}
