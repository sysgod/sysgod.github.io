// The tracker and other programs: calendars by a link, news for a web address.
import { changed } from "tracker/hooks";
import { ago, html, plural, toast } from "tracker/base";
import { api, isOwner, projectTitle, serviceAddress, state } from "tracker/api";
import { ask, askSure, showOnce } from "tracker/dialogs";

const PARTS = [["items", "записи"], ["meetings", "встречи"], ["away", "отпуска"], ["milestones", "только вехи"]];
const partWords = parts => (parts && parts !== "items" ? `: ${PARTS.filter(([key]) => parts.split(",").includes(key)).map(([, title]) => title).join(", ")}` : "");
const linkTitle = (entry, portfolios) => `${entry.portfolio ? portfolios.find(row => row.id === entry.portfolio)?.title || "Портфель"
  : entry.project ? projectTitle(entry.project) : "Мои дела"}${partWords(entry.parts)}`;

export function connectionsBlock({ links, webhooks, portfolios }) {
  return html`<section class="panelbox"><h3>Живые календари</h3><p
    class="muted">Сроки трекера сами появляются в Google, Apple или Outlook. Новый адрес: кнопка здесь или «Подписаться» во вкладке «Календарь» проекта.</p>
      ${links.map(entry => html`<div class="linkline"><span class="grow">${linkTitle(entry, portfolios)}${entry.label ? `, ${entry.label}` : ""}
        <span class="muted">${entry.last_used ? `читали ${ago(entry.last_used)}`
          : "ещё не читали"}</span></span><button type="button" class="ghost small" data-act="calendar-remove"
          data-id="${entry.id}">Закрыть</button></div>`)}
      <button type="button" class="ghost" data-act="calendar-link">Подписать календарь на мои дела</button></section>
    ${webhooks ? html`<section class="panelbox"><h3>Новости для других программ</h3><p
      class="muted">Трекер сам отправляет новость на адрес https. В каждой посылке подпись X-Studio-Signature. Записи закрытых проектов уходят
      только на адрес, который назван для этого проекта.</p>${webhooks.map(hook => html`<div class="linkline"><span
        class="grow"><b>${hook.title}</b> <span class="muted">${new URL(hook.url).host}, ${hook.events.map(event => HOOK_EVENTS.find(([key]) => key === event)?.[1] || event).join(", ")}${onlyWords(hook.only_when)}
        ${hook.last_time ? `; ${hook.last_status >= 200 && hook.last_status < 300 ? "дошло" : `не дошло (${hook.last_status
          || "нет ответа"})`} ${ago(hook.last_time)}` : ""}${hook.enabled ? "" : "; выключено"}</span></span>
        <button type="button" class="ghost small" data-act="hook-log" data-id="${hook.id}">${hook.waiting ? `Журнал, ждут: ${hook.waiting}` : "Журнал"}</button>
        <button type="button" class="ghost small" data-act="hook-test" data-id="${hook.id}">Проба</button><button type="button"
          class="ghost small" data-act="hook-remove" data-id="${hook.id}">Убрать</button></div>`)}
      <button type="button" class="ghost" data-act="hook-new">Добавить адрес</button></section>` : ""}`;
}

export const loadConnections = async () => {
  const [{ links }, { webhooks }, { portfolios }] = await Promise.all([api("calendar_links"), isOwner() ? api("webhooks") : { webhooks: null }, api("portfolios")]);
  return { links, webhooks, portfolios };
};

const HOOK_EVENTS = [["added", "новая запись"], ["status", "изменился статус"], ["assigned", "назначили"], ["priority", "приоритет"],
  ["due", "срок"], ["comment", "комментарий"], ["file", "файл"], ["rule", "то, что шлют правила"]];
const VALUE_WORDS = { bug: "баг", change: "правка", task: "задача", idea: "идея", blocker: "блокер", high: "важно", normal: "обычно", low: "потом" };
const FILTERS = { type: "вид", priority: "приоритет", tag: "метка" };
const onlyWords = tree => (tree?.all ? `; только ${tree.all.map(({ field, value }) => `${FILTERS[field] || field} «${VALUE_WORDS[value] || value}»`).join(", ")}` : "");

async function calendarLink(project, portfolio = 0) {
  const { portfolios } = await api("portfolios");
  const place = project ? `project:${project}` : portfolio ? `portfolio:${portfolio}` : "";
  const values = await ask({ title: "Живой календарь", button: "Получить адрес",
    text: "Кто знает адрес, видит номера, заголовки и сроки. Не отправляй его в общий чат. Закрыть адрес можно в «Настройках».", fields: [
      { name: "place", title: "Чьи сроки", value: place, options: [["", "Мои дела"], ...state.start.projects.map(entry => [`project:${entry.key}`, entry.title]),
        ...portfolios.map(entry => [`portfolio:${entry.id}`, `Портфель: ${entry.title}`])] },
      { name: "parts", title: "Что показать", type: "checks", options: PARTS, value: ["items"] },
      { name: "priority", title: "Какие записи", options: [["", "все"], ["blocker", "только блокеры"], ["high", "только важные"]] },
      { name: "label", title: "Где он будет", value: "мой телефон" }] });
  if (values) {
    const [kind, key] = values.place.split(":");
    const { path } = await api("calendar_link", { label: values.label, parts: values.parts, ...(kind === "project" ? { project: key } : kind === "portfolio" ? { portfolio: Number(key) } : {}),
      ...(values.priority ? { filter: { priority: values.priority } } : {}) });
    const address = serviceAddress(path);
    showOnce("Адрес календаря", "Google: «Другие календари» → «Добавить по URL». iPhone: «Календари» → «Добавить подписной календарь». Outlook: «Подписаться из интернета». Адрес показан один раз.",
      address, address.replace(/^https?:/, "webcal:"));
    changed();
  }
}

// What went to one address: when, how many tries, how it ended; what did not arrive is sent again from here.
async function hookLog(id) {
  const { sends } = await api("webhook_log", { id });
  const lost = sends.filter(entry => !entry.done);
  const words = entry => `${ago(entry.created)}: ${HOOK_EVENTS.find(([key]) => key === entry.event)?.[1] || entry.event}, ${entry.done ? "дошло" : `не дошло (${entry.status || "нет ответа"})`}, ${
    plural(entry.attempt, "попытка", "попытки", "попыток")}${entry.next_try ? ", пошлёт ещё сама" : ""}`;
  const values = await ask({ title: "Журнал посылок", text: sends.length ? sends.filter(entry => entry.done).slice(0, 20).map(words).join("\n") : "Сюда ещё ничего не уходило.", button: lost.length ? "Послать ещё раз" : "Закрыть",
    fields: lost.length ? [{ name: "sends", title: "Послать ещё раз", type: "checks", options: lost.slice(0, 20).map(entry => [String(entry.id), words(entry)]), value: [] }] : [] });
  for (const send of values?.sends || []) {
    await api("webhook_again", { id: Number(send) });
  }
  if (values?.sends?.length) {
    toast("Послано ещё раз");
    changed();
  }
}

export const CONNECTION_ACTIONS = {
  "calendar-link": (_, { route }) => calendarLink(route.project || "", route.page === "portfolio" ? Number(route.id) : 0),
  async "calendar-remove"({ id }) {
    await api("calendar_link_remove", { id: Number(id) });
    toast("Адрес закрыт");
    changed();
  },
  async "hook-new"() {
    const values = await ask({ title: "Куда отправлять новости", fields: [{ name: "title", title: "Название", required: true },
      { name: "url", title: "Адрес", required: true, hint: "https://…" },
      { name: "project", title: "Проект", options: [["", "Все открытые проекты"], ...state.start.projects.map(entry => [entry.key,
        entry.title])] },
      { name: "events", title: "Какие новости", type: "checks", options: HOOK_EVENTS, value: ["added", "status"] },
      { name: "type", title: "Только вид", options: [["", "любой"], ["bug", "баги"], ["change", "правки"], ["task", "задачи"], ["idea", "идеи"]] },
      { name: "priority", title: "Только приоритет", options: [["", "любой"], ["blocker", "блокер"], ["high", "важно"], ["normal", "обычно"], ["low", "потом"]] },
      { name: "tag", title: "Только метка", hint: "Пусто = любая" }] });
    if (values) {
      const { title, url, project, events, ...only } = values;
      const leaves = Object.entries(only).filter(([, value]) => value).map(([field, value]) => ({ field, is: "eq", value }));
      const { secret } = await api("webhook_save", { title, url, project, events, ...(leaves.length ? { only_when: { all: leaves } } : {}) });
      showOnce("Ключ подписи", "Дай его программе, которая принимает новости: им она проверит X-Studio-Signature. Показан один раз.",
        secret);
      changed();
    }
  },
  "hook-log": ({ id }) => hookLog(Number(id)),
  async "hook-test"({ id }) {
    const { status } = await api("webhook_test", { id: Number(id) });
    toast(status >= 200 && status < 300 ? "Проба дошла" : `Не дошло: ${status || "нет ответа"}`, { bad: status < 200 || status >= 300 });
    changed();
  },
  async "hook-remove"({ id }) {
    if (await askSure("Убрать адрес?", "Новости туда больше не пойдут.", "Убрать")) {
      await api("webhook_remove", { id: Number(id) });
      changed();
    }
  },
};
