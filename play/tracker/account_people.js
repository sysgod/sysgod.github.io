// People of the studio (SK-01): the directory, groups, and «Управление» for whoever has a right for it. Server:
// Tools/Tracker/core/account*.mjs.
import { changed } from "tracker/hooks";
import { ago, csvLine, fromIso, fullTime, html, icon, isoDate, plural, raw, saveFile, shortDate, toast } from "tracker/base";
import { api, attempt, isOwner, serviceAddress, state } from "tracker/api";
import { empty } from "tracker/views";
import { ask, askSure, option } from "tracker/dialogs";
import { ROLE_TITLE, askLevels, chip, find, freshPeople, hasRight, members, nameOf, showActions, thenChanged } from "tracker/access_kit";
import { loadTeams, teamsView } from "tracker/teams";
import { peopleTabs } from "tracker/access_requests";
import { CARE_ACTIONS, careActions, careButtons, catalogPart, gonePart } from "tracker/people_care";
import { STUDIO_PARTS, saveRules } from "tracker/studio_page";
import { KEEP_PARTS } from "tracker/studio_keep";
import { PROGRAM_PARTS } from "tracker/programs";
import { openLinksPart } from "tracker/access_links";
import { loadStudios, studiosPart } from "tracker/my_access";
import { cardForm, secure, sessionLine, showFaces, showSecret } from "tracker/account";

// ---------------------------------------------------------------- the directory and groups

export const loadPeople = filter => (filter.view === "groups" ? loadTeams(filter) : api("directory"));

function stateLine(card) {
  if (card.away_now) {
    const today = isoDate(new Date());
    const period = card.away.find(entry => entry.start_date <= today && entry.end_date >= today) || card.away[0];
    return html`<span class="mark away">${period.note || "нет на месте"} до ${shortDate(period.end_date)}${period.stand_in
      ? `, вместо: ${nameOf(period.stand_in)}` : ""}</span>`;
  }
  const next = card.away[0];
  return html`${card.is_working === null ? "" : html`<span class="mark ${card.is_working ? "here" : ""}">${card.is_working ? "работает"
    : "не в рабочее время"}</span>`}
    ${card.clock ? html`<span class="muted">местное время ${card.clock}</span>` : ""}${next ? html`<span class="muted">нет с
      ${shortDate(next.start_date)}</span>` : ""}`;
}

function fieldValue(field, value) {
  if (field.type === "link") {
    return html`<a href="${/^https?:\/\//.test(value) ? value : "#"}" target="_blank" rel="noopener
      noreferrer">${value.replace(/^https?:\/\//, "").slice(0, 40)}</a>`;
  }
  return field.type === "person" ? nameOf(value) : field.type === "date" ? shortDate(value) : value;
}

function personCard(card, fields) {
  const mine = card.person === state.start.me.person;
  return html`<article class="panelbox person" data-words="${[card.name, card.username, card.about, ...card.groups,
    ...Object.values(card.fields)].join(" ").toLowerCase()}">
    <div class="face"><span class="photo" data-photo="${card.photo ? card.person : ""}">${[...card.name][0]}</span><div><b>${card.name}</b>
      <div class="muted">${card.groups.join(", ") || ROLE_TITLE[card.role]}</div></div></div>
    ${card.about ? html`<p>${card.about}</p>` : ""}<p class="marks">${stateLine(card)}</p>
    ${fields.filter(field => card.fields[field.id]).map(field => html`<p><span class="muted">${field.title}:</span> ${fieldValue(field,
      card.fields[field.id])}</p>`)}
    <div class="inline">${card.username ? html`<a class="ghost small" href="https://t.me/${encodeURIComponent(card.username)}"
      target="_blank" rel="noopener">Написать</a>` : ""}
      ${mine ? html`<a class="ghost small" href="#/account?part=card">Изменить</a>`
      : hasRight("directory") ? html`<button type="button" class="ghost small" data-act="card-edit"
      data-id="${card.person}">Изменить</button>` : ""}</div></article>`;
}

export function peopleView(extra, filter) {
  const { view = "", text = "" } = filter;
  if (view === "groups") {
    return teamsView(extra, filter);
  }
  setTimeout(() => {
    showFaces();
    filterPeople(document.getElementById("peopleSearch"));
  });
  return html`<div class="overview wide">${peopleTabs("people")}<input type="search" id="peopleSearch" value="${text}"
        placeholder="Имя, группа, чем занимается" aria-label="Найти человека">
    <div class="persongrid">${extra.people.map(card => personCard(card, extra.fields))}</div></div>`;
}

function filterPeople(box) {
  const words = (box?.value || "").toLowerCase().split(/\s+/).filter(Boolean);
  document.querySelectorAll(".person").forEach(card => {
    card.hidden = !words.every(word => card.dataset.words.includes(word));
  });
}
document.addEventListener("input", event => {
  if (event.target.id === "peopleSearch") {
    filterPeople(event.target);
  }
});

// ---------------------------------------------------------------- «Управление»

const DAY = 86400000;
function journalFilter({ since, until, before, ...words }) {
  return { ...Object.fromEntries(Object.entries(words).filter(([name, value]) => value && ["person", "agent", "operation", "outcome",
    "target"].includes(name))),
    ...(since ? { since: fromIso(since).getTime() } : {}), ...(until ? { until: fromIso(until).getTime() + DAY } : {}), ...(before
    ? { before: Number(before) } : {}) };
}

const statusOf = person => (person.delete_at ? "удаляется" : person.paused ? "на паузе" : !person.active ? "доступ закрыт"
  : person.view_only
  ? "только просмотр" : "");

function peoplePart({ people, roles, gone }) {
  const titles = new Map(roles.map(role => [role.id, role.title]));
  return html`<section class="panelbox"><h3>Люди</h3><p class="muted">Новый человек появляется сам, когда попросит у Мурки код. Без Telegram
    зови во вкладке «Гости».</p>${careButtons()}
    ${people.map(person => html`<div class="linkline"><span class="grow"><b>${person.name}</b> <span class="muted">${ROLE_TITLE[person.role]
      || person.role}${person.roles.length
      ? `, ${person.roles.map(id => titles.get(id)).join(", ")}` : ""}</span>${statusOf(person) ? html` <span class="mark
      away">${statusOf(person)}</span>` : ""}<br>
      <span class="muted">${person.last_used ? `был ${ago(person.last_used)}` : "ещё не входил"}, ${person.second_step || person.passkeys
        ? "второй шаг есть" : "второго шага нет"}${person.expires
        ? `, до ${shortDate(isoDate(new Date(person.expires)))}` : ""}</span></span>${person.role === "owner" && !isOwner() ? ""
        : html`<button type="button" class="ghost small" data-act="person-open"
        data-id="${person.id}">Управлять</button>`}</div>`)}</section>${gonePart({ gone })}`;
}

const INVITE_STATE = { asked: "просят позвать", ready: "ждём", closed: "отозвано", late: "устарело" };

function guestsPart({ invites, people }) {
  const guests = people.filter(person => person.role === "guest");
  return html`<section class="panelbox"><h3>Позвать</h3><p class="muted">Ссылка пускает одного человека один раз. Гость видит только
    выбранные проекты и пишет комментарии.</p>
      <button type="button" class="primary" data-act="invite-new">${icon("plus", 16)} Позвать человека</button></section>
    <section class="panelbox"><h3>Приглашения</h3>${invites.length ? invites.map(invite => html`<div class="linkline"><span
      class="grow"><b>${invite.title}</b>
      <span class="muted">${ROLE_TITLE[invite.role] || "возвращается"}${invite.email ? `, ${invite.email}`
        : ""}, звал ${nameOf(invite.author)}, ${invite.used
        ? `вошёл ${ago(invite.used)}` : INVITE_STATE[invite.state]}</span></span>
      ${invite.state === "asked" && hasRight("guests") ? html`<button type="button" class="primary small" data-act="invite-decide"
        data-id="${invite.id}" data-agree="1">Разрешить</button>
        <button type="button" class="ghost small" data-act="invite-decide" data-id="${invite.id}">Нет</button>` : ""}
      ${invite.state === "ready" && !invite.used ? html`<button type="button" class="ghost small" data-act="invite-link"
        data-id="${invite.id}">Новая ссылка</button>
        <button type="button" class="ghost small danger" data-act="invite-close" data-id="${invite.id}">Отозвать</button>` : ""}</div>`)
          : html`<p class="muted">Приглашений нет.</p>`}</section>
    ${guests.length ? html`<section class="panelbox"><h3>Гости</h3>${hasRight("people")
      ? html`<button type="button" class="ghost" data-act="guests-remove">Убрать
      нескольких</button>` : ""}${guests.map(person => html`<div class="linkline"><span
      class="grow"><b>${person.name}</b>
      <span class="muted">${person.projects.map(entry => entry.project).join(", ") || "без проектов"}${statusOf(person)
        ? `, ${statusOf(person)}` : ""}</span></span>
      ${hasRight("guests") ? html`<button type="button" class="ghost small" data-act="guest-projects"
        data-id="${person.id}">Проекты</button>` : ""}
      <button type="button" class="ghost small" data-act="person-open" data-id="${person.id}">Управлять</button></div>`)}</section>` : ""}`;
}

const MEMBER_RIGHTS = ["publish", "export", "projects", "rules", "forms", "fields", "delete"];

function rolesPart(extra) {
  const { roles, rights, member_rights: given } = extra;
  return html`<form class="panelbox" data-form="member-rights"><h3>Что может каждый участник</h3>${MEMBER_RIGHTS.map(name =>
    html`<label class="flag"><input type="checkbox" name="right"
    value="${name}" ${given.includes(name) ? raw("checked")
      : ""}> ${rights[name]}</label>`)}<p class="muted">Снятое право можно вернуть отдельным людям ролью ниже.</p><button
    class="primary">Сохранить</button></form>
    <section class="panelbox"><h3>Свои роли</h3><p class="muted">Роль даёт участнику часть прав владельца. Роли, правила входа и
    вход компании меняет только владелец.</p>
    ${roles.map(role => html`<div class="linkline"><span class="grow"><b>${role.title}</b><br><span class="muted">${role.rights.map(right =>
      rights[right].split(":")[0].toLowerCase()).join(", ")}${role.people.length ? `. У кого: ${role.people.map(nameOf).join(", ")}`
        : ". Пока ни у кого"}</span></span>
      <button type="button" class="ghost small" data-act="role-give" data-id="${role.id}">Кому</button><button type="button"
        class="ghost small" data-act="role-edit" data-id="${role.id}">Изменить</button><button type="button"
        class="ghost small danger" data-act="role-remove"
      data-id="${role.id}">Удалить</button></div>`)}
    <button type="button" class="primary" data-act="role-edit">${icon("plus", 16)} Новая роль</button></section>${catalogPart(extra)}`;
}

const select = (name, title, chosen, options) => html`<label class="fieldline"><span>${title}</span><select
  name="${name}">${options.map(([value, text]) => option(value, text, chosen))}</select></label>`;
const number = (name, title, value, hint) => html`<label class="fieldline"><span>${title}</span><input type="number" min="0" name="${name}"
  value="${value}"><small>${hint}</small></label>`;

function rulesPart({ rules, emergency, address }) {
  return html`<section class="panelbox"><h3>Аварийные коды</h3><p class="muted">Они впустят тебя, когда обычный вход закрыт: сбой у
    компании, чужая сеть. Осталось: ${emergency}.</p>
      <button type="button" class="${emergency ? "ghost" : "primary"}" data-act="emergency-codes">${emergency ? "Сделать новые"
        : "Сделать коды"}</button></section>
    <form class="panelbox" data-form="studio-rules"><h3>Вход</h3>
      ${select("second_required", "Второй шаг входа обязателен", rules.second_required, [["nobody", "Никому, по желанию"], ["guests",
        "Гостям"], ["everybody", "Всем"]])}
      ${number("session_days", "Через сколько дней входить заново", rules.session_days, "0: вход живёт, пока его не закроют")}
      ${number("session_days_phone", "То же на телефоне", rules.session_days_phone, "0: как на компьютере")}
      ${number("idle_minutes", "Через сколько минут без дела выйти", rules.idle_minutes, "От 5 до 1440, 0: не выходить")}
      ${number("trust_days", "Не спрашивать второй код на своём устройстве, дней", rules.trust_days, "До 90, 0: спрашивать всегда")}
      <label class="flag"><input type="checkbox" name="mail_signup" ${rules.mail_signup ? raw("checked")
        : ""}> С почтой своего домена профиль заводят сами, с кодом из письма</label>
      <label class="flag"><input type="checkbox" name="passwords" ${rules.passwords ? raw("checked")
        : ""}> Можно входить ником и паролем</label>
      <label class="fieldline"><span>Сети, из которых открыта студия</span><textarea name="networks" rows="2"
        placeholder="пусто: из любых">${rules.networks.join("\n")}</textarea>
        <small>По одной на строке, вида 203.0.113.0/24. Твой адрес сейчас: ${address || "неизвестен"}. На ключи программ правило не
          действует</small></label>
      <label class="flag"><input type="checkbox" name="company_only" ${rules.company_only ? raw("checked") : ""}> Входить только через
        компанию (кроме гостей)</label>
      <h3>Люди</h3><p class="muted">Когда закрывать вход тем, кто не приходит: <a href="#/admin?part=terms">Сроки
        хранения</a>.</p>${select("guest_inviters", "Кто зовёт гостей", rules.guest_inviters, [["owner", "Владелец; участники просят его"],
        ["members", "Все участники"], ["nobody", "Никто: студия закрыта"]])}
      <label class="fieldline"><span>С какой почтой зовут гостей</span><input name="guest_domains" value="${rules.guest_domains.join(", ")}"
        placeholder="partner.com"><small>Пусто: с любой и без почты</small></label>
      ${select("group_makers", "Кто создаёт группы", rules.group_makers, [["owner", "Владелец"], ["members", "Все участники"]])}
      <label class="fieldline"><span>Почтовые домены студии</span><input name="domains" value="${rules.domains.join(", ")}"
        placeholder="studio.com">
        <small>Человек с такой почтой войдёт через компанию сам, без приглашения</small></label>
      ${number("delete_days", "Дней передумать, когда человек удаляет себя", rules.delete_days, "от 1 до 90")}
      <label class="flag"><input type="checkbox" name="owner_sees_all" ${rules.owner_sees_all ? raw("checked")
        : ""}> Владелец видит закрытые проекты, куда его не
        звали. Смена этой отметки остаётся в журнале</label>
      <button class="primary">Сохранить правила</button></form>`;
}

function companyPart({ page, providers, scim }) {
  return html`<section class="panelbox"><h3>Вход через систему компании</h3><p class="muted">Google Workspace, Microsoft Entra, Okta,
    Keycloak: всё, что умеет OpenID Connect. Адрес возврата, который
      нужно вписать у них:</p><code class="keytext">${page}</code>
    ${providers.map(provider => html`<div class="linkline"><span class="grow"><b>${provider.title}</b> <span
      class="muted">${provider.issuer}</span><br>${provider.has_secret
      ? html`<span class="muted">${provider.enabled ? "работает" : "выключен"}</span>` : html`<span class="bad">нет секрета: на ПК студии
      набери <code>node Tools/Tracker/admin.mjs company ${provider.id}</code></span>`}
      </span><button type="button" class="ghost small" data-act="company-edit" data-id="${provider.id}">Изменить</button><button
        type="button" class="ghost small danger" data-act="company-remove"
      data-id="${provider.id}">Убрать</button></div>`)}
    <button type="button" class="primary" data-act="company-edit">${icon("plus", 16)} Добавить вход</button></section>
    <section class="panelbox"><h3>Люди из системы компании (SCIM)</h3><p class="muted">Она сама заводит людей и группы и ставит на паузу
      тех, кто ушёл. Владельцев и роли не трогает. Адрес для неё:</p>
      <code class="keytext">${serviceAddress(scim.path)}</code>
      ${scim.keys.map(key => html`<div class="linkline"><span class="grow">${key.label} <span class="muted">${key.last_used
        ? `работал ${ago(key.last_used)}` : "ещё не работал"}</span></span>
        <button type="button" class="ghost small danger" data-act="scim-close" data-id="${key.id}">Отозвать</button></div>`)}
      <button type="button" class="ghost" data-act="scim-key">Создать ключ</button></section>`;
}

const FIELD_TYPE = [["text", "Текст"], ["number", "Число"], ["date", "Дата"], ["choice", "Выбор из списка"], ["link", "Ссылка"], ["person",
  "Человек"]];

function fieldsPart({ fields }) {
  return html`<section class="panelbox"><h3>Поля справочника</h3><p class="muted">Что ещё написано в карточке человека: город, должность,
    договор.</p>
    ${fields.map(field => html`<div class="linkline"><span class="grow"><b>${field.title}</b> <span
      class="muted">${Object.fromEntries(FIELD_TYPE)[field.type].toLowerCase()}, заполняет
      ${field.editor === "self" ? "сам человек" : "владелец"}, ${field.audience === "studio" ? "видят все" : "видит владелец"}</span></span>
      <button type="button" class="ghost small" data-act="field-edit" data-id="${field.id}">Изменить</button><button type="button"
        class="ghost small danger" data-act="field-remove"
      data-id="${field.id}" data-title="${field.title}">Удалить</button></div>`)}<button type="button" class="primary"
        data-act="field-edit">${icon("plus", 16)} Новое поле</button></section>`;
}

function keysPart({ keys }) {
  return html`<section class="panelbox"><h3>Ключи программ</h3><p class="muted">Ими работают Claude и Codex. Новый ключ владелец создаёт в
    «Настройках».</p>
    ${keys.length ? keys.map(key => html`<div class="linkline"><span class="grow"><b>${key.label}</b> <span class="muted">за
      ${nameOf(key.person)}, ${key.last_used ? `работал ${ago(key.last_used)}`
      : "ещё не работал"}${key.expires ? `, до ${shortDate(isoDate(new Date(key.expires)))}` : ""}</span></span><button type="button"
      class="ghost small danger" data-act="agent-close"
      data-id="${key.id}" data-title="${key.label}">Отозвать</button></div>`) : html`<p class="muted">Ключей нет.</p>`}</section>`;
}

// Мурка has two ways in, and the journal names the one: the bot in Telegram or the assistant of the page.
const HAND = { murka: "Мурка, Telegram", assistant: "Мурка, на странице" };
const who = row => `${row.person === "murka" ? HAND.murka : nameOf(row.person)}${row.agent ? ` (${HAND[row.agent] || row.agent})` : ""}`;

function journalPart({ rows, more }, filter) {
  const field = (name, title, control) => html`<label class="fieldline"><span>${title}</span>${control}</label>`;
  return html`<form class="panelbox journalfilter" data-form="journal">
      ${field("person", "Кто", html`<select name="person">${[["", "Все"], ...state.start.people.map(person => [person.id,
        person.name])].map(([id, name]) => option(id, name, filter.person))}</select>`)}
      ${field("agent", "Чьими руками", html`<select name="agent">${[["", "Все"], ["no", "Сам человек"], ["yes", "Агент"]].map(([id,
        name]) => option(id, name, filter.agent))}</select>`)}
      ${field("outcome", "Чем кончилось", html`<select name="outcome">${[["", "Всё"], ["ok", "Сделано"], ["refused", "Отказано"]].map(([id,
        name]) => option(id, name, filter.outcome))}</select>`)}
      ${field("operation", "Операция", html`<input name="operation" value="${filter.operation || ""}" placeholder="person_set">`)}
      ${field("since", "С", html`<input type="date" name="since" value="${filter.since || ""}">`)}${field("until", "По", html`<input
        type="date" name="until" value="${filter.until || ""}">`)}
      <div class="inline"><button class="primary">Показать</button><button type="button" class="ghost" data-act="journal-csv">Скачать
        CSV</button></div></form>
    ${rows.length ? html`<div class="panelbox"><table class="table"><thead><tr><th>Когда</th><th>Кто</th><th>Что</th><th>О
      чём</th><th></th></tr></thead><tbody>${rows.map(row => html`<tr>
      <td>${fullTime(row.created)}</td><td>${who(row)}</td><td>${row.operation}</td><td>${row.target}</td><td>${row.outcome === "ok" ? ""
        : html`<span class="bad">отказ</span>`}</td></tr>`)}</tbody></table>
      ${more ? html`<a class="ghost" href="#/admin?${new URLSearchParams({ ...filter, part: "journal",
        before: rows.at(-1).id })}">Раньше</a>` : ""}</div>` : empty("Ничего не нашлось", "Измени отбор.")}`;
}

const GROUPS = [["people", "Люди"], ["studio", "Студия"], ["safety", "Безопасность"], ["data", "Данные"]];
const loadGuests = async () => ({ ...await api("invites"), ...(hasRight("people") ? await api("people_admin") : { people: [],
  gone: [] }) });

// A part of «Управление»: what it is called, in which group it stands, which right opens it to somebody besides the owner.
const PARTS = Object.fromEntries(Object.entries({
  people: { title: "Люди", group: "people", rights: ["people"], view: peoplePart, load: async () => ({ ...await api("people_admin"),
    ...await api("roles") }) },
  guests: { title: "Гости", group: "people", rights: ["guests", "people"], view: guestsPart, load: loadGuests },
  roles: { title: "Роли", group: "people", view: rolesPart, async load() {
    const [roles, { rules }] = await Promise.all([api("roles"), api("studio_rules")]);
    return { ...roles, member_rights: rules.member_rights };
  } },
  newcomers: { ...STUDIO_PARTS.newcomers, group: "people" },
  fields: { title: "Поля справочника", group: "people", rights: ["directory"], view: fieldsPart, load: () => api("directory") },
  numbers: { ...STUDIO_PARTS.numbers, group: "studio" },
  inventory: { ...STUDIO_PARTS.inventory, group: "studio" },
  announce: { ...STUDIO_PARTS.announce, group: "studio" },
  chat: { ...STUDIO_PARTS.chat, group: "studio" },
  look: { ...STUDIO_PARTS.look, group: "studio" },
  defaults: { ...STUDIO_PARTS.defaults, group: "studio" },
  studios: { title: "Другие студии", group: "studio", view: studiosPart, load: loadStudios },
  rules: { title: "Правила входа", group: "safety", view: rulesPart, load: () => api("studio_rules") },
  company: { title: "Компания", group: "safety", view: companyPart, load: async () => ({ ...await api("company_providers"),
    scim: await api("scim_keys") }) },
  keys: { title: "Ключи программ", group: "safety", rights: ["keys"], view: keysPart, load: () => api("agent_keys") },
  programs: { ...PROGRAM_PARTS.programs, group: "safety" },
  links: { title: "Открыто без входа", group: "safety", view: openLinksPart, load: () => api("links_open") },
  journal: { title: "Журнал", group: "data", rights: ["journal"], view: journalPart, load: ({ part, group, ...filter }) =>
    api("journal_page", journalFilter(filter)) },
  terms: { ...KEEP_PARTS.terms, group: "data" },
  holds: { ...KEEP_PARTS.holds, group: "data" },
  feeds: { ...KEEP_PARTS.feeds, group: "data" },
  copy: { ...KEEP_PARTS.copy, group: "data" },
}).map(([name, part]) => [name, { rights: [], ...part }]));

const myParts = (group = "") => Object.entries(PARTS).filter(([, part]) => (!group || part.group === group) && (isOwner() ||
  part.rights.some(hasRight)));

// #/admin?part=<name>, or #/admin?group=<name> for the first part of a group.
function partOf({ part, group }) {
  const known = myParts();
  return (known.find(([name]) => name === part) || known.find(([, entry]) => entry.group === group) || known[0] || [""])[0];
}

export async function loadAdmin(filter) {
  const part = partOf(filter);
  return part ? { part, ...await PARTS[part].load(filter) } : { part };
}

export function adminView(extra, filter) {
  if (!extra.part) {
    return empty("Здесь управляют студией", "Владелец может дать тебе роль с частью прав.");
  }
  const { group } = PARTS[extra.part];
  const groups = GROUPS.filter(([name]) => myParts(name).length);
  return html`<div class="overview ${extra.part === "journal" ? "wide" : ""}">${groups.length > 1
    ? html`<nav class="admingroups" aria-label="Разделы управления">${groups.map(([name,
    title]) => html`<a href="#/admin?part=${myParts(name)[0][0]}" class="${name === group ? "on" : ""}">${title}</a>`)}</nav>`
      : ""}<div class="filters
    flat">${myParts(group).map(([name, { title }]) => chip(`#/admin?part=${name}`, title, name
      === extra.part))}</div>${PARTS[extra.part].view(extra, filter)}</div>`;
}

// ---------------------------------------------------------------- windows of choice

const askProjects = async (title, chosen = []) => {
  const levels = await askLevels({ title, text: "Остального гость не увидит нигде: ни в поиске, ни в меню.", levels: [["", "не видит"],
    ["view", "смотрит"], ["comment", "пишет комментарии"]],
    rows: state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title,
      chosen.find(entry => entry.project === project.key)?.level || ""]) });
  return levels && Object.entries(levels).map(([project, level]) => ({ project, level }));
};

async function showSessions(person) {
  const { sessions } = await api("sessions", { person: person.id });
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog" });
  window_.innerHTML = html`<form method="dialog"><header><h2>Входы: ${person.name}</h2><button class="icon ghost"
    aria-label="Закрыть">${icon("close")}</button></header>
    ${sessions.length ? sessions.map(session => sessionLine(session, person.id)) : html`<p class="muted">Открытых входов нет.</p>`}
    <footer>${sessions.length ? html`<button type="button" class="danger" data-all>Завершить все</button>` : ""}</footer></form>`.text;
  window_.addEventListener("click", event => {
    const one = event.target.closest("[data-act=session-close]");
    if (one || event.target.closest("[data-all]")) {
      window_.close();
      attempt(async () => {
        await (one ? api("session_close", { id: one.dataset.id, person: person.id }) : api("sessions_close", { person: person.id }));
        toast("Завершено");
        changed();
      });
    }
  });
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
  return false;
}

async function transfer(person) {
  await freshPeople();
  const receivers = members().filter(entry => entry.id !== person.id && entry.role !== "guest").map(entry => [entry.id, entry.name]);
  const values = await ask({ title: `Передать дела: ${person.name}`, button: "Дальше", fields: [{ name: "to", title: "Кому",
    options: receivers }] });
  if (!values) {
    return false;
  }
  const { things } = await api("person_transfer", { person: person.id, to: values.to, only_count: true });
  const moving = things.filter(thing => thing.count);
  if (!moving.length) {
    toast("Передавать нечего: открытых дел нет");
    return false;
  }
  if (!await ask({ title: `Передать ${nameOf(values.to)}?`, text: moving.map(thing => `${thing.title}: ${thing.count}`).join(". "),
    button: "Передать" })) {
    return false;
  }
  await api("person_transfer", { person: person.id, to: values.to });
  toast("Дела переданы");
  return true;
}

function openPerson(person, roles) {
  const isMe = person.id === state.start.me.person;
  const owner = isOwner();
  const actions = [
    owner && !isMe && ["Роль в студии", async () => {
      const values = await ask({ title: `Роль: ${person.name}`, fields: [{ name: "role", title: "Роль", options: Object.entries(ROLE_TITLE),
        value: person.role }] });
      return values ? secure("person_set", { person: person.id, role: values.role }) : false;
    }],
    owner && person.role !== "guest" && roles?.length && ["Права: свои роли", async () => {
      const values = await ask({ title: `Свои роли: ${person.name}`, fields: [{ name: "roles", title: "Роли", type: "checks",
        options: roles.map(role => [role.id, role.title]), value: person.roles }] });
      return values ? secure("person_roles_set", { person: person.id, roles: values.roles }) : false;
    }],
    !isMe && ["Входы", () => showSessions(person)],
    !isMe && ["Передать дела", () => transfer(person)],
    ...careActions(person),
    person.role !== "owner" && ["Срок доступа", async () => {
      const values = await ask({ title: `Срок: ${person.name}`, fields: [{ name: "days", title: "Сколько дней с сегодня", type: "number",
        value: 30, hint: "0 снимает срок" }] });
      return values ? api("person_until", { person: person.id, days: Number(values.days) }) : false;
    }],
    !isMe && person.role !== "owner" && ["Ссылка для входа (без Telegram)", async () => {
      const { link } = await secure("person_link", { person: person.id });
      showSecret("Ссылка для входа", "Работает один раз, два дня. Отправь её только этому человеку.", link);
      return false;
    }],
    owner && !isMe && (person.second_step || person.passkeys > 0) && ["Снять второй шаг (потерял телефон)",
      async () => await askSure(`Снять второй шаг: ${person.name}?`,
      "Приложение, запасные коды и ключи устройств перестанут работать, входы закроются. Сначала убедись голосом, что просит именно этот"
        + " человек.", "Снять") ? secure("second_reset", { person: person.id }) : false, true],
    !isMe && [person.active ? "Поставить на паузу" : "Вернуть", async () => (!person.active || await askSure(`Пауза: ${person.name}?`,
      "Входы закроются сразу, дела останутся на нём.", "Поставить"))
      ? api("person_pause", { person: person.id, on: !!person.active }) : false, !!person.active],
  ].filter(Boolean);
  showActions(person.name, ROLE_TITLE[person.role], actions);
}

async function editGroupPeople(group) {
  await freshPeople();
  const chosen = await askLevels({ title: `Кто в группе «${group.name}»`, levels: [["", "нет"], ["in", "в группе"], ["lead", "ведёт"]],
    rows: members().map(person => {
      const member = group.people.find(entry => entry.person === person.id);
      return [person.id, person.name, member ? member.lead ? "lead" : "in" : ""];
    }) });
  return chosen ? api("group_people", { id: group.id, people: Object.entries(chosen).map(([person, level]) => ({ person,
    lead: level === "lead" })) }) : false;
}

async function saveGroup(group) {
  const values = await ask({ title: group ? "Группа" : "Новая группа", fields: [{ name: "title", title: "Имя", required: true,
    value: group?.name },
    { name: "icon", title: "Значок", value: group?.icon, hint: "Один знак, например 🎨" }, { name: "about", title: "Зачем она",
      type: "area", rows: 2, value: group?.description || "" }] });
  return values ? api("group_save", { ...(group ? { id: group.id } : {}), ...values }) : false;
}

async function makeInvite() {
  const values = await ask({ title: "Кого зовём", button: "Дальше", fields: [{ name: "title", title: "Имя или кто это", required: true },
    { name: "role", title: "Кем", options: hasRight("people") ? [["guest", "Гость"], ["member", "Участник"], ["tester", "Тестировщик"]]
      : [["guest", "Гость"]] },
    { name: "email", title: "Почта", hint: "Для гостя, если владелец пускает только с почтой своих партнёров" },
    { name: "days", title: "Сколько дней живёт ссылка", type: "number", value: 7 }] });
  const projects = values && values.role === "guest" ? await askProjects("Какие проекты увидит гость") : [];
  if (!values || !projects) {
    return false;
  }
  const { link, state: answer } = await api("invite_make", { title: values.title, role: values.role, days: Number(values.days), projects,
    email: values.email });
  if (answer === "asked") {
    toast("Просьба ушла владельцу. Ответ придёт во «Входящие»");
  } else {
    showSecret("Ссылка приглашения", "Работает один раз. Отправь её только этому человеку.", link);
  }
  return true;
}

async function saveField(field) {
  const values = await ask({ title: field ? "Поле" : "Новое поле", fields: [{ name: "title", title: "Название", required: true,
    value: field?.title },
    { name: "type", title: "Вид", options: FIELD_TYPE, value: field?.type || "text" }, { name: "options",
      title: "Варианты для «Выбор из списка», через запятую", value: field?.options.join(", ") },
    { name: "editor", title: "Кто заполняет", options: [["self", "Сам человек"], ["owner", "Владелец"]], value: field?.editor },
    { name: "audience", title: "Кто видит", options: [["studio", "Вся студия"], ["owner", "Владелец"]], value: field?.audience }] });
  return values ? api("field_save", { ...(field ? { id: field.id } : {}), ...values, options: values.options.split(",").map(text =>
    text.trim()).filter(Boolean) }) : false;
}

async function saveProvider(provider) {
  const values = await ask({ title: provider ? provider.title : "Вход компании", button: "Проверить и сохранить", fields: [
    ...(provider ? [] : [{ name: "id", title: "Короткое имя латиницей", required: true, value: "google" }]), { name: "title",
    title: "Что написать на кнопке", required: true, value: provider?.title || "Войти через Google" },
    { name: "issuer", title: "Адрес системы (issuer)", required: true, value: provider?.issuer || "https://accounts.google.com" },
      { name: "client_id", title: "Номер программы (client id)", required: true, value: provider?.client_id },
    { name: "domains", title: "Почтовые домены компании, через запятую", value: provider?.domains.join(", ") }, { name: "enabled",
      title: "Включён", type: "flag", value: provider ? provider.enabled : true }] });
  if (!values) {
    return false;
  }
  const saved = await secure("company_provider_save", { id: provider?.id, ...values, domains: values.domains.split(",").map(text =>
    text.trim()).filter(Boolean) });
  toast(saved.has_secret ? "Вход компании сохранён" : "Сохранено. Осталось положить секрет: команда рядом с названием");
  return true;
}

async function saveJournal(filter) {
  const rows = [];
  let before = 0;
  for (let page = 0; page < 20; page++) {
    const answer = await api("journal_page", { ...journalFilter({ ...filter, before }), limit: 500 });
    rows.push(...answer.rows);
    if (!answer.more) {
      break;
    }
    before = answer.rows.at(-1).id;
  }
  const head = ["Когда", "Кто", "Агент", "Откуда", "Операция", "О чём", "Чем кончилось"];
  const lines = rows.map(row => [new Date(row.created).toISOString(), nameOf(row.person), row.agent, row.via, row.operation, row.target,
    row.outcome]);
  saveFile(`журнал ${isoDate(new Date())}.csv`, `\uFEFF${[head, ...lines].map(csvLine).join("\r\n")}`, "text/csv");
  toast(`В файле ${plural(rows.length, "строка", "строки", "строк")}`);
}

export const PEOPLE_ACTIONS = {
  "group-new": thenChanged(() => saveGroup()),
  "group-edit": thenChanged(async ({ id }) => saveGroup(find((await api("groups")).groups, id))),
  "group-people": thenChanged(async ({ id }) => editGroupPeople(find((await api("groups")).groups, id))),
  async "group-remove"({ id }, { extra }) {
    if (await askSure(`Удалить группу «${extra.team.name}»?`,
      "Доступ, который давала группа, исчезнет. Проекты останутся. Вернуть её можно из «Удалённых».", "Удалить")) {
      await api("group_remove", { id });
      location.hash = "#/people?view=groups";
    }
  },
  async "card-edit"({ id }) {
    const { people, fields } = await api("directory", { person: id });
    const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
    window_.innerHTML = cardForm(people[0], fields, true).text;
    window_.addEventListener("close", () => window_.remove());
    window_.querySelector("form").addEventListener("submit", event => {
      event.preventDefault();
      attempt(() => window.trackerForm(event.target));
    });
    document.body.append(window_);
    window_.showModal();
  },
  ...CARE_ACTIONS,
  "person-open": ({ id }, { extra }) => openPerson(find(extra.people, id), extra.roles),
  "invite-new": thenChanged(makeInvite),
  "invite-decide": thenChanged(({ id, agree }) => api("invite_decide", { id, agree: !!agree })),
  "invite-close": thenChanged(({ id }) => api("invite_close", { id })),
  "invite-link": async ({ id }) => showSecret("Ссылка приглашения", "Работает один раз. Прежняя ссылка больше не работает.",
    (await api("invite_link", { id })).link),
  "guest-projects": thenChanged(async ({ id }, { extra }) => {
    const person = find(extra.people, id);
    const projects = await askProjects(`Проекты: ${person.name}`, person.projects);
    return projects ? api("guest_projects", { person: id, projects }) : false;
  }),
  "role-edit": thenChanged(async ({ id }, { extra }) => {
    const role = find(extra.roles, id);
    const values = await ask({ title: role ? "Роль" : "Новая роль", fields: [{ name: "title", title: "Название", required: true,
      value: role?.title },
      { name: "rights", title: "Что можно", type: "checks", options: Object.entries(extra.rights), value: role?.rights }] });
    return values ? secure("role_save", { ...(role ? { id } : {}), ...values }) : false;
  }),
  "role-remove": thenChanged(async ({ id }, { extra }) => await askSure(`Удалить роль «${find(extra.roles, id).title}»?`,
    "Люди с ней сразу потеряют её права.", "Удалить")
    ? api("role_remove", { id }) : false),
  "emergency-codes": thenChanged(async () => {
    const { codes } = await secure("emergency_codes");
    showSecret("Аварийные коды", "Сохрани их не на этом компьютере. Каждый впустит тебя один раз на час, прежние больше не работают."
      + " Вход: «Аварийный вход владельца» под кодом Мурки.", codes.join("  "));
  }),
  "company-edit": thenChanged(({ id }, { extra }) => saveProvider(find(extra.providers, id))),
  "company-remove": thenChanged(async ({ id }, { extra }) => await askSure(`Убрать «${find(extra.providers, id).title}»?`,
    "Привязки людей к нему исчезнут, сами люди останутся.", "Убрать")
    ? api("company_provider_remove", { id }) : false),
  "scim-key": thenChanged(async () => {
    const values = await ask({ title: "Ключ для системы компании", button: "Создать", fields: [{ name: "title", title: "Какая система",
      required: true, value: "Okta" }] });
    if (!values) {
      return false;
    }
    showSecret("Ключ SCIM", "Впиши его в систему компании. Второй раз он не покажется.", (await secure("scim_key_make", values)).key);
    return true;
  }),
  "scim-close": thenChanged(async ({ id }) => await askSure("Отозвать ключ?", "Система компании перестанет присылать людей.", "Отозвать")
    ? api("scim_key_close", { id }) : false),
  "field-edit": thenChanged(({ id }, { extra }) => saveField(find(extra.fields, id))),
  "field-remove": thenChanged(async ({ id, title }) => await askSure(`Удалить поле «${title}»?`, "Всё, что в нём написали, исчезнет.",
    "Удалить") ? api("field_remove", { id }) : false),
  "agent-close": thenChanged(async ({ id, title }) => await askSure(`Отозвать ключ «${title}»?`,
    "Агенты на том ПК сразу перестанут работать с трекером.", "Отозвать")
    ? api("agent_key_close", { id }) : false),
  "journal-csv": (_, { route }) => saveJournal(route.filter),
};

export const PEOPLE_FORMS = {
  "studio-rules"(form) {
    const data = new FormData(form);
    const list = name => data.get(name).split(/[\s,;]+/).filter(Boolean);
    const isOn = name => form.elements[name].checked;
    const numbers = ["session_days", "session_days_phone", "idle_minutes", "trust_days", "delete_days"];
    return saveRules({ ...Object.fromEntries(numbers.map(name => [name, Number(data.get(name))])),
      second_required: data.get("second_required"), mail_signup: isOn("mail_signup"),
      networks: list("networks"), company_only: isOn("company_only"), passwords: isOn("passwords"), owner_sees_all: isOn("owner_sees_all"),
      guest_inviters: data.get("guest_inviters"), group_makers: data.get("group_makers"), domains: list("domains").map(domain =>
        domain.toLowerCase()),
      guest_domains: list("guest_domains").map(domain => domain.toLowerCase()) }, form);
  },
  "member-rights": form => saveRules({ member_rights: new FormData(form).getAll("right") }, form),
  journal(form) {
    const chosen = [...new FormData(form)].filter(([, value]) => value);
    location.hash = `#/admin?${new URLSearchParams([["part", "journal"], ...chosen])}`;
  },
};
