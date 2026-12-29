// News of a project (block W): written in parts with numbers, milestones, charts and pictures; an unsent one waits on this device; samples; a page of its own
// with hearts and words under it; asking for news and reminding of them.
import { changed, redraw } from "tracker/hooks";
import { ago, fullTime, html, markdown, raw, shortDate, toast } from "tracker/base";
import { api, canEdit, personName, projectTitle, state } from "tracker/api";
import { ask, askSure, option } from "tracker/dialogs";
import { showActions } from "tracker/access_kit";
import { avatar, empty, HEALTH_LABEL } from "tracker/views";
import { signsUnder } from "tracker/talk";
import { keepThing } from "tracker/pages_page";
import { wordBox } from "tracker/word_box";
import { WEEKDAYS } from "tracker/look";

export const NUMBER_WORDS = { open: "Открыто", closed_week: "Сделано за неделю", late: "Просрочено", blockers: "Блокеры", milestones: "Вехи", estimate: "Оценка", spent: "Потрачено", days_left: "Дней до срока" };
const USUAL_PARTS = ["Сделано", "Дальше", "Мешает"];
const draftKey = key => `studio_news_${key}`;
const cleanDraft = () => ({ health: "good", title: "", sections: USUAL_PARTS.map(title => ({ title, text: "" })), numbers: [], milestones: [], charts: [] });
export const readDraft = key => JSON.parse(localStorage.getItem(draftKey(key)) || "null");
const authorOf = author => author.split("@")[0].split("/")[0];
const mine = news => authorOf(news.author) === state.start.me.person;

export async function loadNews({ id, filter }) {
  if (id) {
    return api("project_news", { id: Number(id) });
  }
  const key = filter.project;
  const [home, updates, samples, charts] = await Promise.all([api("project_home", { key }), api("project_updates", { key }), canEdit() ? api("news_samples") : { samples: [] }, api("charts", { project: key }).catch(() => ({ charts: [] }))]);
  return { key, home, updates: updates.updates, samples: samples.samples, charts: charts.charts || [] };
}

// ---------------------------------------------------------------- one news

function partsOf({ parts, text }) {
  if (!parts) {
    return html`<div class="text">${markdown(text)}</div>`;
  }
  return html`${parts.numbers.length ? html`<div class="numbers">${parts.numbers.map(number => html`<div class="number"><b>${number.value ?? "–"}</b> ${number.name}</div>`)}</div>` : ""}
    ${parts.sections.length ? parts.sections.map(part => html`<h3>${part.title}</h3><div class="text">${markdown(part.text)}</div>`) : html`<div class="text">${markdown(text)}</div>`}
    ${parts.milestones.length ? html`<h3>Вехи</h3>${parts.milestones.map(item => html`<p><a href="#/item/${item.code}">${item.title}</a> <span class="muted">${item.due_date ? shortDate(item.due_date) : "без срока"}, ${state.start.vocabulary.labels[item.status]}</span></p>`)}` : ""}
    ${parts.charts.length ? html`<h3>Графики</h3>${parts.charts.map(chart => html`<p><a href="#/chart?id=${chart.id}">${chart.title}</a></p>`)}` : ""}`;
}

function oneNews({ news, project, words, reactions }) {
  return html`<div class="overview"><p class="muted notpaper"><a href="#/project/${encodeURIComponent(project.key)}/overview">${project.title}</a> › <a href="#/news?project=${encodeURIComponent(project.key)}">Новости</a></p>
    <article class="panelbox update h-${news.health} wk-news"><h2>${news.title || HEALTH_LABEL[news.health]}</h2><p class="muted">${HEALTH_LABEL[news.health]} · ${personName(authorOf(news.author))}, ${fullTime(news.created)}${news.edited ? ", исправлено" : ""}</p>${partsOf(news)}
      <div class="wk-around notpaper">${signsUnder(`u${news.id}`, reactions)}<button type="button" class="ghost small" data-act="news-link" data-id="${news.id}">Скопировать ссылку</button><button type="button" class="ghost small" data-act="print">Печать</button>
      ${mine(news) || project.owner === state.start.me.person ? html`<button type="button" class="ghost small" data-act="news-edit">Исправить</button><button type="button" class="ghost small" data-act="news-remove" data-id="${news.id}">Удалить</button>` : ""}</div></article>
    <section class="panelbox notpaper"><h3>Обсуждение ${words.length || ""}</h3>${words.map(entry => html`<article class="comment">${avatar(authorOf(entry.author))}<div><b>${personName(authorOf(entry.author))}</b> <span class="muted">${ago(entry.created)}</span><div class="text">${markdown(entry.text)}</div>
      ${mine(entry) ? html`<button type="button" class="ghost small" data-act="news-word-remove" data-id="${entry.id}">Убрать</button>` : ""}</div></article>`)}
      <form data-form="news-word" data-id="${news.id}" class="stack">${wordBox({ rows: 2, label: "Слова под новостью", placeholder: "Что скажешь? @имя позовёт человека" })}<button class="primary">Отправить</button></form></section></div>`;
}

// ---------------------------------------------------------------- writing one

let writes = "";

function composer({ key, home, samples, charts }) {
  const draft = { ...cleanDraft(), ...(readDraft(key) || {}) };
  const own = (state.start.projects.find(project => project.key === key)?.custom_fields || []).filter(field => ["number", "money", "percent"].includes(field.type)).map(field => [`own.${field.name}`, field.name]);
  const tick = (name, value, title, chosen) => html`<label class="flag"><input type="checkbox" name="${name}" value="${value}" ${chosen.includes(value) ? raw("checked") : ""}> ${title}</label>`;
  return html`<form data-form="news-send" data-id="${key}" class="panelbox stack wk-compose"><h2>Новость</h2>${readDraft(key) ? html`<p class="muted">Черновик сохранён на этом устройстве. <button type="button" class="ghost small" data-act="news-drop" data-key="${key}">Начать заново</button></p>` : ""}
    <div class="two"><label class="fieldline"><span>Как дела</span><select name="health">${Object.entries(HEALTH_LABEL).map(([name, title]) => option(name, title, draft.health))}</select></label>
      <label class="fieldline"><span>Заголовок</span><input name="title" value="${draft.title}" maxlength="120" autocomplete="off"></label></div>
    <div class="actions"><button type="button" class="ghost" data-act="news-fill" data-key="${key}">Заполнить из записей</button><button type="button" class="ghost" data-act="news-samples" data-key="${key}">Шаблоны${samples.length ? ` · ${samples.length}` : ""}</button></div>
    ${draft.sections.map((part, index) => html`<div class="wk-part-box"><input name="part-title" value="${part.title}" aria-label="Название части ${index + 1}" autocomplete="off"><button type="button" class="ghost small" data-act="news-part-drop" data-key="${key}" data-index="${index}" aria-label="Убрать часть">✕</button>
      ${wordBox({ name: "part-text", value: part.text, rows: 3, label: `Часть «${part.title}»`, more: raw(`data-inside data-news="${key}"`) })}</div>`)}
    <button type="button" class="ghost small" data-act="news-part-add" data-key="${key}">+ Часть</button>
    <details ${draft.numbers.length || draft.milestones.length || draft.charts.length ? raw("open") : ""}><summary>Числа, вехи, графики</summary><div class="wk-ticks">${[...Object.entries(NUMBER_WORDS), ...own].map(([name, title]) => tick("numbers", name, title, draft.numbers))}</div>
      ${home.milestones.length ? html`<div class="wk-ticks">${home.milestones.map(item => tick("milestones", item.code, `Веха: ${item.title}`, draft.milestones))}</div>` : ""}${charts.length ? html`<div class="wk-ticks">${charts.map(chart => tick("charts", String(chart.id), `График: ${chart.title}`, draft.charts))}</div>` : ""}</details>
    <div class="actions"><button class="primary">Опубликовать</button><button type="button" class="ghost" data-act="news-close">Позже</button></div></form>`;
}

function readForm(form) {
  const all = name => [...form.querySelectorAll(`[name="${name}"]`)];
  const ticked = name => all(name).filter(box => box.checked).map(box => box.value);
  return { health: form.elements.health.value, title: form.elements.title.value, sections: all("part-title").map((field, index) => ({ title: field.value, text: all("part-text")[index].value })), numbers: ticked("numbers"), milestones: ticked("milestones"), charts: ticked("charts") };
}
const keep = (key, draft) => localStorage.setItem(draftKey(key), JSON.stringify(draft));
["input", "change"].forEach(name => document.addEventListener(name, event => {
  const form = event.target.closest?.("form[data-form='news-send']");
  if (form) {
    keep(form.dataset.id, readForm(form));
  }
}));

const lead = news => (news.parts?.sections[0]?.text || news.text).replace(/[*#>`]/g, "").slice(0, 220);

export function newsView(extra, { filter }) {
  if (extra.news) {
    return oneNews(extra);
  }
  const { key, home, updates } = extra;
  const isWriting = canEdit() && (writes === key || filter.write);
  return html`<div class="overview"><p class="muted"><a href="#/project/${encodeURIComponent(key)}/overview">${projectTitle(key)}</a> › Новости</p>
    <div class="actions">${canEdit() && !isWriting ? html`<button type="button" class="primary" data-act="news-write" data-key="${key}">${readDraft(key) ? "Продолжить черновик" : "Написать новость"}</button>` : ""}
      <button type="button" class="ghost" data-act="news-ask" data-key="${key}">Попросить новость</button>${canEdit() ? html`<button type="button" class="ghost" data-act="news-plan" data-key="${key}">${home.plan ? `Напоминание: ${WEEKDAYS[home.plan.weekday % 7]}${home.plan.every_weeks > 1 ? `, раз в ${home.plan.every_weeks} нед.` : ""}` : "Напоминать писать новость"}</button>` : ""}</div>
    ${isWriting ? composer(extra) : ""}
    ${updates.length ? updates.map(news => html`<a class="panelbox update h-${news.health} wk-newsline" href="#/news/${news.id}"><b>${news.title || HEALTH_LABEL[news.health]}</b><span class="muted">${HEALTH_LABEL[news.health]} · ${personName(authorOf(news.author))}, ${ago(news.created)}${news.words ? ` · слов: ${news.words}` : ""}${news.reactions.length
      ? ` · ${[...new Set(news.reactions.map(entry => entry.sign))].join(" ")}` : ""}</span><p>${lead(news)}</p></a>`) : empty("Новостей ещё нет", "Новость говорит, как дела у проекта: что сделано, что дальше, что мешает.")}</div>`;
}

export const keepInNews = box => box.dataset.news ? file => keepThing("news", box.dataset.news, file) : undefined;

// ---------------------------------------------------------------- presses

const change = (key, run) => {
  const form = document.querySelector("form[data-form='news-send']");
  const draft = form ? readForm(form) : { ...cleanDraft(), ...(readDraft(key) || {}) };
  run(draft);
  keep(key, draft);
  redraw();
};

async function samples(key, list) {
  const draft = readForm(document.querySelector("form[data-form='news-send']"));
  showActions("Шаблоны новости", "Шаблон это названия частей и числа. Он общий для студии или группы.", [
    ...list.map(sample => [`Взять: ${sample.title}`, () => {
      change(key, now => Object.assign(now, { sections: sample.sections.map((part, index) => ({ title: part.title, text: now.sections[index]?.text || part.text || "" })), numbers: sample.numbers || [] }));
      return false;
    }]),
    ["Сохранить эти части шаблоном", async () => {
      const { groups } = await api("groups").catch(() => ({ groups: [] }));
      const values = await ask({ title: "Шаблон новости", fields: [{ name: "title", title: "Название", required: true }, { name: "group", title: "Кому виден", options: [["", "всей студии"], ...groups.map(group => [group.id, group.name])] }] });
      return values ? api("news_sample_save", { title: values.title, sections: draft.sections.map(part => ({ title: part.title, text: "" })), numbers: draft.numbers, ...(values.group ? { group: String(values.group) } : {}) }) : false;
    }],
    ...list.map(sample => [`Удалить: ${sample.title}`, () => api("news_sample_remove", { id: sample.id }), true]),
  ]);
}

export const NEWS_ACTIONS = {
  "news-write"({ key }) {
    writes = key;
    redraw();
  },
  "news-close"() {
    writes = "";
    location.hash = location.hash.replace(/&?write=1/, "");
    redraw();
    toast("Черновик останется здесь, пока не отправишь");
  },
  "news-drop"({ key }) {
    localStorage.removeItem(draftKey(key));
    redraw();
  },
  "news-part-add": ({ key }) => change(key, draft => draft.sections.push({ title: "Ещё", text: "" })),
  "news-part-drop": ({ key, index }) => change(key, draft => draft.sections.splice(Number(index), 1)),
  async "news-fill"({ key }) {
    const { text, health } = await api("project_draft", { key });
    const blocks = text.split(/^\*\*(.+?)\*\*$/m).slice(1);
    change(key, draft => {
      draft.health = health;
      for (let i = 0; i < blocks.length; i += 2) {
        const part = draft.sections.find(entry => entry.title === blocks[i]) || draft.sections[draft.sections.push({ title: blocks[i], text: "" }) - 1];
        part.text = [part.text.trim(), blocks[i + 1].trim()].filter(Boolean).join("\n");
      }
    });
  },
  "news-samples": ({ key }, { extra }) => samples(key, extra.samples),
  async "news-ask"({ key }) {
    const values = await ask({ title: "Попросить новость", button: "Попросить", text: "Весть придёт тому, кто ведёт проект.", fields: [{ name: "text", title: "Что хочется узнать", type: "area" }] });
    if (values) {
      await api("project_news_ask", { key, ...(values.text ? { text: values.text } : {}) });
      toast("Просьба ушла");
    }
  },
  async "news-plan"({ key }, { extra }) {
    const plan = extra.home.plan;
    const values = await ask({ title: "Напоминание о новости", text: "В этот день ведущему придёт весть, если новости ещё нет.", fields: [{ name: "weekday", title: "День", value: String(plan?.weekday || 5), options: [1, 2, 3, 4, 5, 6, 7].map(day => [String(day), WEEKDAYS[day % 7]]) },
      { name: "weeks", title: "Как часто", value: String(plan?.every_weeks || 1), options: [["1", "каждую неделю"], ["2", "раз в две недели"], ["4", "раз в четыре недели"], ["off", "не напоминать"]] }] });
    if (values) {
      await api("project_news_plan", { key, ...(values.weeks === "off" ? { off: true } : { weekday: Number(values.weekday), every_weeks: Number(values.weeks) }) });
      changed();
    }
  },
  async "news-link"({ id }) {
    await navigator.clipboard.writeText(`${location.origin}${location.pathname}#/news/${id}`);
    toast("Ссылка скопирована");
  },
  async "news-edit"(_, { extra }) {
    const { news } = extra;
    const parts = news.parts?.sections || [];
    const values = await ask({ title: "Исправить новость", fields: [{ name: "title", title: "Заголовок", value: news.title }, { name: "health", title: "Как дела", value: news.health, options: Object.entries(HEALTH_LABEL) },
      ...(parts.length ? parts.map((part, index) => ({ name: `part${index}`, title: part.title, type: "area", value: part.text })) : [{ name: "text", title: "Текст", type: "area", value: news.text }])] });
    if (values) {
      await api("project_news_edit", { id: news.id, title: values.title, health: values.health, ...(parts.length ? { sections: parts.map((part, index) => ({ title: part.title, text: values[`part${index}`] })) } : { text: values.text }) });
      changed();
    }
  },
  async "news-remove"({ id }, { extra }) {
    if (await askSure("Удалить новость?", "Она уйдёт в корзину, вернуть можно оттуда.", "Удалить")) {
      await api("project_news_remove", { id: Number(id) });
      location.hash = `#/news?project=${encodeURIComponent(extra.project.key)}`;
    }
  },
  async "news-word-remove"({ id }) {
    await api("project_news_note_remove", { id: Number(id) });
    changed();
  },
};

export const NEWS_FORMS = {
  async "news-send"(form) {
    const key = form.dataset.id;
    const draft = readForm(form);
    const { id } = await api("project_update", { key, health: draft.health, title: draft.title, sections: draft.sections.filter(part => part.text.trim()), numbers: draft.numbers, milestones: draft.milestones, charts: draft.charts.map(Number) });
    localStorage.removeItem(draftKey(key));
    writes = "";
    location.hash = `#/news/${id}`;
    toast("Новость вышла: её увидят люди проекта и подписчики");
  },
  async "news-word"(form) {
    await api("project_news_note", { id: Number(form.dataset.id), text: form.elements.text.value });
    form.elements.text.value = "";
    document.activeElement?.blur();
    changed();
  },
};

