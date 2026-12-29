// «Входящие» (block W): news of one record lie together; a filter by person, project and what I gave away, kept under a name; archive, later, bookmarks,
// unread; an answer and «готово» without opening; the list on the left and the record on the right; keys. And the page of what comes to me and where.
import { changed, firstOf, partsOf } from "tracker/hooks";
import { ago, fullTime, html, icon, plural, raw, toast } from "tracker/base";
import { api, attempt, canEdit, isGuest, isOwner, state } from "tracker/api";
import { ask, askClose, option } from "tracker/dialogs";
import { showActions } from "tracker/access_kit";
import { empty } from "tracker/views";
import { openCode } from "tracker/card";
import { prefOf, setPrefs, WEEKDAYS } from "tracker/look";

const NOTICE_KINDS = [["", "Всё"], ["assigned,shared", "Назначили"], ["mention,comment,message", "Написали"], ["due", "Сроки"], ["check", "Проверить"], ["status,free,added,tag", "Изменилось"], ["news,ask_news", "Новости"]];
// The usual kinds are one press away, the rest stand in a list: ten more chips pushed the news themselves off the screen.
const MOST_CHIPS = 5;
const isKind = (kind, filter) => kind === (filter.kind || "") || !!filter.kind && kind.split(",").includes(filter.kind);
const KIND_WORDS = { shared: "поделились", tag: "метка", added: "новая запись", news: "новость", ask_news: "просят новость", daily: "утро дня", weekly: "неделя проектов", assigned: "назначили", mention: "назвали тебя", comment: "слова", message: "письмо", status: "статус",
  check: "проверить", blocker: "блокер", free: "можно делать", due: "срок" };
const STATES = [["", "Входящие"], ["marked", "Закладки"], ["later", "Отложенные"], ["archive", "Архив"]];
const settings = () => ({ sort: "", group: true, filters: [], ...(prefOf("inbox") || {}) });

export function loadInbox({ filter }) {
  if (!state.start.has_work || isGuest()) {
    return api("inbox", { all: true, ...(filter.kind ? { kind: filter.kind } : {}) });
  }
  const { sort, group } = settings();
  return api("inbox", { all: !filter.fresh, group, ...(sort ? { sort } : {}), ...(filter.kind ? { kind: filter.kind } : {}), ...(filter.state ? { state: filter.state } : {}), ...(filter.from ? { from: filter.from } : {}), ...(filter.project ? { project: filter.project } : {}), ...(filter.by_me ? { by_me: true } : {}) });
}

// News about the account and not about a record (SK-01): a new sign-in, people. «Это не я» stands right in it.
function ownNotice(notice) {
  const isSignin = notice.kind === "signin";
  return html`<div class="notice own ${notice.seen ? "seen" : ""}"><span class="code">${icon(isSignin ? "lock" : "people")}</span><span class="noticetext">${notice.text}</span>
    <span class="muted">${ago(notice.created)}</span>${isSignin && !notice.seen ? html`<button type="button" class="ghost small" data-act="signin-mine" data-id="${notice.id}">Это я</button>
      <button type="button" class="danger small" data-act="signin-deny" data-session="${notice.item.slice(2)}">Это не я</button>` : ""}
    ${isSignin ? "" : html`<a class="ghost small" href="${firstOf("noticePlace", notice.item) || "#/admin?part=guests"}" data-notice="${notice.id}">Открыть</a>`}</div>`;
}

// A notice leads to its record, a message, news or a page, a project (`G-<project>`) or any place of the page (`W-<address>`).
const PLACES = { A: item => firstOf("noticePlace", item), M: item => `#/message?id=${item.slice(2)}`, G: item => `#/project/${encodeURIComponent(item.slice(2))}/overview`, W: item => `#/${item.slice(2)}`, N: item => `#/news/${item.split("/").at(-1)}`, P: item => `#/page/${item.split("/").at(-1)}` };
export const placeOfNotice = ({ kind, item }) => kind === "message" && !/^[GWNP]-/.test(item) ? PLACES.M(item) : PLACES[item[0]] && item[1] === "-" && !(item[0] === "P" && /^P-\d+$/.test(item)) ? PLACES[item[0]](item) : `#/item/${item}`;
const isRecord = ({ item, kind }) => kind !== "message" && /^[BDITP]-[\d.]+$/.test(item);

function oneNotice(notice, filter) {
  const more = notice.more || [];
  const fresh = notice.fresh ?? (notice.seen ? 0 : 1);
  const ids = [notice.id, ...more.map(entry => entry.id)].join();
  return html`<div class="wk-noticebox ${notice.marked ? "wk-marked" : ""}" data-line="${isRecord(notice) ? notice.item : `n${notice.id}`}" data-ids="${ids}"><a class="notice ${notice.seen ? "seen" : ""}" href="${placeOfNotice(notice)}"
    data-notice="${notice.id}"><span class="code">${isRecord(notice) ? notice.item : icon(notice.kind === "message" ? "comment" : "report")}</span><span class="noticetext">${notice.title && state.start.has_work ? html`<b>${notice.title}</b><br>` : ""}${notice.text}${more.length ? html`<br><span class="muted">${fresh > 1
    ? `${plural(fresh, "новое", "новых", "новых")}, ` : ""}ещё: ${more.slice(0, 3).map(entry => entry.text.slice(0, 60)).join(" · ")}${more.length > 3 ? ` и ещё ${more.length - 3}` : ""}</span>` : ""}</span><span class="muted">${KIND_WORDS[notice.kind] ? `${KIND_WORDS[notice.kind]}, ` : ""}${notice.later && notice.later > Date.now()
      ? `вернётся ${fullTime(notice.later)}` : ago(notice.created)}</span></a>
    ${state.start.has_work && !isGuest() ? html`<div class="wk-noticeacts"><button type="button" class="ghost small" data-act="notice-do" data-to="${filter.state === "archive" ? "back" : "archive"}" data-ids="${ids}" title="${filter.state === "archive" ? "Вернуть во входящие" : "В архив, E"}" aria-label="${filter.state === "archive"
      ? "Вернуть во входящие" : "В архив"}">${filter.state === "archive" ? "↩" : "✓"}</button><button type="button" class="ghost small" data-act="notice-more" data-ids="${ids}" data-item="${isRecord(notice) ? notice.item : ""}" data-marked="${notice.marked ? 1 : ""}" data-kind="${notice.kind}" aria-label="Ещё о вести">⋯</button></div>` : ""}</div>`;
}

export function inboxView({ notices }, { filter }) {
  const hashOf = changes => `#/inbox?${new URLSearchParams(Object.entries({ ...filter, ...changes }).filter(([, value]) => value))}`.replace(/\?$/, "");
  const { filters, sort } = settings();
  const pick = (name, title, choices) => html`<select data-inbox="${name}" aria-label="${title}">${choices.map(([value, words]) => option(value, words, filter[name] || ""))}</select>`;
  const head = html`${state.start.has_work && !isGuest() ? html`<div class="filters flat wk-inboxtop">${STATES.map(([name, title]) => html`<a class="chipbutton ${name === (filter.state || "") ? "on" : ""}" href="${hashOf({ state: name })}">${title}</a>`)}<span class="grow"></span>
      ${filters.map(kept => html`<a class="chipbutton" href="#/inbox?${new URLSearchParams(kept.filter)}">${kept.title}</a>`)}<button type="button" class="ghost" data-act="inbox-setup">Настроить</button></div>` : ""}
    <div class="filters flat">${NOTICE_KINDS.slice(0, MOST_CHIPS).map(([kind, title]) => html`<a class="chipbutton ${isKind(kind, filter) ? "on" : ""}" href="${hashOf({ kind })}">${title}</a>`)}
      ${pick("kind", "Другие виды вестей", [["", "Другое…"], ...NOTICE_KINDS.slice(MOST_CHIPS), ...partsOf("noticeKinds")])}
      ${state.start.has_work && !isGuest() ? html`${pick("from", "От кого", [["", "От всех"], ...state.start.people.filter(person => person.active).map(person => [person.id, person.name])])}${pick("project", "Проект", [["", "Все проекты"], ...state.start.projects.map(project => [project.key, project.title])])}
        ${pick("only", "Какие", [["", "Все"], ["fresh", "Только новые"], ["by_me", "О том, что поручил(а) я"]].map(([name, title]) => [name, title]))}` : ""}</div>`;
  if (!notices.length) {
    return html`${head}${empty(filter.kind || filter.state || filter.from || filter.project ? "Такого нет" : "Входящих нет", "Сюда приходит то, что касается тебя: назначили, позвали через @, ответили, подошёл срок.")}`;
  }
  return html`${head}<div class="list wk-inbox"><p class="actions"><button type="button" class="ghost" data-act="seen-all">Отметить всё прочитанным</button>${state.start.has_work && !isGuest() && !filter.state ? html`<button type="button" class="ghost" data-act="archive-all">Убрать в архив…</button>` : ""}
      ${sort === "important" ? html`<span class="muted">Сверху самое важное для тебя</span>` : ""}</p>
    ${notices.map(notice => notice.item.startsWith("S-") ? ownNotice(notice) : oneNotice(notice, filter))}</div>`;
}

export function inboxChange({ dataset, value }, { route }) {
  if (!dataset.inbox) {
    return false;
  }
  const changes = dataset.inbox === "only" ? { fresh: value === "fresh" ? "1" : "", by_me: value === "by_me" ? "1" : "", only: value } : { [dataset.inbox]: value };
  location.hash = `#/inbox?${new URLSearchParams(Object.entries({ ...route.filter, ...changes }).filter(([, kept]) => kept))}`;
  return true;
}

const numbers = ids => String(ids).split(",").map(Number);
const move = (ids, to, more = {}) => api("inbox_move", { ids: numbers(ids), to, ...more });
const MOVED = { archive: "В архиве", back: "Снова во входящих", mark: "В закладках", unmark: "Закладка снята", unseen: "Снова новое", later: "Отложено" };

async function moved(ids, to, more) {
  await move(ids, to, more);
  toast(MOVED[to], to === "archive" ? { action: "Вернуть", onAction: () => attempt(() => move(ids, "back")).then(changed) } : {});
  changed();
}

const LATER = [["На час", 1], ["На три часа", 3], ["До завтра", 24], ["На неделю", 168]];

async function finish(code) {
  const { item } = await api("show", { code });
  const values = await askClose(item);
  if (values) {
    await api("close", { code, ...Object.fromEntries(Object.entries(values).filter(([, value]) => value)) });
    toast(`${code} закрыта`);
    changed();
  }
}

export const INBOX_ACTIONS = {
  "notice-do": ({ ids, to }) => moved(ids, to),
  "notice-more": ({ ids, item, marked }) => showActions(item || "Весть", "", [
    item && ["Ответить", async () => {
      const values = await ask({ title: `Ответ в ${item}`, button: "Отправить", fields: [{ name: "text", title: "Слова", type: "area", required: true }] });
      if (!values) {
        return false;
      }
      await api("comment", { code: item, text: values.text });
      await move(ids, "archive");
      toast("Отправлено, весть в архиве");
      return true;
    }],
    item && canEdit() && ["Готово: закрыть запись", () => finish(item).then(() => false)],
    item && canEdit() && ["Сделать продолжение", async () => {
      const values = await ask({ title: `Продолжение ${item}`, button: "Создать", fields: [{ name: "title", title: "Что дальше", required: true }, { name: "due_date", title: "Срок", type: "date" }] });
      return values ? api("follow_up", { code: item, title: values.title, ...(values.due_date ? { due_date: values.due_date } : {}) }) : false;
    }],
    ...LATER.map(([title, hours]) => [`Отложить: ${title.toLowerCase()}`, () => moved(ids, "later", { hours }).then(() => false)]),
    [marked ? "Снять закладку" : "В закладки", () => moved(ids, marked ? "unmark" : "mark").then(() => false)],
    ["Отметить новым", () => moved(ids, "unseen").then(() => false)],
  ].filter(Boolean)),
  async "archive-all"() {
    const values = await ask({ title: "Убрать в архив", button: "Убрать", text: "Вести не удаляются: они лежат в «Архиве».", fields: [{ name: "before", title: "Старше дня", type: "date", hint: "Пусто = все" }] });
    if (values) {
      await api("inbox_move", { to: "archive", ...(values.before ? { before: values.before } : { all: true }) });
      changed();
    }
  },
  async "inbox-setup"(_, { route }) {
    const now = settings();
    const { state: __, ...filter } = route.filter;
    const values = await ask({ title: "Входящие", fields: [{ name: "sort", title: "Порядок", value: now.sort, options: [["", "свежие сверху"], ["important", "важное для меня сверху"]] }, { name: "group", title: "Вести одной записи вместе", type: "flag", value: now.group },
      ...(Object.keys(filter).length ? [{ name: "title", title: "Сохранить нынешний отбор под именем", hint: "Пусто = не сохранять" }] : []), ...(now.filters.length ? [{ name: "drop", title: "Убрать сохранённые", type: "checks", options: now.filters.map(kept => [kept.title, kept.title]) }] : [])] });
    if (values) {
      const kept = now.filters.filter(entry => !(values.drop || []).includes(entry.title));
      await setPrefs({ inbox: { sort: values.sort, group: values.group, filters: values.title ? [...kept, { title: values.title, filter: { ...filter, ...(route.filter.state ? { state: route.filter.state } : {}) } }] : kept } });
      changed();
    }
  },
};

// ---------------------------------------------------------------- the list on the left, the record on the right, keys

export const isInbox = () => (location.hash || "").startsWith("#/inbox") || document.body.classList.contains("wk-pane");

export function drawPane({ route }) {
  document.body.classList.toggle("wk-pane", route?.page === "inbox" && innerWidth > 1100);
}

const boxHere = () => document.querySelector(".wk-noticebox.wk-here") || [...document.querySelectorAll(".wk-noticebox")].find(box => box.contains(document.activeElement)) || [...document.querySelectorAll(".wk-noticebox")].find(box => openCode() && box.dataset.line === openCode());

document.addEventListener("keydown", event => {
  const box = document.querySelector(".wk-inbox") && !document.querySelector("dialog[open]") && !event.target.matches?.("input, textarea, select") && !event.ctrlKey && !event.metaKey && !event.altKey ? boxHere() : null;
  const run = box && { KeyE: () => moved(box.dataset.ids, "archive"), KeyU: () => moved(box.dataset.ids, "unseen"), KeyB: () => moved(box.dataset.ids, box.matches(".wk-marked") ? "unmark" : "mark"), KeyZ: () => moved(box.dataset.ids, "later", { hours: 24 }) }[event.code];
  if (run) {
    event.preventDefault();
    event.stopPropagation();
    attempt(run);
  }
}, true);
export const INBOX_KEYS = { "E, во входящих": "весть в архив", "U, во входящих": "снова новая", "B, во входящих": "закладка", "Z, во входящих": "отложить до завтра" };

// ---------------------------------------------------------------- the dot on the browser's tab

let plainIcon = "";
export function markTab(count) {
  const link = document.querySelector("link[rel=icon]");
  plainIcon ||= link.href;
  link.href = count ? `data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='#1f6fc9'/><path d='M9 17l5 5 9-11' stroke='#fff' stroke-width='3.5' fill='none'/><circle cx='25' cy='7' r='7' fill='#e5383b'/></svg>")}` : plainIcon;
}

// ---------------------------------------------------------------- what comes and where

export const loadCare = async () => api("notice_care");
const WAYS = { push: "Браузер и телефон", telegram: "Telegram от Мурки", mail: "Почта" };

export function careView({ care, kinds, studio, browsers, mail, has_push: hasPush, has_mail: hasMail }) {
  const box = (name, isOn, title, more = "") => html`<label class="flag"><input type="checkbox" name="${name}" ${isOn ? raw("checked") : ""} ${more}> ${title}</label>`;
  const hint = { push: !hasPush ? "Владелец ещё не включил доставку в браузер." : browsers ? `Подключено устройств: ${browsers}.` : html`Подключи это устройство: <a href="#/account">«Мой вход», «Уведомления»</a>.`, telegram: "Под каждой вестью кнопки «Готово» и «Отложить».", mail: hasMail ? mail || "Почта не названа: впиши её в «Мой вход»." : "Почта студии ещё не подключена." };
  const hours = chosen => html`<option value="">–</option>${Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:00`).map(hour => option(hour, hour, chosen))}`;
  return html`<form class="overview" data-form="care"><section class="panelbox"><h3>Куда приходят вести</h3><p class="muted">Страница «Входящие» собирает всё, что не выключено ниже. Остальное по желанию.</p>
      ${Object.entries(WAYS).map(([way, title]) => html`<div class="wk-way">${box(`${way}_on`, care[way].on, html`<b>${title}</b>`)}<p class="muted">${hint[way]}</p></div>`)}</section>
    <section class="panelbox"><h3>Какие вести</h3><div class="wk-scroll"><table class="table wk-care"><thead><tr><th>О чём</th><th>Страница</th>${Object.values(WAYS).map(title => html`<th>${title}</th>`)}</tr></thead><tbody>${Object.entries(kinds).map(([kind, title]) => html`<tr><td>${title}</td><td><input type="checkbox" name="page:${kind}"
      ${care.off.includes(kind) ? "" : raw("checked")} aria-label="${title}: страница"></td>${Object.entries(WAYS).map(([way, words]) => html`<td><input type="checkbox" name="${way}:${kind}" ${care[way].off.includes(kind) ? "" : raw("checked")} aria-label="${title}: ${words}"></td>`)}</tr>`)}</tbody></table></div></section>
    <section class="panelbox"><h3>Не беспокоить</h3><div class="two"><label class="fieldline"><span>С</span><select name="from">${hours(care.quiet.from)}</select></label><label class="fieldline"><span>До</span><select name="to">${hours(care.quiet.to)}</select></label></div>
      <div class="inline">${[1, 2, 3, 4, 5, 6, 7].map(day => html`<label class="flag"><input type="checkbox" name="days" value="${day}" ${care.quiet.days.includes(day) ? raw("checked") : ""}> ${WEEKDAYS[day % 7]}</label>`)}</div><p class="muted">Отмеченные дни тихие целиком. На странице вести всё равно лежат.</p>
      <label class="fieldline"><span>Пауза</span><select name="pause">${option("", care.pause_until > Date.now() ? `до ${fullTime(care.pause_until)}` : "нет", "")}<option value="1">на час</option><option value="8">на восемь часов</option><option value="24">на сутки</option><option value="168">на неделю</option>${care.pause_until > Date.now() ? html`<option value="0">снять</option>` : ""}</select></label>
      ${box("absent_quiet", care.absent_quiet, "Молчать, пока меня нет (отпуск в моей карточке)")}</section>
    <section class="panelbox"><h3>Письма</h3>${box("daily_on", care.daily.on, "Утро дня: сроки, просроченное, новое")}<label class="fieldline"><span>В котором часу</span><select name="daily_hour">${Array.from({ length: 24 }, (_, hour) => option(String(hour), `${hour}:00`, String(care.daily.hour)))}</select></label>
      ${box("weekly_on", care.weekly.on, "Неделя проектов, которые веду")}<label class="fieldline"><span>В какой день</span><select name="weekly_day">${[1, 2, 3, 4, 5, 6, 7].map(day => option(String(day), WEEKDAYS[day % 7], String(care.weekly.weekday)))}</select></label></section>
    <section class="panelbox"><h3>Новые проекты</h3><p class="muted">Что я слышу в проекте, пока не настрою его отдельно («Обзор», «Что я слышу»).</p>${box("new_added", care.new_projects.added, "Новые записи")}${box("new_news", care.new_projects.news, "Новости")}${box("new_letters", care.new_projects.letters, "Письма")}${box("new_mine", care.new_projects.mine, "Мои записи")}</section>
    <div class="actions"><button class="primary">Сохранить</button>${isOwner() ? html`<button class="ghost" name="studio" value="1">Сделать обычным для всей студии</button>${Object.keys(studio).length ? html`<span class="muted">Для студии уже задано своё обычное.</span>` : ""}` : ""}</div></form>`;
}

export const INBOX_FORMS = {
  async care(form, { extra }) {
    const isOn = name => !!form.elements[name]?.checked;
    const offOf = way => Object.keys(extra.kinds).filter(kind => !isOn(`${way}:${kind}`));
    const hours = form.elements.pause.value;
    const values = { off: offOf("page"), ...Object.fromEntries(Object.keys(WAYS).map(way => [way, { on: isOn(`${way}_on`), off: offOf(way) }])), quiet: { from: form.elements.from.value, to: form.elements.to.value, days: [...form.querySelectorAll("[name=days]:checked")].map(field => Number(field.value)) },
      ...(hours === "" ? {} : { pause_until: hours === "0" ? 0 : Date.now() + Number(hours) * 3600000 }), absent_quiet: isOn("absent_quiet"), daily: { on: isOn("daily_on"), hour: Number(form.elements.daily_hour.value) },
      weekly: { on: isOn("weekly_on"), weekday: Number(form.elements.weekly_day.value), hour: extra.care.weekly.hour }, new_projects: { added: isOn("new_added"), news: isOn("new_news"), letters: isOn("new_letters"), mine: isOn("new_mine") } };
    const isStudio = form.dataset.studio === "1";
    await api("notice_care_set", { values, ...(isStudio ? { studio: true } : {}) });
    toast(isStudio ? "Так будет у всех, кто не настроил сам" : "Сохранено");
    document.activeElement?.blur();
    changed();
  },
};
document.addEventListener("click", event => {
  const form = event.target.closest?.("form[data-form=care]");
  if (form && event.target.matches("button")) {
    form.dataset.studio = event.target.name === "studio" ? "1" : "";
  }
}, true);
