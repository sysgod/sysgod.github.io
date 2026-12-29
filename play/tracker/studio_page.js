// Parts of «Управление» about the studio itself: numbers, announcements, its look, what newcomers and new projects get, everything with its
// owner. Server: core/studio_admin.mjs and the rules in core/account_base.mjs.
import { changed } from "tracker/hooks";
import { ago, html, icon, isoDate, plural, raw, shortDate, toast } from "tracker/base";
import { api, projectTitle, state } from "tracker/api";
import { ask, askSure, option } from "tracker/dialogs";
import { secure } from "tracker/account";
import { viewTitles } from "tracker/project_access";
import { ROLE_TITLE, find, freshWorkers, lineOf, nameOf, thenChanged } from "tracker/access_kit";

// Rules of the owner. The server asks once more when the change would shut the owner out.
export async function saveRules(rules, form = null) {
  try {
    await secure("studio_rules_set", { rules });
  } catch (error) {
    if (!error.data?.ask_sure) {
      throw error;
    }
    if (!await askSure("Ты закроешь вход себе", error.message, "Да, закрыть")) {
      delete form?.dataset.sent;
      return false;
    }
    await secure("studio_rules_set", { rules, sure: true });
  }
  toast("Сохранено");
  changed();
  return true;
}

// ---------------------------------------------------------------- numbers

const megabytes = bytes => `${(bytes / 1048576).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МБ`;

function numbersPart({ days, totals, per_day: perDay, here, week, people, silent }) {
  const most = Math.max(1, ...perDay.map(row => row.people));
  const tiles = [[`${here} из ${people}`, `заходили за ${days} дней`], [week, "заходили за 7 дней"], [totals.open, "открытых записей"],
    [totals.added, "завели за это время"],
    [totals.closed, "закрыли за это время"], [totals.projects, `проектов, закрытых: ${totals.closed_projects}`], [totals.teams, "групп"],
      [totals.rules, "правил включено"],
    [totals.forms, "форм включено"], [totals.goals, "целей в работе"], [totals.portfolios, "портфелей"], [totals.links, "ссылок наружу"],
      [megabytes(totals.file_bytes), "файлов"]];
  return html`<div class="filters flat">${[7, 30, 90].map(count => html`<a class="chipbutton ${count === days ? "on"
    : ""}" href="#/admin?part=numbers&days=${count}">${count} дней</a>`)}</div>
    <div class="numbers">${tiles.map(([number, title]) => html`<div class="number"><b>${number}</b><span>${title}</span></div>`)}</div>
    <section class="panelbox"><h3>Сколько людей было в день</h3>${perDay.length ? html`<div class="bars">${perDay.map(row =>
      html`<i style="height:${Math.round(row.people / most * 100)}%"
      title="${shortDate(row.day)}: людей ${row.people}, действий ${row.actions}"></i>`)}</div>`
        : html`<p class="muted">Действий за это время не было.</p>`}</section>
    <section class="panelbox"><h3>Кто молчит</h3>${silent.length
      ? silent.map(person => lineOf(html`<b>${person.name}</b> <span class="muted">${ROLE_TITLE[person.role]}, ${person.seen
      ? `последний раз ${ago(person.seen)}` : "ещё не входил"}</span>`)) : html`<p class="muted">За ${days} дней были все.</p>`}</section>`;
}

// ---------------------------------------------------------------- announcements

const audienceOptions = ({ teams, divisions }) => [["", "вся студия"], ...divisions.map(division => [division.id,
  `отдел «${division.name}»`]), ...teams.map(team => [team.id,
  `группа «${team.name}»`])];

function announcePart(extra) {
  const names = Object.fromEntries(audienceOptions(extra));
  const today = isoDate(new Date());
  return html`<section class="panelbox"><h3>Объявления полосой сверху</h3>${extra.announcements.length ? extra.announcements.map(row =>
    lineOf(html`<b>${row.text}</b><br><span
    class="muted">${shortDate(row.from_date)} – ${shortDate(row.to_date)}${row.to_date < today ? ", уже прошло" : row.from_date > today
      ? ", ещё не началось" : ", видно сейчас"},
    ${names[row.audience] || "кому: группы больше нет"}, закрыли: ${row.closed}</span>`, [["announce-edit", "Изменить", { id: row.id }],
      ["announce-remove", "Убрать", { id: row.id },
    "ghost danger"]])) : html`<p class="muted">Объявлений нет.</p>`}<button type="button" class="primary"
      data-act="announce-edit">${icon("plus", 16)} Объявить</button></section>`;
}

// ---------------------------------------------------------------- name, sign, colour

const lookPart = ({ rules: { look } }) => html`<form class="panelbox" data-form="studio-look"><h3>Имя, знак и цвет студии</h3><label
  class="fieldline"><span>Имя вместо
  «Трекер»</span><input name="name" maxlength="30" value="${look.name}" placeholder="Трекер"></label><label
    class="fieldline"><span>Знак</span><input name="sign" maxlength="8" value="${look.sign}"
  placeholder="один знак, например 🚂"></label><label class="flag"><input type="checkbox" name="has_color" ${look.color ? raw("checked")
    : ""}> Свой цвет меню и кнопок</label><label
  class="fieldline"><span>Цвет</span><input type="color" name="color" value="${look.color ||
    "#1f6fc9"}"></label><button class="primary">Сохранить</button></form>`;

// ---------------------------------------------------------------- newcomers; what new things are born with; parts that are switched off

const stepLines = steps => steps.map(step => `${step.title}${step.link ? ` | ${step.link}` : ""}`).join("\n");
const checkLine = (name, value, title, isOn) => html`<label class="flag"><input type="checkbox" name="${name}" value="${value}" ${isOn
  ? raw("checked") : ""}> ${title}</label>`;

const newcomersPart = ({ rules: { newcomer }, teams, roles }) => html`<form class="panelbox" data-form="studio-newcomer"><h3>Новый
  человек</h3><p class="muted">Получает это при первом входе.
  На тех, кто уже здесь, не действует.</p><label class="fieldline"><span>Роль</span><select name="role">${[["", "без роли"],
    ...roles.map(role => [role.id, role.title])].map(([id, title]) =>
  option(id, title, newcomer.role))}</select></label>
  <fieldset class="fieldline checks"><legend>Сразу в группах</legend>${teams.filter(team => team.source
    === "hand").map(team => checkLine("groups", team.id, team.name,
  newcomer.groups.includes(team.id)))}</fieldset>
  <fieldset class="fieldline checks"><legend>Показать проекты</legend><div class="checkrow">${state.start.projects.filter(project =>
    project.status === "active").map(project => checkLine("projects",
  project.key, project.title, newcomer.projects.includes(project.key)))}</div></fieldset>
  <label class="fieldline"><span>Первые шаги, по одному на строке</span><textarea name="steps" rows="4"
        placeholder="Заполни карточку | #/account?part=card">${stepLines(newcomer.steps)}</textarea>
  <small>После черты ссылка: https://... или #/страница. Без черты просто слова</small></label><button
    class="primary">Сохранить</button></form>`;

export const FEATURES = [["forms_out", "Формы, которые открываются без входа"], ["links", "Ссылки наружу: проекты и сроки без входа"],
  ["files", "Вложения"], ["file_links", "Ссылки среди вложений записи"], ["codex", "Картинки у Codex"],
  ["webhooks", "Новости другим программам"], ["assistant", "Мурка, помощница с ИИ"], ["recordings", "Запись встреч и голоса"]];

function defaultsPart({ rules }) {
  const { new_projects: projects, new_things: things, features_off: off } = rules;
  const choice = (name, title, chosen, options) => html`<label class="fieldline"><span>${title}</span><select
    name="${name}">${options.map(([value, words]) => option(value, words, chosen))}</select></label>`;
  const access = [["open", "видит вся студия"], ["closed", "закрыт, видит автор"]];
  return html`<form class="panelbox" data-form="studio-defaults"><h3>С чем рождается новое</h3>${choice("access", "Новый проект",
    projects.access, access)}
    ${choice("level", "Что студия может в новом проекте", projects.level, [["edit", "менять записи"], ["comment", "комментировать"],
      ["view", "только смотреть"]])}
    ${choice("portfolio", "Новый портфель", things.portfolio, access)}${choice("goal", "Новая цель", things.goal,
      [["open", "видит вся студия"], ["closed", "закрыта, видит автор"]])}
    <fieldset class="fieldline checks"><legend>Какие виды показывать в новом проекте. Без отметок: все</legend><div
      class="checkrow">${viewTitles().map(([name, title]) =>
    checkLine("views", name, title, projects.views.includes(name)))}</div></fieldset><button class="primary">Сохранить</button></form>
    <form class="panelbox" data-form="studio-features"><h3>Что включено в студии</h3>${FEATURES.map(([name, title]) => checkLine("on",
      name, title, !off.includes(name)))}<p class="muted">Выключенное
    перестаёт работать у всех сразу, сделанное раньше не удаляется.</p><button class="primary">Сохранить</button></form>`;
}

// ---------------------------------------------------------------- everything with its owner

const KINDS = [["project", "Проекты"], ["portfolio", "Портфели"], ["goal", "Цели"], ["form", "Формы"], ["rule", "Правила"]];
const STATES = { project: [["active", "идёт"], ["archived", "в архиве"], ["template", "шаблон"]], goal: [["active", "идёт"], ["closed",
  "закончена"]],
  form: [["on", "включена"], ["off", "выключена"]], rule: [["on", "включено"], ["off", "выключено"]], portfolio: [] };
const thingHash = (kind, row) => (kind === "project" ? `#/project/${encodeURIComponent(row.id)}/overview` : kind === "portfolio"
  ? `#/portfolio?id=${row.id}` : kind === "goal" ? "#/goals"
  : `#/project/${encodeURIComponent(row.project)}/overview`);

function inventoryPart({ rows, kind, no_owner: noOwner }) {
  const states = Object.fromEntries(STATES[kind]);
  const link = (name, isLost) => `#/admin?part=inventory&kind=${name}${isLost ? "&lost=1" : ""}`;
  return html`<div class="filters flat">${KINDS.map(([name, title]) => html`<a class="chipbutton ${name === kind ? "on"
    : ""}" href="${link(name, noOwner)}">${title}</a>`)}${kind === "rule" ? ""
    : html`<a class="chipbutton ${noOwner ? "on" : ""}" href="${link(kind, !noOwner)}">Только без хозяина</a>`}</div>
    <form class="panelbox" data-form="inventory" data-kind="${kind}">${rows.length
      ? rows.map(row => html`<div class="linkline accessentry"><label class="flag grow"><input type="checkbox" name="id"
      value="${row.id}"><span><a href="${thingHash(kind, row)}">${row.access === "closed" ? icon("lock", 14) : ""} <b>${row.title ||
        row.id}</b></a> <span class="muted">${row.project
      ? `${projectTitle(row.project)}, ` : ""}${row.owner ? nameOf(row.owner) : "хозяина нет"}${row.status ? `, ${states[row.status] ||
      row.status}` : ""}${row.updated ? `, ${ago(row.updated)}` : ""}${row
      .count ? `, ${kind === "portfolio" ? "проектов" : "записей"}: ${row.count}` : ""}</span></span></label>${row.is_lost
        ? html`<button type="button" class="ghost small" data-act="thing-claim"
      data-kind="${kind}" data-id="${row.id}">Взять себе</button>` : ""}</div>`) : html`<p class="muted">Здесь пусто.</p>`}
    ${rows.length ? html`<button class="primary">Изменить отмеченные</button>` : ""}</form>`;
}

// ---------------------------------------------------------------- the studio chat

const SOURCES = { tracker: "трекер", wiki: "документы", boards: "доски" };

function chatPart({ on: isOn, messages, most_in_hour: most }) {
  return html`<section class="panelbox"><h3>Чат студии</h3><p>${isOn
    ? `Правила, кнопки и проекты пишут в чат через Мурку, до ${most} сообщений в час.`
    : "Сейчас сервисы в чат не пишут. Включи, и правила, кнопки и проекты смогут слать туда сообщения через Мурку."}</p>
    <button type="button" class="${isOn ? "ghost" : "primary"}" data-act="chat-switch" data-on="${isOn ? "" : "1"}">${isOn
      ? "Выключить" : "Включить"}</button></section>
    ${messages.length ? html`<section class="panelbox"><h3>Последние сообщения</h3>${messages.map(row => lineOf(html`${row.text}<br><span
      class="muted">${row.person}, ${SOURCES[row.source]}, ${ago(row.created)}${row.sent ? "" : row.dropped ? ", не отправлено"
        : ", в пути"}</span>`))}</section>` : ""}`;
}

export const STUDIO_PARTS = {
  chat: { title: "Чат студии", load: () => api("chat_out"), view: chatPart },
  numbers: { title: "Числа", rights: ["people"], load: ({ days }) => api("studio_numbers", { days: Number(days) || 30 }),
    view: numbersPart },
  announce: { title: "Объявления", load: async () => ({ ...await api("teams"), ...await api("announcements") }), view: announcePart },
  look: { title: "Имя и цвет", load: () => api("studio_rules"), view: lookPart },
  newcomers: { title: "Новые люди", load: async () => ({ ...await api("teams"), ...await api("roles"), ...await api("studio_rules") }),
    view: newcomersPart },
  defaults: { title: "Новое и включённое", load: () => api("studio_rules"), view: defaultsPart },
  inventory: { title: "Всё с хозяином", view: inventoryPart, async load({ kind = "project", lost = "" }) {
    const known = KINDS.some(([name]) => name === kind) ? kind : "project";
    return { ...await api("inventory", { kind: known, ...(lost && known !== "rule" ? { no_owner: true } : {}) }), kind: known,
      no_owner: !!lost && known !== "rule" };
  } },
};

export const STUDIO_ACTIONS = {
  "chat-switch": thenChanged(async ({ on }) => (!on || await askSure("Писать в чат студии?",
    "Сообщения правил, кнопок и проектов увидят все в чате. Выключить можно здесь же.", "Включить")
    ? api("chat_out_set", { on: !!on }) : false)),
  "announce-edit": thenChanged(async ({ id }, { extra }) => {
    const row = find(extra.announcements, id);
    const values = await ask({ title: row ? "Объявление" : "Новое объявление", button: row ? "Сохранить" : "Объявить",
      fields: [{ name: "text", title: "Слова", type: "area", rows: 2, required: true,
      value: row?.text, hint: "До 200 знаков" }, { name: "link", title: "Ссылка", value: row?.link,
        hint: "https://... или #/страница, можно без неё" }, { name: "link_title",
      title: "Слова на ссылке", value: row?.link_title }, { name: "from_date", title: "С какого дня", type: "date", value: row?.from_date
        || isoDate(new Date()) }, { name: "to_date",
      title: "По какой день", type: "date", required: true, value: row?.to_date || isoDate(new Date(Date.now() + 7 * 86400000)) },
        { name: "audience", title: "Кому", value: row?.audience,
      options: audienceOptions(extra) }] });
    return values ? api("announce_save", { ...(row ? { id: Number(id) } : {}), ...values }) : false;
  }),
  "announce-remove": thenChanged(async ({ id }) => await askSure("Убрать объявление?", "Оно исчезнет у всех.", "Убрать")
    ? api("announce_remove", { id: Number(id) }) : false),
  "thing-claim": thenChanged(async ({ kind, id }) => {
    await api("claim", { kind, id });
    toast("Теперь это ведёшь ты");
  }),
};

function readSteps(text) {
  return text.split("\n").map(line => line.trim()).filter(Boolean).map(line => {
    const [title, link = ""] = line.split("|").map(part => part.trim());
    return { title, link };
  });
}

export const STUDIO_FORMS = {
  "studio-look": form => saveRules({ look: { name: form.elements.name.value.trim(), sign: form.elements.sign.value.trim(),
    color: form.elements.has_color.checked ? form.elements.color.value : "" } }),
  "studio-newcomer"(form) {
    const data = new FormData(form);
    return saveRules({ newcomer: { role: data.get("role"), groups: data.getAll("groups"), projects: data.getAll("projects"),
      steps: readSteps(data.get("steps")) } });
  },
  "studio-defaults"(form) {
    const data = new FormData(form);
    return saveRules({ new_projects: { access: data.get("access"), level: data.get("level"), views: data.getAll("views") }, new_things: {
      portfolio: data.get("portfolio"), goal: data.get("goal") } });
  },
  "studio-features"(form) {
    const chosen = new FormData(form).getAll("on");
    return saveRules({ features_off: FEATURES.map(([name]) => name).filter(name => !chosen.includes(name)) });
  },
  async inventory(form) {
    const { kind } = form.dataset;
    const ids = new FormData(form).getAll("id");
    if (!ids.length) {
      throw new Error("Сначала отметь, что изменить");
    }
    const fields = [...(kind === "rule" ? [] : [{ name: "owner", title: "Новый хозяин", options: [["", "не менять"],
      ...(await freshWorkers()).map(person => [person.id, person.name])] }]),
      ...(STATES[kind].length ? [{ name: "status", title: "Состояние", options: [["", "не менять"], ...STATES[kind].filter(([name]) => name
        !== "template")] }] : [])];
    const values = await ask({ title: `Изменить: ${plural(ids.length, "строка", "строки", "строк")}`, fields });
    const chosen = Object.entries(values || {}).filter(([, value]) => value);
    delete form.dataset.sent;
    if (chosen.length) {
      const { changed: count } = await api("inventory_set", { kind, ids, ...Object.fromEntries(chosen) });
      toast(`Изменено: ${count}`);
      changed();
    }
  },
};
