// Meetings and records: the «yes» of everybody, one's own microphone, the transcript and the summary (SK-02, rule 8).
// Shared file: change it in Tools/ServiceKit/page, then page_files.mjs copy.
//   A call of the page may bring its own microphone and people: panel.meeting = { stream(): MediaStream, people: [ids], title }.
import { bytesOf, chip, choice, clock, el, field, input, lines, menu, note, press, row, save, tick, tool, when } from "./ai_kit.mjs";
import { sure } from "./ai_lists.mjs";
import { record, voiceProblem } from "./ai_voice.mjs";

// Everybody has gone or the tab is shut: a recording nobody ends would write an empty room for hours.
const SILENT_LEVEL = 0.02;
const SILENT_SECONDS = 300;
const AFTER_END_SECONDS = 60;
const LANGUAGES = { ru: "русский", en: "английский", de: "немецкий", fr: "французский", es: "испанский", pt: "португальский",
  it: "итальянский", uk: "украинский", pl: "польский", tr: "турецкий", zh: "китайский", ja: "японский", ko: "корейский",
  auto: "сам узнает" };
const STYLES = { auto: "обычные итоги", standup: "планёрка: по каждому человеку", interview: "интервью", review: "разбор игры" };
const STATES = { recording: "идёт запись", sound: "разбираю звук", hearing: "разбираю звук", failed: "не вышло" };
// One recording at a time in a page; it lives on when the panel is closed.
let live = null;

function bar(panel, id, title) {
  const time = el("b", {}, "00:00");
  const level = el("meter", { min: 0, max: 1, value: 0, "aria-label": "Громкость твоего микрофона" });
  const dot = el("i", { class: "ai-dot", "aria-hidden": "true" });
  const words = el("span", {}, "Идёт запись: ", title);
  // A pause keeps the time running and sends silence: the words of the others stay at their places, and nothing of what is said now is
  // written.
  const pauseButton = press("Пауза", () => {
    const isPaused = live.pause();
    pauseButton.textContent = isPaused ? "Продолжить" : "Пауза";
    words.replaceChildren(isPaused ? "Пауза, твой голос не пишется: " : "Идёт запись: ", title);
    dot.classList.toggle("is-paused", isPaused);
  });
  const node = el("div", { class: "ai-recording", role: "status" }, dot, words, time, level,
    pauseButton, press("Закончить", panel.guard(() => finish(panel)), { class: "ai-button is-main" }));
  document.body.append(node);
  return { node, show: (value, seconds) => {
    time.textContent = clock(seconds);
    level.value = Math.min(1, value * 2);
  } };
}

async function begin(panel, id, title, { offset = 0, tab = false, isMine = false, end = 0 } = {}) {
  if (live) {
    throw new Error("Запись уже идёт");
  }
  const line = bar(panel, id, title);
  const mine = { id, line, recordings: [], isMine, heardAt: 0, isPaused: false, pause: () => {
    mine.isPaused = !mine.isPaused;
    mine.recordings.forEach(recording => recording.mute(mine.isPaused));
    return mine.isPaused;
  } };
  live = mine;
  const started = Date.now();
  try {
    mine.recordings.push(await record({ call: panel.call, id, source: panel.meeting?.stream?.() || null, offset,
      onProblem: error => panel.problem(error.message), onLevel: (level, seconds) => {
      line.show(level, seconds);
      mine.heardAt = level > SILENT_LEVEL || mine.isPaused ? seconds : mine.heardAt;
      // The meeting of the calendar is over by its time: a minute of silence is enough then.
      const patience = panel.silentSeconds || (end && Date.now() > end ? AFTER_END_SECONDS : SILENT_SECONDS);
      if (isMine && live === mine && seconds - mine.heardAt > patience) {
        mine.heardAt = Infinity;
        panel.guard(() => finish(panel))();
      }
    } }));
    if (tab) {
      const shown = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      if (!shown.getAudioTracks().length) {
        shown.getTracks().forEach(track => track.stop());
        throw new Error("Звук вкладки не передан: отметь «Поделиться звуком» в окне браузера");
      }
      mine.shown = shown;
      shown.getAudioTracks()[0].addEventListener("ended", () => live === mine && panel.guard(() => finish(panel))());
      // The sound of a tab holds every voice: it is written only from the moment when everybody has agreed.
      const whenAgreed = async () => {
        const { sound } = await panel.call("ai_sound", { id });
        const answers = Object.values(sound.people);
        if (live === mine && !mine.hasTab && answers.every(answer => answer === "yes")) {
          mine.hasTab = true;
          mine.recordings.push(await record({ call: panel.call, id, track: "tab", source: shown,
            offset: (Date.now() - started) / 1000 + offset, onProblem: error => panel.problem(error.message) }));
        } else if (answers.includes("no")) {
          panel.problem("Согласились не все: звук вкладки не записывается");
        }
      };
      mine.offAnswers = panel.onSound(message => message.sound === id && message.state === "answered" && panel.guard(whenAgreed)());
      await whenAgreed();
    }
  } catch (error) {
    await drop();
    throw voiceProblem(error);
  }
  mine.off = panel.onSound(message => message.sound === id && ["ending", "hearing", "done", "failed"].includes(message.state) && drop());
}

async function drop() {
  const mine = live;
  live = null;
  mine?.off?.();
  mine?.offAnswers?.();
  await Promise.all((mine?.recordings || []).map(recording => recording.stop()));
  mine?.shown?.getTracks().forEach(track => track.stop());
  mine?.line.node.remove();
  return mine;
}
// The pages of the others first send their last seconds, then the sound goes to be heard.
const LAST_SECONDS_MS = 2500;
async function stopAll(panel, id) {
  const { sound } = await panel.call("ai_sound", { id });
  if (Object.values(sound.people).filter(answer => answer === "yes").length > 1) {
    await panel.call("ai_sound_stop", { id, soon: true });
    await new Promise(resolve => setTimeout(resolve, LAST_SECONDS_MS));
  }
  await panel.call("ai_sound_stop", { id });
}
async function finish(panel) {
  const mine = await drop();
  if (mine) {
    await stopAll(panel, mine.id);
    panel.open({ screen: "sound", id: mine.id });
  }
}

// Somebody wants to record a meeting I am in: the question stands on top of the page until I answer.
export async function askConsent(panel, { sound: id, by = "", words = "" }) {
  if (document.querySelector(`[data-consent="${id}"]`)) {
    return;
  }
  const { sound } = await panel.call("ai_sound", { id });
  if (sound.people[panel.person] !== "asked" || sound.state !== "recording") {
    return;
  }
  const box = el("div", { class: "ai-consent", role: "alertdialog", "aria-label": "Запись встречи", "data-consent": id },
    el("p", {}, el("b", {}, by || sound.person), `: ${words || "хочу записать встречу"}`),
      note("Записывается только твой микрофон на твоём компьютере. Отказ стирает твой голос."),
    row(press("Да, согласен", panel.guard(async () => {
      await panel.call("ai_sound_answer", { id, yes: true });
      box.remove();
      await begin(panel, id, sound.title, { offset: (Date.now() - sound.created) / 1000 });
    }), { class: "ai-button is-main" }), press("Нет", panel.guard(async () => {
      await panel.call("ai_sound_answer", { id, yes: false });
      box.remove();
    })), panel.speak && press("Прочитать вслух", () => panel.speak(`${by || sound.person} хочет записать встречу. ${words}`))));
  document.body.append(box);
  box.querySelector("button").focus();
}

export async function meetingScreen(panel, { event = null }) {
  const { call, guard, state } = panel;
  const place = panel.place?.();
  const known = panel.people?.() || [];
  const preset = event || panel.meeting || {};
  const title = input(preset.title || "", { placeholder: "Встреча", maxLength: 120 });
  const chosen = new Set((preset.people || []).filter(person => person !== panel.person));
  const people = el("div", { class: "ai-sources" }, ...known.filter(person => person.id !== panel.person).map(person => {
    const mark = chip(person.name, () => {
      chosen.has(person.id) ? chosen.delete(person.id) : chosen.add(person.id);
      mark.setAttribute("aria-pressed", String(chosen.has(person.id)));
    }, { "aria-pressed": String(chosen.has(person.id)) });
    return mark;
  }));
  const language = choice(Object.entries(LANGUAGES), localStorage.getItem("ai.language") || "ru",
    value => localStorage.setItem("ai.language", value));
  const style = choice(Object.entries(STYLES), "auto");
  const isKept = tick("Оставить и звук, не только слова", true);
  const withTab = tick("Писать и звук вкладки", false);
  const canTab = !!navigator.mediaDevices?.getDisplayMedia && !matchMedia("(pointer: coarse)").matches;
  const notes = lines("", { rows: 2, placeholder: "Свои заметки, они пойдут в итоги" });
  const common = () => ({ title: title.value, language: language.value, style: style.value, notes: notes.value,
    ...(place ? { place: { kind: place.kind, id: String(place.id) } } : {}), ...(event?.id ? { event: String(event.id) } : {}) });
  const fileInput = el("input", { type: "file", accept: "audio/*,video/*,.srt,.vtt,.txt", hidden: true, onchange: guard(async () => {
    const [file] = fileInput.files;
    fileInput.value = "";
    file && await upload(panel, file, common());
  }) });
  const list = el("div", { class: "ai-list" });
  const check = el("div", { class: "ai-row", role: "status" });
  // Three seconds of one's own voice as a bar: nothing is kept and nothing is sent.
  async function checkVoice() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(error => Promise.reject(voiceProblem(error)));
    const context = new AudioContext();
    const meter = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(meter);
    const values = new Uint8Array(meter.fftSize);
    const level = el("meter", { min: 0, max: 1, value: 0, "aria-label": "Громкость микрофона" });
    check.replaceChildren(el("span", {}, "Скажи что-нибудь"), level);
    let loudest = 0;
    for (let i = 0; i < 30; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      meter.getByteTimeDomainData(values);
      const now = Math.max(...values.map(value => Math.abs(value - 128))) / 128;
      loudest = Math.max(loudest, now);
      level.value = Math.min(1, now * 2);
    }
    stream.getTracks().forEach(track => track.stop());
    await context.close();
    check.replaceChildren(loudest > SILENT_LEVEL ? "Микрофон слышит тебя" : "Тишина: выбери другой микрофон в настройках браузера");
  }
  const who = choice([["", "с кем угодно"], ...known.map(person => [person.id, person.name])], "", () => guard(draw)(search.value.trim()));
  who.setAttribute("aria-label", "С кем встреча");
  const kind = choice([["", "все записи"], ["meeting", "встречи"], ["upload", "из файлов"], ["voice", "голос"]],
    "", () => guard(draw)(search.value.trim()));
  kind.setAttribute("aria-label", "Какие записи");
  let turn = 0;
  async function draw(query = "") {
    const mine = ++turn;
    const { sounds, upcoming } = await call("ai_sounds", { ...(query ? { query } : {}), ...(who.value ? { person: who.value } : {}),
      ...(kind.value ? { kind: kind.value } : {}) });
    if (mine === turn) {
      list.replaceChildren(...upcoming.slice(0, 5).map(entry => el("div", { class: "ai-item is-ready" },
        el("div", { class: "ai-open" }, el("b", { class: "ai-cut" }, entry.title), el("small", {}, when(entry.start))),
          press("Записать", () => panel.show("meetings", { event: entry })))),
        ...sounds.map(sound => el("button", { type: "button", class: "ai-item ai-open",
          onclick: () => panel.show("sound", { id: sound.id, line: sound.line }) }, el("b", { class: "ai-cut" }, sound.title),
          el("small", {}, sound.piece ? `${sound.at} ${sound.piece}`
            : `${when(sound.created)}${STATES[sound.state] ? `, ${STATES[sound.state]}` : sound.has_summary ? ", есть итоги" : ""}`))),
              ...(sounds.length || upcoming.length ? [] : [note(query ? "Ничего не нашлось" : "Записей пока нет")]));
    }
  }
  const search = el("input", { type: "search", placeholder: "Найти по словам", "aria-label": "Найти по словам встреч",
    oninput: guard(() => draw(search.value.trim())) });
  await draw();
  const leave = panel.onSound(() => guard(draw)(search.value.trim()));
  const form = el("details", { open: !!event || !!panel.meeting }, el("summary", {}, "Записать встречу"),
    el("div", { class: "ai-form" }, field("Название", title), known.length > 1
      && el("div", { class: "ai-field" }, el("span", {}, "Кто ещё говорит"), people, el("small", {}, "каждого спросят о согласии")),
    row(field("Язык", language), field("Итоги", style)), notes, isKept, canTab && withTab, row(press("Начать запись", guard(async () => {
      const { id } = await call("ai_sound_start", { kind: "meeting", ...common(), people: [...chosen],
        ...(isKept.box.checked ? {} : { keep: false }) });
      try {
        await begin(panel, id, title.value || "Встреча", { tab: withTab.box.checked, isMine: true,
          end: event?.end ? new Date(event.end).getTime() : 0 });
        panel.news({ sound: id, state: "started", mine: true });
      } catch (error) {
        await call("ai_sound_remove", { id, what: "all" }).catch(() => {});
        throw error;
      }
      panel.close();
    }), { class: "ai-button is-main" }), press("Загрузить файл", () => fileInput.click()), press("Проверить микрофон", guard(checkVoice))),
      check, fileInput, note(state.consent)));
  return { title: "Встречи и записи", node: [form, search, row(who, kind), list], leave };
}

async function upload(panel, file, given) {
  if (/\.(srt|vtt|txt)$/i.test(file.name) || file.type.startsWith("text/")) {
    const { id } = await panel.call("ai_sound_text", { ...given, title: given.title || file.name.replace(/\.\w+$/, ""),
      text: await file.text() });
    await panel.show("sound", { id });
    return;
  }
  const PIECE = 900000;
  const type = (file.type || "audio/mpeg").replace("audio/x-wav", "audio/wav");
  const { id } = await panel.call("ai_sound_start", { kind: "upload", ...given, title: given.title || file.name.replace(/\.\w+$/, "") });
  const { toBase64 } = await import("./ai_kit.mjs");
  try {
    for (let start = 0, part = 0; start < file.size; start += PIECE, part++) {
      await panel.call("ai_sound_part", { id, track: "file", part, data: await toBase64(file.slice(start, start + PIECE)), type });
      panel.setTitle(`Загружаю ${Math.min(100, Math.round((start + PIECE) / file.size * 100))} %`);
    }
    await panel.call("ai_sound_stop", { id });
  } catch (error) {
    await panel.call("ai_sound_remove", { id, what: "all" }).catch(() => {});
    throw error;
  }
  await panel.show("sound", { id });
}

export async function soundScreen(panel, { id, line: wantedLine = null }) {
  const { call, guard } = panel;
  const box = el("div", { class: "ai-turns" });
  let isGone = false;
  let player = null;
  const nameOf = (sound, who) => sound.names[who] || (panel.people?.() || []).find(person => person.id === who)?.name || who;

  async function play(sound, seconds) {
    if (!sound.has_sound) {
      throw new Error("Звук уже удалён");
    }
    player?.pause();
    const [who, track] = Object.entries(sound.tracks).find(([name]) => name === sound.lines.find(entry => entry.from === seconds)?.who)
      || Object.entries(sound.tracks)[0];
    const pieces = [];
    for (let part = 0; part < track.parts; part++) {
      pieces.push(bytesOf((await call("ai_sound_data", { id, track: who, part })).data));
    }
    player = new Audio(URL.createObjectURL(new Blob(pieces, { type: track.type })));
    player.currentTime = Math.max(0, seconds - (track.offset || 0));
    await player.play();
  }

  // Everybody's voice is a file of its own: that is how it was recorded.
  async function saveSound(sound) {
    for (const [who, track] of Object.entries(sound.tracks)) {
      const pieces = [];
      for (let part = 0; part < track.parts; part++) {
        pieces.push(bytesOf((await call("ai_sound_data", { id, track: who, part })).data));
      }
      save(`${sound.title} ${nameOf(sound, who).replace(/[\\/:*?"<>|]/g, " ")}.${track.type.split("/")[1].replace("mpeg", "mp3")}`,
        new Blob(pieces, { type: track.type }));
    }
  }

  async function draw() {
    const { sound, styles } = await call("ai_sound", { id });
    if (isGone) {
      return;
    }
    panel.setTitle(sound.title);
    const isMine = sound.is_mine;
    const waiting = Object.entries(sound.people).filter(([, answer]) => answer === "asked").map(([person]) => nameOf(sound, person));
    if (sound.state !== "done") {
      box.replaceChildren(...[note(sound.state === "failed" ? sound.problem || "Не вышло разобрать звук"
        : sound.state === "recording" ? `Идёт запись.${waiting.length ? ` Ещё не ответили: ${waiting.join(", ")}` : ""}`
          : "Разбираю звук. Это займёт около половины времени встречи, панель можно закрыть."),
        sound.state === "recording" && el("section", { class: "ai-card" },
          ...(sound.now.length ? [el("ol", { class: "ai-lines" },
            ...sound.now.slice(-12).map(entry => el("li", {}, entry.who && el("b", {}, `${nameOf(sound, entry.who)}: `), entry.text)))]
              : []),
          row(press(sound.now.length ? "Обновить слова" : "О чём говорят сейчас", guard(async event => {
            event.target.disabled = true;
            await call("ai_sound_now", { id });
            event.target.textContent = "Слушаю последние минуты…";
          })), sound.now.length > 0 && press("Что я пропустил?",
            () => panel.show("talk", { place: { kind: "sound", id, title: sound.title }, send: true,
              question: "Встреча ещё идёт. Коротко: что я пропустил и что стоит спросить?" })))),
        sound.state === "recording" && press("Закончить запись", guard(async () => {
          live?.id === id && await drop();
          await stopAll(panel, id);
          await draw();
        }), { class: "ai-button is-main" }), isMine && removal(sound)].filter(Boolean));
      return;
    }
    const goTo = index => {
      const target = box.querySelector(`[data-line="${index}"]`);
      box.querySelector("details.ai-words-of")?.setAttribute("open", "");
      target?.scrollIntoView({ block: "center" });
      target?.classList.add("is-found");
    };
    const jump = entry => (entry.line === null || entry.line === undefined ? null
      : el("button", { type: "button", class: "ai-source", "aria-label": `Где это сказано: ${entry.at}`, onclick: () => goTo(entry.line) },
        entry.at || "место"));
    const { summary } = sound;
    const part = (name, entries, look = entry => entry.text) => (entries?.length
      ? [el("h3", {}, name), el("ul", {}, ...entries.map(entry => el("li", {}, look(entry), " ", jump(entry))))] : []);
    const styleList = choice([...Object.entries(styles).filter(([key]) => key !== "own").map(([key, entry]) => [key, entry.title]), ["own",
      "Свой вид…"]], sound.style);
    const wish = input("", { placeholder: "Каким должен быть итог", hidden: true });
    styleList.addEventListener("change", () => (wish.hidden = styleList.value !== "own"));
    const makeSummary = press(summary ? "Переделать итоги" : "Сделать итоги", guard(async () => {
      makeSummary.disabled = true;
      const { job } = await call("ai_sound_summary", { id, style: styleList.value, ...(wish.value ? { words: wish.value } : {}) });
      makeSummary.textContent = "Делаю итоги…";
      const turn = await panel.wait(job);
      if (turn.status !== "done") {
        throw new Error(turn.problem);
      }
      await draw();
    }), { class: summary ? "ai-button" : "ai-button is-main" });
    const voices = [...new Set(sound.lines.map(entry => entry.who))].filter(Boolean);
    const isGuess = sound.lines.some(entry => entry.isGuess);
    const notes = lines(sound.notes, { rows: 2, placeholder: "Свои заметки", "aria-label": "Свои заметки",
      onchange: guard(() => call("ai_sound_set", { id, notes: notes.value })) });
    box.replaceChildren(...[note(`${when(sound.created)}${sound.seconds ? `, ${clock(sound.seconds)}` : ""}`),
      summary && el("section", { class: "ai-answer" }, ...part("Главное", summary.points), ...part("Решили", summary.decisions),
        ...part("Дела", summary.tasks, entry => `${entry.text}${entry.who ? `, ${nameOf(sound, entry.who)}` : ""}${entry.due
          ? `, до ${entry.due}` : ""}`),
        ...part("Осталось без ответа", (summary.questions || []).map(text => ({ text })))),
      summary?.tasks.length && row(press("Завести дела",
        () => panel.show("talk", { place: null,
          question: `Заведи дела из встречи «${sound.title}»: ${summary.tasks.map(entry => `${entry.text}${entry.who ? ` (${entry.who})`
            : ""}${entry.due ? ` до ${entry.due}` : ""}`).join("; ")}. Предложи список.`, send: true }), { class: "ai-button is-main" })),
      row(styleList, makeSummary), wish, notes, row(press("Спросить о встрече",
        () => panel.show("talk", { place: { kind: "sound", id, title: sound.title } })), panel.insert && summary
          && press("Вставить итоги", guard(async () => {
        await panel.insert(summaryText(sound)) || panel.problem("Поставь курсор туда, куда вставить");
      })), tool("more", "Действия с записью", event => menu(event.currentTarget,
        [["Скачать словами", () => save(`${sound.title}.txt`,
          sound.lines.map(entry => `${clock(entry.from || 0)} ${nameOf(sound, entry.who)}: ${entry.text}`).join("\n"))],
        ["Скачать субтитры", guard(async () => save(`${sound.title}.vtt`, (await call("ai_sound", { id, captions: true })).captions,
          "text/vtt"))], ["Скачать итоги", () => save(`${sound.title}.md`, summaryText(sound))],
        sound.has_sound && ["Скачать звук", guard(() => saveSound(sound))],
          panel.keepSound && ["Сохранить в документы", guard(() => panel.keepSound(id))],
        isMine && sound.place && [sound.shared ? "Закрыть для остальных" : "Открыть всем, кому открыто место",
          guard(async () => (await call("ai_sound_set", { id, shared: !sound.shared }), draw()))]]))),
      summary?.chapters.length && el("div", { class: "ai-sources" },
        ...summary.chapters.filter(entry => entry.line !== null).map(entry => chip(`${entry.at} ${entry.text}`, () => goTo(entry.line)))),
      el("details", { class: "ai-words-of", open: !summary || wantedLine !== null }, el("summary", {},
        `Весь разговор: ${sound.lines.length}`), isGuess && note("Голоса в одном файле Мурка только угадала. Имена можно поправить."),
        voices.length && el("div", { class: "ai-form" },
          ...voices.map(who => field(who, input(sound.names[who] || "", { placeholder: nameOf(sound, who),
            onchange: guard(async event => (await call("ai_sound_set", { id, names: { [who]: event.target.value } }), draw())) })))),
        el("ol", { class: "ai-lines" }, ...sound.lines.map((entry,
          index) => el("li", { "data-line": index }, el("button", { type: "button", class: "ai-source",
            "aria-label": `Слушать с ${clock(entry.from || 0)}`, disabled: !sound.has_sound || entry.from === null,
              onclick: guard(() => play(sound, entry.from)) }, clock(entry.from || 0)),
          entry.who && el("b", {}, `${nameOf(sound, entry.who)}${entry.isGuess ? "?" : ""}: `), entry.text)))),
      isMine && removal(sound)].filter(Boolean));
    wantedLine !== null && goTo(wantedLine);
    wantedLine = null;
  }
  const removal = sound => row(sound.has_sound && press("Удалить звук", () => sure(panel, "Удалить звук? Слова останутся.",
    "Удалить", async () => (await call("ai_sound_remove", { id, what: "sound" }), draw()))),
    press("Удалить запись", () => sure(panel, "Удалить запись вместе со словами и итогами?",
      "Удалить", async () => (await call("ai_sound_remove", { id, what: "all" }), panel.show("meetings", {}, { isRoot: true })))));
  await draw();
  const off = panel.onSound(message => message.sound === id && guard(draw)());
  return { title: "Запись", node: [box], shown: () => wantedLine, leave() {
    isGone = true;
    player?.pause();
    off();
  } };
}

export function summaryText({ title, summary, names }) {
  const list = (name, entries, look = entry => entry.text) => (entries?.length
    ? `\n## ${name}\n${entries.map(entry => `- ${look(entry)}${entry.at ? ` (${entry.at})` : ""}`).join("\n")}\n` : "");
  return summary ? `# ${title}\n${list("Главное", summary.points)}${list("Решили", summary.decisions)}${list("Дела",
    summary.tasks, entry => `[ ] ${entry.text}${entry.who ? `, ${names[entry.who] || entry.who}` : ""}${entry.due ? `, до ${entry.due}`
      : ""}`)}` : `# ${title}\n`;
}
