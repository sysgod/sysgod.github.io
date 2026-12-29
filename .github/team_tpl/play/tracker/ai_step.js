// The assistant inside a rule: its step in the builder, a try on a few records, what it did, a rule out of plain words. The shape of the
// step is
// Tools/Tracker/core/ai_step_spec.mjs.
import { changed } from "tracker/hooks";
import { ago, face, html, icon, toast } from "tracker/base";
import { api, attempt, isOwner, personName, state } from "tracker/api";
import { ask } from "tracker/dialogs";
import { fieldLabel } from "tracker/views";
import { isAssistant } from "tracker/ai_panel";
import { askCard, layLast, layWords, queueLine } from "tracker/ai_places";
import { askWaiting } from "tracker/ai_words";
import { editRule } from "tracker/rule_edit";
import { nameOf, valueText } from "tracker/rule_words";

const WAYS = [["write", "пишет слова"], ["fill", "заполняет поля"], ["decide", "решает, идти ли дальше"],
  ["mate", "дело берёт мой помощник"]];
const PLACES = [["comment", "слово под записью"], ["body", "описание записи"], ["subtasks", "подзадачи"],
  ["next", "только в следующие действия"]];
const SEES = [["item", "запись"], ["comments", "слова под ней"], ["subtasks", "подзадачи"], ["project", "проект и его новости"]];
const FILLS = ["title", "body", "type", "status", "priority", "assignee", "section", "start_date", "due_date", "estimate", "tags",
  "place", "target"];
const MODELS = [["auto", "сама"], ["quick", "быстрая"], ["usual", "обычная"], ["strong", "сильная"]];
const HINT = { write: "Например: переведи название на английский", fill: "Например: определи важность и раздел по тексту",
  decide: "Например: речь о деньгах игрока?",
  mate: "Например: проверь, хватает ли шагов" };

export const aiStepText = ({ way = "write", ask: wish = "", to, fields = [] }) => `${
  way === "mate" ? "помощник" : "Мурка"} ${way === "fill"
  ? `заполнит: ${fields.map(name => nameOf(name)).join(", ")}` : way === "decide"
  ? "решит, идти ли дальше" : way === "mate" ? "возьмёт дело" : `напишет ${{ comment: "под записью", body: "описание",
  subtasks: "подзадачи", next: "для следующих действий" }[to] || ""}`.trim()}: «${
  wish.length > 60 ? `${wish.slice(0, 60)}…` : wish}»`;

// ---------------------------------------------------------------- the step <-> what the window edits

const fileWords = files => (files || []).map(file => file.name).join(", ");
export const openAiStep = step => ({ ...step, samples_text: (step.samples
  || []).filter(sample => sample.kind !== "site").map(sample => sample.id).join(", "),
  sites: (step.samples || []).filter(sample => sample.kind === "site").map(sample => sample.id),
    files_text: JSON.stringify(step.files || []), hour: step.hour ?? 20, look: step.alone ? "alone" : "ask" });

export function closeAiStep(step) {
  const { samples_text: samples = "", sites = [], files_text: files = "[]", look, mate, hour, ...rest } = step;
  if (rest.way === "mate") {
    return { do: "ai", way: "mate", ask: rest.ask, mate: Number(mate) };
  }
  const named = samples.split(",").map(entry => entry.trim()).filter(Boolean).map(id => (/^[A-Za-z]-\d/.test(id)
    ? { kind: "item", id: id.toUpperCase() }
    : { kind: "project", id: state.start.projects.find(project => [project.key,
    project.title].some(name => name.toLowerCase() === id.toLowerCase()))?.key || id }));
  return { ...rest, do: "ai", hour: Number(hour) || 20, alone: look === "alone",
    samples: [...named, ...sites.map(id => ({ kind: "site", id }))], files: JSON.parse(files || "[]") };
}
export const newAiStep = isThing => ({ way: "write", to: isThing ? "next" : "comment", ask: "", see: isThing ? ["project"]
  : ["item", "comments"], fields: [], samples: [], look: "ask", hour: 20, files_text: "[]" });

export function aiStepView({ select, area, checks, input, line, ownNames, isThing }, step, path, lists) {
  const { way = "write" } = step;
  const ways = isThing ? WAYS.filter(([name]) => name !== "fill") : WAYS;
  const files = JSON.parse(step.files_text || "[]");
  const top = html`${line("Что делает", select(`${path}.way`, way, ways, { isAgain: true }))}${line("Указание Мурке",
    area(`${path}.ask`, step.ask, 3), HINT[way])}`;
  if (!state.start.assistant?.is_open) {
    return html`${top}<p class="muted">Мурка в студии выключена. Шаг сохранится и заработает, когда владелец её включит.</p>`;
  }
  if (way === "mate") {
    return html`${top}${line("Кто", select(`${path}.mate`, step.mate || "",
      [["", "какой помощник…"], ...lists.mates.map(mate => [mate.id, `${mate.look} ${mate.name}`])]))}
      <p class="muted">Ответ ляжет словом под записью, изменения подождут решения. Остальные действия правила его не ждут.</p>`;
  }
  return html`${top}${way === "write" ? line("Куда слова", select(`${path}.to`, step.to || "comment", isThing ? PLACES.slice(3) : PLACES),
    "В следующих действиях их вставляет «слова Мурки»") : ""}
    ${way === "fill" ? checks(`${path}.fields`, step.fields, [...FILLS.map(name => [name, name === "section" || name === "tags"
      ? nameOf(name) : fieldLabel(name)]), ...ownNames], "Какие поля") : ""}
    ${way === "decide" ? html`<p class="muted">«Да»: правило идёт дальше. «Нет»: останавливается, причина будет в журнале.</p>` : ""}
    ${line("Потом", select(`${path}.look`, step.look || "ask", [["ask", "сначала покажет мне"], ["alone", "сделает сразу"]]),
      "Сразу можно только то, что владелец студии разрешил Мурке без вопроса")}
    <details class="ru-checks"><summary>Что читать, образцы, предел</summary><div
      class="ai-step-more">${isThing ? "" : checks(`${path}.see`, step.see, SEES, "Читает")}
      ${line("Образцы", input(`${path}.samples_text`, step.samples_text), "Номера записей и проекты через запятую: T-12, Rail Empire")}
      ${lists.sites.length ? checks(`${path}.sites`, step.sites, lists.sites.map(site => [site.address, site.title]), "Страницы сайтов")
        : ""}
      <input type="hidden" data-path="${path}.files_text" data-kind="raw" value="${step.files_text || "[]"}"><div
        class="fieldline"><span>Файлы-образцы</span><label class="ghost ai-file">${icon("clip", 16)}
        <span data-ai-files>${fileWords(files) || "Приложить .txt, .md, .csv"}</span><input type="file" multiple hidden
          accept=".txt,.md,.csv,text/plain" data-ai-file></label></div>
      <div class="ru-line">${line("Не чаще раз в час", input(`${path}.hour`, step.hour ?? 20,
        { type: "number", kind: "number", more: "min=\"1\" max=\"200\"" }), "Остальное подождёт в очереди")}${line("Модель",
        select(`${path}.model`, step.model || "auto", MODELS))}</div></div></details>
    <button type="button" class="ghost" data-ru="try" data-at="${path}">Проверить на записях</button>`;
}

document.addEventListener("change", ({ target }) => {
  if (target.matches?.("[data-ai-file]")) {
    attempt(async () => {
      const files = await Promise.all([...target.files].slice(0, 3).map(async file => ({ name: file.name,
        text: (await file.text()).slice(0, 20000) })));
      const box = target.closest(".ai-step-more");
      box.querySelector("[data-path$='.files_text']").value = JSON.stringify(files);
      box.querySelector("[data-ai-files]").textContent = fileWords(files) || "Приложить .txt, .md, .csv";
    });
  }
});

// ---------------------------------------------------------------- a try before the release: nothing is written

const answerWords = ({ answer, state: how, problem }) => (how === "failed" ? html`<p class="bad">${problem}</p>`
  : html`${answer.choice ? html`<p><b>${answer.choice === "да" ? "Да, идёт дальше" : "Нет, остановится"}</b></p>` : ""}
  ${answer.words ? html`<blockquote class="ai-long">${answer.words}</blockquote>` : ""}${answer.titles?.length
    ? html`<ul>${answer.titles.map(title => html`<li>${title}</li>`)}</ul>` : ""}
  ${answer.fields?.length ? html`<dl class="ai-fields">${answer.fields.map(({ name,
    value }) => html`<dt>${nameOf(name)}</dt><dd>${name.startsWith("custom:") ? value : valueText(name, value)}</dd>`)}</dl>`
      : ""}${answer.enough ? ""
      : html`<p>Материала не хватило: ничего бы не сделал.</p>`}
  ${answer.why ? html`<p class="muted">Почему: ${answer.why}</p>` : ""}`);

const LOOK_MS = 1200;
export async function tryAiStep(step, project = "") {
  const here = project ? (await api("list", { project, limit: 5 })).items.map(item => item.code) : [];
  const values = await ask({ title: "Проверить на записях", button: "Проверить",
    text: "Мурка ответит по каждой записи. В самих записях ничего не изменится.",
    fields: [{ name: "codes", title: "Номера записей, до пяти", value: here.slice(0, 3).join(", "), required: true }] });
  if (!values) {
    return;
  }
  const { ids, problems } = await api("rule_ai_try", { step, codes: values.codes.split(",").map(code => code.trim()).filter(Boolean) });
  const window_ = document.createElement("dialog");
  window_.className = "dialog wide ai-try";
  document.body.append(window_);
  window_.addEventListener("close", () => window_.remove());
  window_.addEventListener("click", ({ target }) => target.closest("[data-close]") && window_.close());
  window_.showModal();
  for (let count = 0; window_.isConnected; count++) {
    const { asks } = ids.length ? await api("rule_asks", { ids }) : { asks: [] };
    const waits = asks.filter(entry => ["asked", "queued"].includes(entry.state)).length;
    window_.innerHTML = html`<form method="dialog"><header><h2>Что ответила бы Мурка</h2><button type="button" class="icon ghost"
      data-close aria-label="Закрыть">${icon("close")}</button></header>
      ${problems.map(problem => html`<p class="bad">${problem}</p>`)}${asks.toReversed().map(entry => html`<section
        class="panelbox"><h3>${entry.item} ${entry.title}</h3>${["done", "failed"].includes(entry.state)
        ? answerWords(entry) : html`<p class="muted">Думает…</p>`}</section>`)}
      <p class="muted">${waits ? `Ждём ещё: ${waits}, ${Math.round(count * LOOK_MS / 1000)} с`
        : "В записях ничего не изменилось."}</p><footer><button class="primary">Понятно</button></footer></form>`.text;
    if (!waits) {
      return;
    }
    await new Promise(resolve => setTimeout(resolve, LOOK_MS));
  }
}

// ---------------------------------------------------------------- what the assistant did in this rule

const STATES = { queued: "ждёт своего часа", asked: "думает", ready: "ждёт решения", working: "делает", done: "готово",
  failed: "не вышло", declined: "отклонено", cancelled: "отменено" };
const hasAi = rule => rule.branches.some(branch => branch.do.some(step => step.do === "ai" && step.way !== "mate"));
export const aboutRule = rule => (hasAi(rule) ? html`<section class="panelbox"><h3>Что делала Мурка</h3><div
  data-ai-rule="${rule.id}"><p class="muted">Загружаю…</p></div></section>` : "");

const money = dollars => (dollars ? ` · $${dollars.toFixed(dollars < 0.1 ? 3 : 2)}` : "");
function askLine(entry) {
  const { answer } = entry;
  return html`<li class="ru-run ${entry.state === "done" ? "done" : entry.state === "failed" ? "failed" : "stopped"}"><span class="ru-dot"
    aria-hidden="true"></span><div><b>${STATES[entry.state]}</b>
    <span class="muted">${ago(entry.created)}${entry.decided_by ? ` · решил ${personName(entry.decided_by)}`
      : ""}${money(entry.dollars)}</span>${entry.item
    ? html`<div><a href="#/item/${entry.item}">${entry.item} ${entry.title}</a></div>` : ""}${entry.problem
    ? html`<div class="bad">${entry.problem}</div>` : ""}
    ${answer ? html`<details><summary>Ответ и источники</summary>${answerWords({ answer, state: "done" })}<p
      class="muted">Читал: ${(entry.sources || []).map(source => source.title).join("; ") || "только указание"}</p></details>`
        : ""}</div></li>`;
}

export async function fillRule(root) {
  const place = root.querySelector("[data-ai-rule]");
  if (!place) {
    return;
  }
  const rule = Number(place.dataset.aiRule);
  layLast(place, `rule:${rule}`);
  const { asks } = await api("rule_asks", { rule }).catch(error => ({ asks: [], error }));
  if (!place.isConnected || place.contains(document.activeElement)) {
    return;
  }
  const queued = asks.filter(entry => entry.state === "queued").length;
  const ready = asks.filter(entry => entry.state === "ready" && entry.answer);
  const rest = asks.filter(entry => !ready.includes(entry));
  layWords(place, `rule:${rule}`, html`${queued ? queueLine(rule, queued) : ""}${ready.map(askCard)}${rest.length
    ? html`<ul class="ru-log">${rest.map(askLine)}</ul>` : ready.length ? ""
      : html`<p class="muted">Ещё ни разу не спрашивали.</p>`}`.text);
}

// ---------------------------------------------------------------- a rule out of plain words

export const ruleByWords = () => (isAssistant() ? html`<button type="button" class="ghost"
  data-act="ai-rule">${face(state.start.assistant.look)} Рассказать словами</button>` : "");

export async function tellRule() {
  const here = decodeURIComponent(location.hash.match(/project=([^&]+)/)?.[1] || "");
  const values = await ask({ title: "Правило словами", button: "Собрать",
    text: "Мурка соберёт правило, ты проверишь его в окне и сохранишь.",
    fields: [{ name: "words", title: "Что должно происходить", type: "area", rows: 4, required: true,
      hint: "Например: когда баг стал блокером, позови ведущего, а если за день не взяли, напиши мне" },
      { name: "project", title: "Проект", value: here, options: [["", "все проекты"],
        ...state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title])] }] });
  if (!values) {
    return;
  }
  const { answer } = await askWaiting("rule", values, "Собираю правило");
  const { title, about = "item", when, branches, explain = "", unclear = [] } = answer;
  const id = await editRule({ title, about, when, branches, projects: values.project ? [values.project] : [], enabled: false },
    { hint: `${explain} ${unclear.length ? `Не понял: ${unclear.join("; ")}. ` : ""}Проверь, отметь «включено» и сохрани.` });
  if (id) {
    toast("Правило сохранено");
    changed();
    location.hash = `#/rule/${id}`;
  }
}

// ---------------------------------------------------------------- pages of sites the assistant may answer from

export async function loadSites() {
  return isAssistant() ? { sites: (await api("ai_sites").catch(() => ({ sites: [] }))).sites } : {};
}
export function sitesPart({ sites }) {
  if (!isAssistant() || !sites) {
    return "";
  }
  const isOn = state.start.assistant.parts.web;
  return html`<section class="panelbox"><h3>Сайты для Мурки</h3><p
    class="muted">По этим страницам Мурка отвечает в правилах и отправителям заявок. Компьютер студии читает страницу один раз, при
    вопросах наружу ничего не уходит.</p>
    ${sites.map(site => html`<div class="linkline"><span class="grow"><b>${site.title}</b><br><span
      class="muted ai-long">${site.address} · ${site.state === "reading" ? "читаю…" : site.state === "failed" ? site.problem
      : `прочитана ${ago(site.read)}`}</span></span><button type="button" class="ghost small" data-act="ai-site-read"
      data-address="${site.address}">Прочитать заново</button>
      <button type="button" class="ghost danger small" data-act="ai-site-remove" data-address="${site.address}">Убрать</button></div>`)}
    ${isOn ? html`<form data-form="ai-site" class="inline"><input name="address" type="url" required placeholder="https://"
      aria-label="Адрес страницы"><button class="ghost">Прочитать</button></form>`
      : html`<p class="muted">Интернет для Мурки выключен. Включает владелец студии${isOwner() ? ": «Мурка», «Настройки студии»"
      : ""}.</p>`}</section>`;
}
export const SITE_ACTIONS = {
  "ai-rule": tellRule,
  async "ai-site-read"({ address }) {
    await api("ai_site_read", { address });
    toast("Читаю страницу");
    changed();
  },
  async "ai-site-remove"({ address }) {
    await api("ai_site_remove", { address });
    changed();
  },
};
export const SITE_FORMS = {
  async "ai-site"(form) {
    await api("ai_site_read", { address: form.elements.address.value.trim() });
    form.reset();
    toast("Читаю страницу");
    changed();
  },
};
