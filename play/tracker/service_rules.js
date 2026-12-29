// The rules of a queue: people, categories, fields, states, terms, hours, how tickets are given out, the page of senders.
// Every rule that acts by itself is off until its lead turns it on. The server's part: Tools/Tracker/core/service_queues.mjs.
import { partsOf } from "tracker/hooks";
import { html, plural, toast } from "tracker/base";
import { api, personName } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { PRIORITY_LABEL } from "tracker/views";
import { fieldWindow } from "tracker/field_window";
import { TYPE_WORDS } from "tracker/field_look";
import { askPeople, copyLink, pageLink, press, save, timeWords, TINTS } from "tracker/service_kit";

const PRIORITIES = Object.keys(PRIORITY_LABEL);
const DAYS = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
const MEANS = { open: "ещё не взята", in_work: "в работе", waiting: "ждём, часы стоят", solved: "решена" };
const GIVING = { off: "сами берут", turn: "по очереди, пропуская тех, кого нет", category: "по разряду", city: "по городу" };
const PORTAL = { off: "никому", studio: "всей студии после входа", link: "любому, у кого есть ссылка" };
const TYPES = ["text", "number", "percent", "select", "multi", "date", "flag", "link"];

const part = (title, body, buttons) => html`<section class="panelbox"><h3>${title}</h3>${body}<div class="actions">${buttons}</div></section>`;
const termWords = terms => PRIORITIES.filter(priority => terms[priority]).map(priority =>
  `${PRIORITY_LABEL[priority].toLowerCase()} ${timeWords(terms[priority])}`).join(", ") || "без срока";
const line = (title, words, button = "") => html`<div class="fld-row"><span class="fld-name">${title}</span><span class="grow">${words}</span>${button}</div>`;
const askAddress = key => pageLink(`#/ask/${key}`);

export function queueRules(extra) {
  const { queue, departments } = extra;
  const { rules } = queue;
  const { giving, following, alarm, hours, look } = rules;
  return html`${part("Люди", html`${line("Старшие", queue.people.filter(entry => entry.level === "lead").map(entry =>
    personName(entry.person)).concat(personName(queue.owner)).filter((name, index, all) => all.indexOf(name) === index).join(", "))}
      ${line("Исполнители", queue.people.filter(entry => entry.level === "agent").map(entry => personName(entry.person)).join(", ") ||
        "пока никого")}`, html`${press("svc-people", "Выбрать людей")}${press("svc-queue-edit", "Название и описание")}`)}
    ${part("Сроки", html`${line("Первый ответ", termWords(rules.terms.first))}${line("Решение",
      termWords(rules.terms.solve))}${line("Часы работы", hours ?
        `${hours.days.map(day => DAYS[day - 1]).join(", ")}, ${hours.from}–${hours.to}, ${hours.zone}` : "круглые сутки")}
      <p class="muted">Часы стоят ночью, в выходные студии, пока ждём отправителя и пока заявка отложена.</p>`,
        html`${press("svc-terms", "Сроки по важности")}${press("svc-hours", "Часы работы")}`)}
    ${part("Разряды", rules.categories.map((category, index) => line(category.title,
      `${category.group ? `${category.group} · ` : ""}${Object.keys(category.terms.first).length +
        Object.keys(category.terms.solve).length ? `ответ: ${termWords(category.terms.first)}; решение: ${termWords(category.terms.solve)}` : "сроки как у всех"}`,
      html`${press("svc-category", "Изменить", { index }, "ghost small")}${press("svc-drop", "✕", { part: "categories", index },
        "ghost small")}`)), press("svc-category", "Добавить разряд"))}
    ${part("Свои поля", rules.fields.map((field, index) => line(field.name,
      `${TYPE_WORDS[field.type]}${field.ask ? field.required ? " · спросить обязательно" : " · спросить" : " · только для своих"}`,
        html`${press("svc-field", "Изменить", { index }, "ghost small")}
      ${press("svc-field-ask", field.ask ? field.required ? "Не спрашивать" : "Обязательно" : "Спрашивать", { index },
        "ghost small")}${press("svc-drop", "✕", { part: "fields", index }, "ghost small")}`)), press("svc-field", "Добавить поле"))}
    ${part("Свои состояния", html`${rules.states.map((entry, index) => line(entry.title, `значит: ${MEANS[entry.means]}`,
      press("svc-drop", "✕", { part: "states", index }, "ghost small")))}<p class="muted">Всегда есть: открыта, в работе, ждёт отправителя, отложена, решена.</p>`,
      press("svc-state-new", "Добавить состояние"))}
    ${part("Сама очередь", html`${line("Раздача", GIVING[giving.mode] +
      (["category", "city"].includes(giving.mode) ? `: ${Object.entries(giving.by).map(([place,
        people]) => `${place} – ${people.map(personName).join(", ")}`).join("; ") || "никто не назван"}` : ""))}
      ${line("Если отправитель молчит", following.remind_days ||
        following.close_days ? `${following.remind_days ? `напомнить через ${plural(following.remind_days, "день", "дня",
          "дней")}` : "не напоминать"}, ${following.close_days ?
            `потом закрыть через ${plural(following.close_days, "день", "дня", "дней")}` : "не закрывать"}` : "ничего не делать")}
      ${line("Срок горит", alarm.minutes ? `за ${timeWords(alarm.minutes)} до срока сказать: ${personName(alarm.person ||
        queue.owner)}` : "никому не говорить")}${line("Заявки из чата", rules.chat ? "Мурка приносит их, если автор попросил" : "не берём")}
      <p class="muted">Здесь всё выключено, пока ты не включишь.</p>`,
        html`${press("svc-giving", "Раздача")}${press("svc-following", "Молчание")}${press("svc-alarm", "Горящий срок")}${press("svc-chat",
          rules.chat ? "Не брать из чата" : "Брать из чата")}`)}
    ${partsOf("queueRules").map(entry => entry.view(extra))}${part("Страница для отправителей", html`${line("Открыта", PORTAL[queue.portal])}${line("Отдел",
      departments.find(row => row.id === queue.department)?.title || "без отдела")}${line("Слова на входе", look.hello || "нет")}`,
        html`${press("svc-portal", "Настроить")}
      ${queue.portal === "off" ? "" : html`<a class="ghost" href="#/ask/${queue.id}">Посмотреть</a>`}${queue.portal === "link" ?
        html`${press("svc-portal-link", "Скопировать ссылку", { key: queue.portal_key })}${press("svc-portal-new",
          "Новая ссылка")}` : ""}`)}
    <div class="actions">${press("svc-queue-remove", "Убрать очередь", {}, "ghost danger")}</div>`;
}

const store = (queue, rules, words = "Сохранено") => save("service_queue_save", { id: queue.id, rules }, words);
const hoursField = (name, title, minutes) => ({ name, title, type: "number", value: minutes ? minutes / 60 : "" });
const termFields = terms => [{ type: "section", title: "Первый ответ, рабочих часов", isOpen: true },
  ...PRIORITIES.map(priority => hoursField(`first_${priority}`, PRIORITY_LABEL[priority], terms.first[priority])),
  { type: "section", title: "Решение, рабочих часов", isOpen: true },
    ...PRIORITIES.map(priority => hoursField(`solve_${priority}`, PRIORITY_LABEL[priority], terms.solve[priority]))];
const termsOf = values => Object.fromEntries(["first", "solve"].map(kind => [kind,
  Object.fromEntries(PRIORITIES.map(priority => [priority, Math.round(Number(values[`${kind}_${priority}`] || 0) * 60)]).filter(([,
    minutes]) => minutes))]));
const replaced = (list, index, value) => (index === undefined ? [...list,
  value] : list.map((entry, at) => (at === Number(index) ? value : entry)));

const queueFields = (queue = {}) => [{ name: "title", title: "Название", value: queue.title, required: true },
  { name: "note", title: "О чём она", type: "area", value: queue.note }];

export const RULE_ACTIONS = {
  async "svc-queue-new"() {
    const values = await ask({ title: "Новая очередь", button: "Завести", fields: queueFields() });
    if (values) {
      const { id } = await api("service_queue_save", values);
      location.hash = `#/desk/${id}?part=rules`;
    }
  },
  async "svc-queue-edit"(_, { extra: { queue } }) {
    const values = await ask({ title: "Очередь", fields: queueFields(queue) });
    if (values) {
      await save("service_queue_save", { id: queue.id, ...values });
    }
  },
  async "svc-queue-remove"(_, { extra: { queue } }) {
    if (await askSure(`Убрать очередь «${queue.title}»?`, "Заявки не стираются, страница отправителей закроется.", "Убрать")) {
      await api("service_queue_remove", { id: queue.id });
      toast("Очередь убрана", { action: "Вернуть", onAction: () => save("service_queue_remove", { id: queue.id, back: true }) });
      location.hash = "#/desk";
    }
  },
  async "svc-people"(_, { extra: { queue } }) {
    const people = await askPeople("Люди очереди", queue.people,
      [["lead", "Старшие: настраивают и отвечают"], ["agent", "Исполнители: отвечают"]]);
    if (people) {
      await save("service_queue_save", { id: queue.id, people }, "Сохранено");
    }
  },
  async "svc-terms"(_, { extra: { queue } }) {
    const values = await ask({ title: "Сроки по важности", fields: termFields(queue.rules.terms) });
    if (values) {
      await store(queue, { terms: termsOf(values) });
    }
  },
  async "svc-hours"(_, { extra: { queue } }) {
    const hours = queue.rules.hours || { days: [1, 2, 3, 4, 5], from: "10:00", to: "19:00",
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    const values = await ask({ title: "Часы работы", text: "Ни одного дня: очередь работает круглые сутки.",
      fields: [{ name: "days", title: "Дни", type: "checks", value: hours.days.map(String),
        options: DAYS.map((day, index) => [String(index + 1), day]) },
      { name: "from", title: "С", type: "time", value: hours.from }, { name: "to", title: "До", type: "time", value: hours.to },
        { name: "zone", title: "Пояс", value: hours.zone, hint: "Например Europe/Warsaw" }] });
    if (values) {
      await store(queue, { hours: { ...values, days: values.days.map(Number) } });
    }
  },
  async "svc-category"({ index }, { extra: { queue } }) {
    const old = queue.rules.categories[index] || { terms: { first: {}, solve: {} } };
    const values = await ask({ title: "Разряд", fields: [{ name: "title", title: "Название", value: old.title, required: true },
      { name: "group", title: "Группа", value: old.group, hint: "Например «Железо»" },
        ...termFields(old.terms).map(field => (field.type === "section" ? { ...field, isOpen: false } : field))] });
    if (values) {
      await store(queue, { categories: replaced(queue.rules.categories, index,
        { title: values.title, group: values.group, terms: termsOf(values) }) });
    }
  },
  async "svc-field"({ index }, { extra: { queue } }) {
    const old = queue.rules.fields[index];
    const field = await fieldWindow({ title: old ? old.name : "Поле заявки", types: TYPES, ...(old ? { field: old } : {}),
      save: async value => value });
    if (field) {
      await store(queue, { fields: replaced(queue.rules.fields, index, { ask: old?.ask, required: old?.required, ...field }) });
    }
  },
  async "svc-field-ask"({ index }, { extra: { queue } }) {
    const old = queue.rules.fields[index];
    await store(queue, { fields: replaced(queue.rules.fields, index, { ...old, ask: !old.required, required: old.ask && !old.required }) });
  },
  async "svc-state-new"(_, { extra: { queue } }) {
    const values = await ask({ title: "Своё состояние", fields: [{ name: "title", title: "Название", required: true },
      { name: "means", title: "Что оно значит", options: Object.entries(MEANS) }] });
    if (values) {
      await store(queue, { states: [...queue.rules.states, values] });
    }
  },
  async "svc-drop"({ part: name, index }, { extra: { queue } }) {
    const old = queue.rules[name][index];
    if (await askSure(`Убрать «${old.title || old.name}»?`, "Старые заявки останутся как есть.", "Убрать")) {
      await store(queue, { [name]: queue.rules[name].filter((entry, at) => at !== Number(index)) });
    }
  },
  async "svc-giving"(_, { extra: { queue } }) {
    const { giving, categories } = queue.rules;
    const people = queue.people.filter(entry => entry.level === "agent").map(entry => entry.person);
    const values = await ask({ title: "Кто получает новую заявку",
      fields: [{ name: "mode", title: "Как раздавать", value: giving.mode, options: Object.entries(GIVING) }] });
    if (!values) {
      return;
    }
    const by = {};
    if (["category", "city"].includes(values.mode)) {
      const cities = values.mode === "city" ? await ask({ title: "Города", button: "Дальше",
        fields: [{ name: "names", title: "Города через запятую", value: giving.mode === "city" ? Object.keys(giving.by).join(", ") : "",
          required: true }] }) : null;
      const places = values.mode === "category" ? categories.map(category => category.title) : (cities?.names ||
        "").split(",").map(name => name.trim()).filter(Boolean);
      const chosen = places.length ? await ask({ title: "Кому",
        fields: places.map((name, index) => ({ name: `place${index}`, title: name, type: "checks", value: giving.by[name] || [],
          options: people.map(person => [person, personName(person)]) })) }) : null;
      if (!chosen) {
        toast(places.length || cities === null ? "Ничего не изменилось" : "Сначала заведи разряды");
        return;
      }
      places.forEach((name, index) => {
        by[name] = chosen[`place${index}`];
      });
    }
    await store(queue, { giving: { mode: values.mode, by } });
  },
  async "svc-following"(_, { extra: { queue } }) {
    const { following } = queue.rules;
    const values = await ask({ title: "Если отправитель молчит",
      text: "0 значит «не делать». Закроется только после напоминания, а ответ откроет заявку снова.",
        fields: [{ name: "remind_days", title: "Напомнить через, дней", type: "number", value: following.remind_days },
      { name: "close_days", title: "Потом закрыть через, дней", type: "number", value: following.close_days }] });
    if (values) {
      await store(queue, { following: { remind_days: Number(values.remind_days), close_days: Number(values.close_days) } });
    }
  },
  async "svc-alarm"(_, { extra: { queue } }) {
    const { alarm } = queue.rules;
    const own = [...new Set([queue.owner, ...queue.people.map(entry => entry.person)])];
    const values = await ask({ title: "Когда срок горит", fields: [{ name: "hours",
      title: "За сколько рабочих часов до срока, 0 = не говорить", type: "number", value: alarm.minutes / 60 },
        { name: "person", title: "Кому сказать", value: alarm.person || queue.owner,
          options: own.map(person => [person, personName(person)]) }] });
    if (values) {
      await store(queue, { alarm: { minutes: Math.round(Number(values.hours) * 60), person: values.person } });
    }
  },
  "svc-chat": (_, { extra: { queue } }) => store(queue, { chat: !queue.rules.chat }),
  async "svc-portal"(_, { extra: { queue, departments } }) {
    const { look } = queue.rules;
    const values = await ask({ title: "Страница для отправителей",
      fields: [{ name: "portal", title: "Кому открыта", value: queue.portal, options: Object.entries(PORTAL) },
        { name: "hello", title: "Слова на входе", type: "area", value: look.hello },
      { name: "thanks", title: "Что сказать после отправки", value: look.thanks },
        { name: "color", title: "Цвет", options: TINTS, value: look.color },
          { name: "department", title: "Отдел", value: queue.department || "",
            options: [["", "без отдела"], ...departments.map(row => [row.id, row.title])] }] });
    if (values) {
      const { portal, department, ...words } = values;
      await save("service_queue_save", { id: queue.id, portal, department: Number(department), rules: { look: words } }, "Сохранено");
    }
  },
  "svc-portal-link": ({ key }) => copyLink(askAddress(key), "Ссылка скопирована"),
  async "svc-portal-new"(_, { extra: { queue } }) {
    if (await askSure("Сделать новую ссылку?", "Прежняя сразу перестанет работать.", "Сделать")) {
      await save("service_door_change", { id: queue.id }, "Ссылка новая");
    }
  },
  async "svc-department"({ id }, { extra: { queues, departments } }) {
    const old = departments.find(row => row.id === Number(id)) || {};
    const leads = queues.filter(queue => queue.level === "lead");
    const values = await ask({ title: old.id ? old.title : "Новый отдел",
      fields: [{ name: "title", title: "Название", value: old.title, required: true },
        { name: "words", title: "Слова на входе", type: "area", value: old.words },
      { name: "main_queue", title: "Главная очередь", value: old.main_queue || "",
        options: [["", "–"], ...leads.map(queue => [queue.id, queue.title])] },
          ...(old.id ? [{ name: "remove", title: "Убрать отдел", type: "flag" }] : [])] });
    if (values) {
      await save("service_department_save", { ...values, main_queue: Number(values.main_queue), ...(old.id ? { id: old.id } : {}) });
    }
  },
};
