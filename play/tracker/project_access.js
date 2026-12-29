// Who may see a project and what they may do in it: the quick window «Кто видит» and the page #/members/<project>. Server:
// core/sharing.mjs.
import { changed, gathered } from "tracker/hooks";
import { html, icon, raw, toast } from "tracker/base";
import { api, canEdit, isGuest, personName, projectTitle, state } from "tracker/api";
import { avatar } from "tracker/views";
import { ask, askSure, option } from "tracker/dialogs";
import { LEVEL_TITLE, freshPeople, freshWorkers, headOf, lineOf, nameOf, thenChanged, workers } from "tracker/access_kit";
import { linksBox } from "tracker/access_links";

export const activePeople = () => state.start.people.filter(person => person.active);

const LEVELS = [["", "не видит"], ["view", "смотрит"], ["comment", "комментирует"], ["edit", "меняет записи"],
  ["manage", "ведёт вместе со мной"]];
const STUDIO_LEVELS = [["edit", "меняет записи"], ["comment", "комментирует"], ["view", "только смотрит"]];
const membersHash = key => `#/members/${encodeURIComponent(key)}`;

export function accessLine(project) {
  const isClosed = project.access === "closed";
  const { role, person } = state.start.me;
  const mayDecide = canEdit() && (role === "owner" || project.owner === person || project.people?.some(entry => entry.person === person
    && entry.level === "manage"));
  return html`<p class="accessline"><span>${icon(isClosed ? "lock" : "people", 16)} ${isClosed
    ? `Закрытый проект. Видят: ${project.people.map(entry => personName(entry.person)).join(", ")} и владелец студии.`
    : "Проект видит вся студия."}</span>${mayDecide
      ? html` <button type="button" class="ghost small" data-act="project-access">Кто видит</button>` : ""}${isGuest() ? ""
      : html` <a class="ghost small" href="${membersHash(project.key)}">Участники и ссылки</a>`}</p>`;
}

// ---------------------------------------------------------------- the quick window

function askAccess(project, shared) {
  return new Promise(resolve => {
    const window_ = Object.assign(document.createElement("dialog"), { className: "dialog" });
    const levelOf = person => shared.people.find(entry => entry.person === person)?.level || "";
    const isKept = person => person === project.owner || person === state.start.me.person;
    const people = workers().filter(person => person.role !== "owner" && !isKept(person.id));
    window_.innerHTML = html`<form method="dialog">${headOf(`Кто видит «${project.title}»`)}
      <label class="flag"><input type="radio" name="access" value="open" ${shared.access === "closed" ? ""
        : raw("checked")}> Вся студия</label>
      <label class="flag"><input type="radio" name="access" value="closed" ${shared.access === "closed" ? raw("checked")
        : ""}> Только выбранные люди</label>
      <label class="fieldline studiolevel"><span>Что может вся студия</span><select name="studio_level">${STUDIO_LEVELS.map(([level,
        title]) =>
        option(level, title, shared.studio_level))}</select></label>
      <div class="accesslist">${people.map(person => html`<label class="accessrow"><span>${avatar(person.id)} ${person.name}</span><select
        name="${person.id}">${LEVELS.map(([level, title]) =>
        option(level, title, levelOf(person.id)))}</select></label>`)}<p class="muted">${project.owner
          ? `Ведёт ${personName(project.owner)}. `
          : ""}${shared.groups.length ? `Ещё видят группы: ${shared.groups.map(group => group.name).join(", ")}. `
          : ""}Кому дали запись этого
          проекта или позвали в ней через @, тот видит только её.</p></div>
      <footer><button type="button" class="ghost" data-close>Отмена</button><button
        class="primary">Сохранить</button></footer></form>`.text;
    document.body.append(window_);
    const form = window_.querySelector("form");
    let result = null;
    const showList = () => {
      const isClosed = form.elements.access.value === "closed";
      window_.querySelector(".accesslist").hidden = !isClosed;
      window_.querySelector(".studiolevel").hidden = isClosed;
    };
    form.addEventListener("change", showList);
    showList();
    window_.querySelectorAll("[data-close]").forEach(close => close.addEventListener("click", () => window_.close()));
    form.addEventListener("submit", () => {
      const access = form.elements.access.value;
      const titleOf = person => shared.members.find(member => member.person === person)?.title || "";
      const chosen = [...shared.people.filter(entry => !people.some(person => person.id === entry.person)),
        ...people.map(person => ({ person: person.id, level: form.elements[person.id].value }))].filter(entry => entry.level);
      result = { access, studio_level: form.elements.studio_level.value,
        ...(access === "closed" ? { people: chosen.map(entry => ({ ...entry, title: titleOf(entry.person) })) } : {}) };
    });
    window_.addEventListener("close", () => {
      window_.remove();
      resolve(result);
    });
    window_.showModal();
  });
}

// ---------------------------------------------------------------- the page

export async function loadMembers({ id }) {
  const shared = await api("project_people", { key: id });
  const mayLink = canEdit();
  const [links, { teams }] = await Promise.all([mayLink ? api("project_links", { project: id }) : { links: [] }, api("teams")]);
  return { ...shared, links: links.links, teams };
}

const FROM_WORDS = { lead: () => "ведущий проекта", person: () => "позвали лично", group: entry => `группа «${entry.name}»`,
  studio: () => "вся студия", owner: () => "владелец студии" };
const fromLine = member => member.from.map((entry, index) => `${FROM_WORDS[entry.kind](entry)}${member.from.length > 1 && index === 0
  && entry.level !== member.from.at(-1).level ? " (больший)" : ""}`).join(", ");

function memberLine(member, shared) {
  const named = shared.people.findIndex(entry => entry.person === member.person);
  return html`<div class="linkline accessentry" data-member="${member.person}">${avatar(member.person)}<span
    class="grow"><b>${member.name}</b>${member.title
    ? html` <span class="mark">${member.title}</span>`
    : ""}<br><span class="muted">${LEVEL_TITLE[member.level]}: ${fromLine(member)}</span></span>
    ${shared.may_manage ? html`${named > 0 ? html`<button type="button" class="ghost small icon" data-act="member-up"
      data-person="${member.person}" title="Выше" aria-label="Поднять выше: ${member.name}">↑</button>` : ""}
      <button type="button" class="ghost small" data-act="member-edit" data-person="${member.person}">Изменить</button>` : ""}</div>`;
}

const POLICY_ROWS = [["invite", "Звать людей"], ["rules", "Менять правила"], ["forms", "Менять формы"], ["fields", "Менять свои поля"],
  ["views", "Менять разделы, графики и виды"], ["links", "Открывать проект по ссылке"], ["add", "Добавлять записи"]];
const ADD_WAYS = [["hand", "руками"], ["form", "формой"], ["move", "из другого проекта"]];
export const viewTitles = () => [["list", "Список"], ["board", "Доска"], ...Object.entries(gathered("tabs")).filter(([,
  tab]) => !tab.notForPolicy)
  .sort(([, first], [, second]) => first.order - second.order).map(([name, { title }]) => [name, title]), ["gallery", "Картинки"]];

function policyBox({ policy, may_manage: mayManage }) {
  const who = { edit: "кто меняет записи", manage: "только ведущие" };
  if (!mayManage) {
    return html`<section class="panelbox"><h3>Правила проекта</h3>${POLICY_ROWS.map(([name,
      title]) => html`<p><span class="muted">${title}:</span>
      ${who[policy[name]]}</p>`)}</section>`;
  }
  const tabs = policy.tabs?.length ? policy.tabs : viewTitles().map(([name]) => name);
  return html`<form class="panelbox" data-form="project-policy"><h3>Правила проекта</h3><div class="settinggrid">${POLICY_ROWS.map(([name,
    title]) => html`<label
    class="fieldline"><span>${title}</span><select name="${name}">${Object.entries(who).map(([level, words]) => option(level, words,
      policy[name]))}</select></label>`)}</div>
    <fieldset class="fieldline checks"><legend>Как записи попадают в проект. Ведущего это не касается</legend><div
      class="checkrow">${ADD_WAYS.map(([way, title]) => html`<label class="flag"><input
      type="checkbox" name="add_by" value="${way}" ${policy.add_by.includes(way) ? raw("checked")
        : ""}> ${title}</label>`)}</div></fieldset>
    <fieldset class="fieldline checks"><legend>Какие виды показывать</legend><div class="checkrow">${viewTitles().map(([name,
      title]) => html`<label class="flag"><input
      type="checkbox" name="tabs" value="${name}" ${tabs.includes(name) ? raw("checked") : ""}> ${title}</label>`)}</div></fieldset>
    <button class="primary">Сохранить правила</button></form>`;
}

export function membersView(shared, { id }) {
  const isClosed = shared.access === "closed";
  const mine = shared.people.some(entry => entry.person === state.start.me.person);
  return html`<div class="overview"><p><a href="#/project/${encodeURIComponent(id)}/overview">← ${projectTitle(id)}</a></p>
    <section class="panelbox"><h3>${icon(isClosed ? "lock" : "people", 16)} ${isClosed ? "Видят только эти люди" : "Видит вся студия"}</h3>
      ${shared.members.map(member => memberLine(member, shared))}
      <div class="inline">${shared.may_manage ? html`<button type="button" class="primary" data-act="member-add">${icon("plus",
        16)} Позвать человека</button>
        <button type="button" class="ghost" data-act="project-group">Дать группе</button>` : ""}
        ${mine ? html`<button type="button" class="ghost danger" data-act="project-leave">Уйти из проекта</button>` : ""}</div></section>
    ${shared.groups.length ? html`<section class="panelbox"><h3>Группы</h3>${shared.groups.map(group =>
      lineOf(html`<a href="#/team/${group.group}"><b>${group.name}</b></a>
      <span class="muted">${LEVEL_TITLE[group.level]}${group.owns ? ", это проект группы" : ", группа в гостях"}</span>`, shared.may_manage
        ? [["project-group", "Изменить",
      { id: group.group }], ["project-group-remove", "Убрать", { id: group.group }, "ghost danger"]] : []))}</section>` : ""}
    ${policyBox(shared)}${linksBox(shared)}</div>`;
}

const entriesOf = shared => shared.people.map(entry => ({ ...entry, title: shared.members.find(member => member.person
  === entry.person)?.title || "",
  place: shared.members.findIndex(member => member.person === entry.person) })).sort((first, second) => first.place - second.place)
  .map(({ person, level, title }) => ({ person, level, title }));
const shareWith = (shared, body) => api("project_share", { key: shared.project, ...body });

async function askMember(shared, person) {
  const kept = shared.people.find(entry => entry.person === person);
  const member = shared.members.find(entry => entry.person === person);
  const others = (await freshWorkers()).filter(entry => !shared.people.some(row => row.person === entry.id)).map(entry => [entry.id,
    entry.name]);
  const values = await ask({ title: person ? nameOf(person) : "Позвать в проект", button: person ? "Сохранить" : "Позвать", fields: [
    ...(person ? [] : [{ name: "person", title: "Кого", options: others }]),
    { name: "level", title: "Что может", value: kept?.level || (person ? "" : "edit"), options: [...(person
      ? [["", "как все, лично не звать"]] : []),
      ...LEVELS.slice(1)] },
    { name: "title", title: "Роль в проекте", value: member?.title, hint: "Словами, например «художник»" }] });
  if (!values) {
    return false;
  }
  const chosen = person || values.person;
  const entry = { person: chosen, level: values.level || (values.title ? member.level : ""), title: values.title };
  const people = entriesOf(shared);
  const place = people.findIndex(row => row.person === chosen);
  people.splice(place < 0 ? people.length : place, place < 0 ? 0 : 1, ...(entry.level ? [entry] : []));
  return shareWith(shared, { people });
}

async function askGroup(shared, id) {
  const kept = shared.groups.find(entry => entry.group === id);
  const free = shared.teams.filter(team => !shared.groups.some(entry => entry.group === team.id)).map(team => [team.id, team.name]);
  if (!kept && !free.length) {
    throw new Error("Все группы студии уже здесь, или групп ещё нет. Новую заводят в «Люди», «Группы»");
  }
  const values = await ask({ title: kept ? `Группа «${kept.name}»` : "Дать проект группе", fields: [...(kept ? [] : [{ name: "group",
    title: "Какой", options: free }]),
    { name: "level", title: "Что могут её люди", value: kept?.level || "edit", options: LEVELS.slice(1) },
    { name: "owns", title: "Это проект группы: её ведущий ведёт и его", type: "flag", value: !!kept?.owns }] });
  if (!values) {
    return false;
  }
  const groups = shared.groups.map(({ group, level, owns }) => ({ group, level, owns: !!owns })).filter(entry => entry.group !== id);
  return shareWith(shared, { groups: [...groups, { group: id || values.group, level: values.level, owns: values.owns }] });
}

export const ACCESS_ACTIONS = {
  async "project-access"(_, { extra }) {
    const { project } = extra;
    await freshPeople();
    const values = await askAccess(project, await api("project_people", { key: project.key }));
    if (values) {
      await api("project_share", { key: project.key, ...values });
      toast(values.access === "closed" ? "Проект закрыт: видят только выбранные" : "Проект видит вся студия");
      changed();
    }
  },
  "member-add": thenChanged((_, { extra }) => askMember(extra, "")),
  "member-edit": thenChanged(({ person }, { extra }) => askMember(extra, person)),
  "member-up": thenChanged(({ person }, { extra }) => {
    const people = entriesOf(extra);
    const place = people.findIndex(entry => entry.person === person);
    people.splice(place - 1, 2, people[place], people[place - 1]);
    return shareWith(extra, { people });
  }),
  "project-group": thenChanged(({ id }, { extra }) => askGroup(extra, id)),
  "project-group-remove": thenChanged(async ({ id }, { extra }) => await askSure("Убрать группу из проекта?",
    "Её люди потеряют доступ, который давала группа.",
    "Убрать") ? shareWith(extra, { groups: extra.groups.filter(entry => entry.group !== id).map(({ group, level, owns }) => ({ group,
      level, owns: !!owns })) }) : false),
  async "project-leave"(_, { extra }) {
    if (await askSure("Уйти из проекта?", extra.access === "closed" ? "Проект закрытый: вернуться можно, только если снова позовут."
      : "Проект останется виден, как всей студии.", "Уйти")) {
      await api("project_leave", { key: extra.project });
      toast("Ты больше не участник этого проекта");
      location.hash = "#/projects";
      changed();
    }
  },
};

export const ACCESS_FORMS = {
  async "project-policy"(form, { extra }) {
    const data = new FormData(form);
    const tabs = data.getAll("tabs");
    if (!tabs.length) {
      throw new Error("Оставь хотя бы один вид");
    }
    const policy = { ...Object.fromEntries(POLICY_ROWS.map(([name]) => [name, data.get(name)])), add_by: data.getAll("add_by"),
      tabs: tabs.length === viewTitles().length ? [] : tabs };
    await api("project_policy", { key: extra.project, policy });
    toast("Правила проекта сохранены");
    changed();
  },
};

// ---------------------------------------------------------------- closed portfolios and goals

async function shareThing({ kind, id }) {
  const number = Number(id);
  const [shared, { teams }] = await Promise.all([api("thing_people", { kind, id: number }), api("teams")]);
  const levels = [["", "не видит"], ["view", "смотрит"], ["edit", "меняет"], ["manage", "ведёт"]];
  const rows = [...(await freshWorkers()).map(person => [`person ${person.id}`, person.name, shared.people.find(entry => entry.person
    === person.id)?.level || ""]),
    ...teams.map(team => [`group ${team.id}`, `Группа «${team.name}»`, shared.groups.find(entry => entry.group === team.id)?.level || ""])];
  const chosen = await ask({ title: kind === "goal" ? "Кому открыта цель" : "Кому открыт портфель", fields: [{ name: "access",
    title: "Кто видит", value: shared.access || "open",
    options: [["open", "вся студия"], ["closed", "только те, кого назовёшь"]] }, ...rows.map(([name, title, level]) => ({ name, title,
      value: level, options: levels }))] });
  if (!chosen) {
    return false;
  }
  const { access, ...given } = chosen;
  const named = Object.entries(given).filter(([, level]) => level).map(([name, level]) => [...name.split(" "), level]);
  await api("thing_share", { kind, id: number, access, ...(access === "closed" ? { people: named.filter(([what]) => what
    === "person").map(([, person, level]) => ({ person, level })),
    groups: named.filter(([what]) => what === "group").map(([, group, level]) => ({ group, level })) } : {}) });
  toast(access === "closed" ? "Видят только названные" : "Видит вся студия");
  return true;
}

export const thingButton = (kind, thing) => canEdit()
  ? html`<button type="button" class="ghost small" data-act="thing-share" data-kind="${kind}"
  data-id="${thing.id}">${thing.access === "closed" ? icon("lock", 14) : ""} Кому видно</button>` : "";

export const THING_ACTIONS = { "thing-share": thenChanged(shareThing) };
