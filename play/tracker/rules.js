// «Правила»: what the tracker does by itself. The list, the ready ones, the log, and one rule on a page of its own.
import { changed, partsOf } from "tracker/hooks";
import { ago, fullTime, html, icon, toast } from "tracker/base";
import { api, canEdit, label, personName, serviceAddress, state, vocabulary } from "tracker/api";
import { PRIORITY_LABEL } from "tracker/views";
import { ask, askSure, projectOptions, showOnce } from "tracker/dialogs";
import { editRule } from "tracker/rule_edit";
import { ABOUT_LABEL, branchText, EVENT_LABEL, EVENT_OF_ALL, eventText, isWorking, placeText, PLACE_LABEL, ruleText, stateMark, stepText, STEP_LABEL, SUBTASK_LABEL } from "tracker/rule_words";

const PARTS = [["", "Правила"], ["ready", "Готовые"], ["log", "Журнал"], ["mine", "Личные"]];
const OUTCOME = { done: "сработало", failed: "не вышло", stopped: "остановлено", skipped: "не подошло" };
const STOPPED = { limit: "дошло до предела срабатываний за час", circle: "правила запускают друг друга по кругу", depth: "слишком длинная цепочка правил", steps: "слишком много действий в цепочке", time: "цепочка работала слишком долго" };

export const ruleTabs = chosen => html`<div class="filters flat ru-tabs">${[...PARTS.map(([key, title]) => [`#/rules${key ? `?part=${key}` : ""}`, title, key]), ["#/templates", "Шаблоны", "templates"], ["#/bundles", "Наборы", "bundles"]]
  .map(([hash, title, key]) => html`<a class="chipbutton ${key === chosen ? "on" : ""}" href="${hash}">${title}</a>`)}</div>`;

// ---------------------------------------------------------------- the list

export async function loadRules({ filter }) {
  const { part = "", project = "", id, code, before, text = "" } = filter;
  if (part === "ready") {
    return { part, text, ready: (await api("rule_gallery", { search: text })).rules };
  }
  if (part === "log") {
    return { part, project, code, id, ...await api("rule_log", { ...(project ? { project } : {}), ...(code ? { code } : {}), ...(id ? { id: Number(id) } : {}), ...(before ? { before: Number(before) } : {}) }) };
  }
  const { rules } = await api("rules", { ...(project ? { project } : {}), ...(part === "mine" ? { about: "my" } : {}) });
  return { part, project, rules: part === "mine" ? rules : rules.filter(rule => rule.about !== "my") };
}

const toggleWord = rule => (isWorking(rule) ? "Выключить" : "Включить");

const ruleLine = rule => html`<div class="trashline ru-rule ${isWorking(rule) ? "" : "off"}"><a href="#/rule/${rule.id}"><b>${rule.title}</b></a>${stateMark(rule)}${rule.bundle ? html`<a class="ru-mark" href="#/bundle/${rule.bundle}">из набора</a>` : ""}
  <span class="muted">${placeText(rule)} · ${ruleText(rule)}</span>
  ${canEdit() ? html`<button type="button" class="ghost" data-act="rule-toggle" data-id="${rule.id}">${toggleWord(rule)}</button><a class="ghost" href="#/rule/${rule.id}">Открыть</a>` : ""}</div>`;

function listPart({ part, project, rules }) {
  const mine = part === "mine";
  return html`<section class="panelbox"><h3>${mine ? "Личные правила" : "Правила"}</h3>
    <p class="muted">${mine ? "Раскладывают и напоминают только по твоим записям. Другие их не видят." : "Когда что-то случилось и запись подходит, трекер делает действие сам. Каждое действие видно в истории записи."}</p>
    ${canEdit() ? html`<div class="actions">${mine ? "" : html`<button type="button" class="primary" data-act="rule-new">Новое правило</button>`}
      <button type="button" class="${mine ? "primary" : "ghost"}" data-act="rule-build" data-about="${mine ? "my" : "item"}" data-project="${project || ""}">Собрать по шагам</button>${partsOf("ruleButtons").map(part => part.view())}<a class="ghost" href="#/rules?part=ready">Взять готовое</a></div>` : ""}
    ${mine ? "" : html`<label class="fieldline ru-narrow"><span>Проект</span><select data-goto="#/rules?project=">${projectOptions(project, "Все проекты")}</select></label>`}
    ${rules.map(ruleLine)}${rules.length ? "" : html`<p class="muted">Правил пока нет.${canEdit() ? " Начни с готового: их можно поправить под себя." : ""}</p>`}</section>`;
}

function readyPart({ ready, text }) {
  const groups = Map.groupBy(ready, rule => rule.group);
  return html`<section class="panelbox"><h3>Готовые правила</h3><form class="inline ru-search" data-form="ready-search"><input name="text" type="search" value="${text}" placeholder="срок, метка, блокер" aria-label="Найти готовое правило">
    <button class="ghost">Найти</button></form>
    ${[...groups].map(([title, rules]) => html`<h4>${title}</h4><div class="ru-ready">${rules.map(rule => html`<div class="ru-card"><b>${rule.title}</b><span class="muted">${rule.text}</span>
      ${canEdit() ? html`<button type="button" class="ghost" data-act="rule-ready" data-id="${rule.id}">Взять</button>` : ""}</div>`)}</div>`)}
    ${ready.length ? "" : html`<p class="muted">Такого готового нет. Попробуй другое слово или собери по шагам.</p>`}</section>`;
}

// ---------------------------------------------------------------- the log

function stepLine(step) {
  const made = (step.made || []).map(code => (/^[A-Z]-\d+$/.test(code) && !/^[RG]-/.test(code) ? html` <a href="#/item/${code}">${code}</a>` : ""));
  return html`<li>${STEP_LABEL[step.do] || "правило"}${made}${step.error ? html`: <span class="bad">${step.error}</span>` : ""}${(step.said || []).length ? html`<span class="muted"> ${step.said.join("; ")}</span>` : ""}</li>`;
}

export const runLine = (run, withRule = true) => html`<li class="ru-run ${run.outcome}"><span class="ru-dot" aria-hidden="true"></span><div><b>${OUTCOME[run.outcome] || run.outcome}</b> <span class="muted" title="${fullTime(run.created)}">${ago(run.created)} · ${
  EVENT_OF_ALL[run.event] || run.event}${run.who ? ` · ${personName(run.who)}` : ""}</span>${withRule ? html` · <a href="#/rule/${run.rule}">${run.rule_title}</a>` : ""}
  ${run.item && run.title ? html`<div><a href="#/item/${run.item}">${run.item} ${run.title}</a></div>` : ""}
  ${run.detail.why ? html`<div class="bad">${STOPPED[run.detail.why] || run.detail.why}</div>` : ""}${run.detail.steps?.length ? html`<ul>${run.detail.steps.map(stepLine)}</ul>` : ""}</div></li>`;

function logPart({ runs, next, project, code, id }) {
  const query = new URLSearchParams(Object.entries({ part: "log", project, code, id, before: next }).filter(([, value]) => value));
  return html`<section class="panelbox"><h3>Журнал правил${code ? `: ${code}` : ""}</h3><p class="muted">Каждый раз, когда правило сработало, остановилось или не смогло.</p>
    <label class="fieldline ru-narrow"><span>Проект</span><select data-goto="#/rules?part=log&project=">${projectOptions(project, "Все проекты")}</select></label>
    ${runs.length ? html`<ul class="ru-log">${runs.map(run => runLine(run))}</ul>` : html`<p class="muted">Пока ничего не срабатывало.</p>`}${next ? html`<a class="ghost" href="#/rules?${query}">Раньше</a>` : ""}</section>`;
}

export function rulesView(extra) {
  return html`<div class="overview">${ruleTabs(extra.part)}${extra.part === "ready" ? readyPart(extra) : extra.part === "log" ? logPart(extra) : listPart(extra)}</div>`;
}

// ---------------------------------------------------------------- one rule

export async function loadRule({ id }) {
  return api("rule_show", { id: Number(id) });
}

function stepsPart({ when, branches, subtasks, chain, limit, button }) {
  return html`<section class="panelbox"><h3>Что делает</h3><div class="ru-flow"><div class="ru-node"><span class="muted">Когда</span>${when.map((event, index) => html`<div>${index ? "или " : ""}${eventText(event)}</div>`)}</div>
    ${branches.map((branch, index) => html`<div class="ru-node"><span class="muted">${branch.if ? index ? "Иначе если" : "Если" : branches.length > 1 ? "Иначе" : "Всегда"}</span>${
      branch.if ? html`<div>${branchText({ ...branch, do: [] }, 0, branches).replace(/^и /, "").replace(/: $/, "")}</div>` : ""}<ul>${branch.do.map(step => html`<li>${stepText(step)}</li>`)}</ul></div>`)}</div>
    <p class="muted">${SUBTASK_LABEL[subtasks]} · ${chain ? "может запускать другие правила" : "другие правила не запускает"} · до ${limit} раз в час${button ? ` · кнопка «${button.title}» ${PLACE_LABEL[button.place]}` : ""}</p></section>`;
}

function doorPart({ rule, door }) {
  if (!rule.when.some(event => event.on === "web")) {
    return "";
  }
  const isMine = rule.author === state.start.me.person;
  return html`<section class="panelbox"><h3>Адрес для другой программы</h3><p class="muted">Программа шлёт сюда POST с JSON, и правило срабатывает с твоими правами. Кто знает адрес, тот может его разбудить: до 60 раз в минуту.</p>
    ${door ? html`<p>Открыт ${ago(door.created)}, приходили ${door.total}${door.last_time ? `, последний раз ${ago(door.last_time)}` : ""}.</p>` : html`<p class="muted">Адрес ещё не открыт.</p>`}
    ${isMine ? html`<div class="actions"><button type="button" class="ghost" data-act="rule-door" data-id="${rule.id}">${door ? "Новый адрес вместо старого" : "Открыть адрес"}</button>
      ${door ? html`<button type="button" class="ghost danger" data-act="rule-door-close" data-id="${rule.id}">Закрыть адрес</button>` : ""}</div>` : html`<p class="muted">Адрес открывает хозяин правила.</p>`}</section>`;
}

const offerPart = rule => (rule.offered_to && rule.offered_to === state.start.me.person ? html`<section class="panelbox ru-offer"><h3>Тебе передают это правило</h3><p>Если возьмёшь, оно будет работать с твоими правами.</p>
  <div class="actions"><button type="button" class="primary" data-act="rule-answer" data-id="${rule.id}" data-yes="1">Беру</button><button type="button" class="ghost" data-act="rule-answer" data-id="${rule.id}">Не беру</button></div></section>` : "");

const brokenPart = rule => (rule.broken ? html`<section class="panelbox ru-broken"><h3>Правило сломано и выключено</h3><p>${rule.broken}</p><p class="muted">Поправь его или включи снова, если причина ушла.</p></section>` : "");

export function rulePage(extra) {
  const { rule, versions, runs } = extra;
  const may = rule.can_change;
  return html`<div class="overview">${ruleTabs(rule.about === "my" ? "mine" : "")}${offerPart(rule)}${brokenPart(rule)}
    <section class="panelbox"><div class="ru-head"><h2>${rule.title}</h2>${stateMark(rule)}</div>
      <p class="muted">${ABOUT_LABEL[rule.about]} · ${placeText(rule)} · ${rule.author ? `работает с правами: ${personName(rule.author)}` : "старое правило студии, работает как раньше"}</p>
      ${rule.bundle ? html`<p class="muted">Из <a href="#/bundle/${rule.bundle}">набора</a>: менять его надо там, пауза остаётся своей.</p>` : ""}${rule.offered_to ? html`<p class="muted">Предложено: ${personName(rule.offered_to)}. Ответа пока нет.</p>` : ""}
      ${may ? html`<div class="actions">${rule.bundle ? "" : html`<button type="button" class="primary" data-act="rule-edit" data-id="${rule.id}">Изменить</button>`}<button type="button" class="ghost" data-act="rule-toggle" data-id="${rule.id}">${toggleWord(rule)}</button>
        ${isWorking(rule) ? html`<button type="button" class="ghost" data-act="rule-pause" data-id="${rule.id}">Пауза до дня…</button>` : ""}<button type="button" class="ghost" data-act="rule-try" data-id="${rule.id}">Проверить на записи</button></div>
        <details class="ru-more"><summary>Ещё</summary><div class="actions"><button type="button" class="ghost" data-act="rule-copy" data-id="${rule.id}">Копировать</button>
        ${rule.about === "my" ? "" : html`<button type="button" class="ghost" data-act="rule-give" data-id="${rule.id}">Передать другому</button>`}
        ${rule.bundle ? "" : html`<button type="button" class="ghost danger" data-act="rule-remove" data-id="${rule.id}">Удалить</button>`}</div></details>` : ""}</section>
    ${stepsPart(rule)}${may ? doorPart(extra) : ""}${partsOf("aboutRule").map(part => part.view(rule))}
    <section class="panelbox"><h3>Последние срабатывания</h3>${runs.length ? html`<ul class="ru-log">${runs.map(run => runLine(run, false))}</ul><a class="ghost" href="#/rules?part=log&id=${rule.id}">Весь журнал</a>`
      : html`<p class="muted">Ещё ни разу не сработало.</p>`}</section>
    ${versions.length > 1 ? html`<section class="panelbox"><h3>Прошлые версии</h3>${versions.map(version => html`<div class="linkline"><span class="grow">${version.version}. ${version.title} <span class="muted">${version.author}, ${ago(version.created)}</span></span>
      <button type="button" class="ghost small" data-act="rule-version" data-id="${rule.id}" data-version="${version.version}">Посмотреть</button></div>`)}</section>` : ""}</div>`;
}

// ---------------------------------------------------------------- the quick window: one event, a few conditions, a few actions

export async function askRule() {
  const any = ["", "любой"];
  const { goals } = await api("goals");
  const ownNumber = goals.filter(goal => goal.measure === "manual").map(goal => [goal.id, goal.title]);
  const answer = await ask({ title: "Новое правило", button: "Создать", text: "Одно событие и пара действий. Несколько событий, ветки, расписание и остальное: «Собрать по шагам».", fields: [
    { name: "title", title: "Название", required: true },
    { name: "project", title: "Проект", options: [["", "все проекты"], ...state.start.projects.map(project => [project.key, project.title])] },
    { name: "event", title: "Когда", options: Object.entries(EVENT_LABEL) },
    { name: "if_type", title: "И тип", options: [any, ...Object.entries(vocabulary().types)] },
    { name: "if_priority", title: "И приоритет", options: [any, ...vocabulary().priorities.map(name => [name, PRIORITY_LABEL[name]])] },
    { name: "if_status", title: "И статус", options: [any, ...[...new Set([...vocabulary().work_statuses, ...vocabulary().idea_statuses])].map(name => [name, label(name)])] },
    { name: "if_tag", title: "И метка" }, { name: "if_text", title: "И в тексте есть слово" },
    { name: "set_assignee", title: "Назначить", options: [["", "не менять"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name]),
      ...state.start.agents.map(agent => [agent, personName(agent)])] },
    { name: "set_status", title: "Поставить статус", options: [["", "не менять"], ...vocabulary().work_statuses.filter(name => !["done", "duplicate"].includes(name)).map(name => [name, label(name)])] },
    { name: "set_priority", title: "Поставить приоритет", options: [["", "не менять"], ...vocabulary().priorities.map(name => [name, PRIORITY_LABEL[name]])] },
    { name: "comment", title: "Написать комментарий" }, { name: "subtasks", title: "Добавить подзадачи", type: "area", rows: 2, hint: "По одной на строке" },
    { name: "add_tags", title: "Добавить метки", hint: "Через запятую" }, { name: "add_projects", title: "Показать и в проектах", hint: "Через запятую" },
    ...(ownNumber.length ? [{ name: "goal", title: "Прибавить к числу цели", options: [["", "не трогать"], ...ownNumber] },
      { name: "goal_add", title: "Сколько прибавить", type: "number", value: 1 }] : []),
    { name: "notify", title: "Позвать", type: "checks", options: state.start.people.filter(person => person.active).map(person => [person.id, person.name]) }] });
  if (!answer) {
    return null;
  }
  const pick = prefix => Object.fromEntries(Object.entries(answer).filter(([name, value]) => name.startsWith(prefix) && value).map(([name, value]) => [name.slice(prefix.length), value]));
  const set = pick("set_");
  const listOf = (text, sign) => text.split(sign).map(entry => entry.trim()).filter(Boolean);
  const lists = { subtasks: listOf(answer.subtasks, "\n"), add_tags: listOf(answer.add_tags, ","), add_projects: listOf(answer.add_projects, ","), notify: answer.notify };
  return { title: answer.title, project: answer.project, event: answer.event, condition: pick("if_"),
    action: { ...(Object.keys(set).length ? { set } : {}), ...(answer.comment ? { comment: answer.comment } : {}),
      ...(answer.goal ? { goal: { id: Number(answer.goal), add: Number(answer.goal_add) || 1 } } : {}),
      ...Object.fromEntries(Object.entries(lists).filter(([, list]) => list.length)) } };
}

// ---------------------------------------------------------------- actions

const goTo = id => {
  location.hash = `#/rule/${id}`;
};
const known = async id => (await api("rule_show", { id: Number(id) })).rule;

async function edited(given, more) {
  const id = await editRule(given, more);
  if (id) {
    changed();
    goTo(id);
  }
}

async function tryRule({ id }) {
  const values = await ask({ title: "Проверить на записи", text: "Ничего не изменится: правило только скажет, подошла бы ему эта запись.", button: "Проверить", fields: [{ name: "code", title: "Номер записи", required: true, hint: "Например T-12" }] });
  if (!values) {
    return;
  }
  const answer = await api("rule_try", { id: Number(id), code: values.code.toUpperCase() });
  const why = answer.why?.author || (answer.why?.scope ? "Запись не из того места, где работает правило" : (answer.whys || []).filter(Boolean).map(reason => (reason.field ? `сейчас там «${reason.now || "пусто"}»` : "не подходит условие")).join("; "));
  await ask({ title: answer.fits ? "Подходит" : "Не подходит", text: answer.fits ? `Сделало бы: ${answer.steps.map(stepText).join(", ")}` : why, button: "Понятно" });
}

export const RULE_ACTIONS = {
  async "rule-new"() {
    const rule = await askRule();
    if (rule) {
      await api("rule_save", rule);
      changed();
    }
  },
  "rule-build": ({ about, project }) => edited({ about, ...(project ? { projects: [project] } : {}) }),
  async "rule-ready"({ id }) {
    const { rules } = await api("rule_gallery", {});
    const ready = rules.find(entry => entry.id === id);
    await edited({ ...ready.rule, title: ready.title }, { hint: `${ready.text}${ready.ask ? ` Осталось выбрать: ${Object.values(ready.ask).join(", ").toLowerCase()}.` : ""} Выбери проекты и сохрани.` });
  },
  "rule-edit": async ({ id }) => edited(await known(id)),
  async "rule-toggle"({ id }, { extra }) {
    const rule = extra.rule || extra.rules.find(entry => entry.id === Number(id));
    await api("rule_switch", { id: Number(id), on: !isWorking(rule) });
    changed();
  },
  async "rule-pause"({ id }) {
    const values = await ask({ title: "Пауза", text: "Правило отдохнёт и в этот день включится само.", button: "Поставить на паузу", fields: [{ name: "until", title: "До какого дня", type: "date", required: true }] });
    if (values) {
      await api("rule_switch", { id: Number(id), on: false, until: values.until });
      changed();
    }
  },
  "rule-try": tryRule,
  async "rule-copy"({ id }) {
    const values = await ask({ title: "Копия правила", text: "Копия выключена и работает с твоими правами. Ничего не выбрано = копия там же.", button: "Копировать", fields: [{ name: "projects", title: "В какие проекты", type: "checks",
      options: state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]) }] });
    if (values) {
      const { ids } = await api("rule_copy", { id: Number(id), projects: values.projects });
      toast(`Копий: ${ids.length}. Включи, когда проверишь`);
      changed();
      goTo(ids[0]);
    }
  },
  async "rule-give"({ id }) {
    const values = await ask({ title: "Передать правило", text: "Когда человек согласится, правило будет работать с его правами. До ответа всё остаётся как есть.", button: "Предложить",
      fields: [{ name: "person", title: "Кому", options: state.start.people.filter(person => person.active && ["owner", "member"].includes(person.role)).map(person => [person.id, person.name]) }] });
    if (values) {
      await api("rule_give", { id: Number(id), person: values.person });
      changed();
    }
  },
  async "rule-answer"({ id, yes }) {
    await api("rule_take", { id: Number(id), yes: !!yes });
    toast(yes ? "Теперь это твоё правило" : "Правило осталось у прежнего хозяина");
    changed();
  },
  async "rule-door"({ id }) {
    const { path } = await api("rule_door", { id: Number(id) });
    showOnce("Адрес для другой программы", "Показан один раз. Шли сюда POST с JSON. Не выкладывай адрес туда, где его увидят чужие.", serviceAddress(path));
    changed();
  },
  async "rule-door-close"({ id }) {
    if (await askSure("Закрыть адрес?", "Программы больше не смогут разбудить это правило.", "Закрыть")) {
      await api("rule_door", { id: Number(id), remove: true });
      changed();
    }
  },
  async "rule-version"({ id, version }) {
    const { version: old } = await api("rule_version", { id: Number(id), version: Number(version) });
    const isWanted = await ask({ title: `Версия ${version}: ${old.title}`, text: ruleText({ ...old.spec }), button: "Вернуть эту версию" });
    if (isWanted) {
      await api("rule_restore", { id: Number(id), version: Number(version) });
      toast("Версия возвращена");
      changed();
    }
  },
  async "rule-remove"({ id }) {
    if (await askSure("Удалить правило?", "Вместе с ним уйдёт его журнал. Записи не изменятся.", "Удалить")) {
      await api("rule_remove", { id: Number(id) });
      changed();
      location.hash = "#/rules";
    }
  },
  async "rule-press"({ id, codes = "", project = "" }) {
    const list = codes ? codes.split(",") : [...state.selected];
    const answer = await api("rule_press", { id: Number(id), ...(list.length ? { codes: list } : {}), ...(project ? { project } : {}) });
    toast(`${answer.done ? "Готово" : "Правило не подошло"}${answer.done > 1 ? `: ${answer.done}` : ""}${answer.skipped && answer.done ? `, не подошло: ${answer.skipped}` : ""}${answer.failed ? `, не вышло: ${answer.failed}. Причина в журнале` : ""}`, { bad: !!answer.failed });
    changed();
  },
};

export const RULE_FORMS = {
  "ready-search"(form) {
    location.hash = `#/rules?part=ready&text=${encodeURIComponent(form.elements.text.value.trim())}`;
  },
};

// ---------------------------------------------------------------- buttons of rules on a card, over a project, for the chosen records

const buttonsFor = (project, place) => (canEdit() ? (state.start.rule_buttons || []).filter(entry => (place === "bulk" ? entry.about !== "project" : [place, "both"].includes(entry.place))
  && (!entry.projects.length || entry.projects.includes(project)) && (place === "project" || entry.about !== "project")) : []);

export function cardRuleButtons({ item }) {
  const mine = buttonsFor(item.project, "card").filter(entry => entry.about !== "my" || item.assignee === state.start.me.person);
  return mine.length && !item.trashed ? html`<div class="actions ru-buttons">${mine.map(entry => html`<button type="button" class="ghost ru-press" data-card="rule-press"
    data-id="${entry.id}">${icon(entry.icon, 16)} ${entry.title}</button>`)}</div>` : "";
}

export const cardLogLink = item => (canEdit() ? html`<a class="ghost" href="#/rules?part=log&code=${item.code}">Журнал правил</a>` : "");

// The bar of the chosen records does not know the project, the address does.
const projectHere = () => decodeURIComponent(location.hash.match(/^#\/project\/([^/?]+)/)?.[1] || "");
export const bulkRuleButtons = () => html`${buttonsFor(projectHere(), "bulk").map(entry => html`<button type="button" class="ghost ru-press" data-act="rule-press" data-id="${entry.id}">${icon(entry.icon, 16)} ${entry.title}</button>`)}`;

export const projectRuleButtons = project => html`${(state.start.rule_buttons || []).filter(entry => canEdit() && ["project"].includes(entry.about) && entry.projects.includes(project)).map(entry => html`<button type="button" class="ghost ru-press" data-act="rule-press"
  data-id="${entry.id}" data-project="${project}">${icon(entry.icon, 16)} ${entry.title}</button>`)}`;

export const ruleTitle = extra => extra?.rule?.title || "Правило";
export const projectRulesLink = project => html`<a class="ghost" href="#/rules?project=${encodeURIComponent(project.key)}">${icon("rules", 16)} Правила</a>`;
