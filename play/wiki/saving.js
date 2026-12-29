// The text of an open page between the editor, the other people (session.mjs) and the service. What the service does not have yet is kept on
// this device and goes out later, also after the page was closed.
import { call, readPlace } from "./api.js";
import { chooseText } from "./dialogs.js";
import { toast } from "./dom.js";
import { createSession } from "./session.mjs";
import { problemText } from "./state.js";
import { mergeWords } from "./textdiff.mjs";

const DRAFT_DELAY_MS = 300;
// Another studio has pages with the same paths: its drafts have names of their own.
const DRAFT = readPlace() ? `wiki_draft@${readPlace()}:` : "wiki_draft:";
const CLOCK = { now: () => Date.now(), after: (delay, work) => setTimeout(work, delay), stop: number => clearTimeout(number) };

export const readDraft = path => {
  try {
    return JSON.parse(localStorage.getItem(DRAFT + path));
  } catch {
    return null;
  }
};
export const listDrafts = () => Object.keys(localStorage).filter(key => key.startsWith(DRAFT)).map(key => key.slice(DRAFT.length));
export const dropDraft = path => localStorage.removeItem(DRAFT + path);

// options: { path, rev, text, editor, person, canWrite(), onState(name, words), onSaved(answer, text), onFresh(fresh), onBase(rev), onSession(),
//   send(message) -> boolean }
// States: "saved", "waiting", "saving", "offline", "problem".
export function createSaver(options) {
  const { path, editor } = options;
  let draftTimer = 0;
  let isClosed = false;
  let toldProblem = null;
  let kept = null;            // where the caret stood before a change from outside

  const session = createSession({
    rev: options.rev, text: options.text, person: options.person, canWrite: options.canWrite, personOf: options.personOf, clock: CLOCK, send: options.send,
    server: {
      read: rev => call("read", { path, rev }),
      async fresh(known) {
        const answer = await call("open", { path, known });
        return answer.same ? null : answer;
      },
      write: given => call("write", { path, auto: true, ...given }),
    },
    beforeText() {
      kept = editor.readPlace();
    },
    onText(text, { isTakenOver = false } = {}) {
      if (!isClosed) {
        editor.setText(text, { place: isTakenOver ? null : kept });
      }
      kept = null;
    },
    onState(name, error) {
      if (isClosed) {
        return;
      }
      if (error && error !== toldProblem && !error.isOffline && error.status !== 409) {
        toast(`Не сохранилось: ${problemText(error)}`);
      }
      toldProblem = error || null;
      options.onState(name, name === "problem" ? problemText(error) : undefined);
      keepDraft();
    },
    onSaved: options.onSaved, onFresh: options.onFresh, onBase: rev => options.onBase(rev), onSession: () => options.onSession(),
    choose: ({ text, fresh }) => chooseText("Одно место изменили двое",
      `Пока вы правили, ${fresh.author} изменил(а) те же слова (версия ${fresh.rev}). Выберите текст или соедините оба.`,
      { mine: { label: "ваш текст", text }, theirs: { label: `версия ${fresh.rev}`, text: fresh.text } },
      { mine: "Сохранить мой", theirs: "Оставить чужой" }),
  });

  function writeDraft() {
    clearTimeout(draftTimer);
    draftTimer = 0;
    const draft = session.draft();
    if (!draft) {
      dropDraft(path);
      return;
    }
    const whole = { ...draft, time: Date.now() };
    try {
      localStorage.setItem(DRAFT + path, JSON.stringify(whole));
    } catch {
      try {
        localStorage.setItem(DRAFT + path, JSON.stringify({ ...whole, base: undefined }));
      } catch {
        toast("Память браузера полна: не закрывайте страницу, пока она не сохранится");
      }
    }
  }
  const keepDraft = () => {
    draftTimer ||= setTimeout(writeDraft, DRAFT_DELAY_MS);
  };

  // What was typed without a connection, or right before the browser was closed.
  async function takeDraft() {
    const draft = readDraft(path);
    if (!draft || draft.text === options.text) {
      dropDraft(path);
      return;
    }
    const oldRev = draft.rev ?? draft.base;
    let oldBase = typeof draft.base === "string" ? draft.base : oldRev === options.rev ? options.text : null;
    if (oldBase === null) {
      oldBase = await call("read", { path, rev: oldRev }).then(answer => answer.text).catch(() => null);
    }
    if (isClosed) {
      return;
    }
    const merged = oldBase === null ? null : mergeWords(oldBase, draft.text, options.text, { isSamePerson: true });
    let next = merged?.text;
    if (!merged || merged.clashes.length) {
      const chosen = await chooseText("Есть несохранённые правки",
        "Вы правили страницу без связи, а её тем временем изменили в тех же словах.",
        { mine: { label: "ваш текст", text: draft.text }, theirs: { label: "сейчас на сайте", text: options.text } },
        { mine: "Взять мой", theirs: "Оставить как на сайте" });
      if (!chosen) {
        return;
      }
      if (chosen.choice === "theirs") {
        dropDraft(path);
        return;
      }
      next = chosen.text;
    }
    session.put(mergeWords(options.text, next, session.text()).text);
    toast("Несохранённые правки вернулись на страницу");
  }

  const onHide = () => {
    if (document.hidden && session.isDirty()) {
      writeDraft();
      session.save({ isForced: true });
    }
  };
  const onLeave = () => writeDraft();
  const onOnline = () => session.isDirty() && session.save({ isForced: true });
  document.addEventListener("visibilitychange", onHide);
  addEventListener("pagehide", onLeave);
  addEventListener("online", onOnline);

  return {
    session, takeDraft, takeFresh: session.takeFresh, rev: session.rev, text: session.text, isDirty: session.hasOwnUnsaved,
    changed: place => session.typed(editor.readText(), place),
    save: () => session.save({ isForced: true }),
    async close() {
      document.removeEventListener("visibilitychange", onHide);
      removeEventListener("pagehide", onLeave);
      removeEventListener("online", onOnline);
      if (session.draft()) {
        writeDraft();
      }
      isClosed = true;
      const isSaved = await session.close();
      clearTimeout(draftTimer);
      if (isSaved && !session.draft()) {
        dropDraft(path);
      }
    },
  };
}
