// A told walk over the board: the voice (and the face, or another window) is recorded together with where the teller looks and points.
import { addSample, TRACK } from "./shared/track.mjs";
import { agreesTo, uploadBlob } from "./api.mjs";
import { element, iconButton, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { playStory } from "./story_player.mjs";
import { startRecording } from "./story_recorder.mjs";
import { clock } from "./voice_note.mjs";

const NEARLY_OVER = 30;
const SAMPLES = 1000 / TRACK.sampleMs;

export class Talktrack {
  constructor(screen) {
    this.screen = screen;
    this.stop = null;
  }

  close() {
    this.stop?.();
  }

  // A bar with its own end: whatever was going on before is finished first.
  open(className, nodes) {
    this.close();
    const bar = element("div", { class: `trackbar ${className}`, role: "group", "aria-label": "Рассказ голосом" }, nodes);
    this.screen.page.append(bar);
    return bar;
  }

  sampleNow(seconds) {
    const { view, store } = this.screen;
    const { x, y, zoom } = view.camera;
    const [pointerX, pointerY] = store.cursor || [x + view.width / 2 / zoom, y + view.height / 2 / zoom];
    return { seconds, x: x + view.width / 2 / zoom, y: y + view.height / 2 / zoom, width: view.width / zoom, pointerX, pointerY };
  }

  // ---------------------------------------------------------------- recording

  // kind: "voice", "camera" (the face of the teller beside the board), "screen" (another tab, a window, the whole screen).
  async record({ kind = "voice" } = {}) {
    if (!await agreesTo("recording")) {
      return;
    }
    const recording = await startRecording(kind, { onEnd: () => finish(true) });
    if (!recording) {
      return;
    }
    const track = [];
    const time = element("span", { class: "grow", role: "timer" }, `0:00 из ${clock(TRACK.mostSeconds)}`);
    const cancel = () => finish(false);
    const finish = async isKept => {
      if (this.stop !== cancel) {
        return;
      }
      this.stop = null;
      clearInterval(timer);
      const seconds = Math.max(1, Math.round(recording.passed()));
      bar.remove();
      face?.remove();
      if (isKept) {
        this.save(await recording.finish(), { seconds, track, kind });
      } else {
        recording.cancel();
      }
    };
    const pause = iconButton("pause", "Пауза", () => {
      recording[recording.isPaused ? "resume" : "pause"]();
      const label = recording.isPaused ? "Дальше" : "Пауза";
      pause.replaceChildren(icon(recording.isPaused ? "mic" : "pause"));
      pause.title = label;
      pause.setAttribute("aria-label", label);
      bar.classList.toggle("is-paused", recording.isPaused);
    }, { "data-action": "track-pause" });
    const bar = this.open("is-recording", [element("i", { class: "recorddot" }), time, pause,
      element("button", { type: "button", class: "primary", "data-action": "track-done", onclick: () => finish(true) }, "Готово"),
      iconButton("close", "Не сохранять", cancel, { "data-action": "track-cancel" })]);
    const face = kind === "camera" ? element("div", { class: "storyframe is-camera" }, element("video", { class: "storyvideo", muted: true,
      autoplay: true, playsinline: true })) : null;
    if (face) {
      const video = face.firstChild;
      video.srcObject = recording.stream;
      video.muted = true;
      this.screen.page.append(face);
      video.play().catch(() => {});
    }
    this.stop = cancel;
    // What is told about another window has no path over this board.
    const sample = seconds => kind !== "screen" && addSample(track, this.sampleNow(seconds));
    sample(0);
    let count = 0;
    const timer = setInterval(() => {
      const seconds = recording.passed();
      recording.isPaused || sample(seconds);
      count += 1;
      if (count % SAMPLES === 0) {
        time.textContent = `${clock(seconds)} из ${clock(TRACK.mostSeconds)}`;
        bar.classList.toggle("is-ending", TRACK.mostSeconds - seconds < NEARLY_OVER);
      }
      if (seconds >= TRACK.mostSeconds) {
        finish(true);
      }
    }, TRACK.sampleMs);
  }

  async save(blob, { seconds, track, kind = "voice" }) {
    const { screen } = this;
    const name = `Рассказ ${new Date().toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}`;
    try {
      screen.say("Сохраняю рассказ", true);
      const uploaded = await uploadBlob(screen.boardId, blob, name,
        share => screen.say(`Сохраняю рассказ, ${Math.round(share * 100)} %`, true));
      screen.tools.create("media", screen.tools.freePoint("media"), { ...uploaded, text: name, mime: blob.type, seconds,
        ...(track.length ? { track } : {}), ...(kind === "voice" ? {} : { story: kind }) }, { isTyped: false });
    } catch (error) {
      toast(`Рассказ не сохранён: ${error.message}`, { isBad: true, action: "Повторить",
        onAction: () => this.save(blob, { seconds, track, kind }) });
    }
    screen.hint.hidden = true;
  }

  // ---------------------------------------------------------------- playing (story_player.mjs)

  play(object) {
    return playStory(this, object);
  }
}
