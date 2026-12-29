// The search (block W): over records, projects, people, letters, pages, files at once; plain words become conditions; conditions of any kind; what was
// asked lately; ready searches; a search kept in the menu; the found ones in groups, changed together, as a chart or as CSV. And the page of a tag.
import { changed } from "tracker/hooks";
import { html, icon, isoDate, saveFile, toast } from "tracker/base";
import { api, attempt, canEdit, isGuest, loadItems, personName, state } from "tracker/api";
import { ask, askSure, option } from "tracker/dialogs";
import { showActions } from "tracker/access_kit";
import { empty, row } from "tracker/views";
import { GROUPS, listView } from "tracker/list_view";
import { askWhere, readWhere } from "tracker/list_tools";
import { chosenColumns, tableCsv } from "tracker/table";
import { chartBody } from "tracker/charts";
import { prefOf } from "tracker/look";
import { starButton } from "tracker/overview_parts";
import { TINTS } from "tracker/kinds_look";

export const READY = {
  made: { title: "Завёл(а) я", filter: { author: "me" } }, given: { title: "Поручил(а) я", filter: { where: { all: [{ field: "author", is: "equal", value: "me" }, { field: "assignee", is: "none", value: ["me", "none"] }] } } },
  done: { title: "Недавно сделано", filter: { status: "closed", where: { all: [{ field: "closed", is: "above", value: "today-14" }] }, sort: "-closed" } }, mine: { title: "Закрыл(а) я", filter: { status: "all", closed_by: "me", sort: "-closed" } },
  stuck: { title: "Давно без движения", filter: { where: { all: [{ field: "updated", is: "below", value: "today-21" }] }, sort: "updated" } }, talk: { title: "Меня назвали", filter: () => ({ status: "all", where: { all: [{ field: "words", is: "contains", value: `@${state.start.me.person}` }] } }) },
};
const PLACE = { projects: entry => [`#/project/${encodeURIComponent(entry.key)}`, entry.title, "overview"], people: entry => [`#/person/${entry.id}`, entry.name, "people"], goals: entry => [`#/goals?goal=${entry.id}`, entry.title, "goals"],
  portfolios: entry => [`#/portfolio?id=${entry.id}`, entry.title, "portfolio"], letters: entry => [`#/message?id=${entry.id}`, entry.title, "comment"], tags: entry => [`#/tag/${encodeURIComponent(entry.tag)}`, `#${entry.tag} · ${entry.total}`, "tag"],
  templates: entry => ["#/templates", entry.title, "rules"], pages: entry => [`#/page/${entry.id}`, `${entry.icon || ""} ${entry.title}`.trim(), "book"], files: entry => [`#/item/${entry.item}`, `${entry.name} · ${entry.title}`, "clip"],
  words: entry => [`#/item/${entry.item}?words=${entry.id}`, `${personName(entry.author.split("@")[0])}: ${entry.text}`, "comment"] };

const wordsOf = filter => (filter.text || "").trim();
const filterOf = filter => ({ status: filter.status || "all", ...(wordsOf(filter) ? { text: wordsOf(filter) } : {}), ...(filter.where ? { where: JSON.parse(filter.where) } : {}), ...(filter.closed_by ? { closed_by: filter.closed_by } : {}),
  ...(filter.author ? { author: filter.author } : {}), ...(filter.sort ? { sort: filter.sort } : {}), ...(filter.project ? { project: filter.project } : {}), ...(filter.type ? { type: filter.type } : {}), ...(filter.assignee ? { assignee: filter.assignee } : {}) });
const isAsked = filter => !!(wordsOf(filter) || filter.where || filter.closed_by || filter.author || filter.type || filter.assignee || filter.project);

export async function loadSearch({ filter }) {
  if (!state.start.has_work || isGuest()) {
    return { items: (await api("search", { text: filter.text || " ", limit: 200 })).items, others: null };
  }
  if (!isAsked(filter)) {
    return { items: [], others: null, isStart: true, recent: await api("recent", {}) };
  }
  const word = wordsOf(filter);
  remember(word);
  const [found, others] = await Promise.all([loadItems(filterOf(filter)), word.length > 1 && !filter.where ? api("find", { text: word.replace(/["()]/g, " ").trim() || word }).catch(() => null) : null]);
  return { items: found.items, total: found.total, others };
}

function remember(word) {
  const kept = prefOf("recent_searches") || [];
  if (word && kept[0] !== word) {
    const list = [word, ...kept.filter(entry => entry !== word)].slice(0, 12);
    state.start.prefs.recent_searches = list;
    api("prefs_set", { values: { recent_searches: list } }).catch(() => {});
  }
}

const hashOf = filter => `#/search?${new URLSearchParams(Object.entries(filter).filter(([, value]) => value).map(([name, value]) => [name, typeof value === "object" ? JSON.stringify(value) : value]))}`;

export function searchView(extra, { filter }) {
  const { items, others, isStart, recent, total } = extra;
  const head = html`<form class="filters flat wk-search" data-form="search-page"><input type="search" name="text" value="${filter.text || ""}" aria-label="Что найти" placeholder="Слова, «точная фраза», or, -кроме, B-12. Или вопрос: что застряло у Вики" autocomplete="off">
    <button class="primary">Найти</button><button type="button" class="ghost" data-act="search-ask" title="Вопрос обычными словами станет условиями">Понять вопрос</button><button type="button" class="ghost ${filter.where ? "on" : ""}" data-act="search-where">Условия…</button></form>`;
  if (isStart) {
    const lately = prefOf("recent_searches") || [];
    return html`${head}<div class="overview"><section class="panelbox"><h3>Готовые поиски</h3><div class="inline">${Object.values(READY).map(({ title, filter: ready }) => html`<a class="chipbutton" href="${hashOf({ status: "", ...(typeof ready === "function" ? ready() : ready) })}">${title}</a>`)}</div></section>
      ${lately.length ? html`<section class="panelbox"><h3>Недавно искал(а)</h3><div class="inline">${lately.map(word => html`<a class="chipbutton" href="${hashOf({ text: word })}">${word}</a>`)}</div></section>` : ""}
      ${recent.items.length || recent.projects.length ? html`<section class="panelbox"><h3>Недавно открывал(а)</h3>${recent.projects.slice(0, 4).map(project => html`<p><a href="#/project/${encodeURIComponent(project.key)}">${project.title}</a></p>`)}${recent.items.map(item => row(item, { pick: false }))}</section>` : ""}</div>`;
  }
  const kinds = others ? Object.keys(PLACE).filter(kind => others[kind]?.length) : [];
  return html`${head}${state.start.has_work && !isGuest() ? html`<div class="filters flat">${html`<select data-search="group" aria-label="Группы">${Object.entries(GROUPS).map(([name, title]) => option(name, title, filter.group || "status"))}</select>`}
      <select data-search="status" aria-label="Статус">${[["", "Открытые и закрытые"], ["open", "Открытые"], ["closed", "Закрытые"]].map(([name, title]) => option(name, title, filter.status || ""))}</select>
      <select data-search="sort" aria-label="Порядок">${[["", "Свежие сверху"], ["due", "По сроку"], ["priority", "По приоритету"], ["-closed", "Недавно закрытые"], ["title", "По названию"]].map(([name, title]) => option(name, title, filter.sort || ""))}</select>
      <button type="button" class="ghost" data-act="search-keep">Сохранить поиск</button><button type="button" class="ghost" data-act="search-chart">Графиком</button><button type="button" class="ghost" data-act="search-csv">CSV</button><span class="muted total">${total}</span></div>` : ""}
    ${kinds.map(kind => html`<section class="group"><h3>${others.titles[kind]}</h3>${others[kind].map(entry => {
      const [hash, title, look] = PLACE[kind](entry);
      return html`<a class="wk-found" data-line="${kind}:${entry.id || entry.key || entry.tag || title}" href="${hash}">${icon(look, 16)}<span>${title}</span></a>`;
    })}</section>`)}
    ${items.length ? listView(items, { group: filter.group || "status", sections: [], project: "", filter }) : kinds.length ? "" : empty("Ничего не нашлось", "Попробуй одно слово или часть слова.")}`;
}

const goSearch = (filter, changes) => { location.hash = hashOf({ ...filter, ...changes }); };

export async function drawChart(filter) {
  const values = await ask({ title: "График по найденному", button: "Показать", fields: [{ name: "group", title: "Группы", options: [["status", "по статусу"], ["assignee", "по людям"], ["project", "по проектам"], ["priority", "по приоритету"], ["type", "по типу"], ["tag", "по меткам"]] },
    { name: "kind", title: "Вид", options: [["bar", "полосы"], ["column", "столбцы"], ["donut", "кольцо"]] }] });
  if (!values) {
    return;
  }
  const query = { group: values.group, measure: "count", filter: filterOf(filter) };
  const chart = await api("chart", { kind: values.kind, ...query });
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
  window_.innerHTML = html`<form method="dialog"><header><h2>График по найденному</h2><button class="icon ghost" aria-label="Закрыть">${icon("close")}</button></header><div class="chart wk-chart">${chartBody({ kind: values.kind, ...query, ...chart, query }, {})}</div>
    <footer>${canEdit() ? html`<button type="button" class="primary" data-keep>Сохранить в «Графики»</button>` : ""}</footer></form>`.text;
  window_.addEventListener("close", () => window_.remove());
  window_.querySelector("[data-keep]")?.addEventListener("click", () => attempt(async () => {
    window_.close();
    const named = await ask({ title: "Сохранить график", fields: [{ name: "title", title: "Название", value: filter.text ? `Поиск: ${filter.text}` : "Найденное", required: true }, { name: "project", title: "Проект", options: [["", "студия"], ...state.start.projects.map(project => [project.key, project.title])] }] });
    if (named) {
      await api("chart_save", { title: named.title, ...(named.project ? { project: named.project } : {}), kind: values.kind, query });
      toast("График сохранён");
    }
  }));
  document.body.append(window_);
  window_.showModal();
}

export const SEARCH_ACTIONS = {
  async "search-ask"(_, { route }) {
    const text = document.querySelector("form.wk-search [name=text]").value.trim();
    if (!text) {
      toast("Напиши вопрос: «просроченные баги у Бориса»");
      return;
    }
    const { filter, understood } = await api("ask_words", { text });
    toast(`Понял так: ${understood.join(", ")}`);
    goSearch({ group: route.filter.group }, filter);
  },
  async "search-where"(_, { route }) {
    const where = await askWhere({ where: readWhere(route.filter), project: route.filter.project || "" });
    if (where !== null) {
      goSearch(route.filter, { where: where ? JSON.stringify(where) : "" });
    }
  },
  async "search-keep"(_, { route }) {
    const values = await ask({ title: "Сохранить поиск", text: "Он встанет в меню сверху, в избранное.", fields: [{ name: "title", title: "Название", value: route.filter.text || "", required: true }, { name: "shared", title: "Виден всем", type: "flag" }] });
    if (values) {
      const { id } = await api("view_save", { title: values.title, shared: values.shared, filter: { hash: hashOf(route.filter) } });
      await api("star_set", { kind: "view", thing: String(id) });
      changed();
      toast("Поиск стоит в меню");
    }
  },
  "search-chart": (_, { route }) => drawChart(route.filter),
  "search-csv"(_, { items }) {
    saveFile(`поиск ${isoDate(new Date())}.csv`, `\uFEFF${tableCsv(items, { project: "", sections: [], only: chosenColumns("") })}`, "text/csv");
  },
};

export const SEARCH_FORMS = {
  "search-page": (form, { route }) => {
    const text = form.elements.text.value.trim();
    if (/^[BDITPbditp]-\d+(\.\d+)?$/.test(text)) {
      location.hash = `#/item/${text.toUpperCase()}`;
    } else {
      goSearch(route.filter, { text });
    }
  },
};

export function searchChange({ dataset, value }, { route }) {
  if (!dataset.search) {
    return false;
  }
  goSearch(route.filter, { [dataset.search]: value });
  return true;
}

// A search from the menu: the kept address is opened, or said aloud when it is gone.
export async function loadKept({ id }) {
  const { views } = await api("views");
  const kept = views.find(entry => String(entry.id) === String(id));
  if (kept?.filter.hash?.startsWith("#/")) {
    location.replace(kept.filter.hash);
  }
  return kept || null;
}
export const keptView = kept => kept ? html`<p class="loading">Открываю «${kept.title}»…</p>` : empty("Такого поиска больше нет", "Убери его из избранного.");

// ---------------------------------------------------------------- tags

export const loadTags = ({ filter }) => api("tags", filter.text ? { text: filter.text } : {});
export const loadTag = async ({ id }) => {
  const [about, { items, total }] = await Promise.all([api("tag", { tag: id }), loadItems({ tag: id, status: "all" })]);
  return { ...about, items, total };
};

export const tagsView = ({ tags }) => tags.length ? html`<div class="overview"><div class="wk-tags">${tags.map(tag => html`<a class="chipbutton tag" data-tint="${tag.color || ""}" href="#/tag/${encodeURIComponent(tag.tag)}">#${tag.tag} <span class="count">${tag.total}</span></a>`)}</div></div>`
  : empty("Меток нет", "Метка это слово на записи: «релиз», «звук».");

export function tagView({ tag, total, open, color, text, followers, items }) {
  const isMine = followers.includes(state.start.me.person);
  return html`<div class="overview"><section class="panelbox"><p class="muted"><a href="#/tags">Все метки</a></p><h2><span class="chipbutton tag" data-tint="${color}">#${tag}</span></h2>${text ? html`<p>${text}</p>` : ""}<p class="muted">Записей ${total}, открыто ${open}${followers.length ? `, следят: ${followers.map(personName).join(", ")}` : ""}</p>
    <div class="actions"><button type="button" class="ghost ${isMine ? "on" : ""}" data-act="tag-follow" data-tag="${tag}" data-on="${isMine ? "" : "1"}">${isMine ? "Слежу" : "Следить"}</button>${starButton("tag", tag)}
      ${canEdit() ? html`<button type="button" class="ghost" data-act="tag-more" data-tag="${tag}">Цвет, описание, имя…</button>` : ""}</div></section></div>
    ${items.length ? listView(items, { group: "status", sections: [], project: "", filter: {} }) : ""}`;
}

export const TAG_ACTIONS = {
  async "tag-follow"({ tag, on }) {
    await api("tag_follow", { tag, on: !!on });
    toast(on ? "Придёт весть, когда метку поставят на запись" : "Больше не следишь");
    changed();
  },
  "tag-more": ({ tag }, { extra }) => showActions(`#${tag}`, "", [
    ["Цвет и описание", async () => {
      const values = await ask({ title: `#${tag}`, fields: [{ name: "color", title: "Цвет", value: extra.color, options: Object.entries(TINTS) }, { name: "text", title: "О чём метка", type: "area", value: extra.text }] });
      return values ? api("tag_set", { tag, ...values }) : false;
    }],
    ["Переименовать везде или слить с другой", async () => {
      const values = await ask({ title: "Новое имя", text: "Если такая метка уже есть, две станут одной.", fields: [{ name: "to", title: "Имя", value: tag, required: true }] });
      if (values && values.to !== tag) {
        const answer = await api("tag_rename", { tag, to: values.to });
        location.hash = `#/tag/${encodeURIComponent(answer.tag || values.to.toLowerCase())}`;
      }
      return false;
    }],
    ["Снять со всех записей", async () => {
      if (await askSure(`Снять #${tag} везде?`, `Записей: ${extra.total}. Сами записи останутся.`, "Снять")) {
        await api("tag_remove", { tag, sure: true });
        location.hash = "#/tags";
      }
      return false;
    }, true]]),
};
