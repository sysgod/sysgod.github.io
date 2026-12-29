// The inbox (spec WK-06, core/inbox.mjs): news gathered by page, a filter, read and unread one by one, an archive, an answer and a decision
// right here, reminders put off, the same list pinned beside a page, a digest of the week. A half written answer lives in `drafts`, so news
// that comes meanwhile never takes it away.
import { helperPlaceOf } from "./ai_wiki.js";
import { call } from "./api.js";
import { button, icon, iconButton, make, openMenu, timeText, toast } from "./dom.js";
import { pageName } from "./pagelist.js";
import { pageAddress } from "./render.js";
import { put, soft } from "./screens.js";
import { drawCrumbs, loadUnread } from "./side.js";
import { actions, isPhone, problemText } from "./state.js";

const KINDS = { "": "Все виды", mention: "Вас упомянули", reply: "Ответы", comment: "Комментарии", update: "Изменения страниц",
  suggest: "Предложенные правки", decided: "Решения по вашим правкам", assign: "Вас назначили", access: "Доступ", ask: "Просьбы",
  answer: "Ответы на просьбы", rule: "Правила таблиц", verify: "Пора проверить", keys: "Программы и ключи", digest: "Сводка недели",
  helper: "Мурка" };
const SHOWS = { all: "Все", unread: "Новые", archive: "Архив" };
const TALKS = ["mention", "reply", "comment"];
const PINNED = "wiki_inbox_pinned";
const SHOWN_IN_GROUP = 4;
const SWIPE_PX = 90;
const drafts = new Map();                 // number of the news -> an answer that is not sent yet
const filter = { show: "all", kind: "", path: "" };
const say = error => toast(problemText(error));

const placeOf = entry => {
  if (entry.kind === "digest") {
    return "#/digest";
  }
  if (entry.kind === "helper") {
    return helperPlaceOf(entry.thing);
  }
  if (!entry.path) {
    return entry.kind === "ask" || entry.kind === "answer" ? "#/spaces" : "#/inbox";
  }
  return pageAddress(entry.path, /^(comment|suggestion):\d+$/.test(entry.thing || "") ? entry.thing : "");
};

// Drawn into any box: the screen of the inbox and the list beside a page are the same.
export function createInbox({ isBeside = false } = {}) {
  const list = make("div", { class: "inbox-list" });
  const root = make("div", { class: `inbox ${isBeside ? "is-beside" : ""}` });
  const opened = new Set();
  let number = 0;

  async function change(given, words, back) {
    try {
      await call("inbox_set", given);
      if (words) {
        toast(words, back && { label: "Вернуть", run: () => change(back) });
      }
    } catch (error) {
      say(error);
    }
    await refresh();
  }
  const archive = (entries, on = true) => change({ ids: entries.map(entry => entry.id), archived: on },
    on ? "Убрано в архив" : "Вернули во «Входящие»", { ids: entries.map(entry => entry.id), archived: !on });

  // ---------------- one piece of news ----------------
  function answerForm(entry) {
    const field = make("textarea", { rows: 2, "aria-label": `Ответ: ${entry.title}`, placeholder: "Ответить…",
      oninput: () => drafts.set(entry.id, field.value) });
    field.value = drafts.get(entry.id) || "";
    return make("form", { class: "comment-form", onsubmit: async event => {
      event.preventDefault();
      if (!field.value.trim()) {
        return;
      }
      try {
        const { comments } = await call("comments", { path: entry.path });
        const goal = comments.find(comment => `comment:${comment.id}` === entry.thing);
        await call("comment", { path: entry.path, text: field.value.trim(), ...(goal ? { reply_to: goal.reply_to || goal.id } : {}) });
        drafts.delete(entry.id);
        change({ ids: [entry.id], seen: true }, "Ответ отправлен");
      } catch (error) {
        say(error);
      }
    } }, field, make("button", { type: "submit", class: "quiet small", text: "Ответить" }));
  }

  function askButtons(entry) {
    const answer = level => async () => {
      try {
        await call("access_answer", { id: Number(entry.thing.slice(4)), level });
        toast(level === "none" ? "Отказ отправлен" : "Открыто, человеку пришла весть");
      } catch (error) {
        say(error);
      }
      await change({ ids: [entry.id], seen: true });
    };
    return make("div", { class: "actions chips" }, ...(entry.path
      ? [["view", "Открыть чтение"], ["comment", "Комментарии"], ["edit", "Правку"]] : [["edit", "Принять"]]).map(([level, label]) =>
      button(label, answer(level), { class: "quiet small", data: { answer: level } })),
    button("Отказать", answer("none"), { class: "danger small", data: { answer: "none" } }));
  }

  // On a phone a row goes away under the finger; the buttons do the same without a swipe.
  function addSwipe(row, entry) {
    let from = null;
    const settle = () => {
      from = null;
      row.style.transform = "";
      row.classList.remove("is-pulled");
    };
    row.addEventListener("pointerdown", event => {
      from = event.pointerType === "mouse" ? null : { x: event.clientX, y: event.clientY };
    });
    row.addEventListener("pointermove", event => {
      const shift = from ? event.clientX - from.x : 0;
      if (from && Math.abs(event.clientY - from.y) > Math.abs(shift) && !row.classList.contains("is-pulled")) {
        from = null;
        return;
      }
      if (shift < -8) {
        row.classList.add("is-pulled");
        row.style.transform = `translateX(${shift}px)`;
      }
    });
    row.addEventListener("pointercancel", settle);
    row.addEventListener("pointerup", event => {
      const isGone = from && event.clientX - from.x < -SWIPE_PX;
      settle();
      if (isGone) {
        archive([entry], !entry.archived);
      }
    });
  }

  function drawNews(entry) {
    const isAnswering = drafts.has(entry.id);
    const words = `${entry.what[0].toUpperCase()}${entry.what.slice(1)}`;
    const row = make("div", { class: `news-row ${entry.seen ? "" : "is-new"}`, data: { row: entry.id } },
      make("a", { class: `list-row news ${entry.seen ? "" : "is-new"}`, href: placeOf(entry),
        data: { news: entry.id }, draggable: false,
        onclick: () => entry.seen || call("inbox_seen", { ids: [entry.id] }).then(loadUnread).then(isBeside ? refresh : null)
        .catch(() => {}) },
      make("div", {}, make("b", { text: words }), make("span", { text: entry.text }),
        make("small", { text: `${entry.author} · ${timeText(entry.created)}` }))),
      make("div", { class: "news-tools" }, TALKS.includes(entry.kind) && entry.path && !entry.archived
        ? iconButton("comment", "Ответить", () => {
          if (!drafts.delete(entry.id)) {
            drafts.set(entry.id, "");
          }
          draw();
          list.querySelector(`[data-row="${entry.id}"] textarea`)?.focus();
        }, { data: { role: "answer" } }) : null,
      entry.archived ? null : iconButton(entry.seen ? "bell" : "check", entry.seen ? "Снова новое" : "Прочитано",
        () => change({ ids: [entry.id], seen: !entry.seen }), { data: { role: "seen" } }),
      iconButton(entry.archived ? "undo" : "archive", entry.archived ? "Вернуть из архива" : "В архив",
        () => archive([entry], !entry.archived),
        { data: { role: "archive" } })),
      isAnswering ? answerForm(entry) : null, entry.kind === "ask" && !entry.seen ? askButtons(entry) : null);
    addSwipe(row, entry);
    return row;
  }

  function drawGroup([path, entries]) {
    const isOpen = opened.has(path) || entries.length <= SHOWN_IN_GROUP;
    const shown = isOpen ? entries : entries.slice(0, SHOWN_IN_GROUP - 1);
    return make("section", { class: "news-group", data: { group: path } }, make("header", {},
      path ? make("a", { href: pageAddress(path) }, pageName(entries[0])) : make("b", { text: "Вики" }),
      entries.length > 1 && !entries[0].archived
      ? button("Убрать все", () => archive(entries), { class: "quiet small", data: { role: "archive-group" } })
        : null), shown.map(drawNews), isOpen ? null : button(`Ещё ${entries.length - shown.length}`, () => {
      opened.add(path);
      draw();
    }, { class: "quiet small", data: { role: "more-news" } }));
  }

  // ---------------- reminders ----------------
  function drawReminder(entry) {
    const later = minutes => call("reminder_later", { path: entry.path, key: entry.key, minutes }).then(() => toast("Напомню позже"), say)
    .then(refresh);
    const morning = () => {
      const next = new Date();
      next.setDate(next.getDate() + 1);
      next.setHours(9, 0, 0, 0);
      return Math.max(1, Math.round((next - Date.now()) / 60000));
    };
    return make("div", { class: "list-row", data: { reminder: entry.key } }, make("a", { href: pageAddress(entry.path) },
      make("b", { text: entry.text || entry.title }), make("small", { text: `${entry.moment || timeText(entry.due)} · ${entry.title}` })),
    button("Позже",
      event => openMenu(event.currentTarget, [["Через 10 минут", () => 10], ["Через час", () => 60], ["Завтра в 9:00", morning],
      ["Через неделю", () => 7 * 24 * 60]].map(([label, minutes]) => ({ label, icon: "clock", run: () => later(minutes()) })),
      { label: "Напомнить позже" }),
    { class: "quiet", icon: "clock", data: { role: "later" } }),
    button("Готово", () => call("reminder_done", { path: entry.path, key: entry.key }).then(refresh, say),
      { class: "quiet", icon: "check" }));
  }

  // ---------------- the list ----------------
  let shown = { news: [], reminders: [] };
  function draw() {
    const groups = new Map();
    shown.news.forEach(entry => groups.set(entry.path, [...(groups.get(entry.path) || []), entry]));
    const active = list.contains(document.activeElement) && document.activeElement.matches("textarea") ? document.activeElement : null;
    const kept = active && { row: active.closest("[data-row]").dataset.row, start: active.selectionStart, end: active.selectionEnd };
    list.replaceChildren(
      ...[shown.reminders.length ? make("section", { class: "news-group" }, make("header", {}, make("b", { text: "Напоминания" })),
      shown.reminders.map(drawReminder)) : null, ...[...groups].map(drawGroup),
    !shown.news.length && !shown.reminders.length
    ? soft({ all: "Здесь появится, когда вас позовут через @, ответят вам или изменят страницу, за которой"
      + " вы следите.", unread: "Нового нет.", archive: "В архиве пусто." }[filter.show]) : null].filter(Boolean));
    const field = kept && list.querySelector(`[data-row="${kept.row}"] textarea`);
    if (field) {
      field.focus();
      field.setSelectionRange(kept.start, kept.end);
    }
  }

  async function refresh() {
    const mine = ++number;
    const { show, kind, path } = filter;
    try {
      const answer = await call("inbox", { limit: isBeside ? 40 : 100, ...(show === "unread" ? { unread: true } : {}),
        ...(show === "archive" ? { archive: true } : {}), ...(kind ? { kind } : {}), ...(path ? { path } : {}) });
      if (mine === number) {
        shown = answer;
        drawTop(answer);
        draw();
      }
    } catch (error) {
      say(error);
    }
    loadUnread();
  }

  const top = make("div", { class: "inbox-top" });
  function drawTop({ unread }) {
    const kind = make("select", { "aria-label": "Какие вести", onchange: () => {
      filter.kind = kind.value;
      refresh();
    } }, Object.entries(KINDS).map(([value, text]) => make("option", { value, text })));
    kind.value = filter.kind;
    top.replaceChildren(make("div", { class: "screen-tabs" }, Object.entries(SHOWS).map(([value, text]) => button(text, () => {
      filter.show = value;
      refresh();
    }, { data: { show: value }, "aria-pressed": String(filter.show === value) }))), make("div", { class: "actions chips" }, kind,
    filter.path ? button("Только эта страница ×", () => {
      filter.path = "";
      refresh();
    }, { class: "quiet small", data: { role: "one-page" } }) : null,
    unread && filter.show !== "archive"
    ? button("Всё прочитано", () => change({ seen: true }), { class: "quiet small", icon: "check", data: { role: "all-seen" } }) : null,
    isPhone() ? null : isBeside ? iconButton("close", "Убрать входящие", () => pinInbox(false), { data: { role: "unpin-inbox" } })
      : button("Рядом со страницей", () => pinInbox(true), { class: "quiet small", icon: "pin", data: { role: "pin-inbox" } })));
  }
  root.append(top, list);
  return { root, refresh, setPath: path => {
    filter.path = path;
  } };
}

let onScreen = null;
export async function openInbox(path, isCurrent) {
  const inbox = createInbox();
  inbox.setPath(path || "");
  await inbox.refresh();
  if (!isCurrent()) {
    return;
  }
  onScreen = inbox;
  document.title = "Входящие";
  drawCrumbs("", "Входящие");
  put(make("div", { class: "home-title" }, make("h1", { text: "Входящие" }), button("Что присылать", () => actions.openSettings("news"),
    { class: "quiet small", icon: "settings", data: { role: "news-settings" } })), inbox.root);
}

// ---------------- beside a page ----------------
let beside = null;
// isStart: the page is only being opened, so there is no page before this one to go back to.
export function pinInbox(isOn, isStart = false) {
  localStorage.setItem(PINNED, isOn ? "1" : "");
  document.body.classList.toggle("has-inbox", isOn && !isPhone());
  if (!isOn || isPhone()) {
    beside?.pane.remove();
    beside = null;
    return;
  }
  if (!beside) {
    const inbox = createInbox({ isBeside: true });
    const pane = make("aside", { class: "inbox-pane", "aria-label": "Входящие" },
      make("header", {}, icon("bell"), make("b", { text: "Входящие" })), inbox.root);
    document.body.append(pane);
    beside = { pane, inbox };
  }
  if (location.hash.startsWith("#/inbox")) {
    if (isStart) {
      history.replaceState(null, "", "#/");
    } else {
      history.back();
    }
  }
  beside.inbox.refresh();
}
export const startInbox = () => localStorage.getItem(PINNED) && pinInbox(true, true);
let known = 0;
// Called with every fresh number at the bell: an open list shows what the number counts.
export function noteUnread(unread) {
  if (unread !== known) {
    known = unread;
    beside?.inbox.refresh();
    if (onScreen?.root.isConnected) {
      onScreen.refresh();
    }
  }
}

// ---------------- the week ----------------
export async function openDigest(isCurrent) {
  const answer = await call("digest", { days: 7 });
  if (!isCurrent()) {
    return;
  }
  document.title = "Неделя в вики";
  drawCrumbs("", "Неделя в вики");
  const rows = (pages, words) =>
    make("div", { class: "rows" }, pages.map(page => make("a", { class: "list-row", href: pageAddress(page.path),
    data: { path: page.path } }, pageName(page), make("small", { text: words(page) }))));
  put(make("h1", { text: "Неделя в вики" }), make("section", { data: { digest: "changed" } }, make("h2", { text: "Что изменилось" }),
    answer.changed.length
    ? rows(answer.changed, page => `${page.isNew ? "новая, " : ""}${page.author} · ${timeText(page.updated)}`) : soft("Ничего.")),
  make("section", { data: { digest: "read" } }, make("h2", { text: "Что читают" }),
    answer.read.length
    ? rows(answer.read, page => `читали: ${page.people}, открывали: ${page.opened}`) : soft("Пока никто ничего не открывал.")));
}
