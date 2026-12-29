// What is done with a record now and then (block W): one window «Ещё действия» instead of twenty buttons. Who sees the record, sharing, another kind,
// another project, copies, a continuation, a cover, a rule of its section.
import { changed } from "tracker/hooks";
import { html, icon, plural, toast } from "tracker/base";
import { api, attempt, canEdit, isClosed, isGuest, personName, projectTitle, state } from "tracker/api";
import { ask } from "tracker/dialogs";
import { act, cardNow, change, openCard } from "tracker/card";
import { hasRight, showActions, showText } from "tracker/access_kit";
import { FILE_CARD_ACTIONS } from "tracker/item_files";
import { avatar } from "tracker/views";
import { prefOf } from "tracker/look";

const KINDS = { task: "задача", milestone: "веха", approval: "согласование", art: "графика", bug: "баг", change: "правка", idea: "идея" };
const LEVELS = { view: "смотрит", comment: "пишет слова", edit: "меняет" };
const TAKEN = { people: "исполнителя", dates: "сроки", followers: "наблюдателей", tags: "метки", fields: "свои поля", subtasks: "подзадачи", files: "файлы", links: "связи «ждёт»", projects: "другие проекты" };
const USUAL_TAKE = ["people", "dates", "followers", "tags", "fields", "subtasks"];

const activeProjects = () => state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]);
const people = () => state.start.people.filter(person => person.active).map(person => [person.id, person.name]);
const again = () => openCard(cardNow().item.code, { quiet: true });
export const openItem = code => { location.hash = `#/item/${code}`; };
const sectionsOf = async key => key ? (await api("project", { key })).sections.map(section => [section.id, section.title]) : [];

export const isFollowing = item => (item.followers || []).includes(state.start.me.person);

// Under the buttons of the record: does it reach me, who sees it, what goes before it.
export function aroundLine({ item, unopened = [], after, follow_ups: next = [] }, signs = "") {
  // A guest reads and writes words, nothing more: the service gives them none of these.
  if (!state.start.has_work || item.trashed || isGuest()) {
    return "";
  }
  const project = state.start.projects.find(entry => entry.key === item.project);
  const seen = item.private ? "Личная" : project?.access === "closed" ? "Закрытый проект" : "Видит вся студия";
  return html`<div class="wk-around">${state.start.studio?.view_only ? "" : html`<button type="button" class="ghost small ${isFollowing(item) ? "on" : ""}" data-card="follow" aria-pressed="${isFollowing(item)}">${isFollowing(item) ? "Слежу" : "Следить"}</button>`}
    <button type="button" class="ghost small" data-card="audience">${item.private || project?.access === "closed" ? icon("lock", 14) : icon("people", 14)} ${seen}</button><button type="button" class="ghost small" data-card="more-actions">${icon("menu", 14)} Ещё действия</button>${signs}
    ${item.assignee && unopened.includes(item.assignee) ? html`<span class="muted wk-unopened">${personName(item.assignee)} ещё не открывал(а)</span>` : ""}
    ${after ? html`<span class="muted">продолжает <a href="#/item/${after.code}">${after.code}</a></span>` : ""}
    ${next.map(entry => html`<span class="muted">дальше: <a href="#/item/${entry.code}">${entry.code}</a></span>`)}</div>`;
}

async function showAudience() {
  const { item } = cardNow();
  const { reason, people: readers, shared, everybody } = await api("item_audience", { code: item.code });
  const isShared = await showText({ title: "Кому видна запись", button: canEdit() ? "Поделиться" : "", body: html`<p>${reason}.</p>${readers.map(row => html`<div class="linkline">${avatar(row.person)}<span class="grow">${personName(row.person)}</span>
    <span class="muted">${row.why || "видит вместе со всеми"}</span></div>`)}${shared.filter(row => row.is_group).map(row => html`<div class="linkline">${icon("people", 16)}<span class="grow">${row.title}</span><span class="muted">${LEVELS[row.level]}</span></div>`)}
    ${everybody && !readers.length ? html`<p class="muted">Отдельно никого не звали.</p>` : ""}` });
  if (isShared) {
    await share();
  }
}

async function share() {
  const { item } = cardNow();
  const [{ shared }, { groups }] = await Promise.all([api("item_audience", { code: item.code }), api("groups").catch(() => ({ groups: [] }))]);
  const values = await ask({ title: `Поделиться ${item.code}`, button: "Поделиться", text: shared.length ? `Уже открыта: ${shared.map(row => `${row.title || personName(row.subject)} (${LEVELS[row.level]})`).join(", ")}` : "",
    fields: [{ name: "people", title: "Люди", type: "checks", options: people().filter(([id]) => id !== state.start.me.person) },
      ...(groups.length ? [{ name: "groups", title: "Группы", type: "checks", options: groups.map(group => [group.id, group.name]) }] : []),
      { name: "level", title: "Что можно", options: [...Object.entries(LEVELS), ["", "больше не открывать"]], value: "comment" }] });
  const chosen = values ? [...values.people, ...(values.groups || [])] : [];
  if (chosen.length) {
    await api("item_share", { code: item.code, ...(values.level ? { people: values.people.map(person => ({ person, level: values.level })), groups: (values.groups || []).map(group => ({ group, level: values.level })) }
      : { remove: chosen }) });
    toast(values.level ? "Открыто, весть ушла" : "Закрыто");
    await again();
  }
}

// ---------------------------------------------------------------- copies and continuations

async function copyChosen() {
  const { item } = cardNow();
  const values = await ask({ title: `Копия ${item.code}`, button: "Сделать копию", fields: [{ name: "title", title: "Название", value: `${item.title} (копия)`.slice(0, 100), required: true },
    { name: "project", title: "Проект", value: item.project, options: activeProjects() }, { name: "take", title: "Взять с собой", type: "checks", value: USUAL_TAKE, options: Object.entries(TAKEN) }] });
  if (values) {
    const answer = await api("copy", { code: item.code, title: values.title, take: values.take, subtasks: values.take.includes("subtasks"), ...(values.project !== item.project ? { project: values.project } : {}) });
    changed();
    toast(`Копия готова: ${plural(answer.copied, "запись", "записи", "записей")}`);
    openItem(answer.item.code);
  }
}

async function continueIt() {
  const { item } = cardNow();
  const values = await ask({ title: `Продолжение ${item.code}`, button: "Создать", fields: [{ name: "title", title: "Что дальше", value: `Продолжение: ${item.title}`.slice(0, 100), required: true },
    { name: "assignee", title: "Кому", value: item.assignee, options: [["", "никому"], ...people()] }, { name: "due_date", title: "Срок", type: "date" }, { name: "body", title: "Подробности", type: "area" }] });
  if (values) {
    const { item: made } = await api("follow_up", { code: item.code, ...Object.fromEntries(Object.entries(values).filter(([, value]) => value)) });
    changed();
    openItem(made.code);
  }
}

async function giveMany() {
  const { item } = cardNow();
  const values = await ask({ title: "Раздать нескольким", button: "Раздать", text: "Каждый получит свою запись: срок и подробности те же.", fields: [{ name: "people", title: "Кому", type: "checks", options: people() },
    { name: "way", title: "Как", options: [["copies", "отдельные копии"], ["subtasks", "подзадачи этой записи"]] }] });
  if (values?.people.length) {
    const answer = await api("give_many", { code: item.code, ...values });
    changed();
    toast(`Роздано: ${plural(answer.given.length, "запись", "записи", "записей")}`);
    await again();
  }
}

const GUEST = ["guest", "гость: видит только этот проект"];

// Somebody who is not in the studio yet: the invitation and the record go together.
async function giveNewcomer() {
  const { item } = cardNow();
  const values = await ask({ title: "Позвать и назначить", button: "Позвать", text: "Человек получит ссылку для входа. Запись станет его, как только он войдёт.", fields: [{ name: "name", title: "Как зовут", required: true },
    { name: "role", title: "Кем", value: hasRight("people") ? "member" : "guest", options: hasRight("people") ? [["member", "участник"], ["tester", "тестировщик"], GUEST] : [GUEST] }] });
  if (values) {
    const answer = await api("assign_invite", { code: item.code, ...values });
    if (answer.link) {
      await navigator.clipboard.writeText(answer.link).catch(() => {});
    }
    await showText({ title: answer.link ? "Приглашение готово" : "Просьба ушла владельцу", body: answer.link ? html`<p>Ссылка скопирована. Отправь её: ${values.name}.</p>
      <input readonly class="secret" value="${answer.link}" aria-label="Ссылка приглашения">` : html`<p>Гостей зовёт владелец. Когда он согласится, ссылка появится в «Люди», «Приглашения».</p>` });
    await again();
  }
}

// ---------------------------------------------------------------- another place, another kind

export async function askPlace(codes, start = {}) {
  let sections = await sectionsOf(start.project);
  const first = await ask({ title: codes.length > 1 ? `Перенести ${plural(codes.length, "запись", "записи", "записей")}` : `Перенести ${codes[0]}`, button: "Дальше", fields: [
    { name: "project", title: "В какой проект", value: start.project, options: activeProjects() }, { name: "keep", title: "Оставить и в прежнем проекте", type: "flag" }] });
  if (!first) {
    return false;
  }
  sections = await sectionsOf(first.project);
  const second = sections.length ? await ask({ title: `Куда в «${projectTitle(first.project)}»`, button: "Перенести", fields: [{ name: "section", title: "Раздел", options: [["", "Без раздела"], ...sections] }] }) : { section: "" };
  if (!second) {
    return false;
  }
  const answer = await api("items_move", { codes, project: first.project, keep: first.keep, ...(second.section ? { section: second.section } : {}) });
  changed();
  const lost = answer.lost_fields.length ? `. Нет таких полей: ${answer.lost_fields.join(", ")}` : "";
  toast(answer.failed.length ? `Не вышло: ${answer.failed.map(entry => `${entry.code} (${entry.error})`).join("; ")}` : `Перенесено: ${answer.moved.length}${lost}`, { bad: !!answer.failed.length,
    ...(lost && canEdit() ? { action: "Завести эти поля", onAction: () => attempt(async () => {
      await api("items_move", { codes, project: first.project, fields: true, ...(second.section ? { section: second.section } : {}) });
      changed();
    }) } : {}) });
  return true;
}

async function convertIt() {
  const { item } = cardNow();
  const now = item.type === "task" && item.subtype ? item.subtype : item.type;
  const values = await ask({ title: `Превратить ${item.code}`, button: "Превратить", fields: [{ name: "to", title: `Сейчас это ${KINDS[now]}. Станет`, options: Object.entries(KINDS).filter(([name]) => name !== now) }] });
  return values && act("convert", { to: values.to }, `Теперь это ${KINDS[values.to]}`);
}

async function askParent() {
  const { item } = cardNow();
  const values = await ask({ title: `${item.code} станет подзадачей`, button: "Перенести", fields: [{ name: "parent", title: "Номер главной записи", required: true, hint: "Например T-12" }] });
  return values && act("item_place", { parent: values.parent.toUpperCase() }, "Теперь это подзадача");
}

async function makeProject() {
  const { item } = cardNow();
  const values = await ask({ title: "Запись станет проектом", button: "Сделать проектом", text: "Подзадачи станут записями проекта, исполнитель ведущим. Сама запись закроется со ссылкой на проект.", fields: [
    { name: "title", title: "Название", value: item.title, required: true }, { name: "key", title: "Короткое имя", required: true, hint: "Латиницей, например MiniGolf. Потом не меняется" }] });
  if (values) {
    const { project } = await api("to_project", { code: item.code, ...values });
    changed();
    location.hash = `#/project/${encodeURIComponent(project)}/list`;
  }
}

async function placeElsewhere() {
  const { item, sections_in: places = {} } = cardNow();
  const [first] = item.also_in;
  const values = await ask({ title: "Раздел в другом проекте", button: "Дальше", fields: [{ name: "project", title: "Проект", value: first, options: activeProjects().filter(([key]) => key !== item.project) }] });
  if (values) {
    const sections = await sectionsOf(values.project);
    const place = await ask({ title: projectTitle(values.project), fields: [{ name: "section", title: "Раздел", value: places[values.project] || "", options: [["", "Без раздела"], ...sections] }] });
    if (place) {
      await act("item_place_in", { project: values.project, section: place.section }, "Готово");
    }
  }
}

// ---------------------------------------------------------------- followers from one record to another

let takenFollowers = null;

async function copyFollowers() {
  const { item } = cardNow();
  takenFollowers = { code: item.code, people: item.followers || [] };
  toast(takenFollowers.people.length ? `Запомнил наблюдателей: ${takenFollowers.people.map(personName).join(", ")}. Открой другую запись и вставь` : "Здесь никто не следит");
  return false;
}

async function pasteFollowers() {
  await api("bulk", { codes: [cardNow().item.code], changes: {}, add: { followers: takenFollowers.people } });
  toast("Наблюдатели добавлены");
  await again();
}

// ---------------------------------------------------------------- the window

function moreActions() {
  const { item, unopened: _ } = cardNow();
  const mayEdit = canEdit() && !item.trashed;
  const isOpen = !isClosed(item.status);
  const isMine = [item.author, item.assignee].includes(state.start.me.person);
  const list = [
    mayEdit && ["Сделать продолжение", continueIt],
    mayEdit && ["Скопировать: выбрать, что взять", copyChosen],
    mayEdit && ["Раздать нескольким людям", giveMany],
    mayEdit && ["Позвать нового человека и назначить", giveNewcomer],
    mayEdit && ["Перенести в другой проект", () => askPlace([item.code], { project: item.project }).then(isDone => isDone && again())],
    mayEdit && item.also_in?.length && ["Раздел в другом проекте", placeElsewhere],
    mayEdit && isOpen && ["Превратить в веху, согласование, баг…", convertIt],
    mayEdit && (item.parent ? ["Вынуть из главной записи", () => act("item_place", { parent: "" }, "Теперь это отдельная запись")] : ["Сделать подзадачей другой", askParent]),
    mayEdit && isOpen && ["Сделать проектом", makeProject],
    mayEdit && ["Обложка карточки", FILE_CARD_ACTIONS.cover],
    ["Скопировать наблюдателей", copyFollowers],
    mayEdit && takenFollowers?.people.length && takenFollowers.code !== item.code && [`Вставить наблюдателей из ${takenFollowers.code}`, pasteFollowers],
    isMine && [item.private ? "Открыть всем, кто видит проект" : "Сделать личной", () => change({ private: !item.private })],
    mayEdit && ["Номер в другой системе", async () => {
      const values = await ask({ title: "Номер в другой системе", fields: [{ name: "outer", title: "По нему запись найдётся в поиске", value: item.outer_id || "", hint: "Например JIRA-118. Пусто = без номера" }] });
      return values && change({ outer_id: values.outer });
    }],
    ["На весь экран или обратно", toggleWide],
  ].filter(Boolean);
  // The window tells the page itself: every action above already draws the card anew.
  showActions(`${item.code}: ещё действия`, "", list.map(([title, run]) => [title, async () => {
    await run();
    return false;
  }]));
}

const WIDE_KEY = "studio_wide";

export function toggleWide() {
  document.body.classList.toggle("wk-wide");
  sessionStorage.setItem(WIDE_KEY, document.body.classList.contains("wk-wide") ? "1" : "");
}

if (sessionStorage.getItem(WIDE_KEY)) {
  document.body.classList.add("wk-wide");
}

export const wideButton = html`<button type="button" class="ghost icon notphone" data-card="wide" title="На весь экран или обратно, F" aria-label="На весь экран или обратно">⛶</button>`;

export const ITEM_CARD_ACTIONS = {
  ...FILE_CARD_ACTIONS,
  "more-actions": moreActions,
  wide: toggleWide,
  audience: showAudience,
  share,
  async follow() {
    const { item } = cardNow();
    await act("follow", { on: !isFollowing(item) }, isFollowing(item) ? "Больше не следишь" : "Следишь: вести придут во «Входящие»");
  },
};

// ---------------------------------------------------------------- what is opened leaves the mark «not opened yet»

let lastOpened = "";

export function noteOpened() {
  const { item, unopened = [] } = cardNow() || {};
  if (item && state.start.has_work && !isGuest() && lastOpened !== item.code) {
    lastOpened = item.code;
    if ((prefOf("trials") || []).includes("focus")) {
      document.body.classList.add("wk-wide");
    }
    api("item_open", { code: item.code }).then(() => unopened.includes(state.start.me.person) && changed()).catch(() => {});
  }
}

