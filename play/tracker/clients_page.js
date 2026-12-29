// Clients of the studio: the list, the card, all client projects, the load. The server's part: Tools/Tracker/core/clients.mjs.
import { ago, html, icon, markdown, plural, shortDate, toast } from "tracker/base";
import { api, canEdit, personName, state } from "tracker/api";
import { ask, askSure, option } from "tracker/dialogs";
import { empty, HEALTH_LABEL } from "tracker/views";
import { askLine, valueView } from "tracker/field_look";
import { fieldWindow } from "tracker/field_window";
import { filesBox, historyBox, notesBox } from "tracker/thing_talk";
import { addButton, askPeople, copyLink, more, partTabs, press, query, save, timeWords } from "tracker/service_kit";
import { ownValues } from "tracker/service_desk";

const HEALTH = { "": ["не сказано", ""], good: ["хорошо", "green"], watch: ["присмотреть", "yellow"], risk: ["под угрозой", "red"] };
const TYPES = ["text", "number", "percent", "select", "multi", "date", "flag", "link"];
const PORTAL = { open: "вход открыт", invited: "позвали, ещё не был", asked: "ждёт решения владельца", late: "ссылка устарела",
  closed: "без входа" };
const HISTORY = { title: "название", note: "сведения", health: "как дела", health_text: "почему", start_date: "начало договора",
  end_date: "конец договора", renew_date: "продление", access: "доступ", portal: "портал", file: "файл" };
const healthMark = health => html`<span class="cli-health" data-tint="${HEALTH[health]?.[1] || ""}">${HEALTH[health]?.[0] ||
  health}</span>`;

export async function loadClients({ filter }) {
  const part = filter.part || "list";
  if (part === "projects") {
    return { part, ...await api("client_projects", { mine: filter.mine === "yes" }) };
  }
  if (part === "load") {
    return { part, ...await api("client_load", { mine: filter.mine === "yes", days: Number(filter.days) || 0 }) };
  }
  const { text = "", mine, health, renew, field, value, sort = "title" } = filter;
  return { part: "list", ...await api("clients", { text, sort, mine: mine === "yes", ...(health ? { health } : {}),
    ...(renew ? { renew: Number(renew) } : {}), ...(field && value ? { field, value } : {}) }), may: (await api("service_queues")).may };
}

const chooser = (name, title, options, chosen) => html`<label class="svc-choose"><span class="muted">${title}</span><select data-svc-filter="${name}">${options.map(([value, words]) => option(value, words, chosen))}</select></label>`;
const mineChip = filter => html`<button type="button" class="chipbutton ${filter.mine ?
  "on" : ""}" data-act="cli-mine">Мои клиенты</button>`;

function listPart({ clients, total, own_fields: fields, views, may }, filter) {
  const choices = fields.filter(field => field.type === "select");
  return html`<div class="actions">${may.client && canEdit() ? addButton("cli-new",
    "Клиент") : ""}<form data-form="svc-search" class="inline"><input type="search" name="text" value="${filter.text ||
      ""}" placeholder="Клиент или его человек" aria-label="Искать клиента"></form>
      ${may.client && canEdit() ? more(html`${press("cli-fields", "Поля клиентов", { kind: "client" })}${press("cli-fields", "Поля людей",
        { kind: "contact" })}`) : ""}</div>
    <div class="svc-filters">${mineChip(filter)}${chooser("health", "Как дела",
      [["", "любые"], ...Object.entries(HEALTH).filter(([name]) => name).map(([name, [title]]) => [name, title])], filter.health)}
      ${chooser("renew", "Продление", [["", "любое"], ["30", "в 30 дней"], ["90", "в 90 дней"]],
        filter.renew)}${choices.map(field => html`<label class="svc-choose"><span class="muted">${field.name}</span><select data-cli-field="${field.name}">${[["", "любое"], ...field.options.map(name => [name, name])]
        .map(([value, words]) => option(value, words, filter.field === field.name ?
          filter.value : ""))}</select></label>`)}${chooser("sort", "Порядок",
            [["title", "по имени"], ["renew", "по продлению"], ["health", "сначала сложные"], ["updated", "по изменениям"]], filter.sort ||
              "title")}</div>
    <div class="svc-views">${views.map(view => html`<span class="svc-view"><a class="chipbutton" href="#/clients${query(view.filter)}">${view.title}</a><button type="button" class="ghost small" data-act="svc-view-remove" data-id="${view.id}" aria-label="Убрать вид ${view.title}">✕</button></span>`)}
      ${Object.keys(filter).length ? press("svc-view-save", "Сохранить этот вид", { place: "clients" }, "ghost small") : ""}</div>
    ${clients.length ? html`<div class="svc-list">${clients.map(client =>
      html`<a class="cli-line" href="#/client/${client.id}"><b>${client.title}</b>${healthMark(client.health)}<span class="muted grow">${[plural(client.projects, "проект", "проекта", "проектов"), client.renew_date && `продление ${shortDate(client.renew_date)}`,
      `ведёт ${personName(client.owner)}`, ...fields.map(field => client.fields[field.name]).filter(value => typeof value === "string" &&
        value)].filter(Boolean).join(" · ")}</span>${client.access === "closed" ? icon("lock",
          14) : ""}</a>`)}</div>${total > clients.length ? html`<p class="muted">Показаны ${clients.length} из ${total}.</p>` : ""}`
      : empty("Клиентов нет", Object.keys(filter).length ? "Под этот отбор никто не подошёл." : "Клиент это издатель или заказчик: его люди, проекты, договор, встречи и своя страница.")}`;
}

const projectRow = (project, button = "") => html`<div class="fld-row"><span class="fld-name"><a href="#/project/${encodeURIComponent(project.key)}/overview">${project.title}</a></span><span class="grow muted">${project.client_title ? html`<a href="#/client/${project.client}">${project.client_title}</a> · ` : ""}${
  project.owner ? `ведёт ${personName(project.owner)} · ` : ""}открыто ${project.open}${project.health ?
    ` · ${HEALTH_LABEL[project.health] || project.health}` : ""}</span>${button}</div>`;

const loadPart = ({ people }, filter) => html`<div class="svc-filters">${mineChip(filter)}${chooser("days", "Срок",
  [["", "всё открытое"], ["7", "в 7 дней"], ["30", "в 30 дней"]], filter.days)}</div>
  ${people.length ? people.map(row => {
    const minutes = row.clients.reduce((sum, client) => sum + client.minutes, 0);
    const highest = Math.max(1, ...row.clients.map(client => client.minutes));
    return html`<section class="panelbox"><h3>${personName(row.person)}</h3><p class="muted">На клиентов ${timeWords(minutes)}, рабочая неделя ${timeWords(row.week_minutes)}</p>${row.clients.map(client => html`<div class="cli-load"><a href="#/client/${client.client}">${client.title}</a>
      <span class="cli-bar"><i style="width:${Math.round(client.minutes / highest * 100)}%"></i></span><span class="muted">${plural(client.open, "запись", "записи", "записей")}, ${timeWords(client.minutes)}${client.without ? `, без оценки ${client.without}` : ""}</span></div>`)}</section>`;
  }) : empty("Никто не занят", "Здесь видно открытые записи в проектах клиентов, у которых есть исполнитель.")}`;

export function clientsView(extra, { filter }) {
  return html`<div class="overview svc-page">${partTabs([["list", "Клиенты"], ["projects", "Их проекты"], ["load", "Загрузка"]], extra.part,
    name => `#/clients${name === "list" ? "" : `?part=${name}`}`)}
    ${extra.part === "list" ? listPart(extra, filter) : extra.part === "load" ? loadPart(extra,
      filter) : html`<div class="svc-filters">${mineChip(filter)}</div>${extra.projects.length ?
        html`<section class="panelbox">${extra.projects.map(project => projectRow(project))}</section>`
      : empty("Проектов нет", "Привяжи проект на карточке клиента.")}`}</div>`;
}

// ---------------------------------------------------------------- the card

export const loadClient = ({ id }) => api("client", { id: Number(id) });
export const clientName = extra => extra?.client?.title || "Клиент";
const dates = client => [["Начало договора", client.start_date], ["Конец договора", client.end_date],
  ["Говорить о продлении", client.renew_date]].filter(([, value]) => value);

function contactLine(contact, fields, isMine) {
  return html`<div class="fld-row"><span class="fld-name">${contact.name}</span><span class="grow">${[contact.position, contact.mail,
    ...fields.map(field => contact.fields[field.name]).filter(value => value && typeof value !== "object")].filter(Boolean).join(" · ")}<br>
      <span class="muted">Портал: ${PORTAL[contact.portal]}${contact.seen ? `, был ${ago(contact.seen)}` : ""}</span></span>${isMine ?
        html`${contact.portal === "open" ? "" : press("cli-invite", contact.portal === "closed" ? "Открыть портал" : "Новая ссылка",
          { contact: contact.id }, "ghost small")}
      ${more(html`${press("cli-contact", "Изменить", { contact: contact.id })}${contact.portal === "closed" ? "" : press("cli-shut",
        "Закрыть портал", { contact: contact.id })}${press("cli-contact-remove", "Убрать человека", { contact: contact.id },
          "ghost danger")}`)}` : ""}</div>`;
}

export function clientView({ client, own_fields: fields, contact_fields: contactFields, people, projects, contacts, meetings, notes, files,
  history }) {
  const isMine = client.level === "edit";
  return html`<div class="overview svc-page"><p><a href="#/clients">Все клиенты</a></p>
    <section class="panelbox"><div class="thingline"><h2 class="grow">${client.title}</h2>${healthMark(client.health)}</div>${client.health_text ? html`<p>${client.health_text}</p>` : ""}${client.note ? html`<div class="text">${markdown(client.note)}</div>` : ""}
      <dl class="cli-facts">${dates(client).map(([title, value]) => html`<div><dt>${title}</dt><dd>${shortDate(value)} ${value.slice(0,
        4)}</dd></div>`)}${fields.filter(field => ![undefined,
          ""].includes(client.fields[field.name])).map(field => html`<div><dt>${field.name}</dt><dd>${valueView(field,
            client.fields[field.name])}</dd></div>`)}</dl>
      <p class="muted">Ведёт ${personName(client.owner)}${people.length ?
        html`, с ним ${people.map(entry => personName(entry.person)).join(", ")}` : ""} · ${client.access === "closed" ?
          "видят только названные люди" : "видит вся студия"}</p>
      ${isMine ? html`<div class="actions">${press("cli-edit", "Изменить")}${press("cli-people",
        "Люди студии")}<a class="ghost" href="#/portal?id=${client.id}">Портал клиента</a>${more(press("cli-remove", "Убрать клиента", {},
          "ghost danger"))}</div>` : html`<p><a href="#/portal?id=${client.id}">Портал клиента</a></p>`}</section>
    <section class="panelbox"><h3>Люди клиента</h3>${contacts.map(contact => contactLine(contact, contactFields, isMine))}${isMine ?
      html`<p>${press("cli-contact", "Добавить человека")}</p>` : contacts.length ? "" : html`<p class="muted">Пока никого.</p>`}</section>
    <section class="panelbox"><h3>Проекты</h3>${projects.map(project => projectRow(project, isMine &&
      canEdit() ? press("cli-project-off", "Отвязать", { project: project.key }, "ghost small") : ""))}
      ${isMine && canEdit() ? html`<div class="actions">${press("cli-project", "Привязать готовый")}${press("cli-project-new",
        "Новый проект")}</div>` : projects.length ? "" : html`<p class="muted">Пока нет.</p>`}</section>
    <section class="panelbox"><h3>Встречи</h3>${meetings.map(meeting =>
      html`<article class="cli-meeting"><p><b>${meeting.title}</b> <span class="muted">${shortDate(meeting.day)} ${meeting.day.slice(0,
        4)}${meeting.people.length ? ` · ${meeting.people.join(", ")}` : ""}</span></p>${meeting.result ?
          html`<div class="text">${markdown(meeting.result)}</div>` : ""}
      ${isMine ? html`<p>${press("cli-meeting", "Изменить", { id: meeting.id }, "ghost small")}${press("cli-meeting-remove", "Убрать",
        { id: meeting.id }, "ghost small")}</p>` : ""}</article>`)}${isMine ?
          html`<p>${press("cli-meeting", "Записать встречу")}</p>` : ""}</section>
    ${filesBox(files, { kind: "client", thing: client.id, mayWrite: isMine })}${notesBox(notes,
      { kind: "client", thing: client.id, title: "Обсуждение внутри студии" })}${historyBox(history, HISTORY)}</div>`;
}

const clientFields = (fields, client = {}) => [{ name: "title", title: "Название", value: client.title, required: true },
  { name: "health", title: "Как идут дела", value: client.health || "",
    options: Object.entries(HEALTH).map(([name, [title]]) => [name, title]) },
  { name: "health_text", title: "Почему", value: client.health_text },
    { name: "note", title: "Сведения", type: "area", rows: 5, value: client.note },
      { name: "start_date", title: "Начало договора", type: "date", value: client.start_date },
        { name: "end_date", title: "Конец договора", type: "date", value: client.end_date },
  { name: "renew_date", title: "Когда говорить о продлении", type: "date", value: client.renew_date },
    { name: "access", title: "Кто видит карточку", value: client.access || "studio",
      options: [["studio", "вся студия"], ["closed", "только названные люди"]] },
  ...fields.map((field, index) => askLine(field, client.fields?.[field.name], `own${index}`))];
const plain = values => Object.fromEntries(Object.entries(values).filter(([name]) => !/^own\d+$/.test(name)));
const freeProjects = taken => state.start.projects.filter(project => project.status === "active" &&
  !taken.some(own => own.key === project.key)).map(project => [project.key, project.title]);

export const CLIENT_ACTIONS = {
  "cli-mine": (_, { route }) => {
    location.hash = `#/clients${query({ ...route.filter, mine: route.filter.mine ? "" : "yes" })}`;
  },
  async "cli-new"(_, { extra }) {
    const values = await ask({ title: "Новый клиент", button: "Завести", fields: clientFields(extra.own_fields) });
    if (values) {
      location.hash = `#/client/${(await api("client_save", { ...plain(values), fields: ownValues(extra.own_fields, values) })).id}`;
    }
  },
  async "cli-edit"(_, { extra: { client, own_fields: fields } }) {
    const values = await ask({ title: client.title, fields: clientFields(fields, client) });
    if (values) {
      await save("client_save", { id: client.id, ...plain(values), fields: ownValues(fields, values) });
    }
  },
  async "cli-people"(_, { extra: { client, people } }) {
    const chosen = await askPeople("Люди студии", people, [["edit", "Меняют карточку и отвечают клиенту"],
      ["view", "Смотрят, если карточка закрыта"]]);
    if (chosen) {
      await save("client_save", { id: client.id, people: chosen });
    }
  },
  async "cli-remove"(_, { extra: { client } }) {
    if (await askSure(`Убрать клиента «${client.title}»?`, "Его портал закроется, проекты останутся.", "Убрать")) {
      await api("client_remove", { id: client.id });
      toast("Клиент убран", { action: "Вернуть", onAction: () => save("client_remove", { id: client.id, back: true }) });
      location.hash = "#/clients";
    }
  },
  async "cli-fields"({ kind }, { extra }) {
    const fields = kind === "client" ? extra.own_fields : extra.contact_fields;
    const chosen = await ask({ title: kind === "client" ? "Поля клиентов" : "Поля людей", button: "Дальше",
      fields: [{ name: "field", title: "Какое поле", options: [["", "добавить новое"],
        ...fields.map((field, index) => [index, field.name])] },
          ...(fields.length ? [{ name: "remove", title: "Убрать выбранное поле", type: "flag" }] : [])] });
    if (!chosen) {
      return;
    }
    const index = chosen.field === "" ? -1 : Number(chosen.field);
    const own = chosen.remove && index >= 0 ? null : await fieldWindow({ title: index >= 0 ? fields[index].name : "Новое поле",
      types: TYPES, ...(index >= 0 ? { field: fields[index] } : {}), save: async value => value });
    if (own || (chosen.remove && index >= 0)) {
      const kept = own ? (index >= 0 ? fields.map((field, at) => (at === index ? own : field)) : [...fields, own]) : fields.filter((field,
        at) => at !== index);
      await save("client_fields_set", { kind, fields: kept }, "Сохранено");
    }
  },
  async "cli-contact"({ contact: id }, { extra: { client, contacts, contact_fields: fields } }) {
    const old = contacts.find(contact => contact.id === Number(id)) || { fields: {} };
    const values = await ask({ title: old.id ? old.name : "Человек клиента",
      fields: [{ name: "name", title: "Имя", value: old.name, required: true },
        { name: "position", title: "Должность", value: old.position }, { name: "mail", title: "Почта", type: "email", value: old.mail },
      ...fields.map((field, index) => askLine(field, old.fields[field.name], `own${index}`))] });
    if (values) {
      await save("client_contact_save", { client: client.id, ...(old.id ? { id: old.id } : {}), ...plain(values),
        fields: ownValues(fields, values) });
    }
  },
  async "cli-contact-remove"({ contact }, { extra: { client } }) {
    if (await askSure("Убрать человека?", "Его вход на портал закроется.", "Убрать")) {
      await save("client_contact_remove", { client: client.id, id: Number(contact) });
    }
  },
  async "cli-invite"({ contact }, { extra: { client } }) {
    const answer = await save("client_invite", { client: client.id, contact: Number(contact) });
    if (answer.link) {
      await copyLink(answer.link, "Ссылка скопирована").catch(() => {});
      await ask({ title: "Ссылка на один вход", text: "Отправь её человеку сам. По ней откроется только портал этого клиента.",
        button: "Готово", fields: [{ name: "link", title: "Ссылка", value: answer.link }] });
    } else {
      toast(answer.state === "open" ? "Портал открыт" : "Владелец получил просьбу. Когда он согласится, нажми ещё раз и возьми ссылку");
    }
  },
  "cli-shut": ({ contact }, { extra: { client } }) => save("client_portal_close_for", { client: client.id, contact: Number(contact) },
    "Портал закрыт"),
  async "cli-project"(_, { extra: { client, projects } }) {
    const free = freeProjects(projects);
    const values = free.length ? await ask({ title: "Привязать проект", button: "Привязать",
      fields: [{ name: "project", title: "Проект", options: free }] }) : toast("Свободных проектов нет");
    if (values) {
      await save("client_project", { id: client.id, project: values.project });
    }
  },
  async "cli-project-new"(_, { extra: { client } }) {
    const values = await ask({ title: "Новый проект клиента", button: "Завести",
      fields: [{ name: "title", title: "Название", required: true },
        { name: "project", title: "Ключ латиницей", hint: "Например AcmeSite", required: true }] });
    if (values) {
      await save("client_project", { id: client.id, ...values }, "Проект заведён и привязан");
    }
  },
  "cli-project-off": ({ project }, { extra: { client } }) => save("client_project", { id: client.id, project, remove: true },
    "Проект отвязан, его записи ушли с портала"),
  async "cli-meeting"({ id }, { extra: { client, meetings } }) {
    const old = meetings.find(meeting => meeting.id === Number(id)) || { people: [] };
    const values = await ask({ title: "Встреча", fields: [{ name: "title", title: "О чём", value: old.title, required: true },
      { name: "day", title: "День", type: "date", value: old.day || new Date().toISOString().slice(0, 10), required: true },
        { name: "people", title: "Кто был, через запятую", value: old.people.join(", ") },
      { name: "result", title: "К чему пришли", type: "area", rows: 5, value: old.result }] });
    if (values) {
      await save("client_meeting_save", { client: client.id, ...(old.id ? { id: old.id } : {}), ...values,
        people: values.people.split(",").map(name => name.trim()).filter(Boolean) });
    }
  },
  async "cli-meeting-remove"({ id }, { extra: { client } }) {
    if (await askSure("Убрать встречу?", "Вернуть её будет нельзя.", "Убрать")) {
      await save("client_meeting_remove", { client: client.id, id: Number(id) });
    }
  },
};
export function clientChange(target, { route }) {
  if (target.dataset.cliField === undefined) {
    return false;
  }
  location.hash = `#/clients${query({ ...route.filter, field: target.value ? target.dataset.cliField : "", value: target.value })}`;
  return true;
}
