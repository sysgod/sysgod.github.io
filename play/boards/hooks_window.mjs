// Webhooks of a board (catalogue "webhooks-out", "webhooks-in"): where letters go, from where they come, how the last ones ended.
import { call, serviceAddress } from "./api.mjs";
import { confirmDialog, element, field, formDialog, openDialog } from "./dom.mjs";
import { copyText } from "./manage.mjs";
import { button, guarded, tick } from "./page_parts.mjs";

const moment = time => (time ? new Date(time).toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  : "");
const stateOf = hook => (!hook.last_time ? "ещё ничего" : hook.last_status >= 200 && hook.last_status < 300
  ? `дошло ${moment(hook.last_time)}`
  : `не дошло ${moment(hook.last_time)}${hook.last_status ? `, ответ ${hook.last_status}` : ""}`);

function showSecret(title, { secret, address = "" }) {
  const line = (name, value, action) => field(name, element("span", { class: "copyrow" }, element("input", { readonly: true, value,
    onfocus: event => event.currentTarget.select() }), button("Скопировать", action, () => copyText(value, "Скопировано"))));
  openDialog(title, element("div", { class: "stack", "data-part": "hook-secret" },
    element("p", {}, "Ключ виден один раз. Положите его туда, где его "
    + "не прочтут другие. Потеряете — выпустите новый."), address ? line("Адрес для писем", address, "copy-address") : null,
  line("Ключ", secret, "copy-secret"), address ? element("pre", { class: "codebox" },
    `curl -X POST ${address} \\\n  -H "X-Studio-Secret: ключ" \\\n`
    + "  -H \"Content-Type: application/json\" \\\n  -d '{\"text\": \"Сборка готова\", \"color\": \"green\"}'")
    : element("p", { class: "muted" }, "Письмо подписано: X-Studio-Signature: t=время,v1=подпись HMAC-SHA256 от «время.тело».")));
}

export function openHooks(boardId) {
  const box = element("div", { class: "stack", "data-part": "hooks" }, element("p", { class: "muted" }, "Смотрю…"));
  openDialog("Вебхуки доски", box, { wide: true });

  function edit(way, hook, known) {
    const isOn = event => !hook || hook.events.includes(event);
    formDialog(hook ? "Изменить вебхук" : way === "out" ? "Доска сообщает" : "Доска принимает", [
      field("Для чего", element("input", { name: "title", required: true, maxlength: 80, value: hook?.title || "",
        placeholder: way === "out"
        ? "Сборка прототипа" : "Сервер сборок" })),
      way === "out" ? field("Адрес", element("input", { name: "url", type: "url", required: true, placeholder: "https://…", value: hook?.url
        || "" })) : element("p", { class: "muted" }, "Адрес и ключ появятся после сохранения."),
      way === "out" ? element("fieldset", {}, element("legend", {}, "О чём сообщать"), Object.entries(known).map(([event, label]) =>
        element("label", { class: "check" }, element("input", { type: "checkbox", name: event, checked: isOn(event) }), element("span", {},
          label)))) : null], "Сохранить", async given => {
      const answer = await call("hook_save", { board: boardId, way, title: given.title, ...(way === "out" ? { url: given.url,
        events: Object.keys(known).filter(event => given[event]) } : {}), ...(hook ? { hook: hook.id, enabled: hook.enabled } : {}) });
      show(answer);
      answer.secret && setTimeout(() => showSecret(given.title, { ...answer, ...(way === "in"
        ? { address: serviceAddress(`/v1/in/${answer.hook}`) }
        : {}) }));
    });
  }

  async function sends(hook) {
    const { sends: list } = await call("hook_sends", { board: boardId, hook: hook.id });
    const again = letter => guarded(async () => {
      await call("hook_again", { board: boardId, send: letter.id });
      close();
      await sends(hook);
    });
    const close = openDialog(`Письма: ${hook.title}`, element("ul", { class: "rows", "data-part": "sends" }, list.length
      ? list.map(letter =>
      element("li", {}, element("span", { class: "row" }, `№ ${letter.id} · ${moment(letter.created)}`, element("span", { class: "muted" },
        letter.done ? `дошло, попыток: ${letter.attempt}` : letter.next_try ? `попыток: ${letter.attempt}, снова ${moment(letter.next_try)}`
          : `не дошло, попыток: ${letter.attempt}`)), letter.done ? null : button("Послать ещё раз", "send-again", again(letter))))
      : element("li", { class: "empty" }, "Писем ещё не было")));
  }

  function row(hook, known) {
    const act = (operation, given = {}) => call(operation, { board: boardId, hook: hook.id, ...given });
    return element("li", { "data-hook": hook.id }, element("div", { class: "row" }, element("b", {}, hook.title), element("span",
      { class: "muted" }, hook.way === "out" ? `${hook.url} · ${stateOf(hook)}` : serviceAddress(`/v1/in/${hook.id}`))),
    tick("Включён", hook.enabled, isOn => guarded(async () => show(await call("hook_save",
      { board: boardId, hook: hook.id, title: hook.title,
      ...(hook.way === "out" ? { url: hook.url, events: hook.events } : {}), enabled: isOn })))(), { "data-action": "hook-on" }),
    element("div", { class: "actions" }, hook.way === "out" ? button("Проверить", "hook-test", guarded(async () => {
      const { ok, answer } = await act("hook_test");
      show(await call("hooks", { board: boardId }));
      if (!ok) {
        throw new Error(answer ? `Адрес ответил ${answer}` : "Адрес не ответил");
      }
    }, "Пробное письмо дошло")) : null, hook.way === "out" ? button("Письма", "hook-sends", guarded(() => sends(hook))) : null,
    button("Изменить", "hook-edit", () => edit(hook.way, hook, known)), button("Новый ключ", "hook-key",
      () => confirmDialog("Выпустить новый ключ?",
      "Прежний сразу перестанет подходить.", "Выпустить", guarded(async () => showSecret(hook.title, { ...await act("hook_key"),
        ...(hook.way === "in" ? { address: serviceAddress(`/v1/in/${hook.id}`) } : {}) })))),
    button("Убрать", "hook-remove", guarded(async () => show(await act("hook_remove")), "Вебхук убран"))));
  }

  function show({ hooks, events, ready }) {
    const part = (way, title, about, action) => element("section", { class: "stack", "data-way": way }, element("h3", {}, title),
      element("p", { class: "muted" }, about), element("ul", { class: "rows" }, hooks.filter(hook => hook.way === way).map(hook => row(hook,
        events))),
      element("div", { class: "actions" }, button(action, `hook-add-${way}`, () => edit(way, null, events), { disabled: !ready })));
    box.replaceChildren(...[ready ? null
      : element("p", { class: "problem" }, "Вебхуки ещё не включены: владельцу студии нужно один раз задать "
      + "сервису досок секрет HOOK_KEY."),
    part("out", "Доска сообщает", "На доске что-то поменялось, и другая служба узнаёт об этом. Слов с доски в письме нет, только номера.",
      "Добавить адрес"),
    part("in", "Доска принимает", "Другая служба кладёт сюда стикеры и карточки и меняет их.", "Принимать письма")].filter(Boolean));
  }
  call("hooks", { board: boardId }).then(show, error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
}
