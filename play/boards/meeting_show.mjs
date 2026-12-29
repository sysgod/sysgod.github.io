// A show that everybody follows. The page of the leader says in the live room which frame is on; the others go along, may walk away and
// come back. Who leads and what the viewers may use lies in boards.meeting (core/meeting_show.mjs), so it is asked at the service.
import { call } from "./api.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { SHOW_TOOLS } from "./shared/meeting_words.mjs";
import { shortText } from "./shared/objects.mjs";
import { element, iconButton, openDialog, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { pictureOf } from "./frames_panel.mjs";
import { SpeakerWindow } from "./speaker_window.mjs";

const DARK = "boards.show.dark";
const CLOSER = 2.4;
const MOST_PICTURES = 80;
const LOOK = "look";   // the leader walks over the board: the viewers see what they see, not a frame

export class CommonShow {
  constructor(meeting) {
    this.meeting = meeting;
    this.leads = false;
    this.now = "";
    this.isAway = false;
    const { screen } = meeting;
    this.speaker = new SpeakerWindow(screen);
    screen.view.overlays.push(context => this.drawEdge(context));
    const more = { signal: screen.stop.signal, passive: true };
    ["pointerdown", "wheel"].forEach(name => screen.canvas.addEventListener(name, () => {
      if (this.isWatching && screen.tools.tool === "hand" && !this.isAway) {
        this.isAway = true;
        this.drawBar();
      }
    }, more));
    screen.tools.addEventListener("tool", () => this.isWatching && screen.tools.tool === "select" && screen.tools.setTool("hand"), more);
    addEventListener("keydown", event => {
      if (this.isWatching && event.key === "Escape" && !document.querySelector(".layer, .menu, .saybox") && !screen.tools.editing) {
        this.leave();
      }
    }, { signal: screen.stop.signal });
  }

  get state() {
    return this.meeting.state.show || null;
  }

  get leader() {
    return this.state && this.meeting.inRoom(this.state.by);
  }

  get mayLead() {
    return this.meeting.may("show") && !this.meeting.screen.store.isViewing;
  }

  entries() {
    return this.mayLead ? [["Вести",
      [{ name: "show", sign: "play", label: "Показ для всех", isOn: this.leads, run: () => this.begin() }]]] : [];
  }

  // ---------------------------------------------------------------- I lead

  async begin(startId = "") {
    const { screen } = this.meeting;
    const frame = startId || screen.showing?.frame().id || screen.framesToShow()[0]?.id;
    if (!frame) {
      toast("Показывать нечего: на доске нет рамок");
      return;
    }
    this.stopWatching();
    if (await this.meeting.ask("show", { action: "start", frame })) {
      this.lead(frame);
      this.callAll();
    }
  }

  callAll() {
    this.meeting.may("bring") && !this.meeting.isAlone && this.meeting.ask("bring", { client: this.meeting.screen.live.room.me() });
  }

  lead(frame) {
    const { screen } = this.meeting;
    this.stopWatching();
    this.leads = true;
    screen.showing || screen.present(frame);
    this.showLeading();
    this.meeting.show();
  }

  said() {
    const { showing } = this.meeting.screen;
    return { show: this.leads && showing ? (showing.isPaused || this.isCloser ? LOOK : showing.frame().id) : null };
  }

  // The show of this page is over: for whoever leads it is over for all, unless it has gone to somebody else.
  ended() {
    this.isCloser = false;
    this.back?.remove();
    this.speaker.close();
    if (this.leads) {
      this.leads = false;
      this.meeting.ask("show", { action: "stop" });
    }
    this.meeting.show();
  }

  give(anchor) {
    const people = [...this.meeting.screen.live.others.values()].filter(({ id }) => !String(id).startsWith("guest_")
      && id !== this.meeting.me.id);
    openMenu(anchor, people.length ? [...new Map(people.map(person => [person.id, person])).values()].map(({ id,
      name }) => ({ name: `give-${id}`,
      icon: "people", label: `Передать: ${name}`, run: () => this.meeting.ask("show", { action: "give", to: id }) }))
      : [element("p", { class: "muted menuwords" }, "Передать некому: на доске никого из вошедших")]);
  }

  chooseTools() {
    const chosen = new Set(this.state?.tools || []);
    const close = openDialog("Что могут зрители", element("form", { class: "stack", onsubmit: async event => {
      event.preventDefault();
      close();
      await this.meeting.ask("show", { action: "tools", tools: [...chosen] });
    } }, Object.entries(SHOW_TOOLS).map(([tool, label]) => element("label", { class: "check" }, element("input", { type: "checkbox",
      checked: chosen.has(tool), "data-show-tool": tool, onchange: event => (event.target.checked
        ? chosen.add(tool) : chosen.delete(tool)) }),
    element("span", {}, label))), element("div", { class: "actions" }, element("button", { type: "submit", class: "primary" }, "Готово"))));
  }

  // ---------------------------------------------------------------- the bar of the show (showParts of the block)

  parts() {
    const { screen } = this.meeting;
    const button = iconButton("more", "Ещё о показе", () => this.openMore(button), { "data-action": "show-more" });
    this.allWords = element("span", { class: "wideonly" });
    this.allButton = element("button", { type: "button", class: "ghost small", "data-action": "show-all", onclick: () => (this.leads
      ? this.callAll() : this.begin()) }, icon("people", 18), this.allWords);
    const grid = iconButton("grid4", "Все рамки сеткой", () => this.openGrid(), { "data-action": "show-grid", class: "tool wideonly" });
    this.light = iconButton("laser", "Указка", () => this.turnLight(), { "data-action": "show-laser", class: "tool wideonly",
      "aria-pressed": "false" });
    this.showLeading();
    return [
      { node: this.mayLead ? this.allButton : null, frame: frame => {
        this.isCloser = false;
        this.speaker.show(frame, screen.showing);
      }, press: event => this.press(event), end: () => this.ended() },
      { node: this.light }, { node: grid }, { node: button }];
  }

  showLeading() {
    if (this.allButton) {
      const label = this.leads ? "Позвать всех" : "Показать всем";
      this.allWords.textContent = label;
      Object.assign(this.allButton, { title: label, ariaLabel: label });
      this.allButton.classList.toggle("is-live", this.leads);
    }
  }

  turnLight() {
    const { tools } = this.meeting.screen;
    tools.setTool(tools.tool === "laser" ? "hand" : "laser");
    this.light.setAttribute("aria-pressed", String(tools.tool === "laser"));
  }

  openMore(button) {
    const { screen } = this.meeting;
    const isDark = localStorage.getItem(DARK) === "1";
    openMenu(button, [
      { name: "show-grid", icon: "grid4", label: "Все рамки сеткой", run: () => this.openGrid() },
      { name: "show-canvas", icon: "board", label: "Выйти на доску и вернуться", run: () => this.toCanvas() },
      { name: "show-laser", icon: "laser", label: screen.tools.tool === "laser" ? "Убрать указку" : "Указка", run: () => this.turnLight() },
      { name: "show-closer", icon: this.closes ? "check" : "search", label: "Нажатие приближает", run: () => {
        this.closes = !this.closes;
        toast(this.closes ? "Нажмите на место, чтобы приблизить, ещё раз, чтобы отойти" : "Нажатие снова листает");
      } },
      { name: "show-dark", icon: isDark ? "check" : "frame", label: "Тёмный край вокруг рамки", run: () => {
        localStorage.setItem(DARK, isDark ? "" : "1");
        screen.view.invalidate();
      } },
      { name: "show-speaker", icon: "doc", label: "Заметки в отдельном окне", run: () => this.speaker.open(screen.showing) },
      this.leads ? { name: "show-tools", icon: "hand", label: "Что могут зрители", run: () => this.chooseTools() } : null,
      this.leads ? { name: "show-give", icon: "people", label: "Передать показ", run: () => this.give(button) } : null,
    ]);
  }

  press(event) {
    const { screen } = this.meeting;
    const { view, tools } = screen;
    if (tools.tool === "laser") {
      return true;
    }
    const [x, y] = view.toWorld(event.clientX, event.clientY);
    const object = view.objectAt(x, y);
    if (object?.type === "action") {
      screen.actions.run(object);
      return true;
    }
    if (!this.closes) {
      return false;
    }
    if (this.isCloser) {
      screen.showing.go(0);
    } else {
      const zoom = view.camera.zoom * CLOSER;
      view.flyTo({ zoom, x: x - view.width / 2 / zoom, y: y - view.height / 2 / zoom });
      this.isCloser = true;
    }
    return true;
  }

  // Over the board with all tools, the show waits; one press leads back to the same frame.
  toCanvas() {
    const { screen } = this.meeting;
    const { showing } = screen;
    showing.pause();
    this.back = element("button", { type: "button", class: "primary showback", "data-action": "show-back", onclick: () => {
      this.back.remove();
      screen.showing === showing && showing.resume();
    } }, icon("play", 18), "Вернуться к показу");
    screen.page.append(this.back);
  }

  openGrid() {
    const { screen } = this.meeting;
    const { showing } = screen;
    const isMany = showing.frames.length > MOST_PICTURES;
    const close = () => {
      removeEventListener("keydown", onKey, true);
      grid.remove();
    };
    const onKey = event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    const grid = element("div", { class: "showgrid", role: "dialog", "aria-label": "Рамки показа" },
      element("header", {}, element("h2", {}, `Рамки: ${showing.frames.length}`),
        iconButton("close", "Закрыть", close, { "data-action": "grid-close" })),
      element("div", { class: "showtiles" },
        showing.frames.map((frame, index) => element("button", { type: "button", "data-slide": frame.id,
        "aria-current": frame.id === showing.frame().id ? "true" : null, onclick: () => {
          close();
          showing.goTo(frame.id);
        } }, isMany ? null : pictureOf({ screen }, frame), element("span", {}, `${index + 1}. ${shortText(frame, 40)}`)))));
    addEventListener("keydown", onKey, true);
    screen.page.append(grid);
    grid.querySelector("[aria-current]")?.focus();
  }

  drawEdge(context) {
    const { view, showing, store } = this.meeting.screen;
    const frame = showing && !showing.isPaused ? showing.frame() : this.isWatching && !this.isAway ? store.objects.get(this.now) : null;
    if (!frame || localStorage.getItem(DARK) !== "1") {
      return;
    }
    const { x, y, width, height } = boundsOf(store.objects.get(frame.id) || frame);
    const { camera } = view;
    context.beginPath();
    context.rect(0, 0, view.width, view.height);
    context.rect((x - camera.x) * camera.zoom, (y - camera.y) * camera.zoom, width * camera.zoom, height * camera.zoom);
    context.fillStyle = "#0c0d10";
    context.fill("evenodd");
  }

  // ---------------------------------------------------------------- somebody else leads

  changed() {
    const { state } = this;
    const isMine = !!state && state.by === this.meeting.me.id;
    if (this.leads && !isMine) {
      // Taken over or handed on: my own show closes without stopping theirs.
      this.leads = false;
      this.meeting.screen.showing?.finish();
      state && this.watch();
    } else if (isMine && !this.leads && this.isWatching) {
      toast("Показ теперь ведёте вы");
      this.lead(this.now === LOOK ? state.frame : this.now || state.frame);
    } else if (!state && this.isWatching) {
      this.stopWatching();
      toast("Показ закончен");
    } else if (this.isWatching) {
      this.drawBar();
    }
  }

  told({ come }) {
    if (come && this.state?.by === come.by && !come.object && !this.leads && come.client !== this.meeting.screen.live.room.me()
      && (!come.to.length || come.to.includes(this.meeting.me.id) || come.to.includes(this.meeting.screen.live.room.me()))) {
      this.isWatching || toast(`${come.name} показывает`);
      this.watch();
    }
  }

  heard(message, person) {
    if (person.isGuest || person.id !== this.state?.by) {
      return;
    }
    if (typeof message.show === "string") {
      this.now = message.show;
      this.isWatching && this.step();
    }
    if (Array.isArray(message.look) && this.now === LOOK && this.isWatching && !this.isAway) {
      this.meeting.screen.live.lookWith({ look: message.look.map(Number) });
    }
    this.meeting.show();
  }

  met() {
    this.isWatching && this.drawBar();
  }

  gone() {
    this.isWatching && this.drawBar();
    this.meeting.show();
  }

  watch() {
    if (this.leads || !this.state) {
      return;
    }
    const { screen } = this.meeting;
    if (!this.isWatching) {
      this.before = screen.view.camera;
      this.isWatching = true;
      this.gridBefore = screen.view.grid;
      screen.view.grid = "none";
      screen.live.follow("");
      screen.side.close();
      screen.page.classList.add("is-showing", "is-watching");
      screen.tools.isPresenting = true;
      screen.tools.setTool("hand");
    }
    this.isAway = false;
    this.now ||= this.state.frame || "";
    this.step();
    this.meeting.show();
  }

  step() {
    const { screen } = this.meeting;
    const frame = screen.store.objects.get(this.now);
    if (frame && !this.isAway) {
      screen.view.flyTo(screen.view.cameraFor(boundsOf(frame), { margin: 16, bottom: 56, largest: 3, isBare: true }));
    }
    this.drawBar();
  }

  leave() {
    const { before } = this;
    this.stopWatching();
    before && this.meeting.screen.view.flyTo(before);
  }

  stopWatching() {
    if (!this.isWatching) {
      return;
    }
    const { screen } = this.meeting;
    this.isWatching = false;
    this.bar?.remove();
    this.bar = null;
    screen.view.grid = this.gridBefore;
    screen.page.classList.remove("is-showing", "is-watching");
    screen.tools.isPresenting = false;
    screen.tools.setTool("select");
    this.meeting.show();
  }

  drawBar() {
    const { screen } = this.meeting;
    const { state } = this;
    if (!state) {
      return;
    }
    const frames = screen.framesToShow();
    const index = frames.findIndex(frame => frame.id === this.now);
    const mayUse = tool => state.tools.includes(tool) && screen.store.canDiscuss;
    const tool = (name, sign, label, run) => (mayUse(name) ? iconButton(sign, label, run, { "data-watch": name }) : null);
    const place = index >= 0 ? `${index + 1} из ${frames.length}` : "";
    const bar = element("div", { class: "showbar watchbar", "data-part": "watching" },
      element("span", { class: "grow" }, this.leader ? [state.name, place].filter(Boolean).join(" · ") : "Ведущий ушёл"),
      tool("reactions", "smile", "Реакция", event => screen.live.reactionMenu(event.currentTarget)),
      tool("hand", "raised", "Поднять или опустить руку", () => screen.hands.turn(!screen.hands.since)),
      tool("say", "sayhere", "Слова у курсора", () => screen.words.open()),
      tool("laser", "laser", "Указка", () => screen.tools.setTool(screen.tools.tool === "laser" ? "hand" : "laser")),
      tool("comment", "comment", "Комментарий к месту", () => screen.tools.setTool("comment")),
      screen.store.canEdit ? tool("sticky", "sticky", "Стикер", () => screen.tools.setTool("sticky")) : null,
      this.isAway ? element("button", { type: "button", class: "primary small", "data-action": "watch-return",
        onclick: () => this.watch() },
        "К ведущему") : null,
      this.mayLead ? element("button", { type: "button", class: "ghost small", "data-action": "watch-take", title: "Взять показ",
        "aria-label": "Взять показ", onclick: () => this.take() }, icon("play", 18),
          element("span", { class: "wideonly" }, "Взять показ")) : null,
      iconButton("close", "Выйти из показа", () => this.leave(), { "data-action": "watch-leave" }));
    // Under a pressed finger the button must stay where it is.
    this.bar?.replaceWith(bar);
    this.bar || screen.page.append(bar);
    this.bar = bar;
  }

  async take() {
    const frame = this.now === LOOK ? "" : this.now;
    if (await this.meeting.ask("show", { action: this.state ? "take" : "start" })) {
      this.lead(frame || this.state?.frame || "");
    }
  }

  pills() {
    if (!this.state || this.leads || this.isWatching) {
      return [];
    }
    if (this.state.by === this.meeting.me.id) {
      return [this.meeting.inRoom(this.state.by) ? null : element("div", { class: "pill show" }, icon("play", 18),
        element("span", { class: "words" }, "Ваш показ не закончен"),
        element("button", { type: "button", class: "ghost small", "data-action": "show-continue",
          onclick: () => this.lead(this.state.frame) }, "Продолжить"),
        element("button", { type: "button", class: "ghost small", "data-action": "show-stop",
          onclick: () => this.meeting.ask("show", { action: "stop" }) }, "Закончить"))].filter(Boolean);
    }
    return this.leader ? [element("div", { class: "pill show" }, icon("play", 18),
      element("span", { class: "words" }, `${this.state.name}: показ`),
      element("button", { type: "button", class: "ghost small", "data-action": "watch", onclick: () => this.watch() }, "Смотреть"))] : [];
  }

  // Whoever leads and leaves the board ends the show: nobody is left waiting for the next frame.
  close() {
    this.leads && call("show", { board: this.meeting.screen.boardId, action: "stop" }).catch(() => {});
    this.leads = false;
    this.speaker.close();
    this.bar?.remove();
  }
}
