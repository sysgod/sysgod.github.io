// A note of a meeting with its recording: "/встреча" (spec WK-05, block B1). The recorder stands in the page until the recording is done,
// then the sound takes its place as an ordinary file of the page.
import { button, icon, make, toast } from "./dom.js";
import { rowsOf } from "./rows.js";
import { problemText } from "./state.js";
import { uploadFile } from "./uploads.js";

const PIECE_MS = 1000;
// What the browser can write -> the ending of the file; the first one plays everywhere.
const KINDS = [["audio/mp4", "m4a"], ["audio/ogg;codecs=opus", "ogg"], ["audio/webm;codecs=opus", "weba"]];
const PROBLEMS = { NotAllowedError: "Браузер не дал микрофон. Разрешите его рядом с адресом страницы", NotFoundError: "Микрофон не найден",
  NotReadableError: "Микрофон занят другой программой" };
const clock = seconds => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
// One recording at a time; it lives through a new drawing of its block.
let live = null;

export function meetingRows(people, now = new Date()) {
  const day = now.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  return rowsOf(
    `## Встреча, ${day.replace(/\s*г\.$/, "")}\n\nУчастники: ${people.map(name => `@${name}`).join(", ") || "—"}\n\n\`\`\`meeting\n\`\`\`\n\n`
    + "### Заметки\n\n- \n\n### Решения\n\n- [ ] \n");
}

async function start(redraw) {
  const type = KINDS.find(([kind]) => globalThis.MediaRecorder?.isTypeSupported(kind));
  if (!type) {
    toast("Этот браузер не умеет записывать звук");
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const recorder = new MediaRecorder(stream, { mimeType: type[0] });
    const pieces = [];
    const own = { recorder, pieces, ending: type[1], type: type[0].split(";")[0], seconds: 0, redraw, path: "" };
    recorder.addEventListener("dataavailable", event => event.data.size && pieces.push(event.data));
    own.timer = setInterval(() => {
      own.seconds += recorder.state === "recording" ? 1 : 0;
      own.redraw();
    }, 1000);
    own.stop = () => new Promise(done => {
      clearInterval(own.timer);
      recorder.addEventListener("stop", () => {
        stream.getTracks().forEach(track => track.stop());
        removeEventListener("beforeunload", warn);
        done(new Blob(pieces, { type: own.type }));
      }, { once: true });
      recorder.stop();
    });
    const warn = event => event.preventDefault();
    addEventListener("beforeunload", warn);
    recorder.start(PIECE_MS);
    live = own;
    redraw();
  } catch (error) {
    toast(PROBLEMS[error.name] || error.message);
  }
}

export function drawMeeting(row, host) {
  const box = make("div", { class: "meeting-box", data: { role: "meeting" } });
  async function finish() {
    const own = live;
    box.replaceChildren(make("p", { class: "soft", text: "Сохраняю запись" }));
    const sound = await own.stop();
    live = null;
    const name = `Встреча_${new Date().toISOString().slice(0, 10)}.${own.ending}`;
    const save = async () => {
      try {
        const saved = await uploadFile(host.context.path, new File([sound], name, { type: own.type }), host.context.images);
        host.replaceRow(row, saved.block);
        toast("Запись лежит на странице");
      } catch (error) {
        // The sound is not lost with the connection: it can be tried again or kept on the computer.
        const link = make("a", { class: "quiet-link", download: name, href: URL.createObjectURL(sound), text: "Скачать запись" });
        box.replaceChildren(make("p", { text: `Запись не сохранилась: ${problemText(error)}` }), make("div", { class: "actions" }, link,
          button("Повторить", save, { class: "primary" })));
      }
    };
    await save();
  }
  function draw() {
    const isMine = live?.path === host.context.path;
    if (!isMine) {
      box.replaceChildren(icon("audio"), make("span", { text: "Запись встречи: звук останется на странице" }), host.canEdit()
        ? button("Записать", async () => {
          if (live) {
            toast("Запись уже идёт на другой странице");
            return;
          }
          await start(draw);
          if (live) {
            live.path = host.context.path;
            draw();
          }
        }, { class: "primary", data: { role: "meeting-start" } }) : "");
      return;
    }
    live.redraw = draw;
    const isPaused = live.recorder.state === "paused";
    box.replaceChildren(make("span", { class: `meeting-dot ${isPaused ? "" : "is-on"}`, "aria-hidden": "true" }),
      make("b", { text: clock(live.seconds),
      data: { role: "meeting-time" } }), make("span", { text: isPaused ? "Пауза" : "Идёт запись" }),
    button(isPaused ? "Дальше" : "Пауза", () => {
      live.recorder[isPaused ? "resume" : "pause"]();
      draw();
    }, { class: "quiet", data: { role: "meeting-pause" } }), button("Закончить", finish,
      { class: "primary", data: { role: "meeting-stop" } }));
  }
  draw();
  return box;
}
