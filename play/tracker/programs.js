// Programs: my keys, programs I let in, asking the owner about one, the owner's list, and the page where a person lets a program in
// (#/allow). Server: core/programs.mjs.
import { ago, html, icon, isoDate, raw, shortDate, toast } from "tracker/base";
import { api, isOwner } from "tracker/api";
import { ask, askSure, showOnce } from "tracker/dialogs";
import { secure } from "tracker/account";
import { find, lineOf, nameOf, thenChanged } from "tracker/access_kit";
import { saveRules } from "tracker/studio_page";

// The words of the rights come from the server with my_keys; these are the same ones in short, for a line of a list.
const SCOPE = { read: "читает", personal: "видит «Мои»", comment: "комментирует", write: "меняет записи", delete: "убирает в корзину" };
const scopesLine = scopes => (scopes.length ? scopes.map(scope => SCOPE[scope] || scope).join(", ") : "всё, что может агент");
const dayOf = time => shortDate(isoDate(new Date(time)));
const usedLine = row => `${row.last_used ? `работал ${ago(row.last_used)}` : "ещё не работал"}${row.expires ? `, до ${dayOf(row.expires)}`
  : ""}`;
const askScopes = (value = ["read"]) => ({ name: "scopes", title: "Что ему можно", type: "checks", options: [["read",
  "Читать записи, проекты и цели, которые видишь ты"],
  ["personal", "Читать твои входящие, письма и «Мои»"], ["comment", "Писать комментарии"], ["write", "Заводить и менять записи"],
    ["delete", "Убирать записи в корзину"]], value });
const askDays = most => ({ name: "days", title: "Сколько дней живёт", type: "number", value: 90, hint: `От 1 до ${most}` });
const readKey = values => ({ ...values, days: Number(values.days) });
const APP_STATE = { asked: "ждёт решения", allowed: "разрешена", blocked: "запрещена" };

// ---------------------------------------------------------------- «Мой вход», «Программы»

export const loadMyPrograms = async () => ({ ...await api("my_keys"), ...await api("apps") });

export function myPrograms({ keys, apps, may_make: mayMake }) {
  const connected = keys.filter(key => key.app);
  const own = keys.filter(key => !key.app);
  return html`<section class="panelbox"><h3>Мои ключи</h3><p class="muted">Ключ пускает твою программу от твоего имени, только с выбранными
    правами и до выбранного дня.</p>
    ${own.map(key => lineOf(html`<b>${key.title}</b><br><span class="muted">${scopesLine(key.scopes)}, ${usedLine(key)}</span>`,
      [["my-key-close", "Закрыть", { id: key.id },
    "ghost danger"]]))}${mayMake ? html`<button type="button" class="primary" data-act="my-key-make">${icon("plus",
      16)} Новый ключ</button>` : html`<p class="muted">Делать ключи себе
    разрешает владелец.</p>`}</section>
    <section class="panelbox"><h3>Программы, которым я открыл трекер</h3>${connected.length
      ? connected.map(key => lineOf(html`<b>${key.title}</b><br><span
    class="muted">${scopesLine(key.scopes)}, ${usedLine(key)}</span>`, [["my-key-close", "Отключить", { id: key.id }, "ghost danger"]]))
      : html`<p class="muted">Таких нет.</p>`}</section>
    <section class="panelbox"><h3>Программы студии</h3>${apps.length
      ? apps.map(app => lineOf(html`<b>${app.title}</b> <span class="mark">${APP_STATE[app.state]}</span><br><span
    class="muted">${scopesLine(app.scopes)}</span>`)) : html`<p class="muted">Студия пока не знает ни одной.</p>`}${isOwner() ? ""
      : html`<button type="button" class="ghost"
    data-act="app-ask">Попросить разрешить программу</button>`}</section>`;
}

// ---------------------------------------------------------------- «Управление», «Программы»

function programsPart({ programs, apps, rules }) {
  return html`<section class="panelbox"><h3>Учётные записи программ</h3><p class="muted">У программы своё имя, свой ключ и свои права.
    Закрытый проект ей открывают, как человеку.</p>
    ${programs.map(program => lineOf(html`<b>${program.name}</b> <span class="muted">${program.active ? ""
      : "остановлена, "}${program.maker ? `завёл(а) ${nameOf(program.maker)}, ` : ""}${program
    .created ? `${scopesLine(program.scopes)}, ${usedLine(program)}` : "ключа нет"}</span>`, [["program-key", "Новый ключ",
      { id: program.person }], [program.active ? "program-stop" : "program-start",
    program.active ? "Остановить" : "Включить",
      { id: program.person }]]))}<button type="button" class="primary" data-act="program-add">${icon("plus",
        16)} Новая программа</button></section>
    <section class="panelbox"><h3>Программы, которые входят с согласия человека</h3><p class="muted">Сами подключиться могут только
      программы из этого списка.</p>${apps.map(app =>
    lineOf(html`<b>${app.title}</b> <span class="mark ${app.state === "allowed" ? "here" : "away"}">${APP_STATE[app.state]}${app.trusted
      ? ", доверенная" : ""}</span><br><span
    class="muted">${scopesLine(app.scopes)}. Людей: ${app.people}${app.last_used ? `, работала ${ago(app.last_used)}`
      : ""}. ${new URL(app.redirect).host}${app.reason
    ? `. ${nameOf(app.author)} просит: ${app.reason}` : ""}<br>Номер для программы: <code>${app.id}</code></span>`, [["app-edit", app.state
    === "asked" ? "Решить" : "Изменить", { id: app.id }],
    app.state === "blocked" ? null : ["app-block", "Запретить", { id: app.id },
      "ghost danger"]]))}<button type="button" class="ghost" data-act="app-edit">${icon("plus", 16)} Добавить
    программу</button></section>
    <form class="panelbox" data-form="program-rules"><h3>Кому и куда можно</h3><label class="flag"><input type="checkbox" name="members"
      ${rules.key_makers === "members" ? raw("checked")
    : ""}> Участники сами делают ключи своим программам</label><label class="fieldline"><span>Сайты, куда студия отправляет новости и
    откуда входят программы</span><textarea name="hosts"
    rows="3" placeholder="пусто: любые">${rules.outside_hosts.join("\n")}</textarea><small>По одному на строке, вида hooks.example.com.
      Поддомены тоже подходят</small></label><button
    class="primary">Сохранить</button></form>`;
}

export const PROGRAM_PARTS = { programs: { title: "Программы", view: programsPart, load: async () => ({ ...await api("programs"),
  ...await api("apps"), ...await api("studio_rules") }) } };

const showKey = (title, key) => showOnce(title, "Скопируй его сейчас: второй раз он не покажется.", key);

export const PROGRAM_ACTIONS = {
  "my-key-make": thenChanged(async () => {
    const values = await ask({ title: "Новый ключ", button: "Создать", fields: [{ name: "title", title: "Для чего", required: true },
      askScopes(), askDays(365)] });
    if (!values) {
      return false;
    }
    showKey("Твой ключ", (await secure("my_key_make", readKey(values))).key);
    return true;
  }),
  "my-key-close": thenChanged(async ({ id }) => await askSure("Закрыть?", "Программа с этим ключом сразу потеряет доступ.", "Закрыть")
    ? api("my_key_close", { id }) : false),
  "app-ask": thenChanged(async () => {
    const values = await ask({ title: "Какую программу разрешить", button: "Попросить владельца", fields: [{ name: "title",
      title: "Имя программы", required: true }, { name: "redirect",
      title: "Её адрес возврата", required: true, hint: "https://..., его пишут в настройках программы" }, askScopes(), { name: "text",
        title: "Зачем она", type: "area", rows: 2, required: true }] });
    if (!values) {
      return false;
    }
    await api("app_ask", values);
    toast("Просьба ушла владельцу");
    return true;
  }),
  "program-add": thenChanged(async () => {
    const values = await ask({ title: "Новая программа", button: "Создать", fields: [{ name: "title", title: "Имя", required: true },
      askScopes(), askDays(1000)] });
    if (!values) {
      return false;
    }
    showKey(`Ключ программы «${values.title}»`, (await secure("program_add", readKey(values))).key);
    return true;
  }),
  "program-key": thenChanged(async ({ id }, { extra }) => {
    const program = extra.programs.find(entry => entry.person === id);
    const values = await ask({ title: `Новый ключ: ${program.name}`, text: "Прежний ключ сразу перестанет работать.", button: "Создать",
      fields: [askScopes(program.scopes.length ? program.scopes
      : ["read"]), askDays(1000)] });
    if (!values) {
      return false;
    }
    showKey(`Ключ программы «${program.name}»`, (await secure("program_key", { person: id, ...readKey(values) })).key);
    return true;
  }),
  "program-stop": thenChanged(async ({ id }) => await askSure("Остановить программу?",
    "Она сразу потеряет доступ. Потом её можно включить.", "Остановить")
    ? api("person_pause", { person: id, on: true }) : false),
  "program-start": thenChanged(({ id }) => api("person_pause", { person: id, on: false })),
  "app-edit": thenChanged(async ({ id }, { extra }) => {
    const app = find(extra.apps, id);
    const values = await ask({ title: app ? app.title : "Новая программа", button: app?.state === "asked" ? "Разрешить" : "Сохранить",
      text: app ? "После изменения люди подключат программу заново." : "",
      fields: [{ name: "title", title: "Имя", required: true, value: app?.title }, { name: "redirect", title: "Адрес возврата",
        required: true, value: app?.redirect, hint: "https://..." },
        askScopes(app?.scopes), { name: "trusted", title: "Доверенная: подключается сразу, без вопроса человеку", type: "flag",
          value: !!app?.trusted }] });
    return values ? secure("app_save", { ...(app ? { id } : {}), ...values }) : false;
  }),
  "app-block": thenChanged(async ({ id }, { extra }) => {
    if (!await askSure(`Запретить «${find(extra.apps, id).title}»?`, "Все её входы закроются сразу, у всех людей.", "Запретить")) {
      return false;
    }
    toast(`Запрещена, закрыто входов: ${(await api("app_block", { id })).closed}`);
    return true;
  }),
};

export const PROGRAM_FORMS = {
  "program-rules": form => saveRules({ key_makers: form.elements.members.checked ? "members" : "owner",
    outside_hosts: form.elements.hosts.value.toLowerCase().split(/[\s,;]+/).filter(Boolean) }),
};

// ---------------------------------------------------------------- «впустить программу?»

const NAMES = ["client_id", "redirect_uri", "scope", "state", "code_challenge"];
const askedOf = ({ filter }) => Object.fromEntries(NAMES.filter(name => filter[name]).map(name => [name, filter[name]]));
const goBack = async given => {
  location.href = (await api("app_allow", given)).back;
};

export async function loadAllow(route) {
  const { state: mark, ...given } = { client_id: "", redirect_uri: "", code_challenge: "", ...askedOf(route) };
  const app = await api("app_look", given);
  if (app.trusted) {
    await goBack({ ...given, ...(mark ? { state: mark } : {}) });
  }
  return app;
}

export function allowView(app) {
  if (app.trusted) {
    return html`<p class="loading">Подключаю «${app.title}»…</p>`;
  }
  return html`<div class="overview"><section class="panelbox"><h3>Впустить программу «${app.title}»?</h3><p>Она с сайта <b>${app.host}</b>
    и сможет от твоего имени:</p><ul class="scopelist">${app.scopes
    .map(({ title }) => html`<li>${title}</li>`)}</ul><p class="muted">Закрытые проекты она увидит только те, что видишь ты. Отключить её
      можно в любой день: «Мой вход», «Программы».</p>
    <div class="inline"><button type="button" class="primary" data-act="app-allow">Впустить</button><a class="ghost"
      href="#/my">Нет</a></div></section></div>`;
}

export const ALLOW_ACTIONS = { "app-allow": (_, { route }) => goBack({ code_challenge: "", ...askedOf(route) }) };
