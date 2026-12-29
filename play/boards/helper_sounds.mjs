// Words of what is heard: a voice in a talk, a story told over the board, a video. The studio PC writes them down, nobody types. They lie
// on the thing itself (`soundWords`), so everybody reads them, the search finds them, and a press on a line plays from there.
import { lineAt, linesToTitles, wordsToLines } from "./shared/helper_words.mjs";
import { call, readPicture, serviceAddress } from "./api.mjs";
import { element, iconButton, openDialog, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { ask, mayAsk, oops, settled, soundWords, working } from "./helper_work.mjs";

const HEARD = /^(audio|video)\//;
const MOST_BYTES = 60 * 1048576;
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const isStory = object => object?.type === "media" && (!!object.track || !!object.story);

export const hasSound = object => object?.type === "media" && !!object.file && (HEARD.test(object.mime || "") || isStory(object));

async function bytesOf(screen, object) {
  if (object.voice) {
    return readPicture(object.voice);
  }
  if (isStory(object) || (object.mime || "").startsWith("audio/")) {
    return readPicture(object.file);
  }
  const { file } = await call("film", { board: screen.boardId, object: object.id });
  const answer = await fetch(serviceAddress(file.address));
  return answer.ok ? answer.blob() : Promise.reject(new Error("Видео не загрузилось"));
}

// Written once for everybody. Whoever may not change the thing reads the words only here.
export async function writeWords(screen, object) {
  const blob = await bytesOf(screen, object);
  if (blob.size > MOST_BYTES) {
    throw new Error("Запись больше 60 МБ. Вырежьте нужное и попробуйте ещё раз");
  }
  const typed = blob.type && blob.type !== "application/octet-stream" ? blob : new Blob([blob], { type: object.mime || "audio/webm" });
  const words = await working(screen, "Записываю словами. Можно работать дальше", options => soundWords(typed, options));
  if (screen.store.objects.has(object.id)) {
    screen.store.edit([{ id: object.id, set: { soundWords: words, helpedAt: Date.now() } }]);
  }
  return words;
}

const linesNode = (words, onSecond) => element("ol", { class: "soundlines", "data-part": "sound-words" },
  wordsToLines(words).map(({ second, text }) => element("li", {},
  element("button", { type: "button", class: "soundline", "data-second": second, title: "Слушать отсюда", onclick: () => onSecond(second) },
    element("time", {}, clock(second)), element("span", {}, text)))));

// ---------------------------------------------------------------- a voice in a talk

export function voiceParts(screen, message) {
  if (!message.voice) {
    return [];
  }
  if (!message.soundWords) {
    const write = element("button", { type: "button", class: "ghost small", "data-action": "voice-words", onclick: async () => {
      write.disabled = true;
      await writeWords(screen, message).catch(oops);
      write.disabled = false;
    } }, "Словами");
    return mayAsk(screen.store) ? [write] : [];
  }
  let sound = null;
  const play = async second => {
    if (!sound) {
      sound = element("audio", { controls: true, class: "grow" });
      sound.src = URL.createObjectURL(await readPicture(message.voice));
      box.prepend(sound);
    }
    sound.currentTime = second;
    sound.play().catch(() => {});
  };
  const box = element("div", { class: "voicewords" }, linesNode(message.soundWords, second => play(second).catch(oops)));
  return [box];
}

// ---------------------------------------------------------------- a story while it plays: subtitles, all its words, what it is about

const aboutOf = object => {
  try {
    return JSON.parse(object.soundAbout || "null");
  } catch {
    return null;
  }
};

async function tellAbout(screen, id) {
  // The words may have been written a moment ago: the question reads them from the service.
  await settled(screen);
  const { answer } = await working(screen, "Мурка пересказывает", options => ask("sound_about", { board: screen.boardId, object: id },
    { person: screen.store.me.person, ...options }));
  screen.store.edit([{ id, set: { soundAbout: JSON.stringify(answer), helpedAt: Date.now() } }]);
}

// The words, the retelling and the chapters of a recording. onSecond: where a press on a line leads.
export function openWords(screen, id, onSecond = null) {
  const box = element("div", { class: "stack soundwindow" });
  const play = second => {
    onSecond?.(second);
    onSecond && close();
  };
  const act = run => async event => {
    const button = event.currentTarget;
    button.disabled = true;
    await run().catch(oops);
    await screen.store.exchange().catch(() => {});
    show();
  };
  const button = (label, name, run) => element("button", { type: "button", class: "ghost", "data-action": name, onclick: act(run) }, label);
  const show = () => {
    const object = screen.store.objects.get(id);
    if (!object) {
      close();
      return;
    }
    const about = aboutOf(object);
    const may = mayAsk(screen.store) && screen.store.canEdit;
    box.replaceChildren(...[
      about && element("p", { "data-part": "sound-about" }, about.about),
      about?.chapters?.length ? element("div", { class: "actions", "data-part": "chapters" },
        about.chapters.map(({ second, title }) => element("button", { type: "button",
        class: "ghost small", "data-chapter": second, onclick: () => play(second) }, `${clock(second)} ${title}`))) : null,
      may && !about ? element("div", { class: "actions" },
        button("Пересказать и поделить на главы", "sound-about", () => tellAbout(screen, id))) : null,
      linesNode(object.soundWords, play),
      may ? element("div", { class: "actions" }, button("Записать словами заново", "sound-again", () => writeWords(screen, object))) : null]
        .filter(Boolean));
  };
  const close = openDialog("Слова записи", box, { wide: true });
  show();
}

export async function hearThing(screen, object) {
  if (!object.soundWords) {
    await writeWords(screen, object);
    toast("Слова записаны", { action: "Читать", onAction: () => openWords(screen, object.id) });
    return;
  }
  openWords(screen, object.id);
}

const TITLES = "boards.subtitles";
export function storyParts(screen, { id, sound, bar }) {
  const now = () => screen.store.objects.get(id) || {};
  const line = element("p", { class: "storytitles", "aria-live": "off", "data-part": "subtitles", hidden: true });
  const isOn = () => localStorage.getItem(TITLES) !== "off";
  const show = () => {
    const found = isOn() ? lineAt(wordsToLines(now().soundWords), sound.currentTime) : null;
    line.hidden = !found;
    line.textContent = found?.text || "";
  };
  const words = iconButton("text", "Слова рассказа", async () => {
    try {
      if (!now().soundWords) {
        await writeWords(screen, now());
        show();
      }
      openWords(screen, id, second => {
        sound.currentTime = second;
        sound.play().catch(() => {});
      });
    } catch (error) {
      oops(error);
    }
  }, { "data-action": "story-words", hidden: !now().soundWords && !mayAsk(screen.store) });
  const turn = iconButton("comment", "Подписи к рассказу", () => {
    localStorage.setItem(TITLES, isOn() ? "off" : "on");
    turn.setAttribute("aria-pressed", String(isOn()));
    show();
  }, { "data-action": "story-titles", "aria-pressed": String(isOn()) });
  sound.addEventListener("timeupdate", show);
  bar.prepend(line);
  return [turn, words];
}

// ---------------------------------------------------------------- a video: subtitles in the player of the browser

export function filmParts(screen, object, player) {
  const now = () => screen.store.objects.get(object.id) || object;
  let track = null;
  const show = () => {
    track?.remove();
    const lines = wordsToLines(now().soundWords);
    if (!lines.length) {
      return;
    }
    track = element("track", { kind: "subtitles", srclang: "ru", label: "Подписи", default: true,
      src: URL.createObjectURL(new Blob([linesToTitles(lines)], { type: "text/vtt" })) });
    player.append(track);
    track.track.mode = isOn() ? "showing" : "hidden";
    button.setAttribute("aria-pressed", String(isOn()));
  };
  const isOn = () => localStorage.getItem(TITLES) !== "off";
  const button = element("button", { type: "button", class: "ghost", "data-film": "titles", onclick: async () => {
    if (now().soundWords) {
      localStorage.setItem(TITLES, isOn() ? "off" : "on");
      track.track.mode = isOn() ? "showing" : "hidden";
      button.setAttribute("aria-pressed", String(isOn()));
      return;
    }
    button.disabled = true;
    button.textContent = "Пишу подписи…";
    try {
      await writeWords(screen, now());
      show();
    } catch (error) {
      oops(error);
    }
    button.disabled = false;
    button.replaceChildren(icon("text", 16), "Подписи");
  } }, icon("text", 16), "Подписи");
  button.hidden = !now().soundWords && !(mayAsk(screen.store) && screen.store.canEdit);
  show();
  return [button];
}
