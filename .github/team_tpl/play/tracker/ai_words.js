// What the assistant does with words right where they are written: better, shorter, another tone, a translation, a draft by a wish
// (SK-02). It stands in
// the line of buttons of every field for words. The new text is shown first; the person takes it, puts it below, asks again or throws it
// away.
// Here too: a new record said by voice.
import { face, html, icon, toast } from "tracker/base";
import { api, attempt, state, token } from "tracker/api";
import { openCode } from "tracker/card";
import { isAssistant, placeHere } from "tracker/ai_panel";
import { putWords } from "tracker/word_box";

const LANGUAGES = ["английский", "русский", "немецкий", "португальский", "испанский", "французский", "итальянский", "польский",
  "турецкий", "украинский", "японский", "корейский", "китайский"];
const ONLY = "Верни только готовый текст, без пояснений.";
const WISHES = [["Исправить ошибки", "Исправь ошибки и опечатки, смысл и вид не меняй."], ["Короче", "Сделай короче, оставь главное."],
  ["Подробнее", "Раскрой подробнее, фактов не придумывай."],
  ["Проще", "Перепиши простыми словами."], ["Деловой тон", "Перепиши деловым тоном."], ["Дружеский тон", "Перепиши тепло, по-дружески."],
    ["Списком", "Перепиши списком, одна мысль на строку."],
  ["Продолжить", "Напиши продолжение этого текста, сам текст не повторяй.", true]];

let helper = null;
export async function askOnce(kind, input, options) {
  if (!helper) {
    const [{ createHelper }, { openRoom }] = await Promise.all([import("./assistant.mjs"), import("tracker/live")]);
    helper = createHelper({ call: api, openRoom, api: state.config.api || location.origin, token: () => token.get(),
      person: state.start.me.person });
  }
  return helper.ask(kind, input, options);
}

// A question that takes a while: seconds and «Не ждать» in a window of its own, then the answer.
export function askWaiting(kind, input, title) {
  const window_ = document.createElement("dialog");
  window_.className = "dialog ai-waits";
  window_.innerHTML = html`<form method="dialog"><h2>${title}</h2><p role="status">Думаю…</p><footer><button
    class="ghost">Не ждать</button></footer></form>`.text;
  document.body.append(window_);
  const controller = new AbortController();
  window_.addEventListener("close", () => {
    controller.abort();
    window_.remove();
  });
  window_.showModal();
  return askOnce(kind, input, { signal: controller.signal, onWait: seconds => {
    window_.querySelector("p").textContent = seconds < 40 ? `Думаю… ${seconds} с`
      : `Думаю… ${seconds} с. Если компьютер студии спит, ответа придётся подождать`;
  } }).finally(() => window_.close());
}

export const wordTool = () => (isAssistant() ? html`<button type="button" class="ghost small ai-mark" data-ai-words
  title="Мурка: поправить или написать" aria-label="Мурка с текстом">${face(state.start.assistant.look)}</button>` : "");

function openWords(box) {
  const from = box.selectionStart;
  const to = box.selectionEnd;
  const isPart = to > from;
  const text = isPart ? box.value.slice(from, to) : box.value;
  const window_ = document.createElement("dialog");
  window_.className = "dialog ai-words-window";
  let answer = "";
  let controller = null;
  const isWritten = !!text.trim();
  window_.innerHTML = html`<form method="dialog"><header><h2>${isWritten ? isPart ? "Выделенный текст" : "Весь текст"
    : "Написать черновик"}</h2><button type="button" class="icon ghost" data-close
    aria-label="Закрыть">${icon("close")}</button></header>
    ${isWritten ? html`<div class="actions ai-wishlist">${WISHES.map(([title], index) => html`<button type="button" class="chipbutton"
      data-wish="${index}">${title}</button>`)}
      <select data-translate aria-label="Перевести"><option
        value="">Перевести на…</option>${LANGUAGES.map(language => html`<option>${language}</option>`)}</select></div>` : ""}
    <label class="fieldline"><span>${isWritten ? "Или своими словами" : "О чём написать"}</span><textarea name="wish" rows="2"
      placeholder="${isWritten ? "Например: перепиши как письмо игрокам"
      : "Например: приглашение на проверку сборки в пятницу"}"></textarea></label>
    <div class="ai-made" hidden><textarea rows="8" data-made aria-label="Что получилось, можно поправить"></textarea></div><p
      role="status" class="muted" hidden></p>
    <footer><button type="button" class="ghost" data-close>Отбросить</button><button type="button" class="ghost" data-use="below"
      hidden>Вставить ниже</button>
      <button type="button" class="primary" data-use="instead" hidden>${isWritten ? "Заменить" : "Вставить"}</button><button type="button"
        class="primary" data-own>Спросить</button></footer></form>`.text;
  document.body.append(window_);
  const [made, status] = [window_.querySelector("[data-made]"), window_.querySelector("p[role=status]")];
  let wish = "";
  let isBelow = false;

  async function askNow() {
    controller?.abort();
    controller = new AbortController();
    status.hidden = false;
    status.className = "muted";
    status.textContent = "Думаю…";
    const place = openCode() ? { kind: "item", id: openCode() } : placeHere();
    try {
      ({ answer } = await askOnce("words", { wish: `${wish} ${ONLY}`, text, ...(answer ? { earlier_text: made.value } : {}),
        ...(place ? { place: { kind: place.kind, id: place.id } } : {}) },
        { signal: controller.signal, onWait: seconds => (status.textContent = `Думаю… ${seconds} с`) }));
      made.value = answer.trim();
      status.hidden = true;
      window_.querySelector(".ai-made").hidden = false;
      window_.querySelector("[data-own]").textContent = "Ещё раз";
      window_.querySelector("[data-own]").className = "ghost";
      window_.querySelector("[data-use=instead]").hidden = isBelow;
      window_.querySelector("[data-use=below]").hidden = !isWritten;
      window_.querySelector("[data-use=below]").className = isBelow ? "primary" : "ghost";
      made.scrollIntoView({ block: "nearest" });
    } catch (error) {
      status.className = "bad";
      status.textContent = error.message;
    }
  }
  const start = (words, below = false) => {
    wish = words;
    isBelow = below;
    return askNow();
  };
  window_.addEventListener("click", ({ target }) => {
    const button = target.closest("button");
    if (button?.dataset.close !== undefined) {
      window_.close();
    } else if (button?.dataset.wish) {
      const [, words, below] = WISHES[Number(button.dataset.wish)];
      start(words, below);
    } else if (button?.dataset.own !== undefined) {
      const own = window_.querySelector("[name=wish]").value.trim();
      own || wish ? start(own || wish, isBelow) : window_.querySelector("[name=wish]").focus();
    } else if (button?.dataset.use) {
      const words = made.value;
      const place = [button.dataset.use, box];
      window_.close();
      if (!box.isConnected) {
        navigator.clipboard?.writeText(words).catch(() => {});
        toast("Поле уже закрыто. Текст скопирован");
      } else if (place[0] === "below") {
        putWords(box, `\n\n${words}`, isPart ? to : box.value.length, isPart ? to : box.value.length);
      } else {
        putWords(box, words, isPart ? from : 0, isPart ? to : box.value.length);
      }
    }
  });
  window_.querySelector("[data-translate]")?.addEventListener("change", ({ target }) => target.value
    && start(`Переведи на ${target.value}, вид текста и ссылки сохрани.`));
  window_.addEventListener("close", () => {
    controller?.abort();
    window_.remove();
  });
  window_.showModal();
  window_.querySelector("[name=wish]").focus();
}

document.addEventListener("click", ({ target }) => {
  const box = target.closest?.("[data-ai-words]")?.closest(".wk-words")?.querySelector("textarea");
  if (box) {
    openWords(box);
  }
});

// ---------------------------------------------------------------- a record by voice

const LOOK_MS = 1500;
const LONGEST_LOOKS = 200;
export const voiceButton = () => (isAssistant() && state.start.assistant.parts.sounds && navigator.mediaDevices
  ? html`<div class="ai-voice"><button type="button" class="ghost" data-ai-voice>${icon("comment", 16)}
  Надиктовать</button> <span class="muted" role="status"></span></div>` : "");

async function soundOf(id) {
  const { sound } = await api("ai_sound", { id });
  const [[who, track] = []] = Object.entries(sound.tracks || {});
  const pieces = [];
  for (let part = 0; part < (track?.parts || 0); part++) {
    const { data } = await api("ai_sound_data", { id, track: who, part });
    pieces.push(Uint8Array.from(atob(data), letter => letter.charCodeAt(0)));
  }
  const type = (track?.type || "audio/webm").split(";")[0];
  return pieces.length ? new File(pieces, `голос.${type.split("/")[1].replace("mpeg", "mp3")}`, { type }) : null;
}

const putInto = (form, name, words) => {
  const field = form.elements[name];
  field.value = [field.value.trim(), words].filter(Boolean).join(name === "title" ? " " : "\n").slice(0, field.maxLength > 0
    ? field.maxLength : undefined);
  field.dispatchEvent(new Event("input", { bubbles: true }));
};

let speaking = null;
async function dictate(button) {
  const window_ = button.closest("dialog");
  const status = window_.querySelector(".ai-voice [role=status]");
  if (speaking) {
    speaking();
    return;
  }
  const { record } = await import("./ai_voice.mjs");
  const { id } = await api("ai_sound_start", { kind: "voice", keep: true });
  const say = words => window_.isConnected && (window_.querySelector(".ai-voice [role=status]").textContent = words);
  const recording = await record({ call: api, id, onProblem: error => say(error.message),
    onLevel: (_, seconds) => say(`Говори, ${Math.round(seconds)} с. Нажми, когда закончишь`) }).catch(async error => {
    await api("ai_sound_remove", { id, what: "all" }).catch(() => {});
    throw error;
  });
  button.classList.add("on");
  status.textContent = "Говори";
  await new Promise(resolve => {
    speaking = resolve;
    window_.addEventListener("close", resolve, { once: true });
  });
  speaking = null;
  await recording.stop();
  window_.querySelector("[data-ai-voice]")?.classList.remove("on");
  if (!window_.isConnected) {
    await api("ai_sound_remove", { id, what: "all" }).catch(() => {});
    return;
  }
  // The voice itself goes with the record as its file, whether the PC of the studio is awake or not.
  const file = await soundOf(id);
  if (file) {
    const given = new window.DataTransfer();
    given.items.add(file);
    window_.dispatchEvent(new window.DragEvent("drop", { dataTransfer: given, bubbles: true, cancelable: true }));
  }
  await api("ai_sound_stop", { id });
  say("Записываю словами… Можно не ждать: голос уже приложен");
  for (let count = 0; count < LONGEST_LOOKS && window_.isConnected; count++) {
    const { sound } = await api("ai_sound", { id });
    if (["done", "failed"].includes(sound.state)) {
      const text = sound.state === "done" ? sound.lines.map(line => line.text).join(" ").trim() : "";
      const form = window_.querySelector("form");
      const [first, ...rest] = text.split(/(?<=[.!?])\s+/);
      if (text) {
        putInto(form, "title", first.replace(/[.]$/, "").slice(0, 100));
        [first.slice(100), ...rest].some(Boolean) && putInto(form, "body", rest.join(" ") || text);
      }
      say(text ? "Голос приложен к записи" : sound.problem || "Слов не слышно, голос приложен");
      break;
    }
    await new Promise(resolve => setTimeout(resolve, LOOK_MS));
  }
  await api("ai_sound_remove", { id, what: "all" }).catch(() => {});
}
document.addEventListener("click", ({ target }) => {
  const button = target.closest?.("[data-ai-voice]");
  if (button) {
    attempt(() => dictate(button), () => {
      speaking = null;
    });
  }
});

// Siri and Google cannot call a page by a word of ours; they open an address with the dictated words in it (block_app.js takes them).
export const phoneVoice = () => html`<section class="panelbox"><h3>Записать голосом с телефона</h3><p
  class="muted">Скажи «Привет, Siri, запись в трекер», и откроется новая запись с твоими словами.</p>
  <ol class="ai-siri"><li>iPhone: «Команды», «+», действие «Диктовать текст», потом «Открыть URL».</li><li>В адрес вставь ссылку ниже, а
  после знака «=» поставь «Диктованный текст».</li>
  <li>Назови команду «Запись в трекер».</li></ol><p><code class="ai-long">${location.origin}${location.pathname}?share_title=</code></p>
  <button type="button" class="ghost" data-act="ai-siri">Скопировать ссылку</button><p
    class="muted">На Android то же делает «Поделиться» из любой программы и кнопка «Надиктовать» в новой записи.</p></section>`;
export const copySiri = async () => {
  await navigator.clipboard.writeText(`${location.origin}${location.pathname}?share_title=`);
  toast("Ссылка скопирована");
};
