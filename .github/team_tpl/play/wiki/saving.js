// Saving by itself: a moment after the last letter, together with what others wrote meanwhile. A text that is not on the server yet is kept
// on this device and goes out later, also after the page was closed.
import { call } from "./api.js";
import { chooseText } from "./dialogs.js";
import { toast } from "./dom.js";
import { keepEndings, mergeTexts } from "./lines.js";
import { problemText } from "./state.js";

const SAVE_DELAY_MS = 1500;
const DRAFT_DELAY_MS = 300;
const RETRY_MS = 15000;
const DRAFT = "wiki_draft:";

export const readDraft = path => {
  try {
    return JSON.parse(localStorage.getItem(DRAFT + path));
  } catch {
    return null;
  }
};
export const dropDraft = path => localStorage.removeItem(DRAFT + path);

// options: { path, rev, text, editor, onState(name, words), onSaved(answer), onFresh(page) }
// States: "saved", "waiting", "saving", "offline", "problem".
export function createSaver(options) {
  const { path, editor } = options;
  let base = { rev: options.rev, text: options.text };
  let saveTimer = 0;
  let draftTimer = 0;
  let running = null;
  let isClosed = false;
  let isAsking = false;

  const currentText = () => keepEndings(base.text, editor.readText());
  const isDirty = () => currentText() !== base.text;

  function writeDraft() {
    clearTimeout(draftTimer);
    if (!isDirty()) {
      dropDraft(path);
      return;
    }
    const draft = { rev: base.rev, base: base.text, text: currentText(), time: Date.now() };
    try {
      localStorage.setItem(DRAFT + path, JSON.stringify(draft));
    } catch {
      try {
        localStorage.setItem(DRAFT + path, JSON.stringify({ ...draft, base: undefined }));
      } catch {
        toast("Память браузера полна: не закрывайте страницу, пока она не сохранится");
      }
    }
  }

  function changed() {
    clearTimeout(saveTimer);
    clearTimeout(draftTimer);
    saveTimer = setTimeout(save, SAVE_DELAY_MS);
    draftTimer = setTimeout(writeDraft, DRAFT_DELAY_MS);
    options.onState("waiting");
  }

  // The server holds newText now. Letters typed meanwhile stay, they are laid over it.
  function settle(sent, newText, rev) {
    const now = currentText();
    if (newText !== sent && !isClosed) {
      const joined = now === sent ? newText : mergeTexts(sent, now, newText).text;
      if (joined !== null) {
        editor.setText(joined, { base: sent });
      }
    }
    base = { rev, text: newText };
  }

  async function save() {
    clearTimeout(saveTimer);
    if (running) {
      await running;
    }
    if (!isDirty() || isAsking) {
      if (!isAsking) {
        dropDraft(path);
        options.onState("saved");
      }
      return true;
    }
    running = send();
    try {
      return await running;
    } finally {
      running = null;
    }
  }

  async function send() {
    const text = currentText();
    options.onState("saving");
    try {
      const answer = await call("write", { path, base: base.rev, text, auto: true });
      settle(text, answer.text ?? text, answer.rev);
      if (isDirty()) {
        changed();
      } else {
        dropDraft(path);
        options.onState("saved");
      }
      options.onSaved(answer, base.text);
      return true;
    } catch (error) {
      writeDraft();
      if (error.status === 409) {
        return settleClash(text);
      }
      if (error.isOffline) {
        options.onState("offline");
        saveTimer = setTimeout(save, RETRY_MS);
      } else {
        options.onState("problem", problemText(error));
        toast(`Не сохранилось: ${problemText(error)}`);
      }
      return false;
    }
  }

  // Both changed the same lines: the person chooses, nothing is lost.
  async function settleClash(text) {
    const fresh = await call("open", { path }).catch(() => null);
    if (!fresh) {
      options.onState("offline");
      saveTimer = setTimeout(save, RETRY_MS);
      return false;
    }
    const merged = mergeTexts(base.text, text, fresh.text).text;
    let next = merged;
    if (merged === null) {
      isAsking = true;
      const chosen = await chooseText("Одно место изменили двое",
        `Пока вы правили, ${fresh.author} изменил(а) те же строки (версия ${fresh.rev}). Выберите текст или соедините оба.`,
        { mine: { label: "ваш текст", text }, theirs: { label: `версия ${fresh.rev}`, text: fresh.text } },
        { mine: "Сохранить мой", theirs: "Оставить чужой" });
      isAsking = false;
      if (!chosen) {
        options.onState("problem", "Выберите текст: нажмите «Сохранить»");
        return false;
      }
      next = chosen.choice === "theirs" ? fresh.text : chosen.text;
    }
    const late = mergeTexts(text, currentText(), next).text ?? next;
    base = { rev: fresh.rev, text: fresh.text };
    editor.setText(late, { base: text });
    options.onFresh(fresh);
    if (!isDirty()) {
      dropDraft(path);
      options.onState("saved");
      return true;
    }
    return send();
  }

  // Somebody else saved the page. Words of this person that are not saved yet stay in their place.
  function takeFresh(fresh) {
    if (fresh.rev <= base.rev || running || isAsking) {
      return false;
    }
    const now = currentText();
    const joined = now === base.text ? fresh.text : mergeTexts(base.text, now, fresh.text).text;
    if (joined === null) {
      save();
      return false;
    }
    const before = base.text;
    base = { rev: fresh.rev, text: fresh.text };
    editor.setText(joined, { base: before });
    if (isDirty()) {
      changed();
    }
    return true;
  }

  // What was typed without a connection, or right before the browser was closed.
  async function takeDraft() {
    const draft = readDraft(path);
    if (!draft || draft.text === base.text) {
      dropDraft(path);
      return;
    }
    const oldRev = draft.rev ?? draft.base;
    let oldBase = typeof draft.base === "string" ? draft.base : oldRev === base.rev ? base.text : null;
    if (oldBase === null) {
      oldBase = await call("read", { path, rev: oldRev }).then(answer => answer.text).catch(() => null);
    }
    if (isClosed) {
      return;
    }
    const merged = oldBase === null ? null : mergeTexts(oldBase, draft.text, base.text).text;
    if (merged === null) {
      const chosen = await chooseText("Есть несохранённые правки",
        "Вы правили страницу без связи, а её тем временем изменили в тех же строках.",
        { mine: { label: "ваш текст", text: draft.text }, theirs: { label: "сейчас на сайте", text: base.text } },
        { mine: "Взять мой", theirs: "Оставить как на сайте" });
      if (!chosen) {
        return;
      }
      if (chosen.choice === "theirs") {
        dropDraft(path);
        return;
      }
      editor.setText(chosen.text, { base: base.text });
    } else {
      editor.setText(merged, { base: base.text });
      toast("Несохранённые правки вернулись на страницу");
    }
    changed();
  }

  const onHide = () => {
    if (document.hidden && isDirty()) {
      writeDraft();
      save();
    }
  };
  const onLeave = () => writeDraft();
  const onOnline = () => isDirty() && save();
  document.addEventListener("visibilitychange", onHide);
  addEventListener("pagehide", onLeave);
  addEventListener("online", onOnline);

  return {
    changed, save, takeFresh, takeDraft, isDirty, rev: () => base.rev, text: () => base.text,
    isBusy: () => !!running || isAsking,
    async close() {
      document.removeEventListener("visibilitychange", onHide);
      removeEventListener("pagehide", onLeave);
      removeEventListener("online", onOnline);
      clearTimeout(draftTimer);
      if (isDirty()) {
        writeDraft();
        const saving = save();
        isClosed = true;
        await saving;
      }
      isClosed = true;
      clearTimeout(saveTimer);
    },
  };
}
