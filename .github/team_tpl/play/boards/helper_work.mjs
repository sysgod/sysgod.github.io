// What everything of the assistant on a board is made of: a question of some kind, its answer tried by the service and put on the board as
// one step of the person, a change of what is there shown first and kept only after a press, a sound turned into words, a picture ready to
// be sent. The panel at the side is helper_panel.mjs; the server part is Tools/Boards/core/block_ai.mjs.
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { linesToWords, withAnswers } from "./shared/helper_words.mjs";
import { isPlaceless } from "./shared/objects.mjs";
import { addressOf, call, isGuest, readPicture, readToken } from "./api.mjs";
import { createHelper } from "./assistant.mjs";
import { element, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { openRoom } from "./live.mjs";

const SETTLE_MS = 6000;
const MOST_CHANGES = 380;
const SIDE = 1400;
const SOUND_PART = 1000000;
const LOOK_MS = 1500;
const LOOKS = 1200;
const OWN = "boards.helper";
const ONLY_PLACE = ["x", "y", "z", "width", "height", "frame", "points", "bends"];

export const mayAsk = store => !isGuest() && ["member", "owner"].includes(store?.me?.role) && store.me.kind !== "guest";
export const mayMake = screen => mayAsk(screen.store) && screen.store.canEdit;
export const oops = error => toast(error.message, { isBad: true });

// What a person chose for themselves on this computer: { isInstant, model, hidesChains }.
export const ownChoice = () => JSON.parse(localStorage.getItem(OWN) || "{}") || {};
export const setOwnChoice = changes => localStorage.setItem(OWN, JSON.stringify({ ...ownChoice(), ...changes }));

// ---------------------------------------------------------------- a question

let helper = null;
const helperOf = person => (helper ||= createHelper({ call, openRoom, api: addressOf("api"), token: readToken, person }));

// Asked anywhere: on a board (screen), in the list, in a space. -> { answer, sources }
export function ask(kind, input, { person, pictures = [], onWait, signal } = {}) {
  const { model = "" } = ownChoice();
  return helperOf(person).ask(kind, { ...(model ? { model } : {}), ...input }, { pictures, onWait, signal });
}

export async function settled({ store }) {
  store.dropPreview();
  store.hurry();
  for (const end = Date.now() + SETTLE_MS; store.unsentCount && Date.now() < end;) {
    await new Promise(done => setTimeout(done, 60));
  }
}

// The strip that says what goes on. Every question has one: the person sees it, may stop it, and others see the cursor of the helper.
export async function working(screen, words, run, { at = null } = {}) {
  const stop = new AbortController();
  const time = element("span", { class: "muted" });
  const strip = element("div", { class: "helperstrip", role: "status", "data-part": "helper-work" },
    element("i", { class: "helperdots", "aria-hidden": "true" }),
    element("span", {}, words), time, element("button", { type: "button", class: "ghost small", "data-action": "helper-stop",
      onclick: () => stop.abort() }, "Не ждать"));
  holderOf(screen).append(strip);
  screen?.helperCursor?.work(words, at);
  try {
    return await run({ signal: stop.signal, onWait: seconds => {
      time.textContent = seconds > 3 ? `${seconds} с` : "";
    } });
  } finally {
    strip.remove();
    screen?.helperCursor?.rest();
  }
}
const holderOf = screen => screen?.page || document.body;

// One question about an open board with its strip. at: the place on the board the helper works at.
export async function askBoard(screen, kind, input, { words = "Мурка думает", pictures = [], at = null } = {}) {
  await settled(screen);
  return working(screen, words, options => ask(kind, { board: screen.boardId, ...input },
    { person: screen.store.me.person, pictures, ...options }), { at });
}

// ---------------------------------------------------------------- the answer becomes things of the board

const isMade = ({ set }) => !!set.type;
const isWritten = ({ set }) => Object.keys(set).some(field => !ONLY_PLACE.includes(field));
const signed = changes => changes.map(change => (isMade(change) || (isWritten(change) && !change.set.deleted)
  ? { id: change.id, set: { ...change.set, helpedAt: Date.now() } } : change));

// Everything as one step back, however much of it there is. -> the step
export function putChanges({ store }, changes) {
  const before = store.undoSteps.length;
  const all = signed(changes);
  for (let start = 0; start < all.length; start += MOST_CHANGES) {
    store.edit(all.slice(start, start + MOST_CHANGES), { isStep: true });
  }
  if (store.undoSteps.length > before + 1) {
    store.joinSteps(before);
  }
  return store.undoSteps.length > before ? store.undoSteps.at(-1) : null;
}

// Numbers of the things an operation says it has made.
const idsIn = value => (Array.isArray(value) ? value.flatMap(idsIn) : value && typeof value === "object"
  ? Object.entries(value).flatMap(([name, entry]) =>
  (name === "id" && /^o_[0-9a-f]{12}$/.test(entry) ? [entry] : typeof entry === "object" ? idsIn(entry) : [])) : []);

// steps: [{ operation, arguments }]. Tried by the service, put by the page. What cannot be tried is done by the service at once; then its
// way back is the bin of the board. -> { ids, undo, answers }
export async function runSteps(screen, steps, { beside = "", isPacked = false } = {}) {
  await settled(screen);
  const { store, boardId } = screen;
  try {
    const { changes, answers } = await call("trial_run",
      { board: boardId, steps, ...(beside ? { beside } : {}), ...(isPacked ? { packed: true } : {}) });
    const step = putChanges(screen, changes);
    return { ids: changes.filter(isMade).map(change => change.id), answers, step, undo: () => step && store.undoOnly(step) };
  } catch (error) {
    if (!error.details?.direct) {
      throw error;
    }
  }
  const answers = [];
  for (const { operation, arguments: given } of steps) {
    answers.push(await call(operation, { ...withAnswers(given, answers), board: boardId }));
  }
  const ids = [...new Set(idsIn(answers))];
  store.hurry();
  await until(() => ids.every(id => store.objects.has(id)));
  return { ids, answers, step: null, undo: () => call("items_remove",
    { board: boardId, items: ids }).then(() => store.hurry()).catch(oops) };
}

export async function until(test, most = SETTLE_MS) {
  for (const end = Date.now() + most; Date.now() < end;) {
    if (test()) {
      return true;
    }
    await new Promise(done => setTimeout(done, 60));
  }
  return false;
}

export function showMade(screen, ids) {
  const { store, view, tools } = screen;
  const made = ids.map(id => store.objects.get(id)).filter(object => object && object.type !== "connector" && !isPlaceless(object));
  const tops = made.filter(object => !ids.includes(object.frame));
  const area = uniteBounds(tops.map(boundsOf));
  if (area) {
    tools.setTool("select");
    tools.select(tops.slice(0, 200).map(object => object.id), { isAlone: true });
    view.flyTo(view.cameraFor(area, { margin: view.width < 700 ? 24 : 110, bottom: view.width < 700 ? 160 : 200, largest: 1 }));
  }
}

// Puts, shows and offers the way back in one press.
export async function putSteps(screen, steps, { beside = "", isPacked = false, words = "Готово" } = {}) {
  const made = await runSteps(screen, steps, { beside, isPacked });
  showMade(screen, made.ids);
  toast(words, { action: "Отменить", onAction: made.undo });
  return made;
}

// ---------------------------------------------------------------- a change of what is there: seen first, kept after a press

// again(): asks once more. Nobody else sees the change until «Оставить».
export async function offerSteps(screen, steps, { words = "Так лучше?", again = null } = {}) {
  await settled(screen);
  const { store } = screen;
  const { changes, answers } = await call("trial_run", { board: screen.boardId, steps });
  const missed = answers.reduce((sum, answer) => sum + (answer.missed?.length || 0), 0);
  missed && toast(`Не вышло поменять мест: ${missed}`, { isBad: true });
  if (!changes.length) {
    toast("Менять нечего: всё уже так");
    return false;
  }
  if (ownChoice().isInstant) {
    const step = putChanges(screen, changes);
    toast("Поменяно", { action: "Вернуть", onAction: () => step && store.undoOnly(step) });
    return true;
  }
  const before = new Map(changes.map(({ id, set }) => [id,
    Object.fromEntries(Object.keys(set).map(field => [field, store.objects.get(id)?.[field] ?? null]))]));
  screen.helperOffer?.();
  store.isQuietDraft = true;
  store.preview(changes);
  const close = isKept => {
    store.isQuietDraft = false;
    store.dropPreview();
    bar.remove();
    document.removeEventListener("keydown", onKey, true);
    screen.helperOffer = null;
    if (isKept) {
      // What somebody has changed while the person was looking stays theirs.
      const mine = changes.filter(({ id, set }) => Object.keys(set).every(field =>
        JSON.stringify(store.objects.get(id)?.[field] ?? null) === JSON.stringify(before.get(id)[field])));
      const step = putChanges(screen, mine);
      toast(mine.length < changes.length
        ? `Оставлено. Не тронуто, потому что поменяли другие: ${changes.length - mine.length}` : "Оставлено",
        { action: "Вернуть", onAction: () => step && store.undoOnly(step) });
    }
  };
  const onKey = event => {
    if (event.key === "Escape" && !document.querySelector(".menu, .layer")) {
      event.preventDefault();
      event.stopPropagation();
      close(false);
    }
  };
  const button = (label, name, run, look = "ghost") => element("button", { type: "button", class: look, "data-action": name, onclick: run },
    label);
  const bar = element("div", { class: "helperoffer", role: "group", "aria-label": "Предложение Мурки", "data-part": "helper-offer" },
    element("b", {}, icon("helper", 18), words), element("span", { class: "muted" }, "пока видите только вы"),
    button("Оставить", "offer-keep", () => close(true), "primary"),
    again && button("Ещё раз", "offer-again", () => {
      close(false);
      again();
    }), button("Вернуть как было", "offer-drop", () => close(false)));
  screen.helperOffer = () => close(false);
  document.addEventListener("keydown", onKey, true);
  screen.page.append(bar);
  bar.querySelector("button").focus({ preventScroll: true });
  return true;
}

// ---------------------------------------------------------------- pictures and sounds

function drawn(bitmap) {
  const scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#ffffff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// A picture as the assistant takes it: { type, data } up to one megabyte.
export async function sendable(blob) {
  const canvas = drawn(await createImageBitmap(blob));
  for (const quality of [0.86, 0.6, 0.4]) {
    const [, data] = canvas.toDataURL("image/jpeg", quality).split(",");
    if (data.length <= 1300000) {
      return { type: "image/jpeg", data };
    }
  }
  throw new Error("Картинка слишком подробная для Мурки");
}
export const pictureOf = async object => sendable(await readPicture(object.file));

export async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let letters = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    letters += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(letters);
}

// A recording that lies in a sound of the assistant already: its words, and nothing of it is kept there.
export async function wordsOfRecording(id, { signal } = {}) {
  try {
    for (let count = 0; count < LOOKS && !signal?.aborted; count++) {
      const { sound } = await call("ai_sound", { id });
      if (sound.state === "done") {
        return sound.lines || [];
      }
      if (sound.state === "failed") {
        throw new Error(sound.problem || "Не вышло разобрать слова");
      }
      await new Promise(done => setTimeout(done, LOOK_MS));
    }
    throw new Error("Слов не дождались: компьютер студии занят или выключен");
  } finally {
    await call("ai_sound_remove", { id, what: "all" }).catch(() => {});
  }
}

// A file with a sound (a voice, a story, a video) -> its words with their seconds, as they lie on the thing.
export async function soundWords(blob, { signal, onWait = () => {} } = {}) {
  const { id } = await call("ai_sound_start", { kind: "voice" });
  const type = blob.type.split(";")[0] || "audio/webm";
  const began = Date.now();
  const clock = setInterval(() => onWait(Math.round((Date.now() - began) / 1000)), 1000);
  try {
    for (let start = 0, part = 0; start < blob.size; start += SOUND_PART, part++) {
      await call("ai_sound_part", { id, track: "own", part, data: await toBase64(blob.slice(start, start + SOUND_PART)), type, offset: 0,
        seconds: 1 });
    }
    await call("ai_sound_stop", { id });
    const words = linesToWords(await wordsOfRecording(id, { signal }));
    return words || Promise.reject(new Error("Слов в этой записи не слышно"));
  } finally {
    clearInterval(clock);
  }
}
