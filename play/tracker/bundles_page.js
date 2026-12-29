// «Наборы»: rules, fields, sections, forms and samples in one packet for many projects. A draft, its releases, where it stands and why not.
import { changed } from "tracker/hooks";
import { ago, html, icon, plural, toast } from "tracker/base";
import { api, canEdit, personName, projectTitle, state } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { TYPE_WORDS } from "tracker/field_look";
import { editRule } from "tracker/rule_edit";
import { ruleTabs } from "tracker/rules";
import { ruleText } from "tracker/rule_words";

const PARTS = { rules: ["Правила", "правило", "правила", "правил"], fields: ["Поля", "поле", "поля", "полей"], sections: ["Разделы", "раздел", "раздела", "разделов"], forms: ["Формы", "форма", "формы", "форм"],
  templates: ["Шаблоны записей", "шаблон", "шаблона", "шаблонов"] };
const STATE = { ok: "стоит", partly: "стоит не весь", failed: "не обновился", waiting: "ждёт обновления" };
const projects = () => state.start.projects.filter(project => ["active", "template"].includes(project.status)).map(project => [project.key, project.title]);
const inside = parts => Object.entries(PARTS).filter(([name]) => parts[name]).map(([name, [, ...words]]) => plural(parts[name], ...words)).join(", ") || "пусто";

// ---------------------------------------------------------------- the list

export const loadBundles = ({ filter }) => api("bundles", filter.project ? { project: filter.project } : {});

export const bundlesView = ({ bundles }) => html`<div class="overview">${ruleTabs("bundles")}<section class="panelbox"><h3>Наборы</h3>
  <p class="muted">Правила, поля, разделы, формы и шаблоны одним пакетом. Поставь его на много проектов: правка набора сама дойдёт до каждого.</p>
  ${bundles.map(bundle => html`<div class="trashline"><a href="#/bundle/${bundle.id}"><b>${bundle.title}</b></a>${bundle.version ? "" : html`<span class="ru-mark">черновик</span>`}${bundle.access === "closed" ? html`<span class="ru-mark">закрытый</span>` : ""}
    <span class="muted">${inside(bundle.parts)} · ${bundle.projects ? `стоит в проектах: ${bundle.projects}` : "нигде не стоит"}</span><a class="ghost" href="#/bundle/${bundle.id}">Открыть</a></div>`)}
  ${bundles.length ? "" : html`<p class="muted">Наборов пока нет. Проще всего собрать первый из проекта, где всё уже настроено.</p>`}
  ${canEdit() ? html`<div class="actions"><button type="button" class="primary" data-act="bundle-from">Собрать из проекта</button><button type="button" class="ghost" data-act="bundle-new">Пустой набор</button></div>` : ""}</section></div>`;

// ---------------------------------------------------------------- one bundle

export const loadBundle = ({ id, filter }) => api("bundle_show", { id: Number(id), ...(filter.version ? { version: Number(filter.version) } : {}) }).then(answer => ({ ...answer, version: Number(filter.version) || 0 }));

function partBox(name, { bundle, version }) {
  const list = bundle.content[name];
  const may = bundle.level === "edit" && !version && !bundle.content.hidden_rules;
  const words = part => ({ rules: () => ruleText(part.spec).replaceAll("@here", "этот проект"), fields: () => (TYPE_WORDS[part.field.type] || part.field.type).toLowerCase(), forms: () => plural(part.questions.length, "вопрос", "вопроса", "вопросов"), templates: () => part.note, sections: () => "" })[name]();
  return list.length || (may && ["rules", "sections"].includes(name)) ? html`<section class="panelbox"><h3>${PARTS[name][0]}</h3>${list.map(part => html`<div class="linkline ru-part-line"><span class="grow"><b>${part.title}</b> <span class="muted">${words(part)}</span></span>
    ${may && name === "rules" ? html`<button type="button" class="ghost small" data-act="bundle-rule" data-key="${part.key}">Изменить</button>` : ""}${may ? html`<button type="button" class="ghost small" data-act="bundle-cut" data-part="${name}" data-key="${part.key}">Убрать</button>` : ""}</div>`)}
    ${may && name === "rules" ? html`<button type="button" class="ghost" data-act="bundle-rule">Добавить правило</button>` : ""}${may && name === "sections" ? html`<button type="button" class="ghost" data-act="bundle-section">Добавить раздел</button>` : ""}</section>` : "";
}

const projectLine = (row, bundle) => html`<div class="linkline ru-part-line"><span class="grow"><a href="#/project/${encodeURIComponent(row.project)}/overview">${row.title}</a> <span class="ru-mark ${row.state === "ok" ? "good" : "bad"}">${STATE[row.state]}</span>
    <span class="muted">версия ${row.version || "нет"}, ${ago(row.updated)}</span>${row.problems.map(problem => html`<div class="bad">${problem.title ? `«${problem.title}»: ` : ""}${problem.why}</div>`)}</span>
  ${canEdit() ? html`${row.state === "ok" ? "" : html`<button type="button" class="ghost small" data-act="bundle-again" data-id="${bundle.id}" data-project="${row.project}">Обновить</button>`}<button type="button" class="ghost small" data-act="bundle-drop" data-id="${bundle.id}"
    data-project="${row.project}">Снять</button>` : ""}</div>`;

export function bundleView(extra) {
  const { bundle, projects: places, hidden_projects: hidden, versions, people, version } = extra;
  const may = bundle.level === "edit";
  return html`<div class="overview">${ruleTabs("bundles")}<section class="panelbox"><div class="ru-head"><h2>${bundle.title}</h2>${bundle.version ? html`<span class="ru-mark good">версия ${bundle.version}</span>` : html`<span class="ru-mark">черновик</span>`}</div>
      ${bundle.note ? html`<p>${bundle.note}</p>` : ""}<p class="muted">${inside(bundle.parts)} · завёл ${personName(bundle.author)}</p>
      ${version ? html`<p class="warning">Показана версия ${version}. <a href="#/bundle/${bundle.id}">К черновику</a></p>` : bundle.is_changed && bundle.version ? html`<p class="warning">В черновике есть правки. В проекты они попадут после выпуска.</p>` : ""}
      ${bundle.content.hidden_rules ? html`<p class="muted">Ещё правил о проектах, которые тебе не видны: ${bundle.content.hidden_rules}.</p>` : ""}
      <div class="actions">${may && bundle.is_changed && !version ? html`<button type="button" class="primary" data-act="bundle-release" data-id="${bundle.id}">${bundle.version ? "Выпустить правки" : "Выпустить"}</button>` : ""}
        ${canEdit() && bundle.version ? html`<button type="button" class="${bundle.is_changed && may ? "ghost" : "primary"}" data-act="bundle-apply" data-id="${bundle.id}">Поставить на проекты</button>` : ""}
        ${may && !version ? html`<button type="button" class="ghost" data-act="bundle-from" data-id="${bundle.id}">Добавить из проекта</button>` : ""}<button type="button" class="ghost" data-act="bundle-link">${icon("link", 16)} Ссылка</button></div>
      ${canEdit() ? html`<details class="ru-more"><summary>Ещё</summary><div class="actions"><button type="button" class="ghost" data-act="bundle-copy" data-id="${bundle.id}">Копировать набор</button>${may ? html`<button type="button" class="ghost" data-act="bundle-edit" data-id="${bundle.id}">Название и доступ</button>
        <button type="button" class="ghost danger" data-act="bundle-remove" data-id="${bundle.id}">Удалить набор</button>` : ""}</div></details>` : ""}</section>
    <section class="panelbox"><h3>Где стоит</h3>${places.map(row => projectLine(row, bundle))}${hidden ? html`<p class="muted">И ещё в проектах, которые тебе не видны: ${hidden}.</p>` : ""}${places.length || hidden ? "" : html`<p class="muted">${
      bundle.version ? "Пока нигде." : "Сначала выпусти набор, потом его можно поставить."}</p>`}</section>
    ${Object.keys(PARTS).map(name => partBox(name, extra))}
    ${may ? html`<section class="panelbox"><h3>Кто пользуется</h3><p class="muted">${bundle.access === "open" ? "Видят все в студии, ставит любой участник." : "Видят и ставят только названные люди и владелец студии."}</p>
      ${people.map(row => html`<div class="linkline"><span class="grow">${personName(row.person)} <span class="muted">${row.level === "edit" ? "меняет" : "ставит"}</span></span><button type="button" class="ghost small" data-act="bundle-person" data-id="${bundle.id}" data-person="${row.person}">Убрать</button></div>`)}
      <button type="button" class="ghost" data-act="bundle-person" data-id="${bundle.id}">Добавить человека</button></section>` : ""}
    ${versions.length ? html`<section class="panelbox"><h3>Версии</h3>${versions.map(row => html`<div class="linkline"><a href="#/bundle/${bundle.id}?version=${row.version}">Версия ${row.version}${row.note ? `: ${row.note}` : ""}</a><span class="muted">${row.author}, ${ago(row.created)}</span>${
      may ? html`<button type="button" class="ghost small" data-act="bundle-restore" data-id="${bundle.id}" data-version="${row.version}">Вернуть в черновик</button>` : ""}</div>`)}</section>` : ""}</div>`;
}

export const bundleTitle = extra => extra?.bundle?.title || "Набор";

// ---------------------------------------------------------------- actions

async function takeFromProject(id) {
  const first = await ask({ title: id ? "Добавить из проекта" : "Набор из проекта", button: "Дальше", fields: [{ name: "project", title: "Из какого проекта", options: projects() }] });
  if (!first) {
    return;
  }
  const { project: key } = first;
  const [{ project, sections }, { rules }, { forms }, { templates }] = await Promise.all([api("project", { key }), api("rules", { project: key }), api("forms", { project: key }), api("templates", { project: key })]);
  const lists = { rules: rules.filter(rule => rule.project === key && !rule.bundle && ["item", "project"].includes(rule.about)).map(rule => [rule.id, rule.title]), fields: (project.custom_fields || []).map(field => [field.name, field.name]),
    sections: (sections || []).map(section => [section.id, section.title]), forms: forms.map(form => [form.id, form.title]), templates: templates.filter(template => template.project === key && !template.bundle).map(template => [template.id, template.title]) };
  const known = Object.entries(lists).filter(([, options]) => options.length);
  if (!known.length) {
    toast("В этом проекте ещё нечего взять: ни правил, ни полей, ни разделов, ни форм", { bad: true });
    return;
  }
  const answer = await ask({ title: "Что взять", button: id ? "Добавить" : "Собрать набор", fields: [...(id ? [] : [{ name: "title", title: "Название набора", required: true, value: `Как в «${projectTitle(key)}»` }]),
    ...known.map(([name, options]) => ({ name, title: PARTS[name][0], type: "checks", options, value: options.map(([option]) => option) }))] });
  if (answer) {
    const isText = name => ["fields", "forms"].includes(name);
    const parts = Object.fromEntries(known.map(([name]) => [name, isText(name) ? answer[name] : answer[name].map(Number)]));
    const made = await api("bundle_from", { project: key, ...(id ? { id: Number(id) } : { title: answer.title }), parts });
    changed();
    location.hash = `#/bundle/${made.id}`;
  }
}

function told({ projects: done, left }) {
  const bad = done.filter(row => row.state !== "ok").length;
  toast(`Дошло до проектов: ${done.length - bad}${bad ? `. Не всё легло: ${bad}, причина рядом с проектом` : ""}${left ? `. Остальные ${left} обновятся за несколько минут` : ""}`, { bad: !!bad });
}

const saveContent = async (bundle, content) => {
  await api("bundle_save", { id: bundle.id, content });
  changed();
};

export const BUNDLE_ACTIONS = {
  "bundle-from": ({ id }) => takeFromProject(id),
  async "bundle-new"() {
    const values = await ask({ title: "Новый набор", button: "Создать", fields: [{ name: "title", title: "Название", required: true }, { name: "note", title: "Для чего он", type: "area" }] });
    if (values) {
      const { id } = await api("bundle_save", values);
      location.hash = `#/bundle/${id}`;
    }
  },
  async "bundle-edit"({ id }, { extra }) {
    const { bundle } = extra;
    const values = await ask({ title: "Набор", fields: [{ name: "title", title: "Название", required: true, value: bundle.title }, { name: "note", title: "Для чего он", type: "area", value: bundle.note },
      { name: "access", title: "Кто ставит", options: [["open", "любой участник студии"], ["closed", "только названные люди"]], value: bundle.access }] });
    if (values) {
      await api("bundle_save", { id: Number(id), ...values });
      changed();
    }
  },
  async "bundle-release"({ id }, { extra }) {
    const total = extra.projects.length + extra.hidden_projects;
    const values = await ask({ title: "Выпустить набор", text: total ? `Правки сразу дойдут до проектов: ${total}. Правила набора будут работать с твоими правами.` : "После выпуска набор можно ставить на проекты.", button: "Выпустить", fields: [{ name: "note", title: "Что изменилось" }] });
    if (values) {
      const answer = await api("bundle_release", { id: Number(id), note: values.note });
      if (answer.projects.length) {
        told(answer);
      } else {
        toast(`Выпущена версия ${answer.version}`);
      }
      changed();
    }
  },
  async "bundle-apply"({ id }, { extra }) {
    const { portfolios } = await api("portfolios", {});
    const placed = extra.projects.map(row => row.project);
    const values = await ask({ title: "Поставить набор", text: "Правила набора будут работать в этих проектах с твоими правами. Своё в проектах останется.", button: "Поставить", fields: [
      { name: "portfolio", title: "Весь портфель сразу", options: [["", "нет, выберу проекты"], ...portfolios.map(entry => [entry.id, entry.title])] },
      { name: "projects", title: "Проекты", type: "checks", options: projects().filter(([key]) => !placed.includes(key)) }] });
    if (values && (values.projects.length || values.portfolio)) {
      told(await api("bundle_apply", { id: Number(id), projects: values.projects, ...(values.portfolio ? { portfolio: Number(values.portfolio) } : {}) }));
      changed();
    }
  },
  async "bundle-again"({ id, project }) {
    told(await api("bundle_apply", { id: Number(id), projects: [project] }));
    changed();
  },
  async "bundle-drop"({ id, project }) {
    const values = await ask({ title: `Снять с проекта «${projectTitle(project)}»?`, text: "Правила и шаблоны набора уйдут, его формы закроются. Поля и разделы останутся: в них данные.", button: "Снять", danger: true, fields: [{ name: "keep", title: "оставить правила, формы и шаблоны как свои", type: "flag" }] });
    if (values) {
      await api("bundle_drop", { id: Number(id), project, keep: values.keep });
      changed();
    }
  },
  async "bundle-rule"({ key }, { extra }) {
    const { content } = extra.bundle;
    const old = content.rules.find(rule => rule.key === key);
    const forms = content.forms.map(form => ({ id: `@form:${form.key}`, title: `${form.title} (из набора)` }));
    await editRule(old ? { ...old.spec, title: old.title, enabled: old.enabled } : {}, { forms, hint: "Правило набора работает в каждом проекте, где стоит набор: проекты здесь не выбирают.", keep: rule => {
      const { title, enabled, ...spec } = rule;
      const fresh = { key: old?.key, title, enabled, spec: { ...spec, projects: undefined } };
      saveContent(extra.bundle, { ...content, rules: old ? content.rules.map(entry => (entry === old ? fresh : entry)) : [...content.rules, fresh] }).catch(error => toast(error.message, { bad: true }));
    } });
  },
  "bundle-cut": ({ part, key }, { extra }) => saveContent(extra.bundle, { ...extra.bundle.content, [part]: extra.bundle.content[part].filter(entry => entry.key !== key) }),
  async "bundle-section"(_, { extra }) {
    const values = await ask({ title: "Раздел набора", fields: [{ name: "title", title: "Название", required: true }] });
    if (values) {
      await saveContent(extra.bundle, { ...extra.bundle.content, sections: [...extra.bundle.content.sections, { title: values.title }] });
    }
  },
  async "bundle-person"({ id, person }) {
    const values = person ? { person, level: "none" } : await ask({ title: "Кому открыть набор", fields: [{ name: "person", title: "Кто", options: state.start.people.filter(entry => entry.active && entry.role === "member").map(entry => [entry.id, entry.name]) },
      { name: "level", title: "Что может", options: [["use", "ставить на проекты"], ["edit", "и менять набор"]] }] });
    if (values) {
      await api("bundle_share", { id: Number(id), ...values });
      changed();
    }
  },
  async "bundle-link"() {
    await navigator.clipboard.writeText(location.href.replace(/\?again/, "")).then(() => toast("Ссылка на набор скопирована"), () => toast("Скопируй адрес из строки браузера"));
  },
  async "bundle-copy"({ id }) {
    const { id: fresh } = await api("bundle_copy", { id: Number(id) });
    toast("Это копия: в проектах она пока не стоит");
    location.hash = `#/bundle/${fresh}`;
  },
  async "bundle-restore"({ id, version }) {
    await api("bundle_restore", { id: Number(id), version: Number(version) });
    toast(`Версия ${version} в черновике. Выпусти её, чтобы она дошла до проектов`);
    location.hash = `#/bundle/${id}`;
    changed();
  },
  async "bundle-remove"({ id }) {
    if (await askSure("Удалить набор?", "Удаляется только набор, который нигде не стоит, вместе со всеми версиями.", "Удалить")) {
      await api("bundle_remove", { id: Number(id) });
      changed();
      location.hash = "#/bundles";
    }
  },
};
