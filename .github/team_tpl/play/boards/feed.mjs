// The feed: what happened to me on all boards, answered and decided in place; short messages about what was missed; what to be told about.
import { call, isGuest } from "./api.mjs";
import { element, field, formDialog, iconButton, openDialog, timeAgo, toast } from "./dom.mjs";
import { button, choose, guarded } from "./page_parts.mjs";
import { section } from "./settings_window.mjs";

const SHOWN_KEY = "boards_feed_shown";
const LOOK_MS = 60000;
const TOASTS = 2;
const LEVEL = { view: "смотреть", comment: "комментировать", edit: "менять" };
const KINDS = [["", "Всё"], ["mention", "Меня позвали"], ["reply", "Ответы"], ["comment", "Комментарии"], ["reaction", "Отметки"],
  ["ask", "Просьбы"],
  ["board", "Доски"]];

const heard = new EventTarget();
let fresh = 0;

export async function lookAtFeed() {
  const answer = await call("feed", { unread: true, limit: 5 });
  fresh = answer.fresh;
  heard.dispatchEvent(new CustomEvent("change"));
  return answer.notices;
}

export function bell({ isWideOnly = false } = {}) {
  const count = element("i", { class: "badge", hidden: true });
  let wasSeen = false;
  const show = () => {
    if (wasSeen && !node.isConnected) {
      heard.removeEventListener("change", show);
      return;
    }
    wasSeen = node.isConnected;
    count.hidden = !fresh;
    count.textContent = fresh > 9 ? "9+" : String(fresh);
  };
  const node = iconButton("bell", "Лента: что случилось на моих досках", guarded(() => openFeed()), { "data-action": "notices",
    class: `tool belled${isWideOnly ? " wideonly" : ""}` });
  node.append(count);
  heard.addEventListener("change", show);
  show();
  isWideOnly || lookAtFeed().catch(() => {});
  return node;
}

// ---------------------------------------------------------------- one notice

function answerForm(notice, refresh) {
  const area = element("textarea", { rows: 2, maxlength: 5000, placeholder: "Ответить", "aria-label": "Ответить" });
  return element("form", { class: "composer", onsubmit: event => {
    event.preventDefault();
    const text = area.value.trim();
    text && guarded(async () => {
      await call("talk_say", { board: notice.board, thread: notice.thread, text });
      await call("feed", { seen: [notice.id], limit: 1 });
      toast("Ответ отправлен");
      await refresh();
    })(event.submitter);
  } }, area, element("button", { type: "submit", class: "primary small", "data-action": "feed-answer" }, "Отправить"));
}

function askForm({ ask, board, id }, refresh) {
  const decide = level => guarded(async () => {
    await call("access_answer", { board, ask: ask.id, level });
    await call("feed", { seen: [id], limit: 1 });
    toast(level ? `${ask.name}: доступ дан` : "Ответ: нет");
    await refresh();
  });
  const level = choose(Object.entries(LEVEL), ask.level, () => {}, { "aria-label": "Что можно" });
  return element("div", { class: "actions" }, level, button("Открыть", "ask-yes", node => decide(level.value)(node),
    { class: "primary small" }),
    button("Нет", "ask-no", decide(""), { class: "ghost small" }));
}

function noticeNode(notice, { refresh, close }) {
  const go = async () => {
    call("feed", { seen: [notice.id], limit: 1 }).then(() => lookAtFeed()).catch(() => {});
    close();
  };
  const reply = notice.may_reply ? button("Ответить", "feed-reply", node => {
    node.replaceWith(answerForm(notice, refresh));
    box.querySelector("textarea")?.focus();
  }, { class: "ghost small" }) : null;
  const read = notice.seen ? null : button("Прочитано", "feed-read", guarded(async () => {
    await call("feed", { seen: [notice.id], limit: 1 });
    await refresh();
  }), { class: "ghost small" });
  const face = [element("b", {}, notice.title), notice.text ? element("span", {}, notice.text) : null,
    element("small", { class: "muted" }, timeAgo(notice.created))];
  const box = element("div", { class: `notice${notice.seen ? "" : " fresh"}`, "data-notice": notice.kind },
    notice.link ? element("a", { href: notice.link, onclick: go, class: "noticeface" }, face)
      : element("div", { class: "noticeface" }, face),
    notice.ask ? askForm(notice, refresh) : null, reply || read ? element("div", { class: "actions" }, reply, read) : null);
  return box;
}

export async function openFeed({ kind = "" } = {}) {
  const chosen = { kind, unread: false };
  const list = element("div", { class: "noticelist" });
  const kinds = choose(KINDS, kind, value => {
    chosen.kind = value;
    refresh().catch(error => toast(error.message, { isBad: true }));
  }, { "aria-label": "Что показать", "data-action": "feed-kind" });
  const unread = element("button", { type: "button", class: "ghost", "aria-pressed": "false", "data-action": "feed-unread", onclick: () => {
    chosen.unread = !chosen.unread;
    unread.setAttribute("aria-pressed", String(chosen.unread));
    refresh().catch(error => toast(error.message, { isBad: true }));
  } }, "Только новое");
  let close = () => {};
  let asked = 0;
  const refresh = async () => {
    asked += 1;
    const number = asked;
    const { notices, more } = await call("feed", { ...(chosen.kind ? { kind: chosen.kind } : {}), unread: chosen.unread });
    if (number !== asked) {
      return;
    }
    show(notices, more, false);
    lookAtFeed().catch(() => {});
  };
  const show = (notices, more, isMore) => {
    const nodes = notices.map(notice => noticeNode(notice, { refresh, close: () => close() }));
    const next = more ? [button("Показать раньше", "feed-more", guarded(async () => {
      const answer = await call("feed", { ...(chosen.kind ? { kind: chosen.kind } : {}), unread: chosen.unread, before: notices.at(-1)
        .id });
      list.lastChild.remove();
      show(answer.notices, answer.more, true);
    }))] : [];
    const empty = !nodes.length && !isMore ? [element("p", { class: "muted" }, chosen.unread ? "Нового нет"
      : "Здесь появятся упоминания, ответы, просьбы открыть доску, приглашения и предупреждения.")] : [];
    isMore ? list.append(...nodes, ...next) : list.replaceChildren(...nodes, ...next, ...empty);
  };
  await refresh();
  close = openDialog("Уведомления", [element("div", { class: "actions feedbar" }, kinds, unread,
    button("Прочитать всё", "feed-all", guarded(async () => {
      await call("feed", { all: true, limit: 1 });
      await refresh();
    })), iconButton("wishes", "О чём и куда сообщать", () => {
      close();
      openWishes();
    }, { "data-action": "feed-settings" })), list]);
}

// ---------------------------------------------------------------- short messages about what was missed

export function watchFeed() {
  const tell = async () => {
    if (isGuest() || document.hidden) {
      return;
    }
    const notices = await lookAtFeed().catch(() => []);
    const last = Number(localStorage.getItem(SHOWN_KEY) || 0);
    const missed = notices.filter(notice => notice.id > last && !location.hash.startsWith(notice.link || "#none"));
    if (!missed.length) {
      return;
    }
    localStorage.setItem(SHOWN_KEY, String(missed[0].id));
    if (missed.length > TOASTS) {
      toast(`Вас ждёт новое: ${fresh}`, { action: "Показать", onAction: () => openFeed().catch(() => {}) });
      return;
    }
    missed.reverse().forEach(notice => toast(`${notice.title}${notice.text ? `. ${notice.text.slice(0, 90)}` : ""}`,
      { action: "Открыть", onAction: () => {
        call("feed", { seen: [notice.id], limit: 1 }).then(() => lookAtFeed()).catch(() => {});
        location.hash = notice.link || "#/";
      } }));
  };
  setTimeout(tell, 2500);
  setInterval(tell, LOOK_MS);
  document.addEventListener("visibilitychange", () => setTimeout(tell, 500));
}

// ---------------------------------------------------------------- what to be told about and where

export async function wishesNodes(refresh) {
  const wishes = await call("feed_settings", {});
  const save = given => guarded(async () => {
    await call("feed_set", given);
    await refresh();
  })();
  const ways = Object.entries(wishes.ways).filter(([way]) => way !== "mail" || wishes.mail_ready);
  const row = kind => element("div", { class: "wishrow", "data-wish": kind.id }, element("span", { class: "grow" }, kind.label),
    ways.map(([way, label]) => element("label", { class: "check" }, element("input", { type: "checkbox", checked: kind[way],
      "data-way": way,
      onchange: event => save({ kind: kind.id, [way]: event.target.checked }) }), element("span", {}, label))));
  return [...wishes.kinds.map(row), mailNode(wishes, refresh), wishes.muted.length ? element("div", { class: "stack" },
    element("b", {}, "Доски без звука"), wishes.muted.map(board => element("div", { class: "who", "data-muted": board.id },
      element("span", { class: "grow" }, board.title), button("Включить", "unmute", () => save({ board: board.id, muted: false }),
        { class: "ghost small" })))) : null].filter(Boolean);
}

function mailNode(wishes, refresh) {
  if (!wishes.mail_works) {
    return element("p", { class: "muted" }, "Письма ещё не подключены: их включает владелец студии.");
  }
  const change = () => formDialog("Письма о досках",
    [field("Почта", element("input", { name: "mail", type: "email", value: wishes.mail, required: true }))],
    "Прислать код", async ({ mail }) => {
      await call("feed_mail", { mail });
      formDialog("Код из письма", [field("Шесть цифр", element("input", { name: "code", inputmode: "numeric", maxlength: 6,
        required: true }))],
        "Готово", async ({ code }) => {
          await call("feed_mail_code", { code });
          await refresh();
        });
    });
  return element("div", { class: "who" }, element("span", { class: "grow" }, wishes.mail_ready ? `Письма идут на ${wishes.mail}`
    : "Письма раз в час"),
    button(wishes.mail_ready ? "Другая почта" : "Подключить", "feed-mail", change, { class: "ghost small" }),
    wishes.mail_ready ? button("Выключить", "feed-mail-off", guarded(async () => {
      await call("feed_mail", { mail: "" });
      await refresh();
    }), { class: "ghost small" }) : null);
}

export async function openWishes() {
  const box = element("div", { class: "stack", "data-part": "wishes" });
  const refresh = async () => box.replaceChildren(...await wishesNodes(refresh));
  openDialog("О чём сообщать", box);
  await refresh().catch(error => toast(error.message, { isBad: true }));
}

export const wishesSection = close => (isGuest() ? null : section("wishes", "Уведомления",
    [button("О чём и куда сообщать", "wishes", () => {
  close();
  openWishes();
})]));
