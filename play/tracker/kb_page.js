// Knowledge bases: the list of articles, one article with its draft, files, what was not found. The server's part:
// Tools/Tracker/core/kb.mjs.
import { changed, partsOf } from "tracker/hooks";
import { ago, html, markdown, plural, shortDate, toast } from "tracker/base";
import { api, personName } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { empty } from "tracker/views";
import { filesBox, historyBox } from "tracker/thing_talk";
import { addButton, askPeople, more, press, save } from "tracker/service_kit";

const ACCESS = { closed: "только названные люди", studio: "вся студия", open: "студия и отправители на странице очереди" };
const day = moment => shortDate(new Date(moment).toISOString().slice(0, 10));

export async function loadKnowledge({ id, filter }) {
  if (!id) {
    return { bases: (await api("kb_bases")).bases, may: (await api("service_queues")).may,
      found: filter.text ? (await api("kb_search", { text: filter.text, final: true })).articles : null };
  }
  const base = await api("kb_base", { id: Number(id) });
  return { ...base, found: filter.text ? (await api("kb_search", { text: filter.text, base: Number(id), final: true })).articles : null };
}
export const knowledgeName = extra => extra?.base?.title || "База знаний";

const searchForm = text => html`<form data-form="kb-search" class="inline"><input type="search" name="text" value="${text ||
  ""}" placeholder="Искать в статьях" aria-label="Искать в статьях"><button class="ghost">Найти</button></form>`;
const foundPart = found => html`<section class="panelbox"><h3>Нашлось: ${found.length}</h3>${found.map(article =>
  html`<div class="kb-line"><a href="#/article/${article.id}">${article.title}</a><span class="muted">${article.section}</span></div>`)}
  ${found.length ? "" : html`<p class="muted">Такой статьи пока нет. Мы запомнили, что её искали.</p>`}</section>`;

function articleLine(article, isWriter) {
  return html`<div class="kb-line"><a href="#/article/${article.id}">${article.title}</a>${article.published ?
    "" : html`<span class="mark">черновик</span>`}${article.published &&
      article.has_draft ? html`<span class="mark">есть правки</span>` : ""}
    <span class="muted">${ago(article.updated)}${isWriter && article.useful +
      article.useless ? html` · помогло ${article.useful} из ${article.useful + article.useless}` : ""}</span></div>`;
}

export function knowledgeView(extra, route) {
  const { filter } = route;
  if (!extra.base) {
    return html`<div class="overview kb-page"><div class="actions">${extra.may.base ? addButton("kb-base-new",
      "База знаний") : ""}${searchForm(filter.text)}</div>${extra.found ? foundPart(extra.found) : ""}
      ${extra.bases.length ? html`<div class="projectgrid">${extra.bases.map(base =>
        html`<section class="panelbox"><h3><a href="#/kb/${base.id}">${base.title}</a></h3>${base.note ?
          html`<p>${base.note}</p>` : ""}<p class="muted">Статей: ${base.articles} · ${ACCESS[base.access]}</p></section>`)}</div>`
        : empty("Баз знаний пока нет", "В базе лежат ответы на частые вопросы. Их видно прямо при подаче заявки.")}</div>`;
  }
  const { base, articles, found, gaps = [] } = extra;
  const isWriter = base.level === "edit";
  const sections = Object.entries(Object.groupBy(articles, article => article.section || ""));
  return html`<div class="overview kb-page"><p><a href="#/kb">Все базы</a> · ${ACCESS[base.access]}</p>${base.note ?
    html`<p>${base.note}</p>` : ""}
    <div class="actions">${isWriter ? html`${addButton("kb-article-new", "Статья",
      { base: base.id })}<label class="ghost">Залить файлы<input type="file" multiple hidden accept=".md,.markdown,.txt,.csv" data-kb-import="${base.id}"></label>
      <label class="ghost notphone">Залить папку<input type="file" webkitdirectory hidden data-kb-import="${base.id}"></label>${more(html`${press("kb-base-edit", "Название и доступ")}${press("kb-base-people", "Люди")}${press("kb-base-remove", "Убрать базу", {}, "ghost danger")}`)}` : ""}${searchForm(filter.text)}</div>
    ${found ? foundPart(found) : ""}${sections.map(([title, own]) => html`<section class="panelbox"><h3>${title ||
      "Без раздела"}</h3>${own.map(article => articleLine(article, isWriter))}</section>`)}${articles.length ? "" : empty("Статей пока нет",
        isWriter ? "Напиши первую или залей готовые: md, txt, csv со столбцами title и body." : "")}
    ${partsOf("basePage").map(part => part.view(extra))}${gaps.length ? html`<section class="panelbox"><h3>Искали и не нашли</h3>${gaps.map(gap =>
      html`<div class="kb-line"><span class="grow">${gap.words}</span><span class="muted">${plural(gap.total, "раз", "раза",
        "раз")}</span>${press("kb-article-new", "Написать", { base: base.id, title: gap.words },
          "ghost small")}</div>`)}</section>` : ""}</div>`;
}

// ---------------------------------------------------------------- one article

export const loadArticle = ({ id }) => api("kb_article", { id: Number(id) });
export const articleName = extra => extra?.article?.title || "Статья";

export function articleView({ article, base, files, history }) {
  const isWriter = base.level === "edit";
  const isDraft = isWriter && article.has_draft;
  return html`<div class="overview kb-page"><p><a href="#/kb/${base.id}">${base.title}</a>${article.section ?
    ` · ${article.section}` : ""}</p>
    ${isWriter ? html`<div class="actions">${press("kb-article-edit", "Писать", {}, "primary")}${isDraft ? press("kb-article-publish",
      article.published ? "Выпустить правки" : "Выпустить") : ""}
      ${more(html`${article.published ? press("kb-article-hide", "Спрятать от читателей") : ""}${press("kb-article-remove", "Убрать статью",
        {}, "ghost danger")}`)}</div>` : ""}
    ${isDraft ? html`<section class="panelbox kb-text kb-draft"><p class="mark">Черновик, читатели его не видят</p><h2>${article.draft_title}</h2><div class="text">${markdown(article.draft_body)}</div></section>` : ""}
    ${article.published ? html`<article class="panelbox kb-text"><h2>${article.title}</h2><div class="text">${markdown(article.body)}</div><p class="muted">${personName(article.author)}, выпущена ${day(article.published)}</p>
      <div class="actions" data-kb-vote>${press("kb-vote", "Помогло", { useful: "yes" })}${press("kb-vote", "Не помогло",
        { useful: "no" })}</div></article>` : ""}
    ${files.length || isWriter ? filesBox(files, { kind: "article", thing: article.id, mayWrite: isWriter }) : ""}${isWriter ?
      historyBox(history, { published: "выпуск", created: "создана", file: "файл", removed: "статья" }) : ""}</div>`;
}

const articleFields = (article = {}) => [{ name: "title", title: "Название", value: article.draft_title ?? article.title, required: true },
  { name: "section", title: "Раздел", value: article.section },
  { name: "body", title: "Текст", type: "area", rows: 14, value: article.draft_body ?? article.body,
    hint: "**жирно**, *косо*, - список, [слова](https://адрес)" }, { name: "publish", title: "Сразу показать читателям", type: "flag" }];
const baseFields = (queues, base = {}) => [{ name: "title", title: "Название", value: base.title, required: true },
  { name: "note", title: "О чём она", type: "area", value: base.note },
    { name: "access", title: "Кто читает", value: base.access || "closed", options: Object.entries(ACCESS) },
  { name: "queue", title: "На странице какой очереди показывать", value: base.queue || "",
    options: [["", "ни на какой"], ...queues.filter(queue => queue.level === "lead").map(queue => [queue.id, queue.title])] }];

async function askBase(base) {
  const { queues } = await api("service_queues");
  const values = await ask({ title: base ? base.title : "Новая база знаний", fields: baseFields(queues, base || {}) });
  return values && { ...values, queue: Number(values.queue) };
}

export const KNOWLEDGE_ACTIONS = {
  async "kb-base-new"() {
    const values = await askBase(null);
    if (values) {
      location.hash = `#/kb/${(await api("kb_base_save", values)).id}`;
    }
  },
  async "kb-base-edit"(_, { extra: { base } }) {
    const values = await askBase(base);
    if (values) {
      await save("kb_base_save", { id: base.id, ...values });
    }
  },
  async "kb-base-people"(_, { extra: { base, people } }) {
    const chosen = await askPeople("Люди базы", people, [["edit", "Пишут статьи"], ["read", "Читают, если база закрыта"]]);
    if (chosen) {
      await save("kb_base_save", { id: base.id, people: chosen });
    }
  },
  async "kb-base-remove"(_, { extra: { base } }) {
    if (await askSure(`Убрать базу «${base.title}»?`, "Статьи не стираются.", "Убрать")) {
      await api("kb_base_remove", { id: base.id });
      toast("База убрана", { action: "Вернуть", onAction: () => save("kb_base_remove", { id: base.id, back: true }) });
      location.hash = "#/kb";
    }
  },
  async "kb-article-new"({ base, title = "" }) {
    const values = await ask({ title: "Новая статья", fields: articleFields({ title }) });
    if (values) {
      location.hash = `#/article/${(await api("kb_article_save", { base: Number(base), ...values })).id}`;
    }
  },
  async "kb-article-edit"(_, { extra: { article } }) {
    const values = await ask({ title: "Статья", fields: articleFields(article) });
    if (values) {
      await save("kb_article_save", { id: article.id, ...values }, values.publish ? "Статья выпущена" : "Черновик сохранён");
    }
  },
  "kb-article-publish": (_, { extra: { article } }) => save("kb_article_publish", { id: article.id }, "Статья выпущена"),
  "kb-article-hide": (_, { extra: { article } }) => save("kb_article_publish", { id: article.id, hide: true },
    "Статья спрятана, её текст лежит в черновике"),
  async "kb-article-remove"(_, { extra: { article, base } }) {
    if (await askSure(`Убрать статью «${article.title}»?`, "Её можно вернуть сразу после этого.", "Убрать")) {
      await api("kb_article_remove", { id: article.id });
      toast("Статья убрана", { action: "Вернуть", onAction: () => save("kb_article_remove", { id: article.id, back: true }) });
      location.hash = `#/kb/${base.id}`;
    }
  },
};
export const KNOWLEDGE_FORMS = {
  "kb-search"(form) {
    const text = form.elements.text.value.trim();
    location.hash = `${location.hash.split("?")[0]}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
  },
};

// Files or a whole folder: only texts are taken, the rest is counted aloud.
export async function importPicked(input) {
  const files = [...input.files].filter(file => /\.(md|markdown|txt|csv)$/i.test(file.name));
  const skipped = input.files.length - files.length;
  if (!files.length) {
    toast("Подойдут файлы md, txt и csv", { bad: true });
    return;
  }
  const { added } = await api("kb_import", { base: Number(input.dataset.kbImport),
    files: await Promise.all(files.map(async file => ({ name: file.webkitRelativePath || file.name, text: await file.text() }))) });
  toast(`Статей залито: ${added}, все черновиками${skipped ? `. Пропущено файлов: ${skipped}` : ""}`);
  changed();
}
