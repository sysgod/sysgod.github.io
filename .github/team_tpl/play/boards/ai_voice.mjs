// The microphone for the assistant: dictated words and the recording of a meeting, one's own voice only (SK-02, rule 8). The recorder makes
// whole parts of a few seconds
// that go away at once: a closed page loses seconds, not the meeting. Shared file: change it in Tools/ServiceKit/page, then page_files.mjs
// copy.
import { toBase64 } from "./ai_kit.mjs";

const PART_MS = 10000;
const TYPES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"];
const PROBLEMS = { NotAllowedError: "Браузер не дал микрофон. Разреши его рядом с адресом страницы", NotFoundError: "Микрофон не найден",
  NotReadableError: "Микрофон занят другой программой" };
export const voiceProblem = error => new Error(PROBLEMS[error?.name] || error?.message || "Микрофон не заработал");

// `source`: a stream that is already there (the microphone of a call, the sound of a tab) or nothing: then the microphone is asked for
// here.
export async function record({ call, id, track = "own", offset = 0, source = null, onLevel = () => {}, onProblem = () => {} }) {
  const stream = source || await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    .catch(error => Promise.reject(voiceProblem(error)));
  // A copy of the voice: a pause silences the recording only, never the call it comes from.
  const sound = new MediaStream(stream.getAudioTracks().map(voice => voice.clone()));
  const type = TYPES.find(entry => MediaRecorder.isTypeSupported(entry)) || "";
  const recorder = new MediaRecorder(sound, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32000 });
  const started = Date.now();
  let part = 0;
  let queue = Promise.resolve();
  let lost = null;
  recorder.ondataavailable = ({ data }) => {
    if (!data.size || lost) {
      return;
    }
    const number = part;
    part += 1;
    const seconds = (Date.now() - started) / 1000;
    queue = queue.then(async () => {
      const body = { id, track, part: number, data: await toBase64(data), type: recorder.mimeType || "audio/webm", offset, seconds };
      for (let i = 0; i < 4 && !lost; i++) {
        try {
          await call("ai_sound_part", body);
          return;
        } catch (error) {
          // «No» of the service is final: somebody did not agree or the recording is over. A lost net is tried again.
          if (error.status >= 400 && error.status < 500) {
            lost = error;
            stop();
            onProblem(error);
            return;
          }
          await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** i));
        }
      }
    });
  };
  const context = new AudioContext();
  const meter = context.createAnalyser();
  context.createMediaStreamSource(sound).connect(meter);
  const values = new Uint8Array(meter.fftSize);
  const timer = setInterval(() => {
    meter.getByteTimeDomainData(values);
    onLevel(Math.max(...values.map(value => Math.abs(value - 128))) / 128, (Date.now() - started) / 1000);
  }, 200);
  recorder.start(PART_MS);

  let ending = null;
  function stop() {
    ending ||= new Promise(resolve => {
      clearInterval(timer);
      context.close().catch(() => {});
      const over = () => {
        sound.getTracks().forEach(voice => voice.stop());
        source || stream.getTracks().forEach(voice => voice.stop());
        resolve(queue.then(() => ({ parts: part, problem: lost })));
      };
      if (recorder.state === "inactive") {
        over();
      } else {
        recorder.onstop = over;
        recorder.stop();
      }
    });
    return ending;
  }
  return { stop, started, mute: isMuted => sound.getAudioTracks().forEach(voice => (voice.enabled = !isMuted)) };
}
