// «Обзор» of a project, the list of projects, their files, versions and sections.
import { asked, changed, partsOf } from "tracker/hooks";
import { addLines } from "tracker/list_tools";
import { overviewBlocks } from "tracker/overview_parts";
import { ago, fullTime, html, icon, markdown, raw, saveFile, shortDate, toast } from "tracker/base";
import { zip } from "tracker/slides";
import { api, canEdit, personName, readFile, state, vocabulary } from "tracker/api";
import { empty } from "tracker/views";
import { ask } from "tracker/dialogs";
import { line } from "tracker/card";
import { gameLine } from "tracker/games";

export const VERSION_LABEL = { known: "упомянута", in_work: "в работе", released: "вышла", cancelled: "отменена" };

export function overviewView(data) {
  return html`<div class="overview">
    ${overviewBlocks(data)}
    </div>`;
}

export function aboutProject(data) {
  const { project } = data;
  return html`<section class="panelbox"><h3>О проекте</h3>
      ${project.description ? html`<div class="text">${markdown(project.description)}</div>` : html`<p class="muted">Описания пока нет.</p>`}
      <p class="muted">Версия сейчас: <b>${data.current_version}</b>${project.owner ? html` · ведёт ${personName(project.owner)}` : ""}${project.start_date || project.due_date ? html` · ${project.start_date ? shortDate(project.start_date) : "…"} – ${project.due_date ? shortDate(project.due_date) : "…"}` : ""}
      ${project.folders.length ? html` · ${project.folders.join(", ")}` : ""}</p>${partsOf("aboutProject").map(part => part.view(data))}
      ${canEdit() ? html`<button type="button" class="ghost" data-act="project-edit">Изменить проект</button>
      <button type="button" class="ghost danger" data-act="project-trash">Удалить проект</button>` : ""}</section>`;
}

export function projectLinks({ project }) {
  return html`<section class="panelbox notpaper"><h3>Формы и файлы</h3><div class="actions">${partsOf("projectLinks").map(part => part.view(project))}</div></section>`;
}

export function projectVersions({ project, versions }) {
  return html`<section class="panelbox"><h3>Версии</h3><table class="table"><thead><tr><th>Версия</th><th>Состояние</th><th>Исправлено</th><th>Найдено багов</th>
      <th>Осталось</th></tr></thead><tbody>${versions.map(version => html`<tr><td><a href="#/project/${encodeURIComponent(project.key)}/list?version=${encodeURIComponent(version.name)}&status=all">
      ${version.name}</a></td><td>${canEdit() ? html`<select data-version="${version.name}" aria-label="Состояние версии ${version.name}">
      ${vocabulary().version_statuses.map(status => html`<option value="${status}" ${status === version.status ? raw("selected") : ""}>${VERSION_LABEL[status]}</option>`)}
      </select>` : VERSION_LABEL[version.status]}</td><td>${version.fixed}</td><td>${version.found}</td><td>${version.left_open}</td></tr>`)}</tbody></table>
      ${canEdit() ? html`<form data-form="version" class="inline"><input name="name" required placeholder="1.0.8 или 2026-12-31" aria-label="Новая версия">
      <button class="ghost">Добавить версию</button></form>` : ""}</section>`;
}

export function projectSections({ sections }) {
  return html`<section class="panelbox notpaper"><h3>Разделы</h3>${sections.map(section => html`<form data-form="section" data-id="${section.id}" class="inline">
      <input name="title" value="${section.title}" required aria-label="Название раздела"><button class="ghost">Сохранить</button>
      <button type="button" class="ghost" data-act="section-remove" data-id="${section.id}">Удалить</button></form>`)}
      ${canEdit() ? html`<form data-form="section" class="inline"><input name="title" required placeholder="Новый раздел" aria-label="Новый раздел">
      <button class="ghost">Добавить раздел</button></form>` : ""}</section>`;
}

const FILE_KINDS = [["", "Все виды"], ["picture", "Картинки"], ["video", "Видео"], ["sound", "Звук"], ["pdf", "PDF"], ["other", "Другое"], ["link", "Ссылки"]];

export function filesView({ files, links = [] }, filter = {}) {
  const pick = (name, title, choices) => html`<select data-files="${name}" aria-label="${title}">${choices.map(([value, words]) => html`<option value="${value}" ${value === (filter[name] || "") ? raw("selected") : ""}>${words}</option>`)}</select>`;
  const head = state.start.has_work ? html`<div class="filters flat">${pick("kind", "Вид", FILE_KINDS)}${pick("author", "Кто приложил", [["", "Все люди"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name])])}
    <label class="flag">с <input type="date" data-files="since" value="${filter.since || ""}" aria-label="С какого дня"></label><input type="search" data-files="text" value="${filter.text || ""}" placeholder="Имя файла" aria-label="Имя файла">
    ${files.length ? html`<button type="button" class="ghost" data-act="files-save">Скачать все: ${files.length}</button>` : ""}</div>` : "";
  if (!files.length && !links.length) {
    return html`${head}${empty("Файлов нет", "Снимки и видео из карточек проекта собираются здесь.")}`;
  }
  return html`${head}${links.map(link => html`<div class="linkline">${icon("link", 16)} <a class="grow" href="${link.url}" target="_blank" rel="noopener noreferrer">${link.name}</a><a href="#/item/${link.item}">${link.item}</a><span class="muted">${ago(link.created)}</span></div>`)}
    <div class="gallery">${files.map(file => html`<a class="picture" href="#/item/${file.item}">${/^image\/(png|jpeg|webp|gif)$/.test(file.type) ? html`<img data-file="${file.id}" alt="">`
    : html`<span class="nopicture">${icon("clip", 34)}</span>`}<span class="picturetitle"><span class="code">${file.item}</span> ${file.name}</span>
    <span class="marks"><span class="mark">${Math.ceil(file.size / 1024)} КБ</span><span class="mark">${file.author}</span><span class="mark" title="${fullTime(file.created)}">${ago(file.created)}</span></span></a>`)}</div>`;
}

export function projectsPage(projects) {
  return html`<div class="projectgrid">${projects.map(project => html`<a class="panelbox projecttile" href="#/project/${encodeURIComponent(project.key)}/overview">
    <h3>${project.title}${project.status === "archived" ? " (архив)" : ""}</h3><p class="muted">баги ${project.open.bug || 0} · правки ${project.open.change || 0} · задачи ${project.open.task || 0}</p>
    ${gameLine(project.numbers || [])}
    ${project.open.blockers ? html`<p class="late">Блокеры: ${project.open.blockers}</p>` : ""}</a>`)}</div>`;
}

// The tools are a help, not the tracker itself: when their snapshots do not come, the rest of the page still opens.
export async function loadOverview(key) {
  const noFacts = canEdit() ? api("game", { key }).catch(error => ({ facts: [], problem: error.message })) : { facts: [] };
  const [project, { facts, problem }, more] = await Promise.all([api("project", { key }), noFacts, asked("overviewData", key)]);
  return { ...project, facts, facts_problem: problem, ...more };
}

export async function loadProjects() {
  const [{ projects }, { games }] = await Promise.all([api("projects", { status: "all" }),
    canEdit() ? api("games").catch(() => ({ games: [] })) : { games: [] }]);
  return projects.map(project => ({ ...project, numbers: games.filter(entry => entry.project === project.key) }));
}

export const askProject = (project = null) => ask({ title: project ? "Изменить проект" : "Новый проект", button: project ? "Сохранить" : "Создать", fields: [
  ...(project ? [] : [{ name: "key", title: "Имя папки или короткое имя", required: true, hint: "Например RailEmpire. Потом не меняется" }]),
  { name: "title", title: "Название", value: project?.title || "" },
  { name: "description", title: "О чём проект", type: "area", value: project?.description || "" },
  { name: "kind", title: "Что это", value: project?.kind || "game", options: [["game", "игра"], ["tool", "инструмент"], ["other", "другое"]] },
  ...(project && state.start.has_work ? [{ name: "owner", title: "Ведущий", value: project.owner || "", options: [["", "никто"], ...state.start.people.filter(person => person.active && person.role !== "guest").map(person => [person.id, person.name])] },
    { name: "start_date", title: "Начало", type: "date", value: project.start_date || "" }, { name: "due_date", title: "Срок", type: "date", value: project.due_date || "" }] : []),
  ...(project ? [{ name: "status", title: "Состояние", value: project.status, options: [["active", "идёт"], ["archived", "в архиве"], ["template", "это шаблон для новых проектов"]] }]
    : [{ name: "way", title: "С чего начать", options: [["", "с пустого или с другого проекта"], ["table", "из таблицы: загрузить CSV после создания"], ["gallery", "из готового шаблона: показать все шаблоны"], ["lines", "со списка дел: вставить строки"], ...partsOf("projectWays").filter(way => way.isOn?.() ?? true).map(way => [way.name, way.title])] },
    { name: "first_view", title: "Первый вид", options: [["list", "список"], ["board", "доска"], ["table", "таблица"], ["calendar", "календарь"], ["timeline", "сроки"], ["overview", "обзор"]] },
    { name: "copy_of", title: "Взять разделы, поля, правила и задачи из", options: [["", "ниоткуда"],
      ...[...state.start.projects].sort((first, second) => (second.status === "template") - (first.status === "template")).map(entry => [entry.key, `${entry.title}${entry.status === "template" ? " (шаблон)" : ""}`])] },
    { name: "start", title: "Когда начинаем", type: "date", hint: "Сроки задач из шаблона сдвинутся от этого дня" }, { name: "people", title: "Оставить исполнителей", type: "flag", value: true }]),
  { name: "custom_fields", title: "Свои поля", type: "area", rows: 2, value: (project?.custom_fields || []).map(entry =>
    `${entry.name}: ${entry.type}${entry.type === "formula" ? ` = ${entry.formula}` : ""}${entry.options.length ? ` (${entry.options.join(", ")})` : ""}`).join("\n"),
    hint: "По одному на строке: «Уровень: number», «Мир: select (лес, город)», «Сумма: formula = [Цена] * [Штук]». Типы: text, number, money, percent, select, multi, date, person, flag, link, formula" },
] });

export function parseCustomFields(text) {
  return text.split("\n").map(line => line.trim()).filter(Boolean).map(line => {
    const counted = line.match(/^(.+?)\s*:\s*formula\s*=\s*(.+)$/);
    if (counted) {
      return { name: counted[1], type: "formula", formula: counted[2] };
    }
    const match = line.match(/^(.+?)\s*:\s*(\w+)\s*(?:\((.*)\))?$/);
    if (!match) {
      throw new Error(`Не понял строку «${line}». Пример: Мир: select (лес, город)`);
    }
    return { name: match[1], type: match[2], options: match[3] ? match[3].split(",").map(entry => entry.trim()).filter(Boolean) : [] };
  });
}

async function saveProject(project) {
  const values = await askProject(project);
  if (!values) {
    return;
  }
  // Another block may offer its own way to begin (the assistant does): `projectWays: [{name, title, run(values)}]`.
  const offered = partsOf("projectWays").find(entry => entry.name === values.way);
  if (offered) {
    await offered.run(values);
    changed();
    return;
  }
  if (values.way === "gallery") {
    location.hash = "#/templates";
    return;
  }
  const { copy_of: copyOf, custom_fields: customText, start, people, way, first_view: firstView, ...fields } = values;
  const body = { ...fields, custom_fields: parseCustomFields(customText) };
  if (project) {
    const { start_date: startDate, due_date: dueDate, ...rest } = body;
    await api("project_set", { key: project.key, ...rest });
    if (startDate !== undefined && (startDate !== (project.start_date || "") || dueDate !== (project.due_date || ""))) {
      await api("project_dates", { key: project.key, start_date: startDate, due_date: dueDate });
    }
  } else {
    const answer = await api("project_add", { ...body, ...(copyOf ? { copy_of: copyOf, people, ...(start ? { start } : {}) } : {}) });
    const { key } = answer.project;
    if (firstView && firstView !== "list" && state.start.has_work && !answer.existed) {
      await api("project_settings_set", { key, values: { first_view: firstView } });
    }
    location.hash = way === "table" ? `#/import?project=${encodeURIComponent(key)}` : `#/project/${encodeURIComponent(key)}/${way === "lines" ? "list" : "overview"}`;
    if (way === "lines") {
      await addLines({ project: key, filter: {}, page: "items", view: "list" }, "", "");
    }
  }
  changed();
}

export const PROJECT_ACTIONS = {
  // One archive made here, in the browser: the service never packs hundreds of megabytes.
  async "files-save"(_, { extra, route }) {
    const parts = [];
    for (const [index, file] of extra.files.entries()) {
      toast(`Собираю ${index + 1} из ${extra.files.length}…`);
      parts.push([`${file.item} ${file.name}`.replace(/[\\/:*?"<>|]/g, "_"), new Uint8Array(await (await readFile(file.id)).arrayBuffer())]);
    }
    saveFile(`${route.filter.project} файлы.zip`, zip(parts), "application/zip");
  },
  async "setup-copy"(_, { route }) {
    const key = route.project;
    const others = state.start.projects.filter(project => project.key !== key).map(project => [project.key, project.title]);
    const values = await ask({ title: "Взять настройки", text: "Разделы, свои поля, правила и графики другого проекта добавятся сюда. Своё останется.", button: "Взять", fields: [{ name: "from", title: "Откуда", options: others }] });
    if (values) {
      const taken = await api("project_setup", { key, from: values.from });
      toast(`Добавлено: разделов ${taken.sections}, полей ${taken.fields}, правил ${taken.rules}, графиков ${taken.charts}`);
      changed();
    }
  },
  "project-new": () => saveProject(null),
  async "project-edit"(_, { extra }) {
    const { project } = extra;
    await saveProject(project);
  },
  async "project-restore"({ key }) {
    await api("project_restore", { key });
    changed();
  },
  async "project-trash"(_, { extra }) {
    const { project } = extra;
    const sure = await ask({ title: `Удалить проект «${project.title}»?`, text: "Проект и его записи уйдут в корзину, их можно вернуть. Папка игры на диске не меняется.",
      button: "Удалить в корзину", danger: true });
    if (sure) {
      await api("project_trash", { key: project.key });
      location.hash = "#/projects";
      changed();
    }
  },
  async "section-remove"({ id }, { route }) {
    await api("section_set", { key: route.project, id: Number(id), remove: true });
    changed();
  },
};

export const PROJECT_FORMS = {
  async version(form, { route }) {
    await api("version_set", { project: route.project, name: form.elements.name.value, status: "in_work" });
    changed();
  },
  async section(form, { route }) {
    await api("section_set", { key: route.project, title: form.elements.title.value, ...(form.dataset.id ? { id: Number(form.dataset.id) } : {}) });
    changed();
  },
};
