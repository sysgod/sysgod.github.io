// A recording of a call together with the board: the canvas of this page, the faces beside it, everybody's voice. It is written in this
// browser and goes to the board in parts, each a file of its own, so a long meeting fits and a closed tab loses minutes and not the hour.
import { agreesTo, call, serviceAddress, uploadBlob } from "./api.mjs";
import { confirmDialog, element, iconButton, openDialog, openMenu, timeAgo, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { FILM_PLACE } from "./films.mjs";
import { mayTake } from "./take_guard.mjs";

const SHEET = { width: 1280, height: 720 };
const STRIP = 260;
const PAINT_MS = 100;
const TELL_MS = 45000;
const KINDS = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
// Bits and seconds of a part so that it always fits: 12 MB in the base, or a part of 150 MB where the store of big files is connected.
const PLANS = { small: { picture: 260000, sound: 32000, seconds: 270 }, big: { picture: 900000, sound: 64000, seconds: 600 } };
const SMALL_BYTES = 12 * 1024 * 1024;

const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const sizeInWords = bytes => (bytes > 1048576 ? `${Math.round(bytes / 1048576)} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`);

export class CallRecord {
  constructor(box) {
    this.box = box;
    this.voices = new Map();
    this.saving = 0;
    // Closing the tab now would lose what is not on the board yet: the browser asks.
    addEventListener("beforeunload", event => (this.isOn || this.saving) && event.preventDefault(),
      { signal: box.meeting.screen.stop.signal });
  }

  get isOn() {
    return !!this.recorder;
  }

  askStart() {
    confirmDialog("Записать звонок",
      "Всем в звонке будет видно «Идёт запись». В запись попадут доска, как её видите вы, лица, экраны и голоса."
      + " Её смогут смотреть все, кому открыта эта доска. Пока она пишется и сохраняется, не закрывайте вкладку.", "Начать запись",
    () => this.start());
  }

  async start(plan = null) {
    const type = KINDS.find(kind => window.MediaRecorder?.isTypeSupported(kind));
    if (!type) {
      toast("Этот браузер не умеет записывать видео", { isBad: true });
      return;
    }
    if (!await agreesTo("recording")) {
      return;
    }
    const { meeting } = this.box;
    const answer = await meeting.ask("call_recording", { on: true });
    if (!answer) {
      return;
    }
    this.plan = plan || (answer.most_bytes > SMALL_BYTES ? PLANS.big : PLANS.small);
    this.type = type;
    this.part = 0;
    this.began = new Date();
    this.canvas = Object.assign(document.createElement("canvas"), SHEET);
    this.audio = new AudioContext();
    this.sound = this.audio.createMediaStreamDestination();
    this.changed();
    this.paint();
    this.painter = setInterval(() => this.paint(), PAINT_MS);
    this.teller = setInterval(() => meeting.ask("call_keep", { recording: true }), TELL_MS);
    this.stream = new MediaStream([...this.canvas.captureStream(1000 / PAINT_MS).getVideoTracks(), ...this.sound.stream.getAudioTracks()]);
    this.nextPart();
    toast("Запись идёт. Остановить: «Ещё» в окне звонка");
  }

  nextPart() {
    const chunks = [];
    const recorder = new MediaRecorder(this.stream, { mimeType: this.type, videoBitsPerSecond: this.plan.picture,
      audioBitsPerSecond: this.plan.sound });
    const started = performance.now();
    this.part += 1;
    const { part } = this;
    recorder.ondataavailable = ({ data }) => data.size && chunks.push(data);
    recorder.over = new Promise(resolve => {
      recorder.onstop = () => resolve(this.keep(new Blob(chunks, { type: this.type.split(";")[0] }), part,
        (performance.now() - started) / 1000));
    });
    recorder.start(2000);
    this.recorder = recorder;
    this.turner = setTimeout(() => {
      recorder.stop();
      this.nextPart();
    }, this.plan.seconds * 1000);
  }

  async keep(blob, part, seconds) {
    if (!blob.size) {
      return;   // stopped in the very moment when a new part began
    }
    const { screen } = this.box.meeting;
    const title = `Звонок ${this.began.toLocaleString("ru", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}`
      + `${part > 1 ? `, часть ${part}` : ""}`;
    const people = [...this.people || this.box.names];
    this.saving += 1;
    try {
      const { file } = await uploadBlob(screen.boardId, blob, `${title}.${blob.type.split("/")[1]}`,
        share => screen.say(`Сохраняю запись звонка, ${Math.round(share * 100)} %`, true));
      await call("call_record_add", { board: screen.boardId, file, title, seconds: Math.round(seconds), people });
      toast("Запись звонка сохранена", { action: "Записи", onAction: () => screen.side.open("records") });
    } catch (error) {
      // Nothing is lost silently: what the service did not take goes to the disk.
      const address = URL.createObjectURL(blob);
      toast(`Запись не сохранилась: ${error.message}`, { isBad: true, action: "Скачать", onAction: () =>
        element("a", { href: address, download: `${title}.webm` }).click() });
    }
    this.saving -= 1;
    screen.hint.hidden = true;
    screen.side.kind === "records" && screen.side.fill();
  }

  // Whoever came, left or turned something on: their voice joins the recording.
  changed() {
    if (!this.audio) {
      return;
    }
    this.people = [...new Set([...this.people || [], ...this.box.names])];
    const wanted = new Map([["", this.box.talk.voice()], ...this.box.talk.state().people.map(person => [person.connection, person.stream])]
      .map(([connection, stream]) => [connection, stream?.getAudioTracks()[0]]).filter(([, track]) => track));
    for (const [connection, { source, track }] of this.voices) {
      if (wanted.get(connection) !== track) {
        source.disconnect();
        this.voices.delete(connection);
      }
    }
    wanted.forEach((track, connection) => {
      if (!this.voices.has(connection)) {
        const source = this.audio.createMediaStreamSource(new MediaStream([track]));
        source.connect(this.sound);
        this.voices.set(connection, { source, track });
      }
    });
  }

  paint() {
    const context = this.canvas.getContext("2d");
    const { width, height } = SHEET;
    const { view } = this.box.meeting.screen;
    const faces = [...this.box.tiles.values()];
    const room = width - STRIP;
    context.fillStyle = "#17181b";
    context.fillRect(0, 0, width, height);
    const fit = (source, wide, high, box) => {
      const scale = Math.min(box.width / wide, box.height / high);
      const [across, down] = [wide * scale, high * scale];
      context.drawImage(source, box.x + (box.width - across) / 2, box.y + (box.height - down) / 2, across, down);
    };
    fit(view.canvas, view.canvas.width, view.canvas.height, { x: 0, y: 0, width: room, height });
    const each = Math.min(170, (height - 12) / Math.max(1, faces.length));
    faces.forEach(({ node, video, face, name }, index) => {
      const place = { x: room + 8, y: 8 + index * each, width: STRIP - 16, height: each - 8 };
      context.fillStyle = "#2a2d33";
      context.fillRect(place.x, place.y, place.width, place.height);
      if (node.classList.contains("has-picture") && video.videoWidth) {
        fit(video, video.videoWidth, video.videoHeight, place);
      } else {
        context.fillStyle = "#ffffff";
        context.textAlign = "center";
        context.font = "600 34px system-ui, sans-serif";
        context.fillText(face.textContent, place.x + place.width / 2, place.y + place.height / 2 + 10);
      }
      context.fillStyle = "#000000a0";
      context.fillRect(place.x, place.y + place.height - 20, place.width, 20);
      context.fillStyle = "#ffffff";
      context.textAlign = "left";
      context.font = "13px system-ui, sans-serif";
      context.fillText(name.textContent.replace(" (вы)", "").slice(0, 30), place.x + 6, place.y + place.height - 6);
    });
  }

  // Waits until the last part lies on the board.
  async stop() {
    const { recorder } = this;
    if (!recorder) {
      return;
    }
    clearTimeout(this.turner);
    clearInterval(this.teller);
    this.recorder = null;
    this.box.meeting.ask("call_recording", { on: false });
    recorder.stop();
    clearInterval(this.painter);
    await recorder.over;
    this.stream.getTracks().forEach(track => track.stop());
    this.audio.close();
    this.audio = null;
    this.voices.clear();
    this.people = null;
  }
}

// ---------------------------------------------------------------- the list of recordings (a side panel)

async function play(screen, record) {
  const { address, type } = await call("call_record_play", { board: screen.boardId, record: record.id });
  const isSound = type.startsWith("audio/");
  openDialog(record.title, element(isSound ? "audio" : "video", { src: serviceAddress(address), controls: true, autoplay: true,
    playsinline: true,
    class: "recordplayer" }), { wide: !isSound });
}

async function save(screen, record) {
  if (!mayTake("export")) {
    toast("С этой доски ничего нельзя скачивать: так решил её владелец", { isBad: true });
    return;
  }
  const { address, name } = await call("call_record_play", { board: screen.boardId, record: record.id });
  element("a", { href: `${serviceAddress(address)}?save=1`, download: name, rel: "noopener" }).click();
}

const guarded = run => () => Promise.resolve().then(run).catch(error => toast(error.message, { isBad: true }));

function renameWindow(side, record) {
  const input = element("input", { value: record.title, maxlength: 120, "aria-label": "Название записи" });
  const close = openDialog("Название записи", element("form", { class: "stack", onsubmit: event => {
    event.preventDefault();
    guarded(async () => {
      await call("call_record_set", { board: side.screen.boardId, record: record.id, title: input.value });
      close();
      side.fill();
    })();
  } }, input, element("div", { class: "actions" }, element("button", { type: "submit", class: "primary" }, "Готово"))));
}

function recordMenu(side, record, anchor) {
  const { screen } = side;
  const { tools, store, boardId } = screen;
  openMenu(anchor, [
    store.canEdit && record.type.startsWith("video/") ? { name: "record-put", icon: "video", label: "Положить на доску",
      run: () => tools.create("media", tools.freePoint("media", FILM_PLACE), { ...FILM_PLACE, file: record.file, name: record.title,
        text: record.title, mime: record.type, seconds: record.seconds }, { isTyped: false }) } : null,
    { name: "record-save", icon: "export", label: "Скачать", run: guarded(() => save(screen, record)) },
    { name: "record-rename", icon: "edit", label: "Переименовать", run: () => renameWindow(side, record) },
    { name: "record-remove", icon: "trash", label: "Удалить", isBad: true, run: () => confirmDialog("Удалить запись?",
      `«${record.title}» удалится навсегда вместе с файлом.`, "Удалить", guarded(async () => {
        await call("call_record_remove", { board: boardId, record: record.id });
        side.fill();
      })) },
  ]);
}

async function fillRecords(side, box) {
  const { screen } = side;
  const { records } = await call("call_records", { board: screen.boardId });
  const words = await screen.callBox.words.listOfWords();
  const list = records.map(record => element("li", { "data-record": record.id }, element("button", { type: "button", class: "row",
    onclick: guarded(() => play(screen, record)) }, element("span", { class: "recordtitle" }, icon("play", 18),
      element("b", {}, record.title)),
  element("span", { class: "muted" }, `${clock(record.seconds)}, ${sizeInWords(record.size)}, ${timeAgo(record.created)}`),
  element("span", { class: "muted" }, record.people.join(", "))),
  iconButton("more", "Ещё", event => recordMenu(side, record, event.currentTarget),
    { class: "tool small", "data-action": "record-menu" })));
  box.replaceChildren(records.length ? element("ul", { class: "rows records" }, list) : element("p", { class: "empty" },
    "Записей ещё нет. В звонке: «Ещё», «Записать звонок с доской». Запись ложится сюда частями по несколько минут."), ...words);
}

// The panel is there at once, the list comes a moment later.
export function recordsPanel(side) {
  const box = element("div", { class: "stack", "data-part": "records" }, element("p", { class: "muted" }, "Читаю список…"));
  fillRecords(side, box).catch(error => box.replaceChildren(element("p", { class: "problem" }, error.message)));
  return [box];
}
