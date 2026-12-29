// Letters with news that nobody has opened (spec WK-06, core/letters.mjs): the address, its code, how often. And the screen of the link
// that
// switches them off without a login: it asks for a press, because mail programs open links by themselves.
import { call, callIn } from "./api.js";
import { button, make, toast } from "./dom.js";
import { choice } from "./pagelist.js";
import { problemText } from "./state.js";

const HOWS = { soon: "Сразу, одним письмом", day: "Раз в день, утром", "": "Не присылать" };

// For the settings: draws itself again after every answer, half typed words stay because only this box is drawn.
export function lettersField() {
  const box = make("div", { class: "form-lines", data: { role: "letters" } }, make("small", { class: "soft", text: "Смотрю…" }));
  const send = async (operation, given, words) => {
    try {
      const answer = await call(operation, given);
      toast(words(answer));
      draw(answer);
    } catch (error) {
      toast(problemText(error));
    }
  };
  const setAddress = mail =>
    send("letters_set", { mail },
      answer => (!mail ? "Адрес забыт" : answer.ready ? "Готово: письма придут сюда" : "Код отправлен на почту"));
  const forget = () =>
    button("Забыть адрес", () => setAddress(""), { class: "quiet small", icon: "close", data: { role: "letters-forget" } });

  function draw({ works, mail, ready, how, offered }) {
    if (!works) {
      box.replaceChildren(make("small", { class: "soft", text: "Письма на почту вики пока не шлёт: у студии не подключён почтовый ящик." }),
        mail ? forget() : "");
      return;
    }
    if (ready) {
      box.replaceChildren(make("p", { text: `Письма приходят на ${mail}` }), choice("Как часто присылать письма", how, HOWS, value =>
        send("letters_set", { how: value }, () => "Сохранено")),
        make("small", { class: "soft", text: "Только то, что вы не открыли в вики." }), forget());
      return;
    }
    const address = make("input", { type: "email", "aria-label": "Почта для писем", placeholder: "имя@сайт.com", value: mail });
    const code = make("input",
      { inputmode: "numeric", autocomplete: "one-time-code", "aria-label": "Код из письма", placeholder: "6 цифр", maxlength: 8 });
    const known = offered.filter(entry => entry !== mail).map(entry => button(`Присылать на ${entry}`, () => setAddress(entry),
      { class: "primary small", icon: "check", data: { role: "letters-known" } }));
    box.replaceChildren(...known, make("form", { class: "inline-form", onsubmit: event => {
      event.preventDefault();
      setAddress(address.value.trim());
    } }, address, make("button", { type: "submit", class: "quiet small", text: mail ? "Прислать код ещё раз" : "Прислать код" })), mail
      ? make("form", { class: "inline-form", onsubmit: event => {
        event.preventDefault();
        send("letters_code", { code: code.value }, () => "Готово: письма придут сюда");
      } }, code, make("button", { type: "submit", class: "primary small", text: "Подтвердить" })) : "", mail ? forget() : "");
  }
  call("letters").then(draw, error => box.replaceChildren(make("p", { class: "problem", text: problemText(error) })));
  return box;
}

// #/letters-off/<key>, for another studio #/letters-off/<studio>.<key>
export function openLettersOff(value, showGate) {
  const [key, place = ""] = value.split(".").reverse();
  showGate("Письма вики", "Больше не присылать письма с вестями? Во «Входящих» всё останется.", button("Не присылать", async () => {
    try {
      await callIn(place, "letters_off", { key });
      showGate("Письма отключены", "Включить снова: «Настройки», «Вести».",
        make("a", { class: "quiet", href: "#/", text: "Открыть вики" }));
    } catch (error) {
      toast(problemText(error));
    }
  }, { class: "primary", data: { role: "letters-off" } }));
}
