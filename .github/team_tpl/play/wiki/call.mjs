// A call inside a live room: voice, camera, screen (Asana, Miro and Notion have it). Browser to browser (WebRTC); the room only introduces
// them.
// Shared file: change it in Tools/ServiceKit/page, then page_files.mjs copy.
//   const call = createCall({ send(message), me(), onChange(state), onProblem(text) });
//   room.onMessage: call.received(message.call, from)   room.onPeople: call.present([connection, ...])
//   call.join({ video: false }); call.leave(); call.toggle("audio" | "video"); call.shareScreen(true | false, { surface, sound });
//   call.devices() -> { audio: [{ id, name }], video: [...] }    call.choose("audio" | "video", id)    another microphone or camera
//   call.join({ listens: true })    comes in without a microphone too: hears the others, is not heard
//   call.again()    the room gave this page a new number (the net was gone): everybody is greeted anew, camera and microphone stay
//   call.voice() -> MediaStream of the own microphone or null
//   call.setLook(change)    change(track) -> { track, stop() }: what the others see instead of the plain camera (a blur, a filter), null =
//   off
//   call.measure() -> [{ connection, name, sound, frames, lost, delaySeconds }]: what really arrives
//   state = { joined, audio, video, screen, people: [{ connection, name, stream, audio, video, screen }], mine: MediaStream | null }
// Every browser sends to every other one, so the number of people is held by the weakest line: voices of 25 pass, pictures of 8.
const PEOPLE_LIMIT = 25;
const CAMERA_LIMIT = 8;
// The room drops what is over 60 messages a second; cursors need their part of it.
const MESSAGES_A_SECOND = 40;
// Bits a second of one picture to one person, by the number of people in the call.
const PICTURE_BITS = [[2, 1200000], [4, 600000], [8, 300000], [Infinity, 150000]];
const SERVERS = [{ urls: "stun:stun.cloudflare.com:3478" }];
const TEXT_LIMIT = 12000;
const KINDS = ["audio", "video"];
const GATHER_MS = 100;

const PROBLEMS = {
  NotAllowedError: "Браузер не дал доступ. Разрешите микрофон или экран рядом с адресом страницы",
  NotFoundError: "Не найден микрофон или камера",
  NotReadableError: "Микрофон или камера заняты другой программой",
};

export function createCall({ send, me, onChange = () => {}, onProblem = () => {}, servers = SERVERS,
  media = globalThis.navigator?.mediaDevices,
  limits = { people: PEOPLE_LIMIT, cameras: CAMERA_LIMIT } }) {
  const peers = new Map();
  const parts = new Map();
  let joined = false;
  let ownName = "";
  let mine = null;
  let screen = null;
  let look = null;
  let dressed = null;
  let mixed = null;
  const chosen = { audio: "", video: "" };
  const waiting = [];
  let sentAt = [];
  let flowTimer = 0;

  const tracksOf = stream => (stream ? stream.getTracks() : []);
  const isOn = kind => tracksOf(mine).some(track => track.kind === kind && track.enabled);
  const state = () => ({ joined, audio: isOn("audio"), video: isOn("video"), screen: !!screen, mine: screen
    || (dressed ? new MediaStream([dressed.track]) : mine),
    camerasLeft: limits.cameras - camerasOn() - (isOn("video") ? 1 : 0),
    people: [...peers].map(([connection, { name, stream, audio, video, screen: isScreen }]) =>
      ({ connection, name, stream, audio, video, screen: isScreen })) });
  const tell = () => onChange(state());

  function pass(message) {
    waiting.push(message);
    flowTimer || flow();
  }

  function flow() {
    const now = Date.now();
    flowTimer = 0;
    sentAt = sentAt.filter(moment => now - moment < 1000);
    while (waiting.length && sentAt.length < MESSAGES_A_SECOND) {
      send(waiting.shift());
      sentAt.push(now);
    }
    if (waiting.length) {
      flowTimer = setTimeout(flow, 1005 - (now - sentAt[0]));
    }
  }

  // A description of a connection can be longer than one room message.
  function say(to, body) {
    const text = JSON.stringify(body);
    const count = Math.ceil(text.length / TEXT_LIMIT);
    const id = Math.random().toString(36).slice(2, 10);
    for (let i = 0; i < count; i++) {
      pass({ call: { to, id, index: i, count, text: text.slice(i * TEXT_LIMIT, (i + 1) * TEXT_LIMIT) } });
    }
  }

  // Only the side with the bigger number offers, and the places for voice and picture are there from the start: a camera that is turned on
  // later just fills its place. Two offers at once would need a rollback, after which Chrome may stop looking for addresses for good.
  function peerFor(connection, name = "") {
    const known = peers.get(connection);
    if (known) {
      known.name ||= name;
      return known;
    }
    const link = new RTCPeerConnection({ iceServers: servers });
    const peer = { link, name, stream: new MediaStream(), screen: false, audio: false, video: false, offers: me() > connection,
      queue: Promise.resolve(), found: [] };
    peers.set(connection, peer);
    link.onicecandidate = ({ candidate }) => candidate && sendFound(connection, peer, candidate);
    link.ontrack = ({ track }) => {
      peer.stream.addTrack(track);
      tell();
    };
    link.onconnectionstatechange = () => {
      if (link.connectionState === "failed") {
        onProblem("Связь с одним из собеседников прервалась, соединяю заново");
        renew(connection, peer);
      }
    };
    if (peer.offers) {
      KINDS.forEach(kind => link.addTransceiver(kind, { direction: "sendrecv" }));
      placeTracks(peer);
      inTurn(peer, () => offer(connection, peer));
    }
    return peer;
  }

  // Everything about one connection goes one after another.
  function inTurn(peer, step) {
    peer.queue = peer.queue.then(() => (peer.link.signalingState === "closed" ? null : step()))
      .catch(error => onProblem(`Связь не настроилась: ${error.message}`));
    return peer.queue;
  }

  async function offer(connection, peer) {
    await peer.link.setLocalDescription();
    say(connection, { description: peer.link.localDescription });
  }

  function renew(connection, peer) {
    if (!peer.offers) {
      say(connection, { renew: true });
      return;
    }
    peer.link.restartIce();
    inTurn(peer, () => offer(connection, peer));
  }

  // The room lets through 60 messages a second: with eight people the addresses would not fit one by one.
  function sendFound(connection, peer, candidate) {
    peer.found.push(candidate);
    if (peer.found.length === 1) {
      setTimeout(() => {
        const candidates = peer.found.splice(0);
        if (peers.get(connection) === peer) {
          say(connection, { candidates });
        }
      }, GATHER_MS);
    }
  }

  function placeTracks({ link }) {
    const isShown = track => track.kind === "audio" || !screen;
    const own = tracksOf(mine).filter(isShown).map(track => (track.kind === "video" ? dressed?.track || track : mixed?.track || track));
    const wanted = [...own, ...tracksOf(screen).filter(track => track.kind === "video")];
    for (const { sender, receiver } of link.getTransceivers()) {
      sender.replaceTrack(wanted.find(track => track.kind === receiver.track.kind) || null)
        .then(() => receiver.track.kind === "video" && holdQuality(sender))
        .catch(error => onProblem(`Не удалось передать звук или картинку: ${error.message}`));
    }
  }

  // The more people, the smaller the picture to each, or the line of everybody chokes. A screen keeps its letters readable.
  async function holdQuality(sender) {
    const given = sender.getParameters();
    if (given.encodings?.length) {
      const [, bits] = PICTURE_BITS.find(([people]) => peers.size + 1 <= people);
      given.encodings[0].maxBitrate = screen ? Math.max(bits, 600000) : bits;
      await sender.setParameters(given).catch(() => {});
    }
  }

  const marks = () => ({ audio: isOn("audio"), video: isOn("video") || !!screen, screen: !!screen });

  function placeEverywhere() {
    for (const [connection, peer] of peers) {
      placeTracks(peer);
      say(connection, { marks: marks() });
    }
    tell();
  }

  function forget(connection) {
    const peer = peers.get(connection);
    if (peer) {
      peer.link.close();
      peers.delete(connection);
      tell();
    }
  }

  async function heard(from, body) {
    if (body.bye) {
      forget(from);
      return;
    }
    if (body.full) {
      leave();
      onProblem(`В звонке уже ${limits.people} человек, больше прямая связь не держит`);
      return;
    }
    if (body.hello && !peers.has(from) && peers.size >= limits.people - 1) {
      say(from, { full: true });
      return;
    }
    if (body.hello) {
      say(from, { welcome: true, name: ownName, marks: marks() });
    }
    // Only a greeting starts a connection: a late message of somebody who has left must not bring them back.
    const peer = body.hello || body.welcome ? peerFor(from, body.name) : peers.get(from);
    if (!peer) {
      return;
    }
    if (body.marks) {
      Object.assign(peer, { audio: !!body.marks.audio, video: !!body.marks.video, screen: !!body.marks.screen });
    }
    if (body.renew && peer.offers) {
      renew(from, peer);
    }
    tell();
    if (body.description || body.candidates) {
      await inTurn(peer, () => negotiate(peer, from, body));
    }
  }

  async function negotiate(peer, from, { description, candidates = [] }) {
    if (description) {
      await peer.link.setRemoteDescription(description);
    }
    if (description?.type === "offer") {
      peer.link.getTransceivers().forEach(place => {
        place.direction = "sendrecv";
      });
      placeTracks(peer);
      await peer.link.setLocalDescription();
      say(from, { description: peer.link.localDescription });
    }
    for (const candidate of candidates) {
      await peer.link.addIceCandidate(candidate);
    }
  }

  async function join({ video = false, name = "", listens = false } = {}) {
    if (joined) {
      return true;
    }
    try {
      mine = await media.getUserMedia({ audio: wish("audio"), video: video && wish("video") });
    } catch (error) {
      onProblem(`${PROBLEMS[error.name] || error.message}${listens ? ". Вы слышите остальных, вас не слышно" : ""}`);
      if (!listens) {
        return false;
      }
      mine = new MediaStream();
    }
    await dress();
    joined = true;
    ownName = name;
    say("", { hello: true, name, marks: marks() });
    tell();
    return true;
  }

  function again() {
    if (joined) {
      waiting.length = 0;
      [...peers.keys()].forEach(forget);
      say("", { hello: true, name: ownName, marks: marks() });
    }
  }

  function leave() {
    if (!joined) {
      return;
    }
    waiting.length = 0;
    say("", { bye: true });
    joined = false;
    [...tracksOf(mine), ...tracksOf(screen)].forEach(track => track.stop());
    undress();
    unmix();
    mine = null;
    screen = null;
    [...peers.keys()].forEach(forget);
    tell();
  }

  const wish = kind => ({ ...(chosen[kind] ? { deviceId: { exact: chosen[kind] } } : {}), ...(kind === "audio"
    ? { echoCancellation: true, noiseSuppression: true } : { width: { ideal: 640 }, height: { ideal: 360 },
      frameRate: { ideal: 20, max: 24 } }) });
  const camerasOn = () => [...peers.values()].filter(peer => peer.video && !peer.screen).length;

  async function toggle(kind) {
    const track = tracksOf(mine).find(candidate => candidate.kind === kind);
    if (kind === "video" && !track?.enabled && camerasOn() >= limits.cameras) {
      onProblem(`Камер включено уже ${limits.cameras}: больше прямая связь не держит. Вас слышат и без камеры`);
      return;
    }
    if (track) {
      track.enabled = !track.enabled;
      placeEverywhere();
      return;
    }
    await take(kind);
  }

  // A fresh track of this kind in the place of the old one: a camera that is turned on, another microphone.
  async function take(kind) {
    try {
      const added = await media.getUserMedia({ [kind]: wish(kind) });
      tracksOf(mine).filter(track => track.kind === kind).forEach(track => {
        track.stop();
        mine.removeTrack(track);
      });
      added.getTracks().forEach(fresh => mine.addTrack(fresh));
      await dress();
      await mix();
      placeEverywhere();
      return true;
    } catch (error) {
      onProblem(PROBLEMS[error.name] || error.message);
      return false;
    }
  }

  async function devices() {
    const known = await media.enumerateDevices();
    const list = kind => known.filter(device => device.kind === `${kind}input` && device.deviceId)
      .map((device, index) => ({ id: device.deviceId, name: device.label || `${kind === "audio" ? "Микрофон" : "Камера"} ${index + 1}` }));
    return { audio: list("audio"), video: list("video"), chosen: { ...chosen } };
  }

  async function choose(kind, id) {
    const before = chosen[kind];
    chosen[kind] = id;
    const isUsed = tracksOf(mine).some(track => track.kind === kind);
    if (joined && isUsed && !await take(kind)) {
      chosen[kind] = before;
    }
  }

  // ---------------------------------------------------------------- what the others see instead of the plain camera

  function undress() {
    dressed?.stop();
    dressed = null;
  }

  async function dress() {
    undress();
    const camera = tracksOf(mine).find(track => track.kind === "video");
    dressed = camera && look ? await look(camera) : null;
  }

  async function setLook(change) {
    look = change;
    await dress();
    joined && placeEverywhere();
  }

  // ---------------------------------------------------------------- the screen, with the sound of the tab when the browser gives it

  function unmix() {
    mixed?.context.close();
    mixed = null;
  }

  async function mix() {
    unmix();
    const sound = tracksOf(screen).filter(track => track.kind === "audio");
    if (sound.length && mine) {
      const context = new AudioContext();
      const joint = context.createMediaStreamDestination();
      [new MediaStream(sound), new MediaStream(mine.getAudioTracks())].forEach(stream =>
        context.createMediaStreamSource(stream).connect(joint));
      mixed = { context, track: joint.stream.getAudioTracks()[0] };
    }
  }

  // surface: "browser" (a tab), "window", "monitor": what the window of the browser offers first; the person still chooses there.
  async function shareScreen(wanted, { surface = "", sound = false } = {}) {
    if (!wanted) {
      tracksOf(screen).forEach(track => track.stop());
      screen = null;
      unmix();
      placeEverywhere();
      return;
    }
    if (!media.getDisplayMedia) {
      onProblem("Этот браузер не умеет показывать экран. На телефоне покажите картинку на доске");
      return;
    }
    try {
      const shown = await media.getDisplayMedia({ video: surface ? { displaySurface: surface } : true, audio: sound });
      tracksOf(screen).forEach(track => track.stop());
      screen = shown;
      screen.getVideoTracks()[0].addEventListener("ended", () => screen === shown && shareScreen(false));
      await mix();
      placeEverywhere();
    } catch (error) {
      onProblem(error.name === "NotAllowedError" ? "Экран не показан: окно выбора закрыли" : PROBLEMS[error.name] || error.message);
    }
  }

  // What really arrives from every person: a connection that is "connected" may still be silent.
  async function measure() {
    return Promise.all([...peers].map(async ([connection, { link, name }]) => {
      const reports = [...(await link.getStats()).values()];
      const incoming = kind => reports.find(report => report.type === "inbound-rtp" && report.kind === kind) || {};
      const route = reports.find(report => report.type === "candidate-pair" && report.nominated) || {};
      return { connection, name, sound: incoming("audio").totalAudioEnergy || 0, frames: incoming("video").framesDecoded || 0,
        lost: (incoming("audio").packetsLost || 0) + (incoming("video").packetsLost || 0),
        delaySeconds: route.currentRoundTripTime ?? null };
    }));
  }

  return {
    // The own microphone alone: for a recording and for whoever writes the words down. null without one.
    voice: () => (tracksOf(mine).some(track => track.kind === "audio") ? new MediaStream(mine.getAudioTracks()) : null),
    join, leave, again, toggle, shareScreen, state, measure, devices, choose, setLook,
    present: connections => [...peers.keys()].filter(connection => !connections.includes(connection)).forEach(forget),
    async received(message, from) {
      if (!joined || !message || (message.to && message.to !== me())) {
        return;
      }
      const key = `${from}:${message.id}`;
      const texts = parts.get(key) || [];
      texts[message.index] = message.text;
      parts.set(key, texts);
      if (texts.filter(text => text !== undefined).length === message.count) {
        parts.delete(key);
        await heard(from, JSON.parse(texts.join("")));
      }
    },
  };
}
