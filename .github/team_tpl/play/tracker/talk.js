// The talk under a record (block W): answers under the words they belong to, signs, pinned words, who will hear it, events between the words. The form
// keeps what is typed in card.js (drafts); everything else that is open here lives in `look` and dies with the page.
import { debounce, fullTime, ago, html, icon, markdown, raw, toast } from "tracker/base";
import { api, attempt, authorWords, canEdit, isGuest, isOwner, personName, state } from "tracker/api";
import { avatar } from "tracker/views";
import { ask, askSure } from "tracker/dialogs";
import { act, cardNow, openCard, wordsOfChange } from "tracker/card";
import { showActions } from "tracker/access_kit";
import { pickSign, wordBox } from "tracker/word_box";
import { prefOf } from "tracker/look";

const SHOWS = { words: "Только слова", all: "Слова и события", events: "Только события" };
const LOOK_KEY = "studio_talk";
const look = { show: "words", order: "old", ...JSON.parse(localStorage.getItem(LOOK_KEY) || "{}") };
const opened = new Set();
let answering = null;
let heard = { text: null, people: [], called: [], outside: [] };

const mine = comment => comment.author === state.start.me.person;
const nameOf = author => author.includes("@") ? authorWords(author) : personName(author);
const cleanAuthor = author => author.split("@")[0].split("/")[0];

export function signsUnder(target, reactions) {
  const signs = [...new Set(reactions.filter(row => row.target === target).map(row => row.sign))];
  return isGuest() ? "" : html`${signs.map(sign => {
    const people = reactions.filter(row => row.target === target && row.sign === sign).map(row => row.person);
    return html`<button type="button" class="ghost small wk-sign ${people.includes(state.start.me.person) ? "on" : ""}" data-react="${target}" data-sign="${sign}" title="${people.map(personName).join(", ")}"
      aria-pressed="${people.includes(state.start.me.person)}">${sign} ${people.length}</button>`;
  })}<button type="button" class="ghost small wk-addsign" data-react="${target}" title="Ответить значком" aria-label="Ответить значком">☺+</button>`;
}

function wordsOf(comment, { reactions = [] }, isAnswer = false) {
  return html`<article class="comment ${isAnswer ? "wk-answer" : ""} ${comment.pinned ? "wk-pinned" : ""}" id="words-${comment.id}">${avatar(cleanAuthor(comment.author))}
        <div><b>${nameOf(comment.author)}</b> <span class="muted" title="${fullTime(comment.created)}">${ago(comment.created)}${comment.edited ? ", исправлено" : ""}</span>
        ${comment.file ? html`<button type="button" class="ghost small" data-view="${comment.file}" data-pin="${comment.id}">${comment.page ? `Страница ${comment.page}` : "Место на картинке"}</button>` : ""}
        <div class="text">${markdown(comment.text)}</div><div class="wk-under"><button type="button" class="ghost small" data-like="c${comment.id}" aria-label="Нравится">${icon("heart", 14)} ${comment.likes
          || ""}</button>${signsUnder(`c${comment.id}`, reactions)}
        <button type="button" class="ghost small" data-answer="${comment.reply_to || comment.id}" data-to="${cleanAuthor(comment.author)}">Ответить</button>${mine(comment) || isOwner() ? html`<button type="button"
          class="ghost small" data-comment-edit="${comment.id}">Изменить</button>` : ""}<button type="button" class="ghost small" data-words-more="${comment.id}" title="Ещё" aria-label="Ещё о словах">⋯</button></div></div></article>`;
}

function thread(comment, whole) {
  const answers = whole.comments.filter(other => other.reply_to === comment.id);
  const isOpen = answers.length < 3 || opened.has(comment.id);
  return html`${wordsOf(comment, whole)}${answers.length > 2 ? html`<button type="button" class="ghost small wk-answers" data-answers="${comment.id}" aria-expanded="${isOpen}">${isOpen ? "Скрыть ответы"
    : `Ответы: ${answers.length}`}</button>` : ""}${isOpen ? answers.map(answer => wordsOf(answer, whole, true)) : ""}`;
}

const eventLine = change => html`<div class="change"><span class="muted" title="${fullTime(change.created)}">${ago(change.created)}, ${authorWords(change.author)}</span> ${wordsOfChange(change)}</div>`;

export function talkBlock(whole, draft) {
  const { item, comments, history = [] } = whole;
  const known = new Set(comments.map(comment => comment.id));
  const roots = comments.filter(comment => !comment.reply_to || !known.has(comment.reply_to));
  const pinned = comments.filter(comment => comment.pinned).sort((first, second) => second.pinned - first.pinned);
  const events = history.filter(change => change.field !== "position");
  const lines = [...(look.show === "events" ? [] : roots.map(comment => ({ time: comment.created, view: () => thread(comment, whole) }))),
    ...(look.show === "words" ? [] : events.map(change => ({ time: change.created, view: () => eventLine(change) })))]
    .sort((first, second) => look.order === "old" ? first.time - second.time : second.time - first.time);
  const answered = answering?.code === item.code ? comments.find(comment => comment.id === answering.id) : null;
  const follow = prefOf("mention_follow") || "ask";
  return html`<section class="wk-talk"><h3>Комментарии ${roots.length + events.length > 2 || look.show !== "words" ? html`<span class="wk-talklook"><select data-talk="show" aria-label="Что показать в ленте">${Object.entries(SHOWS).map(([name, title]) =>
    html`<option value="${name}" ${name === look.show ? raw("selected") : ""}>${title}</option>`)}</select><select data-talk="order" aria-label="Порядок ленты">${[["old", "Старые сверху"], ["new", "Новые сверху"]].map(([name, title]) =>
    html`<option value="${name}" ${name === look.order ? raw("selected") : ""}>${title}</option>`)}</select></span>` : ""}</h3>
    ${pinned.map(comment => html`<div class="wk-pin">${icon("flag", 14)} <a href="#/item/${item.code}?words=${comment.id}" data-to-words="${comment.id}"><b>${nameOf(comment.author)}:</b> ${comment.text.slice(0, 160)}</a></div>`)}
    ${lines.map(entry => entry.view())}
        <form data-cardform="comment" class="stack">${answered ? html`<p class="wk-answering">Ответ: <b>${nameOf(answered.author)}</b> «${answered.text.slice(0, 60)}» <button type="button" class="ghost small" data-answer=""
          aria-label="Не отвечать на эти слова">✕</button></p>` : ""}
        ${wordBox({ id: "comment", value: draft, rows: 2, label: "Комментарий", placeholder: "Комментарий. @имя позовёт человека, / вставит", more: raw("data-inside") })}
        ${state.start.has_work && !isGuest() ? html`<p class="muted wk-hears" id="wk-hears" aria-live="polite">${hearsWords(follow)}</p>` : ""}
        <button class="primary">Отправить</button></form></section>`;
}

// ---------------------------------------------------------------- who hears it

function hearsWords(follow) {
  const { people, called, outside } = heard;
  const names = list => list.map(personName).join(", ");
  return html`${people.length ? `Услышат: ${names(people)}` : heard.text === null ? "" : "Весть никому не придёт: позови через @"}${outside.length ? html` <b class="late">Не видят эту запись: ${names(outside)}</b>` : ""}
    ${called.length && follow === "ask" ? html`<label class="flag"><input type="checkbox" name="follow" checked> Добавить названных в наблюдатели</label>` : ""}`;
}

const askHears = debounce(async text => {
  const code = cardNow()?.item.code;
  const answer = code && await api("comment_hears", { code, text }).catch(() => null);
  // The words may be sent or wiped out while the service was thinking.
  if (answer && cardNow()?.item.code === code && !(text && !document.getElementById("comment")?.value)) {
    heard = { code, text, ...answer };
    const place = document.getElementById("wk-hears");
    if (place) {
      place.innerHTML = hearsWords(prefOf("mention_follow") || "ask").text;
    }
  }
}, 350);

// Asked only when somebody writes: a card that is only looked at costs nothing more.
document.addEventListener("focusin", event => event.target.id === "comment" && heard.code !== cardNow()?.item.code && state.start.has_work && !isGuest() && askHears(event.target.value));
document.addEventListener("input", event => {
  if (event.target.id === "comment" && state.start.has_work && !isGuest()) {
    const names = text => (text.match(/@[\w]+|#\/team\/[\w-]+/g) || []).join();
    if (names(event.target.value) !== names(heard.text || "")) {
      askHears(event.target.value);
    }
  }
});

export async function sendWords(form) {
  const text = form.elements.text.value.trim();
  if (!text) {
    return false;
  }
  const { item } = cardNow();
  const reply = answering?.code === item.code ? { reply_to: answering.id } : {};
  const wish = prefOf("mention_follow") || "ask";
  const follow = !state.start.has_work || isGuest() ? {} : { follow: wish === "always" || wish === "ask" && !!form.elements.follow?.checked };
  const answer = await act("comment", { text, ...reply, ...follow });
  if (answer) {
    answering = null;
    heard = { text: null, people: [], called: [], outside: [] };
  }
  return answer;
}

// ---------------------------------------------------------------- presses

const addressOfWords = id => `${location.origin}${location.pathname}#/item/${cardNow().item.code}?words=${id}`;
const again = () => openCard(cardNow().item.code, { quiet: true });

async function makeItem(comment) {
  const { item } = cardNow();
  const values = await ask({ title: "Запись из этих слов", button: "Создать", fields: [
    { name: "title", title: "Что сделать", value: comment.text.replace(/[*_`#>]/g, "").split("\n")[0].slice(0, 100), required: true },
    { name: "type", title: "Тип", value: "task", options: [["task", "задача"], ["bug", "баг"], ["change", "правка"]] },
    { name: "project", title: "Проект", value: item.project || "", options: state.start.projects.filter(project => project.status === "active").map(project => [project.key, project.title]) }] });
  if (values) {
    const made = await api("item_from_words", { comment: comment.id, ...values });
    toast(`${made.item.code} создана`, { action: "Открыть", onAction: () => { location.hash = `#/item/${made.item.code}`; } });
    window.dispatchEvent(new CustomEvent("tracker:changed"));
    await again();
  }
  return false;
}

function moreOf(id) {
  const comment = cardNow().comments.find(entry => entry.id === id);
  const run = action => async () => {
    await action();
    await again();
    return false;
  };
  showActions("Эти слова", "", [
    ["Скопировать ссылку", async () => {
      await navigator.clipboard.writeText(addressOfWords(id));
      toast("Ссылка скопирована");
      return false;
    }],
    ...(isGuest() ? [] : [[comment.pinned ? "Открепить" : "Закрепить сверху", run(() => api("comment_pin", { id, on: !comment.pinned }))]]),
    ...(canEdit() ? [["Сделать записью", () => makeItem(comment)]] : []),
    ...(mine(comment) || isOwner() ? [["Удалить", async () => {
      if (await askSure("Удалить слова?", "Они исчезнут у всех. Ответы под ними останутся.", "Удалить")) {
        await api("comment_edit", { id });
        await again();
      }
      return false;
    }, true]] : []),
  ]);
}

// Which words the address names: they are shown, their thread opens, the page goes to them once.
let pointed = "";

export function pointAtWords(layer, id = Number(location.hash.match(/^#\/item\/[^?]+\?.*words=(\d+)/)?.[1]), isAsked = false) {
  const mark = `${cardNow()?.item.code}:${id}`;
  if (!id || (!isAsked && pointed === mark)) {
    return;
  }
  const comment = cardNow().comments.find(entry => entry.id === id);
  if (!comment) {
    return;
  }
  pointed = mark;
  let place = layer.querySelector(`#words-${id}`);
  if (!place) {
    opened.add(comment.reply_to);
    look.show = look.show === "events" ? "words" : look.show;
    window.dispatchEvent(new CustomEvent("tracker:card-render"));
    place = layer.querySelector(`#words-${id}`);
  }
  place?.classList.add("wk-pointed");
  place?.scrollIntoView({ block: "center" });
}

export async function react(target, sign = "") {
  const chosen = sign || await pickSign();
  if (chosen) {
    await api("react", { target, sign: chosen });
  }
  return !!chosen;
}

export function talkClick(target) {
  const { dataset } = target;
  if (dataset.react) {
    attempt(async () => await react(dataset.react, dataset.sign) && again());
  } else if (dataset.answer !== undefined) {
    answering = dataset.answer ? { code: cardNow().item.code, id: Number(dataset.answer) } : null;
    window.dispatchEvent(new CustomEvent("tracker:card-render"));
    const box = document.getElementById("comment");
    box.focus();
    if (dataset.to && !box.value.trim() && dataset.to !== state.start.me.person && state.start.people.some(person => person.id === dataset.to)) {
      box.value = `@${dataset.to} `;
      box.dispatchEvent(new Event("input", { bubbles: true }));
      box.setSelectionRange(box.value.length, box.value.length);
    }
  } else if (dataset.answers) {
    const id = Number(dataset.answers);
    opened[opened.has(id) ? "delete" : "add"](id);
    window.dispatchEvent(new CustomEvent("tracker:card-render"));
  } else if (dataset.wordsMore) {
    moreOf(Number(dataset.wordsMore));
  } else {
    return false;
  }
  return true;
}

export function talkChange(target) {
  if (!target.dataset?.talk) {
    return false;
  }
  look[target.dataset.talk] = target.value;
  localStorage.setItem(LOOK_KEY, JSON.stringify(look));
  window.dispatchEvent(new CustomEvent("tracker:card-render"));
  return true;
}

