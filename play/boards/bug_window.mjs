// "Сообщить об ошибке": the person writes one line, sees what goes along (a picture of the board, the notes of the page) and may leave any
// of
// it out. It becomes a record of the studio's tracker (server: core/bug_report.mjs).
import { blobToAddress, call } from "./api.mjs";
import { element, field, openDialog } from "./dom.mjs";
import { guarded, tick } from "./page_parts.mjs";
import { pageLog } from "./page_log.mjs";
import { graphicsOf, sparing } from "./sparing.mjs";

const SIDE = 1600;
const MOST = 850000;

async function pictureOf(screen) {
  // Painted anew and not taken from the screen: closed frames of the board do not go into the tracker.
  for (const side of [SIDE, SIDE * 0.7, SIDE * 0.45]) {
    const blob = await screen.view.toPicture(screen.view.visibleArea, { type: "image/jpeg", side });
    if (blob && blob.size <= MOST) {
      return blobToAddress(blob);
    }
  }
  return "";
}

const aboutPage = screen => [navigator.userAgent, `окно ${innerWidth}×${innerHeight}, точек ${devicePixelRatio}`,
  screen ? `вещей ${screen.store.objects.size}, масштаб ${
  Math.round(screen.view.camera.zoom * 100)} %, не отправлено ${screen.store.unsentCount}, живая связь ${screen.store.isLive ? "есть" : "нет"}` : "",
  graphicsOf().name, sparing.isOn ? "бережный режим" : ""].filter(Boolean).join("; ");

export async function openBugWindow(screen = null) {
  const address = screen ? await pictureOf(screen).catch(() => "") : "";
  const log = pageLog();
  const title = element("input", { name: "bugtitle", maxlength: 100, required: true, placeholder: "Что не так, одной строкой",
    autofocus: true });
  const text = element("textarea", { name: "bugtext", rows: 3, maxlength: 3000, placeholder: "Что делали и чего ждали" });
  const wants = { picture: !!address, log: !!log };
  const box = element("div", { class: "stack" });
  const form = element("form", { class: "stack", "data-part": "bug", onsubmit: event => {
    event.preventDefault();
    guarded(async () => {
      const { code, picture } = await call("bug_report",
        { title: title.value.trim(), text: text.value.trim(), page: aboutPage(screen), ...(screen ? { board: screen.boardId } : {}),
        ...(wants.log ? { log } : {}), ...(wants.picture ? { picture: address.slice(address.indexOf(",") + 1) } : {}) });
      box.replaceChildren(element("p", { "data-part": "bug-done" }, "Записано: ",
        element("a", { href: `../tracker/#/${code}`, target: "_blank" }, code), wants.picture && !picture
        ? ". Снимок не дошёл, приложите его в трекере" : ". Спасибо"));
    })(form.querySelector("[type=submit]"));
  } }, field("Ошибка", title), field("Подробнее", text),
  address ? tick("Снимок доски", true, isOn => {
    wants.picture = isOn;
  }, { "data-bug": "picture" }) : null, address ? element("img",
    { class: "bugshot", src: address, alt: "Снимок доски, который уйдёт вместе с ошибкой" }) : null,
  log ? tick("Журнал страницы", true, isOn => {
    wants.log = isOn;
  }, { "data-bug": "log" }) : null, log ? element("details", {}, element("summary", {}, "Что в журнале"),
    element("pre", { class: "buglog" }, log)) : null,
  element("p", { class: "muted" }, address ? "Запись трекера увидят все, кому он открыт. Есть секреты на экране: снимите галочку." : "Запись увидят все, кому открыт трекер."),
  element("div", { class: "actions" }, element("button", { type: "submit", class: "primary", "data-action": "bug-send" }, "Отправить")));
  box.append(form);
  openDialog("Сообщить об ошибке", box);
}
