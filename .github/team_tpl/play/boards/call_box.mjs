// The call of a board: who is in it, the window with faces and screens, its size and place, devices, the look of the own camera.
// Sound and picture go straight between the browsers (call.mjs); the live room only introduces them.
import { isGuest } from "./api.mjs";
import { createCall } from "./call.mjs";
import { cameraLook, FILTERS } from "./call_looks.mjs";
import { CallRecord } from "./call_record.mjs";
import { CallWords } from "./call_words.mjs";
import { element, field, iconButton, openDialog, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { CALL_CAMERAS, CALL_PEOPLE } from "./shared/meeting_words.mjs";
import { announce } from "./speech.mjs";
import { personColor } from "./view.mjs";

const PLACE = "boards.call.place";
const LOOK = "boards.call.look";
const KEEP_MS = 180000;
const SIZES = { small: "Маленькое окно", normal: "Обычное окно", large: "Во всю доску" };
const SURFACES = { browser: "Вкладку браузера", window: "Окно программы", monitor: "Весь экран" };
const PHONE = 700;

const stored = (key, usual) => ({ ...usual, ...JSON.parse(localStorage.getItem(key) || "{}") });

export class CallBox {
  constructor(meeting) {
    this.meeting = meeting;
    this.inCall = new Map();   // the others who say that they are in the call: connection -> name
    this.tiles = new Map();
    this.box = null;
    const { screen } = meeting;
    this.look = stored(LOOK, { isBlurred: false, filter: "plain" });
    this.talk = createCall({ send: message => meeting.send(message), me: () => screen.live.room.me(), onChange: state => this.draw(state),
      onProblem: text => toast(text, { isBad: true }), limits: { people: CALL_PEOPLE, cameras: CALL_CAMERAS } });
    this.record = new CallRecord(this);
    this.words = new CallWords(this);
    addEventListener("resize", () => this.box && this.put(), { signal: screen.stop.signal });
  }

  get going() {
    const { call } = this.meeting.state;
    return call?.until > this.meeting.now() ? call : null;
  }

  get isIn() {
    return this.talk.state().joined;
  }

  get names() {
    return [...new Set([this.meeting.me.name, ...this.talk.state().people.map(person => person.name)])].filter(Boolean);
  }

  get isAble() {
    return !isGuest() && this.meeting.me && this.meeting.me.level !== "view" && !!globalThis.RTCPeerConnection;
  }

  entries() {
    const kept = [["Что было", [isGuest() ? null : { name: "records", sign: "video", label: "Записи звонков",
      run: () => this.meeting.screen.side.open("records") }]]];
    return this.isAble && !this.isIn && (this.going || this.meeting.may("call")) ? [["Вести", [{ name: "call", sign: "call", label: this.going ? "Войти в звонок" : "Звонок",
      run: () => this.join() }]], ...kept] : kept;
  }

  // ---------------------------------------------------------------- in and out

  async join({ video = false } = {}) {
    if (this.isIn || this.isJoining) {
      return;
    }
    if (!this.meeting.screen.live.room.me()) {
      toast("Сейчас нет живой связи, звонок не начать. Попробуйте через минуту", { isBad: true });
      return;
    }
    this.isJoining = true;
    try {
      if (await this.meeting.ask("call_start")) {
        this.talk.setLook(cameraLook(this.look));
        await this.talk.join({ video, name: this.meeting.me.name, listens: true });
        this.connection = this.meeting.screen.live.room.me();
        this.keeper = setInterval(() => this.keep(), KEEP_MS);
        this.going?.record && toast(`Звонок записывает ${this.going.record.by}`);
        this.changed();
      }
    } finally {
      this.isJoining = false;
    }
  }

  // One page of the call says for all that it goes on: the one with the smallest number.
  keep() {
    const own = this.meeting.screen.live.room.me();
    if (this.isIn && [...this.inCall.keys()].every(connection => own <= connection)) {
      this.meeting.ask("call_keep");
    }
  }

  async leave() {
    const isLast = !this.inCall.size;
    clearInterval(this.keeper);
    await this.record.stop();
    this.words.left();
    this.talk.leave();
    this.box?.remove();
    this.box = null;
    this.tiles.clear();
    this.meeting.show();
    isLast && this.going && this.meeting.ask("call_end");
  }

  said() {
    return { inCall: this.isIn || null };
  }

  heard(message, person) {
    if (person.isGuest) {
      return;
    }
    if (message.call) {
      this.talk.received(message.call, person.connection);
    }
    if ("inCall" in message) {
      const wasIn = this.inCall.has(person.connection);
      message.inCall ? this.inCall.set(person.connection, person.name) : this.inCall.delete(person.connection);
      wasIn !== !!message.inCall && this.isIn && announce(`${person.name}: ${message.inCall ? "в звонке" : "вне звонка"}`);
      this.meeting.show();
    }
  }

  // The room came back after a break: this page has another number there, so everybody is greeted anew.
  met(others) {
    const own = this.meeting.screen.live.room.me();
    [...this.inCall.keys()].filter(connection => !others.has(connection)).forEach(connection => this.inCall.delete(connection));
    if (this.isIn && own && own !== this.connection) {
      this.connection = own;
      this.talk.again();
    } else {
      this.talk.present([...others.keys()]);
    }
  }

  changed() {
    const { record } = this.going || {};
    const by = record && record.until > this.meeting.now() ? record.byId : "";
    if (by && by !== this.recordedBy && this.isIn && by !== this.meeting.me.id) {
      toast(`Идёт запись звонка. Записывает ${record.by}`);
      announce(`Идёт запись звонка. Записывает ${record.by}`);
    }
    this.recordedBy = by;
    this.words.changed(this.going?.words || null);
  }

  // Shown to everybody on the board, in the call or not.
  pills() {
    const { going } = this;
    const count = this.inCall.size + (this.isIn ? 1 : 0);
    const record = going?.record && going.record.until > this.meeting.now() ? going.record : null;
    return [
      going && !this.isIn && this.inCall.size && this.isAble ? element("div", { class: "pill call" }, icon("call", 18),
        element("span", { class: "words" },
          `Звонок: ${[...this.inCall.values()].slice(0, 3).join(", ")}${count > 3 ? ` и ещё ${count - 3}` : ""}`),
        element("button", { type: "button", class: "ghost small", "data-action": "call-join", onclick: () => this.join() },
          "Войти")) : null,
      record && count ? element("div", { class: "pill recording", role: "status" }, element("i", { class: "recorddot" }),
        element("span", {}, `Идёт запись: ${record.by}`)) : null,
      ...this.words.pills(),
    ].filter(Boolean);
  }

  // ---------------------------------------------------------------- the window

  build() {
    const { screen } = this.meeting;
    const button = (name, sign, label, run) => iconButton(sign, label, run, { "data-call": name });
    this.buttons = {
      audio: button("audio", "mic", "Микрофон", () => this.talk.toggle("audio")),
      video: button("video", "camera", "Камера", () => this.talk.toggle("video")),
      screen: button("screen", "screencast", "Показать экран", event => this.chooseScreen(event.currentTarget)),
      more: button("more", "more", "Настройки, запись, слова", event => this.openMore(event.currentTarget)),
      leave: element("button", { type: "button", class: "danger small", "data-call": "leave", onclick: () => this.leave() }, "Выйти"),
    };
    this.heading = element("span", { class: "grow" });
    this.sizeButton = iconButton("fit", "Размер окна", () => this.nextSize(), { "data-call": "size" });
    this.faces = element("div", { class: "faces" });
    this.box = element("section", { class: "callbox", "aria-label": "Звонок", "data-part": "call" },
      element("header", { onpointerdown: event => this.drag(event) }, icon("grip", 18), this.heading, this.sizeButton),
      this.faces, element("footer", {}, Object.values(this.buttons)));
    this.spot = stored(PLACE, { size: "normal" });
    screen.page.append(this.box);
    this.put();
  }

  nextSize() {
    const names = Object.keys(SIZES);
    this.spot.size = names[(names.indexOf(this.spot.size) + 1) % names.length];
    this.sizeButton.title = SIZES[this.spot.size];
    localStorage.setItem(PLACE, JSON.stringify(this.spot));
    this.put();
  }

  // The window never lies over the bars of the board: this is the room they leave.
  get room() {
    const isPhone = innerWidth < PHONE;
    const side = !isPhone && this.meeting.screen.side.kind ? 352 : 0;
    return isPhone ? { left: 6, top: 118, right: innerWidth - 60, bottom: innerHeight - 78 }
      : { left: 78, top: 126, right: innerWidth - 12 - side, bottom: innerHeight - 74 };
  }

  put() {
    const { box, spot, room } = this;
    box.dataset.size = spot.size;
    const isLarge = spot.size === "large";
    box.style.width = isLarge ? `${room.right - room.left}px` : "";
    box.style.height = isLarge ? `${room.bottom - room.top}px` : "";
    box.style.maxHeight = `${room.bottom - room.top}px`;
    const { width, height } = box.getBoundingClientRect();
    const clamp = (value, least, most) => Math.round(Math.max(least, Math.min(Math.max(least, most), value)));
    box.style.left = `${clamp(isLarge ? room.left : (spot.x ?? 0) * innerWidth, room.left, room.right - width)}px`;
    box.style.top = `${clamp(isLarge ? room.top : (spot.y ?? 1) * innerHeight, room.top, room.bottom - height)}px`;
  }

  drag(event) {
    if (event.target.closest("button")) {
      return;
    }
    event.preventDefault();
    const { left, top } = this.box.getBoundingClientRect();
    const held = new AbortController();
    const { signal } = held;
    addEventListener("pointermove", ({ clientX, clientY }) => {
      Object.assign(this.spot, { x: (left + clientX - event.clientX) / innerWidth, y: (top + clientY - event.clientY) / innerHeight });
      this.put();
    }, { signal });
    const drop = () => {
      held.abort();
      localStorage.setItem(PLACE, JSON.stringify(this.spot));
    };
    addEventListener("pointerup", drop, { signal });
    addEventListener("pointercancel", drop, { signal });
  }

  tileOf(connection) {
    if (!this.tiles.has(connection)) {
      // The voice has a player of its own: a video whose camera is off waits for its first frame and holds back the sound with it.
      const video = Object.assign(element("video", { autoplay: true, playsinline: true }), { muted: true });
      const voice = connection ? element("audio", { autoplay: true }) : null;
      const face = element("i", { class: "personface" });
      const name = element("span", { class: "tilename" });
      const node = element("div", { class: "face", "data-face": connection || "me" }, video, voice, face, name);
      node.addEventListener("dblclick", () => node.classList.toggle("is-big"));
      this.tiles.set(connection, { node, video, voice, face, name });
    }
    return this.tiles.get(connection);
  }

  draw(state) {
    if (!state.joined) {
      this.tiles.clear();
      return;
    }
    this.box || this.build();
    const people = [{ connection: "",
      name: `${this.meeting.me.name} (вы)`, stream: state.mine, audio: state.audio, video: state.video || state.screen,
      screen: state.screen }, ...state.people];
    const known = new Set(people.map(person => person.connection));
    [...this.tiles].filter(([connection]) => !known.has(connection)).forEach(([connection, { node }]) => {
      node.remove();
      this.tiles.delete(connection);
    });
    people.forEach(({ connection, name, stream, audio, video, screen }) => {
      const tile = this.tileOf(connection);
      // Another object with the same tracks starts a player anew and makes it blink, so it is given only when the tracks have changed.
      const tracks = (stream?.getTracks() || []).map(track => track.id).join();
      if (tile.tracks !== tracks) {
        tile.tracks = tracks;
        tile.video.srcObject = stream;
        tile.video.play().catch(() => {});
        if (tile.voice && stream) {
          tile.voice.srcObject = new MediaStream(stream.getAudioTracks());
          tile.voice.play().catch(() => {});
        }
      }
      tile.node.classList.toggle("has-picture", !!video);
      tile.node.classList.toggle("is-screen", !!screen);
      tile.node.classList.toggle("is-silent", !audio);
      tile.face.textContent = (name || "?").slice(0, 1).toUpperCase();
      tile.face.style.setProperty("--person", personColor((name || "").replace(/ \(вы\)$/, "")));
      tile.name.replaceChildren(name || "входит…", audio ? "" : icon("silent", 14));
      tile.node.isConnected || this.faces.append(tile.node);
    });
    this.box.classList.toggle("has-screen", people.some(person => person.screen && person.connection));
    this.heading.textContent = `Звонок: ${people.length}`;
    const { buttons } = this;
    const press = (name, isOn, label) => {
      buttons[name].setAttribute("aria-pressed", String(isOn));
      Object.assign(buttons[name], { title: label, ariaLabel: label });
    };
    press("audio", state.audio, state.audio ? "Выключить микрофон" : "Включить микрофон");
    press("video", state.video, state.video ? "Выключить камеру" : "Включить камеру");
    press("screen", state.screen, state.screen ? "Закончить показ экрана" : "Показать экран");
    this.record.changed();
    this.words.met();
    this.put();
    this.meeting.show();
  }

  // ---------------------------------------------------------------- what is behind the buttons

  chooseScreen(anchor) {
    if (this.talk.state().screen) {
      this.talk.shareScreen(false);
      return;
    }
    const sound = element("input", { type: "checkbox", "data-call": "tab-sound" });
    openMenu(anchor, [...Object.entries(SURFACES).map(([surface, label]) => ({ name: `share-${surface}`, icon: "screencast", label,
      run: () => this.talk.shareScreen(true, { surface, sound: sound.checked }) })),
    element("label", { class: "check menuwords" }, sound, element("span", {}, "И звук вкладки, если браузер даст"))]);
  }

  openMore(anchor) {
    const { record, words, meeting } = this;
    const { canEdit } = meeting.screen.store;
    openMenu(anchor, [
      { name: "call-devices", icon: "mic", label: "Микрофон и камера", run: () => this.openDevices() },
      canEdit ? { name: "call-record", icon: "video", label: record.isOn ? "Остановить запись" : "Записать звонок с доской",
        run: () => (record.isOn ? record.stop() : record.askStart()) } : null,
      canEdit ? { name: "call-words", icon: "doc", label: words.isMine ? "Закончить запись слов" : "Слова звонка в документ",
        run: () => (words.isMine ? words.finish() : words.askStart()) } : null,
      { name: "call-records", icon: "history", label: "Записи этой доски", run: () => meeting.screen.side.open("records") },
      element("p", { class: "muted menuwords" }, `До ${CALL_PEOPLE} человек, камер до ${CALL_CAMERAS}: связь идёт напрямую между вами.`),
    ]);
  }

  async openDevices() {
    const { audio, video, chosen } = await this.talk.devices();
    const choice = (kind, label, list) => {
      const select = element("select", { "data-device": kind, onchange: () => this.talk.choose(kind, select.value) },
        element("option", { value: "" }, "Как решил браузер"), list.map(({ id, name }) => element("option", { value: id }, name)));
      select.value = chosen[kind];
      return field(label, select);
    };
    const wear = set => {
      this.look = { ...this.look, ...set };
      localStorage.setItem(LOOK, JSON.stringify(this.look));
      this.talk.setLook(cameraLook(this.look));
    };
    const blur = element("input", { type: "checkbox", checked: this.look.isBlurred, "data-look": "blur",
      onchange: () => wear({ isBlurred: blur.checked }) });
    const filter = element("select", { "data-look": "filter", onchange: () => wear({ filter: filter.value }) },
      Object.entries(FILTERS).map(([name, label]) => element("option", { value: name }, label)));
    filter.value = this.look.filter;
    openDialog("Микрофон и камера", element("div", { class: "stack" }, choice("audio", "Микрофон", audio), choice("video", "Камера", video),
      element("label", { class: "check" }, blur, element("span", {}, "Размыть всё вокруг лица")),
      element("p", { class: "muted" }, "Резкой остаётся середина кадра. Если камера сама умеет размывать фон, работает она."),
      field("Цвет картинки", filter)));
  }

  close() {
    this.isIn && this.leave();
  }
}
