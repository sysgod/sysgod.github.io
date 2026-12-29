// Own sources of answers and a page by letter (SK-02): two small windows of the assistant's side of the documents. The service:
// core/ai_sources.mjs.
import { call } from "./api.js";
import { formDialog, line } from "./asks.js";
import { button, confirmDialog, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { problemText } from "./state.js";

const HINTS = { site: "https://site.com/rules", json: "https://site.com/data.json", files: "StudioDocs/Файлы" };

export async function sourcesDialog() {
  const list = make("div", { class: "rows", data: { role: "answer-sources" } });
  openDialog("Свои источники ответов", make("div", { class: "dialog-body" },
    make("p", { class: "soft", text: "Мурка ищет и здесь. Адрес открывает сервис студии, а не ваш браузер." }), list,
    make("div", { class: "actions" }, button("Добавить", () => edit(), { class: "primary", icon: "plus", data: { role: "source-add" } }))));

  async function draw() {
    const { sources, kinds } = await call("answer_sources", {});
    draw.kinds = kinds;
    const act = work => () => work().then(draw).catch(error => toast(problemText(error)));
    const drawRow = source => {
      const change = state => act(() => call("answer_source_state", { id: source.id, state }));
      const more = button("Ещё", event => openMenu(event.currentTarget, [
        source.kind === "files" ? null : { label: "Перечитать сейчас", icon: "sync",
          run: act(() => call("answer_source_run", { id: source.id })) },
        { label: "Изменить", icon: "edit", run: () => edit(source) },
        { label: source.paused ? "Включить" : "Отключить", icon: source.paused ? "check" : "close",
          run: change(source.paused ? "on" : "off") },
        { label: "Убрать", icon: "trash", danger: true,
          run: async () => await confirmDialog("Убрать источник?", `Мурка больше не будет искать в «${source.name}».`, "Убрать",
          { danger: true }) && change("removed")() }]), { class: "quiet small", data: { role: "source-more" } });
      return make("div", { class: "list-row", data: { source: source.id } }, make("div", {}, make("b", { text: source.name }),
        make("small", { text: [source.kind_words, source.shared ? "видит вся студия" : "только я", source.paused ? "отключён"
          : source.problem
          || (source.read ? `прочитан ${timeText(source.read)}` : "")].filter(Boolean).join(" · ") }),
            make("small", { text: source.address })),
      source.is_mine ? more : null);
    };
    list.replaceChildren(...(sources.length ? sources.map(drawRow)
      : [make("p", { class: "soft", text: "Пока только документы студии." })]));
  }

  function edit(source = null) {
    const kinds = Object.entries(draw.kinds || {});
    const kind = make("select", { "aria-label": "Что это" }, kinds.map(([value, text]) => make("option", { value, text })));
    kind.value = source?.kind || "site";
    const name = make("input", { value: source?.name || "", "aria-label": "Имя источника", maxlength: 80 });
    const address = make("input", { value: source?.address || "", "aria-label": "Адрес источника", placeholder: HINTS[kind.value] });
    kind.addEventListener("change", () => (address.placeholder = HINTS[kind.value]));
    const hours = make("select", { "aria-label": "Когда перечитывать" },
      [[1, "раз в час"], [24, "раз в день"], [168, "раз в неделю"]].map(([value, text]) =>
      make("option", { value, text })));
    hours.value = String(source?.hours || 24);
    const shared = make("input", { type: "checkbox", checked: !!source?.shared });
    formDialog(source ? "Источник ответов" : "Новый источник ответов", [line("Что это", kind), line("Имя", name), line("Адрес", address),
      line("Перечитывать", hours),
      make("label", { class: "scope" }, shared, make("span", { text: "Открыть всей студии" }))], "Сохранить", async () => {
      const saved = await call("answer_source_save", { ...(source ? { id: source.id } : {}), name: name.value, kind: kind.value,
        address: address.value,
        hours: Number(hours.value), shared: shared.checked });
      toast(saved.problem ? `Записал, но прочитать не вышло: ${saved.problem}` : "Источник работает");
      await draw();
    });
  }
  await draw().catch(error => toast(problemText(error)));
}

export function letterDialog(page) {
  const to = make("input", { "aria-label": "Кому", placeholder: "anna@site.com, boris@site.com", type: "text", inputmode: "email" });
  const note = make("textarea", { rows: "3", "aria-label": "Слова перед страницей", placeholder: "Два слова от себя, по желанию" });
  formDialog(`Отправить письмом: ${page.title}`, [line("Кому", to), line("От себя", note)], "Отправить", async () => {
    const { waits } = await call("page_mail", { path: page.path, to: to.value.split(/[\s,;]+/).filter(Boolean), note: note.value });
    toast(waits ? "Письмо ждёт: почта студии ещё не подключена. Уйдёт само, когда владелец её подключит" : "Письмо ушло");
  });
}
