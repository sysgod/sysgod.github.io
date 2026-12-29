// The discussion of a page: threads under it and at its side, marks on blocks, words and cells, reactions, suggested changes.
import { call } from "./api.js";
import { button, confirmDialog, icon, iconButton, make, openDialog, openMenu, timeText, toast } from "./dom.js";
import { patchView } from "./dialogs.js";
import { diffLines, patchText } from "./lines.js";
import { hasWords, pictureIn } from "./blockview.js";
import { readPlace, showPins } from "./mediatools.js";
import { copyText, problemText, state } from "./state.js";
import { emojiMenu } from "./asks.js";
import { pageAddress } from "./render.js";
import { settings } from "./settings.js";
import { ownEmojiPicture } from "./signview.js";
import { createSuggesting, drawChange } from "./suggesting.js";
import { drawTalkWords, makeTalkForm } from "./talkfield.js";
import { createTalkPanel } from "./talkpanel.js";
import { uploadFile } from "./uploads.js";
import { herWords, writerWords } from "./murka.mjs";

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

// screen: { page, editor, outline(), canComment(), canEdit(), afterDecision(), scrollTo(anchor), setSuggesting(isOn) }
export function createComments(screen) {
  const foot = make("div", { class: "page-foot" });
  const top = make("section", { class: "talk-top", "aria-label": "Обсуждение страницы", hidden: true });
  let showsResolved = false;
  let places = [];

  const wordsOf = text => drawTalkWords(herWords(text), screen.page);
  const replies = id => screen.page.comments.filter(entry => entry.reply_to === id);
  const threads = () => screen.page.comments.filter(comment => !comment.reply_to && !comment.suggestion);
  const changes = () => screen.page.suggestions || [];
  const upload = screen.page.can_edit && !screen.page.only_rows ? file => uploadFile(screen.page.path, file, screen.page.images) : null;

  // ---------------- fields that outlive every drawing ----------------
  const forms = new Map();
  function formOf(key, options) {
    if (!forms.has(key)) {
      forms.set(key, makeTalkForm({ upload, ...options }));
    }
    return forms.get(key).form;
  }
  // The same elements go back into the new list, and with them the words; only the focus has to be given again.
  let isComposing = false;
  let isWaiting = false;
  addEventListener("compositionstart", noteComposing);
  addEventListener("compositionend", noteComposing);
  function noteComposing(event) {
    isComposing = event.type === "compositionstart" && [...forms.values()].some(({ field }) => field === event.target);
    if (!isComposing && isWaiting) {
      isWaiting = false;
      draw();
    }
  }
  function keepingFocus(work) {
    const active = [...forms.values()].find(({ field }) => field === document.activeElement)?.field;
    const [start, end, scroll] = active ? [active.selectionStart, active.selectionEnd, active.scrollTop] : [];
    work();
    if (active?.isConnected && document.activeElement !== active) {
      active.focus({ preventScroll: true });
      active.setSelectionRange(start, end);
      active.scrollTop = scroll;
    }
  }

  async function refresh() {
    const { images, ...answer } = await call("comments", { path: screen.page.path });
    Object.assign(screen.page, answer);
    Object.assign(screen.page.images, images);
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
  const signOf = emoji => (emoji.startsWith(":") ? ownEmojiPicture(emoji.slice(1, -1)) : emoji);
  const signMenu = (anchor, use) => openMenu(anchor, [...QUICK_SIGNS.map(sign => ({ label: sign, run: () => use(sign) })),
    { label: "Другая…", run: () => emojiMenu(anchor, use) }], { label: "Реакция", className: "signs" });
  function drawSigns(list, use) {
    return make("div", { class: "reactions" },
      list.map(({ emoji, names, mine }) => make("button", { type: "button", class: `reaction ${mine ? "is-mine" : ""}`,
      title: names.join(", "), onclick: () => use(emoji) }, signOf(emoji), make("small", { text: names.length }))),
    screen.canComment() ? iconButton("smile", "Реакция", event => signMenu(event.currentTarget, use), { data: { role: "react" } }) : null);
  }
  const whoReacted = list =>
    openDialog("Кто поставил", make("div", { class: "dialog-body", data: { role: "who-reacted" } }, list.map(({ emoji, names }) =>
    make("p", {}, make("b", {}, signOf(emoji)), ` ${names.join(", ")}`))));

  const linkOf = id => `${location.href.split("#")[0]}${pageAddress(screen.page.path, `comment:${id}`)}`;
  function openMore(anchor, comment) {
    const isOwn = comment.person === state.me.person;
    const isThread = !comment.reply_to && !comment.suggestion;
    openMenu(anchor, [
      { label: "Скопировать ссылку", icon: "link", role: "comment-link",
        run: () => copyText(linkOf(comment.id), "Ссылка на комментарий скопирована") },
      isThread ? { label: comment.later ? "Больше не возвращаться" : "Вернусь к ней", icon: "bookmark", role: "comment-later",
        run: () => run("comment_mark", { id: comment.id, later: !comment.later }) } : null,
      isThread ? { label: comment.muted ? "Снова присылать ответы" : "Не присылать ответы", icon: "bell", role: "comment-mute",
        run: () => run("comment_mark", { id: comment.id, muted: !comment.muted }) } : null,
      comment.reactions
      ? { label: "Кто поставил реакции", icon: "smile", role: "comment-who", run: () => whoReacted(comment.reactions) } : null,
      isOwn ? { label: "Исправить", icon: "edit", role: "comment-edit",
        run: () => write({ title: "Исправить комментарий", text: comment.text,
        key: `edit:${comment.id}`, send: text => run("comment_edit", { id: comment.id, text }) }) } : null,
      isOwn || state.me.role === "owner" ? { label: "Удалить", icon: "trash", danger: true, role: "comment-delete", run: async () => {
        if (await confirmDialog("Удалить комментарий?", "Он пропадёт для всех.", "Удалить", { danger: true })) {
          run("comment_delete", { id: comment.id });
        }
      } } : null], { label: "Комментарий" });
  }
  function drawOne(comment) {
    return make("div", { class: "comment", data: { one: comment.id } },
      make("header", {}, make("b", { class: "person-name", text: writerWords(comment.author) }),
      comment.guest ? make("span", { class: "guest-sign", title: "Человек не из студии", text: "гость" }) : null,
      make("small", { text: `${timeText(comment.created)}${comment.edited ? ", исправлен" : ""}` }),
      comment.later ? icon("bookmark") : null,
      iconButton("more", "Ещё", event => openMore(event.currentTarget, comment), { data: { role: "comment-more" } })),
    wordsOf(comment.text), drawSigns(comment.reactions || [], emoji => run("react", { id: comment.id, emoji })));
  }

  const placeOf = comment => comment.quote || comment.heading || comment.block
    || (comment.cell ? `${comment.cell.title || `Строка ${comment.cell.row}`} · ${comment.cell.column}` : "");
  const replyForm = (where, id, given, label = "Ответ") =>
    formOf(`${where}:${id}`, { label, hint: "Ответить…", action: "Ответить", onSend: text => send({ text, ...given }) });
  function drawThread(comment, where = "foot") {
    const place = placeOf(comment);
    return make("div", { class: `thread ${comment.resolved ? "is-resolved" : ""}`, data: { comment: comment.id } },
      place ? button(place.length > 90 ? `${place.slice(0, 90)}…` : place, () => goTo(comment), { class: "thread-place" }) : null,
      drawOne(comment), replies(comment.id).map(drawOne), screen.canComment()
      ? replyForm(where, comment.id, { reply_to: comment.id }) : null,
      comment.muted ? make("small", { class: "soft", text: "Ответы этой ветки вам не приходят" }) : null, screen.canComment()
      ? make("div", { class: "actions" },
        button(comment.resolved ? "Открыть снова" : "Решено", () => run("comment_resolve", { id: comment.id, resolved: !comment.resolved }),
          { class: "quiet small", icon: comment.resolved ? "undo" : "check", data: { role: "resolve" } })) : null);
  }

  async function send(given) {
    const isSent = await run("comment", { path: screen.page.path, ...given });
    if (isSent && !screen.page.following) {
      screen.page.following = true;
    }
    return isSent;
  }

  // A window for one remark. What was typed and not sent waits for the next time the same window opens.
  const unsent = new Map();
  function write({ title, text = "", key = "", send: finish, quick = null }) {
    const { form, field } = makeTalkForm({ isMain: true, label: "Текст комментария", hint: "Чтобы позвать человека, напишите @", rows: 4, upload,
      onEmpty: () => toast("Напишите текст"),
      onSend: async words => {
        const isSent = await finish(words);
        if (isSent) {
          unsent.delete(key);
          opened.close();
          toast("Комментарий отправлен");
        }
        return isSent;
      } });
    field.value = unsent.get(key) ?? text;
    field.addEventListener("input", () => key && unsent.set(key, field.value));
    const opened = openDialog(title,
      make("div", { class: "dialog-body" },
        quick ? make("div", { class: "reactions", data: { role: "quick-signs" } }, QUICK_SIGNS.map(sign =>
      make("button", { type: "button", class: "reaction", text: sign, onclick: () => {
        opened.close();
        quick(sign);
      } })), iconButton("smile", "Другая реакция", event => emojiMenu(event.currentTarget, sign => {
      opened.close();
      quick(sign);
    }))) : null, form));
    field.focus();
  }

  // A picture has no words: its own Markdown names it.
  const blockText = row => squeeze(pictureIn(row) ? row.value : row.words ? row.words.textContent : row.element.textContent)
    .slice(0, BLOCK_LETTERS);
  const about = (row, quote) => {
    const block = blockText(row);
    write({ title: readPlace(quote) ? "Комментарий к месту на картинке" : quote ? `«${quote.slice(0, 60)}»` : "Комментарий к блоку",
      key: `new:${block}:${quote}`,
      send: text => send({ text, block, ...(quote ? { quote } : {}) }),
      quick: readPlace(quote) ? null : emoji => run("word_react", { path: screen.page.path, emoji, block, ...(quote ? { quote } : {}) }) });
  };
  const aboutHeading = heading => write({ title: `Раздел «${heading}»`, key: `new:${heading}`, send: text => send({ text, heading }) });
  const aboutCell = cell => write({ title: `${cell.title || `Строка ${cell.row}`} · ${cell.column}`, key: `new:${JSON.stringify(cell)}`,
    send: text => send({ text, cell: { table: cell.table, row: cell.row, column: cell.column } }) });

  // ---------------- marks on the page ----------------
  function rowFor(comment, rows) {
    if (comment.block) {
      const found = rows.filter(row => blockText(row) === comment.block);
      const near = found.length ? found : rows.filter(row => blockText(row).startsWith(comment.block.slice(0, 30)));
      if (readPlace(comment.quote)) {
        return near.find(pictureIn);
      }
      return (comment.quote ? near.find(row => squeeze(row.element.textContent).includes(squeeze(comment.quote))) : near[0])
        || (comment.quote && rows.find(row => hasWords(row) && squeeze(row.words?.textContent || "").includes(squeeze(comment.quote))));
    }
    return null;
  }

  // How the words of others stand beside the text: "" and "short" a sign with a number, "full" the first words as well, "off" nothing.
  const look = () => settings.own.talk || "";
  function drawCorner(list) {
    const first = list[0];
    const isFull = look() === "full";
    return make("button",
      { type: "button", class: `block-comments ${isFull ? "is-full" : ""}`, "aria-label": `Обсуждение блока: ${list.length}`,
      onclick: () => openThreads(list) }, icon("comment"), make("small", { text: list.length }),
    isFull ? make("span", { class: "corner-words" }, make("b", { text: writerWords(first.author) }),
      ` ${(first.old === undefined ? first.text : first.note || "предлагает правку").slice(0, 120)}`) : null);
  }

  function markWords(rows, ranges) {
    for (const row of rows) {
      const marks = (screen.page.marks || [])
      .filter(entry => entry.block && !entry.block.startsWith("suggestion:") && rowFor(entry, rows) === row);
      if (marks.length) {
        row.element.append(make("div", { class: "block-marks", contenteditable: "false" },
          marks.map(entry => make("button", { type: "button",
          class: `reaction ${entry.mine ? "is-mine" : ""}`, title: `${entry.quote ? `«${entry.quote}» ` : ""}${entry.names.join(", ")}`,
          data: { mark: entry.emoji }, onclick: event =>
            openMenu(event.currentTarget,
              [entry.quote ? { words: `«${entry.quote.slice(0, 80)}»` } : null, { words: entry.names.join(", "), role: "mark-names" },
              screen.canComment()
              ? { label: entry.mine ? "Убрать мою" : "Поставить такую же", icon: entry.mine ? "close" : "smile", role: "mark-mine",
                run: () => run("word_react",
                  { path: screen.page.path, emoji: entry.emoji, block: entry.block, quote: entry.quote }) } : null],
                  { label: "Реакция" }) },
        signOf(entry.emoji), make("small", { text: entry.names.length })))));
        marks.filter(entry => entry.quote && row.words).map(entry => rangeOf(row.words, entry.quote)).filter(Boolean)
          .forEach(range => ranges.push(range));
      }
    }
  }

  // A row keeps no name in the file, only its place: it is found by the first words of the row, the place helps when there are several.
  function cellFor({ table, row, column, title }) {
    const box = [...screen.editor.root.querySelectorAll(".table-box")].find(entry => entry.grid?.table && !entry.grid.isLinkedTable
      && entry.grid.table.name === table);
    const lines = (box?.grid.table.rows || []).filter(entry => (entry.cells[0] || "").slice(0, 80) === title);
    const found = lines.find(entry => entry.row === row) || lines[0];
    return found
      ? [...box.querySelectorAll(`[data-row="${found.row}"]`)].flatMap(line =>
        [line, ...line.querySelectorAll("[data-column], [data-field]")])
      .find(cell => (cell.dataset.column || cell.dataset.field) === column) || null : null;
  }
  function markCells() {
    screen.editor.root.querySelectorAll(".cell-comments").forEach(entry => {
      entry.parentElement.classList.remove("has-cell-talk");
      entry.remove();
    });
    if (look() === "off") {
      return;
    }
    const cells = new Map();
    for (const comment of threads().filter(entry => entry.cell && !entry.resolved)) {
      const cell = cellFor(comment.cell);
      if (cell) {
        cells.set(cell, [...(cells.get(cell) || []), comment]);
      }
    }
    cells.forEach((list, cell) => cell.classList.add("has-cell-talk"));
    cells.forEach((list, cell) =>
      cell.append(
        make("button",
          { type: "button", class: "cell-comments", contenteditable: "false", "aria-label": `Обсуждение значения: ${list.length}`,
      onpointerdown: event => event.stopPropagation(), onclick: event => {
        event.stopPropagation();
        openThreads(list);
      } }, icon("comment"))));
  }
  // A table draws itself anew after every change of it.
  let cellTimer = 0;
  const watchCells = new MutationObserver(changesSeen => {
    if (threads().some(entry => entry.cell)
      && changesSeen.some(({ target, addedNodes }) => target.nodeType === 1 && target.closest(".table-box")
      && [...addedNodes].some(node => node.nodeType === 1 && !node.classList.contains("cell-comments")))) {
      clearTimeout(cellTimer);
      cellTimer = setTimeout(markCells, 60);
    }
  });
  watchCells.observe(screen.editor.root, { childList: true, subtree: true });

  // The title is the first block of the text: the talk about the whole page stands right under it, and above the text when there is none.
  function placeTop(rows) {
    const title = rows[0]?.kind === "heading" && rows[0].level === 1 ? rows[0].element : null;
    if (title && top.parentElement !== title) {
      title.append(top);
    } else if (!title && !top.closest(".page-main > .talk-top")) {
      foot.parentElement?.querySelector(".doc-holder").before(top);
    }
  }

  function mark() {
    const rows = screen.editor.shownRows().filter(row => row.element);
    rows.forEach(row => row.element.querySelectorAll(":scope > .block-comments, :scope > .block-marks").forEach(entry => entry.remove()));
    const ranges = [];
    places = [];
    const perRow = new Map();
    const pins = new Map(rows.filter(pictureIn).map(row => [row, []]));
    const isOff = look() === "off";
    for (const comment of isOff ? [] : threads().filter(entry => !entry.resolved && !entry.cell)) {
      const row = rowFor(comment, rows);
      if (row) {
        perRow.set(row, [...(perRow.get(row) || []), comment]);
        if (readPlace(comment.quote)) {
          pins.get(row)?.push({ comment, onOpen: () => openThreads([comment]) });
        }
        const range = comment.quote && row.words ? rangeOf(row.words, comment.quote) : null;
        if (range) {
          ranges.push(range);
          places.push({ range, comment });
        }
      }
    }
    for (const suggestion of isOff ? [] : changes()) {
      const row = rows.find(entry => suggestion.old && entry.raw && entry.raw.includes(suggestion.old.split("\n")[0]));
      if (row) {
        perRow.set(row, [...(perRow.get(row) || []), suggestion]);
      }
    }
    pins.forEach((list, row) => showPins(row, list));
    perRow.forEach((list, row) => row.element.append(drawCorner(list)));
    if (!isOff) {
      markWords(rows, ranges);
    }
    placeTop(rows);
    markCells();
    suggesting.mark(isOff ? [] : rows);
    if (globalThis.CSS?.highlights) {
      CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
    }
  }

  function openThreads(list) {
    const body = make("div", { class: "dialog-body" });
    const show = () => body.replaceChildren(...list.map(entry =>
      (entry.old === undefined ? drawThread(screen.page.comments.find(one => one.id === entry.id) || entry, "window")
      : drawSuggestion(changes().find(one => one.id === entry.id) || entry, "window"))));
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
    const cell = comment.cell && cellFor(comment.cell);
    if (cell) {
      cell.scrollIntoView({ block: "center", inline: "center" });
      cell.classList.add("is-found");
      setTimeout(() => cell.classList.remove("is-found"), 2000);
      return;
    }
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
  function drawSuggestion(suggestion, where = "foot") {
    const decide = accept => async () => {
      if (await run("suggestion_decide", { id: suggestion.id, accept })) {
        openWindow?.opened.close();
        toast(accept ? "Правка принята" : "Правка отклонена");
        screen.afterDecision();
      }
    };
    const key = `suggestion:${suggestion.id}`;
    const signs = (screen.page.marks || []).filter(entry => entry.block === key);
    const talk = screen.page.comments.filter(comment => comment.suggestion === suggestion.id);
    const isShort = !suggestion.old.includes("\n") && !suggestion.new.includes("\n");
    return make("div", { class: "thread is-suggestion", data: { suggestion: suggestion.id } },
      make("header", {}, make("b", { text: writerWords(suggestion.author) }),
        make("small", { text: `предлагает правку, ${timeText(suggestion.created)}` })),
      suggestion.note ? wordsOf(suggestion.note) : null,
      isShort ? drawChange(suggestion) : patchView(patchText(diffLines(suggestion.old, suggestion.new))
        .replace(/^@@.*\n/, "")),
      suggestion.stale
      ? make("p",
        { class: "problem", data: { role: "stale" },
          text: "Этот текст с тех пор изменили, поэтому принять правку нельзя: она испортила бы новый. Внесите её сами или отклоните." }) : null,
      drawSigns(signs, emoji => run("word_react", { path: screen.page.path, emoji, suggestion: suggestion.id })), talk.map(drawOne),
      screen.canComment() ? replyForm(where, key, { suggestion: suggestion.id }, "Ответ о правке") : null,
      make("div", { class: "actions" }, screen.page.can_edit && !screen.page.only_rows || suggestion.person === state.me.person
        ? button("Отклонить", decide(false), { class: "quiet small", data: { role: "reject" } }) : null,
        screen.page.can_edit && !screen.page.only_rows && !suggestion.stale
        ? button("Принять", decide(true), { class: "primary small", data: { role: "accept" } }) : null));
  }

  // One after another: each is laid on the text that the one before it has left.
  async function decideAll(list) {
    let done = 0;
    for (const { id } of list) {
      done += await call("suggestion_decide", { id, accept: true }).then(() => 1, () => 0);
    }
    await refresh();
    screen.afterDecision();
    return { done, failed: list.length - done };
  }

  const suggesting = createSuggesting(screen,
    { refresh, redraw: () => draw(), open: suggestion => openThreads([suggestion]), suggestDialog: row => suggestDialog(row),
    suggestAgain: ({ old, text, id }) => suggestDialog(null, { old, text, id }) });
  const panel = createTalkPanel({ threads, suggestions: changes, repliesOf: entry => (entry.old === undefined ? replies(entry.id)
    : screen.page.comments.filter(comment => comment.suggestion === entry.id)), drawThread, drawSuggestion, decideAll, redraw: () => draw(),
  canEdit: () => screen.page.can_edit && !screen.page.only_rows, field: () => (screen.canComment() ? pageForm("panel") : "") });

  // kept: words that were written in the text and have lost their place there.
  function suggestDialog(row, kept = null) {
    const old = kept ? kept.old : screen.editor.markdownOf(screen.editor.groupOf(row)).trimEnd();
    const area = make("textarea", { class: "raw small", "aria-label": "Новый текст", spellcheck: "true" });
    area.value = kept ? kept.text : old;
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
  const pageForm = where =>
    formOf(`${where}:page`, { label: "Комментарий к странице", hint: "Комментарий к странице", rows: 2, onSend: text => send({ text }),
    onEmpty: () => toast("Напишите текст") });

  // What is said of the whole page stands under its title, one line for a thread; a press opens it.
  function drawTop() {
    const own = threads().filter(comment => !placeOf(comment) && !comment.resolved);
    top.hidden = !own.length || look() === "off";
    top.replaceChildren(...own.slice(0, 3).map(comment => {
      const count = replies(comment.id).length;
      return make("button", { type: "button", class: "top-thread", data: { topThread: comment.id }, onclick: () => openThreads([comment]) },
        icon("comment"),
        make("b", { text: writerWords(comment.author) }), make("span", { text: comment.text.replace(/\s+/g, " ") }),
        count ? make("small", { text: `ответов: ${count}` }) : null);
    }), own.length > 3 ? button(`Ещё ${own.length - 3}`, () => panel.open("open"), { class: "quiet small" }) : "");
  }

  function draw() {
    if (isComposing) {
      isWaiting = true;
      return;
    }
    const all = threads();
    const open = all.filter(comment => !comment.resolved);
    const closed = all.filter(comment => comment.resolved);
    keepingFocus(() => {
      foot.replaceChildren(make("section", { class: "comments", id: "comments" }, make("h2",
        { text: open.length ? `Обсуждение: ${open.length}` : "Обсуждение" }),
      changes().map(entry => drawSuggestion(entry)), open.map(comment => drawThread(comment)), screen.canComment()
      ? pageForm("foot") : null,
      closed.length ? button(showsResolved ? "Скрыть решённые" : `Решённые: ${closed.length}`, () => {
        showsResolved = !showsResolved;
        draw();
      }, { class: "quiet small", data: { role: "closed-threads" } }) : null, showsResolved
        ? closed.map(comment => drawThread(comment)) : []));
      drawTop();
      panel.draw();
      openWindow?.show();
    });
    mark();
    screen.onCount(open.length + changes().length);
  }

  // A link to a comment: its thread is brought to the eyes, a finished one too.
  function show(id) {
    const comment = screen.page.comments.find(entry => entry.id === id);
    if (!comment) {
      toast("Этого комментария больше нет");
      return;
    }
    const thread = comment.reply_to || comment.id;
    if (screen.page.comments.find(entry => entry.id === thread)?.resolved && !showsResolved) {
      showsResolved = true;
      draw();
    }
    const element = foot.querySelector(`[data-comment="${id}"]`) || foot.querySelector(`[data-comment="${thread}"]`);
    foot.querySelectorAll(".is-shown").forEach(entry => entry.classList.remove("is-shown"));
    element?.classList.add("is-shown");
    // The page above may still grow (pictures, tables): it is brought back once more.
    [0, 400].forEach(delay => setTimeout(() => element?.scrollIntoView({ block: "center" }), delay));
  }

  function showSuggestion(id) {
    const element = foot.querySelector(`[data-suggestion="${id}"]`);
    if (!element) {
      toast("По этой правке уже решили");
      return;
    }
    element.classList.add("is-shown");
    [0, 400].forEach(delay => setTimeout(() => element.scrollIntoView({ block: "center" }), delay));
  }

  const onCell = event => aboutCell(event.detail);
  screen.editor.root.addEventListener("wiki-cell-comment", onCell);

  return { foot, top, draw, mark, refresh, about, show, showSuggestion, aboutHeading, suggestDialog, onPress, panel, suggesting,
    clear: () => {
      globalThis.CSS?.highlights?.delete(HIGHLIGHT);
      watchCells.disconnect();
      panel.close();
      removeEventListener("compositionstart", noteComposing);
      removeEventListener("compositionend", noteComposing);
    } };
}
