// The studio's own call of a meeting (spec WK-04 «Звонок»): browser to browser, the room only introduces people to each other (call.mjs).
import { readToken, serviceAddress } from "./api.js";
import { button, make, openDialog, toast } from "./dom.js";

let current = null;

// One place for each person, kept while the person is here: a player made anew at every change would cut the voice.
// The voice has a player of its own: a video without a picture waits for its first frame and stays silent (ServiceKit/SHARED.md).
function createFace(isMine) {
  const video = make("video", { autoplay: true, playsinline: true });
  video.muted = true;
  const voice = isMine ? null : make("audio", { autoplay: true });
  const label = make("figcaption");
  const node = make("figure", { class: "cal-face" }, video, voice, label);
  let known = "";
  return { node, show({ name, stream, video: isCameraOn, screen, audio }) {
    const tracks = (stream?.getTracks() || []).map(track => track.id).join();
    if (tracks !== known) {
      known = tracks;
      video.srcObject = stream || null;
      video.play().catch(() => {});
      if (voice && stream) {
        voice.srcObject = new MediaStream(stream.getAudioTracks());
        voice.play().catch(() => {});
      }
    }
    node.classList.toggle("is-dark", !(isCameraOn || screen));
    label.textContent = `${isMine ? "Вы" : name || "Гость"}${audio ? "" : ", без звука"}`;
  } };
}

export async function openCall(id, title, myName) {
  if (current) {
    toast("Вы уже в звонке");
    return;
  }
  const [{ createCall }, { openRoom }] = await Promise.all([import("./call.mjs"), import("./live.mjs")]);
  const faces = make("div", { class: "cal-faces" });
  const bar = make("div", { class: "actions cal-call-bar" });
  const status = make("p", { class: "soft", role: "status", text: "Соединяю" });
  let room = null;
  const call = createCall({ send: message => room?.send(message), me: () => room?.me() || "", onProblem: text => {
    status.textContent = text;
  }, onChange: draw });
  const known = new Map();
  function draw(now) {
    const people = [{ connection: "", stream: now.mine, audio: now.audio, video: now.video, screen: now.screen }, ...now.people];
    [...known].filter(([connection]) => !people.some(person => person.connection === connection)).forEach(([connection, face]) => {
      face.node.remove();
      known.delete(connection);
    });
    for (const person of people) {
      const face = known.get(person.connection) || createFace(!person.connection);
      known.set(person.connection, face);
      face.show(person);
      face.node.isConnected || faces.append(face.node);
    }
    status.textContent = now.people.length ? `В звонке: ${now.people.length + 1}`
      : "Пока вы одни. Остальные войдут по кнопке в своей встрече";
    const toggle = (kind, on, off) => button(now[kind] ? on : off, () => (kind === "screen" ? call.shareScreen(!now.screen)
      : call.toggle(kind)), { class: "quiet", "aria-pressed": String(now[kind]) });
    bar.replaceChildren(toggle("audio", "Выключить микрофон", "Включить микрофон"), toggle("video", "Выключить камеру", "Включить камеру"),
      toggle("screen", "Не показывать экран", "Показать экран"), button("Выйти", () => opened.close(),
      { class: "danger", data: { role: "leave" } }));
  }
  const opened = openDialog(title || "Звонок", make("div", { class: "dialog-body cal-call" }, faces, status, bar),
    { wide: true, onclose: () => {
    call.leave();
    room?.close();
    current = null;
  } });
  current = opened;
  draw({ audio: false, video: false, screen: false, people: [], mine: null });
  room = openRoom({ api: serviceAddress(), token: readToken, room: `call:${id}`, onMessage: (message, from) => message.call
    && call.received(message.call, from), onPeople: people => call.present(people.map(person => person.connection)),
    onState: state => {
      if (state === "open") {
        call.join({ video: false, name: myName });
      } else {
        status.textContent = "Комната звонка сейчас не отвечает, пробую ещё";
      }
    } });
}
