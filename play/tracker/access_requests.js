// Asking for access and answering: projects, groups, programs. Server: core/sharing.mjs (access_ask, access_requests, access_decide).
import { ago, html, icon, shortDate, isoDate, toast } from "tracker/base";
import { api, isGuest, state } from "tracker/api";
import { ask } from "tracker/dialogs";
import { LEVEL_TITLE, chip, lineOf, mayAdmin, thenChanged } from "tracker/access_kit";

export const countOfRequests = () => state.start.studio?.waiting || 0;
export const loadRequests = () => api("access_requests");

const KIND = { project: "проект", team: "группа", app: "программа" };
const ANSWER = { asked: "ждёт ответа", agreed: "открыли", refused: "отказали" };

export function requestsView({ waiting, mine }) {
  return html`<div class="overview">${peopleTabs("requests")}<section class="panelbox"><h3>Ждут твоего ответа</h3>${waiting.length
    ? waiting.map(request => lineOf(html`<b>${request.name}</b>:
    ${KIND[request.kind]} «${request.title}»${request.kind === "project" ? `, ${LEVEL_TITLE[request.level || "view"]}`
      : ""}<br><span class="muted">${request.text || "без слов"},
    ${ago(request.created)}</span>`, [["request-agree", request.kind === "app" ? "Разрешить" : "Открыть", { id: request.id,
      kind: request.kind, level: request.level || "view" }, "primary"],
    ["request-refuse", "Нет", { id: request.id }]])) : html`<p class="muted">Никто ничего не просит.</p>`}</section>
    <section class="panelbox"><h3>Мои просьбы</h3>${mine.length
      ? mine.map(request => lineOf(html`${KIND[request.kind][0].toUpperCase()}${KIND[request.kind].slice(1)}, <span
      class="muted">${shortDate(isoDate(new
      Date(request.created)))}: ${ANSWER[request.state]}</span>`)) : html`<p class="muted">Просьб пока не было.</p>`}
      <button type="button" class="ghost" data-act="access-ask">${icon("lock", 16)} Попросить доступ к проекту</button></section></div>`;
}

async function askAccess({ project = "" }) {
  const values = await ask({ title: "Попросить доступ", button: "Попросить",
    text: "Просьба уйдёт тому, кто ведёт проект. Ответ придёт во «Входящие».",
    fields: [...(project ? [] : [{ name: "project", title: "Какой проект", required: true }]), { name: "level", title: "Что нужно",
      options: [["view", "только смотреть"],
      ["comment", "комментировать"], ["edit", "менять записи"]] }, { name: "text", title: "Зачем", type: "area", rows: 2 }] });
  if (!values) {
    return false;
  }
  const { already } = await api("access_ask", { project: project || values.project, level: values.level, text: values.text });
  toast(already ? "Этот проект тебе уже открыт" : "Просьба отправлена");
  return true;
}

export const REQUEST_ACTIONS = {
  "access-ask": thenChanged(askAccess),
  "request-agree": thenChanged(async ({ id, kind, level }) => {
    if (kind !== "project") {
      return api("access_decide", { id: Number(id), agree: true });
    }
    const values = await ask({ title: "Открыть проект", button: "Открыть", fields: [{ name: "level", title: "Что сможет",
      options: Object.entries(LEVEL_TITLE), value: level }] });
    return values ? api("access_decide", { id: Number(id), agree: true, level: values.level }) : false;
  }),
  "request-refuse": thenChanged(({ id }) => api("access_decide", { id: Number(id), agree: false })),
};

// What stands on the screen when a project did not open: it is closed to this person, or there is no such project. The server does not say
// which.
export const askInstead = ({ project }, problem) => (project && problem?.status === 404 && !isGuest()
  ? html`<p>Такого проекта нет, или он закрытый. Закрытый
  откроет тот, кто его ведёт.</p><button type="button" class="primary" data-act="access-ask" data-project="${project}">Попросить
    доступ</button>` : "");

export const peopleTabs = here => html`<div class="filters flat">${chip("#/people", "Справочник", here
  === "people")}${chip("#/people?view=groups", "Группы",
  here === "groups")}${chip("#/divisions", "Отделы", here === "divisions")}${chip("#/requests", `Просьбы${countOfRequests()
    ? ` · ${countOfRequests()}` : ""}`, here === "requests")}${mayAdmin() ? chip("#/admin", "Управление", false) : ""}</div>`;
