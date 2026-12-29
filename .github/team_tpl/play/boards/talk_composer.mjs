// Where a comment is written: words with «@» and «:», pictures, a voice. What is not sent waits in this browser.
import { stillNamed } from "./shared/talk_words.mjs";
import { TALK } from "./shared/kinds_talk.mjs";
import { blobToAddress, isGuest, readPicture } from "./api.mjs";
import { element, iconButton, pickFiles, toast } from "./dom.mjs";
import { callablePeople, noteCalled } from "./callable_people.mjs";
import { addHints } from "./typing_hints.mjs";
import { putFile, recordVoice } from "./voice_note.mjs";

const SIDE = 1400;
const QUALITIES = [0.82, 0.65, 0.45, 0.3];

// A picture is made to fit into one small file; a moving one goes as it is when it is small enough.
async function smallPicture(file) {
  if (file.type === "image/gif" && file.size <= TALK.pictureBytes) {
    return file;
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`«${file.name || "файл"}» не похож на картинку`);
  });
  for (const quality of QUALITIES) {
    const scale = Math.min(1, SIDE * (quality < 0.5 ? 0.7 : 1) / Math.max(bitmap.width, bitmap.height));
    const canvas = element("canvas", { width: Math.max(1, Math.round(bitmap.width * scale)),
      height: Math.max(1, Math.round(bitmap.height * scale)) });
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", quality));
    if (blob.size <= TALK.pictureBytes) {
      return blob;
    }
  }
  throw new Error("Картинка слишком большая");
}

// place: where the draft is kept ("new" or the number of the thread). send({ text, mentions, pictures, voice, voiceSeconds }).
// given: what stands in the field at the start (a comment that is being changed); then nothing is kept as a draft.
export function composer(talk, { place = "", action, send, isFocused = false, given = null, spot = null, onCancel = null }) {
  const { screen } = talk;
  const draft = given || (place && talk.draftOf(place)) || {};
  let people = talk.named(draft.mentions);
  let pictures = [...(draft.pictures || [])];
  let voice = given?.voice ? { file: given.voice, seconds: given.voiceSeconds } : null;
  const area = element("textarea", { rows: 3, maxlength: 5000, placeholder: "Текст, @ позвать человека",
    "aria-label": "Текст комментария" });
  area.value = draft.text || "";
  const strip = element("div", { class: "talkpictures", hidden: true });
  const sound = element("div", { class: "talksound" });
  const keep = () => {
    if (!given && place) {
      const hasAny = area.value.trim() || pictures.length;
      talk.keepDraft(place, hasAny ? { text: area.value, mentions: people.map(person => person.id), pictures, ...(spot ? { spot } : {}) }
        : null);
    }
  };
  const showPictures = () => {
    strip.hidden = !pictures.length;
    strip.replaceChildren(...pictures.map(file => element("span", { class: "talkpicture" }, pictureNode(file),
      iconButton("close", "Убрать картинку", () => {
        pictures = pictures.filter(other => other !== file);
        showPictures();
        keep();
      }, { class: "tool small", "data-action": "drop-picture" }))));
  };
  const addPictures = async files => {
    const chosen = [...files].filter(file => file.type.startsWith("image/"));
    for (const file of chosen) {
      if (pictures.length >= TALK.pictures) {
        toast(`Картинок в комментарии не больше ${TALK.pictures}`);
        return;
      }
      try {
        button.disabled = true;
        pictures.push(await putFile(screen.boardId, await smallPicture(file), file.name || "картинка"));
      } catch (error) {
        toast(error.message, { isBad: true });
      }
      button.disabled = false;
      showPictures();
      keep();
    }
  };
  const hints = isGuest() ? null : addHints(area, { people: () => callablePeople(screen), onPerson: person => {
    noteCalled(person);
    people = [...people.filter(other => other.id !== person.id), person];
    talk.names.set(person.id, person.name);
  } });
  area.addEventListener("input", keep);
  area.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      form.requestSubmit();
    } else if (event.key === "Escape" && onCancel) {
      onCancel();
    }
  });
  area.addEventListener("paste", event => {
    const files = [...event.clipboardData?.files || []];
    if (files.length && !isGuest()) {
      event.preventDefault();
      addPictures(files);
    }
    event.stopPropagation();
  });
  const button = element("button", { type: "submit", class: "primary" }, action);
  const submit = async event => {
    event.preventDefault();
    const text = area.value.trim();
    if (!text && !pictures.length && !voice) {
      return;
    }
    button.disabled = true;
    try {
      if (voice?.blob) {
        voice = { file: await putFile(screen.boardId, voice.blob, "голос"), seconds: voice.seconds };
      }
    } catch (error) {
      toast(`Голос не отправлен: ${error.message}`, { isBad: true });
      button.disabled = false;
      return;
    }
    area.blur();
    if (!given && place) {
      talk.keepDraft(place, null);
    }
    const mentions = stillNamed(text, people);
    send({ text, ...(mentions.length ? { mentions } : {}), ...(pictures.length ? { pictures } : {}),
      ...(voice ? { voice: voice.file, voiceSeconds: voice.seconds } : {}) });
  };
  const form = element("form", { class: "composer", onsubmit: submit, ondragover: event => {
    event.preventDefault();
    event.stopPropagation();
  }, ondrop: event => {
    event.preventDefault();
    event.stopPropagation();
    isGuest() || addPictures(event.dataTransfer?.files || []);
  } }, area, strip, sound, element("div", { class: "composerbar" },
    isGuest() ? null : iconButton("picture", "Картинка", async () => addPictures(await pickFiles("image/*", true)),
      { "data-action": "add-picture" }),
    isGuest() || given ? null : iconButton("mic", "Голосом, до трёх минут", () => recordVoice(sound, ready => {
      voice = ready;
    }), { "data-action": "add-voice" }),
    element("span", { class: "grow" }), onCancel ? element("button", { type: "button", class: "ghost", "data-action": "cancel-edit",
      onclick: onCancel }, "Отмена") : null, button));
  showPictures();
  if (isFocused) {
    setTimeout(() => {
      area.focus({ preventScroll: true });
      area.setSelectionRange(area.value.length, area.value.length);
    });
  }
  form.closeHints = () => hints?.close();
  return form;
}

const shown = new Map();
const SHOWN_AT_ONCE = 80;

// A small picture; pressed, it opens large. The file is asked for with the login of the person, so its address is never a plain link.
export function pictureNode(file, onOpen = null) {
  const image = element("img", { alt: "Картинка в комментарии", loading: "lazy" });
  const known = shown.get(file) || readPicture(file).then(blobToAddress);
  shown.set(file, known);
  if (shown.size > SHOWN_AT_ONCE) {
    shown.delete(shown.keys().next().value);
  }
  known.then(address => {
    image.src = address;
  }).catch(() => {
    shown.delete(file);
    image.alt = "Картинка не загрузилась";
  });
  return onOpen ? element("button", { type: "button", class: "talkpicturebutton", "aria-label": "Открыть крупно", "data-picture": file,
    onclick: onOpen }, image) : image;
}
