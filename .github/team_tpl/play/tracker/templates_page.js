// «Шаблоны»: samples of records and of projects, a look at a sample before it is used, roles, where it is used.
import { changed } from "tracker/hooks";
import { ago, html, icon, plural, toast } from "tracker/base";
import { api, canEdit, personName, projectTitle, state, vocabulary } from "tracker/api";
import { PRIORITY_LABEL } from "tracker/views";
import { ask, askSure, option } from "tracker/dialogs";
import { ruleTabs } from "tracker/rules";
import { sendThingFile } from "tracker/thing_talk";

const projects = () => state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]);
const people = none => [["", none], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name])];
const countOf = content => 1 + (content.subtasks || []).reduce((total, part) => total + countOf(part), 0);

// ---------------------------------------------------------------- the list

export async function loadTemplates({ filter }) {
  const [{ templates }, samples] = await Promise.all([api("templates", filter.project ? { project: filter.project } : {}), api("project_samples", { search: filter.text || "" })]);
  return { templates, ...samples, text: filter.text || "" };
}

function recordTemplate(template) {
  const { content, files } = template;
  const parts = countOf(content) - 1;
  return html`<div class="trashline"><b>${template.title}</b>${template.bundle ? html`<a class="ru-mark" href="#/bundle/${template.bundle}">из набора</a>` : ""}<span class="muted">${template.project ? projectTitle(template.project) : "общий"}${
    parts ? ` · ${plural(parts, "подзадача", "подзадачи", "подзадач")}` : ""}${files.length ? ` · ${plural(files.length, "файл", "файла", "файлов")}` : ""} · ${template.uses ? `создано ${template.uses}` : "ещё не использовали"}${
    template.note ? html`<br>${template.note}` : ""}</span>
    ${canEdit() ? html`<button type="button" class="primary" data-act="template-use" data-id="${template.id}">Создать запись</button>${template.bundle ? "" : html`<button type="button" class="ghost" data-act="template-edit" data-id="${template.id}">Изменить</button>
      <details class="ru-more"><summary>Ещё</summary><div class="actions"><button type="button" class="ghost" data-act="template-file" data-id="${template.id}">Файлы</button><button type="button" class="ghost" data-act="template-back" data-id="${template.id}">Превратить обратно в запись</button>
      <button type="button" class="ghost danger" data-act="template-remove" data-id="${template.id}">Удалить</button></div></details>`}` : ""}</div>`;
}

const sampleCard = ({ id, title, text, more }) => html`<a class="ru-card" href="#/sample/${encodeURIComponent(id)}"><b>${title}</b><span class="muted">${text}</span><span class="muted">${more}</span></a>`;

export function templatesView({ templates, own, ready, text }) {
  const groups = Map.groupBy(ready, sample => sample.group);
  return html`<div class="overview">${ruleTabs("templates")}<section class="panelbox"><h3>Шаблоны записей</h3><p class="muted">Готовая запись с подзадачами, связями, файлами и сроками от дня создания. Можно сделать и из карточки: «Сделать шаблоном».</p>
      ${templates.map(recordTemplate)}${templates.length ? "" : html`<p class="muted">Шаблонов пока нет.</p>`}${canEdit() ? html`<button type="button" class="primary" data-act="template-new">Новый шаблон записи</button>` : ""}</section>
    <section class="panelbox"><h3>Шаблоны проектов</h3><form class="inline ru-search" data-form="sample-search"><input type="search" name="text" value="${text}" placeholder="релиз, ролики, встреча" aria-label="Найти шаблон проекта"><button class="ghost">Найти</button></form>
      <h4>Свои</h4>${own.length ? html`<div class="ru-ready">${own.map(sample => sampleCard({ id: sample.key, title: sample.title, text: sample.description || "", more: `${plural(sample.items, "запись", "записи", "записей")} · ${
        sample.used ? `сделано проектов: ${sample.used}` : "ещё не использовали"}${sample.access === "closed" ? " · закрытый" : ""}` }))}</div>` : html`<p class="muted">Своих нет. Любой проект становится шаблоном: «Изменить проект» → состояние «шаблон».</p>`}
      ${[...groups].map(([title, list]) => html`<h4>${title}</h4><div class="ru-ready">${list.map(sample => sampleCard({ id: `ready:${sample.id}`, title: sample.title, text: sample.text, more: `${
        plural(sample.sections.reduce((total, section) => total + section.items.length, 0), "запись", "записи", "записей")} · роли: ${sample.roles.join(", ").toLowerCase()}` }))}</div>`)}
      ${own.length || ready.length ? "" : html`<p class="muted">Ничего не нашлось.</p>`}</section></div>`;
}

// ---------------------------------------------------------------- one sample of a project

export async function loadSample({ id }) {
  const usage = await api("sample_usage", { key: id });
  if (id.startsWith("ready:")) {
    const { ready } = await api("project_samples", {});
    return { id, usage, ready: ready.find(sample => `ready:${sample.id}` === id) };
  }
  return { id, usage, own: await api("project_sample", { key: id }) };
}

const usagePart = usage => html`<section class="panelbox"><h3>Где используют</h3>${usage.projects.map(project => html`<div class="linkline"><a href="#/project/${encodeURIComponent(project.key)}/overview">${project.title}</a><span class="muted">${
  personName(project.author)}, ${ago(project.created)}</span></div>`)}${usage.total > usage.projects.length ? html`<p class="muted">И ещё в проектах, которые тебе не видны: ${usage.total - usage.projects.length}.</p>` : ""}${
  usage.total ? "" : html`<p class="muted">Из этого шаблона проектов ещё не делали.</p>`}</section>`;

function readySample({ ready, id, usage }) {
  return html`<section class="panelbox"><div class="ru-head"><h2>${ready.title}</h2></div><p class="muted">${ready.text}</p><p>Роли: ${ready.roles.join(", ")}.${ready.fields.length ? ` Поля: ${ready.fields.join(", ")}.` : ""}</p>${ready.rules.length ? html`<p>Правила: ${ready.rules.join("; ")}.</p>` : ""}
    ${canEdit() ? html`<button type="button" class="primary" data-act="sample-use" data-id="${id}">Создать проект</button>` : ""}</section>
    ${ready.sections.map(section => html`<section class="panelbox"><h3>${section.title}</h3><ul class="ru-items">${section.items.map(item => html`<li>${item.title} <span class="muted">${item.role} · ${
      item.day ? `день ${item.day}` : "первый день"}${item.subtasks.length ? ` · ${item.subtasks.join(", ")}` : ""}</span></li>`)}</ul></section>`)}${usagePart(usage)}`;
}

function ownSample({ own, usage }) {
  const may = canEdit();
  const roleOf = item => (may && own.roles.length ? html`<select data-sample-role="${item.code}" aria-label="Кто делает: ${item.title}">${[option(0, "без роли", item.role || 0), ...own.roles.map(role => option(role.id, role.title, item.role || 0))]}</select>`
    : html`<span class="muted">${own.roles.find(role => role.id === item.role)?.title || ""}</span>`);
  const inSection = id => own.items.filter(item => (item.section || 0) === id && !item.parent);
  const list = items => html`<ul class="ru-items">${items.map(item => html`<li><span class="grow">${item.title} <span class="muted">${[item.start_date, item.due_date].filter(Boolean).join(" → ")}${item.assignee ? ` · ${personName(item.assignee)}` : ""}</span></span>${roleOf(item)}</li>
    ${own.items.filter(child => child.parent === item.code).map(child => html`<li class="child"><span class="grow">${child.title}</span>${roleOf(child)}</li>`)}`)}</ul>`;
  const named = [["Правила", own.rules], ["Формы", own.forms], ["Поля", own.fields]].filter(([, names]) => names.length);
  return html`<section class="panelbox"><div class="ru-head"><h2>${own.title}</h2></div>${own.description ? html`<p class="muted">${own.description}</p>` : ""}<p class="muted">${plural(own.items.length, "запись", "записи", "записей")}${own.work_days ? `, ${plural(own.work_days, "рабочий день", "рабочих дня", "рабочих дней")}` : ""}</p>
      ${named.map(([title, names]) => html`<p>${title}: ${names.join(", ")}.</p>`)}
      <div class="actions">${may ? html`<button type="button" class="primary" data-act="sample-use" data-id="${own.key}">Создать проект</button>` : ""}<a class="ghost" href="#/project/${encodeURIComponent(own.key)}/overview">Открыть сам шаблон</a></div></section>
    <section class="panelbox"><h3>Роли</h3><p class="muted">Вместо людей: при создании проекта трекер спросит, кто есть кто.</p>${own.roles.map(role => html`<div class="linkline"><span class="grow">${role.title}</span>${may ? html`<button type="button" class="ghost small" data-act="role-name"
      data-key="${own.key}" data-id="${role.id}" data-title="${role.title}">Переименовать</button><button type="button" class="ghost small" data-act="role-drop" data-key="${own.key}" data-id="${role.id}">Убрать</button>` : ""}</div>`)}
      ${may ? html`<button type="button" class="ghost" data-act="role-name" data-key="${own.key}">Добавить роль</button>` : ""}</section>
    ${[...own.sections, { id: 0, title: "Без раздела" }].filter(section => inSection(section.id).length).map(section => html`<section class="panelbox"><h3>${section.title}</h3>${list(inSection(section.id))}</section>`)}${usagePart(usage)}`;
}

export const sampleView = extra => html`<div class="overview">${ruleTabs("templates")}${extra.ready ? readySample(extra) : ownSample(extra)}</div>`;
export const sampleTitle = extra => (extra?.ready || extra?.own)?.title || "Шаблон проекта";

async function useSample(extra) {
  const { id, ready, own } = extra;
  const roles = ready ? ready.roles : own.roles.map(role => role.title);
  const isFromEnd = !!ready?.from_end;
  const values = await ask({ title: `Новый проект: ${(ready || own).title}`, button: "Создать проект", fields: [{ name: "title", title: "Название", required: true },
    { name: "way", title: "Дни считать", options: [["start", "от начала"], ["end", "от конца: известен последний день"]], value: isFromEnd ? "end" : "start" },
    { name: "day", title: "Первый или последний день", type: "date", value: isFromEnd ? "" : new Date().toISOString().slice(0, 10), required: isFromEnd }, { name: "work", title: "обходить выходные", type: "flag", value: true },
    ...(roles.length ? [{ type: "section", title: "Кто есть кто", isOpen: true }, ...roles.map((role, index) => ({ name: `role_${index}`, title: role, options: people("пока никто") }))] : []),
    ...(own ? [{ type: "section", title: "Что ещё взять" }, { name: "people", title: "исполнителей, у которых нет роли", type: "flag", value: true }, { name: "members", title: "участников и их доступ", type: "flag" }] : [])] });
  if (!values) {
    return;
  }
  const chosen = Object.fromEntries(roles.map((role, index) => [role, values[`role_${index}`]]).filter(([, person]) => person));
  const answer = await api("project_from_template", { template: id, title: values.title, ...(values.day ? { [values.way]: values.day } : {}), work: values.work, roles: chosen, ...(own ? { people: values.people, members: values.members } : {}) });
  toast(answer.problems?.length ? `Проект создан, но не всё: ${answer.problems.join("; ")}` : "Проект создан", { bad: !!answer.problems?.length });
  changed();
  location.hash = `#/project/${encodeURIComponent(answer.project.key)}/list`;
}

// ---------------------------------------------------------------- samples of records

const linesOf = text => text.split("\n").map(line => line.trim()).filter(Boolean);
const DAY_LINES = [["", "нет"], ["today", "в день создания"], ["today+1wd", "через 1 рабочий день"], ["today+2wd", "через 2 рабочих дня"], ["today+3wd", "через 3 рабочих дня"], ["today+5wd", "через неделю работы"], ["today+10wd", "через две недели работы"], ["today+7", "через 7 дней"], ["today+14", "через 14 дней"], ["today+30", "через 30 дней"]];
const dayChoices = value => (value && !DAY_LINES.some(([key]) => key === value) ? [...DAY_LINES, [value, value]] : DAY_LINES);
// A line «Набросок | today+1wd | alena» holds a subtask with its day and its person; what the lines do not show is kept.
const lineOf = part => [part.title, part.due_date || (part.assignee ? "-" : ""), part.assignee || ""].filter(Boolean).join(" | ");

function readSubtasks(text, old) {
  return linesOf(text).map(line => {
    const [title, day = "", person = ""] = line.split("|").map(entry => entry.trim());
    const kept = { ...(old.find(part => part.title === title) || {}) };
    delete kept.due_date;
    delete kept.assignee;
    return { ...kept, title, ...(day && day !== "-" ? { due_date: day } : {}), ...(person ? { assignee: person } : {}) };
  });
}

const IN_WINDOW = ["type", "title", "body", "priority", "assignee", "tags", "start_date", "due_date", "subtasks"];

async function editTemplate(template) {
  const content = template?.content || { type: "task" };
  const values = await ask({ title: template ? "Изменить шаблон" : "Новый шаблон записи", fields: [{ name: "title", title: "Название шаблона", required: true, value: template?.title }, { name: "project", title: "Где виден", options: [["", "во всей студии"], ...projects()], value: template?.project || "" },
    { name: "note", title: "Когда его брать", value: template?.note }, { type: "section", title: "Запись", isOpen: true }, { name: "type", title: "Тип", options: Object.entries(vocabulary().types), value: content.type || "task" }, { name: "name", title: "Заголовок записи", required: true, value: content.title },
    { name: "body", title: "Описание", type: "area", value: content.body }, { name: "priority", title: "Приоритет", options: vocabulary().priorities.map(name => [name, PRIORITY_LABEL[name]]), value: content.priority || "normal" },
    { name: "assignee", title: "Кому", options: people("никому"), value: content.assignee }, { name: "tags", title: "Метки", hint: "Через запятую", value: (content.tags || []).join(", ") },
    { name: "start_date", title: "Начало", options: dayChoices(content.start_date), value: content.start_date }, { name: "due_date", title: "Срок", options: dayChoices(content.due_date), value: content.due_date },
    { name: "subtasks", title: "Подзадачи", type: "area", rows: 5, hint: "По одной на строке. Можно со сроком и человеком: Набросок | today+1wd | alena", value: (content.subtasks || []).map(part => lineOf(typeof part === "string" ? { title: part } : part)).join("\n") }] });
  if (!values) {
    return;
  }
  const old = content.subtasks || [];
  const kept = Object.fromEntries(Object.entries(content).filter(([name]) => !IN_WINDOW.includes(name)));
  const filled = Object.fromEntries(["type", "body", "priority", "assignee", "start_date", "due_date"].map(name => [name, values[name]]).filter(([, value]) => value));
  const tags = values.tags.split(",").map(tag => tag.trim()).filter(Boolean);
  const subtasks = readSubtasks(values.subtasks, old.map(part => (typeof part === "string" ? { title: part } : part)));
  await api("template_save", { ...(template ? { id: template.id } : {}), title: values.title, project: values.project, note: values.note, content: { ...kept, ...filled, title: values.name, ...(tags.length ? { tags } : {}), ...(subtasks.length ? { subtasks } : {}) } });
  toast("Шаблон сохранён");
  changed();
}

export async function useTemplate(template, project = "") {
  const home = template.project || template.content.project || "";
  const values = await ask({ title: `По шаблону «${template.title}»`, text: template.note || "", button: "Создать", fields: [{ name: "title", title: "Заголовок", required: true, value: template.content.title || template.title },
    ...(template.project ? [] : [{ name: "project", title: "Проект", options: projects(), value: project || home }]), { name: "assignee", title: "Кому", options: people("как в шаблоне") }, { name: "due_date", title: "Срок", type: "date", hint: "Пусто = как в шаблоне" }] });
  if (!values) {
    return;
  }
  const { project: chosen, ...rest } = values;
  const fields = Object.fromEntries(Object.entries(rest).filter(([, value]) => value));
  const { item, total } = await api("template_make", { id: template.id, ...(chosen ? { project: chosen } : {}), fields });
  changed();
  toast(total > 1 ? `${item.code} создана, с подзадачами: ${total - 1}` : `${item.code} создана`, { action: "Открыть", onAction: () => {
    location.hash = `#/item/${item.code}`;
  } });
}

const findTemplate = async id => (await api("templates", {})).templates.find(template => template.id === Number(id));

async function templateFiles(id) {
  const template = await findTemplate(id);
  const picker = Object.assign(document.createElement("input"), { type: "file", multiple: true });
  const values = await ask({ title: `Файлы шаблона «${template.title}»`, text: "Лягут в каждую запись, сделанную по шаблону. Сними галочку, чтобы убрать файл.", button: "Дальше: добавить новые",
    fields: template.files.length ? [{ name: "files", title: "Сейчас", type: "checks", options: template.files.map(file => [file.id, file.name]), value: template.files.map(file => file.id) }] : [] });
  if (!values) {
    return;
  }
  for (const file of template.files.filter(entry => !values.files.includes(entry.id))) {
    await api("thing_file_remove", { id: file.id });
  }
  picker.addEventListener("change", async () => {
    for (const file of picker.files) {
      await sendThingFile({ kind: "template", thing: String(id) }, file).catch(error => toast(error.message, { bad: true }));
    }
    changed();
  });
  picker.click();
  changed();
}

export const TEMPLATE_ACTIONS = {
  "template-new": () => editTemplate(null),
  "template-edit": async ({ id }) => editTemplate(await findTemplate(id)),
  "template-use": async ({ id }) => useTemplate(await findTemplate(id)),
  "template-file": ({ id }) => templateFiles(id),
  async "template-back"({ id }) {
    const template = await findTemplate(id);
    const place = template.project || template.content.project;
    const values = await ask({ title: "Превратить обратно в запись?", text: "Появится запись со всем, что было в шаблоне, а сам шаблон уйдёт.", button: "Превратить", fields: place ? [] : [{ name: "project", title: "Проект", options: projects() }] });
    if (values) {
      const { item } = await api("template_make", { id: Number(id), remove: true, ...(values.project ? { project: values.project } : {}) });
      changed();
      location.hash = `#/item/${item.code}`;
    }
  },
  async "template-remove"({ id }) {
    if (await askSure("Удалить шаблон?", "Записи, сделанные по нему, останутся.", "Удалить")) {
      await api("template_remove", { id: Number(id) });
      changed();
    }
  },
  "sample-use": (_, { extra }) => useSample(extra),
  async "role-name"({ key, id, title = "" }) {
    const values = await ask({ title: id ? "Переименовать роль" : "Новая роль", fields: [{ name: "title", title: "Роль", required: true, value: title, hint: "Например: художник" }] });
    if (values) {
      await api("sample_role", { key, title: values.title, ...(id ? { id: Number(id) } : {}) });
      changed();
    }
  },
  async "role-drop"({ key, id }) {
    await api("sample_role", { key, id: Number(id), remove: true });
    changed();
  },
};

export const TEMPLATE_FORMS = {
  "sample-search"(form) {
    location.hash = `#/templates?text=${encodeURIComponent(form.elements.text.value.trim())}`;
  },
};

// Who does a record of the sample: a role in place of a person.
export function changeRole(target) {
  const code = target.dataset?.sampleRole;
  if (code) {
    api("sample_role_item", { code, role: Number(target.value) }).then(() => toast("Роль записана")).catch(error => toast(error.message, { bad: true }));
  }
  return !!code;
}

// «Создать» → «По шаблону»: the window of a new record offers the samples of the project and the common ones.
export function newByTemplate(values) {
  const known = (state.start.record_templates || []).filter(template => !values.project || !template.project || template.project === values.project);
  return known.length && !values.parent ? html`<label class="fieldline"><span>${icon("files", 14)} Взять шаблон</span><select data-new-template>${[option("", "без шаблона", ""), ...known.map(template => option(template.id, template.title, ""))]}</select></label>` : "";
}

export function watchNewWindow() {
  document.addEventListener("change", async ({ target }) => {
    if (target.dataset?.newTemplate === undefined || !target.value) {
      return;
    }
    const window_ = target.closest("dialog");
    const project = window_.querySelector("[name=project]")?.value || "";
    const id = target.value;
    window_.close();
    try {
      await useTemplate(await findTemplate(id), project);
    } catch (error) {
      toast(error.message, { bad: true });
    }
  });
}
