// A shared block on the page: the copy of it can be typed in like the source, its menu tells where it stands and cuts a place loose.
import { ApiError, call, recall, remember } from "./api.js";
import { formDialog } from "./asks.js";
import { button, icon, iconButton, make, openMenu, toast } from "./dom.js";
import { resolveTarget } from "./markdown.js";
import { newRow, rowsOf } from "./rows.js";
import { pageAddress } from "./render.js";
import { problemText } from "./state.js";

const SAVE_MS = 900;
const RETRY_MS = 8000;
const FOLLOW_MS = 15000;
// What a person does inside a copy belongs to the copy: the page around it must not take it for its own.
const OWN_EVENTS = ["focusin", "focusout", "input", "beforeinput", "keydown", "compositionstart", "compositionend", "click", "paste",
  "copy",
  "cut", "contextmenu", "pointerdown", "dragover", "drop"];
const REASONS = { closed: "Источник этого блока закрыт от вас", gone: "Общего блока на той странице больше нет" };

// Steps back inside a copy: the text as it was, with the place of the caret as a number of letters.
function createSteps(readText) {
  let last = "";
  const back = [];
  const ahead = [];
  return {
    begin(name, place) {
      if (!name || name !== last) {
        back.push({ text: readText(), place });
        ahead.length = 0;
      }
      last = name;
    },
    travel(isBack, place) {
      const step = (isBack ? back : ahead).pop();
      if (step) {
        (isBack ? ahead : back).push({ text: readText(), place });
      }
      last = "";
      return step;
    },
    idAt: offset => offset,
    placeAfter: id => id,
  };
}

function putPlain(editor, event) {
  const row = editor.rowOf(event.target);
  if (!row?.words || event.target.closest(".table-box, input, textarea")) {
    return;
  }
  event.preventDefault();
  const words = event.clipboardData.getData("text/plain").replace(/\r\n/g, "\n").trim();
  if (words.includes("\n") && row.kind !== "code") {
    editor.addBelow(row, ...rowsOf(words));
  } else {
    const caret = editor.caret();
    editor.replaceRange(row, caret.start, caret.end, words);
  }
}

// options: { path (of this page), canEdit(), makeEditor(text, source, { mayEdit, onChange, history }), editor(), openPage(path) }
export function createSynced(options) {
  const copies = new Set();
  const keyOf = (path, id) => `synced:${path}#${id}`;
  const sourceRow = id => options.editor().allRows().find(row => row.kind === "open" && row.name === "synced" && row.value.trim() === id);
  // The source may stand on this very page: then its rows are the truth, not what the server has.
  function readHere(id) {
    const editor = options.editor();
    const row = sourceRow(id);
    return row ? editor.markdownOf(editor.groupOf(row).slice(1, -1)) : null;
  }

  async function read(path, id) {
    if (path === options.path) {
      const text = readHere(id);
      if (text === null) {
        throw new ApiError(REASONS.gone, 404);
      }
      return { path, title: "Эта страница", text, can_edit: options.canEdit(), isHere: true };
    }
    try {
      const found = await call("synced", { path, id });
      remember(keyOf(path, id), found);
      return found;
    } catch (error) {
      const kept = error.isOffline && recall(keyOf(path, id));
      if (kept) {
        return { ...kept.data, can_edit: false };
      }
      throw error;
    }
  }

  async function write(known, id, text) {
    if (!known.isHere) {
      return call("synced_write", { path: known.path, id, text, base: known.rev });
    }
    options.editor().setInside(sourceRow(id), text);
    return { text };
  }

  function draw(row, target, id) {
    const path = resolveTarget(target, options.path).path;
    const holder = make("div", { class: "synced-content" }, make("p", { class: "soft", text: "Загружаю общий блок…" }));
    OWN_EVENTS.forEach(name => holder.addEventListener(name, event => event.stopPropagation()));
    const state = make("small", { class: "soft", "aria-live": "polite" });
    let known = null;
    let editor = null;
    let timer = 0;
    let isSaving = false;
    const isTouched = () => editor.readText().trim() !== known.text.trim();

    async function save() {
      clearTimeout(timer);
      timer = 0;
      if (isSaving || !isTouched()) {
        return;
      }
      const text = editor.readText();
      isSaving = true;
      state.textContent = "Сохраняю…";
      try {
        const saved = await write(known, id, text);
        const isStill = editor.readText() === text;
        known = { ...known, ...saved };
        if (isStill && isTouched()) {
          editor.setText(saved.text);   // somebody else's lines came with the answer
        }
        state.textContent = "Сохранено во всех местах";
        isSaving = false;
        if (isTouched()) {
          timer = setTimeout(save, SAVE_MS);
        }
      } catch (error) {
        isSaving = false;
        state.textContent = `Не сохранено: ${problemText(error)}`;
        timer = error.isOffline ? setTimeout(save, RETRY_MS) : 0;
      }
    }

    function show(source) {
      known = source;
      const mayEdit = () => options.canEdit() && !!known.can_edit;
      const steps = createSteps(() => editor.readText());
      editor = options.makeEditor(source.text, source, { mayEdit, history: steps, onChange() {
        if (editor && isTouched()) {
          clearTimeout(timer);
          timer = setTimeout(save, SAVE_MS);
        }
      } });
      editor.root.addEventListener("paste", event => mayEdit() && putPlain(editor, event));
      editor.root.addEventListener("focusout", () => timer && save());
      const place = { path, id, here: options.path, canEdit: options.canEdit(), openPage: options.openPage, title: source.title,
        settle: options.settle,
        onLoose: options.onLoose };
      holder.replaceChildren(make("div", { class: "synced-head" }, icon("sync"),
        make("span", {}, source.isHere ? "Общий блок с этой страницы" : "Общий блок со страницы ",
          source.isHere ? null : make("a", { href: pageAddress(source.path), text: `«${source.title}»` })), state,
        iconButton("more", "Где стоит общий блок", event => syncedMenu(event.currentTarget, place), { data: { role: "synced-menu" } })),
        editor.root);
    }

    function showProblem(error) {
      const isClosed = error.status === 403;
      const isGone = error.status === 404;
      const ask = error.details?.ask;
      holder.replaceChildren(...[make("div", { class: "widget-empty" }, icon(isClosed ? "lock" : "sync"), make("span", {
        text: isClosed ? `${REASONS.closed}${ask?.length ? `. Доступ даёт ${ask.join(", ")}` : ""}` : isGone
          ? REASONS.gone : problemText(error) })),
      isClosed || isGone ? null : button("Повторить", load, { class: "quiet small" })].filter(Boolean));
    }

    const load = () => read(path, id).then(show, showProblem);
    const copy = { holder,
      // Another person or another place changed the words: they come in while nobody types here.
      async follow(isAsked) {
        if (!editor || isSaving || timer || holder.contains(document.activeElement) || (known.isHere ? false : !isAsked)) {
          return;
        }
        const fresh = await read(path, id).catch(() => null);
        if (fresh && !timer && !isSaving && !holder.contains(document.activeElement)) {
          const isOther = fresh.text.trim() !== known.text.trim();
          known = fresh;
          if (isOther) {
            editor.setText(fresh.text);
          }
        }
      } };
    copies.add(copy);
    load();
    return holder;
  }

  function follow(isAsked = false) {
    copies.forEach(copy => (copy.holder.isConnected ? copy.follow(isAsked) : copies.delete(copy)));
  }
  const clock = setInterval(() => !document.hidden && follow(true), FOLLOW_MS);
  const onShown = () => !document.hidden && follow(true);
  document.addEventListener("visibilitychange", onShown);

  return { draw, follow, close() {
    clearInterval(clock);
    document.removeEventListener("visibilitychange", onShown);
  } };
}

export const newSyncedId = () => [...crypto.getRandomValues(new Uint8Array(4))].map(byte => byte.toString(16).padStart(2, "0")).join("");
const widgetText = (path, id) => `\`\`\`synced\n[[${path}#${id}]]\n\`\`\`\n`;

// After a paste of blocks: a copy can become the same block in two places, a shared one can become a copy.
// copied: { markdown, from (the page it was copied on) }; options: { path, settle() }
export function offerShared(editor, added, { markdown, from }, options) {
  const [first] = added;
  const reference = added.length === 1 && first.kind === "widget" && first.name === "synced"
    && first.value.match(/\[\[([^\]#]+\.md)#([^\]|]+)/);
  const answer = work => () => work().catch(error => toast(problemText(error)));
  if (reference) {
    toast("Вставлен общий блок: правки видны везде", { label: "Вставить копией", run: answer(async () => {
      const source = await call("synced", { path: reference[1], id: reference[2] });
      if (editor.allRows().includes(first)) {
        editor.setRaw(first, source.text);
      }
    }) });
    return;
  }
  if (!from || !markdown) {
    return;
  }
  toast("Вставлена копия", { label: "Сделать общим блоком", run: answer(async () => {
    const id = newSyncedId();
    const words = markdown.trim();
    if (from === options.path) {
      // The first of the two places on this page becomes the source.
      const rows = editor.allRows();
      const start = rows.findIndex((row, index) => !added.includes(row)
        && editor.markdownOf(rows.slice(index, index + added.length)).trim() === words);
      if (start < 0) {
        throw new Error("Блок, с которого снята копия, уже изменился");
      }
      editor.remember();
      const size = rows.slice(start).findIndex((_, count) => editor.markdownOf(rows.slice(start, start + count + 1)).trim() === words) + 1;
      rows.splice(start + size, 0, newRow({ kind: "close" }));
      rows.splice(start, 0, newRow({ kind: "open", name: "synced", level: 0 }, id));
    } else {
      await call("edit", { path: from, old: words, new: `::: synced ${id}\n${words}\n:::` });
      editor.remember();
    }
    const rows = editor.allRows();
    rows.splice(rows.indexOf(first), added.length, ...rowsOf(widgetText(from, id)));
    editor.arrange();
    editor.changed();
    toast("Теперь это один блок в двух местах");
  }) });
}

const countText = count => (count === 1 ? "1 место" : count < 5 ? `${count} места` : `${count} мест`);

// The menu of the source and of a copy. place: { path, id, isSource, here (path of this page), openPage(path), onLoose(answer) }
export async function syncedMenu(anchor, place) {
  const { path, id, isSource, here } = place;
  let found;
  try {
    await place.settle?.();   // a block made a moment ago is not on the server yet
    found = await call("synced", { path, id, places: true });
  } catch (error) {
    toast(problemText(error));
    return;
  }
  const copies = found.places.reduce((sum, entry) => sum + entry.copies, 0);
  const loose = (words, given) => formDialog("Отвязать общий блок", [make("p", { text: words })], "Отвязать", async () => {
    const answer = await call("synced_unlink", { path, id, ...given });
    if (answer.refused.length) {
      toast(`Не отвязано на ${countText(answer.refused.length)}: нет права менять эти страницы`);
    }
    await place.onLoose(answer);
  });
  openMenu(anchor, [
    { words: `Стоит в ${copies + 1 === 1 ? "одном месте" : `${copies + 1} местах`}` },
    ...found.places.map(entry => ({ label: entry.title, icon: entry.source ? "star" : "page", role: "synced-place",
      note: [entry.source ? "источник" : "", entry.path === here ? "эта страница" : "", entry.copies > 1 ? countText(entry.copies) : ""]
        .filter(Boolean).join(", "), run: () => entry.path !== here && place.openPage(entry.path) })),
    place.canEdit && !isSource ? { label: "Отвязать здесь", icon: "clear", role: "synced-loose",
      run: () => loose("Слова останутся здесь обычными блоками. Дальше они меняются отдельно.", { page: here }) } : null,
    place.canEdit && found.can_edit ? { label: "Отвязать все места", icon: "clear", danger: true, role: "synced-loose-all",
      run: () => loose(`Во всех местах (${copies + 1}) останутся обычные блоки с теми же словами. Общего блока больше не будет.`,
      {}) } : null,
  ], { label: "Общий блок" });
}
