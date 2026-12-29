// Recording of a story: the voice alone, with the camera, or a tab, a window or the whole screen with the voice.
import { TRACK } from "./shared/track.mjs";
import { toast } from "./dom.mjs";

const SOUND_KINDS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const VIDEO_KINDS = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
const SOUND_BITS = 32000;
// Five minutes have to fit into one file of the board (12 MB).
const VIDEO_BITS = { camera: 200000, screen: 270000 };
const VOICE = { echoCancellation: true, noiseSuppression: true };
const PICTURE = { camera: { width: { ideal: 480 }, height: { ideal: 480 }, frameRate: { ideal: 15 }, facingMode: "user" },
  screen: { width: { max: 1600 }, height: { max: 1000 }, frameRate: { max: 10 } } };
const REFUSED = { voice: "Нет доступа к микрофону. Разрешите его в настройках браузера для этой страницы",
  camera: "Нет доступа к камере или микрофону. Разрешите их в настройках браузера для этой страницы",
  screen: "Запись экрана не начата: вкладку или окно не выбрали" };

// The screen comes without a voice, so the microphone is mixed into its sound; without a microphone the screen is recorded silent.
async function screenStream() {
  const shown = await navigator.mediaDevices.getDisplayMedia({ video: PICTURE.screen, audio: true });
  const voice = await navigator.mediaDevices.getUserMedia({ audio: VOICE }).catch(() => null);
  const sounds = [shown, voice].filter(stream => stream?.getAudioTracks().length);
  if (!sounds.length) {
    toast("Микрофона нет: запись будет без голоса");
    return { stream: shown, sources: [shown] };
  }
  const context = new AudioContext();
  const mixed = context.createMediaStreamDestination();
  sounds.forEach(stream => context.createMediaStreamSource(stream).connect(mixed));
  return { stream: new MediaStream([...shown.getVideoTracks(), ...mixed.stream.getAudioTracks()]), sources: [shown, voice].filter(Boolean),
    context };
}

const opened = {
  voice: async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: VOICE });
    return { stream, sources: [stream] };
  },
  camera: async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: VOICE, video: PICTURE.camera });
    return { stream, sources: [stream] };
  },
  screen: screenStream,
};

// -> { stream, type, passed(), pause(), resume(), isPaused, finish() -> blob, cancel() } or null when it was refused. onEnd: the tab that
// was
// recorded has been closed or "stop sharing" was pressed.
export async function startRecording(kind, { onEnd = () => {} } = {}) {
  const type = (kind === "voice" ? SOUND_KINDS : VIDEO_KINDS).find(entry => window.MediaRecorder?.isTypeSupported(entry));
  const isAble = navigator.mediaDevices && (kind !== "screen" || navigator.mediaDevices.getDisplayMedia);
  if (!type || !isAble) {
    toast(kind === "screen" ? "Этот браузер не умеет записывать экран: на телефоне выберите камеру"
      : "Этот браузер не умеет записывать звук",
      { isBad: true });
    return null;
  }
  let source;
  try {
    source = await opened[kind]();
  } catch (error) {
    toast(REFUSED[kind], { isBad: true });
    return null;
  }
  const { stream, sources, context } = source;
  const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: SOUND_BITS,
    ...(kind === "voice" ? {} : { videoBitsPerSecond: VIDEO_BITS[kind] }) });
  const chunks = [];
  let before = 0;
  let since = performance.now();
  const free = () => {
    sources.forEach(entry => entry.getTracks().forEach(track => track.stop()));
    context?.close();
  };
  recorder.ondataavailable = event => event.data.size && chunks.push(event.data);
  recorder.start(1000);
  stream.getVideoTracks()[0]?.addEventListener("ended", onEnd);
  const recording = {
    stream, kind, isPaused: false,
    passed: () => Math.min(TRACK.mostSeconds, before + (recording.isPaused ? 0 : (performance.now() - since) / 1000)),
    pause() {
      if (!recording.isPaused) {
        before = recording.passed();
        recording.isPaused = true;
        recorder.pause();
      }
    },
    resume() {
      if (recording.isPaused) {
        since = performance.now();
        recording.isPaused = false;
        recorder.resume();
      }
    },
    finish: () => new Promise(resolve => {
      recorder.onstop = () => {
        free();
        resolve(new Blob(chunks, { type: type.split(";")[0] }));
      };
      recorder.stop();
    }),
    cancel() {
      recorder.ondataavailable = null;
      recorder.stop();
      free();
    },
  };
  return recording;
}
