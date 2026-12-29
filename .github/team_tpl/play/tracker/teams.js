// Groups of people as teams: the list (#/people?view=groups), the page of one (#/team/<id>), its calendar, settings, joining. Server:
// core/teams.mjs.
import { changed } from "tracker/hooks";
import { addDays, ago, csvLine, durationText, html, icon, isoDate, plural, raw, saveFile, shortDate, toast } from "tracker/base";
import { api, personName, state } from "tracker/api";
import { avatar, empty } from "tracker/views";
import { ask, askSure, option, showOnce } from "tracker/dialogs";
import { LEVEL_TITLE, addressOf, askLevels, chip, find, lineOf, nameOf, pickTable, showActions, showText, thenChanged,
  freshWorkers } from "tracker/access_kit";
import { peopleTabs } from "tracker/access_requests";

const JOIN = { open: "вступает любой", ask: "вступают по просьбе", closed: "только зовут", hidden: "скрытая" };
const MAY = [["invite", "звать людей"], ["projects", "приносить в группу проекты"], ["values", "заполнять поля участников"]];
const FIELD_TYPES = [["text", "Текст"], ["number", "Число"], ["date", "Дата"], ["choice", "Выбор из списка"], ["flag", "Да или нет"]];
const teamHash = (id, part = "") => `#/team/${id}${part ? `?part=${part}` : ""}`;

// ---------------------------------------------------------------- the list

export async function loadTeams({ text = "", trashed = "" }) {
  const [list, groups] = await Promise.all([api("teams", { text, ...(trashed ? { trashed: true } : {}) }), api("groups")]);
  return { ...list, may_make: groups.may_make };
}

const joinButton = team => (team.is_mine || team.source !== "hand" ? "" : team.join_mode === "open"
  ? html`<button type="button" class="ghost small" data-act="team-join"
  data-id="${team.id}">Вступить</button>` : team.join_mode === "ask"
    ? html`<button type="button" class="ghost small" data-act="team-join" data-id="${team.id}"
  data-ask="1">Попроситься</button>` : "");

const teamCard = (team, divisions) => html`<section class="panelbox teamcard"><h3><a href="${teamHash(team.id)}">${team.icon}
  ${team.name}</a> ${team.official
  ? html`<span class="mark here">главная</span>` : ""}${team.is_mine ? html`<span class="mark">${team.is_lead ? "ты ведёшь"
  : "ты внутри"}</span>` : ""}</h3>
  ${team.description ? html`<p class="muted">${team.description}</p>` : ""}<p class="muted">${team.people === undefined ? ""
    : `${plural(team.people, "человек", "человека",
  "человек")}, ${plural(team.projects, "проект", "проекта", "проектов")}, `}${JOIN[team.join_mode]}${team.division
    ? `, отдел «${find(divisions, team.division)?.name || ""}»`
  : ""}</p>${joinButton(team)}</section>`;

export function teamsView({ teams, divisions, may_make: mayMake }, { text = "", trashed = "" }) {
  if (trashed) {
    return html`<div class="overview">${peopleTabs("groups")}<p><a href="#/people?view=groups">← Группы</a></p>${teams.length
      ? html`<section class="panelbox"><h3>Удалённые
      группы</h3><p class="muted">Они лежат здесь, пока их не вернут. Проекты удалённой группы остались на месте.</p>${teams.map(team =>
        lineOf(html`<b>${team.name}</b> <span
      class="muted">${ago(team.trashed)}</span>`, [["team-restore", "Вернуть", { id: team.id }]]))}</section>`
        : empty("Корзина групп пуста", "Удалённая группа ждёт здесь: её можно вернуть.")}</div>`;
  }
  return html`<div class="overview">${peopleTabs("groups")}<form class="inline" data-form="team-find"><input type="search" name="text"
    value="${text}" placeholder="Найти группу"
    aria-label="Найти группу"><button class="ghost">Найти</button>${mayMake
      ? html`<button type="button" class="primary" data-act="group-new">${icon("plus", 16)} Новая
    группа</button>` : ""}<a class="ghost" href="#/people?view=groups&trashed=1">Удалённые</a></form>
    ${teams.length ? html`<div class="teamgrid">${teams.map(team => teamCard(team, divisions))}</div>` : text ? empty("Такой группы нет",
      "Попробуй часть слова.")
    : empty("Групп ещё нет", "Группа это люди под одним именем: проект, доска или документ открывается ей целиком.")}</div>`;
}

// ---------------------------------------------------------------- the page of a team

export async function loadTeam({ id, filter }) {
  const page = await api("team", { id });
  if (page.is_hidden) {
    return page;
  }
  const { may_lead: mayLead, is_mine: isMine, members_may: may } = page.team;
  const from = filter.from || isoDate(new Date());
  return { ...page, part: filter.part || "", may_invite: page.team.source === "hand" && (mayLead || (isMine && may.includes("invite"))),
    may_fill: mayLead
    || (isMine && may.includes("values")), calendar: filter.part === "calendar" ? await api("team_calendar", { id, from, to: addDays(from,
    27) }) : null };
}

const valuesLine = (person, fields) => fields.filter(field => person.values[field.title]).map(field => `${field.title}: ${field.type
  === "date"
  ? shortDate(person.values[field.title]) : person.values[field.title]}`).join(", ");

const personLine = (person, page) => html`<div class="linkline accessentry">${avatar(person.person)}<span
  class="grow"><b>${person.name}</b>${person.is_lead ? html` <span
  class="mark">ведёт</span>` : ""}<br><span class="muted">${valuesLine(person, page.team.fields)}</span></span>${page.may_fill &&
    page.team.fields.length ? html`<button
  type="button" class="ghost small" data-act="team-values" data-person="${person.person}">Поля</button>` : ""}</div>`;

const projectLine = (project, page) => lineOf(html`<a href="#/project/${encodeURIComponent(project.key)}/overview">${project.access
  === "closed" ? icon("lock", 14)
  : ""} <b>${project.title}</b></a> <span class="muted">${project.owns ? "проект группы"
  : `группа в гостях: ${LEVEL_TITLE[project.level]}`}</span>`, page.team.may_lead
  ? [["team-project-off", "Убрать", { key: project.key }, "ghost danger"]] : []);

function mainPart(page) {
  const { team, people, projects, templates, letters, goals, portfolios } = page;
  return html`<section class="panelbox"><h3>Люди <span class="count">${people.length}</span></h3>${people.length
    ? people.map(person => personLine(person, page))
    : html`<p class="muted">Пока никого.</p>`}
    <div class="inline">${page.may_invite ? html`<button type="button" class="primary" data-act="team-add">${icon("plus",
      16)} Позвать</button><button type="button" class="ghost"
      data-act="team-links">Ссылка-приглашение</button>` : ""}${team.may_lead && team.source === "hand"
        ? html`<button type="button" class="ghost" data-act="group-people"
      data-id="${team.id}">Состав и ведущие</button>` : ""}</div></section>
    <section class="panelbox"><h3>Проекты <span class="count">${projects.length}</span></h3>${projects.length
      ? projects.map(project => projectLine(project, page))
    : html`<p class="muted">У группы пока нет проектов.</p>`}${team.may_lead || (team.is_mine && team.members_may.includes("projects"))
    ? html`<button type="button" class="ghost"
      data-act="team-project">${icon("plus", 16)} Принести проект</button>` : ""}</section>
    ${templates.length ? html`<section class="panelbox"><h3>Шаблоны группы</h3>${templates.map(project => projectLine(project,
      page))}</section>` : ""}
    <section class="panelbox"><h3>Письма группе</h3>${letters.length
      ? letters.map(letter => html`<a class="soon" href="#/message?id=${letter.id}"><b>${letter.title}</b> <span
      class="muted">${letter.author}, ${ago(letter.updated)}</span></a>`) : html`<p class="muted">Писем нет.</p>`}${team.is_mine ||
        team.may_lead ? html`<button type="button"
      class="ghost" data-act="team-letter">Написать группе</button>` : ""}</section>
    ${goals.length || portfolios.length ? html`<section class="panelbox"><h3>Цели и портфели группы</h3>${goals.map(goal =>
      html`<a class="soon" href="#/goals">Цель «${goal.title}»
      <span class="muted">${goal.period}</span></a>`)}${portfolios.map(entry =>
        html`<a class="soon" href="#/portfolio?id=${entry.id}">Портфель «${entry.title}»</a>`)}</section>` : ""}`;
}

function calendarPart({ calendar, team }) {
  const byDay = new Map();
  calendar.items.forEach(item => byDay.set(item.due_date, [...byDay.get(item.due_date) || [], item]));
  const move = days => `${teamHash(team.id, "calendar")}&from=${addDays(calendar.from, days)}`;
  return html`<div class="calendarhead"><a class="ghost" href="${move(-28)}" aria-label="Раньше">‹</a><h2>${shortDate(calendar.from)} –
    ${shortDate(calendar.to)}</h2><a class="ghost"
    href="${move(28)}" aria-label="Позже">›</a></div>
    <section class="panelbox"><h3>Сколько у кого работы</h3>${calendar.load.map(person =>
      html`<div class="linkline accessentry">${avatar(person.person)}<span
      class="grow"><b>${person.name}</b> <span class="muted">${plural(person.records, "запись", "записи", "записей")}${person.minutes
        ? `, ${durationText(person.minutes)}` : ""}${person
      .without_estimate ? `, без оценки: ${person.without_estimate}` : ""}</span>${calendar.away.filter(row => row.person
        === person.person).map(row => html`<br><span class="mark
      away">${row.note || "нет на месте"} ${shortDate(row.start_date)} – ${shortDate(row.end_date)}</span>`)}</span></div>`)}</section>
    <section class="panelbox"><h3>Сроки</h3>${byDay.size ? [...byDay].map(([day,
      items]) => html`<div class="teamday"><b>${shortDate(day)}</b><div>${items.map(item => html`<a
      href="#/item/${item.code}"><span class="code">${item.code}</span> ${item.title}</a> <span class="muted">${item.assignee
        ? personName(item.assignee)
      : "никому"}</span><br>`)}</div></div>`) : html`<p class="muted">Сроков на эти дни нет.</p>`}</section>`;
}

function settingsPart({ team }) {
  const mayStudio = (state.start.me.rights || []).includes("groups");
  return html`<form class="panelbox" data-form="team-settings"><h3>Как вступают и что могут участники</h3><label
    class="fieldline"><span>Вступить</span><select
    name="join_mode">${[["open", "может любой"], ["ask", "по просьбе, решает ведущий"], ["closed",
      "нельзя, только зовут; кто внутри, видят свои"], ["hidden", "нельзя, группа скрыта: видят только управляющие"]].map(([mode, title]) =>
    option(mode, title, team.join_mode))}</select></label><fieldset class="fieldline checks"><legend>Участники могут</legend><div
      class="checkrow">${MAY.map(([name, title]) => html`<label class="flag"><input
    type="checkbox" name="members_may" value="${name}" ${team.members_may.includes(name) ? raw("checked")
      : ""}> ${title}</label>`)}</div></fieldset>
    ${mayStudio ? html`<label class="flag"><input type="checkbox" name="official" ${team.official ? raw("checked")
      : ""}> Главная группа: стоит выше других</label><label
      class="fieldline"><span>Место среди главных</span><input type="number" name="place" min="0" value="${team.place}"></label>`
        : ""}<button class="primary">Сохранить</button></form>
    <section class="panelbox"><h3>Поля участников</h3><p class="muted">Что группа помнит о своих людях: смена, инструмент,
      договор.</p>${team.fields.map(field => lineOf(html`<b>${field.title}</b> <span
      class="muted">${Object.fromEntries(FIELD_TYPES)[field.type].toLowerCase()}${field.options.length ? `: ${field.options.join(", ")}`
        : ""}</span>`, [["team-field-remove", "Убрать",
    { title: field.title }, "ghost danger"]]))}<div class="inline"><button type="button" class="ghost" data-act="team-field">${icon("plus",
      16)} Новое поле</button>${team.fields.length
    ? html`<button type="button" class="ghost" data-act="team-csv">Залить таблицу CSV</button><button type="button" class="ghost"
    data-act="team-csv-save">Скачать
      таблицу</button>` : ""}</div></section>
    <section class="panelbox"><h3>Группа</h3><div class="inline"><button type="button" class="ghost" data-act="group-edit"
      data-id="${team.id}">Имя и описание</button><button type="button"
      class="ghost danger" data-act="group-remove" data-id="${team.id}">Удалить группу</button></div></section>`;
}

export function teamView(page) {
  const { team, part } = page;
  const head = html`<p><a href="#/people?view=groups">← Группы</a></p>${team.description ? html`<p>${team.description}</p>` : ""}`;
  if (page.is_hidden) {
    return html`<div class="overview">${head}${empty("Это закрытая группа",
      "Кто в ней и что у неё есть, видят только её люди. Позвать может ведущий.")}</div>`;
  }
  const tabs = [["", "Главное"], ["calendar", "Календарь и загрузка"], ...(team.may_lead ? [["settings", "Настройки"]] : [])];
  return html`<div class="overview">${head}<div class="filters flat">${tabs.map(([name, title]) => chip(teamHash(team.id, name), title,
    name === part))}${joinButton(team)}
    ${team.is_mine && team.source === "hand" ? html`<button type="button" class="ghost small" data-act="team-leave">Выйти из
      группы</button>` : ""}</div>
    ${team.source === "scim" ? html`<p class="muted">Состав приходит из системы компании.</p>` : ""}
    ${part === "calendar" ? calendarPart(page) : part === "settings" && team.may_lead ? settingsPart(page) : mainPart(page)}</div>`;
}

// ---------------------------------------------------------------- actions

async function changeProjects(page, key, change) {
  const { groups } = await api("project_people", { key });
  const others = groups.filter(entry => entry.group !== page.team.id).map(({ group, level, owns }) => ({ group, level, owns: !!owns }));
  return api("project_share", { key, groups: change ? [...others, { group: page.team.id, ...change }] : others });
}

async function showLinks({ team }) {
  const { links } = await api("team_links", { id: team.id });
  showActions("Приглашения в группу", links.length
    ? links.map(link => `${nameOf(link.author)}, до ${shortDate(isoDate(new Date(link.expires)))}, вошли: ${link.joined}`).join(". ")
    : "Живых ссылок нет.", [["Сделать новую ссылку", async () => {
    const values = await ask({ title: "Ссылка-приглашение", text: "По ней в группу входит любой человек студии.", button: "Сделать",
      fields: [{ name: "days", title: "Сколько дней живёт",
      type: "number", value: 7, hint: "От 1 до 30" }] });
    if (!values) {
      return false;
    }
    const { key } = await api("team_link_make", { id: team.id, days: Number(values.days) });
    showOnce("Ссылка-приглашение", "Скопируй её сейчас: второй раз она не покажется.", addressOf(`#/team-invite/${key}`));
    return false;
  }], ...links.map(link => [`Закрыть ссылку до ${shortDate(isoDate(new Date(link.expires)))}`, () => api("team_link_close", { id: team.id,
    link: link.id }), true])]);
}

function csvPreview({ ready, problems, unknown }) {
  return html`<p>Заполню у людей: ${ready.length}</p>${ready.map(row =>
    html`<p>${nameOf(row.person)}: <span class="muted">${Object.entries(row.values).map(([title, value]) =>
    `${title} = ${value || "пусто"}`).join(", ")}</span></p>`)}${problems.map(problem =>
      html`<p class="bad">${problem}</p>`)}${unknown.length
    ? html`<p class="bad">Таких полей нет: ${unknown.join(", ")}</p>` : ""}`;
}

export const TEAM_ACTIONS = {
  "team-join": thenChanged(async ({ id, ask: isAsked }) => {
    const values = isAsked ? await ask({ title: "Попроситься в группу", button: "Попросить", fields: [{ name: "text", title: "Зачем",
      type: "area", rows: 2 }] }) : {};
    if (!values) {
      return false;
    }
    const { state: answer } = await api("team_join", { id, ...values });
    toast(answer === "asked" ? "Просьба ушла ведущему группы" : "Ты в группе");
    return true;
  }),
  "team-leave": thenChanged(async (_, { extra }) => await askSure(`Выйти из «${extra.team.name}»?`,
    "Проекты, открытые через группу, закроются для тебя.", "Выйти")
    ? api("team_leave", { id: extra.team.id }) : false),
  "team-restore": thenChanged(({ id }) => api("team_restore", { id })),
  "team-add": thenChanged(async (_, { extra }) => {
    const free = (await freshWorkers()).filter(person => !extra.people.some(row => row.person === person.id)).map(person => [person.id,
      person.name]);
    const values = free.length ? await ask({ title: "Позвать в группу", button: "Позвать", fields: [{ name: "people", title: "Кого",
      type: "checks", options: free }] })
      : toast("Вся студия уже в этой группе");
    return values?.people.length ? api("team_add", { id: extra.team.id, people: values.people }) : false;
  }),
  "team-links": (_, { extra }) => showLinks(extra),
  "team-project": thenChanged(async (_, { extra }) => {
    const free = state.start.projects.filter(project => project.status !== "archived" && ![...extra.projects,
      ...extra.templates].some(row => row.key === project.key))
      .map(project => [project.key, project.title]);
    const values = await ask({ title: "Принести проект в группу", button: "Принести", fields: [{ name: "key", title: "Какой",
      options: free },
      { name: "level", title: "Что могут люди группы", options: Object.entries(LEVEL_TITLE), value: "edit" },
      { name: "owns", title: "Это проект группы. Без отметки группа в нём в гостях", type: "flag", value: true }] });
    return values ? changeProjects(extra, values.key, { level: values.level, owns: values.owns }) : false;
  }),
  "team-project-off": thenChanged(async ({ key }, { extra }) => await askSure("Убрать проект из группы?",
    "Сам проект останется, люди группы потеряют доступ, который давала группа.",
    "Убрать") ? changeProjects(extra, key, null) : false),
  "team-letter": thenChanged(async (_, { extra }) => {
    const values = await ask({ title: `Письмо группе «${extra.team.name}»`, button: "Отправить", fields: [{ name: "title", title: "О чём",
      required: true }, { name: "text",
      title: "Текст", type: "area", rows: 5, required: true }] });
    return values ? api("team_message", { id: extra.team.id, ...values }) : false;
  }),
  "team-field": thenChanged(async (_, { extra }) => {
    const values = await ask({ title: "Поле участников", fields: [{ name: "title", title: "Название", required: true }, { name: "type",
      title: "Вид", options: FIELD_TYPES },
      { name: "options", title: "Варианты для «Выбор из списка», через запятую" }] });
    return values ? api("team_set", { id: extra.team.id, fields: [...extra.team.fields, { ...values,
      options: values.options.split(",").map(text => text.trim()).filter(Boolean) }] }) : false;
  }),
  "team-field-remove": thenChanged(async ({ title }, { extra }) => await askSure(`Убрать поле «${title}»?`,
    "Его значения у людей перестанут показываться.", "Убрать")
    ? api("team_set", { id: extra.team.id, fields: extra.team.fields.filter(field => field.title !== title) }) : false),
  "team-values": thenChanged(async ({ person }, { extra }) => {
    const { values: kept } = extra.people.find(row => row.person === person);
    const values = await ask({ title: `Поля: ${nameOf(person)}`, fields: extra.team.fields.map((field, index) => ({ name: `field${index}`,
      title: field.title, value: kept[field.title],
      ...(field.type === "choice" ? { options: ["", ...field.options].map(name => [name, name || "не выбрано"]) } : field.type === "flag"
        ? { options: [["", "не сказано"], ["да", "да"], ["нет", "нет"]] } : { type: field.type === "date" ? "date" : "text" }) })) });
    return values ? api("team_values_set", { id: extra.team.id, person, values: Object.fromEntries(extra.team.fields.map((field,
      index) => [field.title, values[`field${index}`]])) }) : false;
  }),
  "team-csv": thenChanged(async (_, { extra }) => {
    const text = await pickTable();
    if (!text) {
      return false;
    }
    const seen = await api("team_csv", { id: extra.team.id, text, dry: true });
    if (!await showText({ title: "Что изменится", body: csvPreview(seen), button: seen.ready.length ? "Заполнить" : "" })) {
      return false;
    }
    await api("team_csv", { id: extra.team.id, text });
    toast(`Заполнено у людей: ${seen.ready.length}`);
    return true;
  }),
  "team-csv-save"(_, { extra }) {
    const titles = extra.team.fields.map(field => field.title);
    const lines = [["Кто", ...titles], ...extra.people.map(person => [person.person, ...titles.map(title => person.values[title] || "")])];
    saveFile(`${extra.team.name}.csv`, `\uFEFF${lines.map(csvLine).join("\r\n")}`, "text/csv");
  },
};

export const TEAM_FORMS = {
  "team-find"(form) {
    const text = form.elements.text.value.trim();
    location.hash = `#/people?view=groups${text ? `&text=${encodeURIComponent(text)}` : ""}`;
    changed();
  },
  async "team-settings"(form, { extra }) {
    const data = new FormData(form);
    const { official, place } = form.elements;
    await api("team_set", { id: extra.team.id, join_mode: data.get("join_mode"), members_may: data.getAll("members_may"), ...(official
      ? { official: official.checked,
      place: Number(place.value) } : {}) });
    toast("Группа настроена");
    changed();
  },
};

// The address of an invitation: whoever opens it enters the group and stands on its page.
export async function openTeamInvite({ id }) {
  const team = await api("team_link_open", { key: id || "" });
  toast(`Ты в группе «${team.name}»`);
  location.hash = teamHash(team.id);
  return team;
}

// ---------------------------------------------------------------- divisions

const DIVISION_RULES = { guest_inviters: ["Кто зовёт гостей", { "": "как во всей студии", owner: "только владелец", nobody: "никто" }],
  group_makers: ["Кто создаёт группы", { "": "как во всей студии", owner: "только владелец" }],
  new_access: ["Новые проекты", { "": "как во всей студии", closed: "рождаются закрытыми" }] };

export const loadDivisions = async () => {
  const [list, { teams }] = await Promise.all([api("divisions"), api("teams")]);
  return { ...list, teams };
};

export function divisionsView({ divisions, may_make: mayMake }) {
  return html`<div class="overview">${peopleTabs("divisions")}${mayMake
    ? html`<p><button type="button" class="primary" data-act="division-edit">${icon("plus", 16)} Новый
    отдел</button></p>` : ""}${divisions.length
      ? divisions.map(division => html`<section class="panelbox"><h3>${division.name}</h3>${division.description ? html`<p
    class="muted">${division.description}</p>` : ""}<p>Ведёт ${nameOf(division.lead)}. Люди: ${division.people.map(person =>
      person.name).join(", ") || "пока никого"}</p>
    ${division.groups.length ? html`<p>Группы: ${division.groups.map((group, index) => html`${index ? ", "
      : ""}<a href="${teamHash(group.id)}">${group.name}</a>`)}</p>` : ""}
    ${Object.entries(division.rules).filter(([, value]) => value).map(([name, value]) => html`<p class="muted">${DIVISION_RULES[name][0]}:
      ${DIVISION_RULES[name][1][value]
      || "как во всей студии"}</p>`)}
    ${division.may_change ? html`<div class="inline"><button type="button" class="ghost small" data-act="division-people"
      data-id="${division.id}">Люди</button><button type="button"
      class="ghost small" data-act="division-teams" data-id="${division.id}">Группы</button><button type="button" class="ghost small"
        data-act="division-edit"
      data-id="${division.id}">Изменить</button>${mayMake ? html`<button type="button" class="ghost small danger" data-act="division-remove"
      data-id="${division.id}">Удалить</button>` : ""}</div>` : ""}</section>`) : empty("Отделов ещё нет",
        "Отдел собирает людей и группы под одним ведущим и может быть строже студии.")}</div>`;
}

export const DIVISION_ACTIONS = {
  "division-edit": thenChanged(async ({ id }, { extra }) => {
    const division = find(extra.divisions, id);
    const people = (await freshWorkers()).map(person => [person.id, person.name]);
    const values = await ask({ title: division ? "Отдел" : "Новый отдел", fields: [{ name: "title", title: "Название", required: true,
      value: division?.name },
      { name: "about", title: "Зачем он", type: "area", rows: 2, value: division?.description }, ...(extra.may_make ? [{ name: "lead",
        title: "Ведёт", options: people,
        value: division?.lead || state.start.me.person }] : []),
      ...Object.entries(DIVISION_RULES).map(([name, [title, words]]) => ({ name, title, options: Object.entries(words),
        value: division?.rules[name] || "" }))] });
    if (!values) {
      return false;
    }
    const { title, about, lead, ...rules } = values;
    return api("division_save", { ...(division ? { id } : {}), title, about, ...(lead ? { lead } : {}), rules });
  }),
  "division-people": thenChanged(async ({ id }, { extra }) => {
    const division = find(extra.divisions, id);
    const chosen = await askLevels({ title: `Кто в отделе «${division.name}»`,
      text: "Человек бывает в одном отделе: из другого он перейдёт сюда.", levels: [["", "нет"], ["in", "в отделе"]],
      rows: (await freshWorkers()).map(person => {
        const other = extra.divisions.find(entry => entry.id !== id && entry.people.some(row => row.person === person.id));
        return [person.id, `${person.name}${other ? ` (сейчас «${other.name}»)` : ""}`, division.people.some(row => row.person
          === person.id) ? "in" : ""];
      }) });
    return chosen ? api("division_people", { id, people: Object.keys(chosen) }) : false;
  }),
  "division-teams": thenChanged(async ({ id }, { extra }) => {
    const division = find(extra.divisions, id);
    const values = await ask({ title: `Группы отдела «${division.name}»`, fields: [{ name: "groups", title: "Какие", type: "checks",
      options: extra.teams.map(team => [team.id,
      `${team.name}${team.division && team.division !== id ? ` (сейчас «${find(extra.divisions, team.division)?.name}»)` : ""}`]),
        value: division.groups.map(group => group.id) }] });
    return values ? api("division_people", { id, people: division.people.map(row => row.person), groups: values.groups }) : false;
  }),
  "division-remove": thenChanged(async ({ id }, { extra }) => await askSure(`Удалить отдел «${find(extra.divisions, id).name}»?`,
    "Люди и группы останутся, правила отдела перестанут действовать.",
    "Удалить") ? api("division_remove", { id }) : false),
};
