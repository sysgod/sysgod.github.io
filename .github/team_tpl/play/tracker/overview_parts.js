// The overview of a project (block W): what stands on top, the description as a page, milestones, goals and portfolios, what happened, what I hear; the
// look, the lead, the end of a project; which blocks there are and in what order; looking through all projects.
import { changed, partsOf } from "tracker/hooks";
import { ago, html, icon, isoDate, markdown, raw, shortDate, toast } from "tracker/base";
import { api, canEdit, isClosed, personName, projectTitle, state } from "tracker/api";
import { ask, option } from "tracker/dialogs";
import { showActions } from "tracker/access_kit";
import { avatar, empty, fieldLabel, HEALTH_LABEL } from "tracker/views";
import { startPage } from "tracker/pages_page";
import { splitLines } from "tracker/lines";

const line = (content, buttons = "") => html`<div class="linkline"><span class="grow">${content}</span>${buttons}</div>`;

// ---------------------------------------------------------------- star

export const isStarred = (kind, thing) => (state.start.stars || []).some(star => star.kind === kind && String(star.thing) === String(thing));
export const starButton = (kind, thing) => state.start.has_work ? html`<button type="button" class="ghost ${isStarred(kind, thing) ? "on" : ""}" data-act="star" data-kind="${kind}" data-thing="${thing}" aria-pressed="${isStarred(kind, thing)}">${isStarred(kind, thing) ? "★ В избранном" : "☆ В избранное"}</button>` : "";
const STAR_HASH = { project: thing => `#/project/${encodeURIComponent(thing)}`, portfolio: thing => `#/portfolio?id=${thing}`, page: thing => `#/page/${thing}`, goal: thing => `#/goals?goal=${thing}`, tag: thing => `#/tag/${encodeURIComponent(thing)}`, chart: thing => `#/sheet?id=${thing}`,
  view: thing => `#/view/${thing}`, place: thing => `#/${thing}` };
const STAR_ICON = { project: "overview", portfolio: "portfolio", page: "report", goal: "goals", tag: "flag", chart: "charts", view: "search", place: "link" };
export const starMenu = () => (state.start.stars || []).map(star => ({ order: 0, hash: STAR_HASH[star.kind](star.thing), icon: STAR_ICON[star.kind], title: star.title }));

// ---------------------------------------------------------------- blocks

export function resourcesPart({ project, home }) {
  if (!home) {
    return "";
  }
  const { resources, count, finished, outcome } = home;
  return html`${finished ? html`<section class="panelbox wk-finished"><h3>Проект закончен ${shortDate(isoDate(new Date(finished)))}</h3><div class="text">${markdown(outcome)}</div></section>` : ""}
    <section class="panelbox"><h3>Главное под рукой</h3>${resources.map(link => line(html`<a href="${link.url}" ${link.url.startsWith("#") ? "" : raw('target="_blank" rel="noopener noreferrer"')}>${link.title}</a>`, canEdit() ? html`<button type="button" class="ghost small"
      data-act="resource-edit" data-id="${link.id}">Изменить</button>` : ""))}${resources.length ? "" : html`<p class="muted">Дизайн-документ, таблица, макет: то, что ищут чаще всего.</p>`}
      <div class="actions notpaper">${canEdit() ? html`<button type="button" class="ghost" data-act="resource-edit">${icon("plus", 16)} Ссылка</button>` : ""}${starButton("project", project.key)}<a class="ghost" href="#/news?project=${encodeURIComponent(project.key)}">Новости проекта</a>
        <a class="ghost" href="#/pages?project=${encodeURIComponent(project.key)}">Страницы</a><button type="button" class="ghost" data-act="project-hear">Что я слышу</button>${canEdit() ? html`<button type="button" class="ghost" data-act="project-more">Ещё о проекте</button>` : ""}</div>
      <p class="muted">Записей ${count.total}, открыто ${count.open}${count.is_near ? html`. <b class="late">Скоро предел: ${count.limit}. Раздели проект или убери старое</b>` : ` из ${count.limit} возможных`}</p></section>`;
}

export const briefPart = ({ home, brief_page: page }) => !home ? "" : html`<section class="panelbox"><h3>Описание страницей</h3>${page ? html`<div class="text wk-brief">${markdown(page.page.body)}</div><p class="muted">${personName(page.page.updated_by.split("@")[0])}, ${ago(page.page.updated)}</p>` : html`<p class="muted">Подробно: зачем, для кого, как выглядит. С таблицами и картинками.</p>`}
  <div class="actions notpaper">${canEdit() ? html`<button type="button" class="ghost" data-act="brief-write" data-id="${home.brief?.id || ""}">${home.brief ? "Изменить описание" : "Написать описание"}</button>` : ""}${page ? html`<a class="ghost" href="#/page/${page.page.id}">Открыть отдельно</a>` : ""}
    ${canEdit() ? html`<button type="button" class="ghost" data-act="text-to-items">Текст превратить в записи</button>` : ""}</div></section>`;

export const milestonesPart = ({ home }) => !home ? "" : html`<section class="panelbox"><h3>Вехи</h3>${home.milestones.length ? home.milestones.map(item => line(html`<a href="#/item/${item.code}">${isClosed(item.status) ? "◆" : "◇"} ${item.title}</a>`,
  html`<span class="${item.due_date && item.due_date < isoDate(new Date()) && !isClosed(item.status) ? "late" : "muted"}">${item.due_date ? shortDate(item.due_date) : "без срока"}</span>`)) : html`<p class="muted">Веха это день, к которому всё готово.</p>`}
  ${canEdit() ? html`<button type="button" class="ghost small notpaper" data-act="milestone-new">+ Веха</button>` : ""}</section>`;

export const placesPart = ({ home }) => !home || !(home.goals.length || home.portfolios.length) ? "" : html`<section class="panelbox"><h3>Ради чего</h3>${home.goals.map(goal => line(html`<a href="#/goals?goal=${goal.id}">${goal.title}</a>`, html`<span class="muted">${HEALTH_LABEL[goal.health] || ""}</span>`))}
  ${home.portfolios.map(portfolio => line(html`<a href="#/portfolio?id=${portfolio.id}">Портфель «${portfolio.title}»</a>`))}</section>`;

const eventWords = event => event.field === "created" ? "завёл(а)" : event.field === "comment" ? html`написал(а): ${event.new_value}` : event.field === "file" ? html`${event.new_value ? `приложил(а) ${event.new_value}` : `убрал(а) ${event.old_value}`}`
  : html`${fieldLabel(event.field)}: ${event.new_value || "пусто"}`;

export const activityPart = ({ activity, project }) => !activity ? "" : html`<section class="panelbox notpaper"><h3>Что происходит</h3><div id="wk-activity">${activityLines(activity)}</div>${activity.more ? html`<button type="button" class="ghost small" data-act="activity-more" data-key="${project.key}"
  data-before="${activity.more}">Раньше</button>` : ""}</section>`;

export function activityLines({ events, news = [], letters = [] }) {
  const lines = [...events.map(event => ({ time: event.created, text: html`${event.entity === "item" ? html`<a href="#/item/${event.entity_key}">${event.entity_key} ${event.title}</a> ` : "Проект: "}${eventWords(event)}`, author: event.author })),
    ...news.map(entry => ({ time: entry.created, text: html`<a href="#/news/${entry.id}">Новость: ${entry.title || HEALTH_LABEL[entry.health]}</a>`, author: entry.author })), ...letters.map(entry => ({ time: entry.created, text: html`<a href="#/message?id=${entry.id}">Письмо: ${entry.title}</a>`, author: entry.author }))];
  return html`${lines.sort((first, second) => second.time - first.time).map(entry => html`<p class="wk-event">${avatar(entry.author.split("@")[0].split("/")[0])}<span><b>${personName(entry.author.split("@")[0])}</b> ${entry.text} <span class="muted">${ago(entry.time)}</span></span></p>`)}`;
}

// The set of blocks of the project: its order and what is put away. Unknown blocks stand where they always stood.
export const BLOCK_NAMES = { 5: "Главное под рукой", 10: "Числа", 12: "Описание страницей", 20: "Что с игрой", 30: "О проекте", 32: "Вехи", 34: "Ради чего", 40: "Как дела", 45: "Бюджет", 50: "Формы и файлы", 60: "Версии", 70: "Ближайшие сроки", 75: "Рабочие дни", 80: "Новые записи", 88: "Что происходит", 90: "Разделы" };

export function overviewBlocks(data) {
  const kept = data.settings?.overview || [];
  const parts = partsOf("overview").map((part, index) => ({ ...part, index, name: String(part.order) }));
  const place = name => { const index = kept.findIndex(entry => entry.name === name); return index < 0 ? kept.length : index; };
  return parts.filter(part => !kept.find(entry => entry.name === part.name)?.off).sort((first, second) => place(first.name) - place(second.name) || first.index - second.index).map(part => part.view(data));
}

async function chooseBlocks(key, settings) {
  const known = [...new Set(partsOf("overview").map(part => String(part.order)))].filter(name => BLOCK_NAMES[name]);
  const kept = settings?.overview || [];
  const place = name => { const index = kept.findIndex(entry => entry.name === name); return index < 0 ? kept.length : index; };
  const order = [...known].sort((first, second) => place(first) - place(second) || Number(first) - Number(second));
  const values = await ask({ title: "Блоки обзора", text: "Числа задают порядок. Так обзор увидят все.", fields: [{ name: "shown", title: "Показать", type: "checks", value: order.filter(name => !kept.find(entry => entry.name === name)?.off), options: order.map(name => [name, BLOCK_NAMES[name]]) },
    { name: "order", title: "Порядок", type: "area", rows: 8, value: order.map(name => BLOCK_NAMES[name]).join("\n"), hint: "Переставь строки" }] });
  if (!values) {
    return false;
  }
  const named = values.order.split("\n").map(title => known.find(name => BLOCK_NAMES[name] === title.trim())).filter(Boolean);
  await api("project_settings_set", { key, values: { overview: [...new Set([...named, ...order])].map(name => ({ name, off: !values.shown.includes(name) })) } });
  return true;
}

// ---------------------------------------------------------------- all projects

export const loadBrowse = async ({ filter }) => {
  const [answer, { groups }] = await Promise.all([api("project_browse", { status: filter.status || "active", ...(filter.text ? { text: filter.text } : {}), ...(filter.owner ? { owner: filter.owner } : {}), ...(filter.health ? { health: filter.health } : {}),
    ...(filter.group ? { group: filter.group } : {}), ...(filter.mine ? { mine: true } : {}), ...(filter.sort ? { sort: filter.sort } : {}), ...(filter.finished ? { finished: true } : {}) }), api("groups").catch(() => ({ groups: [] }))]);
  return { ...answer, groups };
};

export function browseLine(filter, { total, groups }) {
  const pick = (name, title, choices) => html`<select data-browse="${name}" aria-label="${title}">${choices.map(([value, words]) => option(value, words, filter[name] || ""))}</select>`;
  return html`<form class="filters flat wk-browse" data-form="browse"><input type="search" name="text" value="${filter.text || ""}" placeholder="Найти проект" aria-label="Найти проект">
    ${pick("mine", "Чьи", [["", "Все"], ["1", "Где я"]])}${pick("owner", "Ведущий", [["", "Любой ведущий"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name])])}
    ${groups.length ? pick("group", "Группа", [["", "Любая группа"], ...groups.map(group => [String(group.id), group.name])]) : ""}${pick("health", "Состояние", [["", "Любое состояние"], ...Object.entries(HEALTH_LABEL), ["none", "без новостей"]])}
    ${pick("status", "Архив", [["", "Идут"], ["archived", "В архиве"], ["all", "Все"]])}${pick("sort", "Порядок", [["", "Свежие сверху"], ["title", "По названию"], ["due", "По сроку"], ["owner", "По ведущему"]])}<span class="muted total">${total}</span></form>`;
}

export const nothingFound = () => empty("Таких проектов нет", "Убери часть условий.");

// ---------------------------------------------------------------- presses

const keyOf = shown => shown.route.project;

export const OVERVIEW_ACTIONS = {
  async star({ kind, thing }) {
    await api("star_set", { kind, thing, on: !isStarred(kind, thing) });
    toast(isStarred(kind, thing) ? "Убрано из избранного" : "В избранном: стоит сверху в меню");
    changed();
  },
  async "resource-edit"({ id }, shown) {
    const link = shown.extra.home.resources.find(entry => entry.id === Number(id));
    const values = await ask({ title: link ? "Ссылка" : "Новая ссылка", button: "Сохранить", fields: [{ name: "title", title: "Название", value: link?.title || "", required: true }, { name: "url", title: "Адрес", value: link?.url || "https://", required: true, hint: "https://… или место трекера: #/item/B-12, #/page/3" },
      ...(link ? [{ name: "remove", title: "Убрать совсем", type: "flag" }] : [])] });
    if (values) {
      await (values.remove ? api("project_resource_remove", { key: keyOf(shown), id: link.id }) : api("project_resource_save", { key: keyOf(shown), title: values.title, url: values.url, ...(link ? { id: link.id } : {}) }));
      changed();
    }
  },
  async "brief-write"({ id }, shown) {
    const page = id ? await api("page", { id: Number(id) }) : await api("page", { id: (await api("page_add", { kind: "brief", project: keyOf(shown), title: "Описание проекта", body: shown.extra.project.description || "" })).id });
    startPage(page.page);
    location.hash = `#/page/${page.page.id}`;
  },
  async "text-to-items"(_, shown) {
    const chosen = String(document.getSelection()).trim();
    const values = await ask({ title: "Текст станет записями", button: "Создать", text: "По записи на строке. Выдели текст на странице, и он окажется здесь.", fields: [{ name: "text", title: "Строки", type: "area", rows: 7, required: true, value: chosen || shown.extra.project.description || "" },
      { name: "type", title: "Тип", value: "task", options: Object.entries(state.start.vocabulary.types) }] });
    if (values) {
      const titles = splitLines(values.text);
      for (const title of titles) {
        await api("add", { type: values.type, title, project: keyOf(shown) });
      }
      toast(`Создано записей: ${titles.length}`);
      changed();
    }
  },
  async "milestone-new"(_, shown) {
    const values = await ask({ title: "Веха", button: "Создать", fields: [{ name: "title", title: "Что будет готово", required: true }, { name: "due_date", title: "Когда", type: "date", required: true }] });
    if (values) {
      await api("add", { type: "task", subtype: "milestone", project: keyOf(shown), ...values });
      changed();
    }
  },
  async "activity-more"({ key, before }) {
    const more = await api("project_activity", { key, before: Number(before) });
    document.getElementById("wk-activity").insertAdjacentHTML("beforeend", activityLines(more).text);
    const button = document.querySelector("[data-act=activity-more]");
    if (more.more) {
      button.dataset.before = more.more;
    } else {
      button.remove();
    }
  },
  async "project-hear"(_, shown) {
    const { hears } = shown.extra.home;
    const values = await ask({ title: `Что я слышу: ${projectTitle(keyOf(shown))}`, fields: [{ name: "added", title: "Новые записи проекта", type: "flag", value: hears.added }, { name: "news", title: "Новости «Как дела»", type: "flag", value: hears.news }, { name: "letters", title: "Письма проекта", type: "flag", value: hears.letters },
      { name: "mine", title: "Мои записи здесь", type: "flag", value: hears.mine }, ...(hears.is_own ? [{ name: "reset", title: "Как у всех моих проектов", type: "flag" }] : [])] });
    if (values) {
      await api("project_hear", { key: keyOf(shown), ...(values.reset ? { reset: true } : { added: values.added, news: values.news, letters: values.letters, mine: values.mine }) });
      toast("Сохранено");
      changed();
    }
  },
  "project-more"(_, shown) {
    const key = keyOf(shown);
    const { home, project, settings } = shown.extra;
    showActions(project.title, "", [
      ["Значок, цвет, картинка", () => askLook(key, project, settings)],
      ["Передать другому ведущему", async () => {
        const values = await ask({ title: "Передать проект", button: "Передать", text: "Новый ведущий получит весть. Прежний останется в проекте.", fields: [{ name: "person", title: "Кому", options: state.start.people.filter(person => person.active && person.id !== project.owner && person.role !== "guest").map(person => [person.id, person.name]) }, { name: "text", title: "Слова к передаче", type: "area" }] });
        return values ? api("project_hand", { key, person: values.person, ...(values.text ? { text: values.text } : {}) }) : false;
      }],
      home.finished ? ["Проект снова в работе", () => api("project_finish", { key, back: true })] : ["Закончить проект", async () => {
        const values = await ask({ title: "Закончить проект", button: "Закончить", fields: [{ name: "outcome", title: "Чем кончилось", options: [["done", "сделали"], ["part", "сделали частью"], ["stopped", "остановили"]] }, { name: "day", title: "День", type: "date", value: isoDate(new Date()) },
          { name: "words", title: "Слова на память", type: "area", hint: "Что вышло, что поняли, кому спасибо" }] });
        return values ? api("project_finish", { key, outcome: values.outcome, words: values.words, day: values.day }) : false;
      }],
      ["Копия проекта: выбрать, что взять", () => copyProject(project)],
      ["Блоки обзора", () => chooseBlocks(key, settings)],
      [project.status === "archived" ? "Вернуть из архива" : "Убрать в архив", async () => {
        await api("project_set", { key, status: project.status === "archived" ? "active" : "archived" });
        toast(project.status === "archived" ? "Проект снова идёт" : "Проект в архиве: записи ушли из «Моих», вернуть можно в «Проектах»");
      }],
    ]);
  },
};

const PICTURE_SIDE = 96;
async function smallPicture(file) {
  const picture = await createImageBitmap(file);
  const canvas = Object.assign(document.createElement("canvas"), { width: PICTURE_SIDE, height: PICTURE_SIDE });
  const side = Math.min(picture.width, picture.height);
  canvas.getContext("2d").drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, PICTURE_SIDE, PICTURE_SIDE);
  return canvas.toDataURL("image/webp", 0.85).startsWith("data:image/webp") ? canvas.toDataURL("image/webp", 0.85) : canvas.toDataURL("image/png");
}

async function askLook(key, project, settings) {
  const values = await ask({ title: "Как выглядит проект", fields: [{ name: "sign", title: "Значок", value: settings?.sign || "", hint: "Один значок, например 🚂. Стоит в меню вместо цвета" }, { name: "color", title: "Цвет", type: "color", value: /^#[0-9a-f]{6}$/i.test(project.color) ? project.color : "#8894a8" },
    { name: "picture", title: "Своя картинка", options: [["", settings?.picture ? "оставить" : "без неё"], ["pick", "выбрать…"], ...(settings?.picture ? [["drop", "убрать"]] : [])] }] });
  if (!values) {
    return false;
  }
  let picture;
  if (values.picture === "pick") {
    const file = await new Promise(resolve => {
      const picker = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", className: "picktable" });
      picker.addEventListener("change", () => { picker.remove(); resolve(picker.files[0]); });
      picker.addEventListener("cancel", () => { picker.remove(); resolve(null); });
      document.body.append(picker);
      picker.click();
    });
    picture = file ? await smallPicture(file) : undefined;
  } else if (values.picture === "drop") {
    picture = null;
  }
  await api("project_set", { key, color: values.color });
  await api("project_settings_set", { key, values: { sign: values.sign || null, ...(picture === undefined ? {} : { picture }) } });
  return true;
}

const COPY_PARTS = [["setup", "разделы, поля, правила, формы, графики"], ["items", "открытые задачи с подзадачами"], ["people", "исполнителей"]];
async function copyProject(project) {
  const values = await ask({ title: `Копия проекта «${project.title}»`, button: "Скопировать", fields: [{ name: "key", title: "Короткое имя латиницей", required: true, hint: "Например RailEmpire2" }, { name: "title", title: "Название", value: `${project.title} (копия)` },
    { name: "with", title: "Взять с собой", type: "checks", value: COPY_PARTS.map(([name]) => name), options: COPY_PARTS }, { name: "start", title: "Когда начинаем", type: "date", hint: "Сроки задач сдвинутся от этого дня. Пусто = без сроков" }] });
  if (!values) {
    return false;
  }
  await api("project_add", { copy_of: project.key, key: values.key, title: values.title, parts: values.with, ...(values.start ? { start: values.start } : {}) });
  location.hash = `#/project/${encodeURIComponent(values.key)}/overview`;
  return true;
}

export const OVERVIEW_FORMS = {
  browse: (form, { route }) => browseGo(route, { text: form.elements.text.value.trim() }),
};

export function browseGo({ filter }, changes) {
  location.hash = `#/projects?${new URLSearchParams(Object.entries({ ...filter, ...changes }).filter(([, value]) => value))}`;
}

export const overviewData = async key => {
  if (!state.start.has_work) {
    return {};
  }
  const [home, activity] = await Promise.all([api("project_home", { key }).catch(() => null), api("project_activity", { key }).catch(() => null)]);
  return { home, activity, brief_page: home?.brief ? await api("page", { id: home.brief.id }).catch(() => null) : null };
};

