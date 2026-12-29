// «Мой вход» in the window of the profile: who I am, the mail, devices that are not asked again, letters, leaving everywhere, closing the
// account. Everything is kept by the tracker, one account for all services of the studio.
import { call, hasService, isGuest, readToken } from "./api.mjs";
import { confirmDialog, element, field, formDialog, iconButton, toast } from "./dom.mjs";
import { secure } from "./entry_door.mjs";
import { button, day, guarded, many, studioPeople, tick } from "./page_parts.mjs";
import { section } from "./settings_window.mjs";

const ask = (operation, given = {}) => call(operation, given, { service: "tracker" });

// isMore: one more address to sign in with, the main one stays.
function changeMail(known, refresh, isMore = false) {
  const title = isMore ? "Ещё одна почта" : known.mail ? "Сменить почту" : "Добавить почту";
  formDialog(title, [element("p", { class: "muted" }, "На новый адрес придёт код."),
    field("Новая почта", element("input", { name: "mail", type: "email", required: true, autocomplete: "email" }))], "Прислать код",
  async ({ mail }) => {
    await secure("my_mail_ask", { mail });
    setTimeout(() => formDialog("Код из письма", [element("p", {}, `Код ушёл на ${mail}.`), field("Код", element("input", { name: "answer",
      inputmode: "numeric", required: true, autocomplete: "one-time-code" }))], title, async ({ answer }) => {
      await secure("my_mail_set", { mail, answer, ...(isMore ? { also: true } : {}) });
      toast(isMore ? "Почта добавлена. Войти можно через любую" : known.mail ? "Почта сменилась. На прежнюю ушло письмо об этом"
        : "Почта добавлена");
      refresh();
    }));
  });
}

const moreMails = (mail, refresh) => mail.mails.slice(1).map(address => element("div", { class: "person-row", "data-mail": address },
  element("span", { class: "grow" }, address, element("small", { class: "muted" }, "Тоже для входа")),
  button("Сделать главной", "mail-main", () => guarded(() => secure("my_mail_main", { mail: address }).then(refresh),
    "Письма пойдут сюда")),
  button("Убрать", "mail-drop", () => guarded(() => secure("my_mail_drop", { mail: address }).then(refresh), "Почта убрана"))));

// Boards first: a person who leaves hands them over, otherwise nobody would lead them.
async function closeAccount() {
  const me = (await call("api_me", {})).person;
  const [plan, { people }] = await Promise.all([call("boards_handover", { from: me, dry: true }), studioPeople()]);
  const count = plan.boards?.length ?? plan.titles?.length ?? plan.boards ?? 0;
  const to = element("select", { name: "to", required: true, "data-action": "close-to" },
    element("option", { value: "" }, "Кому передать доски…"),
    people.filter(entry => entry.id !== me).map(({ id, name }) => element("option", { value: id }, name)));
  formDialog("Закрыть учётную запись", [element("p", {}, "Вы выйдете везде сразу. Несколько дней можно передумать: просто войдите снова."),
    count ? field(`У вас ${many(count, "доска", "доски", "досок")}. Они останутся студии`, to) : null], "Закрыть учётную запись",
  async ({ to: chosen }) => {
    if (count) {
      await call("boards_handover", { from: me, to: chosen, name: people.find(entry => entry.id === chosen).name });
    }
    const { delete_at: until } = await secure("account_delete");
    toast(`Учётная запись закроется ${day(until)}. Передумаете — войдите до этого дня`);
  });
}

function rows(box, refresh) {
  const load = async () => {
    const [mail, trusted, { sessions }] = await Promise.all([ask("my_mail").catch(() => null), ask("trusted_devices").catch(() => null),
      ask("sessions").catch(() => ({ sessions: [] }))]);
    const forget = id => guarded(async () => {
      await ask("trusted_forget", id ? { id } : {});
      id || localStorage.removeItem("studio_trust");
      await load();
    }, "Второй код снова спросят");
    box.replaceChildren(...[
      element("div", { class: "actions" }, element("a", { class: "ghost", href: "../tracker/#/account?part=card",
        "data-action": "my-card" },
        "Имя, фото, должность, второй шаг")),
      mail ? element("div", { class: "person-row", "data-part": "my-mail" }, element("span", { class: "grow" }, mail.mail
        || "Почта не добавлена",
        mail.is_ready ? null : element("small", { class: "muted" }, "Письма пойдут, когда владелец подключит почту студии")),
      button(mail.mail ? "Сменить" : "Добавить", "my-mail", () => changeMail(mail, load), { disabled: !mail.is_ready })) : null,
      ...(mail?.mails?.length > 1 ? moreMails(mail, load) : []),
      mail?.is_ready && mail.mail && mail.mails.length < 5 ? element("div", { class: "actions" },
        button("Ещё одна почта", "mail-more", () => changeMail(mail, load, true))) : null,
      ...(mail?.is_ready ? mail.news.map(({ kind, title, on }) => tick(`Письма: ${title}`, on, isOn => guarded(async () => {
        await ask("news_mail_set", { kind, on: isOn });
      }, "Сохранено")(), { "data-news": kind })) : []),
      trusted?.devices.length ? element("ul", { class: "rows", "data-part": "trusted" }, trusted.devices.map(entry => element("li", {},
        element("span", { class: "row" }, entry.device || "Браузер", element("span", { class: "muted" },
          `без второго кода до ${day(entry.expires
          || entry.until)}`)), iconButton("close", "Снова спрашивать код", () => forget(entry.id)())))) : null,
      sessions.length ? element("div", { class: "person-row", "data-part": "sessions" }, element("span", { class: "grow" },
        `Вы вошли: ${many(sessions.length, "устройство", "устройства", "устройств")}`), button("Выйти везде", "sign-out-all", () =>
        confirmDialog("Выйти на всех устройствах?", "Везде, кроме этого браузера, понадобится войти снова.", "Выйти везде",
          guarded(async () => {
          await secure("sessions_close");
          await load();
        }, "Остался только этот вход")))) : null,
      element("div", { class: "actions" }, button("Закрыть учётную запись", "close-account", guarded(closeAccount),
        { class: "ghost danger" }))]
      .filter(Boolean));
  };
  load().catch(error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
  return refresh;
}

export function entrySettings({ refresh }) {
  if (isGuest() || !readToken() || !hasService("tracker")) {
    return [];
  }
  const box = element("div", { class: "stack", "data-part": "my-entry" }, element("p", { class: "muted" }, "Смотрю…"));
  rows(box, refresh);
  return [section("entry", "Мой вход", [box])];
}
