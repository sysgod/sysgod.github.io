// Working together (spec TR-04): messages, who may see a project, live calendars, news for other programs, slides, and who looks at the same card.
import { ago, debounce, fullTime, html, icon, isoDate, markdown, plural, raw, saveFile, shortDate, toast } from "tracker/base";
import { api, canEdit, isOwner, label, personName, projectTitle, state, token } from "tracker/api";
import { HEALTH_LABEL, avatar, empty } from "tracker/views";
import { ask, option, projectOptions } from "tracker/dialogs";
import { presentation } from "tracker/slides";
import { openRoom } from "tracker/live";

const changed = () => window.dispatchEvent(new CustomEvent("tracker:changed"));
const askSure = (title, text, button) => ask({ title, text, button, danger: true });
const activePeople = () => state.start.people.filter(person => person.active);

// ---------------------------------------------------------------- messages

export const messageHash = code => `#/message?id=${code.slice(2)}`;

export function messagesView({ messages }, project) {
  return html`<div class="overview"><div class="actions"><button type="button" class="primary" data-act="message-new"
    data-project="${project}">${icon("plus", 16)} Написать</button>
      <select data-goto="#/messages?project=" aria-label="Проект">${projectOptions(project, "Мои и всех проектов")}</select></div>
    ${messages.length ? html`<div class="list wide">${messages.map(message => html`<a class="notice seen"
      href="#/message?id=${message.id}">${avatar(message.author_person)}
      <span class="noticetext"><b>${message.title}</b><br><span class="muted">${message.text.replace(/[*_`#>]/g,
        "")}</span></span><span class="muted">${message.project ? projectTitle(message.project) : "личное"}
      <br>${message.replies ? plural(message.replies, "ответ", "ответа", "ответов") : ""}<br>${ago(message.updated)}</span></a>`)}</div>`
    : empty("Сообщений нет", "Сообщение это разговор не про одну запись: новость проекта или вопрос человеку. Про баг или задачу пиши в самой карточке.")}</div>`;
}

export function messageView({ message, replies }) {
  const mine = entry => entry.author_person === state.start.me.person;
  const block = (entry, isFirst) => html`<article
    class="comment">${avatar(entry.author_person)}<div><b>${personName(entry.author_person)}</b>
    <span class="muted" title="${fullTime(entry.created)}">${ago(entry.created)}</span><div class="text">${markdown(entry.text)}</div>
    ${mine(entry) ? html`<button type="button" class="ghost small" data-act="message-remove" data-id="${entry.id}" data-first="${isFirst
      ? 1 : ""}">Убрать</button>` : ""}</div></article>`;
  return html`<div class="overview"><section class="panelbox talk"><h2>${message.title}</h2><p class="muted">${message.project
    ? html`<a href="#/messages?project=${encodeURIComponent(message.project)}">
      ${projectTitle(message.project)}</a>` : "личное"}${message.people.length ? ` · кому: ${message.people.map(personName).join(", ")}`
      : ""}</p>
    ${block(message, true)}${replies.map(entry => block(entry, false))}
    <form data-form="message-reply" class="stack"><textarea name="text" rows="3" required placeholder="Ответ. @имя позовёт человека"
      aria-label="Ответ"></textarea><button class="primary">Ответить</button></form></section></div>`;
}

async function writeMessage({ project = "" }) {
  const others = activePeople().filter(person => person.id !== state.start.me.person).map(person => [person.id, person.name]);
  const values = await ask({ title: "Сообщение", button: "Отправить", fields: [{ name: "title", title: "О чём", required: true },
    { name: "text", title: "Текст", type: "area", rows: 5, required: true },
    { name: "project", title: "Проект", options: [["", "Без проекта: только выбранным людям"],
      ...state.start.projects.map(entry => [entry.key, entry.title])], value: project },
    { name: "people", title: "Кому придёт во «Входящие»", type: "checks", options: others }] });
  if (values) {
    const { id } = await api("message_send", values);
    location.hash = `#/message?id=${id}`;
  }
}

// ---------------------------------------------------------------- who may see a project

const LEVELS = [["", "не видит"], ["view", "смотрит"], ["comment", "комментирует"], ["edit", "меняет записи"],
  ["manage", "ведёт вместе со мной"]];

export function accessLine(project) {
  const isClosed = project.access === "closed";
  const { role, person } = state.start.me;
  const mayDecide = canEdit() && (role === "owner" || project.owner === person || project.people?.some(entry => entry.person === person
    && entry.level === "manage"));
  return html`<p class="accessline"><span>${icon(isClosed ? "lock" : "people", 16)} ${isClosed
    ? `Закрытый проект. Видят: ${project.people.map(entry => personName(entry.person)).join(", ")} и владелец студии.`
    : "Проект видит вся студия."}</span>${mayDecide
      ? html` <button type="button" class="ghost small" data-act="project-access">Кто видит</button>` : ""}</p>`;
}

function askAccess(project) {
  return new Promise(resolve => {
    const window_ = Object.assign(document.createElement("dialog"), { className: "dialog" });
    const levelOf = person => project.people?.find(entry => entry.person === person)?.level || "";
    const people = activePeople().filter(person => person.role !== "owner" && person.id !== project.owner
      && person.id !== state.start.me.person);
    window_.innerHTML = html`<form method="dialog"><header><h2>Кто видит «${project.title}»</h2><button type="button"
      class="icon ghost" data-close aria-label="Закрыть">${icon("close")}</button></header>
      <label class="flag"><input type="radio" name="access" value="open" ${project.access === "closed" ? ""
        : raw("checked")}> Вся студия</label>
      <label class="flag"><input type="radio" name="access" value="closed" ${project.access === "closed" ? raw("checked")
        : ""}> Только выбранные люди</label>
      <div class="accesslist">${people.map(person => html`<label class="accessrow"><span>${avatar(person.id)} ${person.name}</span><select
        name="${person.id}">${LEVELS.map(([level, title]) =>
        option(level, title, levelOf(person.id)))}</select></label>`)}<p class="muted">${project.owner
          ? `Ведёт ${personName(project.owner)}. `
          : ""}Владелец студии видит всё всегда. Кому дали запись этого проекта или позвали в ней через @, тот видит только её.</p></div>
      <footer><button type="button" class="ghost" data-close>Отмена</button><button
        class="primary">Сохранить</button></footer></form>`.text;
    document.body.append(window_);
    const form = window_.querySelector("form");
    let result = null;
    const showList = () => {
      window_.querySelector(".accesslist").hidden = form.elements.access.value !== "closed";
    };
    form.addEventListener("change", showList);
    showList();
    window_.querySelectorAll("[data-close]").forEach(close => close.addEventListener("click", () => window_.close()));
    form.addEventListener("submit", () => {
      result = { access: form.elements.access.value,
        people: people.map(person => ({ person: person.id, level: form.elements[person.id].value })).filter(entry => entry.level) };
    });
    window_.addEventListener("close", () => {
      window_.remove();
      resolve(result);
    });
    window_.showModal();
  });
}

// ---------------------------------------------------------------- live calendars and news for other programs

function showOnce(title, text, value, link = "") {
  const window_ = Object.assign(document.createElement("dialog"), { className: "dialog wide" });
  window_.innerHTML = html`<form method="dialog"><header><h2>${title}</h2><button class="icon ghost"
    aria-label="Закрыть">${icon("close")}</button></header><p>${text}</p>
    <input readonly value="${value}" class="secret" aria-label="${title}"><footer>${link
      ? html`<a class="ghost" href="${link}">Открыть в календаре этого устройства</a>` : ""}
    <button type="button" class="primary" data-copy>Скопировать</button></footer></form>`.text;
  window_.querySelector("[data-copy]").addEventListener("click", async () => {
    window_.querySelector(".secret").select();
    await navigator.clipboard.writeText(value);
    toast("Скопировано");
  });
  window_.addEventListener("close", () => window_.remove());
  document.body.append(window_);
  window_.showModal();
}

export function connectionsBlock({ links, webhooks }) {
  return html`<section class="panelbox"><h3>Живые календари</h3><p
    class="muted">Сроки трекера сами появляются в Google, Apple или Outlook. Новый адрес: кнопка здесь или «Подписаться» во вкладке «Календарь» проекта.</p>
      ${links.map(entry => html`<div class="linkline"><span class="grow">${entry.project ? projectTitle(entry.project)
      : "Мои дела"}${entry.label ? `, ${entry.label}` : ""}
        <span class="muted">${entry.last_used ? `читали ${ago(entry.last_used)}`
          : "ещё не читали"}</span></span><button type="button" class="ghost small" data-act="calendar-remove"
          data-id="${entry.id}">Закрыть</button></div>`)}
      <button type="button" class="ghost" data-act="calendar-link">Подписать календарь на мои дела</button></section>
    ${webhooks ? html`<section class="panelbox"><h3>Новости для других программ</h3><p
      class="muted">Трекер сам отправляет новость на адрес https. В каждой посылке подпись X-Studio-Signature. Записи закрытых проектов уходят
      только на адрес, который назван для этого проекта.</p>${webhooks.map(hook => html`<div class="linkline"><span
        class="grow"><b>${hook.title}</b> <span class="muted">${new URL(hook.url).host}, ${hook.events.join(", ")}
        ${hook.last_time ? `; ${hook.last_status >= 200 && hook.last_status < 300 ? "дошло" : `не дошло (${hook.last_status
          || "нет ответа"})`} ${ago(hook.last_time)}` : ""}${hook.enabled ? "" : "; выключено"}</span></span>
        <button type="button" class="ghost small" data-act="hook-test" data-id="${hook.id}">Проба</button><button type="button"
          class="ghost small" data-act="hook-remove" data-id="${hook.id}">Убрать</button></div>`)}
      <button type="button" class="ghost" data-act="hook-new">Добавить адрес</button></section>` : ""}`;
}

export const loadConnections = async () => {
  const [{ links }, { webhooks }] = await Promise.all([api("calendar_links"), isOwner() ? api("webhooks") : { webhooks: null }]);
  return { links, webhooks };
};

const HOOK_EVENTS = [["added", "новая запись"], ["status", "изменился статус"], ["assigned", "назначили"], ["priority", "приоритет"],
  ["due", "срок"], ["comment", "комментарий"], ["file", "файл"]];

async function calendarLink(project) {
  const values = await ask({ title: project ? `Живой календарь: ${projectTitle(project)}` : "Живой календарь: мои дела",
    button: "Получить адрес",
    text: "Кто знает адрес, видит номера, заголовки и сроки. Не отправляй его в общий чат. Закрыть адрес можно в «Настройках».",
      fields: [{ name: "label", title: "Где он будет", value: "мой телефон" }] });
  if (values) {
    const { path } = await api("calendar_link", { label: values.label, ...(project ? { project } : {}) });
    const address = new URL(path, new URL(state.config.api || "/", location.href)).href;
    showOnce("Адрес календаря", "Google: «Другие календари» → «Добавить по URL». iPhone: «Календари» → «Добавить подписной календарь». Outlook: «Подписаться из интернета». Адрес показан один раз.",
      address, address.replace(/^https?:/, "webcal:"));
  }
}

// ---------------------------------------------------------------- slides

const healthText = update => update ? `${HEALTH_LABEL[update.health]}: ${update.text.replace(/[*_`#>]/g,
  "").split("\n").filter(Boolean).join(" ")}` : "Статус ещё не писали";
const itemLine = item => `${item.code} ${item.title}${item.assignee ? `, ${personName(item.assignee)}` : ""}${item.due_date
  ? `, срок ${shortDate(item.due_date)}` : ""}`;

const DECKS = {
  report({ days, done, reopened, left, late }) {
    const projects = [...new Set(left.map(entry => entry.project))].sort();
    const count = (key, test) => left.filter(entry => entry.project === key && test(entry)).reduce((sum, entry) => sum + entry.total, 0);
    return ["Отчёт студии", [{ title: "Отчёт студии", isCover: true,
      lines: [`За ${plural(days, "день", "дня", "дней")}, на ${shortDate(isoDate(new Date()))}`,
      `Сделано: ${done.length}, просрочено: ${late.length}, вернулись: ${reopened.length}`] },
      { title: "Осталось по проектам", table: { head: ["Проект", "Блокеры", "Баги", "Правки", "Задачи"],
        rows: projects.map(key => [projectTitle(key) || "Без проекта",
        ...[entry => entry.priority === "blocker", ...["bug", "change",
          "task"].map(type => entry => entry.type === type)].map(test => String(count(key, test)))]) } },
      ...(late.length ? [{ title: "Просрочено", health: "bad", lines: late.map(itemLine) }] : []),
        ...(done.length ? [{ title: "Сделано", health: "good", lines: done.map(itemLine) }] : [])]];
  },
  overview({ project, versions, counts, updates, soon, per_day: perDay }) {
    const open = counts.filter(entry => !state.start.vocabulary.closed.includes(entry.status));
    const sum = list => list.reduce((total, entry) => total + entry.total, 0);
    return [project.title, [{ title: project.title, isCover: true, health: updates[0]?.health, lines: [healthText(updates[0]),
      `Версия сейчас: ${project.current_version || versions[0]?.name || "не названа"}`] },
      { title: "Числа", lines: [`Открыто записей: ${sum(open)}`, `Блокеров: ${sum(open.filter(entry => entry.priority === "blocker"))}`,
        ...["bug", "change", "task"].map(type =>
        `${{ bug: "Баги", change: "Правки", task: "Задачи" }[type]}: ${sum(open.filter(entry => entry.type === type))}`),
          `Заведено за 30 дней: ${perDay.reduce((total, day) => total + day.created, 0)}`] },
      ...(versions.length ? [{ title: "Версии", table: { head: ["Версия", "Исправлено", "Найдено багов", "Осталось"],
        rows: versions.map(version => [version.name, version.fixed, version.found, version.left_open].map(String)) } }] : []),
      ...(soon.length ? [{ title: "Ближайшие сроки", lines: soon.map(itemLine) }] : []),
        ...(updates.length > 1 ? [{ title: "Как шли дела",
        lines: updates.map(update => `${shortDate(isoDate(new Date(update.created)))}. ${healthText(update)}`) }] : [])]];
  },
  portfolio({ portfolio, projects }) {
    return [portfolio.title, [{ title: portfolio.title, isCover: true, lines: [portfolio.description || "", plural(projects.length,
      "проект", "проекта", "проектов")].filter(Boolean) },
      { title: "Проекты", table: { head: ["Проект", "Готово", "Осталось", "Блокеры", "Опаздывают", "Последний срок"],
        rows: projects.map(project => [project.title,
        `${project.total ? Math.round(project.closed / project.total * 100) : 0} %`, String(project.total - project.closed),
          String(project.blockers), String(project.late), project.last_day ? shortDate(project.last_day) : "–"]) } },
      ...projects.map(project => ({ title: project.title, health: project.update?.health, lines: [healthText(project.update),
        ...project.milestones.map(item => `Веха: ${item.title}, ${shortDate(item.due_date)}, ${label(item.status)}`)] }))]];
  },
};

function saveSlides({ route, extra }) {
  const [title, slides] = DECKS[route.view === "overview" ? "overview" : route.page](extra);
  saveFile(`${title} ${isoDate(new Date())}.pptx`.replace(/[\\/:*?"<>|]/g, " "), presentation(slides));
}

// ---------------------------------------------------------------- the live room: news at once, and who looks at the same card

const NEWS_DELAY_MS = 300;
const MIN_NEWS_GAP_MS = 2500;
let room = null;
let myCard = "";
let present = [];
const cardOf = new Map();

function showLookers() {
  const place = document.getElementById("lookers");
  if (place) {
    const names = [...new Set(present.filter(person => cardOf.get(person.connection) === myCard).map(person => person.name))];
    place.textContent = names.length ? `Сейчас эту карточку смотрит: ${names.join(", ")}` : "";
    place.hidden = !names.length;
  }
}

export function startRoom(onNews) {
  let last = 0;
  let timer = 0;
  const announce = () => {
    timer ||= setTimeout(() => {
      timer = 0;
      last = Date.now();
      onNews();
    }, Math.max(NEWS_DELAY_MS, last + MIN_NEWS_GAP_MS - Date.now()));
  };
  room?.close();
  room = openRoom({ api: state.config.api || location.origin, token: () => token.get(), room: "studio",
    onMessage(message, from) {
      if (message.news) {
        announce();
      } else if (typeof message.card === "string") {
        cardOf.set(from, message.card);
        showLookers();
      }
    },
    onPeople(people) {
      const isNewcomer = people.some(person => !present.some(known => known.connection === person.connection));
      present = people;
      if (isNewcomer && myCard) {
        room.send({ card: myCard });
      }
      showLookers();
    },
    onState(name) {
      document.body.classList.toggle("live", name === "open");
      if (name === "open") {
        room.send({ card: myCard });
        announce();
      }
    } });
}

const tellCard = debounce(() => room?.send({ card: myCard }), 150);
window.addEventListener("tracker:card", event => {
  if (myCard !== event.detail) {
    myCard = event.detail;
    tellCard();
  }
  showLookers();
});

// ---------------------------------------------------------------- actions of the page

export const TEAM_ACTIONS = {
  "message-new": dataset => writeMessage(dataset),
  async "message-remove"({ id, first }) {
    if (await askSure("Убрать сообщение?", first ? "Весь разговор исчезнет у всех." : "Ответ исчезнет у всех.", "Убрать")) {
      await api("message_remove", { id: Number(id) });
      if (first) {
        location.hash = "#/messages";
      } else {
        changed();
      }
    }
  },
  async "project-access"(_, { extra }) {
    const values = await askAccess(extra.project);
    if (values) {
      await api("project_access", { key: extra.project.key, ...values });
      toast(values.access === "closed" ? "Проект закрыт: видят только выбранные" : "Проект видит вся студия");
      changed();
    }
  },
  "calendar-link": (_, { route }) => calendarLink(route.project || ""),
  async "calendar-remove"({ id }) {
    await api("calendar_link_remove", { id: Number(id) });
    toast("Адрес закрыт");
    changed();
  },
  async "hook-new"() {
    const values = await ask({ title: "Куда отправлять новости", fields: [{ name: "title", title: "Название", required: true },
      { name: "url", title: "Адрес", required: true, hint: "https://…" },
      { name: "project", title: "Проект", options: [["", "Все открытые проекты"], ...state.start.projects.map(entry => [entry.key,
        entry.title])] },
      { name: "events", title: "Какие новости", type: "checks", options: HOOK_EVENTS, value: ["added", "status"] }] });
    if (values) {
      const { secret } = await api("webhook_save", values);
      showOnce("Ключ подписи", "Дай его программе, которая принимает новости: им она проверит X-Studio-Signature. Показан один раз.",
        secret);
      changed();
    }
  },
  async "hook-test"({ id }) {
    const { status } = await api("webhook_test", { id: Number(id) });
    toast(status >= 200 && status < 300 ? "Проба дошла" : `Не дошло: ${status || "нет ответа"}`, { bad: status < 200 || status >= 300 });
    changed();
  },
  async "hook-remove"({ id }) {
    if (await askSure("Убрать адрес?", "Новости туда больше не пойдут.", "Убрать")) {
      await api("webhook_remove", { id: Number(id) });
      changed();
    }
  },
  slides: (_, shown) => saveSlides(shown),
  print: () => window.print(),
};

export const TEAM_FORMS = {
  async "message-reply"(form, { extra }) {
    await api("message_reply", { id: extra.message.id, text: form.elements.text.value });
    document.activeElement?.blur();
    changed();
  },
};

