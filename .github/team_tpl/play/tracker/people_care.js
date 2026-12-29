// People beyond one sign-in: only looking, the work of whoever left, coming back, two accounts of one person, a table of people, holds.
// The buttons stand in the window of a person and on «Управление», «Люди». Server: core/people_care.mjs.
import { ago, csvLine, html, isoDate, plural, saveFile, shortDate, toast } from "tracker/base";
import { api, isOwner, projectTitle, state } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { secure, showSecret } from "tracker/account";
import { ROLE_TITLE, find, freshWorkers, lineOf, nameOf, pickTable, showText, thenChanged } from "tracker/access_kit";

const WORK_PARTS = [["projects", "Ведёт проекты"], ["led", "Ведёт вместе с другими"], ["portfolios", "Портфели"], ["goals", "Цели"],
  ["groups", "Ведёт группы"],
  ["forms", "Формы"]];

// ---------------------------------------------------------------- the work of one person

async function showWork(person) {
  const work = await api("person_work", { person: person.id });
  const others = WORK_PARTS.filter(([name]) => work[name].length);
  const receivers = (await freshWorkers()).filter(entry => entry.id !== person.id).map(entry => [entry.id, entry.name]);
  const personal = work.private_items ? `Личных записей: ${work.private_items}. Их видит только сам человек, они не передаются.` : "";
  if (!work.items.length) {
    await showText({ title: `Работа: ${person.name}`, body: html`<p>Открытых записей нет. ${personal}</p>${others.map(([name,
      title]) => html`<p>${title}: ${work[name].map(row => row.title).join(", ")}</p>`)}` });
    return false;
  }
  const values = await ask({ title: `Работа: ${person.name}`, button: "Передать выбранное", text: others.map(([name,
    title]) => `${title}: ${work[name].map(row => row.title).join(", ")}.`)
    .concat(personal).join(" "), fields: [{ name: "to", title: "Кому передать", options: receivers }, { name: "codes",
      title: `Открытые записи: ${work.items.length}`, type: "checks",
    value: work.items.map(item => item.code), options: work.items.map(item => [item.code, `${item.code} ${item.title}${item.project
      ? `, ${projectTitle(item.project)}` : ""}${item.due_date
      ? `, срок ${shortDate(item.due_date)}` : ""}`]) }] });
  if (!values?.codes.length) {
    return false;
  }
  const { moved } = await api("work_give", { person: person.id, to: values.to, codes: values.codes });
  toast(`Передано ${nameOf(values.to)}: ${moved.length}`);
  return true;
}

async function merge(person) {
  const others = (await freshWorkers()).filter(entry => entry.id !== person.id).map(entry => [entry.id, `${entry.name} (${entry.id})`]);
  const values = await ask({ title: `Слить запись «${person.name}» с другой`,
    text: `Запись ${person.id} закроется навсегда, а всё её перейдёт в ту, что останется.`, button: "Что перейдёт",
    fields: [{ name: "to", title: "Какая останется", options: others }] });
  if (!values) {
    return false;
  }
  const { moves } = await api("people_merge", { from: person.id, to: values.to, dry: true });
  const total = moves.reduce((sum, row) => sum + row.count, 0);
  if (!await askSure(`Слить с ${nameOf(values.to)}?`,
    `Перейдёт строк: ${total}. Входы и ключи «${person.name}» закроются. Отменить это нельзя.`, "Слить")) {
    return false;
  }
  await secure("people_merge", { from: person.id, to: values.to });
  toast("Записи слиты");
  return true;
}

// Lines for the window of a person in «Управление».
export const careActions = person => {
  const isMe = person.id === state.start.me.person;
  return [
    !isMe && person.role !== "guest" && ["Вся его работа", () => showWork(person)],
    !isMe && person.role !== "owner" && [person.view_only ? "Снова может менять" : "Только просмотр", async () => {
      if (!person.view_only && !await askSure(`Только просмотр: ${person.name}?`,
        "Человек будет видеть студию, но ничего в ней не поменяет.", "Включить")) {
        return false;
      }
      return api("person_view_only", { person: person.id, on: !person.view_only });
    }],
    isOwner() && !isMe && ["Удержать данные для разбора", async () => {
      const values = await ask({ title: `Удержать данные: ${person.name}`,
        text: "Пока идёт разбор, ничего из написанного этим человеком не исчезнет.", button: "Удержать",
        fields: [{ name: "reason", title: "Зачем", required: true }] });
      return values ? secure("hold_set", { person: person.id, ...values }) : false;
    }],
    isOwner() && !isMe && person.role !== "owner" && ["Слить с другой записью этого человека", () => merge(person), true],
  ].filter(Boolean);
};

// ---------------------------------------------------------------- «Управление», «Люди»

export const careButtons = () => html`<div class="inline"><button type="button" class="ghost" data-act="people-csv">Залить людей из
  CSV</button><button type="button" class="ghost"
  data-act="people-csv-save">Скачать список</button></div>`;

export const gonePart = ({ gone = [] }) => (gone.length ? html`<section class="panelbox"><h3>Ушли</h3><p class="muted">Вернуть можно с
  прежними проектами и группами.</p>${gone.map(person =>
  lineOf(html`<b>${person.name}</b> <span class="muted">${ago(person.deleted)}</span>`, [["person-return", "Вернуть",
    { id: person.id }]]))}</section>` : "");

const ACTION = { invite: "позвать", change: "изменить" };

export const CARE_ACTIONS = {
  "person-return": thenChanged(async ({ id }, { extra }) => {
    const { name } = find(extra.gone, id);
    const values = await ask({ title: `Вернуть: ${name}`, button: "Вернуть", fields: [{ name: "when", title: "Когда вернётся доступ",
      options: [["later", "когда человек откроет ссылку"],
      ["now", "сразу"]] }] });
    if (!values) {
      return false;
    }
    const { link } = await secure("person_return", { person: id, now: values.when === "now" });
    showSecret("Ссылка для возвращения", "Работает один раз. Отправь её только этому человеку.", link);
    return true;
  }),
  "people-csv": thenChanged(async () => {
    const text = await pickTable();
    if (!text) {
      return false;
    }
    const { rows } = await api("people_csv", { text, dry: true });
    const isBad = rows.some(row => row.problem);
    const body = html`<p class="muted">Столбцы: имя; ник; роль; группы; дней. Без ника это новый человек.</p>${rows.map(row =>
      html`<p>${row.line}. <b>${row.name}</b>, ${ROLE_TITLE[row.role]
      || "?"}: ${row.problem ? html`<span class="bad">${row.problem}</span>` : ACTION[row.action]}</p>`)}`;
    if (!await showText({ title: isBad ? "Сначала исправь таблицу" : "Что будет сделано", body, button: isBad ? "" : "Сделать" })) {
      return false;
    }
    const { rows: done } = await secure("people_csv", { text });
    const invited = done.filter(row => row.link);
    if (invited.length) {
      saveFile("приглашения.csv", `\uFEFF${[["Имя", "Ссылка на один вход"], ...invited.map(row => [row.name,
        row.link])].map(csvLine).join("\r\n")}`, "text/csv");
      toast(`Готово. ${plural(invited.length, "приглашение", "приглашения",
        "приглашений")} в скачанном файле: второй раз ссылки не покажутся`);
    } else {
      toast("Готово");
    }
    return true;
  }),
  "people-csv-save"(_, { extra }) {
    const titles = new Map((extra.roles || []).map(role => [role.id, role.title]));
    const day = time => (time ? isoDate(new Date(time)) : "");
    const lines = extra.people.map(person => [person.name, person.username || person.id, ROLE_TITLE[person.role],
      person.roles.map(id => titles.get(id)).join(", "),
      person.active ? "да" : "нет", day(person.last_used), day(person.created), day(person.expires)]);
    saveFile(`люди ${isoDate(new Date())}.csv`, `\uFEFF${[["Имя", "Ник", "Роль", "Свои роли", "Доступ", "Был", "Добавлен", "До"],
      ...lines].map(csvLine).join("\r\n")}`, "text/csv");
  },
  "guests-remove": thenChanged(async (_, { extra }) => {
    const guests = extra.people.filter(person => person.role === "guest" && person.active);
    const values = await ask({ title: "Убрать гостей", button: "Убрать", danger: true,
      text: "Входы закроются сразу, проекты у них исчезнут. Их слова в записях останутся.",
      fields: [{ name: "people", title: "Кого", type: "checks", options: guests.map(person => [person.id,
        `${person.name}, ${person.last_used ? `последний вход ${ago(person.last_used)}` : "ещё не входил"}`]) }] });
    if (!values?.people.length) {
      return false;
    }
    toast(`Убрано: ${(await api("guests_remove", { people: values.people })).removed.length}`);
    return true;
  }),
  "role-give": thenChanged(async ({ id }, { extra }) => {
    const role = find(extra.roles, id);
    const options = (await freshWorkers()).filter(person => person.role !== "owner").map(person => [person.id, person.name]);
    const values = await ask({ title: `Кому роль «${role.title}»`, fields: [{ name: "people", title: "Люди", type: "checks", options,
      value: role.people }] });
    if (!values) {
      return false;
    }
    const added = values.people.filter(person => !role.people.includes(person));
    const removed = role.people.filter(person => !values.people.includes(person) && options.some(([known]) => known === person));
    if (added.length) {
      await secure("role_give", { role: id, people: added });
    }
    if (removed.length) {
      await secure("role_give", { role: id, people: removed, on: false });
    }
    return added.length + removed.length > 0;
  }),
  "role-groups": thenChanged(async ({ id }, { extra }) => {
    const team = find(extra.catalog, id);
    const values = await ask({ title: `Роли группы «${team.name}»`, fields: [{ name: "roles", title: "Каждый в этой группе получает",
      type: "checks", value: team.roles,
      options: extra.roles.map(role => [role.id, role.title]) }] });
    return values ? secure("role_groups_set", { group: id, roles: values.roles }) : false;
  }),
};

// Groups that the company system fills may bring a role; groups gathered by hand may not.
export const catalogPart = ({ catalog = [], roles }) => (catalog.length
  ? html`<section class="panelbox"><h3>Роли от групп компании</h3><p class="muted">Состав этих групп ведёт система компании:
  кто в группе, у того и роль.</p>${catalog.map(team => lineOf(html`<b>${team.name}</b> <span class="muted">${team.roles.map(id =>
    find(roles, id)?.title).join(", ") || "без роли"}</span>`,
  [["role-groups", "Выбрать", { id: team.id }]]))}</section>` : "");

