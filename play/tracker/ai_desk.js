// The assistant of the service desk on the page: a sender asks before a ticket is written, the lead sets it up, a new ticket gets a
// queue, solved tickets
// become articles. The server's part: Tools/Tracker/core/service_helper.mjs.
import { changed } from "tracker/hooks";
import { face, html, markdown, toast } from "tracker/base";
import { api, attempt, state } from "tracker/api";
import { ask } from "tracker/dialogs";
import { isAssistant } from "tracker/ai_panel";
import { layLast, layWords } from "tracker/ai_places";
import { askWaiting } from "tracker/ai_words";
import { PRIORITY_LABEL } from "tracker/views";
import { press } from "tracker/service_kit";

// ---------------------------------------------------------------- the sender: first the assistant, then a person

const LOOK_MS = 1500;
const LONG_MS = 60000;
let talk = null;
export const askHelperPart = ({ helper, id }) => (helper ? html`<section class="panelbox svc-page ai-sender"
  data-ai-talk="${id}"><h3>Спросить Мурку</h3><p>${helper.hello
  || "Отвечу сразу, если ответ есть в наших статьях."}</p>
  <p class="muted">Это программа: она может ошибиться, человек всегда рядом.</p><div data-ai-lines
  aria-live="polite"></div>
  <form data-ai-ask class="inline"><input name="text" maxlength="1000" required autocomplete="off" placeholder="Твой вопрос"
    aria-label="Вопрос Мурке"><button class="primary">Спросить</button></form>
  <div class="actions" data-ai-after hidden><button type="button" class="primary" data-ai-solved>Помогло</button><button type="button"
    class="ghost" data-ai-person>Позвать человека</button></div></section>` : "");

const linkOf = ({ link, title }, page) => (link.startsWith("article:") ? html`<a href="#/ask/${page}?article=${link.slice(8)}">${title}</a>`
  : /^https:\/\//.test(link) ? html`<a href="${link}" target="_blank" rel="noopener noreferrer nofollow">${title}</a>` : title);
const lineOf = (line, page) => html`<article class="svc-message s-${line.side === "sender" ? "sender"
  : "us"}"><p><b>${line.side === "sender" ? "Ты" : "Мурка"}</b></p><div class="text">${markdown(line.text)}</div>
  ${line.sources.length ? html`<p class="muted">Откуда: ${line.sources.map((source,
    index) => html`${index ? ", " : ""}${linkOf(source, page)}`)}</p>` : ""}</article>`;

function showTalk(box, shown, note = "") {
  const page = box.dataset.aiTalk;
  box.querySelector("[data-ai-lines]").innerHTML = html`${shown.words.map(line => lineOf(line, page))}${note
    ? html`<p class="muted" role="status">${note}</p>` : ""}`.text;
  const last = shown.words.at(-1);
  const isAnswered = last?.side === "helper" && !shown.waits;
  box.querySelector("[data-ai-after]").hidden = !isAnswered;
  box.querySelector("[data-ai-solved]").hidden = !last?.is_known;
  box.querySelector("[data-ai-ask] button").disabled = shown.waits;
}
const keyOf = page => (/^\d{1,9}$/.test(page) ? { queue: Number(page) } : { key: page });

async function askNow(form) {
  const box = form.closest("[data-ai-talk]");
  const page = box.dataset.aiTalk;
  const text = form.elements.text.value.trim();
  if (!text) {
    return;
  }
  const known = talk?.page === page ? { id: talk.id, secret: talk.secret } : {};
  const answer = await api("service_helper_ask", { ...keyOf(page), text, ...known });
  talk = { page, secret: known.secret || answer.secret, id: answer.id };
  form.reset();
  const started = Date.now();
  for (;;) {
    const { talk: shown } = await api("service_helper_talk", { id: talk.id, secret: talk.secret });
    if (!box.isConnected) {
      return;
    }
    const isLong = Date.now() - started > LONG_MS;
    showTalk(box, shown, shown.waits ? isLong ? "Мурка молчит дольше обычного. Можно не ждать и написать людям."
      : answer.awake === false ? "Мурка сейчас может отвечать долго. Можно сразу написать людям."
      : "Ищу в статьях…" : "");
    if (!shown.waits || Date.now() - started > LONG_MS * 10) {
      return;
    }
    if (isLong) {
      box.querySelector("[data-ai-after]").hidden = false;
      box.querySelector("[data-ai-solved]").hidden = true;
    }
    await new Promise(resolve => setTimeout(resolve, LOOK_MS));
  }
}

document.addEventListener("submit", event => {
  if (event.target.matches("[data-ai-ask]")) {
    event.preventDefault();
    event.stopPropagation();
    attempt(() => askNow(event.target));
  }
}, true);
document.addEventListener("click", ({ target }) => {
  const box = target.closest?.("[data-ai-talk]");
  if (box && target.closest("[data-ai-solved]")) {
    attempt(async () => {
      await api("service_helper_close", { id: talk.id, secret: talk.secret });
      talk = null;
      box.innerHTML = html`<h3>Рады помочь</h3><p>Появится новый вопрос, открой эту страницу снова.</p>`.text;
    });
  } else if (box && target.closest("[data-ai-person]")) {
    const form = document.querySelector("[data-form=svc-ask]");
    const first = [...box.querySelectorAll(".svc-message.s-sender .text")][0]?.textContent.trim() || "";
    const title = form.elements.title;
    title.value ||= first.slice(0, 200);
    title.dispatchEvent(new Event("input", { bubbles: true }));
    form.scrollIntoView({ behavior: "smooth", block: "start" });
    title.focus({ preventScroll: true });
  }
});

// The ticket is written: the talk before it goes along, so nobody has to tell everything twice.
export async function handOver(ticket) {
  if (talk) {
    await api("service_helper_hand", { id: talk.id, secret: talk.secret, ticket: ticket.id,
      ...(ticket.secret ? { ticket_secret: ticket.secret } : {}) }).catch(() => {});
    talk = null;
  }
}

// ---------------------------------------------------------------- the lead sets it up

const line = (title, words) => html`<div class="fld-row"><span class="fld-name">${title}</span><span class="grow">${words}</span></div>`;
const TONES = [["", "обычный"], ["plain", "просто и коротко"], ["friendly", "тепло, по-дружески"], ["business", "сухо и по делу"]];
export const queueHelperPart = ({ helper, queue }) => (helper && state.start.assistant ? html`<section class="panelbox"><h3>Мурка</h3>
  ${line("Отвечает", helper.answers ? helper.outside ? "студии и людям без входа" : "студии на странице заявок"
    : "никому")}${line("Откуда берёт ответ", `выпущенные статьи этой очереди${helper.sites.length
    ? ` и страниц сайтов: ${helper.sites.length}` : ""}`)}
  ${line("Указания", helper.rules || "нет")}${line("Сразу звать человека", helper.call.join(", ")
    || "когда попросят")}${line("Новые заявки", helper.route ? helper.route_alone ? "сама ставит очередь и разряд, если уверена"
    : "предлагает очередь и разряд, решает человек" : "не разбирает")}<p
    class="muted">Чего нет в статьях, того Мурка не знает и так и говорит.</p>
  <div class="actions">${press("ai-desk-set", "Настроить", { id: queue.id })}</div></section>` : "");

async function setHelper({ id }, { extra: { helper } }) {
  const isBoss = state.start.me.role === "owner";
  const { sites } = await api("ai_sites").catch(() => ({ sites: [] }));
  const ready = sites.filter(site => site.read);
  const values = await ask({ title: "Мурка в очереди", fields: [{ name: "answers", title: "Отвечать студии на странице заявок",
    type: "flag", value: helper.answers },
    ...(isBoss || helper.outside ? [{ name: "outside", title: "Отвечать и людям без входа", type: "flag", value: helper.outside }] : []),
      { name: "hello", title: "Слова над вопросом", value: helper.hello },
    { name: "rules", title: "Указания Мурке", type: "area", rows: 4, value: helper.rules,
      hint: "Например: обращайся на «вы», про сроки выпуска не говори" },
        { name: "tone", title: "Тон", options: TONES, value: helper.tone || "" },
    { name: "call", title: "Слова, при которых сразу звать человека", value: helper.call.join(", "),
      hint: "Через запятую: жалоба, возврат денег" },
    ...(ready.length ? [{ name: "sites", title: "Страницы сайтов", type: "checks", value: helper.sites,
      options: ready.map(site => [site.address, site.title]) }] : []),
    { name: "day", title: "Вопросов за день, не больше", type: "number", value: helper.day },
      { type: "section", title: "Разбор новых заявок", isOpen: helper.route },
    { name: "route", title: "Предлагать очередь, разряд и важность", type: "flag", value: helper.route },
    ...(isBoss || helper.route_alone ? [{ name: "route_alone", title: "Ставить самой, когда уверена", type: "flag",
      value: helper.route_alone }] : [])] });
  if (values) {
    await api("service_helper_set", { queue: Number(id), ...values, day: Number(values.day),
      call: values.call.split(",").map(word => word.trim()).filter(Boolean) });
    toast("Мурка настроена");
    changed();
  }
}

// ---------------------------------------------------------------- one ticket: a queue for it, an article out of it

export function ticketHint({ hint, ticket, may_route: mayRoute }) {
  const words = hint?.state === "ready" ? [hint.moves ? `очередь «${hint.queue_title}»` : "", hint.category ? `разряд «${hint.category}»`
    : "", hint.priority !== ticket.priority
    ? `важность «${PRIORITY_LABEL[hint.priority]}»` : ""].filter(Boolean).join(", ") : "";
  return html`${hint?.state === "ready" ? html`<section class="panelbox ai-decision"><h3>${face(state.start.assistant?.look)} Мурка предлагает</h3><p>${words}</p>${hint.why ? html`<p class="muted">Почему: ${hint.why}</p>` : ""}
    <div class="actions">${press("ai-route", "Принять", { id: ticket.id, yes: "1" }, "primary")}${press("ai-route", "Нет",
      { id: ticket.id })}</div></section>` : ""}
    ${hint?.state === "asked" ? html`<p class="muted">${face(state.start.assistant?.look)} Мурка выбирает очередь и разряд…</p>` : ""}
    ${mayRoute && ticket.means !== "solved" && !["ready", "asked"].includes(hint?.state)
      ? press("ai-route-ask", "Разобрать Муркой", { id: ticket.id }) : ""}
    ${ticket.means === "solved" && isAssistant() ? press("ai-article", "Сделать статью", { ticket: ticket.id }) : ""}`;
}

// The draft opens in the usual window of an article: nothing is saved until the person has read it.
async function writeArticle({ ticket, base = "", lack = "" }) {
  const { bases } = await api("kb_bases");
  const { answer } = await askWaiting("service_article", { ticket: Number(ticket) }, "Пишу черновик статьи");
  if (!answer.body.trim()) {
    toast(answer.why || "Решения в переписке нет: статью писать не из чего", { bad: true });
    return;
  }
  const values = await ask({ title: "Черновик статьи", button: "Сохранить черновик",
    text: "Проверь: в статье не должно быть имён и подробностей отправителя. Читатели увидят её, когда выпустишь.",
    fields: [{ name: "base", title: "База знаний", value: base, options: bases.map(entry => [entry.id, entry.title]) },
      { name: "title", title: "Название", value: answer.title, required: true },
      { name: "body", title: "Текст", type: "area", rows: 12, value: answer.body }] });
  if (values) {
    const { id } = await api("kb_article_save", { base: Number(values.base), title: values.title, body: values.body });
    if (lack) {
      await api("kb_lack_done", { base: Number(base), id: Number(lack) }).catch(() => {});
    }
    toast("Черновик сохранён");
    location.hash = `#/article/${id}`;
  }
}

// Solved tickets where the assistant had no article: what to write next.
export const lacksPlace = ({ base }) => (base?.level === "edit" && base.queue && isAssistant()
  ? html`<div data-ai-lacks="${base.id}"></div>` : "");
export async function fillLacks(root) {
  const place = root.querySelector("[data-ai-lacks]");
  if (place) {
    const base = place.dataset.aiLacks;
    layLast(place, `lacks:${base}`);
    const { lacks } = await api("kb_lacks", { base: Number(base) }).catch(() => ({ lacks: [] }));
    if (place.isConnected) {
      layWords(place, `lacks:${base}`, lacks.length ? html`<section class="panelbox"><h3>Знаний не хватило</h3><p
        class="muted">Мурка не нашла статью, а люди эти заявки решили.</p>${lacks.map(row => html`<div class="kb-line">
        <a class="grow" href="#/ticket/${row.ticket}">${row.number} ${row.title}</a>${press("ai-article", "Черновик статьи",
          { ticket: row.ticket, base, lack: row.id }, "ghost small")}
        ${press("ai-lack-away", "Не нужна", { base, id: row.id }, "ghost small")}</div>`)}</section>`.text : "");
    }
  }
}

export const helperNumbers = ({ helper }) => (helper?.talks ? html`<section class="panelbox"><h3>Мурка</h3><div
  class="svc-tiles">${[["Решила сама", helper.share === null ? "–" : `${helper.share}%`],
  ["Вопросов ему", helper.talks], ["Помогло", helper.solved], ["Передал людям", helper.handed],
    ["Не нашёл статью", helper.missed]].map(([title, value]) => html`<div class="panelbox"><b>${value}</b>
  <span class="muted">${title}</span></div>`)}</div><p
    class="muted">Доля: сколько людей получили ответ и нажали «Помогло» среди всех, кто обратился.</p></section>` : "");

export const DESK_AI_ACTIONS = {
  "ai-desk-set": setHelper,
  async "ai-route"({ id, yes }) {
    await api("service_route_decide", { id: Number(id), yes: !!yes });
    toast(yes ? "Принято" : "Оставили как есть");
    changed();
  },
  async "ai-route-ask"({ id }) {
    const answer = await api("service_route_offer", { id: Number(id) });
    toast(answer.state === "failed" ? answer.problem : "Мурка смотрит заявку", { bad: answer.state === "failed" });
    changed();
  },
  "ai-article": writeArticle,
  async "ai-lack-away"({ base, id }) {
    await api("kb_lack_done", { base: Number(base), id: Number(id) });
    changed();
  },
};
