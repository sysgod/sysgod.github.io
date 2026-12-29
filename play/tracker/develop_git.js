// GitHub and agents: what is linked with a record, how an agent goes on, the settings of both.
// The server's part: Tools/Tracker/core/develop_git.mjs, develop_agents.mjs.
import { changed } from "tracker/hooks";
import { ago, html, icon, durationText, toast } from "tracker/base";
import { api, canEdit, isOwner, personName, projectTitle, serviceAddress, state } from "tracker/api";
import { ask, askSure } from "tracker/dialogs";
import { act, cardNow } from "tracker/card";
import { empty } from "tracker/views";
import { actOn, press } from "tracker/develop_kit";

const PULL_STATE = { open: "открыт", draft: "черновик", review: "на проверке", approved: "одобрен", changes: "просят переделать",
  merged: "слит", closed: "закрыт" };
const KIND = { branch: "ветка", pull: "запрос на слияние", commit: "правка" };

// ---------------------------------------------------------------- on the card

export function gitPart({ git }) {
  return git?.length ? html`<section class="dev-git"><h3>GitHub</h3>${git.map(row => html`<div class="fld-row"><span class="grow">${row.url
    ? html`<a href="${row.url}" target="_blank" rel="noopener noreferrer">${row.title || row.key}</a>` : row.title || row.key}
    <span class="muted">${KIND[row.kind]}${row.kind === "pull" ? ` №${row.key}` : ""} · ${row.repo}${row.closes ?
      " · закроет эту запись" : ""}${row.reviewers.length ? ` · проверяет ${row.reviewers.map(personName).join(", ")}` : ""}${
      row.review_minutes || row.review_since ? ` · в проверке ${durationText(row.review_minutes +
        (row.review_since ? Math.round((Date.now() - row.review_since) / 60000) : 0))}` : ""}</span></span>
    ${row.state ? html`<span class="status dev-pull-${row.state}">${PULL_STATE[row.state] || row.state}</span>` : ""}${canEdit() ?
      html`<button type="button" class="fld-off" data-card="dev-git-off" data-repo="${row.repo}"
      data-kind="${row.kind}" data-key="${row.key}" aria-label="Отвязать ${row.title ||
        row.key}">✕</button>` : ""}</div>`)}</section>` : "";
}

const JOB = { waiting: "ждёт ПК студии", works: "работает", asks: "спрашивает", done: "готово", failed: "не вышло", stopped: "остановлен" };
const AGENT = { claude: "Claude", codex: "Codex" };
const isOpen = job => ["waiting", "works", "asks"].includes(job.state);

function jobView(job) {
  const tail = job.steps.slice(-8);
  return html`<div class="dev-job j-${job.state}"><div class="thingline"><b class="grow">${AGENT[job.agent] ||
    job.agent}: ${JOB[job.state]}</b><span class="muted">${personName(job.author)}, ${ago(job.created)}</span></div>
    ${job.task ? html`<p>${job.task}</p>` : ""}${tail.length ?
      html`<ol>${tail.map(step => html`<li class="k-${step.kind}">${step.kind === "answer" ?
        html`<b>${personName(step.author)}:</b> ` : ""}${step.text}</li>`)}</ol>` : ""}
    ${job.result ? html`<p class="dev-result">${job.result}</p>` : ""}
    ${canEdit() && isOpen(job) ? html`<div class="actions">${job.state === "asks" ?
      html`<button type="button" class="primary" data-card="dev-agent-answer" data-job="${job.id}">Ответить</button>` : ""}
      <button type="button" class="ghost" data-card="dev-agent-stop" data-job="${job.id}">Остановить</button></div>` : ""}</div>`;
}

export function agentPart({ agents }) {
  if (!agents) {
    return "";
  }
  const [last, ...before] = agents.jobs;
  const mayGive = agents.is_on && canEdit() && !(last && isOpen(last));
  return html`<section class="dev-agents"><h3>Агент</h3>${last ? jobView(last) : ""}${mayGive ?
    html`<button type="button" class="ghost" data-card="dev-agent-give">${icon("star", 15)} Поручить агенту</button>` : ""}
    ${before.length ? html`<details><summary>Раньше: ${before.length}</summary>${before.map(jobView)}</details>` : ""}</section>`;
}

export const GIT_CARD_ACTIONS = {
  "dev-git-off": ({ repo, kind, key }) => act("git_unlink", { repo, kind, key }),
  async "dev-agent-give"() {
    const { item, agents } = cardNow();
    const values = await ask({ title: `${item.code}: поручить агенту`, button: "Поручить",
      text: "Агент начнёт сам, когда его увидит ПК студии. Ход и вопросы появятся здесь.",
      fields: [{ name: "task", title: "Что сделать", type: "area", rows: 4, hint: "Пусто: сделать то, что описано в записи" },
        { name: "agent", title: "Кто", value: agents.agent, options: Object.entries(AGENT) }] });
    if (values) {
      await act("agent_give", values);
    }
  },
  async "dev-agent-answer"({ job }) {
    const { steps } = cardNow().agents.jobs.find(entry => entry.id === Number(job));
    const values = await ask({ title: "Ответ агенту", button: "Ответить", text: steps.findLast(step => step.kind === "question")?.text,
      fields: [{ name: "text", title: "Ответ", type: "area", rows: 3, required: true }] });
    if (values) {
      await actOn("agent_answer", { job: Number(job), text: values.text });
    }
  },
  "dev-agent-stop": ({ job }) => actOn("agent_stop", { job: Number(job) }),
};

// ---------------------------------------------------------------- GitHub of a team

export const loadGit = scope => api("git_repos", scope);

export function gitView({ repos, people, events }, { team }) {
  const mine = people.find(row => row.person === state.start.me.person);
  return html`<div class="actions">${team.is_mine && canEdit() ? press("dev-repo-new", html`${icon("plus", 16)} Хранилище`, {},
    "primary") : ""}${canEdit() ? press("dev-git-me", mine ? `Ты в GitHub: ${mine.login}` : "Как тебя зовут в GitHub") : ""}</div>
    ${repos.length ? repos.map(repo => html`<section class="panelbox"><div class="thingline"><h3 class="grow">${repo.repo}</h3><span class="muted">${repo.enabled ? repo.last_time ? `стучал ${ago(repo.last_time)}` : "ещё не стучал" : "выключено"}</span></div>
      <p>${Object.entries(events).filter(([event]) => repo.rules[event]).map(([event,
        words]) => html`<span class="fld-chip">${words} → ${state.start.vocabulary.labels[repo.rules[event]] ||
          repo.rules[event]}</span>`)}${
        Object.keys(repo.rules).length ? "" : html`<span class="muted">Состояния записей пока не меняются: правил нет.</span>`}</p>
      ${team.is_mine ? html`<div class="actions">${press("dev-repo-rules", "Какое событие что ставит",
        { repo: repo.repo })}${press("dev-repo-off", "Убрать", { repo: repo.repo })}</div>` : ""}</section>`)
    : empty("GitHub не подключён", "Подключи хранилище, и ветки, запросы на слияние и правки с номером записи, например T-12, встанут на её карточку.")}`;
}

// ---------------------------------------------------------------- agents of projects

export async function loadAgents(scope, _, team) {
  const keys = team ? team.projects.map(project => project.key) : [scope.project];
  return { setups: await Promise.all(keys.map(project => api("agent_setup", { project }))) };
}

export function agentsView({ setups }) {
  return html`<p class="muted">Агент работает на ПК студии, в названной папке. Включает его владелец студии. Запись агент не закрывает: итог смотрит человек.</p>
    ${setups.map(({ settings, jobs, modes }) => html`<section class="panelbox"><div class="thingline"><h3 class="grow">${projectTitle(settings.project)}</h3><span class="muted">${settings.enabled ? "включён" : "выключен"}</span>
      ${isOwner() ? press("dev-agent-setup", "Настроить", { project: settings.project }) : ""}</div>
      ${settings.enabled ? html`<p>${AGENT[settings.agent]}${settings.model ?
        `, модель ${settings.model}` : ""} · папка ${settings.folder}${settings.branch ?
          ` · ветка ${settings.branch}` : ""} · ${modes[settings.mode]}${
        settings.by_mention ? ` · зовут словами @${settings.agent}` : ""}</p>` : ""}
      ${jobs.slice(0, 6).map(job => html`<div class="fld-row"><a class="grow" href="#/item/${job.item}">${job.item}</a><span class="muted">${JOB[job.state]}, ${ago(job.finished || job.created)}</span></div>`)}</section>`)}`;
}

async function showSecret({ repo, path, secret, events }) {
  const window_ = document.createElement("dialog");
  window_.className = "dialog";
  const copied = (title, value) => html`<label class="fieldline"><span>${title}</span><input readonly value="${value}" onfocus="this.select()"></label>`;
  window_.innerHTML = html`<form method="dialog"><header><h2>Впиши это в GitHub</h2></header><p>${repo} → Settings → Webhooks → Add webhook. Тайное слово видно только сейчас.</p>${copied("Payload URL", serviceAddress(path))}
    ${copied("Content type", "application/json")}${copied("Secret", secret)}${copied("Events",
      events.join(", "))}<footer><button class="primary">Записано</button></footer></form>`.text;
  document.body.append(window_);
  window_.showModal();
  await new Promise(resolve => window_.addEventListener("close", resolve));
  window_.remove();
}

export const GIT_ACTIONS = {
  async "dev-repo-new"(_, { extra }) {
    const values = await ask({ title: "Подключить хранилище", button: "Подключить",
      fields: [{ name: "repo", title: "Хранилище в GitHub", required: true, hint: "владелец/имя" }] });
    if (values) {
      await showSecret(await api("git_repo_connect", { space: extra.team.id, repo: values.repo }));
      changed();
    }
  },
  async "dev-repo-rules"({ repo }, { extra }) {
    const { repos, events, states } = extra.data;
    const { rules, enabled } = repos.find(entry => entry.repo === repo);
    const values = await ask({ title: "Какое событие что ставит",
      text: "Состояние двигается только вперёд. Слитый запрос закрывает записи, рядом с номером которых стоит «закрывает», «fixes» или «closes».",
      fields: [...Object.entries(events).map(([event, words]) => ({ name: event, title: words, value: rules[event] || "",
        options: [["", "ничего не менять"], ...states, ...(rules[event] && !states.some(([id]) => id === rules[event])
        ? [[rules[event], rules[event]]] : [])] })), { name: "enabled", title: "Слушать это хранилище", type: "flag",
          value: !!enabled }] });
    if (values) {
      const { enabled: isOn, ...wanted } = values;
      await api("git_repo_save", { repo, rules: wanted, enabled: isOn });
      changed();
    }
  },
  async "dev-repo-off"({ repo }) {
    if (await askSure(`Убрать ${repo}?`, "Ссылки на карточках останутся, новые появляться не будут.", "Убрать")) {
      await api("git_repo_save", { repo, remove: true });
      changed();
    }
  },
  async "dev-git-me"() {
    const values = await ask({ title: "Имя в GitHub", text: "Просьба проверить запрос на слияние придёт тебе во «Входящие», а твои слова из GitHub встанут на карточку.", fields: [{ name: "login", title: "Имя в GitHub", required: true }] });
    if (values) {
      await api("git_person", { login: values.login, person: state.start.me.person });
      changed();
    }
  },
  async "dev-agent-setup"({ project }, { extra }) {
    const { settings, modes } = extra.data.setups.find(setup => setup.settings.project === project);
    const values = await ask({ title: `Агент: ${projectTitle(project)}`,
      fields: [{ name: "enabled", title: "Поручать записи агенту", type: "flag", value: !!settings.enabled },
      { name: "agent", title: "Кто", value: settings.agent, options: Object.entries(AGENT) },
        { name: "model", title: "Модель", value: settings.model, hint: "Пусто: обычная" },
      { name: "folder", title: "Папка", value: settings.folder, hint: "От корня студии, например Production/RailEmpire" },
        { name: "branch", title: "Ветка", value: settings.branch, hint: "Если папка стоит на другой ветке, агент не начнёт" },
      { name: "mode", title: "Что можно", value: settings.mode, options: Object.entries(modes) },
        { name: "by_mention", title: "Звать словами @claude в комментарии", type: "flag", value: !!settings.by_mention }] });
    if (values) {
      await api("agent_setup_save", { project, ...values });
      toast(values.enabled ? "Агент включён" : "Агент выключен");
      changed();
    }
  },
};
