// «Для программистов»: every operation with its arguments, examples in three languages, a try, the rules of the door for programs and talks.
// The list comes from the service itself, so it never grows old.
import { redraw } from "tracker/hooks";
import { ago, html, plural, saveFile, toast } from "tracker/base";
import { api, attempt, serviceAddress, state } from "tracker/api";
import { askSure } from "tracker/dialogs";

const ACCESS = { public: "без ключа", tester: "любой человек студии", member: "участник", owner: "владелец", service: "только служба", guest: "гость" };
const LANGUAGES = [["curl", "curl"], ["js", "JavaScript"], ["python", "Python"]];
const SAMPLE = { string: "…", number: 1, boolean: true, object: {}, array: [] };
const MOST_SHOWN = 60;
// The address of the service without the end, also when it lies in a folder of another site.
const ROOT = () => serviceAddress("/v1").replace(/\/v1$/, "");
let operations = null;
let language = "curl";
let tried = { name: "", text: "" };

export async function loadDev({ id, filter }) {
  operations ||= await fetch(`${state.config.api}/v1/help`).then(answer => answer.json()).then(answer => answer.operations);
  const words = (filter?.text || "").toLowerCase().split(/\s+/).filter(Boolean);
  const found = operations.filter(entry => entry.access !== "service" && words.every(word => `${entry.name} ${entry.summary}`.toLowerCase().includes(word)));
  const { jobs } = await api("jobs");
  return { found, one: operations.find(entry => entry.name === id) || null, text: filter?.text || "", jobs };
}

export const devTitle = extra => extra?.one?.name || "Для программистов";

function sampleOf(name, args) {
  if (name === "list") {
    return { project: state.start.projects[0]?.key || "Rail", limit: 20 };
  }
  return Object.fromEntries(args.filter(entry => entry.required).map(entry => [entry.name, entry.name === "code" ? "T-1" : entry.name === "project" || entry.name === "key" ? state.start.projects[0]?.key || "Rail" : SAMPLE[entry.type] ?? "…"]));
}

function exampleOf(name, sample) {
  const text = JSON.stringify(sample);
  return { curl: `curl -X POST ${serviceAddress(`/v1/${name}`)} \\\n  -H "Authorization: Bearer $TRACKER_KEY" -H "Content-Type: application/json" \\\n  -d '${text}'`,
    js: `import { Tracker } from "./studio_tracker.mjs";\nconst tracker = new Tracker("${ROOT()}", process.env.TRACKER_KEY);\nconst answer = await tracker.call("${name}", ${text});`,
    python: `from studio_tracker import Tracker\ntracker = Tracker("${ROOT()}", os.environ["TRACKER_KEY"])\nanswer = tracker.call("${name}", ${text.replace(/\btrue\b/g, "True").replace(/\bfalse\b/g, "False")})` }[language];
}

const oneView = operation => html`<section class="panelbox"><div class="ru-head"><h2>${operation.name}</h2><span class="ru-mark">${operation.write ? "меняет записи" : "только читает"}</span></div>
  <p>${operation.summary}</p><p class="muted">Кому: ${ACCESS[operation.access] || operation.access}${operation.page ? ". Только на сайте: ключу программы не открыта" : ""}</p>
  ${operation.args.length ? html`<table class="table"><thead><tr><th>Поле</th><th>Вид</th><th>Что это</th></tr></thead><tbody>${operation.args.map(entry => html`<tr><td><code>${entry.name}</code>${entry.required ? " *" : ""}</td>
    <td>${entry.type}</td><td class="dv-value">${entry.text}</td></tr>`)}</tbody></table><p class="muted">* обязательно</p>` : html`<p class="muted">Полей нет: пошли {}.</p>`}</section>
  <section class="panelbox"><h3>Пример</h3><div class="actions" role="group" aria-label="Язык примера">${LANGUAGES.map(([key, title]) => html`<button type="button" class="chipbutton ${key === language ? "on" : ""}" aria-pressed="${key === language}" data-act="dev-language" data-language="${key}">${title}</button>`)}</div>
    <pre class="dv-code">${exampleOf(operation.name, sampleOf(operation.name, operation.args))}</pre><button type="button" class="ghost" data-act="dev-copy">Скопировать</button></section>
  ${operation.page ? "" : html`<section class="panelbox"><h3>Попробовать</h3><form data-form="dev-try" class="dv-try"><input type="hidden" name="name" value="${operation.name}"><label class="fieldline"><span>Что послать</span><textarea name="body" rows="4" spellcheck="false">${
    JSON.stringify(sampleOf(operation.name, operation.args), null, 1)}</textarea></label><button class="primary">Послать</button></form>${operation.write ? html`<p class="muted">Сделает это по-настоящему, от твоего имени.</p>` : ""}
    ${tried.name === operation.name ? html`<pre class="dv-code" data-dev-answer>${tried.text}</pre>` : ""}</section>`}`;

const RULES = [["Адрес", "POST на /v1/<действие>, тело и ответ в JSON. Ошибка приходит словами: {error}."], ["Ключ", "Заголовок Authorization: Bearer <ключ>. Ключ с выбранными правами выдают «Настройки», «Программы»."],
  ["Повтор без двойника", "Дай заголовок X-Request-Key: второй раз та же просьба вернёт тот же ответ."], ["Сколько можно", "1200 просьб в минуту на ключ. Больше: ответ 429 и через сколько секунд повторить (retry_after)."],
  ["Много сразу", "batch: до 20 действий одним запросом. job_start: до 500, номер сразу, конец приходит вестью."], ["Большие ответы", "read_part: любой список частями и только нужные поля."]];

export function devView({ found, one, text, jobs }) {
  if (one) {
    return html`<div class="overview"><a class="ghost small dv-back" href="#/api">Все действия</a>${oneView(one)}</div>`;
  }
  return html`<div class="overview"><section class="panelbox"><h3>Как устроено</h3><dl class="dv-rules">${RULES.map(([title, words]) => html`<dt>${title}</dt><dd>${words}</dd>`)}</dl>
      <div class="actions"><a class="ghost" href="clients/studio_tracker.mjs" download>Библиотека JavaScript</a><button type="button" class="ghost" data-act="dev-file" data-name="studio_tracker.py">Библиотека Python</button><button type="button" class="ghost" data-act="dev-file" data-name="extension.zip">Расширение браузера</button><a class="ghost" href="#/doors">Входящие адреса</a><a class="ghost" href="#/apps">Приложения</a></div></section>
    <section class="panelbox"><h3>Claude и ChatGPT</h3><p>Добавь в них свой сервер инструментов (MCP) с этим адресом: войдут от твоего имени и увидят то же, что ты. Списки и записи покажут прямо в разговоре.</p>
      <div class="inline dv-line"><input readonly value="${serviceAddress("/v1/mcp")}" aria-label="Адрес MCP" class="grow"><button type="button" class="ghost" data-act="dev-mcp">Скопировать</button></div>
      <p class="muted">Программу один раз вносит владелец студии: «Настройки», «Программы».</p></section>
    ${jobs.length ? html`<section class="panelbox"><h3>Мои долгие работы</h3>${jobs.slice(0, 5).map(jobLine)}</section>` : ""}
    <section class="panelbox"><h3>Все действия</h3><form class="inline ru-search" data-form="dev-search"><input type="search" name="text" value="${text}" placeholder="Например, комментарий" aria-label="Найти действие"><button class="ghost">Найти</button></form>
      <p class="muted">${plural(found.length, "действие", "действия", "действий")}${found.length > MOST_SHOWN ? `, показаны первые ${MOST_SHOWN}` : ""}</p>
      ${found.slice(0, MOST_SHOWN).map(entry => html`<a class="mt-line" href="#/api/${entry.name}"><b>${entry.name}</b><span class="muted">${entry.summary}</span></a>`)}</section></div>`;
}

// ---------------------------------------------------------------- long jobs

const STATE = { waiting: "ждёт", running: "идёт", done: "готова", stopped: "остановлена" };
const jobLine = job => html`<a class="mt-line" href="#/job/${job.id}"><b>${job.title || `Работа ${job.id}`}</b><span class="muted">${STATE[job.state] || job.state}, ${job.ready ?? job.position ?? 0} из ${job.total}, ${ago(job.created)}</span></a>`;
export const loadJob = ({ id }) => api("job", { id: Number(id) });
export const jobTitle = extra => extra?.job?.title || "Долгая работа";

export function jobView({ job }) {
  const lost = job.answers.map((answer, index) => ({ answer, index })).filter(({ answer }) => answer.error);
  return html`<div class="overview"><section class="panelbox"><div class="ru-head"><h2>${job.title || `Работа ${job.id}`}</h2><span class="ru-mark ${job.state === "done" && !lost.length ? "good" : ""}">${STATE[job.state] || job.state}</span></div>
    <progress max="${job.total}" value="${job.answers.length}" aria-label="Сколько сделано"></progress><p>Сделано ${job.answers.length} из ${job.total}${lost.length ? `, не вышло ${lost.length}` : ""}</p>
    ${lost.slice(0, 50).map(({ answer, index }) => html`<div class="linkline"><span class="grow">${index + 1}. ${job.operations[index]}: <span class="bad">${answer.error}</span></span></div>`)}
    ${["waiting", "running"].includes(job.state) ? html`<button type="button" class="ghost danger" data-act="job-stop" data-id="${job.id}">Остановить</button>` : ""}</section></div>`;
}

const copy = async words => {
  await navigator.clipboard.writeText(words);
  toast("Скопировано");
};

export const DEV_ACTIONS = {
  "dev-language"({ language: chosen }) {
    language = chosen;
    redraw();
  },
  "dev-copy": () => copy(document.querySelector(".dv-code").textContent),
  "dev-file": ({ name }) => attempt(async () => {
    const files = await fetch("clients/downloads.json").then(answer => (answer.ok ? answer.json() : Promise.reject(new Error("Файл не загрузился, попробуй ещё раз"))));
    saveFile(name, Uint8Array.from(atob(files[name]), sign => sign.charCodeAt(0)), "application/octet-stream");
    toast(name === "extension.zip" ? "Распакуй в папку. Chrome или Edge: «Расширения», «Режим разработчика», «Загрузить распакованное»" : "Скачано");
  }),
  "dev-mcp": () => copy(serviceAddress("/v1/mcp")),
  async "job-stop"({ id }) {
    if (await askSure("Остановить работу?", "Что сделано, останется.", "Остановить")) {
      await api("job_stop", { id: Number(id) });
      location.reload();
    }
  },
};

export const DEV_FORMS = {
  "dev-search"(form) {
    const text = form.text.value.trim();
    location.hash = `#/api${text ? `?text=${encodeURIComponent(text)}` : ""}`;
  },
  "dev-try": form => attempt(async () => {
    const name = form.elements.name.value;
    let body = null;
    try {
      body = JSON.parse(form.elements.body.value || "{}");
    } catch {
      throw new Error("Это не JSON: проверь скобки и кавычки");
    }
    const operation = operations.find(entry => entry.name === name);
    if (operation.write && !await askSure(`Послать ${name}?`, "Это действие меняет записи студии по-настоящему.", "Послать")) {
      return;
    }
    const answer = await api(name, body).catch(error => ({ error: error.message, status: error.status }));
    tried = { name, text: JSON.stringify(answer, null, 1).slice(0, 20000) };
    redraw();
  }),
};
