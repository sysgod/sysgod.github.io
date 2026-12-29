// The side panels of the talks: all comments with a choice of them, and the news of the board (every call and every comment in one line of
// time).
import { createObject, shortText, topLayer } from "./shared/objects.mjs";
import { isGuest } from "./api.mjs";
import { element, iconButton, openMenu, timeAgo, toast } from "./dom.mjs";
import { composer } from "./talk_composer.mjs";
import { openLabels } from "./talk_nodes.mjs";
import { writerWords } from "./murka.mjs";

const oops = error => toast(error.message, { isBad: true });
const KINDS = [["", "Все"], ["unread", "Новые"], ["mine", "Мои"], ["called", "Мне"]];
const NEWS_SHOWN = 120;

function choice(side, talk) {
  const { filter, known } = talk;
  const set = change => {
    Object.assign(filter, change);
    document.activeElement?.blur?.();
    side.fill();
  };
  const more = iconButton("more", "Ещё", () => openMenu(more, [
    { name: "read-all", icon: "eye", label: "Прочитать все", run: () => talk.markAll().then(() => side.fill()).catch(oops) },
    { name: "follow-board", icon: "bell", label: talk.followsBoard() ? "Не следить за всей доской" : "Следить за всей доской",
      run: () => talk.ask("talk_follow", { on: !talk.followsBoard() }).then(() => toast(talk.followsBoard()
        ? "Новые обсуждения придут в ленту" : "Новые обсуждения сюда не придут")).catch(oops) },
    { name: "hide-talk", icon: "hidden", label: talk.isHidden ? "Показать комментарии на доске" : "Скрыть комментарии на доске",
      hint: "Shift C",
      run: () => talk.setHidden(!talk.isHidden) },
    side.store.canEdit ? { name: "edit-labels", icon: "tag", label: "Метки комментариев", run: () => openLabels(talk) } : null,
  ]), { "data-action": "talk-menu", class: "tool small" });
  const labels = known.labels.length ? element("select", { "aria-label": "Метка", "data-action": "talk-label",
    onchange: event => set({ label: event.target.value }) }, element("option", { value: "" }, "Любая метка"),
  known.labels.map(({ id, name }) => element("option", { value: id }, name))) : null;
  if (labels) {
    labels.value = filter.label;
  }
  return element("div", { class: "talkchoice" },
    element("div", { class: "segments", role: "group", "aria-label": "Какие обсуждения показать" },
    KINDS.map(([kind, label]) => element("button", { type: "button", "data-choice": `talk_${kind || "all"}`,
      "aria-pressed": String(filter.kind === kind), onclick: () => set({ kind }) }, label))), labels, more);
}

function draftNode(side, talk) {
  const { store } = side;
  const { x, y, target: about, part } = side.draft;
  const target = store.objects.get(about);
  return element("div", { class: "thread fresh" },
    element("p", { class: "muted" }, target ? `К объекту: ${shortText(target, 40)}` : "Новый вопрос на этом месте"),
    composer(talk, { place: "new", spot: side.draft, action: "Написать", isFocused: true, send: given => {
      const comment = side.sign(createObject("comment", { x, y, ...given, z: topLayer(store.objects.values()) + 1,
        ...(about ? { target: about } : {}), ...(part ? { part } : {}) }));
      side.draft = null;
      store.add([comment]);
      side.thread = comment.id;
      side.fill();
    } }));
}

export function commentsPanel(side) {
  const { store, screen } = side;
  const { talk } = screen;
  const threads = talk.threads().sort((first, second) => (second.created || Infinity) - (first.created || Infinity));
  const chosen = threads.filter(thread => talk.isChosen(thread));
  const open = chosen.filter(thread => !thread.resolved || thread.id === side.thread);
  const resolved = chosen.filter(thread => !open.includes(thread));
  const node = thread => talk.nodes.thread(thread, { isOpen: side.thread === thread.id });
  const waiting = !side.draft && store.canDiscuss ? talk.draftOf("new") : null;
  const list = [isGuest() || !threads.length ? null : choice(side, talk)];
  if (side.draft) {
    list.push(draftNode(side, talk));
  } else if (waiting) {
    list.push(element("button", { type: "button", class: "thread draftrow", "data-action": "open-draft", onclick: () => {
      side.open("comments", { draft: waiting.spot });
    } }, element("b", {}, "Недописанный комментарий"), element("span", { class: "muted" }, waiting.text.slice(0, 120) || "с картинкой")));
  }
  list.push(...open.map(node));
  if (!open.length && !side.draft) {
    list.push(element("p", { class: "empty" }, threads.length && !chosen.length ? "Таких обсуждений нет"
      : "Открытых вопросов нет. Чтобы спросить, выберите «Комментарий» и нажмите на место доски."));
  }
  if (resolved.length) {
    list.push(element("button", { type: "button", class: "ghost", "data-action": "resolved", onclick: () => {
      side.showsResolved = !side.showsResolved;
      side.fill();
    } }, side.showsResolved ? "Скрыть решённые" : `Решённые: ${resolved.length}`));
    if (side.showsResolved) {
      list.push(...resolved.map(node));
    }
  }
  screen.view.showsResolved = side.showsResolved;
  screen.view.invalidate();
  // What is open before the eyes is read.
  const opened = store.objects.get(side.thread);
  if (opened?.type === "comment" && talk.isUnread(opened)) {
    talk.mark([opened]).catch(() => {});
  }
  return list.filter(Boolean);
}

// While an answer is being written: the messages around the field are renewed, the field itself is not touched.
export function freshenTalks(side) {
  for (const node of side.body.querySelectorAll(".thread[data-thread]")) {
    const thread = side.store.objects.get(node.dataset.thread);
    if (thread && !node.querySelector(".message textarea, .message audio")) {
      node.querySelectorAll(":scope > .message").forEach(message => message.remove());
      node.querySelector(":scope > .actions").before(...side.screen.talk.nodes.thread(thread).querySelectorAll(":scope > .message"));
    }
  }
}

// ---------------------------------------------------------------- the news of the board

export function newsPanel(side) {
  const { store, screen } = side;
  const { talk } = screen;
  const news = [];
  for (const object of store.objects.values()) {
    const thread = object.type === "reply" ? store.objects.get(object.thread) : object;
    if (["comment", "reply"].includes(object.type) && thread) {
      news.push({ object, thread, at: object.created || Date.now(), kind: object.type === "reply" ? "ответ" : "вопрос" });
    } else if (object.mentions?.length) {
      news.push({ object, thread: null, at: object.created || 0, kind: "позвали" });
    }
  }
  news.sort((first, second) => second.at - first.at);
  const row = ({ object, thread, at, kind }) => {
    const names = talk.named(object.mentions).map(person => person.name).join(", ");
    const isMine = object.mentions?.includes(store.me.person);
    return element("li", {}, element("button", { type: "button", class: `row${isMine ? " is-mine" : ""}`, "data-news": object.id,
        onclick: () => {
      if (thread) {
        side.open("comments", { thread: thread.id });
        screen.showObject(thread);
      } else {
        screen.showObject(object);
      }
    } }, element("b", {}, writerWords(object.authorName) || "Кто-то"), element("span", {}, `${kind}${names ? `: ${names}` : ""}`),
    element("span", {}, object.text ? object.text.slice(0, 140) : object.voice ? "Голосовое" : "Картинка"),
    element("span", { class: "muted" }, timeAgo(at))));
  };
  return [news.length ? element("ul", { class: "rows" }, news.slice(0, NEWS_SHOWN).map(row))
    : element("p", { class: "empty" }, "Здесь появятся все вопросы, ответы и упоминания этой доски.")];
}
