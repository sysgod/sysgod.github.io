// The portal of a client: the page a guest sees and the studio looks at with the same eyes. The server's part:
// Tools/Tracker/core/client_portal.mjs.
import { changed } from "tracker/hooks";
import { ago, dayNumber, html, icon, markdown, shortDate, toast } from "tracker/base";
import { api, isGuest, toBase64 } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { empty } from "tracker/views";
import { takeFile } from "tracker/thing_talk";
import { more, press, save, sendParts, TINTS } from "tracker/service_kit";

const COVERS = "image/png,image/jpeg,image/webp";
const FILES = "image/*,video/mp4,video/webm,video/quicktime,audio/mpeg,application/pdf,application/zip,text/plain";
const COVER_BYTES = 1048576;

export async function loadPortal({ filter }) {
  if (filter.id) {
    const id = Number(filter.id);
    const portal = await api("client_portal", { id });
    const mayEdit = portal.side === "us" && (await api("client", { id })).client.level === "edit";
    return { id, portal, mayEdit, isPreview: filter.look === "client", portals: [] };
  }
  const { portals } = await api("client_portals");
  return portals.length === 1 ? loadPortal({ filter: { id: portals[0].id } }) : { portals };
}
export const portalName = extra => extra?.portal?.title || "Портал клиента";

const talk = (words, place, canSay) => html`<div class="cli-talk">${words.filter(entry => entry.place === place).map(entry =>
  html`<div class="cli-word ${entry.mine ? "mine" : ""}"><b>${entry.author}</b> <span class="muted">${ago(entry.created)}</span><div class="text">${markdown(entry.text)}</div></div>`)}
  ${canSay ? html`<form data-form="cli-say" data-place="${place}" class="inline"><input name="text" required maxlength="5000" placeholder="Написать" aria-label="Написать" autocomplete="off"><button class="ghost">Отправить</button></form>` : ""}</div>`;

// Stripes of the milestones on one common line of days; only to look at.
function timeline(milestones) {
  const rows = milestones.filter(entry => entry.due_date || entry.start_date).map(entry => ({ ...entry,
    from: dayNumber(entry.start_date || entry.due_date), to: dayNumber(entry.due_date || entry.start_date) }));
  if (!rows.length) {
    return "";
  }
  const [first, last] = [Math.min(...rows.map(row => row.from)), Math.max(...rows.map(row => row.to)) + 1];
  const share = days => (days / (last - first) * 100).toFixed(2);
  const today = dayNumber(new Date().toISOString().slice(0, 10));
  return html`<section class="panelbox"><h3>Вехи</h3><div class="cli-time">${rows.map(row =>
    html`<div class="cli-stage"><span>${row.title}</span><span class="cli-track"><i class="${row.is_done ?
      "done" : ""}" style="left:${share(row.from - first)}%;width:${share(row.to - row.from + 1)}%"></i>
      ${today >= first && today < last ? html`<em style="left:${share(today -
        first)}%" title="сегодня"></em>` : ""}</span><span class="muted">${row.start_date &&
          row.start_date !== row.due_date ? html`${shortDate(row.start_date)} – ` : ""}${shortDate(row.due_date ||
            row.start_date)}${row.is_done ? " готово" : ""}</span></div>`)}</div></section>`;
}

const taskLine = (task, { words, canSay }) => html`<details class="cli-task" data-portal-task="${task.code}"><summary><span class="svc-state m-${task.is_done ? "solved" : "in_work"}">${task.state}</span><b class="grow">${task.title}</b>${task.due_date ? html`<span class="muted">${shortDate(task.due_date)}</span>` : ""}
  ${words.filter(entry => entry.place === `task/${task.code}`).length ?
    html`<span class="count">${words.filter(entry => entry.place === `task/${task.code}`).length}</span>` : ""}</summary>${talk(words,
      `task/${task.code}`, canSay)}
  ${task.can_close && canSay ? html`<p>${press("cli-task-close", "Больше не нужно", { code: task.code },
    "ghost small")}</p>` : ""}</details>`;

export function portalView(extra) {
  if (!extra.portal) {
    return html`<div class="overview svc-page">${extra.portals.length ?
      extra.portals.map(portal => html`<a class="panelbox" href="#/portal?id=${portal.id}">${portal.title}</a>`) : empty("Портала пока нет",
        "Когда студия откроет тебе страницу проекта, она появится здесь.")}</div>`;
  }
  const { id, portal, mayEdit, isPreview } = extra;
  const isOurs = mayEdit && !isPreview;
  const canSay = isGuest() || isOurs;
  const open = portal.tasks.filter(task => !task.is_done);
  const done = portal.tasks.filter(task => task.is_done);
  return html`<div class="overview svc-page cli-portal" data-tint="${portal.color}">
    ${isGuest() ? "" : html`<div class="cli-bar-top"><a href="#/client/${id}">Карточка клиента</a>${mayEdit ?
      html`<a class="ghost small" href="#/portal?id=${id}${isPreview ? "" : "&look=client"}">${isPreview ?
        "Вернуться к правке" : "Глазами клиента"}</a>` : ""}</div>`}
    ${isOurs ? html`<section class="panelbox"><h3>Что видит клиент</h3><p class="muted">Клиент видит только то, что лежит на этой странице. Комментарии и поля записей сюда не попадают.</p><div class="actions">${press("cli-news", "Написать новость", {}, "primary")}${press("cli-share", "Показать запись")}
      ${more(html`${press("cli-look", "Приветствие и цвет")}<label class="ghost">Обложка<input type="file" hidden accept="${COVERS}" data-cli-cover="${id}"></label>${portal.cover ? press("cli-cover-off", "Убрать обложку") : ""}`)}</div></section>` : ""}
    <section class="panelbox cli-hello">${portal.cover ? html`<img class="cli-cover" data-cli-picture="${portal.cover}" alt="">` : ""}<h2>${portal.title}</h2>${portal.hello ? html`<div class="text">${markdown(portal.hello)}</div>` : ""}<p class="muted">С вами работает ${portal.manager}</p></section>
    ${timeline(portal.milestones)}
    <section class="panelbox"><h3>Новости</h3>${portal.news.map(entry =>
      html`<article class="cli-news" data-news="${entry.id}"><h4>${entry.title}</h4><p class="muted">${entry.author}, ${ago(entry.created)}${isOurs ? html` ${press("cli-news", "Изменить", { id: entry.id }, "ghost small")}${press("cli-news-remove", "Убрать", { id: entry.id }, "ghost small")}` : ""}</p>
      <div class="text">${markdown(entry.text)}</div>${talk(portal.words, `news/${entry.id}`, canSay)}</article>`)}${portal.news.length ?
        "" : html`<p class="muted">Новостей пока нет.</p>`}</section>
    <section class="panelbox"><h3>Задачи</h3>${open.map(task => html`${taskLine(task, { words: portal.words, canSay })}${isOurs ?
      html`<p>${press("cli-hide", "Скрыть от клиента", { code: task.code }, "ghost small")}</p>` : ""}`)}${open.length ?
        "" : html`<p class="muted">Открытых задач нет.</p>`}
      ${portal.can_ask && canSay ? html`<p>${press("cli-task-new", "Новая задача", {}, "primary")}</p>` : ""}${done.length ?
        html`<details><summary>Готово: ${done.length}</summary>${done.map(task => taskLine(task,
          { words: portal.words, canSay }))}</details>` : ""}</section>
    <section class="panelbox"><h3>Файлы</h3>${portal.files.map(file =>
      html`<div class="linkline"><button type="button" class="ghost small" data-act="cli-file" data-id="${file.id}">${icon("clip",
        14)} ${file.name}</button><span class="muted grow">${file.author}, ${ago(file.created)}</span>
      ${isOurs ? press("cli-file-remove", "✕", { id: file.id }, "ghost small") : ""}</div>`)}${canSay ?
        html`<label class="ghost">${icon("plus", 16)} Файл<input type="file" multiple hidden accept="${isGuest() ?
          FILES : ""}" data-cli-files="${id}"></label>` : ""}</section></div>`;
}

export function portalReady({ id }, root) {
  root.querySelectorAll("[data-cli-picture]").forEach(async picture => {
    const { type, data } = await api("client_portal_file", { id, file: picture.dataset.cliPicture });
    picture.src = `data:${type};base64,${data}`;
  });
}

export const PORTAL_ACTIONS = {
  "cli-file": ({ id: file }, { extra: { id } }) => takeFile(part => api("client_portal_file", { id, file, part })),
  async "cli-file-remove"({ id: file }, { extra: { id } }) {
    if (await askSure("Убрать файл?", "Вернуть его будет нельзя.", "Убрать")) {
      await save("client_portal_file_remove", { id, file });
    }
  },
  async "cli-news"({ id: number }, { extra: { id, portal } }) {
    const old = portal.news.find(entry => entry.id === Number(number)) || {};
    const values = await ask({ title: old.id ? "Новость" : "Новость для клиента", button: old.id ? "Сохранить" : "Опубликовать",
      fields: [{ name: "title", title: "Заголовок", value: old.title, required: true },
        { name: "text", title: "Текст", type: "area", rows: 6, value: old.text }] });
    if (values) {
      await save("client_news_save", { client: id, ...(old.id ? { id: old.id } : {}), ...values });
    }
  },
  async "cli-news-remove"({ id: number }, { extra: { id } }) {
    if (await askSure("Убрать новость?", "Вместе с ней уйдёт её обсуждение.", "Убрать")) {
      await save("client_news_save", { client: id, id: Number(number), remove: true });
    }
  },
  async "cli-share"(_, { extra: { id } }) {
    const values = await ask({ title: "Показать запись клиенту",
      text: "Клиент увидит название, состояние и сроки. Описание и комментарии останутся внутри.", button: "Показать",
        fields: [{ name: "item", title: "Номер записи", hint: "Например T-12, из проекта этого клиента", required: true },
      { name: "milestone", title: "Это веха: поставить полосой на шкалу", type: "flag" }] });
    if (values) {
      await save("client_share", { id, item: values.item.toUpperCase(), milestone: values.milestone }, "Клиент видит запись");
    }
  },
  "cli-hide": ({ code }, { extra: { id } }) => save("client_share", { id, item: code, remove: true }, "Запись скрыта от клиента"),
  async "cli-look"(_, { extra: { id, portal } }) {
    const { projects } = await api("client", { id });
    const values = await ask({ title: "Вид портала", fields: [{ name: "hello", title: "Приветствие", type: "area", value: portal.hello },
      { name: "color", title: "Цвет", options: TINTS, value: portal.color },
      { name: "project", title: "Куда падают задачи клиента", hint: "Без проекта клиент задач не заводит", value: "",
        options: [["", portal.can_ask ? "не менять" : "не принимать"], ...projects.map(project => [project.key, project.title]),
          ...(portal.can_ask ? [["-", "больше не принимать"]] : [])] }] });
    if (values) {
      const { project, ...look } = values;
      await save("client_look", { id, ...look, ...(project ? { project: project === "-" ? "" : project } : {}) }, "Сохранено");
    }
  },
  "cli-cover-off": (_, { extra: { id } }) => save("client_look", { id, cover: "" }),
  async "cli-task-new"(_, { extra: { id } }) {
    const values = await ask({ title: "Новая задача", button: "Отправить",
      fields: [{ name: "title", title: "Что нужно", required: true }, { name: "body", title: "Подробности", type: "area", rows: 4 }] });
    if (values) {
      await save("client_portal_task", { id, ...values }, "Задача ушла студии");
    }
  },
  async "cli-task-close"({ code }, { extra: { id } }) {
    if (await askSure("Закрыть задачу?", "Студия увидит, что она больше не нужна.", "Закрыть")) {
      await save("client_portal_close", { id, code });
    }
  },
};

export const PORTAL_FORMS = {
  async "cli-say"(form, { extra: { id } }) {
    await api("client_portal_say", { id, place: form.dataset.place, text: form.elements.text.value });
    form.reset();
    changed();
  },
};

export async function pickedPortalFiles(input) {
  if (input.dataset.cliCover) {
    const [file] = input.files;
    if (file.size > COVER_BYTES) {
      toast("Обложка до 1 МБ", { bad: true });
      return;
    }
    await save("client_look", { id: Number(input.dataset.cliCover), cover: toBase64(new Uint8Array(await file.arrayBuffer())),
      cover_type: file.type });
    return;
  }
  const id = Number(input.dataset.cliFiles);
  for (const file of input.files) {
    await sendParts(file, given => api("client_portal_file_start", { id, ...given }),
      ({ started, part, data }) => api("client_portal_file_part", { id, file: started.id, part, data }));
  }
  toast("Файл на портале");
  changed();
}
