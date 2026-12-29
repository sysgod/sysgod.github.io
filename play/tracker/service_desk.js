// Tickets for those who answer them: the queues, the list, one ticket, the numbers. The server's part:
// Tools/Tracker/core/service_tickets.mjs.
import { changed, partsOf } from "tracker/hooks";
import { ago, fullTime, html, icon, markdown, plural, shortDate, toast } from "tracker/base";
import { api, canEdit, isOwner, personName, state } from "tracker/api";
import { ask, option } from "tracker/dialogs";
import { avatar, empty, PRIORITY_LABEL } from "tracker/views";
import { askLine, valueView } from "tracker/field_look";
import { historyBox, sendThingFile } from "tracker/thing_talk";
import { addButton, insiders, more, partTabs, press, query, save, tickets, timeWords } from "tracker/service_kit";
import { queueRules } from "tracker/service_rules";

export const PRIORITY = Object.entries(PRIORITY_LABEL);
const SOURCES = { hand: "завели сами", portal: "со страницы", link: "по ссылке, без входа", mail: "по почте", chat: "из чата" };
const FIELDS = { state: "состояние", priority: "важность", category: "разряд", city: "город", assignee: "исполнитель", queue: "очередь",
  title: "название", snoozed: "отложена до", link: "связь", file: "файл" };
const priorityOptions = PRIORITY.map(([name, title]) => [name, title]);

// ---------------------------------------------------------------- the first page: where I work, where I may ask, what I asked

export const loadDesk = async ({ id, filter }) => {
  if (!id) {
    const [queues, portal, mine, bases] = await Promise.all([api("service_queues"), api("service_portal"),
      api("service_mine", { done: filter.done === "yes" }), api("kb_bases")]);
    return { ...queues, places: portal, mine: mine.tickets, bases: bases.bases };
  }
  const queue = Number(id);
  if (filter.part === "numbers") {
    return { part: "numbers", ...await api("service_queue", { id: queue }),
      numbers: await api("service_numbers", { queue, days: Number(filter.days) || 30 }) };
  }
  if (filter.part === "rules") {
    return { part: "rules", ...await api("service_queue", { id: queue }), departments: (await api("service_queues")).departments };
  }
  const { state: stateName = "", assignee = "", category = "", priority = "", text = "", sort = "due", late } = filter;
  return { part: "list", ...await api("service_tickets", { queue, sort, text, category, priority, assignee, ...(late ? { late: true } : {}),
    ...(stateName === "all" ? { open: false } : { state: stateName }) }) };
};

const queueCard = queue => html`<section class="panelbox svc-queue"><h3><a href="#/desk/${queue.id}">${queue.title}</a></h3>${queue.note ?
  html`<p class="muted">${queue.note}</p>` : ""}
  <p>${tickets((queue.counts.open || 0) + (queue.counts.in_work || 0))} в работе${queue.counts.open ?
    html`, <b>${queue.counts.open}</b> ещё не взяли` : ""}${queue.counts.waiting ?
      html`, ждём ответа: ${queue.counts.waiting}` : ""}</p></section>`;

const mineLine = ticket => html`<a class="svc-mine" href="#/myticket/${ticket.id}"><span class="code">${ticket.number}</span><span class="grow">${ticket.title}</span><span class="svc-state m-${ticket.means}">${ticket.state_title}</span></a>`;

function askPlaces({ departments, queues }) {
  const free = queues.filter(queue => !departments.some(department => department.id === queue.department));
  const button = queue => html`<a class="ghost" href="#/ask/${queue.id}">${queue.title}</a>`;
  return html`${departments.filter(department => department.main_queue ||
    queues.some(queue => queue.department === department.id)).map(department =>
      html`<div class="svc-place"><h4>${department.title}</h4>${department.words ? html`<p>${department.words}</p>` : ""}
    <div class="actions">${department.main_queue ? html`<a class="primary" href="#/ask/${department.main_queue}">Спросить</a>` : ""}${queues.filter(queue => queue.department === department.id && queue.id !== department.main_queue).map(button)}</div></div>`)}
    ${free.length ? html`<div class="actions">${free.map(button)}</div>` : ""}`;
}

const homeView = ({ queues, departments, places, mine, bases, may, makers = [] }) => html`<div class="overview svc-page">
  ${may.queue ? html`<div class="actions">${addButton("svc-queue-new", "Новая очередь")}${press("svc-department",
    "Новый отдел")}</div>` : ""}
  ${queues.length ? html`<div class="projectgrid">${queues.map(queueCard)}</div>` : ""}
  <section class="panelbox"><h3>Попросить о помощи</h3>${places.queues.length ?
    askPlaces(places) : html`<p class="muted">Пока ни одна очередь не открыта для студии.</p>`}</section>
  <section class="panelbox"><h3>Мои заявки</h3>${mine.length ?
    mine.map(mineLine) : html`<p class="muted">Нерешённых заявок у тебя нет.</p>`}<p><a href="#/desk?done=yes">Показать и решённые</a></p></section>
  <section class="panelbox"><h3>База знаний</h3>${bases.length ?
    html`<div class="actions">${bases.map(base => html`<a class="ghost" href="#/kb/${base.id}">${base.title} <span class="count">${base.articles}</span></a>`)}</div>`
    : html`<p class="muted">Статей пока нет.</p>`}${may.base ?
      html`<p>${press("kb-base-new", "Новая база знаний", {}, "ghost small")}</p>` : ""}</section>
  ${departments.length && may.queue ? html`<section class="panelbox"><h3>Отделы</h3>${departments.map(department =>
    html`<div class="fld-row"><span class="fld-name">${department.title}</span><span class="grow">${queues.find(queue =>
      queue.id === department.main_queue)?.title || (department.main_queue ? "главная очередь не твоя" : "без главной очереди")}</span>
    ${!department.main_queue || queues.some(queue => queue.id === department.main_queue && queue.level === "lead") ? press("svc-department",
      "Изменить", { id: department.id }, "ghost small") : ""}</div>`)}</section>` : ""}
  ${isOwner() ? html`<section class="panelbox"><h3>Кто заводит</h3>${[["queue", "Очереди"], ["base", "Базы знаний"],
    ["client", "Клиентов"]].map(([kind, title]) => html`<div class="fld-row"><span class="fld-name">${title}</span>
    <span class="grow">${makers.filter(row => row.kind === kind).map(row => personName(row.person)).join(", ") ||
      "все участники студии"}</span>${press("svc-makers", "Выбрать", { kind }, "ghost small")}</div>`)}</section>` : ""}</div>`;

// ---------------------------------------------------------------- the list of a queue

const LIGHT = { late: "поздно", soon: "скоро", ok: "", met: "успели" };
export function termMark(term, title) {
  if (!term || term.met) {
    return "";
  }
  const words = term.stands ? "часы стоят" : term.light === "late" ? "срок прошёл" : timeWords(term.left);
  return html`<span class="svc-term l-${term.stands ? "stands" : term.light}" title="${title} до ${fullTime(term.due)}">${icon("clock",
    14)} ${title}: ${words}${!term.stands && term.light === "soon" ? `, ${LIGHT.soon}` : ""}</span>`;
}

const stateTitle = (queue, ticket) => queue?.states.find(entry => entry.id === ticket.state)?.title || ticket.state;
const ticketLine = (ticket, queue) => html`<div class="svc-line" data-ticket="${ticket.id}"><a href="#/ticket/${ticket.id}"><span class="code">${ticket.number}</span><b>${ticket.title}</b></a>
  <span class="svc-marks">${["blocker", "high"].includes(ticket.priority) ?
    html`<span class="mark p-${ticket.priority}">${PRIORITY_LABEL[ticket.priority]}</span>` : ""}${ticket.category ?
      html`<span class="mark">${ticket.category}</span>` : ""}
    <span class="svc-state m-${ticket.means}">${stateTitle(queue, ticket)}</span>${termMark(ticket.first, "ответить")}${ticket.first?.met ||
      !ticket.first ? termMark(ticket.solve, "решить") : ""}
    <span class="muted">${ticket.sender ? personName(ticket.sender) : ticket.sender_name} · ${ago(ticket.created)}</span></span>
  <span class="svc-who">${ticket.assignee ? html`${avatar(ticket.assignee)}` : press("svc-take", "Взять", { id: ticket.id },
    "ghost small")}</span></div>`;

const chooser = (name, title, options, chosen) => html`<label class="svc-choose"><span class="muted">${title}</span><select data-svc-filter="${name}">${options.map(([value, words]) => option(value, words, chosen))}</select></label>`;

function listPart({ tickets: rows, total, queue, views }, { filter }) {
  const people = [["", "все"], ["me", "мои"], ["none", "ничьи"], ...queue.people.map(entry => [entry.person, personName(entry.person)])];
  return html`<div class="actions">${addButton("svc-add", "Заявка", { queue: queue.id })}
      <form data-form="svc-search" class="inline"><input type="search" name="text" value="${filter.text ||
        ""}" placeholder="Слова или номер" aria-label="Искать заявку"></form></div>
    <div class="svc-filters">${chooser("state", "Состояние", [["", "нерешённые"], ...queue.states.map(entry => [entry.id, entry.title]),
      ["all", "все"]], filter.state)}${chooser("assignee", "Кто", people, filter.assignee)}
      ${queue.rules.categories.length ? chooser("category", "Разряд",
        [["", "все"], ...queue.rules.categories.map(category => [category.title,
          category.group ? `${category.group}: ${category.title}` : category.title])], filter.category) : ""}
      ${chooser("priority", "Важность", [["", "любая"], ...priorityOptions], filter.priority)}${chooser("sort", "Порядок",
        [["due", "ближайший срок"], ["created", "новые"], ["priority", "важность"], ["updated", "изменения"]], filter.sort || "due")}
      <button type="button" class="chipbutton ${filter.late ? "on" : ""}" data-act="svc-late">Опоздавшие</button></div>
    <div class="svc-views">${views.map(view => html`<span class="svc-view"><a class="chipbutton" href="#/desk/${queue.id}${query(view.filter)}">${view.title}</a><button type="button" class="ghost small" data-act="svc-view-remove" data-id="${view.id}" aria-label="Убрать вид ${view.title}">✕</button></span>`)}
      ${Object.keys(filter).length ? press("svc-view-save", "Сохранить этот вид", { place: `queue/${queue.id}` }, "ghost small") : ""}</div>
    ${rows.length ? html`<div class="svc-list">${rows.map(ticket => ticketLine(ticket, queue))}</div>${total > rows.length ?
      html`<p class="muted">Показаны ${rows.length} из ${total}. Сузь отбор.</p>` : ""}`
      : empty("Заявок нет", Object.keys(filter).length ? "Под этот отбор ничего не подошло." : "Новые заявки появятся здесь. Свою страницу для отправителей очередь открывает в «Правилах».")}`;
}

// ---------------------------------------------------------------- the numbers

const NUMBERS = [["Время до ответа", "first_minutes", timeWords], ["Время до решения", "solve_minutes", timeWords],
  ["Ответили в срок", "first_in_time", share], ["Решили в срок", "solve_in_time", share]];
function share(value) {
  return value === null ? "–" : `${value}%`;
}
const numberTable = (title, rows, nameOf) => rows.length ? html`<section class="panelbox"><h3>${title}</h3><div class="svc-scroll"><table class="svc-table"><thead><tr><th></th><th>Пришло</th><th>Решено</th>${NUMBERS.map(([words]) => html`<th>${words}</th>`)}</tr></thead>
  <tbody>${rows.map(row => html`<tr><th>${nameOf(row.name)}</th><td>${row.total}</td><td>${row.solved}</td>${NUMBERS.map(([, name,
    words]) => html`<td>${words(row[name])}</td>`)}</tr>`)}</tbody></table></div></section>` : "";

function numbersPart({ numbers, queue }, { filter }) {
  const highest = Math.max(1, ...numbers.by_day.map(day => day.total));
  return html`<div class="actions">${[7, 30, 90, 365].map(days => html`<a class="chipbutton ${Number(filter.days || 30) === days ?
    "on" : ""}" href="#/desk/${queue.id}?part=numbers&days=${days}">${plural(days, "день", "дня", "дней")}</a>`)}</div>
    <div class="svc-tiles">${[["Пришло", numbers.total], ["Решено", numbers.solved],
      ...NUMBERS.map(([title, name, words]) => [title, words(numbers[name])])].map(([title,
        value]) => html`<div class="panelbox"><b>${value}</b><span class="muted">${title}</span></div>`)}</div>
    ${partsOf("deskNumbers").map(entry => entry.view(numbers))}${numbers.by_day.length ? html`<section class="panelbox"><h3>Пришло по дням</h3><div class="svc-days">${numbers.by_day.map(day =>
      html`<i style="height:${Math.round(day.total / highest * 100)}%" title="${shortDate(day.day)} ${day.total}"></i>`)}</div></section>` : ""}
    ${numberTable("По людям", numbers.people, name => (name ? personName(name) : "ничьи"))}${numberTable("По разрядам", numbers.categories,
      name => name || "без разряда")}
    <p class="muted">Время рабочее, по часам очереди, без ожидания отправителя. Берётся середина: половина заявок быстрее, половина медленнее.</p>`;
}

export function deskView(extra, route) {
  if (!route.id) {
    return homeView(extra);
  }
  const { queue, part } = extra;
  const parts = [["list", "Заявки"], ["numbers", "Числа"], ...(queue.level === "lead" ? [["rules", "Правила"]] : [])];
  return html`<div class="overview svc-page">${queue.note ? html`<p class="muted">${queue.note}</p>` : ""}${partTabs(parts, part,
    name => `#/desk/${queue.id}${name === "list" ? "" : `?part=${name}`}`)}
    ${part === "numbers" ? numbersPart(extra, route) : part === "rules" ? queueRules(extra) : listPart(extra, route)}</div>`;
}
export const deskName = extra => extra?.queue?.title || "Заявки";

// ---------------------------------------------------------------- one ticket

export async function loadTicket({ id }) {
  try {
    return { ...await api("service_ticket", { id: Number(id) }),
      queues: [...(await api("service_queues")).queues, ...(await api("service_portal")).queues] };
  } catch (error) {
    // The same address stands in the notices of the sender: they get their own side of it.
    if (error.status === 404 && await api("service_my_ticket", { id: Number(id) }).catch(() => null)) {
      location.replace(`#/myticket/${id}`);
    }
    throw error;
  }
}

const SIDE = { us: "ответили", sender: "отправитель", note: "служебная заметка, отправитель не видит" };
const whoWrote = (message, ticket) => (message.side === "sender" ? (ticket.sender ? personName(ticket.sender) : ticket.sender_name ||
  "Отправитель") : message.author ? personName(message.author.split("@")[0]) : "Трекер");
export const messageBox = (message, files, author) => html`<article class="svc-message s-${message.side}"><p><b>${author}</b> <span class="muted" title="${fullTime(message.created)}">${ago(message.created)}, ${SIDE[message.side]}</span></p>
  <div class="text">${markdown(message.text)}</div>${message.files.map(id => files.find(file => file.id === id)).filter(Boolean).map(file =>
    html`<button type="button" class="ghost small" data-act="svc-file" data-id="${file.id}">${icon("clip",
      14)} ${file.name}</button>`)}</article>`;

const fact = (title, value) => html`<div><dt>${title}</dt><dd>${value}</dd></div>`;

function facts({ ticket, queue }) {
  return html`<section class="panelbox svc-facts"><dl>${fact("Состояние",
    html`<span class="svc-state m-${ticket.means}">${stateTitle(queue, ticket)}</span>${ticket.snoozed ?
      html` до ${shortDate(ticket.snoozed)}` : ""}`)}
      ${fact("Исполнитель", ticket.assignee ? personName(ticket.assignee) : "никто")}${fact("Отправитель",
        html`${ticket.sender ? personName(ticket.sender) : ticket.sender_name ||
          "неизвестен"}${ticket.sender_mail ? html`<br><span class="muted">${ticket.sender_mail}</span>` : ""}`)}
      ${fact("Важность", PRIORITY_LABEL[ticket.priority])}${ticket.category ? fact("Разряд", ticket.category) : ""}${ticket.city ?
        fact("Город", ticket.city) : ""}${fact("Откуда", SOURCES[ticket.source] || ticket.source)}
      ${queue.rules.fields.filter(field => ![undefined, ""].includes(ticket.fields[field.name])).map(field => fact(field.name,
        valueView(field, ticket.fields[field.name])))}</dl>
    <p class="svc-marks">${ticket.first?.met ? html`<span class="svc-term l-${ticket.first.light}">ответили ${ticket.first.light === "late" ? "поздно" : "в срок"}</span>` : termMark(ticket.first, "ответить")}
      ${ticket.solve?.met ? html`<span class="svc-term l-${ticket.solve.light}">решили ${ticket.solve.light === "late" ?
        "поздно" : "в срок"}</span>` : termMark(ticket.solve, "решить")}</p>
    <div class="actions">${press("svc-edit", "Изменить")}${press("svc-give",
      "Передать")}${more(html`${press("svc-snooze", "Отложить до дня")}${press("svc-move", "В другую очередь")}
      ${canEdit() ? html`${press("svc-to-item", "Сделать записью проекта")}${press("svc-to-project",
        "Сделать проектом")}` : ""}${press("svc-link", "Связать с записью")}`)}</div></section>`;
}

const linkLine = link => html`<div class="linkline"><a class="grow" href="${link.kind === "project" ?
  `#/project/${encodeURIComponent(link.target)}/overview` : `#/item/${link.target}`}">${link.kind === "item" ?
    html`<span class="code">${link.target}</span> ` : ""}${link.title}</a>
  ${link.is_approval ? html`<span class="mark">ждём решения</span>` : ""}${link.kind === "item" ? press("svc-unlink", "✕",
    { item: link.target }, "ghost small") : ""}</div>`;

export function ticketView(extra) {
  const { ticket, queue, messages, files, history, links, unsent, queues } = extra;
  const ownFiles = new Set(messages.flatMap(message => message.files));
  const words = { ...Object.fromEntries(queue.rules.fields.map(field => [field.name, field.name])), ...FIELDS };
  const nameOf = id => queues.find(entry => String(entry.id) === String(id))?.title || id;
  const readable = history.map(change => (change.field === "queue" ? { ...change, old: nameOf(change.old),
    new: nameOf(change.new) } : change.field === "assignee" ? { ...change, old: change.old && personName(change.old), new: change.new &&
      personName(change.new) }
    : change.field === "priority" ? { ...change, old: PRIORITY_LABEL[change.old],
      new: PRIORITY_LABEL[change.new] } : change.field === "state" ? { ...change, old: stateTitle(queue, { state: change.old }),
        new: stateTitle(queue, { state: change.new }) } : change));
  return html`<div class="overview svc-page svc-ticket" data-ticket-page="${ticket.id}"><p><a href="#/desk/${queue.id}">${queue.title}</a></p><h2>${ticket.title} <span class="code">${ticket.number}</span></h2>
    <div class="svc-two"><div class="svc-talk">${ticket.body ?
      html`<section class="panelbox"><div class="text">${markdown(ticket.body)}</div></section>` : ""}
      ${files.filter(file => !ownFiles.has(file.id)).length ?
        html`<section class="panelbox"><h3>Файлы</h3>${files.filter(file => !ownFiles.has(file.id)).map(file =>
          html`<button type="button" class="ghost small" data-act="svc-file" data-id="${file.id}">${icon("clip",
            14)} ${file.name}</button>`)}</section>` : ""}
      ${messages.map(message => messageBox(message, files, whoWrote(message, ticket)))}
      ${unsent.mail ? html`<p class="muted">Ответ виден отправителю по его ссылке. Письмом он уйдёт, когда у студии появится почта: ждут ${unsent.mail}.</p>` : ""}${unsent.chat ? html`<p class="muted">Ответ ждёт отправки в чат: ${unsent.chat}.</p>` : ""}
      <form data-form="svc-answer" class="panelbox stack svc-answer"><textarea name="text" rows="4" required aria-label="Ответ" placeholder="Ответ отправителю"></textarea>
        <label class="flag"><input type="checkbox" name="note"> Служебная заметка: отправитель не увидит</label>
        <label class="fieldline svc-after"><span>После ответа</span><select name="state">${option("", "оставить как есть",
          "")}${queue.states.filter(entry => entry.means !== "snoozed").map(entry => option(entry.id, entry.title, ""))}</select></label>
        <label class="ghost">${icon("clip", 16)} Файлы<input type="file" name="files" multiple hidden></label><button class="primary">Отправить</button></form></div>
      <div class="svc-side">${ticket.assignee === state.start.me.person ? "" : press("svc-take", "Взять себе", { id: ticket.id },
        "primary")}${partsOf("ticketSide").map(entry => entry.view(extra))}${facts({ ticket, queue })}
        ${links.length ? html`<section class="panelbox"><h3>Связано</h3>${links.map(linkLine)}</section>` : ""}${historyBox(readable,
          words)}</div></div></div>`;
}
export const ticketName = extra => (extra?.ticket ? extra.ticket.number : "Заявка");

// ---------------------------------------------------------------- windows and presses

export const ticketFields = (rules, ticket = {}) => [{ name: "title", title: "В чём дело", value: ticket.title, required: true },
  { name: "priority", title: "Важность", options: priorityOptions, value: ticket.priority || "normal" },
  ...(rules.categories.length ? [{ name: "category", title: "Разряд",
    options: [["", "–"], ...rules.categories.map(category => [category.title,
      category.group ? `${category.group}: ${category.title}` : category.title])], value: ticket.category }] : []),
  { name: "city", title: "Город", value: ticket.city }, ...rules.fields.map((field, index) => askLine(field, ticket.fields?.[field.name],
    `own${index}`))];
export const ownValues = (fields, values) => Object.fromEntries(fields.map((field, index) => [field.name,
  values[`own${index}`]]).filter(([, value]) => value !== undefined));
const withoutOwn = values => Object.fromEntries(Object.entries(values).filter(([name]) => !/^own\d+$/.test(name)));

const askItem = title => ask({ title, button: "Связать", fields: [{ name: "item", title: "Номер записи", hint: "Например T-12",
  required: true }, { name: "approval", title: "Это согласование: ждать решения, часы пока стоят", type: "flag" }] });
const go = (filter, changes) => {
  const next = { ...filter, ...changes };
  location.hash = `${location.hash.split("?")[0]}${query(next)}`;
};

export const DESK_ACTIONS = {
  "svc-take": ({ id }) => save("service_take", { id: Number(id) }, "Заявка твоя"),
  async "svc-add"({ queue }, { extra }) {
    const { rules } = extra.queue;
    const values = await ask({ title: "Новая заявка", button: "Завести",
      fields: [...ticketFields(rules), { name: "body", title: "Подробности", type: "area" }, { type: "section", title: "Кто просит" },
      { name: "sender_name", title: "Имя" }, { name: "sender_mail", title: "Почта", type: "email" }] });
    if (values) {
      const { number } = await save("service_add", { queue: Number(queue), ...withoutOwn(values),
        fields: ownValues(rules.fields, values) });
      toast(`Заведена ${number}`);
    }
  },
  "svc-late": (_, { route }) => go(route.filter, { late: route.filter.late ? "" : "yes" }),
  async "svc-view-save"({ place }, { route }) {
    const values = await ask({ title: "Сохранить вид", fields: [{ name: "title", title: "Название", required: true }] });
    if (values) {
      await save("service_view_save", { place, title: values.title, filter: route.filter }, "Вид сохранён, его видишь только ты");
    }
  },
  "svc-view-remove": ({ id }) => save("service_view_remove", { id: Number(id) }),
  async "svc-edit"(_, { extra: { ticket, queue } }) {
    const values = await ask({ title: ticket.number, fields: [...ticketFields(queue.rules, ticket),
      { name: "state", title: "Состояние", value: ticket.state,
        options: queue.states.filter(entry => entry.means !== "snoozed" ||
          entry.id === ticket.state).map(entry => [entry.id, entry.title]) }] });
    if (values) {
      const { state: next, ...rest } = withoutOwn(values);
      await save("service_set", { id: ticket.id, ...rest, ...(next === ticket.state ? {} : { state: next }),
        fields: ownValues(queue.rules.fields, values) });
    }
  },
  async "svc-give"(_, { extra: { ticket, queue } }) {
    const values = await ask({ title: "Передать заявку", button: "Передать",
      fields: [{ name: "to", title: "Кому", value: ticket.assignee || "none",
        options: [["none", "в общую очередь"], ...queue.people.map(entry => [entry.person, personName(entry.person)]),
      ...(queue.people.some(entry => entry.person === queue.owner) ? [] : [[queue.owner, personName(queue.owner)]])] }] });
    if (values) {
      await save("service_take", { id: ticket.id, to: values.to });
    }
  },
  async "svc-snooze"(_, { extra: { ticket } }) {
    const values = await ask({ title: "Отложить", text: "Часы остановятся, в этот день заявка вернётся сама.", button: "Отложить",
      fields: [{ name: "snoozed", title: "До какого дня", type: "date", required: true }] });
    if (values) {
      await save("service_set", { id: ticket.id, snoozed: values.snoozed });
    }
  },
  async "svc-move"(_, { extra: { ticket, queue, queues } }) {
    const places = [...new Map(queues.filter(entry => entry.id !== queue.id).map(entry => [entry.id, entry.title]))];
    const values = places.length ? await ask({ title: "В другую очередь", text: "Номер, переписка и история останутся.",
      button: "Перенести", fields: [{ name: "queue", title: "Куда", options: places }] }) : toast("Других очередей пока нет");
    if (values) {
      const seen = (await api("service_queues")).queues.some(entry => entry.id === Number(values.queue));
      await api("service_move", { id: ticket.id, queue: Number(values.queue) });
      toast("Заявка переехала");
      location.hash = seen ? `#/ticket/${ticket.id}` : "#/desk";
      changed();
    }
  },
  async "svc-to-item"(_, { extra: { ticket } }) {
    const values = await ask({ title: "Сделать записью проекта", button: "Сделать",
      fields: [{ name: "title", title: "Название", value: ticket.title, required: true },
        { name: "type", title: "Что это", options: [["task", "задача"], ["bug", "баг"], ["change", "правка"]] },
      { name: "project", title: "Проект", options: state.start.projects.filter(project => project.status === "active").map(project =>
        [project.key, project.title]) }] });
    if (values) {
      const { target } = await save("service_convert", { id: ticket.id, to: "item", ...values });
      toast(`Заведена запись ${target}`);
    }
  },
  async "svc-to-project"(_, { extra: { ticket } }) {
    const values = await ask({ title: "Сделать проектом", button: "Сделать",
      fields: [{ name: "title", title: "Название", value: ticket.title, required: true },
        { name: "project", title: "Ключ латиницей", hint: "Например NewOffice", required: true }] });
    if (values) {
      await save("service_convert", { id: ticket.id, to: "project", ...values }, "Проект заведён");
    }
  },
  async "svc-link"(_, { extra: { ticket } }) {
    const values = await askItem("Связать с записью");
    if (values) {
      await save("service_link", { id: ticket.id, item: values.item.toUpperCase(), approval: values.approval });
    }
  },
  "svc-unlink": ({ item }, { extra: { ticket } }) => save("service_link", { id: ticket.id, item, remove: true }),
  async "svc-makers"({ kind }, { extra: { makers = [] } }) {
    const values = await ask({ title: "Кто заводит", text: "Никто не отмечен: могут все участники студии.",
      fields: [{ name: "people", title: "Люди", type: "checks", value: makers.filter(row => row.kind === kind).map(row => row.person),
        options: insiders() }] });
    if (values) {
      await save("service_makers_set", { kind, people: values.people });
    }
  },
};

export const DESK_FORMS = {
  "svc-search": (form, { route }) => go(route.filter, { text: form.elements.text.value.trim() }),
  async "svc-answer"(form, { extra: { ticket } }) {
    const files = [];
    for (const file of form.elements.files.files) {
      files.push(await sendThingFile({ kind: "ticket", thing: String(ticket.id) }, file));
    }
    await api("service_answer", { id: ticket.id, text: form.elements.text.value, note: form.elements.note.checked, files,
      ...(form.elements.state.value && !form.elements.note.checked ? { state: form.elements.state.value } : {}) });
    form.reset();
    changed();
  },
};
export function deskChange(target, { route }) {
  if (!target.dataset.svcFilter) {
    return false;
  }
  go(route.filter, { [target.dataset.svcFilter]: target.value });
  return true;
}
