// A told walk over the board: the voice is recorded together with where the teller looks and points, and is played over the live board.
import { addSample, placeAt, TRACK } from "./shared/track.mjs";
import { shortText } from "./shared/objects.mjs";
import { readPicture, uploadBlob } from "./api.mjs";
import { element, iconButton, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

const KINDS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const BITS = 32000;
const NEARLY_OVER = 30;
const SAMPLES = 1000 / TRACK.sampleMs;
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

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

  async record() {
    const type = KINDS.find(kind => window.MediaRecorder?.isTypeSupported(kind));
    if (!type || !navigator.mediaDevices) {
      toast("Этот браузер не умеет записывать звук", { isBad: true });
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
      toast("Нет доступа к микрофону. Разрешите его в настройках браузера для этой страницы", { isBad: true });
      return;
    }
    const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: BITS });
    const chunks = [];
    const track = [];
    const startedAt = performance.now();
    const passed = () => Math.min(TRACK.mostSeconds, (performance.now() - startedAt) / 1000);
    const time = element("span", { class: "grow", role: "timer" }, `0:00 из ${clock(TRACK.mostSeconds)}`);
    const finish = isKept => {
      if (this.stop !== cancel) {
        return;
      }
      this.stop = null;
      clearInterval(timer);
      const seconds = Math.max(1, Math.round(passed()));
      recorder.onstop = () => {
        stream.getTracks().forEach(sound => sound.stop());
        if (isKept) {
          this.save(new Blob(chunks, { type: type.split(";")[0] }), { seconds, track });
        }
      };
      recorder.stop();
      bar.remove();
    };
    const cancel = () => finish(false);
    const bar = this.open("is-recording", [element("i", { class: "recorddot" }), time,
      element("button", { type: "button", class: "primary", "data-action": "track-done", onclick: () => finish(true) }, "Готово"),
      iconButton("close", "Не сохранять", cancel, { "data-action": "track-cancel" })]);
    this.stop = cancel;
    recorder.ondataavailable = event => event.data.size && chunks.push(event.data);
    recorder.start(1000);
    addSample(track, this.sampleNow(0));
    let count = 0;
    const timer = setInterval(() => {
      const seconds = passed();
      addSample(track, this.sampleNow(seconds));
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

  async save(blob, { seconds, track }) {
    const { screen } = this;
    const name = `Рассказ ${new Date().toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}`;
    try {
      screen.say("Сохраняю рассказ", true);
      const uploaded = await uploadBlob(screen.boardId, blob, name,
        share => screen.say(`Сохраняю рассказ, ${Math.round(share * 100)} %`, true));
      screen.tools.create("media", screen.tools.freePoint("media"), { ...uploaded, text: name, mime: blob.type, seconds, track },
        { isTyped: false });
    } catch (error) {
      toast(`Рассказ не сохранён: ${error.message}`, { isBad: true, action: "Повторить",
        onAction: () => this.save(blob, { seconds, track }) });
    }
    screen.hint.hidden = true;
  }

  // ---------------------------------------------------------------- playing

  async play(object) {
    let blob;
    try {
      blob = await readPicture(object.file);
    } catch (error) {
      toast(`Не открылось: ${error.message}`, { isBad: true });
      return;
    }
    const { view, page, tools } = this.screen;
    tools.select([]);
    const address = URL.createObjectURL(blob);
    const sound = new Audio(address);
    const playing = new AbortController();
    const { signal } = playing;
    const pointer = element("div", { class: "trackpointer", "aria-hidden": "true" }, element("span", {}, object.authorName || ""));
    const time = element("span", {}, clock(0));
    const range = element("input", { type: "range", min: 0, max: object.seconds || 1, step: 0.1, value: 0,
      "aria-label": "Место рассказа" });
    const turn = iconButton("pause", "Пауза", () => (sound.paused ? sound.play() : sound.pause()), { "data-action": "track-turn" });
    const follow = element("button", { type: "button", class: "ghost", "data-action": "track-follow", hidden: true, onclick: () => {
      follow.hidden = true;
    } }, "Следить");
    const end = () => {
      this.stop = null;
      playing.abort();
      sound.pause();
      URL.revokeObjectURL(address);
      bar.remove();
      pointer.remove();
    };
    const bar = this.open("is-playing", [turn, element("b", { class: "grow" }, shortText(object, 40)), range, time, follow,
      iconButton("close", "Закрыть рассказ", end, { "data-action": "track-close" })]);
    this.stop = end;
    page.append(pointer);
    const face = (name, label) => {
      turn.replaceChildren(icon(name));
      turn.title = label;
      turn.setAttribute("aria-label", label);
    };
    sound.addEventListener("play", () => face("pause", "Пауза"), { signal });
    sound.addEventListener("pause", () => face("play", "Дальше"), { signal });
    range.addEventListener("input", () => {
      sound.currentTime = Number(range.value);
    }, { signal });
    // Whoever takes the board in hand looks around freely; the button leads back to the teller.
    ["pointerdown", "wheel"].forEach(name => view.canvas.addEventListener(name, () => {
      follow.hidden = false;
    }, { signal, passive: true }));
    const show = () => {
      if (signal.aborted) {
        return;
      }
      const place = placeAt(object.track || [], sound.currentTime);
      if (place) {
        if (follow.hidden) {
          const zoom = view.width / place.width;
          const camera = { zoom, x: place.x - view.width / 2 / zoom, y: place.y - view.height / 2 / zoom };
          if (["zoom", "x", "y"].some(side => Math.abs(camera[side] - view.camera[side]) > 0.001)) {
            view.moveCamera(camera);
          }
        }
        const [left, top] = view.toScreen(place.pointerX, place.pointerY);
        pointer.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      }
      if (document.activeElement !== range || sound.paused) {
        range.value = sound.currentTime;
      }
      time.textContent = `${clock(sound.currentTime)} / ${clock(object.seconds || 0)}`;
      requestAnimationFrame(show);
    };
    show();
    // The sound may refuse to begin by itself: then the button stands ready.
    sound.play().catch(() => face("play", "Слушать"));
  }
}
