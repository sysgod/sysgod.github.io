// Where the assistant stands in the tracker: the button above, its wishes at a record, a goal, a project, what waits for a decision, what
// it noticed
// by itself. The wishes are written once, in Tools/Tracker/core/ai_wishes.mjs.
import { changed } from "tracker/hooks";
import { ago, face, html, plural, toast } from "tracker/base";
import { api, attempt, personName, state } from "tracker/api";
import { cardNow, openCard, openCode } from "tracker/card";
import { ask } from "tracker/dialogs";
import { showActions } from "tracker/access_kit";
import { askAbout, isAssistant, openAssistant, openScreen, SCREENS } from "tracker/ai_panel";
import { fieldLabel } from "tracker/views";
import { nameOf, valueText } from "tracker/rule_words";
import { callButton, startCall } from "tracker/ai_call";

let wishes = null;
export async function loadWishes() {
  wishes ||= (await api("ai_state")).prompts;
  return wishes;
}
const wishesOf = kind => (wishes || []).filter(wish => wish.places?.includes(kind));
const look = () => face(state.start.assistant?.look, 18);
const herName = () => state.start.assistant?.name || "Мурка";

// ---------------------------------------------------------------- the button above and at a place

export const topButton = () => (isAssistant() ? html`<button type="button" class="ghost ai-top" data-act="ai-toggle"
  title="${herName()} (Ctrl+Shift+A)" aria-label="${herName()}"
  aria-pressed="false"><span aria-hidden="true">${look()}</span></button>` : "");

export const thingButton = (kind, { id }) => (isAssistant() ? html`<button type="button" class="ghost" data-act="ai-wishes"
  data-kind="${kind}" data-id="${id}">${look()} ${herName()}</button>` : "");

export function projectBox({ project }) {
  return isAssistant() ? html`<section class="panelbox notpaper ai-box"><h3>${look()} ${herName()}</h3><p
    class="muted">Готовит черновик, а меняешь ты: каждое изменение ждёт твоего нажатия.</p>
    <div class="actions">${wishesOf("project").map(wish => html`<button type="button" class="chipbutton" data-act="ai-wish"
      data-kind="project" data-id="${project.key}"
      data-title="${wish.title}">${wish.title}</button>`)}<button type="button" class="chipbutton" data-act="ai-give" data-kind="project"
        data-id="${project.key}">Поручить помощнику</button>
      ${callButton("project", project.key)}</div></section>` : "";
}

export const cardButtons = ({ item }) => (isAssistant() && !item.trashed
  ? html`<div class="actions ai-card-line"><button type="button" class="ghost" data-card="ai-wishes">${look()} ${herName()}</button>
  ${callButton("item", item.code, "card")}</div><div data-ai-asks="${item.code}"></div>` : "");

const placeOf = ({ kind, id }) => ({ kind, id, title: kind === "item" ? `${id} ${cardNow()?.item.title || ""}`.trim() : kind === "project"
  ? state.start.projects.find(project => project.key === id)?.title || id
  : document.querySelector(".top h1")?.textContent || id });

async function run(kind, id, title) {
  const wish = (await loadWishes()).find(entry => entry.title === title && entry.places?.includes(kind));
  await askAbout(placeOf({ kind, id }), wish);
  return false;
}

async function showWishes(kind, id) {
  await loadWishes();
  showActions(`${state.start.assistant.name}: чем помочь?`, "Ничего не меняет сама: сначала покажет, что предлагает.",
    [...wishesOf(kind).map(wish => [wish.title, () => run(kind, id, wish.title)]),
    ...(["item", "project", "ticket", "goal"].includes(kind) ? [["Поручить своему помощнику…", () => giveWork(kind, id)]] : []),
    ["Спросить своё", async () => (await openAssistant({ screen: "talk", place: placeOf({ kind, id }) }), false)]]);
}

// The work goes to a helper that does it alone and writes where it was asked.
async function giveWork(kind, id) {
  const { mates } = await api("ai_mates");
  const ready = mates.filter(mate => mate.state === "on");
  if (!ready.length) {
    toast("Своих помощников пока нет", { action: "Создать", onAction: () => openAssistant({ screen: "mates" }) });
    return false;
  }
  const values = await ask({ title: "Поручить помощнику", button: "Поручить",
    text: "Он прочитает всё сам и ответит словом здесь же. Изменения подождут твоего решения.",
    fields: [{ name: "mate", title: "Кому", options: ready.map(mate => [mate.id,
      `${mate.look} ${mate.name}${mate.role ? `: ${mate.role}` : ""}`]) },
      { name: "words", title: "Что сделать", type: "area", rows: 3 }] });
  if (values) {
    await api("ai_run", { mate: Number(values.mate), words: values.words, place: { kind, id: String(id) } });
    toast(`${ready.find(mate => mate.id === Number(values.mate)).name}: взялся. Ответ придёт сюда`);
  }
  return false;
}

// ---------------------------------------------------------------- what waits for a decision

const fieldName = name => (name.startsWith("custom:") ? `«${name.slice(7)}»` : name === "section" || name === "tags" ? nameOf(name)
  : fieldLabel(name));
const WHAT = { write: "написала", fill: "предлагает поля", decide: "советует идти дальше" };

export function askCard(entry) {
  const { answer = {} } = entry;
  return html`<article class="panelbox ai-decision" data-ask="${entry.id}"><p><b>${look()} По правилу <a
    href="#/rule/${entry.rule}">${entry.rule_title}</a></b> Мурка ${WHAT[entry.way]}${entry.item
    ? html` · <a href="#/item/${entry.item}">${entry.item} ${entry.title}</a>` : ""}</p>
    ${answer.words !== undefined ? html`<textarea rows="${Math.min(10, answer.words.split("\n").length + 2)}" data-ask-words
      aria-label="Слова Мурки, их можно поправить">${answer.words}</textarea>` : ""}
    ${answer.fields?.length ? html`<dl class="ai-fields">${answer.fields.map(({ name,
      value }) => html`<dt>${fieldName(name)}</dt><dd>${name.startsWith("custom:") ? value : valueText(name, value)}</dd>`)}</dl>` : ""}
    ${answer.titles?.length ? html`<ul>${answer.titles.map(title => html`<li>${title}</li>`)}</ul>` : ""}${answer.why
      ? html`<p class="muted">Почему: ${answer.why}</p>` : ""}
    ${entry.may_decide ? html`<div class="actions"><button type="button" class="primary" data-ai-decide="yes">Принять</button><button
      type="button" class="ghost danger" data-ai-decide="no">Отклонить</button></div>` : ""}</article>`;
}

document.addEventListener("click", ({ target }) => {
  const button = target.closest?.("[data-ai-decide]");
  const card = button?.closest("[data-ask]");
  if (card) {
    attempt(async () => {
      button.disabled = true;
      const words = card.querySelector("[data-ask-words]")?.value;
      const isYes = button.dataset.aiDecide === "yes";
      const answer = await api("rule_ask_decide", { id: Number(card.dataset.ask), yes: isYes,
        ...(isYes && words !== undefined ? { words } : {}) }).catch(error => {
        button.disabled = false;
        throw error;
      });
      toast(answer.state === "failed" ? `Не вышло: ${answer.problem}` : isYes ? "Сделано" : "Отклонено",
        { bad: answer.state === "failed" });
      card.remove();
      changed();
      if (openCode()) {
        await openCard(openCode(), { quiet: true });
      }
    });
  }
});

// A part that comes with an answer of its own: news draw the page anew, so what stood there is laid back at once, and the same words are
// not laid twice. Otherwise the part blinks, the page jumps and a press falls beside its button.
const lastWords = new Map();
export function layLast(place, name) {
  if (lastWords.has(name)) {
    place.innerHTML = lastWords.get(name);
  }
}
export function layWords(place, name, words) {
  if (!place.isConnected || (lastWords.get(name) === words && place.childElementCount)) {
    return;
  }
  lastWords.size > 20 && lastWords.clear();
  lastWords.set(name, words);
  place.innerHTML = words;
}

const known = new Map();
export async function fillAsks(layer) {
  const place = layer.querySelector("[data-ai-asks]");
  if (!place) {
    return;
  }
  const code = place.dataset.aiAsks;
  const draw = asks => {
    if (place.isConnected && !place.contains(document.activeElement)) {
      const shown = asks.filter(entry => ["ready", "asked", "queued"].includes(entry.state));
      const words = html`${shown.map(entry => (entry.answer ? askCard(entry)
        : html`<p class="muted">${look()} Правило «${entry.rule_title}»: ${entry.state === "ready"
        ? `Мурка ждёт решения, решает ${personName(entry.author)}` : entry.state === "queued"
        ? "Мурка возьмётся, когда освободится час" : "Мурка думает"}</p>`))}`.text;
      if (place.dataset.words !== words) {
        place.dataset.words = words;
        place.innerHTML = words;
      }
    }
  };
  draw(known.get(code) || []);
  const { asks } = await api("rule_asks", { code }).catch(() => ({ asks: [] }));
  known.clear();
  known.set(code, asks);
  draw(asks);
}

// ---------------------------------------------------------------- the page «Мурка»

let openedHash = "";
export const forgetScreen = () => {
  openedHash = location.hash.startsWith("#/assistant") ? openedHash : "";
};

// Helpers that may be called after «@» beside the people.
let callable = [];
export const loadCallable = async () => {
  callable = (await api("ai_mates")).mates.filter(mate => mate.state === "on");
};
export const matesLike = words => callable.filter(mate => mate.name.toLowerCase().replaceAll(" ", "_").includes(words)).slice(0, 4)
  .map(mate => ({ sign: mate.look, title: mate.name, hint: "помощник ответит здесь", text: `@${mate.name.replace(/\s+/g, "_")}` }));

export async function loadAssistant() {
  if (!isAssistant()) {
    return { isClosed: true };
  }
  const [, name = "", id = ""] = location.hash.match(/^#\/assistant\/([a-z]+)(?:\/([^/?]+))?/) || [];
  // News read the page again: the screen of the address is opened once, when the person comes to it.
  if (SCREENS.includes(name) && openedHash !== location.hash) {
    openedHash = location.hash;
    attempt(() => openScreen(name, decodeURIComponent(id)));
  }
  const [{ asks }, { runs }, { mates }] = await Promise.all([api("rule_asks", { mine: true }), api("ai_runs", { state: "asks" }),
    api("ai_mates"), loadWishes()]);
  return { asks, runs, mates };
}

const screenButton = (screen, title) => html`<button type="button" class="ghost" data-act="ai-screen"
  data-screen="${screen}">${title}</button>`;
export function assistantView({ isClosed, asks = [], runs = [], mates = [] }) {
  if (isClosed) {
    return html`<div class="empty"><h2>Мурка выключена</h2><p>Включает её владелец студии: «Управление», «Что включено в
    студии».</p></div>`;
  }
  const ready = asks.filter(entry => entry.state === "ready");
  const waits = Object.entries(Object.groupBy(asks.filter(entry => entry.state === "queued"), entry => entry.rule));
  const nameOfMate = id => mates.find(mate => mate.id === id)?.name || state.start.assistant.name;
  return html`<div class="overview ai-page"><section class="panelbox"><h3>Ждёт твоего решения</h3>${ready.length || runs.length ? ""
    : html`<p class="muted">Ничего не ждёт. Здесь появится то, что Мурка
      подготовила по правилам и поручениям.</p>`}${ready.map(askCard)}${runs.map(entry => html`<div class="linkline"><span
        class="grow"><b>${nameOfMate(entry.mate)}</b> ${entry.reason_words}, ${ago(entry.created)}</span>
      <button type="button" class="primary" data-act="ai-screen" data-screen="run"
        data-id="${entry.id}">Посмотреть</button></div>`)}</section>
    ${waits.length ? html`<section class="panelbox"><h3>Ждут своего часа</h3><p
      class="muted">Правило дошло до предела вопросов за час. Остальное Мурка спросит сама, когда час пройдёт.</p>${waits.map(([rule,
        list]) =>
      queueLine(rule, list.length, list[0].rule_title))}</section>` : ""}
    <section class="panelbox"><h3>Что умеет</h3><div class="actions">${screenButton("talk", "Разговор")}${screenButton("mates",
      "Свои помощники")}${screenButton("skills", "Умения")}${screenButton("memory", "Память и пожелания")}
      ${state.start.assistant.parts.sounds ? screenButton("meetings", "Встречи и записи") : ""}${state.start.assistant.parts.alone
        ? screenButton("timers", "По расписанию") : ""}${screenButton("usage", "Расход")}
      ${state.start.me.role === "owner" ? screenButton("owner", "Настройки студии") : ""}</div></section>
    <section class="panelbox"><h3>Начать новое</h3><div class="actions">${(wishes
      || []).filter(wish => !wish.places).map(wish => html`<button type="button" class="chipbutton" data-act="ai-wish" data-kind=""
      data-title="${wish.title}">${wish.title}</button>`)}</div></section></div>`;
}

export const queueLine = (rule, total, title = "") => html`<div class="linkline"><span
  class="grow">${title ? html`<a href="#/rule/${rule}">${title}</a>: ` : ""}${plural(total, "вопрос ждёт", "вопроса ждут",
    "вопросов ждут")}</span>
  <button type="button" class="primary" data-act="ai-queue" data-rule="${rule}" data-go="1">Спросить сейчас</button><button type="button"
    class="ghost danger" data-act="ai-queue" data-rule="${rule}">Отменить</button></div>`;

// The news of a week in ten lines: a press above the list, the answer beside it.
export const inboxLine = route => (isAssistant() && route.page === "inbox" ? html`<div class="notpaper ai-inbox"><button type="button"
  class="chipbutton" data-act="ai-wish" data-kind="" data-title="Коротко о входящих">${look()} Коротко о входящих</button></div>` : "");

// ---------------------------------------------------------------- what it noticed by itself

const advice = { place: null, list: [], time: 0 };
const AGAIN_MS = 300000;
const adviceProject = route => (route?.page === "items" ? route.project : "");
const hasAdvice = route => isAssistant() && state.start.assistant.parts.advice
  && (route.page === "my" || (route.page === "items" && !!route.project));

const adviceWords = () => html`${advice.list.map(entry => html`<div class="ai-advice notpaper" role="status"><span
  class="grow">${look()} ${entry.words}</span>
  <button type="button" class="primary small" data-act="ai-advice" data-id="${entry.id}">Что делать?</button><button type="button"
    class="ghost small" data-act="ai-advice-hide" data-id="${entry.id}">Не сейчас</button></div>`)}`;
// Only its own line is drawn anew: the answer may come while the page itself is still loading.
const drawAdvice = () => {
  const place = document.querySelector("[data-ai-notices]");
  if (place) {
    place.innerHTML = adviceWords().text;
  }
};

export function adviceLine(route) {
  if (!hasAdvice(route)) {
    return "";
  }
  const project = adviceProject(route);
  if (advice.place !== project || Date.now() - advice.time > AGAIN_MS) {
    Object.assign(advice, { place: project, list: advice.place === project ? advice.list : [], time: Date.now() });
    api("ai_advice", project ? { project } : {}).then(answer => {
      if (advice.place === project) {
        advice.list = answer.advice;
        drawAdvice();
      }
    }, () => {});
  }
  return html`<div data-ai-notices>${adviceWords()}</div>`;
}

export const PLACE_ACTIONS = {
  "ai-toggle": async () => (await import("tracker/ai_panel")).toggleAssistant(),
  "ai-wishes": ({ kind, id }) => showWishes(kind, id),
  async "ai-wish"({ kind, id, title }) {
    if (kind) {
      await run(kind, id, title);
      return;
    }
    await askAbout(null, (await loadWishes()).find(wish => wish.title === title && !wish.places));
  },
  "ai-give": ({ kind, id }) => giveWork(kind, id),
  "ai-screen": ({ screen, id = "" }) => openScreen(screen, id),
  async "ai-queue"({ rule, go }) {
    const answer = await api("rule_ask_queue", { rule: Number(rule), go: !!go });
    toast(go ? `Спрошено: ${answer.asked}` : `Отменено: ${answer.cancelled}`);
    changed();
  },
  async "ai-advice"({ id }) {
    const entry = advice.list.find(line => line.id === id);
    const project = id.split(":")[1];
    await askAbout(project ? placeOf({ kind: "project", id: project }) : null, entry);
  },
  async "ai-advice-hide"({ id }) {
    await api("ai_advice_hide", { id });
    advice.list = advice.list.filter(line => line.id !== id);
    toast("Напомню через две недели", { action: "Никогда", onAction: () => attempt(() => api("ai_advice_hide", { id, never: true })) });
    drawAdvice();
  },
  "ai-call": ({ kind, id }) => startCall(kind, id),
};
export const CARD_ACTIONS_OF_AI = {
  "ai-wishes": () => showWishes("item", openCode()),
  "ai-call": ({ id }) => startCall("item", id),
};

// `A-run/12` and the like: where a notice of the assistant leads.
export function placeOfHelper(item) {
  const [kind, ...rest] = String(item).startsWith("A-") ? item.slice(2).split("/") : [];
  return !kind ? "" : kind === "ask" ? "#/assistant" : kind === "call" ? `#/call/${rest.map(encodeURIComponent).join("/")}`
    : `#/assistant/${[kind, ...rest].join("/")}`;
}
