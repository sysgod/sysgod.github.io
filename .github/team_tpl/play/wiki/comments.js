// The discussion of a page: threads under it, marks on blocks and words, reactions, suggested changes.
import { call } from "./api.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { patchView } from "./dialogs.js";
import { diffLines, patchText } from "./lines.js";
import { inlineTokens } from "./markdown.js";
import { renderTokens } from "./render.js";
import { hasWords } from "./blockview.js";
import { problemText, state } from "./state.js";
import { emojiMenu } from "./asks.js";

const QUICK_SIGNS = ["👍", "❤️", "🔥", "✅", "👀", "🎉"];
const BLOCK_LETTERS = 120;
const HIGHLIGHT = "wiki-comment";
const squeeze = text => text.replace(/[\s\u200B]+/g, " ").trim();

// Place of the words inside the page nodes of a block, whatever marks cut them into pieces.
function rangeOf(root, quote) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const letters = [];
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (let index = 0; index < node.data.length; index++) {
      const letter = /[\s\u200B]/.test(node.data[index]) ? " " : node.data[index];
      if (letter !== " " || !text.endsWith(" ")) {
        text += letter;
        letters.push({ node, index });
      }
    }
  }
  const at = text.indexOf(squeeze(quote));
  if (at < 0) {
    return null;
  }
  const range = document.createRange();
  const last = letters[at + squeeze(quote).length - 1];
  range.setStart(letters[at].node, letters[at].index);
  range.setEnd(last.node, last.index + 1);
  return range;
}

// screen: { page, editor, outline(), canComment(), canEdit(), afterDecision(), scrollTo(anchor) }
export function createComments(screen) {
  const foot = make("div", { class: "page-foot" });
  const people = () => new Map(state.people.map(person => [person.name.toLowerCase(), person.name]));
  let showsResolved = false;
  let places = [];

  const wordsOf = text => make("p", {}, renderTokens(inlineTokens(text),
    { path: screen.page.path, links: {}, images: {}, people: people(), me: state.me.name }));
  const threads = () => screen.page.comments.filter(comment => !comment.reply_to);

  async function refresh() {
    const answer = await call("comments", { path: screen.page.path });
    Object.assign(screen.page, answer);
    draw();
  }

  async function run(operation, given) {
    try {
      await call(operation, given);
      await refresh();
      return true;
    } catch (error) {
      toast(problemText(error));
      return false;
    }
  }

  // ---------------- one thread ----------------
  function drawReactions(comment) {
    const own = (comment.reactions || []).map(({ emoji, names, mine }) =>
      make("button", { type: "button", class: `reaction ${mine ? "is-mine" : ""}`, title: names.join(", "),
      onclick: () => run("react", { id: comment.id, emoji }) }, emoji, make("small", { text: names.length })));
    return make("div", { class: "reactions" }, own, iconButton("smile", "Реакция", event => openMenu(event.currentTarget, [
      ...QUICK_SIGNS.map(sign => ({ label: sign, run: () => run("react", { id: comment.id, emoji: sign }) })),
      { label: "Другая…", run: () => emojiMenu(event.target, sign => run("react", { id: comment.id, emoji: sign })) }],
        { label: "Реакция", className: "signs" }),
    { data: { role: "react" } }));
  }

  function drawOne(comment) {
    const isOwn = comment.person === state.me.person;
    const more = isOwn || state.me.role === "owner" ? iconButton("more", "Ещё", event => openMenu(event.currentTarget, [
      isOwn ? { label: "Исправить", icon: "edit", run: () => write({ title: "Исправить комментарий", text: comment.text,
        send: text => run("comment_edit", { id: comment.id, text }) }) } : null,
      { label: "Удалить", icon: "trash", danger: true, run: async () => {
        if (await confirmDialog("Удалить комментарий?", "Он пропадёт для всех.", "Удалить", { danger: true })) {
          run("comment_delete", { id: comment.id });
        }
      } }], { label: "Комментарий" })) : null;
    return make("div", { class: "comment" }, make("header", {}, make("b", { text: comment.author }),
      make("small", { text: timeText(comment.created) }), more),
      wordsOf(comment.text), drawReactions(comment));
  }

  function drawThread(comment) {
    const replies = screen.page.comments.filter(entry => entry.reply_to === comment.id);
    const field = make("textarea", { rows: 1, placeholder: "Ответить…", "aria-label": "Ответ" });
    const reply = make("form", { class: "comment-form", onsubmit: async event => {
      event.preventDefault();
      if (field.value.trim()) {
        await send({ text: field.value, reply_to: comment.id });
      }
    } }, field, make("button", { type: "submit", class: "quiet small", text: "Ответить" }));
    nameHelp(field);
    const place = comment.quote || comment.heading || comment.block;
    return make("div", { class: `thread ${comment.resolved ? "is-resolved" : ""}`, data: { comment: comment.id } },
      place ? button(place.length > 90 ? `${place.slice(0, 90)}…` : place, () => goTo(comment), { class: "thread-place" }) : null,
      drawOne(comment), replies.map(drawOne), screen.canComment() ? reply : null, screen.canComment() ? make("div", { class: "actions" },
        button(comment.resolved ? "Открыть снова" : "Решено", () => run("comment_resolve", { id: comment.id, resolved: !comment.resolved }),
          { class: "quiet small", icon: comment.resolved ? "undo" : "check", data: { role: "resolve" } })) : null);
  }

  // @ in a plain field: names of the studio under it.
  function nameHelp(field) {
    const list = make("div", { class: "name-help", hidden: true });
    field.addEventListener("input", () => {
      const typed = field.value.slice(0, field.selectionStart).match(/(?:^|\s)@([\p{L} ]{0,20})$/u);
      const found = typed ? state.people.filter(person => person.name.toLowerCase().startsWith(typed[1].toLowerCase())).slice(0, 5) : [];
      list.hidden = !found.length;
      list.replaceChildren(...found.map(person => make("button",
        { type: "button", text: person.name, onpointerdown: event => event.preventDefault(), onclick: () => {
        const at = field.selectionStart;
        const name = /\s/.test(person.name) ? `[${person.name}]` : person.name;
        field.setRangeText(`${name} `, at - typed[1].length, at, "end");
        list.hidden = true;
        field.focus();
      } })));
    });
    queueMicrotask(() => field.after(list));
  }

  async function send(given) {
    const isSent = await run("comment", { path: screen.page.path, ...given });
    if (isSent && !screen.page.following) {
      screen.page.following = true;
    }
    return isSent;
  }

  function write({ title, text = "", send: finish }) {
    const field = make("textarea", { rows: 4, "aria-label": "Текст комментария", placeholder: "Чтобы позвать человека, напишите @" });
    field.value = text;
    nameHelp(field);
    const submit = make("button", { type: "submit", class: "primary", text: "Отправить" });
    const opened = openDialog(title, make("form", { class: "dialog-body", onsubmit: async event => {
      event.preventDefault();
      if (!field.value.trim()) {
        toast("Напишите текст");
        return;
      }
      submit.disabled = true;
      if (await finish(field.value)) {
        opened.close();
        toast("Комментарий отправлен");
      }
      submit.disabled = false;
    } }, field, make("div", { class: "actions" }, submit)));
    field.focus();
  }

  const blockText = row => squeeze(row.words ? row.words.textContent : row.element.textContent).slice(0, BLOCK_LETTERS);
  const about = (row, quote) => write({ title: quote ? `«${quote.slice(0, 60)}»` : "Комментарий к блоку",
    send: text => send({ text, block: blockText(row), ...(quote ? { quote } : {}) }) });
  const aboutHeading = heading => write({ title: `Раздел «${heading}»`, send: text => send({ text, heading }) });

  // ---------------- marks on the page ----------------
  function rowFor(comment, rows) {
    if (comment.block) {
      const found = rows.filter(row => blockText(row) === comment.block);
      const near = found.length ? found : rows.filter(row => blockText(row).startsWith(comment.block.slice(0, 30)));
      return (comment.quote ? near.find(row => squeeze(row.element.textContent).includes(squeeze(comment.quote))) : near[0])
        || (comment.quote && rows.find(row => hasWords(row) && squeeze(row.words?.textContent || "").includes(squeeze(comment.quote))));
    }
    return null;
  }

  function mark() {
    const rows = screen.editor.shownRows().filter(row => row.element);
    rows.forEach(row => row.element.querySelector(":scope > .block-comments")?.remove());
    const ranges = [];
    places = [];
    const perRow = new Map();
    for (const comment of threads().filter(entry => !entry.resolved)) {
      const row = rowFor(comment, rows);
      if (row) {
        perRow.set(row, [...(perRow.get(row) || []), comment]);
        const range = comment.quote && row.words ? rangeOf(row.words, comment.quote) : null;
        if (range) {
          ranges.push(range);
          places.push({ range, comment });
        }
      }
    }
    for (const suggestion of screen.page.suggestions || []) {
      const row = rows.find(entry => suggestion.old && entry.raw && entry.raw.includes(suggestion.old.split("\n")[0]));
      if (row) {
        perRow.set(row, [...(perRow.get(row) || []), suggestion]);
      }
    }
    perRow.forEach((list, row) => row.element.append(make("button",
      { type: "button", class: "block-comments", "aria-label": `Обсуждение блока: ${list.length}`,
      onclick: () => openThreads(list) }, icon("comment"), make("small", { text: list.length }))));
    if (globalThis.CSS?.highlights) {
      CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
    }
  }

  function openThreads(list) {
    const body = make("div", { class: "dialog-body" });
    const show = () => body.replaceChildren(...list.map(entry =>
      (entry.old === undefined ? drawThread(screen.page.comments.find(one => one.id === entry.id) || entry)
      : drawSuggestion(entry))));
    show();
    const opened = openDialog("Обсуждение", body);
    openWindow = { show, opened, list };
    opened.dialog.addEventListener("close", () => {
      openWindow = null;
    });
  }
  let openWindow = null;

  // A press on marked words opens their thread.
  function onPress(event) {
    if (getSelection().toString()) {
      return;
    }
    const found = places.find(({ range }) => [...range.getClientRects()].some(box => event.clientX >= box.left && event.clientX <= box.right
      && event.clientY >= box.top && event.clientY <= box.bottom));
    if (found) {
      openThreads([found.comment]);
    }
  }

  function goTo(comment) {
    const row = rowFor(comment, screen.editor.shownRows().filter(entry => entry.element));
    const heading = screen.outline().find(entry => entry.text === comment.heading);
    if (row) {
      row.element.scrollIntoView({ block: "center" });
      row.element.classList.remove("is-found");
      requestAnimationFrame(() => row.element.classList.add("is-found"));
    } else if (heading) {
      screen.scrollTo(heading.anchor);
    } else {
      toast("Этого места на странице больше нет");
    }
  }

  // ---------------- suggested changes ----------------
  function drawSuggestion(suggestion) {
    const decide = accept => async () => {
      if (await run("suggestion_decide", { id: suggestion.id, accept })) {
        openWindow?.opened.close();
        toast(accept ? "Правка принята" : "Правка отклонена");
        screen.afterDecision();
      }
    };
    return make("div", { class: "thread is-suggestion", data: { suggestion: suggestion.id } },
      make("header", {}, make("b", { text: suggestion.author }),
        make("small", { text: `предлагает правку, ${timeText(suggestion.created)}` })),
      suggestion.note ? wordsOf(suggestion.note) : null, patchView(patchText(diffLines(suggestion.old, suggestion.new))
        .replace(/^@@.*\n/, "")),
      make("div", { class: "actions" }, screen.canEdit() || suggestion.person === state.me.person
        ? button("Отклонить", decide(false), { class: "quiet small" }) : null,
        screen.canEdit() ? button("Принять", decide(true), { class: "primary small", data: { role: "accept" } }) : null));
  }

  function suggestDialog(row) {
    const old = screen.editor.markdownOf(screen.editor.groupOf(row)).trimEnd();
    const area = make("textarea", { class: "raw small", "aria-label": "Новый текст", spellcheck: "true" });
    area.value = old;
    const note = make("input", { "aria-label": "Зачем", placeholder: "Зачем эта правка, по желанию" });
    const opened = openDialog("Предложить правку", make("form", { class: "dialog-body", onsubmit: async event => {
      event.preventDefault();
      if (await run("suggest", { path: screen.page.path, old, new: area.value, note: note.value })) {
        opened.close();
        toast("Предложение отправлено, страница не изменилась");
      }
    } }, make("p", { class: "soft", text: "Страница не изменится, пока правку не примут." }), area, note,
    make("div", { class: "actions" }, make("button", { type: "submit", class: "primary", text: "Предложить" }))));
    area.focus();
  }

  // ---------------- under the page ----------------
  function draw() {
    const all = threads();
    const open = all.filter(comment => !comment.resolved);
    const closed = all.filter(comment => comment.resolved);
    const field = make("textarea", { rows: 2, placeholder: "Комментарий к странице", "aria-label": "Комментарий к странице" });
    const kept = foot.querySelector(".comments > .comment-form textarea")?.value || "";
    field.value = kept;
    nameHelp(field);
    const suggestions = screen.page.suggestions || [];
    foot.replaceChildren(...[
      make("section", { class: "comments", id: "comments" }, make("h2",
        { text: open.length ? `Обсуждение: ${open.length}` : "Обсуждение" }),
        suggestions.map(drawSuggestion), open.map(drawThread),
        screen.canComment() ? make("form", { class: "comment-form", onsubmit: event => {
          event.preventDefault();
          if (!field.value.trim()) {
            toast("Напишите текст");
            return;
          }
          const text = field.value;
          field.value = "";
          send({ text }).then(isSent => {
            const now = foot.querySelector(".comments > .comment-form textarea");
            if (!isSent && now) {
              now.value = text;
            }
          });
        } }, field, make("button", { type: "submit", class: "quiet", text: "Отправить" })) : null,
        closed.length ? button(showsResolved ? "Скрыть решённые" : `Решённые: ${closed.length}`, () => {
          showsResolved = !showsResolved;
          draw();
        }, { class: "quiet small" }) : null, showsResolved ? closed.map(drawThread) : []),
      screen.backlinks(),
    ].filter(Boolean));
    openWindow?.show();
    mark();
    screen.onCount(open.length + suggestions.length);
  }

  return { foot, draw, mark, refresh, about, aboutHeading, suggestDialog, onPress,
    isBusy: () => foot.contains(document.activeElement) && !!document.activeElement.value,
    clear: () => globalThis.CSS?.highlights?.delete(HIGHLIGHT) };
}
