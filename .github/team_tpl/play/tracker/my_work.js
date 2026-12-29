// The pages of one person: «Мои» as a list, «Разобрать». The inbox: inbox_page.js, other shapes of «Мои»: my_modes.js, the trash: first_steps.js.
import { changed, partsOf } from "tracker/hooks";
import { html } from "tracker/base";
import { api, canEdit } from "tracker/api";
import { block, empty, row } from "tracker/views";
import { ask } from "tracker/dialogs";
import { modesLine, modeView } from "tracker/my_modes";

export function myView(extra, route) {
  const { todo, check, answer, blockers, sections } = extra;
  if (extra.tab || route.filter.mode) {
    return html`${modesLine(route, extra)}${modeView(extra, route)}`;
  }
  const ready = todo.filter(item => !item.waits_for);
  const mine = title => {
    const items = ready.filter(item => item.my_place === title);
    return html`<section class="group" data-drop-field="my_place" data-drop-value="${title}"><h3>${title} <span class="count">${items.length || ""}</span></h3>
      ${items.map(item => row(item, { pick: false }))}</section>`;
  };
  const waiting = todo.filter(item => item.waits_for);
  const nothing = !todo.length && !check.length && !answer.length && !blockers.length;
  return html`${modesLine(route, extra)}${nothing ? empty("Дел нет", "Тебе ничего не назначено. Свободные записи: «Все записи», фильтр «Никому».") : ""}
    <div class="list">${ready.length ? html`${sections.map(mine)}${route.filter.of ? "" : html`<p><button type="button" class="ghost small" data-act="my-sections">Мои разделы…</button></p>`}` : ""}${block("Проверить", check, "Посмотри и нажми «Готово» или «Не исправлено».")}
    ${block("Ждут твоего ответа", answer)}${block("Ждут других", waiting)}${block("Блокеры студии", blockers)}</div>`;
}

export function triageView(items) {
  if (!items.length) {
    return empty("Разбирать нечего", "Сюда попадает из чатов то, в чём Мурка не уверена: проект, тип или нужно ли это вообще.");
  }
  return html`<div class="list">${items.map(item => html`<div class="triage">${row(item, { pick: false })}<p class="muted">${item.body || ""}</p>
    ${canEdit() ? html`<div class="actions"><button type="button" class="primary" data-act="triage-take" data-code="${item.code}">Это запись, взять в план</button>
    <a class="ghost" href="#/item/${item.code}">Поправить</a>
    <button type="button" class="ghost" data-act="triage-drop" data-code="${item.code}">Не нужно</button>${partsOf("triageButtons").map(part => part.view(item))}</div>` : ""}</div>`)}</div>`;
}

export const MY_ACTIONS = {
  async "my-sections"(_, { extra }) {
    const values = await ask({ title: "Мои разделы", text: "Видишь их только ты. Записи со сроком сегодня сами попадают в «Сегодня», со сроком на неделе в «Скоро».",
      fields: [{ name: "titles", title: "По одному на строке", type: "area", rows: 6, value: extra.sections.join("\n") }] });
    if (values) {
      await api("my_sections", { titles: values.titles.split("\n") });
      changed();
    }
  },
  async "seen-all"() {
    await api("inbox_seen");
    changed();
  },
  async "triage-take"({ code }) {
    await api("set", { code, changes: { status: "planned" } });
    changed();
  },
  async "triage-drop"({ code }) {
    await api("set", { code, changes: { status: "rejected" } });
    changed();
  },
  async restore({ code }) {
    await api("restore", { code });
    changed();
  },
  async purge({ code }) {
    const sure = await ask({ title: `Удалить ${code} навсегда?`, text: "Запись, комментарии и файлы исчезнут. Вернуть будет нельзя.", button: "Удалить навсегда", danger: true });
    if (sure) {
      await api("purge", { code, sure: true });
      changed();
    }
  },
};
