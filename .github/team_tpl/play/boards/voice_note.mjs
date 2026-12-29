// A voice in a comment: recorded in place, listened to, then sent. Up to three minutes, so it fits in one small file.
import { agreesTo, blobToAddress, call } from "./api.mjs";
import { TALK } from "./shared/kinds_talk.mjs";
import { element, iconButton, toast } from "./dom.mjs";

const KINDS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const BITS = 24000;
export const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export async function putFile(board, blob, name) {
  const address = await blobToAddress(blob);
  const { id } = await call("talk_file", { board, name: name.slice(0, 200), type: blob.type.split(";")[0],
    data: address.slice(address.indexOf(",") + 1) });
  return id;
}

export async function openMicrophone(wanted = { audio: { echoCancellation: true, noiseSuppression: true } }) {
  const type = KINDS.find(kind => window.MediaRecorder?.isTypeSupported(kind));
  if (!type || !navigator.mediaDevices) {
    toast("Этот браузер не умеет записывать звук", { isBad: true });
    return null;
  }
  try {
    return { type, stream: await navigator.mediaDevices.getUserMedia(wanted) };
  } catch {
    toast("Нет доступа к микрофону или камере. Разрешите его в настройках браузера для этой страницы", { isBad: true });
    return null;
  }
}

// onReady({ blob, seconds }) or onReady(null) when the voice was thrown away. box = a node the recorder draws itself into.
export async function recordVoice(box, onReady) {
  if (!await agreesTo("recording")) {
    return;
  }
  const opened = await openMicrophone();
  if (!opened) {
    return;
  }
  const { type, stream } = opened;
  const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: BITS });
  const chunks = [];
  const startedAt = performance.now();
  const passed = () => Math.min(TALK.voiceSeconds, (performance.now() - startedAt) / 1000);
  const time = element("span", { class: "grow", role: "timer" }, `0:00 из ${clock(TALK.voiceSeconds)}`);
  let isOver = false;
  const finish = isKept => {
    if (isOver) {
      return;
    }
    isOver = true;
    clearInterval(timer);
    const seconds = Math.max(1, Math.round(passed()));
    recorder.onstop = () => {
      stream.getTracks().forEach(track => track.stop());
      box.replaceChildren();
      isKept ? showReady(box, { blob: new Blob(chunks, { type: type.split(";")[0] }), seconds }, onReady) : onReady(null);
    };
    recorder.stop();
  };
  recorder.ondataavailable = event => event.data.size && chunks.push(event.data);
  recorder.start(1000);
  box.replaceChildren(element("div", { class: "voicebar" }, element("i", { class: "recorddot" }), time,
    element("button", { type: "button", class: "ghost small", "data-action": "voice-done", onclick: () => finish(true) }, "Готово"),
    iconButton("close", "Не сохранять", () => finish(false), { "data-action": "voice-cancel" })));
  const timer = setInterval(() => {
    if (!box.isConnected) {
      finish(false);
      return;
    }
    time.textContent = `${clock(passed())} из ${clock(TALK.voiceSeconds)}`;
    passed() >= TALK.voiceSeconds && finish(true);
  }, 250);
}

function showReady(box, voice, onReady) {
  const address = URL.createObjectURL(voice.blob);
  box.replaceChildren(element("div", { class: "voicebar" }, element("audio", { controls: true, src: address, class: "grow" }),
    element("span", { class: "muted" }, clock(voice.seconds)), iconButton("trash", "Убрать голос", () => {
    URL.revokeObjectURL(address);
    box.replaceChildren();
    onReady(null);
  }, { "data-action": "voice-remove" })));
  onReady(voice);
}
